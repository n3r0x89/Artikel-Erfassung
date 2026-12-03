// Artikel-Erfassung – App-Logik (GitHub Pages + Supabase)
{
const $ = id => document.getElementById(id);
const CFG = window.APP_CONFIG;
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let sb = null, me = null, items = [], editing = null, urls = {};
let folders = [], foldersOk = true, curF = ls0('folder') || 'all';
const S = { labelCanvas: null, eanAuto: false, artAuto: false, part: null, rect: null };

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3200); }
function st(id, txt, cls) { const el = $(id); el.textContent = txt || ''; el.className = 'st' + (cls ? ' ' + cls : ''); }
const fmt = n => (Math.round(n * 10) / 10).toLocaleString('de-DE');
function ls0(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
const calK = () => { const v = parseFloat($('iCal').value); return v >= 90 && v <= 110 ? v / 100 : 1; };
if (ls.get('kalib')) $('iCal').value = ls.get('kalib');
$('iCal').addEventListener('change', () => { ls.set('kalib', $('iCal').value); if (S.part) toast('Gilt für das nächste Teil-Foto'); });
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Laden fehlgeschlagen: ' + src)); document.head.appendChild(s); }); }

// ---------- Tabs ----------
function tab(which) {
  $('cap').hidden = which !== 'cap'; $('list').hidden = which !== 'list';
  $('tCap').setAttribute('aria-selected', which === 'cap'); $('tList').setAttribute('aria-selected', which === 'list');
  history.replaceState(null, '', '#' + (which === 'list' ? 'liste' : 'erfassen'));
  if (which === 'list') render();
  window.scrollTo(0, 0);
}
$('tCap').onclick = () => tab('cap'); $('tList').onclick = () => tab('list');

// ---------- Bilder ----------
function loadImg(file) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => res({ im, u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Bild nicht lesbar')); }; im.src = u; });
}
function toCanvas(im, maxSide) {
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, s = Math.min(1, maxSide / Math.max(W, H));
  const c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(H * s);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c;
}
const pix = c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return { w: c.width, h: c.height, data: d.data }; };
const blobOf = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
function bmpCanvas(b) { const c = document.createElement('canvas'); c.width = b.w; c.height = b.h; c.getContext('2d').putImageData(new ImageData(b.data, b.w, b.h), 0, 0); return c; }

// ---------- Barcode ----------
let zxP = null;
async function decodeEAN(im) {
  if ('BarcodeDetector' in window) {
    try {
      const f = await BarcodeDetector.getSupportedFormats();
      if (f.includes('ean_13')) {
        const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8'] });
        for (const side of [2000, 1200]) { const r = await det.detect(toCanvas(im, side)); const hit = r.map(x => x.rawValue).find(X.eanValid); if (hit) return hit; }
      }
    } catch (e) {}
  }
  try {
    if (!window.ZXing) await (zxP = zxP || loadScript(ZXING_URL));
    const Z = window.ZXing, hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8]); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const rd = new Z.MultiFormatReader(); rd.setHints(hints);
    for (const side of [1400, 900, 2000]) {
      const c = toCanvas(im, side);
      for (const Bin of [Z.HybridBinarizer, Z.GlobalHistogramBinarizer]) {
        try { const t = rd.decode(new Z.BinaryBitmap(new Bin(new Z.HTMLCanvasElementLuminanceSource(c))), hints).getText(); if (X.eanValid(t)) return t; } catch (e) {}
      }
      await new Promise(r => setTimeout(r, 0));
    }
  } catch (e) { zxP = null; }
  return null;
}

// ---------- Texterkennung (Artikelnummer) ----------
let tessP = null, worker = null;
async function ocrWorker() {
  if (worker) return worker;
  if (!window.Tesseract) await (tessP = tessP || loadScript(TESS_URL));
  worker = await Tesseract.createWorker('deu');
  return worker;
}
// Artikelnummer aus OCR-Text herausziehen (Bewertung der Kandidaten)
const KEY = /(art(?:ikel)?[\s.\-]*(?:nr|no|nummer)|best(?:ell)?[\s.\-]*(?:nr|nummer)|mat(?:erial)?[\s.\-]*(?:nr|nummer)|item[\s.\-]*(?:no|nr)|teile[\s.\-]*nr|sach[\s.\-]*nr)/i;
const shapeOf = v => String(v).replace(/\d/g, '9').replace(/[A-Za-zÄÖÜäöü]/g, 'A');
function parseArtNr(text, ean, shapes) {
  const lines = text.split(/\n+/).map(l => l.replace(/[|_]+/g, ' ').trim()).filter(l => /\d/.test(l));
  const cands = [];
  lines.forEach((line, idx) => {
    if (/lager|ort:|platz|datum|charge|menge|stk|preis|€/i.test(line) && !KEY.test(line)) return;
    for (const ln of new Set([line, line.replace(/(\d)\s+(?=\d)/g, '$1')])) {
    const re = /[A-Za-z]{0,3}\d[\dA-Za-z]*(?:\s?[-.\/]\s?\d[\dA-Za-z]*)+|[A-Za-z]{0,3}\d{3,12}/g;
    let m;
    while ((m = re.exec(ln))) {
      const tok = m[0].replace(/\s/g, ''), after = ln.slice(m.index + m[0].length, m.index + m[0].length + 3);
      const digits = tok.replace(/\D/g, '');
      if (tok.length < 3 || tok.length > 24) continue;
      if (/^(mm|cm|m\b|"|”|''|zoll|bar|°|x\s?\d)/i.test(after.trim()) || /["”]/.test(after)) continue;   // Maße/Gewinde
      if (ean && (digits.length >= 6 && (ean.includes(digits) || digits.includes(ean)))) continue;
      if (/^\d{8,}$/.test(tok)) continue;                                                              // eher Barcode-Ziffern
      let sc = Math.max(0, 3 - idx);
      if (KEY.test(line)) sc += 6;
      if (/[-.\/]/.test(tok)) sc += 2;
      if (shapes.has(shapeOf(tok))) sc += 5;
      if (m.index < 3) sc += 1;
      cands.push({ tok, sc });
    }
    }
  });
  cands.sort((x, y) => y.sc - x.sc);
  return cands.length && cands[0].sc >= 3 ? cands[0].tok : null;
}
// Hellsten rechteckigen Bereich (= Etikett) finden und ausschneiden
function labelCrop(c) {
  const sm = toCanvas(c, 500), d = pix(sm), n = d.w * d.h, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = (d.data[i * 4] + d.data[i * 4 + 1] + d.data[i * 4 + 2]) / 3;
  const sorted = Float32Array.from(L).sort(), thr = sorted[Math.floor(n * 0.97)] * 0.78;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const o = i * 4, mx = Math.max(d.data[o], d.data[o + 1], d.data[o + 2]), mn = Math.min(d.data[o], d.data[o + 1], d.data[o + 2]); m[i] = L[i] > thr && mx - mn < 60 ? 1 : 0; }
  let best = null;
  const seen = new Uint8Array(n);
  for (let s0 = 0; s0 < n; s0++) {
    if (!m[s0] || seen[s0]) continue;
    const st = [s0]; seen[s0] = 1; let a = 0, x0 = d.w, x1 = 0, y0 = d.h, y1 = 0;
    while (st.length) { const i = st.pop(), x = i % d.w, y = (i - x) / d.w; a++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < d.w - 1 ? i + 1 : -1, y > 0 ? i - d.w : -1, y < d.h - 1 ? i + d.w : -1]) if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
    const box = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (box < n * 0.02 || box > n * 0.85) continue;
    if (!best || box > best.box) best = { box, x0, x1, y0, y1 };
  }
  if (!best) return null;
  const s = c.width / sm.width, mg = 0.04 * Math.max(best.x1 - best.x0, best.y1 - best.y0);
  const X0 = Math.max(0, (best.x0 - mg) * s), Y0 = Math.max(0, (best.y0 - mg) * s), X1 = Math.min(c.width, (best.x1 + mg) * s), Y1 = Math.min(c.height, (best.y1 + mg) * s);
  const up = Math.max(1, Math.min(3, 1600 / (X1 - X0)));
  const out = document.createElement('canvas'); out.width = Math.round((X1 - X0) * up); out.height = Math.round((Y1 - Y0) * up);
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = 'grayscale(1) contrast(1.3)';
  g.drawImage(c, X0, Y0, X1 - X0, Y1 - Y0, 0, 0, out.width, out.height);
  return out;
}
const eanFromText = t => (t.replace(/(\d)[ \t]+(?=\d)/g, '$1').match(/\d{13}|\d{8}/g) || []).find(X.eanValid) || null;
async function readArtNr(canvas, ean, crop) {
  const w = await ocrWorker(), shapes = new Set(items.map(i => i.artnr).filter(Boolean).map(shapeOf));
  let nr = null, e = ean || null, text = '';
  for (const c of [crop, canvas]) {
    if (!c) continue;
    const t = (await w.recognize(c)).data.text || ''; text += '\n' + t;
    if (!e) e = eanFromText(t);
    if (!nr) nr = parseArtNr(t, e || '', shapes);
    if (nr && e) break;
  }
  return { nr, ean: e, text };
}

