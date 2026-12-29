'use strict';
/* ريموت سامسونج — تطبيق أندرويد بيحوّل الموبايل لريموت بالأشعة تحت الحمرا
   لشاشات سامسونج. الأوامر كلها من أكواد سامسونج المنشورة (NEC، عنوان 07 07)
   وبتتبعت من باعث الأشعة اللي في الموبايل عن طريق جسر جافا اسمه AndroidIR. */

const APP_VERSION = 5;
const APK_URL = 'https://github.com/abrahammohamed143-bit/samsung-remote/releases/latest/download/samsung-remote.apk';
const VERSION_URL = 'https://abrahammohamed143-bit.github.io/samsung-remote/version.json';

/* ============================ تخزين ============================ */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

/* مخزن تلات طبقات: ملف JSON في مجلد التطبيق ← SharedPreferences ← متصفح التطبيق.
   اللي في أندرويد بيفضل بعد قفل التطبيق أو تحديثه، وبنقرأ منه الأول. */
const Store = {
  bridge() {
    if (typeof window === 'undefined' || !window.AndroidIR) return null;
    try {
      const b = window.AndroidIR;
      return (typeof b.fileGet === 'function' || typeof b.storeGet === 'function') ? b : null;
    } catch (e) { return null; }
  },
  get(k, d) {
    const b = this.bridge();
    if (b) {
      try {
        const raw = b.fileGet ? b.fileGet(k) : null;
        if (raw) {
          try {
            const v = JSON.parse(raw);
            if (b.storeSet) { try { b.storeSet(k, raw); } catch (e) {} }
            return v;
          } catch (e) {}
        }
      } catch (e) {}
      try {
        const raw = b.storeGet ? b.storeGet(k) : null;
        if (raw) {
          try {
            const v = JSON.parse(raw);
            if (b.fileSet) { try { b.fileSet(k, raw); } catch (e) {} }
            return v;
          } catch (e) {}
        }
      } catch (e) {}
    }
    const fallback = LS.get(k, d);
    if (b && fallback !== null && fallback !== undefined) {
      try {
        const raw = JSON.stringify(fallback);
        if (b.storeSet) b.storeSet(k, raw);
        if (b.fileSet) b.fileSet(k, raw);
      } catch (e) {}
    }
    return fallback;
  },
  set(k, v) {
    LS.set(k, v);
    const b = this.bridge();
    if (b) {
      try { const raw = JSON.stringify(v); if (b.storeSet) b.storeSet(k, raw); if (b.fileSet) b.fileSet(k, raw); } catch (e) {}
    }
  },
  del(k) {
    LS.del(k);
    const b = this.bridge();
    if (b) { try { if (b.storeDel) b.storeDel(k); if (b.fileDel) b.fileDel(k); } catch (e) {} }
  },
};

/* ============================ الإرسال ============================ */
const IR = {
  bridge: null,
  init() { this.bridge = (typeof window !== 'undefined' && window.AndroidIR) ? window.AndroidIR : null; },
  status() {
    if (!this.bridge) return { has: false, freqs: [], api: 0, app: 'browser' };
    try { return JSON.parse(this.bridge.status()); } catch (e) { return { has: false, freqs: [], api: 0, app: 'unknown' }; }
  },
  send(pattern, freq) {
    if (!this.bridge) return false;
    try { return this.bridge.transmit(pattern.join(','), freq || 38000); } catch (e) { return false; }
  },
  buzz(ms) {
    if (this.bridge) { try { this.bridge.vibrate(ms || 14); } catch (e) {} }
    else if (navigator.vibrate) { try { navigator.vibrate(ms || 14); } catch (e) {} }
  },
};

/* ====================== توليد نبضات NEC ======================
   NEC: تردد ٣٨ كيلوهرتز. هيدر ٩٠٠٠/٤٥٠٠ ميكروثانية، البت ٥٦٠ + (٥٦٠ = صفر
   أو ١٦٩٠ = واحد)، والبتات بتتبعت من الأقل للأهم (LSB) في كل بايت.
   الفريم = عنوان + عنوان + أمر + مقلوب الأمر (سامسونج بتستخدم ١٦ بت عنوان:
   E0 E0، والأمر بعده). */
function irPattern(a1, a2, cmd, header) {
  const bytes = [a1 & 255, a2 & 255, cmd & 255, (~cmd) & 255];
  /* سامسونج بتبدأ الفريم بـ ٤.٥ مللي / ٤.٥ مللي (مش ٩/٤.٥ زي NEC).
     البت نفسه زي NEC: ٥٦٠ + (٥٦٠ = صفر أو ١٦٩٠ = واحد)، من الأقل للأهم. */
  const p = (header === 'nec') ? [9000, 4500] : [4500, 4500];
  for (let i = 0; i < 4; i++) {
    const b = bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      p.push(560);
      p.push((b >> bit) & 1 ? 1690 : 560);
    }
  }
  p.push(560);
  p.push(40000);
  return p;
}

/* NEC العادي (زي شاشة ATA) — بنستخدمه بس كبديل في شاشة التجريب */
function necPattern(a1, a2, cmd) { return irPattern(a1, a2, cmd, 'nec'); }
/* سامسونج: الهيدر ٤٥٠٠/٤٥٠٠ */
function samsungPattern(a1, a2, cmd, header) { return irPattern(a1, a2, cmd, header || 'samsung'); }

/* عنوان سامسونج: 0xE0 0xE0 (اللي بيتكتب في الملفات 07 07 بالعكس). */
const SAMSUNG_ADDR = [0xE0, 0xE0];

/* خريطة سامسونج الافتراضية: كل قيمة هي البايت اللي بيتبعت على الهوا.
   الأرقام دي متأخدة من أكواد سامسونج المنشورة (Flipper-IRDB + irdb) ومتأكد
   منها على الأكواد المعروفة زي الباور 40 والفويس 07... شوف data/samsung.json. */
const DEFAULT_CMDS = {
  power: 0x40, power_off: 0x19, source: 0x80,
  num1: 0x20, num2: 0xA0, num3: 0x60, num4: 0x10, num5: 0x90,
  num6: 0x50, num7: 0x30, num8: 0xB0, num9: 0x70, num0: 0x88,
  prech: 0xC8, ttx: 0x34,
  vol_up: 0xE0, vol_dn: 0xD0, mute: 0xF0,
  ch_up: 0x48, ch_dn: 0x08, chlist: 0xD6,
  menu: 0x58, home: 0x9E, guide: 0xF2, info: 0xF8, tools: 0xD2,
  up: 0x06, down: 0x86, left: 0xA6, right: 0x46, ok: 0x16,
  back: 0x1A, exit: 0xB4,
  play: 0xE2, pause: 0x52, stop: 0x62, rew: 0xA2, ff: 0x12, rec: 0x92,
  red: 0x36, green: 0x28, yellow: 0xA8, blue: 0x68,
  p_mode: 0x14, s_mode: 0xD4, psize: 0x7C, subt: 0xA4, emanual: 0xFC,
  sleep: 0xC0, hdmi1: 0x97, hdmi2: 0x7D, hdmi3: 0x43, hdmi4: 0xA3,
  tv: 0xBE, netflix: 0xCF, prime: 0x2F, search: 0xCE, mic: 0xBF,
  browser: 0xEC, keypad: 0x4B, sports: 0x1D, ambient: 0x6F,
};

