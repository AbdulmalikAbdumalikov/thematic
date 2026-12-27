/* Tashrif sanagichi — Vercel serverless funksiyasi.
 *
 * POST /api/visits?new=1  -> ko'rishni +1, yangi odamni ham +1
 * POST /api/visits?new=0  -> faqat ko'rishni +1
 * GET  /api/visits        -> hech narsani oshirmaydi, faqat o'qiydi
 *
 * Javob: { "people": 123, "views": 456 }
 *
 * Ikki xil ombor bilan ishlaydi:
 *   1) REDIS_URL  — oddiy Redis (Redis Cloud va h.k.), TCP orqali
 *   2) KV_REST_API_URL + TOKEN — Upstash REST, ulanishsiz HTTP
 * Qaysi biri mavjud bo'lsa o'sha ishlatiladi. O'zgaruvchi nomi ulanish
 * nomiga qarab prefiks olishi mumkin (STORAGE_REDIS_URL), shuning uchun
 * aniq nom emas, oxiri mos keladigani qidiriladi.
 */

var REDIS_URL_RE = /(^|_)(REDIS_URL|KV_URL)$/;
var REST_URL_RE = /(^|_)(KV_REST_API_URL|UPSTASH_REDIS_REST_URL)$/;
var REST_TOKEN_RE = /(^|_)(KV_REST_API_TOKEN|UPSTASH_REDIS_REST_TOKEN)$/;

var KEY_PEOPLE = 'aa:people';
var KEY_VIEWS = 'aa:views';

function envOne(pattern) {
  var names = Object.keys(process.env);
  for (var i = 0; i < names.length; i++) {
    if (pattern.test(names[i]) && process.env[names[i]]) return process.env[names[i]];
  }
  return null;
}

function toNum(x) {
  var n = parseInt(x, 10);
  return isFinite(n) && n > 0 ? n : 0;
}

/* ---- 1-yo'l: Upstash REST (ulanish kerak emas) ---- */

async function viaRest(base, token, isWrite, isNew) {
  var cmds = isWrite
    ? [[isNew ? 'INCR' : 'GET', KEY_PEOPLE], ['INCR', KEY_VIEWS]]
    : [['GET', KEY_PEOPLE], ['GET', KEY_VIEWS]];

  var r = await fetch(base.replace(/\/+$/, '') + '/pipeline', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('rest ' + r.status);
  var out = await r.json();
  return { people: toNum(out[0] && out[0].result), views: toNum(out[1] && out[1].result) };
}

/* ---- 2-yo'l: oddiy Redis (TCP) ---- */

// Issiq chaqiruvlar orasida ulanish qayta ishlatiladi
var client = null;

async function getClient(url) {
  if (client && client.isOpen) return client;
  var createClient = require('redis').createClient;
  client = createClient({ url: url, socket: { connectTimeout: 5000, reconnectStrategy: false } });
  client.on('error', function () { /* chaqiruvni yiqitmasin */ });
  await client.connect();
  return client;
}

async function viaRedis(url, isWrite, isNew) {
  var c = await getClient(url);
  var tx = c.multi();
  if (isWrite) {
    if (isNew) tx.incr(KEY_PEOPLE); else tx.get(KEY_PEOPLE);
    tx.incr(KEY_VIEWS);
  } else {
    tx.get(KEY_PEOPLE);
    tx.get(KEY_VIEWS);
  }
  var out = await tx.exec();
  return { people: toNum(out[0]), views: toNum(out[1]) };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  var isWrite = req.method === 'POST';
  var isNew = isWrite && String((req.query && req.query['new']) || '') === '1';

  var restUrl = envOne(REST_URL_RE);
  var restToken = envOne(REST_TOKEN_RE);
  var redisUrl = envOne(REDIS_URL_RE);

  if (!restUrl && !redisUrl) {
    // Ombor ulanmagan — sayt buni jim o'tkazib yuboradi
    res.status(503).json({ error: 'storage_not_configured' });
    return;
  }

  try {
    var data = (restUrl && restToken)
      ? await viaRest(restUrl, restToken, isWrite, isNew)
      : await viaRedis(redisUrl, isWrite, isNew);
    res.status(200).json(data);
  } catch (e) {
    // Ulanish buzilgan bo'lsa keyingi chaqiruv yangisini ochsin
    try { if (client) { client.destroy ? client.destroy() : client.disconnect(); } } catch (e2) {}
    client = null;
    res.status(502).json({ error: 'storage_unreachable' });
  }
};