function setEan(v, auto) { if (!v) return; if (!S.eanAuto && $('iEan').value.trim() && auto) return; $('iEan').value = v; S.eanAuto = auto; checkEan(); }
function setArt(v, auto) { if (!v) return; if (!S.artAuto && $('iArt').value.trim() && auto) return; $('iArt').value = v; S.artAuto = auto; ready(); }
function checkEan() {
  const v = $('iEan').value.replace(/\s/g, '');
  if (!v) st('eanSt', '');
  else if (X.eanValid(v)) {
    const dup = items.find(i => i.ean === v);
    st('eanSt', dup ? 'Gültig – aber schon in der Liste (' + (dup.artnr || 'ohne Artikelnr.') + ')' : 'Gültige EAN ✓', dup ? 'warn' : 'ok');
  } else st('eanSt', 'Prüfziffer passt nicht – bitte kontrollieren', 'bad');
  ready();
}
$('iEan').addEventListener('input', () => { S.eanAuto = false; checkEan(); });
$('iArt').addEventListener('input', () => { S.artAuto = false; ready(); });

async function readLabel(file, fromPart, opt) {
  opt = opt || {};
  const { im, u } = await loadImg(file);
  if (!fromPart) { $('lThumb').src = u; $('lThumb').hidden = false; }
  S.labelCanvas = toCanvas(im, 2400);
  const crop = labelCrop(S.labelCanvas);
  st('lSt', fromPart ? 'Suche Etikett im Teil-Foto …' : 'Lese Barcode …'); $('lSt').classList.add('busy');
  const msgs = [];
  // Mit Scan-Balken: nur der Balken zählt (keine anderen Codes auf dem Bild)
  let ean = opt.ean || null;
  if (!ean && opt.band) ean = await decodeEAN(opt.band).catch(() => null);
  if (!ean && !opt.band) { ean = await decodeEAN(im).catch(() => null); if (!ean && crop) ean = await decodeEAN(crop).catch(() => null); }
  if (!ean && opt.band) { try { const w = await ocrWorker(); ean = eanFromText((await w.recognize(opt.band)).data.text || ''); if (ean) msgs.push('EAN aus den Ziffern im Balken gelesen'); } catch (e) {} }
  if (ean) { setEan(ean, true); if (!msgs.length) msgs.push('Barcode gescannt'); }
  if (!fromPart) {
    st('lSt', (msgs.length ? msgs.join(' · ') + ' · ' : '') + 'Lese Text vom Etikett … (beim ersten Mal etwas länger)'); $('lSt').classList.add('busy');
    try {
      const r = await readArtNr(S.labelCanvas, ean, crop);
      if (r.nr) { setArt(r.nr, true); msgs.push('Artikelnummer gelesen'); }
      if (!ean && r.ean && !opt.band) { setEan(r.ean, true); msgs.push('EAN aus den Ziffern gelesen'); }
    } catch (e) { msgs.push('Texterkennung nicht verfügbar'); }
  }
  $('lSt').classList.remove('busy');
  const miss = [];
  if (!$('iArt').value.trim() && !fromPart) miss.push('Artikelnummer');
  if (!$('iEan').value.trim() && !fromPart) miss.push('EAN');
  let txt = msgs.length ? msgs.join(' · ') + ' – bitte kurz prüfen.' : '';
  if (miss.length) txt += (txt ? ' ' : '') + miss.join(' und ') + ' nicht erkannt – bitte eintippen oder Etikett näher und gerade fotografieren.';
  if (txt) st('lSt', txt, miss.length ? 'warn' : 'ok');
  ready();
}
$('fLabel').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) readLabel(f).catch(err => { $('lSt').classList.remove('busy'); st('lSt', 'Fehler: ' + err.message, 'bad'); }); });

// ---------- Eigene Kamera: Scan-Balken fürs Etikett, Licht beim Teil-Foto ----------
const CAM = { stream: null, track: null, mode: null, torch: false, scanT: 0, busy: false };
function camCover() { // Abbildung Bildschirm -> Videopixel (object-fit: cover)
  const v = $('camV'), W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth, vh = v.videoHeight, s = Math.max(W / vw, H / vh);
  return { s, ox: (W - vw * s) / 2, oy: (H - vh * s) / 2 };
}
function bandCanvas(maxW) { // nur der Bereich im Scan-Balken
  const v = $('camV'), b = $('camBand').getBoundingClientRect(), vr = v.getBoundingClientRect(), c = camCover();
  const x = Math.max(0, (b.left - vr.left - c.ox) / c.s), y = Math.max(0, (b.top - vr.top - c.oy) / c.s);
  const w = Math.min(v.videoWidth - x, b.width / c.s), h = Math.min(v.videoHeight - y, b.height / c.s);
  const k = Math.min(1, (maxW || 1600) / w), out = document.createElement('canvas');
  out.width = Math.round(w * k); out.height = Math.round(h * k);
  out.getContext('2d').drawImage(v, x, y, w, h, 0, 0, out.width, out.height); return out;
}
function frameCanvas() { const v = $('camV'), c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c; }
async function setTorch(on) {
  if (!CAM.track) return false;
  try { await CAM.track.applyConstraints({ advanced: [{ torch: !!on }] }); CAM.torch = !!on; }
  catch (e) { CAM.torch = false; if (on) $('camMsg').textContent = 'Licht lässt sich auf diesem Handy hier nicht einschalten.'; }
  $('camTorch').setAttribute('aria-pressed', CAM.torch); $('camTorch').textContent = CAM.torch ? 'Licht an' : 'Licht aus';
  return CAM.torch;
}
function closeCam() {
  clearTimeout(CAM.scanT); CAM.scanT = 0;
  if (CAM.stream) CAM.stream.getTracks().forEach(t => t.stop());
  CAM.stream = CAM.track = null; CAM.mode = null; CAM.busy = false; $('camV').srcObject = null; $('cam').hidden = true;
  document.body.style.overflow = '';
}
async function openCam(mode) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $(mode === 'label' ? 'fLabel' : 'fPart').click(); return; }
  CAM.mode = mode; $('cam').hidden = false; document.body.style.overflow = 'hidden';
  $('camTitle').textContent = mode === 'label' ? 'Barcode in den Balken halten' : 'Messblatt mit Teil fotografieren';
  $('camBand').hidden = mode !== 'label'; $('camBand').classList.remove('ok'); $('camFrame').hidden = mode !== 'part';
  $('camMsg').textContent = mode === 'label' ? 'Wird automatisch erkannt – oder Auslöser drücken.' : 'Alle 4 Ecken-Marker ins Bild, dann auslösen.';
  try {
    CAM.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: mode === 'part' ? 4096 : 1920 }, height: { ideal: mode === 'part' ? 3072 : 1080 } } });
  } catch (e) {
    closeCam(); toast('Kamera nicht verfügbar – bitte Zugriff erlauben oder „Foto wählen“ nutzen.'); return;
  }
  CAM.track = CAM.stream.getVideoTracks()[0];
  const v = $('camV'); v.srcObject = CAM.stream; await v.play().catch(() => {});
  await new Promise(r => { if (v.videoWidth) r(); else v.onloadedmetadata = () => r(); });
  if (mode === 'part') await setTorch(true); else await setTorch(false);
  if (mode === 'label') scanLoop();
}
// Live: nur im Balken nach EAN suchen
async function scanLoop() {
  if (CAM.mode !== 'label' || CAM.busy) return;
  try {
    const c = bandCanvas(1200), ean = await decodeEAN(c);
    if (ean && CAM.mode === 'label') { $('camBand').classList.add('ok'); if (navigator.vibrate) navigator.vibrate(60); await takeLabel(ean); return; }
  } catch (e) {}
  if (CAM.mode === 'label') CAM.scanT = setTimeout(scanLoop, 220);
}
async function takeLabel(ean) {
  if (CAM.busy) return; CAM.busy = true; clearTimeout(CAM.scanT);
  const band = bandCanvas(1800), full = frameCanvas();
  closeCam();
  const blob = await blobOf(full, 'image/jpeg', 0.92);
  readLabel(blob, false, { ean, band }).catch(err => { $('lSt').classList.remove('busy'); st('lSt', 'Fehler: ' + err.message, 'bad'); });
}
async function takePart() {
  if (CAM.busy) return; CAM.busy = true;
  let blob = null;
  if ('ImageCapture' in window) { // Android: volle Fotoauflösung, Blitz
    try { blob = await new ImageCapture(CAM.track).takePhoto({ fillLightMode: CAM.torch ? 'flash' : 'off' }); } catch (e) { blob = null; }
  }
  if (!blob) blob = await blobOf(frameCanvas(), 'image/jpeg', 0.92);
  closeCam();
  readPart(blob).catch(err => { $('pSt').classList.remove('busy'); st('pSt', 'Fehler: ' + err.message, 'bad'); });
}
$('bCamLabel').onclick = () => openCam('label');
$('bCamPart').onclick = () => openCam('part');
$('camX').onclick = closeCam;
$('camTorch').onclick = () => setTorch(!CAM.torch);
$('camShot').onclick = () => { if (CAM.mode === 'label') takeLabel(null); else if (CAM.mode === 'part') takePart(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && CAM.mode) closeCam(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && CAM.mode) closeCam(); });