function defaultSaved() {
  return { p: 'nec', hdr: 'samsung', a: SAMSUNG_ADDR.slice(), c: Object.assign({}, DEFAULT_CMDS), o: {}, flip: false, powerVar: 0x40 };
}

/* ============================ الحالة ============================ */
const S = {
  data: null,
  view: 'remote',
  sentCount: 0,
  run: { on: false, paused: false, step: -1, plan: [], timer: null, cur: null },
  saved: null,
  assign: { step: 'list', key: null },
};

function toast(msg, ms) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms || 2200);
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

function hex2(n) { return (n < 16 ? '0' : '') + n.toString(16).toUpperCase(); }

/* ============================ الريموت ============================ */
/* كل زر هنا بيقابل زر في ريموت سامسونج الأصلي بنفس الترتيب.
   k = مفتاح في خريطة الأوامر. لو الأمر مش موجود الزر بيبان باهت. */
const SLOTS = {
  power:     { label: 'باور', sub: 'POWER', k: 'power', cls: 'power' },
  source:    { label: 'مصدر', sub: 'SOURCE', k: 'source' },

  num1:      { label: '1', k: 'num1' },
  num2:      { label: '2', k: 'num2' },
  num3:      { label: '3', k: 'num3' },
  num4:      { label: '4', k: 'num4' },
  num5:      { label: '5', k: 'num5' },
  num6:      { label: '6', k: 'num6' },
  num7:      { label: '7', k: 'num7' },
  num8:      { label: '8', k: 'num8' },
  num9:      { label: '9', k: 'num9' },
  ttx:       { label: 'TTX', sub: 'MIX', k: 'ttx' },
  num0:      { label: '0', k: 'num0' },
  prech:     { label: 'PRE-CH', k: 'prech' },

  vol_up:    { label: '+', sub: 'VOL', k: 'vol_up' },
  ch_up:     { label: '▲', sub: 'CH', k: 'ch_up' },
  mute:      { label: 'كتم', sub: 'MUTE', k: 'mute' },
  chlist:    { label: 'CH LIST', k: 'chlist' },
  vol_dn:    { label: '−', sub: 'VOL', k: 'vol_dn' },
  ch_dn:     { label: '▼', sub: 'CH', k: 'ch_dn' },

  menu:      { label: 'MENU', k: 'menu' },
  home:      { label: 'هوم', sub: 'SMART HUB', k: 'home' },
  guide:     { label: 'GUIDE', k: 'guide' },
  info:      { label: 'INFO', k: 'info' },

  up:        { label: '▲', k: 'up' },
  tools:     { label: 'TOOLS', k: 'tools' },
  left:      { label: '◀', k: 'left' },
  ok:        { label: 'OK', k: 'ok', cls: 'ok' },
  right:     { label: '▶', k: 'right' },
  back:      { label: 'رجوع', sub: 'RETURN', k: 'back' },
  down:      { label: '▼', k: 'down' },
  exit:      { label: 'خروج', sub: 'EXIT', k: 'exit' },

  rew:       { label: '◀◀', k: 'rew' },
  play:      { label: '⏯', k: 'play' },
  ff:        { label: '▶▶', k: 'ff' },
  stop:      { label: '⏹', k: 'stop' },

  red:       { label: 'A', k: 'red', cls: 'c-red' },
  green:     { label: 'B', k: 'green', cls: 'c-green' },
  yellow:    { label: 'C', k: 'yellow', cls: 'c-yellow' },
  blue:      { label: 'D', k: 'blue', cls: 'c-blue' },

  p_mode:    { label: 'P.MODE', k: 'p_mode' },
  s_mode:    { label: 'S.MODE', k: 's_mode' },
  psize:     { label: 'P.SIZE', k: 'psize' },
  subt:      { label: 'SUBT.', k: 'subt' },

  hdmi1:     { label: 'HDMI 1', k: 'hdmi1' },
  hdmi2:     { label: 'HDMI 2', k: 'hdmi2' },
  hdmi3:     { label: 'HDMI 3', k: 'hdmi3' },
  hdmi4:     { label: 'HDMI 4', k: 'hdmi4' },

  tv:        { label: 'TV', k: 'tv' },
  netflix:   { label: 'NETFLIX', k: 'netflix' },
  prime:     { label: 'PRIME', k: 'prime' },
  search:    { label: 'بحث', sub: 'SEARCH', k: 'search' },
  mic:       { label: 'MIC', k: 'mic' },
  browser:   { label: 'ويب', sub: 'WEB', k: 'browser' },
  emanual:   { label: 'E-MAN', sub: 'E-MANUAL', k: 'emanual' },
  sleep:     { label: 'SLEEP', k: 'sleep' },
  sports:    { label: 'SPORTS', k: 'sports' },
  keypad:    { label: '123', k: 'keypad' },
  ambient:   { label: 'AMBIENT', k: 'ambient' },
  pause:     { label: '⏸', k: 'pause' },
  rec:       { label: 'REC', k: 'rec' },
  power_off: { label: 'إطفاء', sub: 'POWER OFF', k: 'power_off' },
};

const SLOT_ORDER = Object.keys(SLOTS);

/* الأمر اللي بيتحسب للزر: تعديل المستخدم ← تبديل الأسهم ← الخريطة */
function slotCmd(id) {
  const o = (S.saved && S.saved.o) || {};
  if (o[id] != null) return o[id];
  const d = SLOTS[id];
  if (!d || !d.k) return null;
  let k = d.k;
  if (S.saved && S.saved.flip && (k === 'left' || k === 'right')) k = k === 'left' ? 'right' : 'left';
  const v = S.saved && S.saved.c ? S.saved.c[k] : null;
  return v == null ? null : v;
}

function fireCmd(cb, addr, header) {
  if (cb == null) return false;
  const a = addr || S.saved.a;
  const pattern = samsungPattern(a[0], a[1], cb, header || S.saved.hdr || 'samsung');
  const freq = 38000;
  const ok = IR.send(pattern, freq);
  IR.buzz(14);
  return ok;
}

