/* Tashrif va faol vaqt sanagichi — Vercel serverless funksiyasi.
 *
 * POST /api/visits?new=1   -> ko'rishni +1, yangi odamni ham +1
 * POST /api/visits?new=0   -> faqat ko'rishni +1
 * POST /api/visits?beat=1  -> faol vaqtga +1 daqiqa (sayt har 60 soniyada yuboradi)
 * GET  /api/visits         -> hech narsani oshirmaydi, faqat o'qiydi
 *
 * Javob: { "people": 9, "views": 13, "minutes": 420, "today": 35 }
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
var KEY_MIN = 'aa:minutes';

// kunlik kalitlar 400 kundan keyin o'zi o'chadi — ombor to'lib ketmaydi
var DAY_TTL = 400 * 24 * 60 * 60;
// kun chegarasi Toshkent vaqti bo'yicha (UTC+5)
var TZ_SHIFT = 5 * 60 * 60 * 1000;

function dayKey() {
  return 'aa:min:' + new Date(Date.now() + TZ_SHIFT).toISOString().slice(0, 10);
}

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

/* ---- Bajariladigan buyruqlar ro'yxati ---- */

function buildCmds(mode) {
  var day = dayKey();
  if (mode === 'beat') {
    // EXPIRE har safar yangilanadi: kalit oxirgi yozuvdan 400 kun yashaydi
    return [['INCR', KEY_MIN], ['INCR', day], ['EXPIRE', day, String(DAY_TTL)]];
  }
  if (mode === 'new') {
    return [['INCR', KEY_PEOPLE], ['INCR', KEY_VIEWS], ['GET', KEY_MIN], ['GET', day]];
  }
  if (mode === 'visit') {
    return [['GET', KEY_PEOPLE], ['INCR', KEY_VIEWS], ['GET', KEY_MIN], ['GET', day]];
  }
  return [['GET', KEY_PEOPLE], ['GET', KEY_VIEWS], ['GET', KEY_MIN], ['GET', day]];
}

function shape(mode, out) {
  if (mode === 'beat') return { minutes: toNum(out[0]), today: toNum(out[1]) };
  return {
    people: toNum(out[0]),
    views: toNum(out[1]),
    minutes: toNum(out[2]),
    today: toNum(out[3])
  };
}

/* ---- 1-yo'l: Upstash REST (ulanish kerak emas) ---- */

async function viaRest(base, token, cmds) {
  var r = await fetch(base.replace(/\/+$/, '') + '/pipeline', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('rest ' + r.status);
  var out = await r.json();
  return out.map(function (x) { return x && x.result; });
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

async function viaRedis(url, cmds) {
  var c = await getClient(url);
  // birvarakayiga yuboriladi: node-redis ularni bitta paketga yig'adi
  return Promise.all(cmds.map(function (cmd) { return c.sendCommand(cmd); }));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  var q = req.query || {};
  var isWrite = req.method === 'POST';
  var mode = 'read';
  if (isWrite) {
    if (String(q.beat || '') === '1') mode = 'beat';
    else mode = String(q['new'] || '') === '1' ? 'new' : 'visit';
  }

  var restUrl = envOne(REST_URL_RE);
  var restToken = envOne(REST_TOKEN_RE);
  var redisUrl = envOne(REDIS_URL_RE);

  if (!restUrl && !redisUrl) {
    // Ombor ulanmagan — sayt buni jim o'tkazib yuboradi
    res.status(503).json({ error: 'storage_not_configured' });
    return;
  }

  try {
    var cmds = buildCmds(mode);
    var out = (restUrl && restToken)
      ? await viaRest(restUrl, restToken, cmds)
      : await viaRedis(redisUrl, cmds);
    res.status(200).json(shape(mode, out));
  } catch (e) {
    // Ulanish buzilgan bo'lsa keyingi chaqiruv yangisini ochsin
    try { if (client) { client.destroy ? client.destroy() : client.disconnect(); } } catch (e2) {}
    client = null;
    res.status(502).json({ error: 'storage_unreachable' });
  }
};