// ---------- Teil-Foto ----------
const LP = 4;
let bgOff = ls.get('bgOff') === '1';
async function readPart(file) {
  st('pSt', 'Suche Messblatt …'); $('pSt').classList.add('busy'); $('edWrap').hidden = true; S.part = null; ready();
  await new Promise(r => setTimeout(r, 30));
  const { im, u } = await loadImg(file);
  try {
    const full = toCanvas(im, 4000), work = toCanvas(full, 2000);
    const det = V.detectMarkers(pix(work));
    if (!det.ok) { $('pSt').classList.remove('busy'); st('pSt', 'Messblatt nicht erkannt (' + (det.found || 0) + ' von 4 Ecken-Markern gefunden). Bitte so fotografieren, dass alle 4 Ecken sichtbar und scharf sind.', 'bad'); return; }
    const s = full.width / work.width, F = V.frame(det.pts.map(p => ({ x: p.x * s, y: p.y * s })), calK());
    const fp = pix(full), lo = V.warp(fp, F.H, F.area, LP);
    const seg = V.segment(lo, LP);
    S.part = { fp, F, lo, loC: bmpCanvas(lo), seg, fine: null, auto: null, grid: seg ? V.gridPhase(lo, LP, seg) : null };
    const W = F.area.u1 - F.area.u0, H = F.area.v1 - F.area.v0;
    let ob = null;
    if (seg) { refine(seg.box); ob = S.part.fine && V.maskBox(S.part.fine.seg); if (ob) ob = { u0: ob.u0 + S.part.fine.reg.u0, u1: ob.u1 + S.part.fine.reg.u0, v0: ob.v0 + S.part.fine.reg.v0, v1: ob.v1 + S.part.fine.reg.v0 }; }
    S.part.auto = ob ? { x0: Math.max(0, ob.u0 - 1), y0: Math.max(0, ob.v0 - 1), x1: Math.min(W, ob.u1 + 1), y1: Math.min(H, ob.v1 + 1) } : { x0: W * .25, y0: H * .25, x1: W * .75, y1: H * .75 };
    S.rect = { ...S.part.auto };
    $('pSt').classList.remove('busy');
    st('pSt', ob ? 'Messblatt erkannt, Teil zugeschnitten.' : 'Messblatt erkannt, aber kein Teil gefunden – Rahmen bitte von Hand setzen.', ob ? 'ok' : 'warn');
    $('edWrap').hidden = false; draw(); ready();
    if (!$('iEan').value) readLabel(file, true).catch(() => {});
  } finally { URL.revokeObjectURL(u); }
}
$('fPart').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) readPart(f).catch(err => { $('pSt').classList.remove('busy'); st('pSt', 'Fehler: ' + err.message, 'bad'); }); });
$('cBg').checked = !bgOff;
$('cBg').addEventListener('change', () => { bgOff = !$('cBg').checked; ls.set('bgOff', bgOff ? '1' : '0'); draw(); });
$('bAuto').onclick = () => { if (S.part) { if (S.part.seg) refine(S.part.seg.box); S.rect = { ...S.part.auto }; setErase(false); draw(); } };
// Feine Freistellung (8 px/mm) für einen Bereich (mm relativ zur Auflagefläche)
const FP = 8;
function refine(b) {
  const P = S.part, A = P.F.area, W = A.u1 - A.u0, H = A.v1 - A.v0, M = 5;
  const reg = { u0: Math.max(0, b.u0 - M), v0: Math.max(0, b.v0 - M), u1: Math.min(W, b.u1 + M), v1: Math.min(H, b.v1 + M) };
  if ((reg.u1 - reg.u0) * (reg.v1 - reg.v0) * FP * FP > 9e6) { P.fine = null; return; }
  const img = V.warp(P.fp, P.F.H, { u0: A.u0 + reg.u0, u1: A.u0 + reg.u1, v0: A.v0 + reg.v0, v1: A.v0 + reg.v1 }, FP);
  const grid = P.grid ? { ...P.grid, ou: reg.u0, ov: reg.v0 } : null;
  const seg = P.seg ? V.segment(img, FP, null, { bg: (x, y, c) => P.seg.bgMM(reg.u0 + x / FP, reg.v0 + y / FP, c), grid }) : null;
  P.fine = seg ? { reg, img, seg, cw: null, undo: [] } : null;
  fineCanvas(); updUndo();
}
function fineCanvas() {
  const f = S.part && S.part.fine; if (!f) return;
  const cp = { w: f.img.w, h: f.img.h, data: new Uint8ClampedArray(f.img.data) };
  f.cw = bmpCanvas(V.whiten(cp, { u0: 0, v0: 0 }, FP, V.maskSampler(f.seg)));
}
// Radierer: im Zoom mit dem Finger über Schatten/Reste wischen
let erase = false;
function setErase(on) {
  erase = on; $('bErase').setAttribute('aria-pressed', on); $('bErase').textContent = on ? 'Radierer beenden' : 'Schatten wegradieren';
  $('eraseHint').hidden = !on; $('eraseTools').hidden = !on; draw();
}
function updUndo() { const f = S.part && S.part.fine; $('bUndo').disabled = !(f && f.undo.length); }
$('bErase').onclick = () => { if (!bgOff && S.part && S.part.fine) setErase(!erase); else toast('Nur mit „Hintergrund entfernen“ möglich'); };
$('bUndo').onclick = () => { const f = S.part && S.part.fine; if (!f || !f.undo.length) return; f.seg.mask.set(f.undo.pop()); fineCanvas(); updUndo(); draw(); };
const brushMM = () => parseFloat($('iBrush').value) || 2;

const cv = $('cv');
let view = null; // sichtbarer Ausschnitt in mm (relativ zur Auflagefläche)
function draw() {
  if (!S.part) return;
  const lo = S.part.loC, dpr = window.devicePixelRatio || 1, cw = cv.parentElement.clientWidth;
  if (!cw) return;
  const W = lo.width / LP, H = lo.height / LP, r = S.rect;
  if (erase) { const m = 3; view = { u0: Math.max(0, r.x0 - m), v0: Math.max(0, r.y0 - m), u1: Math.min(W, r.x1 + m), v1: Math.min(H, r.y1 + m) }; }
  else view = { u0: 0, v0: 0, u1: W, v1: H };
  const vw = view.u1 - view.u0, vh = view.v1 - view.v0;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(cw * vh / vw * dpr);
  const k = cv.width / vw, X = u => (u - view.u0) * k, Y = v => (v - view.v0) * k, g = cv.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(lo, view.u0 * LP, view.v0 * LP, vw * LP, vh * LP, 0, 0, cv.width, cv.height);
  const x = X(r.x0), y = Y(r.y0), w = (r.x1 - r.x0) * k, h = (r.y1 - r.y0) * k;
  const f = S.part.fine;
  if (!bgOff) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#fff'; g.fillRect(x, y, w, h);
    if (f && f.cw) g.drawImage(f.cw, X(f.reg.u0), Y(f.reg.v0), (f.reg.u1 - f.reg.u0) * k, (f.reg.v1 - f.reg.v0) * k);
    else g.drawImage(lo, r.x0 * LP, r.y0 * LP, (r.x1 - r.x0) * LP, (r.y1 - r.y0) * LP, x, y, w, h);
    g.restore();
  }
  g.fillStyle = 'rgba(10,13,24,.55)'; g.beginPath(); g.rect(0, 0, cv.width, cv.height); g.rect(x, y, w, h); g.fill('evenodd');
  if (!erase) {
    g.save(); g.lineWidth = 1 * dpr; g.font = (10 * dpr) + 'px Inter, sans-serif'; g.fillStyle = '#1240e0';
    for (let c = 1; c * 10 < (r.x1 - r.x0); c++) { const X0 = x + c * 10 * k; g.strokeStyle = c % 5 ? 'rgba(18,64,224,.35)' : 'rgba(18,64,224,.7)'; g.beginPath(); g.moveTo(X0, y); g.lineTo(X0, y + h); g.stroke(); if (k * 10 > 14 * dpr || c % 5 === 0) g.fillText(c, X0 + 2 * dpr, y + 12 * dpr); }
    for (let c = 1; c * 10 < (r.y1 - r.y0); c++) { const Y0 = y + c * 10 * k; g.strokeStyle = c % 5 ? 'rgba(18,64,224,.35)' : 'rgba(18,64,224,.7)'; g.beginPath(); g.moveTo(x, Y0); g.lineTo(x + w, Y0); g.stroke(); if (k * 10 > 14 * dpr || c % 5 === 0) g.fillText(c, x + 3 * dpr, Y0 - 2 * dpr); }
    g.restore();
    g.strokeStyle = '#1240e0'; g.lineWidth = 2.5 * dpr; g.strokeRect(x, y, w, h);
    g.fillStyle = '#fff'; const hs = 9 * dpr;
    for (const [px, py] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) { g.beginPath(); g.arc(px, py, hs, 0, 7); g.fill(); g.stroke(); }
  } else if (brushPos) {
    g.strokeStyle = '#e0123a'; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(X(brushPos.x), Y(brushPos.y), brushMM() * k, 0, 7); g.stroke();
  }
  const sz = $('size'); sz.textContent = fmt(r.x1 - r.x0) + ' × ' + fmt(r.y1 - r.y0) + ' mm';
  const sm = document.createElement('small'); sm.textContent = '  Zuschnitt B × H'; sz.append(sm);
}
let drag = null, brushPos = null, raf = 0;
function mm(ev) { const b = cv.getBoundingClientRect(), k = b.width / (view.u1 - view.u0); return { x: view.u0 + (ev.clientX - b.left) / k, y: view.v0 + (ev.clientY - b.top) / k, k }; }
function brushAt(p) {
  const f = S.part.fine, sg = f.seg, R = brushMM() * FP, cx = (p.x - f.reg.u0) * FP, cy = (p.y - f.reg.v0) * FP;
  const g = f.cw.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(sg.h - 1, Math.ceil(cy + R)); y++)
    for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(sg.w - 1, Math.ceil(cx + R)); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= R * R) sg.mask[y * sg.w + x] = 0;
  brushPos = p;
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
}
cv.addEventListener('pointerdown', ev => {
  if (!S.part) return; const p = mm(ev), r = S.rect;
  if (erase && S.part.fine) {
    const f = S.part.fine; f.undo.push(Uint8Array.from(f.seg.mask)); if (f.undo.length > 20) f.undo.shift(); updUndo();
    drag = { type: 'b' }; brushAt(p); cv.setPointerCapture(ev.pointerId); ev.preventDefault(); return;
  }
  const tol = 22 / p.k;
  let best = null, bd = tol;
  for (const c of [['x0', 'y0'], ['x1', 'y0'], ['x1', 'y1'], ['x0', 'y1']]) { const d = Math.hypot(r[c[0]] - p.x, r[c[1]] - p.y); if (d < bd) { bd = d; best = c; } }
  if (best) drag = { type: 'c', c: best };
  else if (p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1) drag = { type: 'm', p, r0: { ...r } };
  else return;
  cv.setPointerCapture(ev.pointerId); ev.preventDefault();
});
cv.addEventListener('pointermove', ev => {
  if (!drag) return; const p = mm(ev);
  if (drag.type === 'b') { brushAt(p); return; }
  const W = S.part.loC.width / LP, H = S.part.loC.height / LP, r = S.rect;
  if (drag.type === 'c') { const [cx, cy] = drag.c; r[cx] = Math.max(0, Math.min(W, p.x)); r[cy] = Math.max(0, Math.min(H, p.y)); }
  else {
    const dx = p.x - drag.p.x, dy = p.y - drag.p.y, w = drag.r0.x1 - drag.r0.x0, h = drag.r0.y1 - drag.r0.y0;
    r.x0 = Math.max(0, Math.min(W - w, drag.r0.x0 + dx)); r.y0 = Math.max(0, Math.min(H - h, drag.r0.y0 + dy)); r.x1 = r.x0 + w; r.y1 = r.y0 + h;
  }
  draw();
});
const endDrag = () => {
  if (!drag) return;
  if (drag.type === 'b') { drag = null; brushPos = null; fineCanvas(); draw(); return; }
  drag = null; const r = S.rect, f = S.part.fine;
  if (!f || r.x0 < f.reg.u0 || r.y0 < f.reg.v0 || r.x1 > f.reg.u1 || r.y1 > f.reg.v1) { if (S.part.seg) refine({ u0: Math.min(r.x0, r.x1), v0: Math.min(r.y0, r.y1), u1: Math.max(r.x0, r.x1), v1: Math.max(r.y0, r.y1) }); }
  if (r.x0 > r.x1) [r.x0, r.x1] = [r.x1, r.x0]; if (r.y0 > r.y1) [r.y0, r.y1] = [r.y1, r.y0]; if (r.x1 - r.x0 < 3) r.x1 = r.x0 + 3; if (r.y1 - r.y0 < 3) r.y1 = r.y0 + 3; draw();
};
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
new ResizeObserver(() => draw()).observe($('ed'));

