/* Tashrif sanagichi — Vercel serverless funksiyasi.
 *
 * Upstash Redis'ning REST interfeysiga oddiy fetch bilan murojaat qiladi,
 * shuning uchun npm paketi ham, build qadami ham kerak emas:
 * sayt avvalgidek statik bo'lib qolaveradi.
 *
 * POST /api/visits?new=1  -> ko'rishni +1, yangi odamni ham +1
 * POST /api/visits?new=0  -> faqat ko'rishni +1
 * GET  /api/visits        -> hech narsani oshirmaydi, faqat o'qiydi
 *
 * Javob: { "people": 123, "views": 456 }
 */

/* Upstash'ni Vercel orqali ulaganda o'zgaruvchi nomi ulanish nomiga qarab
   prefiks olishi mumkin (masalan STORAGE_KV_REST_API_URL), shuning uchun
   aniq nomni emas, oxiri mos keladigan har qanday nomni qidiramiz. */
var URL_SUFFIX = /(^|_)(KV_REST_API_URL|UPSTASH_REDIS_REST_URL|REDIS_REST_URL)$/;
var TOKEN_SUFFIX = /(^|_)(KV_REST_API_TOKEN|UPSTASH_REDIS_REST_TOKEN|REDIS_REST_TOKEN)$/;

var KEY_PEOPLE = 'aa:people';
var KEY_VIEWS = 'aa:views';

function envOne(pattern) {
  var names = Object.keys(process.env);
  for (var i = 0; i < names.length; i++) {
    if (pattern.test(names[i]) && process.env[names[i]]) {
      return process.env[names[i]].replace(/\/+$/, '');
    }
  }
  return null;
}

function toNum(x) {
  var n = parseInt(x, 10);
  return isFinite(n) && n > 0 ? n : 0;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  var base = envOne(URL_SUFFIX);
  var token = envOne(TOKEN_SUFFIX);
  if (!base || !token) {
    // Ombor hali ulanmagan — sayt buni jim o'tkazib yuboradi
    res.status(503).json({ error: 'storage_not_configured' });
    return;
  }

  var isWrite = req.method === 'POST';
  var isNew = isWrite && String((req.query && req.query['new']) || '') === '1';

  // Bitta so'rovda ikkala amal (Upstash pipeline)
  var cmds = isWrite
    ? [[isNew ? 'INCR' : 'GET', KEY_PEOPLE], ['INCR', KEY_VIEWS]]
    : [['GET', KEY_PEOPLE], ['GET', KEY_VIEWS]];

  try {
    var r = await fetch(base + '/pipeline', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cmds)
    });

    if (!r.ok) {
      res.status(502).json({ error: 'storage_error', status: r.status });
      return;
    }

    var out = await r.json();
    res.status(200).json({
      people: toNum(out[0] && out[0].result),
      views: toNum(out[1] && out[1].result)
    });
  } catch (e) {
    res.status(502).json({ error: 'storage_unreachable' });
  }
};