function pressSlot(id) {
  const cmd = slotCmd(id);
  if (cmd == null) {
    toast('الزر ده مش متظبط — ظبطه من الإعدادات ← ظبط الأزرار', 2200);
    return;
  }
  const ok = fireCmd(cmd);
  IR.buzz(16);
  S.sentCount = (S.sentCount || 0) + 1;
  try { if (window.AndroidIR && typeof window.AndroidIR.noteByte === 'function') window.AndroidIR.noteByte(cmd); } catch (e) {}
  if (!ok) toast('مفيش باعث أشعة — افتح التطبيق على الموبايل (' + hex2(cmd) + ')', 2200);
  else toast('اتبعت ' + hex2(cmd), 900);
}

function slotBtn(id, extra) {
  const d = SLOTS[id] || { label: id };
  const off = slotCmd(id) == null;
  const b = el('button', 'rm-btn ' + (d.cls || '') + ' ' + (extra || '') + (off ? ' off' : ''));
  const lbl = d.label || '';
  b.innerHTML = (lbl ? '<span>' + lbl + '</span>' : '<span class="dot"></span>') + (d.sub ? '<small>' + d.sub + '</small>' : '');
  b.onclick = () => pressSlot(id);
  return b;
}

function rmRow(ids) {
  const r = el('div', 'rm-row');
  ids.forEach((id) => { if (id) r.appendChild(slotBtn(id)); });
  return r;
}

function paintRemote() {
  const app = document.getElementById('app');
  app.innerHTML = '';

  const wrap = el('div', 'rm');

  const rounds = el('div', 'rm-rounds');
  rounds.appendChild(slotBtn('power'));
  rounds.appendChild(slotBtn('source'));
  wrap.appendChild(rounds);

  wrap.appendChild(rmRow(['num1', 'num2', 'num3']));
  wrap.appendChild(rmRow(['num4', 'num5', 'num6']));
  wrap.appendChild(rmRow(['num7', 'num8', 'num9']));
  wrap.appendChild(rmRow(['ttx', 'num0', 'prech']));

  const rock = el('div', 'rm-rock');
  ['vol_up', 'ch_up', 'mute', 'chlist', 'vol_dn', 'ch_dn'].forEach((id) => rock.appendChild(slotBtn(id)));
  wrap.appendChild(rock);

  wrap.appendChild(rmRow(['menu', 'home', 'guide', 'info']));

  const grid = el('div', 'rm-grid3');
  grid.appendChild(el('span', 'rm-blank'));
  grid.appendChild(slotBtn('up'));
  grid.appendChild(slotBtn('tools'));
  grid.appendChild(slotBtn('left'));
  grid.appendChild(slotBtn('ok'));
  grid.appendChild(slotBtn('right'));
  grid.appendChild(slotBtn('back'));
  grid.appendChild(slotBtn('down'));
  grid.appendChild(slotBtn('exit'));
  wrap.appendChild(grid);

  wrap.appendChild(rmRow(['rew', 'play', 'ff', 'stop']));
  wrap.appendChild(rmRow(['pause', 'rec', 'sleep', 'sports']));

  const cols = el('div', 'rm-colors');
  ['red', 'green', 'yellow', 'blue'].forEach((id) => cols.appendChild(slotBtn(id)));
  wrap.appendChild(cols);

  wrap.appendChild(rmRow(['p_mode', 's_mode', 'psize', 'subt']));
  wrap.appendChild(rmRow(['hdmi1', 'hdmi2', 'hdmi3', 'hdmi4']));
  wrap.appendChild(rmRow(['tv', 'netflix', 'prime', 'keypad']));
  wrap.appendChild(rmRow(['search', 'mic', 'browser', 'emanual']));
  wrap.appendChild(rmRow(['ambient', 'power_off']));

  app.appendChild(wrap);

  const off = SLOT_ORDER.filter((id) => slotCmd(id) == null).length;
  const foot = el('div', 'card');
  foot.style.marginTop = '12px';
  foot.appendChild(el('p', 'muted small', 'كود سامسونج: ' + hex2(S.saved.a[0]) + ' ' + hex2(S.saved.a[1]) + ' · NEC · باور ' + hex2(S.saved.c.power) +
    (off ? ' — ' + off + ' زر مش متظبط (باهت) وبيتظبط من الإعدادات' : '')));
  const ed = el('button', 'btn ghost sm', 'ظبط الأزرار');
  ed.onclick = () => { S.assign = { step: 'list', key: null }; S.view = 'assign'; paint(); };
  foot.appendChild(ed);
  app.appendChild(foot);

  paintGear();
}

/* ============================ ظبط الأزرار ============================ */
const BUTTON_ORDER = SLOT_ORDER.map((id) => [id, (SLOTS[id] && (SLOTS[id].label || id)) || id]);

/* أوامر زيادة من جدول IvanGlinkin (Samsung/TV) مش موجودة في المجموعة الأولى */
const EXTRA_CMDS = [
  { k: 'dash', ar: 'شرطة -/--', b: 0xC4 },
  { k: 'dma', ar: 'DMA', b: 0xC6 },
  { k: 'emode', ar: 'E-MODE', b: 0x29 },
  { k: 'hdmi', ar: 'HDMI', b: 0xD1 },
  { k: 'srs', ar: 'SRS (صوت)', b: 0x76 },
  { k: 'tv_alt', ar: 'TV (نسخة تانية)', b: 0xD8 },
  { k: 'rgyb', ar: 'ألوان RGYB', b: 0x73 },
  { k: 'playpause', ar: 'تشغيل/إيقاف مدمج', b: 0x9D },
  { k: 'extra1', ar: 'إكسترا ١ (Okko)', b: 0x5B },
  { k: 'extra2', ar: 'إكسترا ٢ (ivi)', b: 0xDB },
  { k: 'extra3', ar: 'إكسترا ٣ (megogo)', b: 0x3B },
];

function catalog() {
  const base = (S.data && S.data.commands && S.data.commands.length)
    ? S.data.commands.slice()
    : Object.keys(DEFAULT_CMDS).map((k) => ({ k, b: DEFAULT_CMDS[k], ar: k }));
  EXTRA_CMDS.forEach((c) => { if (!base.some((x) => x.b === c.b)) base.push(c); });
  return base;
}

function candidatesFor(key) {
  const d = SLOTS[key];
  const out = [];
  const push = (nm, b, note) => {
    if (b == null) return;
    if (out.some((x) => x[1] === b)) return;
    out.push([nm, b, note || '']);
  };
  const cur = slotCmd(key);
  if (cur != null) push('اللي متظبط دلوقتي', cur, '');
  /* البدائل اللي بتختلف من ريموت سامسونج للتاني */
  const variants = (S.data && S.data.variants && S.data.variants[d.k]) || [];
  variants.forEach((v) => push(v.ar || ('بديل ' + hex2(v.b)), v.b, v.note || ''));
  if (d.k === 'power') { push('باور (البديل الحديث)', 0x67, 'ريمونات سامسونج ٢٠١٩ وما بعدها'); push('إطفاء بس', 0x19, ''); }
  if (d.k === 'menu') push('MENU بديل', 0x1A, '');
  if (d.k === 'info') push('INFO بديل', 0x98, '');
  return out;
}