// ---------- Freigabe ----------
function ready() {
  const ean = $('iEan').value.replace(/\s/g, ''), art = $('iArt').value.trim();
  const eanOk = !ean || X.eanValid(ean), idOk = (ean && eanOk) || art, miss = [];
  if (!idOk) miss.push(ean && !eanOk ? 'EAN ungültig' : 'EAN oder Artikelnummer fehlt');
  if (!S.part && !S.edit) miss.push('Teil-Foto fehlt');
  if (!me) miss.push('nicht angemeldet');
  $('bRel').disabled = miss.length > 0;
  const dup = ean && items.some(i => i.ean === ean && (!S.edit || i.id !== S.edit.id));
  st('relSt', miss.length ? 'Noch nicht bereit: ' + miss.join(', ') + '.' : 'Alles bereit' + (dup ? ' – Achtung, EAN ist schon in der Liste.' : '.') + (!ean && art ? ' Ohne EAN gibt es keinen Barcode.' : ''), miss.length ? '' : (dup || !ean ? 'warn' : 'ok'));
}
let pending = null;
async function buildFinal() {
  if (!S.part) return null;
  const A = S.part.F.area, r = S.rect;
  const rr = { u0: A.u0 + r.x0, u1: A.u0 + r.x1, v0: A.v0 + r.y0, v1: A.v0 + r.y1 };
  const wmm = rr.u1 - rr.u0, hmm = rr.v1 - rr.v0, p = Math.min(10, Math.sqrt(6e6 / (wmm * hmm)));
  const hiImg = V.warp(S.part.fp, S.part.F.H, rr, p);
  const f = S.part.fine;
  if (!bgOff && f) V.whiten(hiImg, { u0: r.x0 - f.reg.u0, v0: r.y0 - f.reg.v0 }, p, V.maskSampler(f.seg));
  const blob = await blobOf(bmpCanvas(hiImg), 'image/jpeg', 0.88);
  return { blob, wmm: Math.round(wmm * 10) / 10, hmm: Math.round(hmm * 10) / 10 };
}
$('bRel').onclick = async () => {
  const b = $('bRel'); b.disabled = true; b.classList.add('busy');
  try {
    const fin = await buildFinal();
    const ean = $('iEan').value.replace(/\s/g, ''), art = $('iArt').value.trim().slice(0, 80);
    const extra = (SET || DEF_SET).on.extra ? $('iExtra').value.trim().slice(0, 200) : undefined;
    pending = { fin, ean: X.eanValid(ean) ? ean : null, artnr: art || null, extra };
    const img = $('pvImg'); if (img.dataset.u) URL.revokeObjectURL(img.dataset.u);
    if (fin) { img.dataset.u = URL.createObjectURL(fin.blob); img.src = img.dataset.u; }
    else { img.dataset.u = ''; img.src = urls[S.edit.img] || ''; }
    $('pvArt').textContent = pending.artnr || '–';
    const pb = $('pvBar'); pb.textContent = '';
    if (pending.ean) pb.append(barcodeCanvas(pending.ean).c); else pb.textContent = 'kein Barcode (EAN fehlt)';
    const wm = fin ? fin.wmm : S.edit.wmm, hm = fin ? fin.hmm : S.edit.hmm;
    $('pvSize').textContent = fmt(wm) + ' × ' + fmt(hm) + ' mm';
    $('pvExtraL').hidden = $('pvExtra').hidden = extra === undefined; $('pvExtraL').textContent = extraName(); $('pvExtra').textContent = extra || '–';
    st('pvSt', pending.ean ? '' : 'Ohne EAN steht in der Liste kein Barcode.', pending.ean ? '' : 'warn');
    $('pvOk').textContent = S.edit ? 'Bestätigen – Änderung speichern' : 'Bestätigen – in die Liste';
    $('pv').classList.add('on');
  } catch (e) { st('relSt', 'Vorschau fehlgeschlagen: ' + (e.message || e), 'bad'); }
  b.classList.remove('busy'); ready();
};
$('pvBack').onclick = () => $('pv').classList.remove('on');
$('pv').addEventListener('click', e => { if (e.target === $('pv')) $('pv').classList.remove('on'); });
$('pvOk').onclick = async () => {
  const b = $('pvOk'); b.disabled = true; b.classList.add('busy');
  try {
    const row = { ean: pending.ean, artnr: pending.artnr };
    if (foldersOk && folders.length) row.ordner_id = $('relF').value || null;
    if (pending.extra !== undefined) row.extra = pending.extra || null;
    let path = null;
    if (pending.fin) {
      path = new Date().toISOString().slice(0, 10) + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
      const up = await sb.storage.from(CFG.bucket).upload(path, pending.fin.blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      Object.assign(row, { img: path, wmm: pending.fin.wmm, hmm: pending.fin.hmm });
    }
    const res = S.edit ? await dbSave(stamp(row), S.edit.id) : await dbSave({ ...row, created_by_email: me.email, created_by_name: myName || null });
    if (res.error) { if (path) await sb.storage.from(CFG.bucket).remove([path]); throw res.error; }
    if (S.edit && path && S.edit.img) sb.storage.from(CFG.bucket).remove([S.edit.img]).catch(() => {});
    toast((S.edit ? 'Gespeichert ✓ (' : 'In der Liste ✓ (') + (pending.artnr || pending.ean || '') + ')');
    $('pv').classList.remove('on');
    const wasEdit = !!S.edit;
    reset(); if (wasEdit) $('relF').value = curF !== 'all' && curF !== 'none' ? curF : ''; await loadList();
    if (row.ordner_id && curF !== 'all' && curF !== row.ordner_id) { setFolder(row.ordner_id); }
    if (wasEdit) tab('list');
  } catch (e) { const m = String(e.message || e); st('pvSt', /extra/.test(m) && /column|schema/i.test(m) ? 'Für das eigene Feld fehlt noch eine Spalte in Supabase – bitte das kurze SQL aus der Anleitung ausführen.' : 'Speichern fehlgeschlagen: ' + m, 'bad'); }
  b.disabled = false; b.classList.remove('busy');
};
function reset() {
  setErase(false); S.edit = null; $('editBar').hidden = true; S.labelCanvas = null; S.part = null; S.rect = null; S.eanAuto = S.artAuto = false;
  $('iEan').value = ''; $('iArt').value = ''; $('iExtra').value = ''; $('lThumb').hidden = true; $('edWrap').hidden = true;
  st('lSt', ''); st('pSt', ''); st('eanSt', ''); ready(); window.scrollTo(0, 0);
}
$('bReset').onclick = reset;

// ---------- Barcode-Grafik ----------
function barcodeCanvas(code) {
  const { m, guard } = X.eanModules(code), M = 4, ql = code.length === 13 ? 11 : 7, qr = 7, mods = ql + m.length + qr;
  const barH = 69 * M, txt = 9 * M, c = document.createElement('canvas'); c.width = mods * M; c.height = barH + txt + 2 * M;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let i = 0; i < m.length; i++) if (m[i] === '1') g.fillRect((ql + i) * M, M, M, guard.has(i) ? barH + txt * 0.5 : barH);
  g.font = (8 * M) + 'px Arial, sans-serif'; g.textAlign = 'center';
  const y = barH + txt + M;
  if (code.length === 13) {
    g.fillText(code[0], 5 * M, y);
    for (let i = 0; i < 6; i++) g.fillText(code[1 + i], (ql + 3 + i * 7 + 3.5) * M, y);
    for (let i = 0; i < 6; i++) g.fillText(code[7 + i], (ql + 50 + i * 7 + 3.5) * M, y);
  } else {
    for (let i = 0; i < 4; i++) g.fillText(code[i], (ql + 3 + i * 7 + 3.5) * M, y);
    for (let i = 0; i < 4; i++) g.fillText(code[4 + i], (ql + 36 + i * 7 + 3.5) * M, y);
  }
  return { c, wmm: mods * 0.33, hmm: c.height / M * 0.33 };
}

