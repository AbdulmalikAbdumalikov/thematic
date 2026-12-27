/* Audio Arxiv — pleyer mantiqi
   index.html oxirida yuklanadi. Ma'lumot: window.TRACKS (data/tracks.js). */

(function () {
  'use strict';

  var RATES = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];
  var STEP = 5;              // soniya — oldinga/orqaga
  var LS = 'aa:';            // localStorage prefiksi

  var $ = function (id) { return document.getElementById(id); };

  var el = {
    audio: $('audio'), search: $('search'), clear: $('btn-clear'), count: $('count'),
    list: $('list'), empty: $('empty'), banner: $('banner'),
    seek: $('seek'), tNow: $('time-now'), tEnd: $('time-end'),
    nowNum: $('now-num'), nowTitle: $('now-title'), nowCover: $('now-cover'),
    play: $('btn-play'), prev: $('btn-prev'), next: $('btn-next'),
    back: $('btn-back'), fwd: $('btn-fwd'),
    rate: $('btn-rate'), rates: $('rates'),
    transcript: $('btn-transcript'),
    sheet: $('sheet'), sheetTitle: $('sheet-title'), sheetBody: $('sheet-body'),
    sheetClose: $('btn-sheet-close'), scrim: $('scrim'), player: $('player'),
    help: $('help'), helpOpen: $('btn-help'), helpClose: $('btn-help-close'),
    theme: $('btn-theme'), toast: $('toast')
  };

  var tracks = [];      // barcha audiolar
  var view = [];        // qidiruvdan keyingi ro'yxat
  var cur = -1;         // tracks ichidagi joriy indeks
  var cues = [];        // joriy transkript qatorlari (vaqtli)
  var activeCue = -1;
  var seeking = false;
  var toastTimer = null;
  var lastSaved = 0;        // 'pos:' ni tez-tez yozmaslik uchun

  /* ---------------- yordamchilar ---------------- */

  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(LS + k);
      localStorage.setItem(LS + k, v);
    } catch (e) { /* privat rejim */ }
    return null;
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = h ? (m < 10 ? '0' + m : '' + m) : '' + m;
    return (h ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, 1900);
  }

  /* Pleyerning haqiqiy balandligini --player-h ga yozadi, shunda sahifa
     oxiri va transkript paneli hech qachon pleyer ostida qolmaydi. */
  function syncPlayerHeight() {
    var h = Math.round(el.player.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--player-h', h + 'px');
  }

  function pad3(n) {
    n = String(n).replace(/\D/g, '');
    while (n.length < 3) n = '0' + n;
    return n;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------------- ma'lumot ---------------- */

  function normalize(raw, i) {
    var t = raw || {};
    var num = t.num != null ? pad3(t.num) : pad3(i + 1);
    return {
      num: num,
      title: (t.title || '').trim() || ('Audio ' + num),
      src: t.src || t.file || ('audio/' + num + '.mp3'),
      transcript: t.transcript || '',
      transcriptFile: t.transcriptFile || '',
      cover: t.cover || '',
      duration: typeof t.duration === 'number' ? t.duration : null,
      demo: !!t.demo
    };
  }

  function loadTracks() {
    var raw = window.TRACKS;

    if (!raw || !raw.length) {
      // tracks.js hali yo'q — JSON'ni sinab ko'ramiz (server orqali ochilgan bo'lsa)
      if (window.fetch) {
        fetch('data/tracks.json')
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            if (j && j.length) { setTracks(j); }
            else { showSetupBanner(); }
          })
          .catch(showSetupBanner);
      } else {
        showSetupBanner();
      }
      return;
    }
    setTracks(raw);
  }

  function setTracks(raw) {
    tracks = raw.map(normalize).sort(function (a, b) {
      return a.num === b.num ? 0 : (a.num < b.num ? -1 : 1);
    });

    if (tracks.length && tracks[0].demo) {
      el.banner.hidden = false;
      el.banner.innerHTML = '<strong>Demo rejimi.</strong> Bu namunaviy ro\'yxat. ' +
        'MP3 fayllaringizni <code>audio/</code> papkasiga, matnlarni <code>transcripts/</code> ' +
        'papkasiga soling va <code>python tools/build_manifest.py</code> ni ishga tushiring.';
    }

    applyFilter('');
    restore();
  }

  function showSetupBanner() {
    el.banner.hidden = false;
    el.banner.innerHTML = '<strong>Ro\'yxat bo\'sh.</strong> MP3 fayllarni <code>audio/</code> ' +
      'papkasiga soling va <code>python tools/build_manifest.py</code> buyrug\'ini ishga tushiring.';
    el.count.textContent = '0 ta audio';
  }

  /* ---------------- ro'yxat ---------------- */

  function applyFilter(q) {
    q = (q || '').trim().toLowerCase();
    var digits = q.replace(/\D/g, '');

    if (!q) {
      view = tracks.slice();
    } else {
      view = tracks.filter(function (t) {
        if (digits && t.num.indexOf(digits) !== -1) return true;
        if (digits && parseInt(t.num, 10) === parseInt(digits, 10)) return true;
        return t.title.toLowerCase().indexOf(q) !== -1;
      });
      // aniq moslik boshida tursin
      if (digits) {
        view.sort(function (a, b) {
          var ax = a.num === pad3(digits) ? 0 : (a.num.indexOf(digits) === 0 ? 1 : 2);
          var bx = b.num === pad3(digits) ? 0 : (b.num.indexOf(digits) === 0 ? 1 : 2);
          return ax - bx || (a.num < b.num ? -1 : 1);
        });
      }
    }

    render(digits);
    el.clear.hidden = !q;
    el.count.textContent = q
      ? (view.length + ' ta natija · jami ' + tracks.length)
      : (tracks.length + ' ta audio');
    el.empty.hidden = view.length > 0 || !tracks.length;
  }

  function render(digits) {
    var html = '';
    for (var i = 0; i < view.length; i++) {
      var t = view[i];
      var num = digits && t.num.indexOf(digits) !== -1
        ? t.num.replace(digits, '<mark>' + digits + '</mark>')
        : t.num;
      var meta = [];
      if (t.duration) meta.push(fmt(t.duration));
      if (t.transcript || t.transcriptFile) meta.push('transkript');

      html += '<li><button type="button" class="row" data-num="' + t.num + '">' +
        '<span class="row-num">' + num + '</span>' +
        (t.cover
          ? '<img class="row-cover" src="' + esc(t.cover) + '" alt="" loading="lazy" decoding="async">'
          : '') +
        '<span class="row-main">' +
        '<span class="row-title">' + esc(t.title) + '</span>' +
        (meta.length ? '<span class="row-meta">' + meta.join(' · ') + '</span>' : '') +
        '</span>' +
        '<svg class="row-ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="7,4 20,12 7,20"/></svg>' +
        '</button></li>';
    }
    el.list.innerHTML = html;
    markCurrent();
  }

  function markCurrent() {
    var rows = el.list.querySelectorAll('.row');
    var num = cur >= 0 ? tracks[cur].num : null;
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('is-current', rows[i].dataset.num === num);
    }
  }

  function indexOfNum(num) {
    for (var i = 0; i < tracks.length; i++) if (tracks[i].num === num) return i;
    return -1;
  }

  /* ---------------- pleyer ---------------- */

  function select(i, autoplay) {
    if (i < 0 || i >= tracks.length) return;
    var same = i === cur;
    cur = i;
    var t = tracks[i];

    if (!same) {
      el.audio.src = t.src;
      el.audio.load();
      cues = [];
      activeCue = -1;
      el.tNow.textContent = '0:00';
      el.tEnd.textContent = t.duration ? fmt(t.duration) : '0:00';
      el.seek.value = 0;
      el.seek.style.setProperty('--p', '0%');
      if (!el.sheet.hidden) openTranscript(true);
    }

    el.nowNum.textContent = t.num;
    el.nowTitle.textContent = t.title;
    if (t.cover) {
      el.nowCover.src = t.cover;
      el.nowCover.hidden = false;
    } else {
      el.nowCover.hidden = true;
      el.nowCover.removeAttribute('src');
    }
    el.sheetTitle.textContent = t.num + ' — ' + t.title;
    document.title = t.num + ' · Audio Arxiv';
    store('track', t.num);
    markCurrent();
    setMedia(t);

    if (autoplay) play();
  }

  function play() {
    var p = el.audio.play();
    if (p && p.catch) {
      p.catch(function (err) {
        if (err && err.name === 'NotAllowedError') return;   // foydalanuvchi hali bosmagan
        toast('Audio ochilmadi: ' + (cur >= 0 ? tracks[cur].src : ''));
      });
    }
  }

  function toggle() {
    if (cur < 0) {
      if (view.length) select(indexOfNum(view[0].num), true);
      return;
    }
    if (el.audio.paused) play(); else el.audio.pause();
  }

  function step(sec) {
    if (cur < 0) return;
    var d = el.audio.duration;
    var next = el.audio.currentTime + sec;
    if (next < 0) next = 0;
    if (isFinite(d) && next > d) next = d;
    el.audio.currentTime = next;
  }

  function go(delta) {
    if (!tracks.length) return;
    var i = cur < 0 ? 0 : cur + delta;
    if (i < 0) { toast('Bu birinchi audio'); return; }
    if (i >= tracks.length) { toast('Bu oxirgi audio'); return; }
    select(i, true);
    scrollToCurrent();
  }

  function scrollToCurrent() {
    var row = el.list.querySelector('.row.is-current');
    if (row && row.scrollIntoView) {
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function setRate(r) {
    // defaultPlaybackRate ham kerak: load() playbackRate ni shunga qaytaradi
    el.audio.defaultPlaybackRate = r;
    el.audio.playbackRate = r;
    if ('preservesPitch' in el.audio) el.audio.preservesPitch = true;
    el.audio.mozPreservesPitch = true;
    el.audio.webkitPreservesPitch = true;
    el.rate.textContent = (r === 1 ? '1' : String(r)) + '×';
    el.rate.classList.toggle('is-on', r !== 1);
    var bs = el.rates.querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) {
      bs[i].classList.toggle('is-on', parseFloat(bs[i].dataset.rate) === r);
    }
    store('rate', r);
  }

  function nudgeRate(dir) {
    var i = RATES.indexOf(el.audio.playbackRate);
    if (i === -1) i = RATES.indexOf(1);
    i = Math.max(0, Math.min(RATES.length - 1, i + dir));
    setRate(RATES[i]);
    toast('Tezlik ' + RATES[i] + '×');
  }

  function setVolume(v) {
    v = Math.max(0, Math.min(1, v));
    el.audio.volume = v;
    el.audio.muted = false;
    store('vol', v);
    toast('Ovoz ' + Math.round(v * 100) + '%');
  }

  /* ---------------- transkript ---------------- */

  function parseCues(text) {
    var lines = String(text).replace(/\r/g, '').split('\n');
    var out = [];
    var re = /^\s*[\[(]?(\d{1,2}):(\d{2})(?::(\d{2}))?[\])]?\s*[-\u2013\u2014:]?\s*(.*)$/;
    var timed = 0;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var m = re.exec(line);
      if (m) {
        var a = parseInt(m[1], 10), b = parseInt(m[2], 10), c = m[3] ? parseInt(m[3], 10) : null;
        var t = c === null ? a * 60 + b : a * 3600 + b * 60 + c;
        out.push({ time: t, text: m[4].trim() });
        timed++;
      } else {
        out.push({ time: null, text: line.trim() });
      }
    }
    return timed >= 2 ? out : null;   // vaqtli qator kam bo'lsa — oddiy matn
  }

  function showTranscript(text) {
    if (!text || !String(text).trim()) {
      el.sheetBody.innerHTML = '<p class="sheet-empty">Bu audio uchun transkript hali qo\'shilmagan.</p>';
      cues = [];
      return;
    }

    var parsed = parseCues(text);
    if (parsed) {
      cues = parsed;
      var html = '';
      for (var i = 0; i < parsed.length; i++) {
        var c = parsed[i];
        html += '<div class="cue" data-t="' + (c.time == null ? '' : c.time) + '">' +
          '<span class="cue-time">' + (c.time == null ? '\u00b7' : fmt(c.time)) + '</span>' +
          '<span class="cue-text"><span class="cue-ink">' + esc(c.text) + '</span></span></div>';
      }
      el.sheetBody.innerHTML = html;
    } else {
      cues = [];
      var paras = String(text).replace(/\r/g, '').split(/\n{2,}/);
      el.sheetBody.innerHTML = paras.map(function (p) {
        return '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>';
      }).join('');
    }
    el.sheetBody.scrollTop = 0;
    activeCue = -1;
  }

  function openTranscript(keepScroll) {
    if (cur < 0) { toast('Avval audio tanlang'); return; }
    var t = tracks[cur];

    el.sheet.hidden = false;
    el.scrim.hidden = false;
    el.transcript.classList.add('is-on');
    el.sheetTitle.textContent = t.num + ' — ' + t.title;

    if (t.transcript) {
      showTranscript(t.transcript);
    } else if (t.transcriptFile && window.fetch) {
      el.sheetBody.innerHTML = '<p class="sheet-empty">Yuklanmoqda…</p>';
      fetch(t.transcriptFile)
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(showTranscript)
        .catch(function () { showTranscript(''); });
    } else {
      showTranscript('');
    }
    if (keepScroll !== true) el.sheetBody.scrollTop = 0;
  }

  function closeTranscript() {
    el.sheet.hidden = true;
    el.scrim.hidden = true;
    el.transcript.classList.remove('is-on');
  }

  function toggleTranscript() {
    if (el.sheet.hidden) openTranscript(); else closeTranscript();
  }

  function syncCue(time) {
    if (!cues.length || el.sheet.hidden) return;
    var idx = -1;
    for (var i = 0; i < cues.length; i++) {
      if (cues[i].time != null && cues[i].time <= time + 0.25) idx = i;
    }
    if (idx === activeCue) return;
    activeCue = idx;
    var nodes = el.sheetBody.querySelectorAll('.cue');
    for (var j = 0; j < nodes.length; j++) {
      var on = j === idx;
      nodes[j].classList.toggle('is-active', on);
      if (on && nodes[j].scrollIntoView) {
        nodes[j].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }

  /* ---------------- Media Session (telefon / naushnik tugmalari) ---------------- */

  function setMedia(t) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: t.num + ' — ' + t.title,
        artist: 'Audio Arxiv',
        artwork: t.cover ? [{ src: t.cover }] : []
      });
      navigator.mediaSession.setActionHandler('play', play);
      navigator.mediaSession.setActionHandler('pause', function () { el.audio.pause(); });
      navigator.mediaSession.setActionHandler('previoustrack', function () { go(-1); });
      navigator.mediaSession.setActionHandler('nexttrack', function () { go(1); });
      navigator.mediaSession.setActionHandler('seekbackward', function () { step(-STEP); });
      navigator.mediaSession.setActionHandler('seekforward', function () { step(STEP); });
    } catch (e) { /* e'tiborsiz */ }
  }

  /* ---------------- hodisalar ---------------- */

  el.search.addEventListener('input', function () { applyFilter(el.search.value); });

  el.search.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (view.length) {
        select(indexOfNum(view[0].num), true);
        el.search.blur();
        scrollToCurrent();
      }
    } else if (e.key === 'Escape') {
      el.search.value = '';
      applyFilter('');
      el.search.blur();
    }
  });

  el.clear.addEventListener('click', function () {
    el.search.value = '';
    applyFilter('');
    el.search.focus();
  });

  el.list.addEventListener('click', function (e) {
    var row = e.target.closest ? e.target.closest('.row') : null;
    if (!row) return;
    var i = indexOfNum(row.dataset.num);
    if (i === cur) { toggle(); return; }
    select(i, true);
  });

  el.play.addEventListener('click', toggle);
  el.prev.addEventListener('click', function () { go(-1); });
  el.next.addEventListener('click', function () { go(1); });
  el.back.addEventListener('click', function () { step(-STEP); });
  el.fwd.addEventListener('click', function () { step(STEP); });

  el.rate.addEventListener('click', function () {
    var willOpen = el.rates.hidden;
    el.rates.hidden = !willOpen;
    el.rate.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });

  el.rates.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button[data-rate]') : null;
    if (!b) return;
    setRate(parseFloat(b.dataset.rate));
  });

  el.transcript.addEventListener('click', toggleTranscript);
  el.sheetClose.addEventListener('click', closeTranscript);
  el.scrim.addEventListener('click', closeTranscript);

  el.sheetBody.addEventListener('click', function (e) {
    var c = e.target.closest ? e.target.closest('.cue') : null;
    if (!c || !c.dataset.t) return;
    el.audio.currentTime = parseFloat(c.dataset.t);
    if (el.audio.paused) play();
  });

  el.helpOpen.addEventListener('click', function () { el.help.hidden = false; });
  el.helpClose.addEventListener('click', function () { el.help.hidden = true; });
  el.help.addEventListener('click', function (e) {
    if (e.target === el.help) el.help.hidden = true;
  });

  function setTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    store('theme', mode);
  }

  el.theme.addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    setTheme(dark ? 'light' : 'dark');
  });

  /* ---- audio hodisalari ---- */

  el.audio.addEventListener('play', function () { document.body.classList.add('is-playing'); });
  el.audio.addEventListener('pause', function () { document.body.classList.remove('is-playing'); });

  el.audio.addEventListener('loadedmetadata', function () {
    el.tEnd.textContent = fmt(el.audio.duration);
    if (cur >= 0 && !tracks[cur].duration && isFinite(el.audio.duration)) {
      tracks[cur].duration = el.audio.duration;
    }
    if (cur < 0) return;
    var pos = parseFloat(store('pos:' + tracks[cur].num) || '0');
    if (pos > 2 && isFinite(el.audio.duration) && pos < el.audio.duration - 2) {
      el.audio.currentTime = pos;
    }
  });

  el.audio.addEventListener('timeupdate', function () {
    var d = el.audio.duration, c = el.audio.currentTime;
    el.tNow.textContent = fmt(c);
    if (!seeking && isFinite(d) && d > 0) {
      var p = (c / d) * 1000;
      el.seek.value = p;
      el.seek.style.setProperty('--p', (p / 10).toFixed(2) + '%');
    }
    syncCue(c);
    // joyni sekundiga bir marta saqlaymiz (har timeupdate'da emas)
    if (cur >= 0 && Math.abs(c - lastSaved) >= 1) {
      lastSaved = c;
      store('pos:' + tracks[cur].num, c);
    }
  });

  el.audio.addEventListener('ended', function () {
    if (cur >= 0) store('pos:' + tracks[cur].num, 0);
    if (cur + 1 < tracks.length) { select(cur + 1, true); scrollToCurrent(); }
    else toast('Ro\'yxat tugadi');
  });

  el.audio.addEventListener('error', function () {
    if (cur < 0 || !el.audio.src) return;
    document.body.classList.remove('is-playing');
    toast('Fayl topilmadi: ' + tracks[cur].src);
  });

  /* ---- seek ---- */

  el.seek.addEventListener('input', function () {
    seeking = true;
    el.seek.style.setProperty('--p', (el.seek.value / 10).toFixed(2) + '%');
    var d = el.audio.duration;
    if (isFinite(d)) el.tNow.textContent = fmt((el.seek.value / 1000) * d);
  });

  el.seek.addEventListener('change', function () {
    seeking = false;
    var d = el.audio.duration;
    if (!isFinite(d) || !d) return;
    el.audio.currentTime = (el.seek.value / 1000) * d;
  });

  /* ---- klaviatura ---- */

  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;

    if (e.key === 'Escape') {
      if (!el.help.hidden) { el.help.hidden = true; return; }
      if (!el.sheet.hidden) { closeTranscript(); return; }
      if (!el.rates.hidden) { el.rates.hidden = true; return; }
    }

    if (typing) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    var k = e.key;

    if (k === '/') { e.preventDefault(); el.search.focus(); el.search.select(); return; }
    if (k === '?') { el.help.hidden = !el.help.hidden; return; }

    switch (k) {
      case ' ':
      case 'Spacebar':
      case 'k': case 'K':
        e.preventDefault(); toggle(); return;

      case 'ArrowLeft': e.preventDefault(); step(-STEP); return;
      case 'ArrowRight': e.preventDefault(); step(STEP); return;
      case 'j': case 'J': step(-STEP); return;
      case 'l': case 'L': step(STEP); return;

      case 'ArrowUp': e.preventDefault(); setVolume(el.audio.volume + 0.1); return;
      case 'ArrowDown': e.preventDefault(); setVolume(el.audio.volume - 0.1); return;

      case 'n': case 'N': go(1); return;
      case 'p': case 'P': go(-1); return;

      case 'm': case 'M':
        el.audio.muted = !el.audio.muted;
        toast(el.audio.muted ? 'Ovoz o\'chirildi' : 'Ovoz yoqildi');
        return;

      case 't': case 'T': toggleTranscript(); return;

      case '[': nudgeRate(-1); return;
      case ']': nudgeRate(1); return;

      case '0':
        if (cur >= 0) { el.audio.currentTime = 0; toast('Boshidan'); }
        return;
    }

    if (k >= '1' && k <= '7') {
      var r = RATES[parseInt(k, 10) - 1];
      setRate(r);
      toast('Tezlik ' + r + '×');
    }
  });

  /* ---------------- boshlang'ich holat ---------------- */

  function restore() {
    var num = store('track');
    if (num) {
      var i = indexOfNum(num);
      if (i !== -1) select(i, false);
    }
    var vol = parseFloat(store('vol'));
    if (isFinite(vol)) el.audio.volume = Math.max(0, Math.min(1, vol));
  }

  (function init() {
    var theme = store('theme');
    if (theme) {
      document.documentElement.setAttribute('data-theme', theme);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
    }

    var r = parseFloat(store('rate'));
    setRate(RATES.indexOf(r) !== -1 ? r : 1);

    syncPlayerHeight();
    window.addEventListener('resize', syncPlayerHeight);
    if (window.ResizeObserver) {
      new ResizeObserver(syncPlayerHeight).observe(el.player);
    }

    loadTracks();
  })();
})();