function paintAssign() {
  const app = document.getElementById('app');
  app.innerHTML = '';
  const A = S.assign || { step: 'list', key: null };

  const back = el('button', 'btn ghost sm', '‹ رجوع للريموت');
  back.style.marginBottom = '10px';
  back.onclick = () => { S.assign = { step: 'list', key: null }; S.view = 'remote'; paint(); };
  app.appendChild(back);

  const labelOf = (k) => (BUTTON_ORDER.find((x) => x[0] === k) || [k, k])[1];

  if (A.step === 'list') {
    const card = el('div', 'card');
    card.appendChild(el('h2', null, 'ظبط الأزرار'));
    card.appendChild(el('p', 'muted small', 'دوس على أي زر عشان تختار الأمر اللي بيبعته. جوه شاشة الزر تقدر تجرّب أي أمر من أوامر سامسونج وتشوفه بيحصل على الشاشة قبل ما تثبّته. التعديل بيتحفظ على الجهاز.'));
    SLOT_ORDER.forEach((key) => {
      const cur = slotCmd(key);
      const tag = cur == null ? 'مش متظبط' : '<span style="font-family:ui-monospace,monospace;direction:ltr">' + hex2(cur) + '</span>';
      const edited = (S.saved.o && S.saved.o[key] != null) ? ' ✎' : '';
      const b = el('button', 'btn ghost sm', '<span>' + labelOf(key) + '</span><span>' + tag + edited + '</span>');
      b.style.marginTop = '8px';
      b.style.justifyContent = 'space-between';
      if (cur == null) b.style.opacity = '.75';
      b.onclick = () => { S.assign = { step: 'pick', key }; paint(); };
      card.appendChild(b);
    });
    app.appendChild(card);
    paintGear();
    return;
  }

  const key = A.key;
  const label = labelOf(key);
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'زر «' + label + '»'));
  card.appendChild(el('p', 'muted small', 'دوس «جرّب» على أي أمر: الأمر بيتبعت للشاشة على طول وإنت واقف هنا، ومش بيتغيّر أي إعداد. اللي يشتغل على شاشتك دوس «استخدمه» عشان يتحفظ للزر ده.'));

  const cur = slotCmd(key);
  const curLine = el('div', 'muted small');
  curLine.style.marginBottom = '8px';
  curLine.innerHTML = 'الزر دلوقتي بيبعت: ' + (cur == null ? 'مفيش — جرّب الأوامر تحت واختار اللي بيعمل اللي إنت عايزه' : '<b style="font-family:ui-monospace,monospace;direction:ltr">' + hex2(cur) + '</b>');
  card.appendChild(curLine);

  const fireRow = (name, cb, note) => {
    const isCur = cur === cb;
    const row = el('div', 'cmd-row' + (isCur ? ' cur' : ''));
    row.innerHTML = '<span class="cmd-name">' + String(name) + (note ? ' <small class="muted">' + note + '</small>' : '') + '</span>' +
                    '<span class="cmd-hex">' + hex2(cb) + '</span>';
    const t = el('button', 'btn ghost xs', 'جرّب');
    t.onclick = (ev) => {
      ev.stopPropagation();
      const ok = fireCmd(cb);
      row.classList.add('tried');
      toast((ok ? 'اتبعت: ' : 'مفيش باعث أشعة — ') + name + ' = ' + hex2(cb), 1800);
    };
    const u = el('button', 'btn primary xs', isCur ? '✓' : 'استخدمه');
    u.onclick = (ev) => {
      ev.stopPropagation();
      S.saved.o = S.saved.o || {};
      S.saved.o[key] = cb;
      Store.set('sr.saved', S.saved);
      toast('اتظبط: ' + label + ' = ' + name + ' (' + hex2(cb) + ')', 2000);
      S.assign = { step: 'list', key: null };
      paint();
    };
    row.appendChild(t);
    row.appendChild(u);
    return row;
  };

  const cands = candidatesFor(key);
  if (cands.length) {
    card.appendChild(el('h3', null, 'المرشحين'));
    const cw = el('div');
    cands.forEach(([nm, cb, note]) => cw.appendChild(fireRow(nm, cb, note)));
    card.appendChild(cw);
  }

  const all = catalog();
  card.appendChild(el('h3', null, 'كل أوامر سامسونج (' + all.length + ')'));

  const wrap = el('div');
  wrap.style.maxHeight = '44vh';
  wrap.style.overflowY = 'auto';
  all.forEach((c) => wrap.appendChild(fireRow((c.ar || c.k) + ' · ' + c.k, c.b, '')));
  card.appendChild(wrap);

  if (S.saved.o && S.saved.o[key] != null) {
    const reset = el('button', 'btn danger sm', 'رجّع الأمر الأصلي');
    reset.style.marginTop = '10px';
    reset.onclick = () => {
      delete S.saved.o[key];
      Store.set('sr.saved', S.saved);
      toast('رجع للأصل', 1400);
      S.assign = { step: 'list', key: null };
      paint();
    };
    card.appendChild(reset);
  }
  app.appendChild(card);
  paintGear();
}

/* ==================== جرّب أكواد الباور ==================== */
/* كل الأوامر اللي بتتشبه تكون باور سامسونج في المصدرين، بالبايت اللي بيتبعت
   فعلاً على الهوا. أول واحد هو الافتراضي، والباقي بدائل للشاشات المختلفة. */