// ---------- Liste / Vorschau ----------
const dt = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const inFolder = it => curF === 'all' || (curF === 'none' ? !it.ordner_id : it.ordner_id === curF);
function filtered() { const q = $('iQ').value.trim().toLowerCase(), f = items.filter(inFolder); return q ? f.filter(i => (i.artnr || '').toLowerCase().includes(q) || (i.ean || '').includes(q)) : f; }
async function signUrls(paths) {
  const need = paths.filter(p => !urls[p]);
  for (let i = 0; i < need.length; i += 100) {
    const { data } = await sb.storage.from(CFG.bucket).createSignedUrls(need.slice(i, i + 100), 3600);
    (data || []).forEach(d => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
  }
}
async function loadList() {
  if (!sb || !me) return;
  const { data, error } = await sb.from(CFG.table).select('*').order('created_at', { ascending: false }).limit(2000);
  if (error) { $('tb').textContent = ''; const tr = $('tb').insertRow(), td = tr.insertCell(); td.colSpan = 9; td.className = 'empty'; td.textContent = 'Liste nicht ladbar: ' + error.message; return; }
  items = data || [];
  if (items.length && !('created_by_name' in items[0])) auditOk = false;
  $('nMissing').hidden = auditOk;
  const fr = await sb.from('ordner').select('*').order('name');
  foldersOk = !fr.error; folders = fr.data || [];
  if (curF !== 'all' && curF !== 'none' && !folders.some(f => f.id === curF)) setFolder('all');
  fillFolderSelects();
  $('cnt').textContent = items.length ? '(' + items.length + ')' : '';
  checkEan();
  if (!$('list').hidden) render();
}
// ---------- Ordner ----------
const folderName = id => { const f = folders.find(x => x.id === id); return f ? f.name : ''; };
function setFolder(id) { curF = id; ls.set('folder', id); }
function fillFolderSelects() {
  const has = foldersOk && folders.length > 0;
  for (const id of ['relF', 'mF']) {
    const sel = $(id), keep = sel.value; sel.textContent = '';
    sel.append(new Option('Ohne Ordner', ''));
    folders.forEach(f => sel.append(new Option(f.name, f.id)));
    sel.value = folders.some(f => f.id === keep) ? keep : '';
  }
  $('relFWrap').hidden = $('mFWrap').hidden = !has;
  if (has && !S.edit && !$('relF').dataset.touched && curF !== 'all' && curF !== 'none') $('relF').value = curF;
}
$('relF').onchange = () => { $('relF').dataset.touched = '1'; };
function renderFolders() {
  const bar = $('fbar'); bar.textContent = '';
  $('fMissing').hidden = foldersOk; bar.hidden = !foldersOk;
  if (!foldersOk) { $('factions').hidden = true; return; }
  const chip = (id, label, n, cls) => {
    const b = document.createElement('button'); b.className = 'chip' + (cls ? ' ' + cls : '');
    b.append(label); if (n !== undefined) { const sm = document.createElement('small'); sm.textContent = n; b.append(sm); }
    if (id) { b.setAttribute('aria-pressed', curF === id ? 'true' : 'false'); b.onclick = () => { setFolder(id); fillFolderSelects(); render(); }; }
    bar.append(b); return b;
  };
  chip('all', 'Alle', items.length);
  folders.forEach(f => chip(f.id, '📁 ' + f.name, items.filter(i => i.ordner_id === f.id).length));
  const none = items.filter(i => !i.ordner_id).length;
  if (folders.length && (none || curF === 'none')) chip('none', 'Ohne Ordner', none);
  chip(null, '+ Neuer Ordner', undefined, 'add').onclick = () => openFolderModal(null);
  if (folders.length) chip(null, '✎ Ordner verwalten', undefined, 'add').onclick = openManage;
  const isF = curF !== 'all' && curF !== 'none';
  $('factions').hidden = !isF;
  if (isF) { $('fName').textContent = 'Ordner „' + folderName(curF) + '“'; $('bFDel').dataset.c = ''; $('bFDel').textContent = 'Ordner löschen'; }
  const act = bar.querySelector('[aria-pressed=true]'); if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// Ordner verwalten: alle Ordner mit Umbenennen / Löschen
function openManage() { renderManage(); $('fmg').classList.add('on'); }
function renderManage() {
  const box = $('fmgList'); box.textContent = '';
  if (!folders.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Noch keine Ordner.'; box.append(p); }
  folders.forEach(f => {
    const n = items.filter(i => i.ordner_id === f.id).length, row = document.createElement('div'); row.className = 'frow';
    const nm = document.createElement('div'); nm.className = 'fn'; nm.textContent = '📁 ' + f.name; const sm = document.createElement('small'); sm.textContent = n + ' Artikel'; nm.append(sm);
    const ren = document.createElement('button'); ren.className = 'mini'; ren.textContent = 'Umbenennen';
    ren.onclick = () => { $('fmg').classList.remove('on'); fmBack = true; openFolderModal(f.id); };
    const del = document.createElement('button'); del.className = 'mini'; del.style.color = 'var(--bad)'; del.textContent = 'Löschen';
    del.onclick = async () => {
      if (!del.dataset.c) { del.dataset.c = '1'; del.textContent = 'Wirklich?'; return; }
      del.disabled = true;
      const { error } = await sb.from('ordner').delete().eq('id', f.id);
      if (error) { del.disabled = false; toast('Löschen fehlgeschlagen: ' + error.message); return; }
      if (curF === f.id) setFolder('all');
      toast('Ordner „' + f.name + '“ gelöscht' + (n ? ' – ' + n + ' Artikel unter „Ohne Ordner“' : ''));
      await loadList(); renderManage();
    };
    row.append(nm, ren, del); box.append(row);
  });
}
$('fmgClose').onclick = () => $('fmg').classList.remove('on');
$('fmg').addEventListener('click', e => { if (e.target === $('fmg')) $('fmg').classList.remove('on'); });
$('fmgNew').onclick = () => { $('fmg').classList.remove('on'); fmBack = true; openFolderModal(null); };
let fmBack = false;
let fmEdit = null;
function openFolderModal(id) {
  fmEdit = id; $('fmTitle').textContent = id ? 'Ordner umbenennen' : 'Neuer Ordner';
  $('fmOk').textContent = id ? 'Speichern' : 'Anlegen'; $('fmName').value = id ? folderName(id) : ''; st('fmSt', '');
  $('fm').classList.add('on'); setTimeout(() => $('fmName').focus(), 50);
}
const closeFm = () => { $('fm').classList.remove('on'); if (fmBack) { fmBack = false; openManage(); } };
$('fmCancel').onclick = closeFm; $('fm').addEventListener('click', e => { if (e.target === $('fm')) closeFm(); });
$('fmForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('fmName').value.trim().slice(0, 60);
  if (!name) return st('fmSt', 'Bitte einen Namen eingeben.', 'bad');
  if (folders.some(f => f.id !== fmEdit && f.name.toLowerCase() === name.toLowerCase())) return st('fmSt', 'Diesen Ordner gibt es schon.', 'bad');
  const b = $('fmOk'); b.disabled = true;
  const res = fmEdit ? await sb.from('ordner').update({ name }).eq('id', fmEdit)
    : await sb.from('ordner').insert({ name, created_by_email: me.email }).select().single();
  b.disabled = false;
  if (res.error) return st('fmSt', 'Fehlgeschlagen: ' + res.error.message, 'bad');
  if (!fmEdit) { setFolder(res.data.id); $('relF').dataset.touched = ''; }
  toast(fmEdit ? 'Ordner umbenannt' : 'Ordner „' + name + '“ angelegt'); await loadList(); closeFm();
});
$('bFRen').onclick = () => openFolderModal(curF);
$('bFDel').onclick = async () => {
  const b = $('bFDel'), n = items.filter(i => i.ordner_id === curF).length;
  if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = n ? 'Wirklich? ' + n + ' Artikel → „Ohne Ordner“' : 'Wirklich löschen?'; return; }
  const { error } = await sb.from('ordner').delete().eq('id', curF);
  if (error) { toast('Löschen fehlgeschlagen: ' + error.message); return; }
  toast('Ordner gelöscht' + (n ? ' – Artikel liegen jetzt unter „Ohne Ordner“' : '')); setFolder('all'); await loadList();
};

// ---------- A4-Seiten (wie Excel druckt: Hochformat, Ränder oben/unten 12,7 mm, links/rechts 10,2 mm, Kopfzeile auf jeder Seite) ----------
const PAGE = { h: 297 - 2 * 12.7, w: 210 - 2 * 10.16 }, PT = 25.4 / 72, HEAD_MM = 20 * PT;
const BAR_MM = { w: (11 + 95 + 7) * 0.33, h: 80 * 0.33 };
function rowMM(it, cols) {
  let h = 6;
  for (const c of cols) { if (c.k === 'img') h = Math.max(h, it.hmm || 0); if (c.k === 'bar' && it.ean && X.eanValid(it.ean)) h = Math.max(h, BAR_MM.h); }
  return Math.min(409, Math.max(20, (h + 4) / PT)) * PT;
}
function colsMM(list, cols) {
  const wChars = mm => Math.min(255, Math.ceil((mm * 96 / 25.4 + 14) / 7));
  return cols.reduce((sum, c) => {
    let w = c.w || 16;
    if (c.k === 'img') w = wChars(Math.max(20, ...list.map(i => i.wmm || 0)));
    if (c.k === 'bar') w = wChars(list.some(i => i.ean && X.eanValid(i.ean)) ? BAR_MM.w : 20);
    return sum + (w * 7 + 5) * 25.4 / 96;
  }, 0);
}
function paginate(list, cols) {
  const brk = new Set(); let used = HEAD_MM + firmHeadMM(), n = 1, sum = 0;
  list.forEach((it, i) => {
    const r = rowMM(it, cols); sum += r;
    if (used + r > PAGE.h + 0.01 && used > HEAD_MM) { brk.add(i); n++; used = HEAD_MM; }
    used += r;
  });
  return { brk, n, used, avg: list.length ? sum / list.length : 0, width: colsMM(list, cols) };
}
function renderPages(list, cols) {
  const box = $('pgInfo');
  if (!list.length) { box.hidden = true; return null; }
  const P = paginate(list, cols), free = Math.max(0, PAGE.h - P.used), pct = Math.round((P.used / PAGE.h) * 100);
  const more = P.avg ? Math.floor(free / P.avg) : 0;
  box.textContent = '';
  const t = document.createElement('div');
  t.innerHTML = '<b>' + list.length + ' Artikel = ' + P.n + ' A4-Seite' + (P.n > 1 ? 'n' : '') + '</b> · Seite ' + P.n + ' zu ' + pct + ' % voll – ' +
    (more > 0 ? 'Platz für etwa ' + more + ' weitere' + (more === 1 ? 'n Artikel' : ' Artikel') + ' ähnlicher Größe' : 'die nächste Seite beginnt bald');
  const m = document.createElement('div'); m.className = 'meter'; const bar = document.createElement('i'); bar.style.width = Math.min(100, pct) + '%'; m.append(bar);
  box.append(t, m);
  if (P.width > PAGE.w + 1) { const w = document.createElement('div'); w.className = 'w'; w.textContent = 'Achtung: Die Spalten sind zusammen ca. ' + Math.round(P.width) + ' mm breit, auf A4 passen ' + Math.round(PAGE.w) + ' mm. Excel druckt die rechten Spalten dann auf eigene Seiten – unter „Einstellungen“ Spalten abwählen.'; box.append(w); }
  box.hidden = false;
  return P;
}

// ---------- Name (wer hat was gemacht) ----------
let myName = '', auditOk = true;
function setName(n) {
  myName = n || ''; ls.set('myName', myName);
  $('hName').textContent = myName ? '(' + myName + ')' : ''; $('hName').hidden = !myName;
}
const AUDIT = ['created_by_name', 'updated_at', 'updated_by_name'];
const stamp = upd => Object.assign(upd, { updated_at: new Date().toISOString(), updated_by_name: myName || null });
// Schreibt in die Tabelle; fehlen die Namens-Spalten noch, wird ohne sie gespeichert.
async function dbSave(row, id) {
  const go = r => id ? sb.from(CFG.table).update(r).eq('id', id) : sb.from(CFG.table).insert(r);
  let res = await go(row);
  if (res.error && AUDIT.some(k => String(res.error.message).includes(k))) {
    auditOk = false; const r2 = { ...row }; AUDIT.forEach(k => delete r2[k]); res = await go(r2);
    if (!res.error) toast('Gespeichert – der Name wird erst nach dem Supabase-Update mitgespeichert.');
  }
  return res;
}

// ---------- Spalten-Auswahl ----------
const COLS = [
  { k: 'img', h: 'Bild (maßstäblich)', type: 'img' },
  { k: 'bar', h: 'Barcode', type: 'img' },
  { k: 'art', h: 'Artikelnummer', type: 'text', w: 18 },
  { k: 'ean', h: 'EAN', type: 'text', w: 16 },
  { k: 'extra', h: 'Eigenes Feld', type: 'text', w: 22 },
  { k: 'size', h: 'Maße B × H', type: 'text', w: 16 },
  { k: 'date', h: 'Erfasst am', type: 'text', w: 17 },
  { k: 'by', h: 'Erfasst von', type: 'text', w: 20 },
  { k: 'mod', h: 'Zuletzt geändert', type: 'text', w: 24 }
];
const DEF_SET = { on: { img: true, bar: true, art: true, date: true }, extraLabel: '' };
let SET = null;
try { SET = JSON.parse(ls.get('listSettings') || 'null'); } catch (e) {}
const extraName = () => (SET && SET.extraLabel) || 'Eigenes Feld';
const activeCols = () => COLS.filter(c => (SET || DEF_SET).on[c.k]).map(c => c.k === 'extra' ? { ...c, h: extraName() } : c);
function applySettings() {
  const on = (SET || DEF_SET).on;
  $('extraWrap').hidden = !on.extra; $('iExtraL').textContent = extraName();
  $('mExtraWrap').hidden = !on.extra; $('mExtraL').textContent = extraName();
  if (!$('list').hidden) render();
}
function openSettings(first) {
  const cur = SET || DEF_SET, box = $('setList'); box.textContent = '';
  for (const c of COLS) {
    const l = document.createElement('label'), i = document.createElement('input');
    l.className = 'chk'; i.type = 'checkbox'; i.dataset.k = c.k; i.checked = !!cur.on[c.k];
    l.append(i, ' ' + (c.k === 'extra' ? 'Eigenes Feld (selbst beschriftet)' : c.h.replace(' (maßstäblich)', ' (maßstabsgetreu)')));
    box.append(l);
  }
  $('setExtra').value = cur.extraLabel || ''; $('setName').value = myName;
  const upd = () => { $('setExtraWrap').hidden = !box.querySelector('[data-k=extra]').checked; };
  box.querySelector('[data-k=extra]').onchange = upd; upd();
  $('setCancel').hidden = !!first; st('setSt', '');
  fillFirmaForm();
  $('setm').classList.add('on');
}
$('setOk').onclick = () => {
  const on = {}; $('setList').querySelectorAll('input').forEach(i => { if (i.checked) on[i.dataset.k] = true; });
  const nm = $('setName').value.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!nm) { $('setName').focus(); return st('setSt', 'Bitte deinen Namen eintragen.', 'bad'); }
  if (!Object.keys(on).length) return st('setSt', 'Mindestens eine Spalte auswählen.', 'bad');
  const lbl = $('setExtra').value.trim();
  if (on.extra && !lbl) return st('setSt', 'Bitte einen Namen für das eigene Feld eingeben.', 'bad');
  SET = { on, extraLabel: lbl }; ls.set('listSettings', JSON.stringify(SET));
  if (nm !== myName) { setName(nm); if (sb && me) sb.auth.updateUser({ data: { name: nm } }).catch(() => {}); }
  $('setm').classList.remove('on'); applySettings(); toast('Einstellungen gespeichert');
  saveFirma().catch(e => toast('Firmen-Design: ' + (e.message || e)));
};
$('setCancel').onclick = () => $('setm').classList.remove('on');
// ---------- Firmen-Design (für alle, in Supabase-Tabelle "firma") ----------
const DEF_COLOR = '#1240e0';
let FIRMA = { name: '', color: '', logo: '', xl: true }, firmaOk = true, logoUrl = '', logoImg = null, fNewLogo = null, fDelLogo = false;
function lum(hex) { const n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function logoSize() { // im Excel ca. 14 mm hoch, höchstens 60 mm breit
  if (!logoImg) return null; const r = logoImg.naturalWidth / logoImg.naturalHeight; let h = 14, w = h * r; if (w > 60) { w = 60; h = w / r; } return { wmm: w, hmm: h };
}
const firmOn = () => FIRMA.xl !== false && !!(FIRMA.name || FIRMA.logo);
function firmHeadMM() { if (!firmOn()) return 0; const L = logoSize(); return Math.max(26 * PT, ((L ? L.hmm : 0) + 4)) + 18 * PT; }
function applyFirma() {
  const col = /^#[0-9a-f]{6}$/i.test(FIRMA.color || '') ? FIRMA.color : DEF_COLOR, root = document.documentElement.style;
  root.setProperty('--co', col); root.setProperty('--on', lum(col) > 0.45 ? '#111' : '#fff');
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = col;
  $('hTitle').textContent = FIRMA.name || 'Artikel-Erfassung'; document.title = FIRMA.name ? FIRMA.name + ' – Artikel-Erfassung' : 'Artikel-Erfassung';
  $('hLogo').hidden = !logoUrl; if (logoUrl) $('hLogo').src = logoUrl;
  $('xlLogo').hidden = !logoUrl; if (logoUrl) $('xlLogo').src = logoUrl;
  $('xlName').textContent = FIRMA.name || '';
  $('xlHead').hidden = !firmOn();
}
async function loadFirma() {
  if (!sb || !me) return;
  const { data, error } = await sb.from('firma').select('*').eq('id', 1).maybeSingle();
  if (error) { firmaOk = false; return; }
  firmaOk = true; FIRMA = Object.assign({ name: '', color: '', logo: '', xl: true }, data || {});
  logoUrl = ''; logoImg = null;
  if (FIRMA.logo) {
    const r = await sb.storage.from(CFG.bucket).createSignedUrl(FIRMA.logo, 3600 * 12);
    if (r.data && r.data.signedUrl) { logoUrl = r.data.signedUrl; logoImg = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = logoUrl; }); }
  }
  applyFirma(); if (!$('list').hidden) render();
}
function fillFirmaForm() {
  fNewLogo = null; fDelLogo = false;
  $('firmName').value = FIRMA.name || ''; $('fColor').value = /^#[0-9a-f]{6}$/i.test(FIRMA.color || '') ? FIRMA.color : DEF_COLOR; $('fXl').checked = FIRMA.xl !== false;
  $('fLogoPrev').hidden = !logoUrl; if (logoUrl) $('fLogoPrev').src = logoUrl; $('fLogoDel').hidden = !logoUrl;
  st('fSt', firmaOk ? '' : 'Für das Firmen-Design fehlt noch die Tabelle in Supabase – bitte einmal „supabase-update-firma.sql“ ausführen.', firmaOk ? '' : 'warn');
}
$('fLogo').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const { im, u } = await loadImg(f), c = toCanvas(im, 600); URL.revokeObjectURL(u);
    fNewLogo = await blobOf(c, 'image/png'); fDelLogo = false;
    $('fLogoPrev').src = URL.createObjectURL(fNewLogo); $('fLogoPrev').hidden = false; $('fLogoDel').hidden = false;
  } catch (x) { st('fSt', 'Logo nicht lesbar – bitte ein PNG oder JPG nehmen.', 'bad'); }
});
$('fLogoDel').onclick = () => { fNewLogo = null; fDelLogo = true; $('fLogoPrev').hidden = true; $('fLogoDel').hidden = true; };
$('fColorReset').onclick = () => { $('fColor').value = DEF_COLOR; };
async function saveFirma() {
  const name = $('firmName').value.trim().slice(0, 60), color = $('fColor').value.toLowerCase() === DEF_COLOR ? '' : $('fColor').value, xl = $('fXl').checked;
  const changed = name !== (FIRMA.name || '') || color !== (FIRMA.color || '') || xl !== (FIRMA.xl !== false) || fNewLogo || fDelLogo;
  if (!changed) return;
  if (!firmaOk) { toast('Firmen-Design nicht gespeichert – erst „supabase-update-firma.sql“ in Supabase ausführen.'); return; }
  let logo = FIRMA.logo || '';
  if (fNewLogo) {
    const path = 'firma/logo-' + Date.now() + '.png', up = await sb.storage.from(CFG.bucket).upload(path, fNewLogo, { contentType: 'image/png' });
    if (up.error) { toast('Logo-Upload fehlgeschlagen: ' + up.error.message); return; }
    if (logo) sb.storage.from(CFG.bucket).remove([logo]).catch(() => {}); logo = path;
  } else if (fDelLogo && logo) { sb.storage.from(CFG.bucket).remove([logo]).catch(() => {}); logo = ''; }
  const { error } = await sb.from('firma').upsert({ id: 1, name: name || null, color: color || null, logo: logo || null, xl, updated_at: new Date().toISOString() });
  if (error) { toast('Firmen-Design nicht gespeichert: ' + error.message); return; }
  fNewLogo = null; fDelLogo = false; await loadFirma(); toast('Firmen-Design gespeichert – gilt für alle');
}
// ---------- Menü (☰) ----------
function menu(open) {
  $('menu').hidden = !open; $('bMenu').setAttribute('aria-expanded', open ? 'true' : 'false');
}
$('bMenu').onclick = e => { e.stopPropagation(); menu($('menu').hidden); };
document.addEventListener('click', e => { if (!$('menu').hidden && !e.target.closest('.mnu')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').hidden) { menu(false); $('bMenu').focus(); } });
$('bSet').onclick = () => { menu(false); openSettings(false); };
$('bFMan').onclick = () => { menu(false); if (!foldersOk) { tab('list'); return; } openManage(); };
const sizeTxt = it => fmt(it.wmm) + ' × ' + fmt(it.hmm) + ' mm';
function textOf(k, it) {
  return k === 'art' ? it.artnr || '' : k === 'ean' ? it.ean || '' : k === 'extra' ? it.extra || '' : k === 'size' ? sizeTxt(it) : k === 'date' ? dt(it.created_at) : k === 'by' ? it.created_by_name || it.created_by_email || '' : k === 'mod' ? (it.updated_at ? (it.updated_by_name || '?') + ', ' + dt(it.updated_at) : '') : '';
}
async function render() {
  renderFolders();
  const list = filtered(), tb = $('tb'), cols = activeCols();
  if (shareFile) shareFile.stale = true; xlLabels();
  $('xlSub').textContent = xlSubText(); $('xlHead').hidden = !firmOn();
  const th = $('th'); th.textContent = '';
  const r1 = th.insertRow(), r2 = th.insertRow();
  r1.append(document.createElement('th')); const c0 = document.createElement('th'); c0.className = 'rn'; c0.textContent = '1'; r2.append(c0);
  cols.forEach((c, j) => { const a = document.createElement('th'); a.textContent = String.fromCharCode(65 + j); r1.append(a); const b = document.createElement('th'); b.textContent = c.h; r2.append(b); });
  const e0 = document.createElement('th'); r1.append(e0); const e1 = document.createElement('th'); r2.append(e1);
  if (cols.some(c => c.k === 'img')) await signUrls(list.map(i => i.img));
  tb.textContent = '';
  const P = renderPages(list, cols);
  if (!list.length) { const tr = tb.insertRow(), td = tr.insertCell(); td.colSpan = cols.length + 2; td.className = 'empty'; td.textContent = $('iQ').value.trim() ? 'Keine Treffer.' : curF !== 'all' ? 'In diesem Ordner ist noch nichts.' : 'Noch keine Artikel freigegeben.'; return; }
  const maxW = Math.max(...list.map(i => i.wmm || 10)), avail = Math.min(260, Math.max(120, window.innerWidth * 0.4)), sc = Math.min(2, avail / maxW);
  $('xlNote').textContent = 'Vorschau der Excel-Datei' + (cols.some(c => c.k === 'img') ? ', Bilder im Maßstab ca. 1 : ' + fmt(3.78 / sc) + ' – in Excel 1 : 1 (beim Drucken mit 100 %)' : '') + '. Zeile antippen zum Bearbeiten.';
  let pg = 1;
  list.forEach((it, n) => {
    if (P && P.brk.has(n)) { const br = tb.insertRow(); br.className = 'pg'; const bd = br.insertCell(); bd.colSpan = cols.length + 2; const sp = document.createElement('span'); sp.textContent = 'Seite ' + pg + ' voll · ab hier Seite ' + (++pg); bd.append(sp); }
    const tr = tb.insertRow(); tr.className = 'it'; tr.tabIndex = 0;
    const rn = tr.insertCell(); rn.className = 'rn'; rn.textContent = n + 2;
    for (const c of cols) {
      const td = tr.insertCell();
      if (c.k === 'img') { const im = document.createElement('img'); if (urls[it.img]) im.src = urls[it.img]; im.alt = it.artnr || it.ean || 'Artikel'; im.loading = 'lazy'; im.style.width = (it.wmm * sc) + 'px'; im.style.height = (it.hmm * sc) + 'px'; td.append(im); }
      else if (c.k === 'bar') { if (it.ean && X.eanValid(it.ean)) { const bc = barcodeCanvas(it.ean); bc.c.style.width = Math.min(150, bc.wmm * 3) + 'px'; bc.c.style.height = 'auto'; bc.c.style.display = 'block'; td.append(bc.c); } else td.textContent = '–'; }
      else { td.textContent = textOf(c.k, it) || '–'; if (c.k !== 'extra' && c.k !== 'art') td.className = 'n'; }
    }
    const ed = tr.insertCell(), eb = document.createElement('button'); eb.className = 'mini'; eb.textContent = 'Bearbeiten'; ed.append(eb);
    tr.onclick = () => openEdit(it); tr.onkeydown = ev => { if (ev.key === 'Enter') openEdit(it); };
  });
}
$('iQ').addEventListener('input', render);
let rw = window.innerWidth; window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - rw) > 60) { rw = window.innerWidth; if (!$('list').hidden) render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadList(); });

// ---------- Bearbeiten ----------
function openEdit(it) {
  editing = it; $('mImg').src = urls[it.img] || ''; $('mArt').value = it.artnr || ''; $('mEan').value = it.ean || ''; $('mExtra').value = it.extra || ''; $('mF').value = it.ordner_id || ''; st('mSt', '');
  $('mWho').textContent = 'Erfasst von ' + (it.created_by_name || it.created_by_email || '?') + ' am ' + dt(it.created_at) + (it.updated_at ? ' · zuletzt geändert von ' + (it.updated_by_name || '?') + ' am ' + dt(it.updated_at) : '');
  $('mDel').textContent = 'Löschen'; $('mDel').dataset.c = ''; $('mod').classList.add('on');
}
$('mRedo').onclick = () => {
  const it = editing; closeEdit(); reset();
  S.edit = it; $('editName').textContent = it.artnr || it.ean || 'Artikel';
  $('editBar').hidden = false;
  $('iArt').value = it.artnr || ''; $('iEan').value = it.ean || ''; $('iExtra').value = it.extra || ''; checkEan();
  $('relF').value = it.ordner_id || '';
  tab('cap'); ready();
};
const closeEdit = () => { $('mod').classList.remove('on'); editing = null; };
$('mCancel').onclick = closeEdit; $('mod').addEventListener('click', e => { if (e.target === $('mod')) closeEdit(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && editing) closeEdit(); });
$('mSave').onclick = async () => {
  const ean = $('mEan').value.replace(/\s/g, ''), art = $('mArt').value.trim();
  if (ean && !X.eanValid(ean)) return st('mSt', 'EAN-Prüfziffer passt nicht.', 'bad');
  if (!ean && !art) return st('mSt', 'EAN oder Artikelnummer angeben.', 'bad');
  const upd = { ean: ean || null, artnr: art.slice(0, 80) || null };
  if ((SET || DEF_SET).on.extra) upd.extra = $('mExtra').value.trim().slice(0, 200) || null;
  if (foldersOk && folders.length) upd.ordner_id = $('mF').value || null;
  const { error } = await dbSave(stamp(upd), editing.id);
  if (error) return st('mSt', 'Speichern fehlgeschlagen: ' + error.message, 'bad');
  toast('Gespeichert'); closeEdit(); loadList();
};
$('mDel').onclick = async () => {
  const b = $('mDel');
  if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Wirklich löschen?'; return; }
  const it = editing, { error } = await sb.from(CFG.table).delete().eq('id', it.id);
  if (error) return st('mSt', 'Löschen fehlgeschlagen: ' + error.message, 'bad');
  sb.storage.from(CFG.bucket).remove([it.img]).catch(() => {});
  toast('Gelöscht'); closeEdit(); loadList();
};