const POWER_TRIES = [
  /* مرتبة بالأرجح: الأول هو اللي في أغلب شاشات سامسونج، وبعده البدائل.
     كل صف بيبعت فريم سامسونج كامل (هيدر ٤٥٠٠/٤٥٠٠) إلا اللي مكتوب غير كده. */
  { a: [0xE0, 0xE0], b: 0x40, hdr: 'samsung', ar: 'الباور المعتاد (تبديل)', note: 'E0 E0 40 BF · أمر 02' },
  { a: [0xE0, 0xE0], b: 0x02, hdr: 'samsung', ar: 'أمر 02 زي ما هو', note: 'E0 E0 02 FD' },
  { a: [0xE0, 0xE0], b: 0x67, hdr: 'samsung', ar: 'باور الريمونات الحديثة', note: 'E0 E0 67 98 · أمر E6' },
  { a: [0xE0, 0xE0], b: 0x99, hdr: 'samsung', ar: 'تشغيل بس (Power on)', note: 'E0 E0 99 66 · أمر 99' },
  { a: [0xE0, 0xE0], b: 0x19, hdr: 'samsung', ar: 'إطفاء بس (Standby)', note: 'E0 E0 19 E6 · أمر 98' },
  { a: [0xE0, 0xE0], b: 0x98, hdr: 'samsung', ar: 'أمر 98 زي ما هو', note: 'E0 E0 98 67' },
  { a: [0xE0, 0xE0], b: 0xE6, hdr: 'samsung', ar: 'أمر E6 زي ما هو', note: 'E0 E0 E6 19' },
  { a: [0xE0, 0xE0], b: 0xC4, hdr: 'samsung', ar: 'باور C4', note: 'E0 E0 C4 3B · مكتوب -/-- في عيّنات IvanGlinkin، وباور في شاشات تانية' },
  { a: [0xE0, 0xE0], b: 0x5A, hdr: 'samsung', ar: 'باور 5A', note: 'E0 E0 5A A5 · من قوايم سامسونج التانية' },
  { a: [0xE0, 0xE0], b: 0x0A, hdr: 'samsung', ar: 'باور 0A', note: 'E0 E0 0A F5' },
  { a: [0xE0, 0xE0], b: 0x0B, hdr: 'samsung', ar: 'باور 0B', note: 'E0 E0 0B F4' },
  { a: [0xE0, 0xE0], b: 0x40, hdr: 'nec', ar: 'نفس الباور بهيدر NEC', note: 'E0 E0 40 BF بهيدر ٩٠٠٠/٤٥٠٠ (نسخة ١ و٢) — لو الشاشة بتقبل الاتنين' },
];

function powerTries() {
  if (S.data && S.data.power_candidates && S.data.power_candidates.length) return S.data.power_candidates;
  return POWER_TRIES;
}

/* تشخيص مباشر من الجسر: هل فيه باعث، الترددات، ونتيجة آخر إرسال. */
function diagInfo() {
  const b = (typeof window !== 'undefined') ? window.AndroidIR : null;
  const d = { has: false, app: 'browser', freqs: [], device: '', ok: 0, fail: 0, lastError: null, lastLen: 0, lastFreq: 0, lastByte: -1, lastAt: 0, full: false };
  if (b) {
    try {
      if (typeof b.diag === 'function') { Object.assign(d, JSON.parse(b.diag())); d.full = true; }
      else if (typeof b.status === 'function') { Object.assign(d, JSON.parse(b.status())); }
      d.app = 'android';
    } catch (e) { d.err = String(e); d.app = 'android'; }
  }
  d.sent = S.sentCount || 0;
  return d;
}

function sendByte(b, label, addr, header) {
  const ok = fireCmd(b, addr, header);
  S.sentCount = (S.sentCount || 0) + 1;
  try { if (window.AndroidIR && typeof window.AndroidIR.noteByte === 'function') window.AndroidIR.noteByte(b); } catch (e) {}
  toast((ok ? 'اتبعت ' : 'مفيش باعث — ') + hex2(b) + (label ? ' · ' + label : ''), 1600);
  return ok;
}

function usePower(b, label, addr, header) {
  if (addr) S.saved.a = [addr[0], addr[1]];
  S.saved.hdr = header || 'samsung';
  S.saved.c.power = b;
  S.saved.o = S.saved.o || {};
  delete S.saved.o.power;
  Store.set('sr.saved', S.saved);
  toast('الباور بقى ' + hex2(b) + (label ? ' · ' + label : ''), 2200);
  S.view = 'remote';
  paint();
}

function paintCodes() {
  const app = document.getElementById('app');
  app.innerHTML = '';

  const back = el('button', 'btn ghost sm', '‹ رجوع للريموت');
  back.style.marginBottom = '10px';
  back.onclick = () => { stopRun(); S.view = 'remote'; paint(); };
  app.appendChild(back);

  const d = diagInfo();

  /* ---------- التشخيص ---------- */
  const dg = el('div', 'card');
  dg.appendChild(el('h2', null, 'التشخيص'));
  const line = (k, v, cls) => {
    const r = el('div', 'kv');
    r.appendChild(el('b', null, k));
    const s = el('span', null, v);
    if (cls) s.className = cls;
    r.appendChild(s);
    dg.appendChild(r);
  };
  if (d.app === 'browser') {
    dg.appendChild(el('p', 'warn', 'انت فاتح النسخة اللي في المتصفح. الإرسال بالأشعة بيشتغل بس جوه تطبيق الأندرويد — نزّل الـ APK من اللينك اللي فوق.'));
    const dl = el('button', 'btn primary sm', 'نزّل التطبيق (APK)');
    dl.onclick = () => { window.location.href = APK_URL; };
    dg.appendChild(dl);
  }
  line('المكان', d.app === 'android' ? 'جوه التطبيق ✓' : 'المتصفح');
  line('باعث الأشعة', d.has ? 'موجود ✓' : (d.app === 'browser' ? 'مش متاح في المتصفح' : 'مش موجود ✗'));
  if (d.device) line('الجهاز', d.device);
  if (d.freqs && d.freqs.length) line('الترددات المدعومة', d.freqs.join(' / '));
  line('إرسالات ناجحة', String(d.ok || 0) + ((d.app === 'android' && !d.full) ? ' (التفاصيل محتاجة النسخة الجديدة)' : ''));
  line('إرسالات فاشلة', String(d.fail || 0));
  line('محاولات من الواجهة', String(d.sent || 0));
  if (d.lastAt) {
    const t = new Date(d.lastAt);
    line('آخر إرسال', hex2(d.lastByte >= 0 ? d.lastByte : 0) + ' · نمط ' + d.lastLen + ' · ' + d.lastFreq + 'Hz · ' + t.toLocaleTimeString('ar-EG'));
  }
  if (d.lastError) line('آخر خطأ', String(d.lastError), 'warn-inline');
  if (d.err) line('خطأ الجسر', d.err, 'warn-inline');

  const rf = el('button', 'btn ghost sm', 'حدّث التشخيص');
  rf.style.marginTop = '10px';
  rf.onclick = () => paintCodes();
  dg.appendChild(rf);
  app.appendChild(dg);

  /* ---------- أكواد الباور ---------- */
  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'أكواد الباور'));
  card.appendChild(el('p', 'muted small', 'دوس «جرّب» على كل واحد وانت واقف قصاد الشاشة. اللي يفتح أو يقفل الشاشة دوس «استخدمه» عشان يبقى زر الباور. كل زر بيبعت فريم سامسونج كامل (عنوان ' + hex2(S.saved.a[0]) + ' ' + hex2(S.saved.a[1]) + ' + الأمر).'));

  powerTries().forEach((c, i) => {
    const addr = c.a || [0xE0, 0xE0];
    const isCur = S.saved.c.power === c.b && S.saved.a[0] === addr[0] && S.saved.a[1] === addr[1];
    const row = el('div', 'pw-row' + (isCur ? ' cur' : ''));
    const info = el('div', 'pw-info');
    info.innerHTML = '<span class="pw-num">' + (i + 1) + '</span>' +
      '<b>0x' + hex2(c.b) + '</b>' +
      '<span>' + (c.ar || '') + '</span>' +
      '<small class="muted">' + (c.note || '') + '</small>';
    const t = el('button', 'btn primary pw-try', 'جرّب');
    t.onclick = () => { sendByte(c.b, c.ar, addr, c.hdr); };
    const u = el('button', 'btn ghost pw-use', isCur ? '✓' : 'استخدمه');
    u.onclick = () => usePower(c.b, c.ar, addr, c.hdr);
    row.appendChild(info);
    row.appendChild(t);
    row.appendChild(u);
    card.appendChild(row);
  });
  app.appendChild(card);

  /* ---------- كل أوامر سامسونج ---------- */
  const all = el('div', 'card');
  all.appendChild(el('h2', null, 'كل أكواد سامسونج'));
  all.appendChild(el('p', 'muted small', 'كل أمر ظهر في المصادر اللي استخدمتها (' + catalog().length + ' أمر) بنفس ترتيب فريم سامسونج: العنوان ' + hex2(0xE0) + ' ' + hex2(0xE0) + ' + البايت + مقلوبه. دوس «جرّب» على أي واحد — مش لازم يكون باور، أي أمر بيتبعت زي ما هو. لو الشاشة عملت أي حاجة قولي رقمه.'));
  const list = el('div', 'cmd-list');
  catalog().forEach((c, i) => {
    const row = el('div', 'cmd-row2');
    const nm = el('span', 'cmd-name');
    nm.innerHTML = '<i class="cmd-num">' + (i + 1) + '</i> ' + (c.ar || c.k);
    const hx = el('span', 'cmd-hex');
    hx.textContent = '0x' + hex2(c.b);
    const t = el('button', 'btn primary xs', 'جرّب');
    t.onclick = () => { sendByte(c.b, c.ar); };
    row.appendChild(nm);
    row.appendChild(hx);
    row.appendChild(t);
    list.appendChild(row);
  });
  all.appendChild(list);
  app.appendChild(all);

  app.appendChild(runCard());

  paintGear();
}

/* ---------- جرّب الكل: بيمشي لوحده على كل الاحتمالات ---------- */
const RUN_MS = 2500;

/* ترتيب الجولة:
   ١) أكواد الباور المعروفة على عنوان سامسونج (07 07) — الأرجح الأول.
   ٢) بعدها كل عنوان من 00 لـ FF بأمر الباور المعتاد (40). */
function buildRunPlan() {
  const plan = [];
  powerTries().forEach((c) => plan.push({ a: c.a || [0xE0, 0xE0], b: c.b, hdr: c.hdr || 'samsung', label: c.ar }));
  for (let a = 0; a < 256; a++) {
    if (a === 0xE0) continue;
    plan.push({ a: [a, a], b: 0x40, hdr: 'samsung', label: 'عنوان ' + hex2(a) + ' بأمر الباور المعتاد' });
  }
  return plan;
}

function startRun() {
  stopRun();
  S.run = { on: true, paused: false, step: -1, plan: buildRunPlan(), timer: null, cur: null };
  paintCodes();
  runStep();
}

function runStep() {
  const r = S.run;
  if (!r || !r.on || r.paused) return;
  r.step++;
  if (r.step >= r.plan.length) {
    stopRun();
    paintCodes();
    toast('خلصنا كل المحاولات — لو الشاشة عملت أي حاجة، ابدأ تاني ودوس «الشاشة استجابت»', 4000);
    return;
  }
  const c = r.plan[r.step];
  r.cur = c;
  IR.send(samsungPattern(c.a[0], c.a[1], c.b, c.hdr), 38000);
  IR.buzz(10);
  S.sentCount = (S.sentCount || 0) + 1;
  try { if (window.AndroidIR && typeof window.AndroidIR.noteByte === 'function') window.AndroidIR.noteByte(c.b); } catch (e) {}
  updateRunUi();
  r.timer = setTimeout(runStep, RUN_MS);
}

function pauseRun() {
  const r = S.run;
  if (!r || !r.on) return;
  r.paused = true;
  if (r.timer) clearTimeout(r.timer);
  r.timer = null;
  paintCodes();
}

function resumeRun() {
  const r = S.run;
  if (!r || !r.on) return;
  r.paused = false;
  paintCodes();
  runStep();
}

function stopRun() {
  if (S.run && S.run.timer) clearTimeout(S.run.timer);
  S.run = { on: false, paused: false, step: -1, plan: [], timer: null, cur: null };
}

function confirmRun() {
  const r = S.run;
  const c = r && r.cur;
  stopRun();
  if (!c) { toast('مفيش حاجة اتبعتت لسه', 1800); paintCodes(); return; }
  S.saved.a = [c.a[0], c.a[1]];
  S.saved.hdr = c.hdr || 'samsung';
  S.saved.c.power = c.b;
  S.saved.o = S.saved.o || {};
  delete S.saved.o.power;
  Store.set('sr.saved', S.saved);
  toast('اتحفظ ✓ عنوان ' + hex2(c.a[0]) + ' ' + hex2(c.a[1]) + ' · بايت ' + hex2(c.b), 3200);
  S.view = 'remote';
  paint();
}

function updateRunUi() {
  const r = S.run;
  if (!r) return;
  const c = r.cur;
  const n = document.getElementById('runNow');
  if (n && c) n.innerHTML = '<b style="font-family:ui-monospace,monospace;direction:ltr">' + hex2(c.a[0]) + ' ' + hex2(c.a[1]) + ' · ' + hex2(c.b) + '</b><br><small class="muted">' + (c.label || '') + '</small>';
  const s2 = document.getElementById('runStep');
  if (s2) s2.textContent = 'محاولة ' + (r.step + 1) + ' من ' + r.plan.length;
  const bar = document.getElementById('runBar');
  if (bar) bar.style.width = Math.round(((r.step + 1) / r.plan.length) * 100) + '%';
}