// ---------- Excel ----------
function saveFile(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
function xlSubText() {
  const fn = curF === 'all' ? '' : curF === 'none' ? 'Ohne Ordner' : folderName(curF);
  return 'Artikelliste' + (fn ? ' · ' + fn : '') + ' · Stand ' + new Date().toLocaleDateString('de-DE');
}
async function makeXlsx(btn) {
  const list = filtered(), cols = activeCols(), rows = [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i]; btn.textContent = 'Excel wird erstellt … ' + (i + 1) + '/' + list.length;
    const row = [];
    for (const c of cols) {
      if (c.k === 'img') { const dl = await sb.storage.from(CFG.bucket).download(it.img); if (dl.error) throw dl.error; row.push({ data: new Uint8Array(await dl.data.arrayBuffer()), ext: 'jpeg', wmm: it.wmm, hmm: it.hmm }); }
      else if (c.k === 'bar') { if (it.ean && X.eanValid(it.ean)) { const bc = barcodeCanvas(it.ean); row.push({ data: new Uint8Array(await (await blobOf(bc.c, 'image/png')).arrayBuffer()), ext: 'png', wmm: bc.wmm, hmm: bc.hmm }); } else row.push(null); }
      else row.push(textOf(c.k, it));
    }
    rows.push(row);
  }
  let opt = { footer: FIRMA.name || '' };
  if (firmOn()) {
    let logo = null;
    if (FIRMA.logo && logoImg) { const dl = await sb.storage.from(CFG.bucket).download(FIRMA.logo); if (!dl.error) logo = { data: new Uint8Array(await dl.data.arrayBuffer()), ext: 'png', ...logoSize() }; }
    opt.head = { title: FIRMA.name || '', sub: xlSubText(), logo };
  }
  const out = X.build(rows, cols, opt);
  const d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fn = curF === 'none' ? 'Ohne Ordner' : folderName(curF), safe = fn.replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
  const name = 'Artikelliste ' + (safe ? safe + ' ' : '') + stamp + '.xlsx', type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return { blob: new Blob([out], { type }), name, type, key: JSON.stringify(FIRMA) + curF + list.map(i => i.id + i.artnr + i.ean + i.img + (i.extra || '')).join('|') + JSON.stringify(cols) };
}
function xlLabels() { const n = filtered().length; $('bXl').textContent = 'Excel herunterladen (' + n + ')'; $('bShare').textContent = 'Excel teilen'; $('bXl').disabled = $('bShare').disabled = !n; }
$('bXl').onclick = async () => {
  const b = $('bXl'); b.disabled = true; b.classList.add('busy');
  try { const f = await makeXlsx(b); saveFile(f.blob, f.name); toast('Excel erstellt'); }
  catch (e) { toast('Excel fehlgeschlagen: ' + (e.message || e)); }
  b.classList.remove('busy'); xlLabels();
};
// Teilen (Mail, WhatsApp, …) über das Teilen-Menü des Handys. Datei wird vorbereitet; falls das Handy
// nach der Wartezeit einen zweiten Tipp verlangt, steht sie dann sofort bereit.
let shareFile = null;
$('bShare').onclick = async () => {
  const b = $('bShare');
  if (!navigator.share) { toast('Teilen wird von diesem Browser nicht unterstützt – bitte herunterladen.'); return; }
  try {
    if (!shareFile || shareFile.stale) {
      b.disabled = true; b.classList.add('busy');
      const f = await makeXlsx(b);
      shareFile = { file: new File([f.blob], f.name, { type: f.type }), name: f.name };
      b.classList.remove('busy'); b.disabled = false;
    }
    const data = { files: [shareFile.file], title: shareFile.name, text: 'Artikelliste' };
    if (navigator.canShare && !navigator.canShare(data)) { toast('Dateien teilen geht hier nicht – bitte herunterladen.'); xlLabels(); return; }
    await navigator.share(data);
    shareFile.stale = true; xlLabels();
  } catch (e) {
    b.classList.remove('busy'); b.disabled = false;
    if (e && e.name === 'NotAllowedError' && shareFile && !shareFile.stale) { b.textContent = 'Bereit – jetzt teilen'; toast('Excel ist fertig – bitte nochmal auf „Bereit – jetzt teilen“ tippen'); }
    else if (e && e.name === 'AbortError') { shareFile.stale = true; xlLabels(); }
    else { toast('Teilen fehlgeschlagen: ' + ((e && e.message) || e)); xlLabels(); }
  }
};