function runCard() {
  const sc = el('div', 'card');
  sc.appendChild(el('h2', null, 'جرّب الكل'));
  sc.appendChild(el('p', 'muted small', 'التطبيق بيمشي لوحده على كل الاحتمالات، كل ' + (RUN_MS / 1000) + ' ثانية محاولة، وبيوري على الشاشة العنوان والبايت اللي بيبعته دلوقتي. أول ما الشاشة تعمل أي حاجة (تفتح، تقفل، تنوّر) دوس «الشاشة استجابت» — هيتحفظ بالظبط العنوان والبايت اللي كانوا بيتبعتوا في اللحظة دي.'));

  const r = S.run;
  if (r && r.on) {
    const now = el('div', 'run-now');
    now.id = 'runNow';
    if (r.cur) now.innerHTML = '<b style="font-family:ui-monospace,monospace;direction:ltr">' + hex2(r.cur.a[0]) + ' ' + hex2(r.cur.a[1]) + ' · ' + hex2(r.cur.b) + '</b><br><small class="muted">' + (r.cur.label || '') + '</small>';
    sc.appendChild(now);

    const step = el('div', 'muted small center');
    step.id = 'runStep';
    step.textContent = 'محاولة ' + (r.step + 1) + ' من ' + r.plan.length;
    sc.appendChild(step);

    const bar = el('div', 'bar');
    const fill = el('i');
    fill.id = 'runBar';
    fill.style.width = Math.round(((r.step + 1) / r.plan.length) * 100) + '%';
    bar.appendChild(fill);
    sc.appendChild(bar);

    if (r.paused) {
      sc.appendChild(el('p', 'warn', 'الجولة وقفت لما التطبيق خرج من الشاشة (قفل/تطبيق تاني). كمّل من نفس المكان، أو دوس «الشاشة استجابت» لو الشاشة عملت حاجة.'));
      const cont = el('button', 'btn primary', 'كمّل من نفس المكان');
      cont.onclick = () => resumeRun();
      sc.appendChild(cont);
    }

    const good = el('button', 'btn good big', 'الشاشة استجابت ✓');
    good.onclick = () => confirmRun();
    sc.appendChild(good);

    const stop = el('button', 'btn ghost', 'وقّف');
    stop.onclick = () => { stopRun(); paintCodes(); };
    sc.appendChild(stop);
  } else {
    const go = el('button', 'btn primary', 'جرّب الكل (' + buildRunPlan().length + ' محاولة)');
    go.onclick = () => startRun();
    sc.appendChild(go);
    sc.appendChild(el('p', 'muted small', 'الترتيب: أكواد الباور المعروفة على عنوان سامسونج الأول (40، 02، 67، 99، 19، 98، E6، C4، 5A، 0A، 0B، وهيدر NEC)، وبعدها كل عنوان من 00 لـ FF بأمر الباور المعتاد. الطول كله حوالي ' + Math.round((buildRunPlan().length * RUN_MS) / 60000) + ' دقيقة.'));
  }
  return sc;
}

/* ============================ الإعدادات ============================ */
function paintSettings() {
  const app = document.getElementById('app');
  app.innerHTML = '';
  const st = IR.status();

  const card = el('div', 'card');
  card.appendChild(el('h2', null, 'الكود'));
  const rows = [
    ['النظام', 'Samsung NEC'],
    ['العنوان', hex2(S.saved.a[0]) + ' ' + hex2(S.saved.a[1])],
    ['أمر الباور', hex2(S.saved.c.power)],
    ['أوامر متظبطة', String(SLOT_ORDER.filter((id) => slotCmd(id) != null).length) + ' من ' + SLOT_ORDER.length],
  ];
  rows.forEach(([k, v]) => {
    const kv = el('div', 'kv');
    kv.appendChild(el('b', null, k));
    kv.appendChild(el('span', null, v));
    card.appendChild(kv);
  });

  const pv = el('div', 'kv');
  pv.appendChild(el('b', null, 'باور بديل (لو الباور مش بيشتغل)'));
  const sw = el('button', 'btn ghost sm', S.saved.c.power === 0x67 ? '67 مفعّل' : '40');
  sw.style.width = 'auto';
  sw.style.padding = '7px 14px';
  sw.onclick = () => {
    S.saved.c.power = S.saved.c.power === 0x67 ? 0x40 : 0x67;
    delete (S.saved.o || {}).power;
    Store.set('sr.saved', S.saved);
    toast('الباور بقى ' + hex2(S.saved.c.power), 1600);
    paint();
  };
  pv.appendChild(sw);
  card.appendChild(pv);
  card.appendChild(el('p', 'muted small', '٤٠ هو باور معظم شاشات سامسونج. لو مش بيفتح/يقفل الشاشة، حوّله لـ ٦٧ (ريمونات ٢٠١٩ وما بعدها) أو جرّب الأوامر من «ظبط الأزرار».'));

  const codesBtn2 = el('button', 'btn primary sm', 'جرّب أكواد الباور والتشخيص');
  codesBtn2.style.marginTop = '10px';
  codesBtn2.onclick = () => { S.view = 'codes'; paint(); };
  card.appendChild(codesBtn2);

  const t = el('button', 'btn ghost sm', 'جرّب الباور اللي متظبط');
  t.style.marginTop = '10px';
  t.onclick = () => pressSlot('power');
  card.appendChild(t);
  app.appendChild(card);

  const card2 = el('div', 'card');
  card2.appendChild(el('h2', null, 'التليفون'));
  const kv1 = el('div', 'kv');
  kv1.appendChild(el('b', null, 'باعث الأشعة'));
  kv1.appendChild(el('span', null, st.has ? 'موجود ✓' : (st.app === 'browser' ? 'جوه التطبيق بس' : 'غير موجود')));
  card2.appendChild(kv1);
  if (st.freqs && st.freqs.length) {
    const kv2 = el('div', 'kv');
    kv2.appendChild(el('b', null, 'الترددات'));
    kv2.appendChild(el('span', null, st.freqs.join(' / ')));
    card2.appendChild(kv2);
  }
  if (!st.has && st.app === 'browser') {
    card2.appendChild(el('p', 'warn', 'انت فاتح النسخة اللي في المتصفح. الإرسال بالأشعة بيشتغل بس جوه تطبيق الأندرويد.'));
  } else if (!st.has) {
    card2.appendChild(el('p', 'warn', 'التطبيق مش لاقي باعث أشعة في الموبايل. Redmi Note 9 فيه باعث في الضهر فوق.'));
  }
  app.appendChild(card2);

  const cardT = el('div', 'card');
  cardT.appendChild(el('h2', null, 'الأزرار'));
  const flipRow = el('div', 'kv');
  flipRow.appendChild(el('b', null, 'الأسهم معكوسة (يمين ↔ شمال)'));
  const fsw = el('button', 'btn ghost sm', S.saved.flip ? 'مفعّل' : 'مقفول');
  fsw.style.width = 'auto';
  fsw.style.padding = '7px 14px';
  fsw.onclick = () => {
    S.saved.flip = !S.saved.flip;
    Store.set('sr.saved', S.saved);
    toast(S.saved.flip ? 'الأسهم اتعكست' : 'الأسهم زي الأصل', 1400);
    paint();
  };
  flipRow.appendChild(fsw);
  cardT.appendChild(flipRow);
  const edit = el('button', 'btn ghost', 'عدّل أي زر على مزاج شاشتك');
  edit.style.marginTop = '10px';
  edit.onclick = () => { S.assign = { step: 'list', key: null }; S.view = 'assign'; paint(); };
  cardT.appendChild(edit);
  const resetAll = el('button', 'btn danger', 'رجّع كل الأزرار للأصل');
  resetAll.style.marginTop = '10px';
  resetAll.onclick = () => {
    S.saved = defaultSaved();
    Store.set('sr.saved', S.saved);
    toast('رجع كله للأصل', 1600);
    paint();
  };
  cardT.appendChild(resetAll);
  app.appendChild(cardT);

  const card4 = el('div', 'card');
  card4.appendChild(el('h2', null, 'عن التطبيق'));
  card4.appendChild(el('p', 'muted small', 'أوامر سامسونج متجمعة من قواعد بيانات منشورة: Flipper-IRDB (مجلد TVs/Samsung — ٥٧ ريموت) و irdb (Samsung/TV، ملف 7,7). كل أمر اتقارن بين المصدرين، واللي بيختلف من ريموت للتاني بيتحفظ كبديل تقدر تجرّبه.'));
  card4.appendChild(el('p', 'muted small', 'مفيش طريقة أتأكد بيها إن الأمر بيشتغل غير تجربتك: مفيش عندي باعث أشعة ولا شاشة سامسونج.'));

  if (S.data && S.data.commands) {
    const det = el('details', 'card');
    det.style.background = 'transparent';
    det.style.border = '0';
    det.style.padding = '0';
    const sm = el('summary', 'muted small', 'شوف جدول الأوامر والبايتات (' + S.data.commands.length + ')');
    det.appendChild(sm);
    const ul = el('ul', 'srcs');
    S.data.commands.forEach((c) => {
      const li = el('li', null, '<span style="direction:ltr;display:inline-block;font-family:ui-monospace,monospace">' + hex2(c.b) + '</span> — ' + (c.ar || c.k));
      ul.appendChild(li);
    });
    det.appendChild(ul);
    card4.appendChild(det);
  }

  const b4 = el('button', 'btn ghost sm', 'شوف لو فيه تحديث');
  b4.onclick = async () => { LS.del('sr.versionCheck'); await checkAppVersion(true); toast('اتأكدنا', 1200); };
  card4.appendChild(b4);
  card4.appendChild(el('p', 'muted small', 'النسخة ' + APP_VERSION));
  app.appendChild(card4);

  paintGear();
}

/* ============================ عام ============================ */
function paintGear() {
  const g = document.getElementById('gearBtn');
  if (g) g.classList.toggle('hidden', S.view === 'settings');
  const cbtn = document.getElementById('codesBtn');
  if (cbtn) cbtn.classList.toggle('hidden', S.view === 'settings');
  const chip = document.getElementById('codeChip');
  if (chip) {
    chip.textContent = 'SAMSUNG ' + hex2(S.saved.a[0]) + hex2(S.saved.a[1]);
    chip.classList.remove('hidden');
    chip.onclick = () => { S.view = 'settings'; paint(); };
  }
}

function paint() {
  if (S.view === 'codes') paintCodes();
  else if (S.view === 'assign') paintAssign();
  else if (S.view === 'settings') paintSettings();
  else paintRemote();
}

/* ============================ تحديث النسخة ============================ */
function showUpdateBanner(text, onClick, kind) {
  let b = document.getElementById('updateBar');
  if (!b) { b = document.createElement('div'); b.id = 'updateBar'; document.body.appendChild(b); }
  b.className = 'update-bar' + (kind === 'sw' ? ' sw' : '');
  b.innerHTML = '<span>' + text + '</span><button id="updGo">' + (kind === 'sw' ? 'إعادة تحميل' : 'تنزيل') + '</button><button id="updX" aria-label="إغلاق">✕</button>';
  b.classList.add('show');
  b.querySelector('#updGo').addEventListener('click', onClick);
  b.querySelector('#updX').addEventListener('click', () => b.classList.remove('show'));
}

async function checkAppVersion(force) {
  if (!navigator.onLine) return;
  const last = LS.get('sr.versionCheck', 0);
  if (!force && Date.now() - last < 6 * 60 * 60 * 1000) return;
  LS.set('sr.versionCheck', Date.now());
  try {
    const r = await fetch(VERSION_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const v = await r.json();
    if (v && Number(v.version) > APP_VERSION) {
      showUpdateBanner('فيه نسخة جديدة من التطبيق', () => { window.location.href = v.apk || APK_URL; }, 'apk');
    }
  } catch (e) {}
}

function watchServiceWorker(reg) {
  if (!reg) return;
  const notify = (w) => {
    if (!w || !navigator.serviceWorker.controller) return;
    showUpdateBanner('فيه نسخة جديدة — إعادة تحميل', () => {
      w.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => window.location.reload(), 300);
    }, 'sw');
  };
  if (reg.waiting) notify(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (!w) return;
    w.addEventListener('statechange', () => { if (w.state === 'installed') notify(w); });
  });
}

/* ============================ البدء ============================ */
async function boot() {
  IR.init();
  try {
    const r = await fetch('data/samsung.json', { cache: 'no-store' });
    S.data = await r.json();
  } catch (e) { S.data = null; }

  S.saved = Store.get('sr.saved', null);
  /* بنقبل الكود المحفوظ بس لو هو كود سامسونج فعلاً (عنوان E0 E0 وفيه أمر باور).
     ده بيمنع أي كود تاني متسجل في نفس أصل الموقع إنه يتقرا بالغلط. */
  const isSamsung = !!(S.saved && S.saved.c && S.saved.c.power != null && S.saved.a && S.saved.a[0] === 0xE0 && S.saved.a[1] === 0xE0);
  if (!isSamsung) {
    // أول تشغيل (أو تخزين اتمسح): بنبدأ بكود سامسونج على طول، مفيش اختيار
    S.saved = defaultSaved();
    Store.set('sr.saved', S.saved);
  }
  S.saved.a = S.saved.a || SAMSUNG_ADDR.slice();
  S.saved.o = S.saved.o || {};

  document.getElementById('gearBtn').onclick = () => {
    S.view = S.view === 'settings' ? 'remote' : 'settings';
    paint();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && S.run && S.run.on && !S.run.paused) pauseRun();
  });
  const cb = document.getElementById('codesBtn');
  if (cb) cb.onclick = () => { S.view = S.view === 'codes' ? 'remote' : 'codes'; paint(); };
  paint();
  checkAppVersion(false);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(watchServiceWorker).catch(() => {});
}

if (typeof window !== 'undefined') {
  window.__ir = { S, necPattern, pressSlot, slotCmd, paint };
  window.__irBack = function () {
    if (S.view === 'codes') { stopRun(); S.view = 'remote'; paint(); return true; }
    if (S.view === 'assign') { S.assign = { step: 'list', key: null }; S.view = 'remote'; paint(); return true; }
    if (S.view === 'settings') { S.view = 'remote'; paint(); return true; }
    return false;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { necPattern, samsungPattern, irPattern };
}