// ---------- Anmeldung ----------
function showApp(user) {
  me = user;
  $('login').hidden = !!user; $('tabs').hidden = !user; $('bMenu').hidden = !user; menu(false);
  applySettings();
  if (user) setName((user.user_metadata && user.user_metadata.name) || ls.get('myName') || ''); else setName('');
  if (user && (!SET || !myName)) setTimeout(() => openSettings(true), 300);
  $('sub').textContent = 'Bitte anmelden'; $('sub').hidden = !!user;
  $('who').textContent = user ? 'Angemeldet als ' + user.email : '';
  if (user) { tab(location.hash === '#liste' ? 'list' : 'cap'); loadList(); loadFirma(); }
  else { $('cap').hidden = true; $('list').hidden = true; FIRMA = { name: '', color: '', logo: '', xl: true }; logoUrl = ''; logoImg = null; applyFirma(); }
  ready();
}
$('fLogin').addEventListener('submit', async e => {
  e.preventDefault();
  const b = $('bLogin'); b.disabled = true; b.classList.add('busy'); st('loginSt', '');
  if (!sb) { b.disabled = false; b.classList.remove('busy'); return st('loginSt', 'Keine Verbindung zum Speicher – Internet prüfen und Seite neu laden.', 'bad'); }
  let data = {}, error = null;
  try { ({ data, error } = await sb.auth.signInWithPassword({ email: $('iMail').value.trim(), password: $('iPw').value })); } catch (x) { error = x; }
  b.disabled = false; b.classList.remove('busy');
  if (error) return st('loginSt', /invalid/i.test(error.message) ? 'E-Mail oder Passwort falsch.' : 'Anmeldung fehlgeschlagen: ' + error.message, 'bad');
  $('iPw').value = ''; showApp(data.user);
});
$('bOut').onclick = async () => { menu(false); await sb.auth.signOut(); items = []; urls = {}; showApp(null); };

(async () => {
  if (!window.supabase || !CFG) { $('login').hidden = false; st('loginSt', 'Verbindung zum Speicher nicht möglich (Internet?).', 'bad'); return; }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  showApp(data.session ? data.session.user : null);
  sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_OUT') showApp(null); });
  // Live-Aktualisierung, wenn Kollegen etwas freigeben
  try { sb.channel('artikel').on('postgres_changes', { event: '*', schema: 'public', table: CFG.table }, () => loadList()).on('postgres_changes', { event: '*', schema: 'public', table: 'ordner' }, () => loadList()).subscribe(); } catch (e) {}
})();
}
