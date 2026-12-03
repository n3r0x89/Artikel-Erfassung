// Messblatt-Bildverarbeitung: Marker finden, entzerren, Teil zuschneiden.
// Bilder: {w,h,data} mit RGBA-Daten (Uint8ClampedArray/Uint8Array).
const V = (() => {
  // Markermitten-Abstände auf dem Blatt (mm), siehe sheet.py
  const SHORT = 182, LONG = 269;
  // Suchbereich relativ zur Markermitte oben links (mm), in Hochformat-Koordinaten
  const LAT0 = -2.5, LAT1 = SHORT + 2.5, LON0 = 12.5, LON1 = LONG - 12.5;

  function gray(img) {
    const n = img.w * img.h, g = new Float32Array(n), d = img.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }

  function binarize(g, w, h) {
    const W = w + 1, I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + s; }
    }
    const r = Math.max(8, Math.round(Math.max(w, h) / 22));
    const b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const m = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
        const v = g[y * w + x];
        b[y * w + x] = (v < m * 0.78 && v < m - 12) ? 1 : 0;
      }
    }
    return b;
  }

  function components(b, w, h, minArea) {
    const lab = new Int32Array(w * h), comps = [], st = new Int32Array(w * h);
    let id = 0;
    for (let s = 0; s < w * h; s++) {
      if (!b[s] || lab[s]) continue;
      id++; let sp = 0; st[sp++] = s; lab[s] = id;
      let a = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (sp) {
        const p = st[--sp], x = p % w, y = (p - x) / w;
        a++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (b[q] && !lab[q]) { lab[q] = id; st[sp++] = q; }
          }
        }
      }
      if (a >= minArea) comps.push({ id, a, sx, sy, x0, x1, y0, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1, cx: sx / a, cy: sy / a });
    }
    return { lab, comps };
  }

  function detectMarkers(img) {
    const { w, h } = img;
    const b = binarize(gray(img), w, h);
    const { comps } = components(b, w, h, 6);
    const centers = [], rings = [];
    for (const c of comps) {
      const asp = c.bw / c.bh, fill = c.a / (c.bw * c.bh);
      if (asp < 0.3 || asp > 3.3) continue;
      if (fill > 0.45 && c.a >= 6) centers.push(c);
      if (fill > 0.18 && fill < 0.8 && c.a >= 30) rings.push(c);
    }
    const B = 40, grid = new Map();
    for (const r of rings) {
      const k = Math.floor(r.cx / B) + ',' + Math.floor(r.cy / B);
      (grid.get(k) || grid.set(k, []).get(k)).push(r);
    }
    const cands = [];
    for (const c of centers) {
      const gx = Math.floor(c.cx / B), gy = Math.floor(c.cy / B);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const r of grid.get((gx + i) + ',' + (gy + j)) || []) {
          if (r === c) continue;
          if (!(r.x0 < c.x0 && r.x1 > c.x1 && r.y0 < c.y0 && r.y1 > c.y1)) continue;
          const ar = r.a / c.a, wr = (r.bw + r.bh) / (c.bw + c.bh);
          if (ar < 1.3 || ar > 5.5 || wr < 1.6 || wr > 3.4) continue;
          const d = Math.hypot(r.cx - c.cx, r.cy - c.cy), sz = (r.bw + r.bh) / 2;
          if (d > 0.15 * sz) continue;
          const score = Math.abs(Math.log(ar / 2.67)) + Math.abs(Math.log(wr / 2.33)) + 3 * d / sz;
          const A = r.a + c.a;
          cands.push({ x: (r.sx + c.sx) / A, y: (r.sy + c.sy) / A, sz, score });
        }
      }
    }
    cands.sort((p, q) => p.score - q.score);
    // Duplikate entfernen
    const uniq = [];
    for (const c of cands) if (!uniq.some(u => Math.hypot(u.x - c.x, u.y - c.y) < u.sz)) uniq.push(c);
    const top = uniq.slice(0, 12);
    if (top.length < 4) return { ok: false, found: top.length, cands: top };
    let best = null;
    for (let a = 0; a < top.length; a++) for (let b2 = a + 1; b2 < top.length; b2++)
      for (let c = b2 + 1; c < top.length; c++) for (let d = c + 1; d < top.length; d++) {
        const q = order([top[a], top[b2], top[c], top[d]]);
        if (!q) continue;
        const szs = q.map(p => p.sz), sr = Math.max(...szs) / Math.min(...szs);
        if (sr > 2.2) continue;
        const s1 = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, s2 = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
        const ratio = Math.max(s1, s2) / Math.min(s1, s2);
        if (ratio < 1.05 || ratio > 2.6) continue;
        const mean = szs.reduce((x, y) => x + y) / 4;
        // Markergröße passt zum Abstand? (14 mm Marker bei 182 mm kurzer Seite)
        const exp = Math.min(s1, s2) * 14 / SHORT;
        if (mean / exp < 0.5 || mean / exp > 2) continue;
        const area = quadArea(q);
        const sc = area * Math.exp(-q.reduce((s, p) => s + p.score, 0));
        if (!best || sc > best.sc) best = { sc, q };
      }
    if (!best) return { ok: false, found: top.length, cands: top };
    return { ok: true, pts: best.q.map(p => ({ x: p.x, y: p.y })) };
  }
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  function quadArea(q) { let s = 0; for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; s += p.x * r.y - r.x * p.y; } return Math.abs(s) / 2; }
  // Reihenfolge: oben links, oben rechts, unten rechts, unten links (im Bild); null wenn nicht konvex
  function order(ps) {
    const cx = ps.reduce((s, p) => s + p.x, 0) / 4, cy = ps.reduce((s, p) => s + p.y, 0) / 4;
    const q = ps.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return null;
    }
    let k = 0; for (let i = 1; i < 4; i++) if (q[i].x + q[i].y < q[k].x + q[k].y) k = i;
    return [q[k], q[(k + 1) % 4], q[(k + 2) % 4], q[(k + 3) % 4]];
  }

  // Homographie: bildet src[i] auf dst[i] ab
  function homography(src, dst) {
    const A = [], bb = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], X = dst[i].x, Y = dst[i].y;
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); bb.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); bb.push(Y);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
      for (let r = 0; r < n; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        bb[r] -= f * bb[c];
      }
    }
    const hh = bb.map((v, i) => v / A[i][i]); hh.push(1);
    return hh;
  }
  const apply = (H, u, v) => { const z = H[6] * u + H[7] * v + 1; return { x: (H[0] * u + H[1] * v + H[2]) / z, y: (H[3] * u + H[4] * v + H[5]) / z }; };

  // Rahmen: mm-Koordinaten in Bildausrichtung. pts in Bildpixeln (volle Auflösung). k = Druckfaktor.
  function frame(pts, k) {
    k = k || 1;
    const top = (dist(pts[0], pts[1]) + dist(pts[3], pts[2])) / 2, side = (dist(pts[0], pts[3]) + dist(pts[1], pts[2])) / 2;
    const landscape = top > side;
    const U = (landscape ? LONG : SHORT) * k, Vv = (landscape ? SHORT : LONG) * k;
    const dst = [{ x: 0, y: 0 }, { x: U, y: 0 }, { x: U, y: Vv }, { x: 0, y: Vv }];
    const H = homography(dst, pts); // mm -> Bild
    // Suchbereich (mm) in Bildausrichtung
    const lat = [LAT0 * k, LAT1 * k], lon = [LON0 * k, LON1 * k];
    const area = landscape ? { u0: lon[0], u1: lon[1], v0: lat[0], v1: lat[1] } : { u0: lat[0], u1: lat[1], v0: lon[0], v1: lon[1] };
    return { H, landscape, U, V: Vv, area };
  }

  // Ausschnitt [u0..u1]x[v0..v1] mm mit p px/mm aus src rendern (bilinear)
  function warp(src, H, r, p) {
    const w = Math.max(1, Math.round((r.u1 - r.u0) * p)), h = Math.max(1, Math.round((r.v1 - r.v0) * p));
    const out = new Uint8ClampedArray(w * h * 4), d = src.data, sw = src.w, sh = src.h;
    for (let j = 0; j < h; j++) {
      const v = r.v0 + (j + 0.5) / p;
      for (let i = 0; i < w; i++) {
        const u = r.u0 + (i + 0.5) / p;
        const z = H[6] * u + H[7] * v + 1;
        let x = (H[0] * u + H[1] * v + H[2]) / z - 0.5, y = (H[3] * u + H[4] * v + H[5]) / z - 0.5;
        const o = (j * w + i) * 4;
        if (x < 0) x = 0; if (y < 0) y = 0; if (x > sw - 1.001) x = sw - 1.001; if (y > sh - 1.001) y = sh - 1.001;
        const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
        const a = (yi * sw + xi) * 4, b = a + 4, c = a + sw * 4, e = c + 4;
        for (let ch = 0; ch < 3; ch++) {
          const t = d[a + ch] + (d[b + ch] - d[a + ch]) * fx, s = d[c + ch] + (d[e + ch] - d[c + ch]) * fx;
          out[o + ch] = t + (s - t) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return { w, h, data: out };
  }

  // ---- Segmentierung: Papierhintergrund (lokal geschätzt) vs. Teil ----
  function boxBlur(a, w, h, r) { // in-place-sicher, 3 Durchgänge ~ Gauß
    let src = a, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) { let s = 0, n = 0; const o = y * w;
        for (let x = -r; x < w + r; x++) {
          if (x + r < w && x + r >= 0) { s += src[o + x + r]; n++; }
          if (x - r - 1 >= 0 && x - r - 1 < w) { s -= src[o + x - r - 1]; n--; }
          if (x >= 0 && x < w) tmp[o + x] = s / n;
        } }
      for (let x = 0; x < w; x++) { let s = 0, n = 0;
        for (let y = -r; y < h + r; y++) {
          if (y + r < h && y + r >= 0) { s += tmp[(y + r) * w + x]; n++; }
          if (y - r - 1 >= 0 && y - r - 1 < h) { s -= tmp[(y - r - 1) * w + x]; n--; }
          if (y >= 0 && y < h) out[y * w + x] = s / n;
        } }
      src = out; if (pass < 2) { const t = new Float32Array(out); src = t; }
    }
    return out;
  }
  function morph(m, w, h, r, dil) { // quadratisches Strukturelement, separabel
    const t = new Uint8Array(w * h), o = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = dil ? 0 : 1;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const q = m[y * w + k]; if (dil ? q : !q) { v = dil ? 1 : 0; break; } }
      t[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = dil ? 0 : 1;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const q = t[k * w + x]; if (dil ? q : !q) { v = dil ? 1 : 0; break; } }
      o[y * w + x] = v;
    }
    return o;
  }
  function fillHoles(m, w, h) {
    const out = new Uint8Array(w * h).fill(1), st = [];
    const push = i => { if (!m[i] && out[i]) { out[i] = 0; st.push(i); } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w;
      if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w); }
    return out;
  }
  function isObj(r, g, b, R, G, B, T) {
    const lr = (r + g + b) / (R + G + B);
    const a = r / R, c = g / G, d = b / B, mean = (a + c + d) / 3;
    const cd = (Math.max(a, c, d) - Math.min(a, c, d)) / Math.max(0.05, mean);
    return lr < T.dark || lr > T.bright || cd > T.chroma;
  }
  const TH = { deep: 0.32, bright: 1.22, chroma: 0.14, tex: 0.03, edgeStep: 0.06, shadowChroma: 0.12, shadowTex: 0.035 };

  // Komponenten behalten: größte + alle ab frac * größte
  function keepBig(m, w, h, p, frac) {
    const { lab, comps } = components(m, w, h, Math.round(4 * p * p));
    const out = new Uint8Array(w * h);
    if (!comps.length) return { out, comps: [] };
    const big = Math.max(...comps.map(c => c.a)), keep = new Set();
    for (const c of comps) if (c.a >= big * frac) keep.add(c.id);
    for (let i = 0; i < w * h; i++) if (keep.has(lab[i])) out[i] = 1;
    return { out, comps: comps.filter(c => keep.has(c.id)) };
  }

  // img mit p px/mm -> {mask, w, h, p, box (mm), bgMM(u,v,c)} oder null.
  // opt.bg(xPx, yPx, c): fertige Hintergrundschätzung (z. B. aus der groben Stufe)
  function segment(img, p, T, opt) {
    T = Object.assign({}, TH, T || {}); opt = opt || {};
    const { w, h, data } = img, W = Math.max(4, Math.round(w / p)), H = Math.max(4, Math.round(h / p));
    let bg = null, bgAt = opt.bg;
    if (!bgAt) {
      // 1 px/mm Mittelwertbild, Hintergrund iterativ per normierter Faltung (nur Papierpixel)
      const ch = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)], cnt = new Float32Array(W * H);
      for (let y = 0; y < h; y++) { const Y = Math.min(H - 1, (y / p) | 0);
        for (let x = 0; x < w; x++) { const X = Math.min(W - 1, (x / p) | 0), i = Y * W + X, o = (y * w + x) * 4;
          ch[0][i] += data[o]; ch[1][i] += data[o + 1]; ch[2][i] += data[o + 2]; cnt[i]++; } }
      for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) ch[c][i] /= Math.max(1, cnt[i]);
      let wt = new Float32Array(W * H).fill(1);
      const R = 10;
      for (let it = 0; it < 4; it++) {
        const den = boxBlur(wt, W, H, R);
        bg = ch.map(a => { const num = new Float32Array(W * H); for (let i = 0; i < W * H; i++) num[i] = a[i] * wt[i]; const n = boxBlur(num, W, H, R); for (let i = 0; i < W * H; i++) n[i] = den[i] > 1e-3 ? n[i] / den[i] : 200; return n; });
        const ob = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) ob[i] = isObj(ch[0][i], ch[1][i], ch[2][i], bg[0][i], bg[1][i], bg[2][i], { dark: 0.8, bright: 1.12, chroma: 0.08 }) ? 1 : 0;
        const ex = morph(ob, W, H, 3, true);
        for (let i = 0; i < W * H; i++) wt[i] = ex[i] ? 0 : 1;
      }
      bgAt = (x, y, c) => { let X = x / p - 0.5, Y = y / p - 0.5; X = Math.max(0, Math.min(W - 1.001, X)); Y = Math.max(0, Math.min(H - 1.001, Y));
        const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, a = bg[c], i = yi * W + xi;
        return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy; };
    }
    const bgMM = (u, v, c) => bgAt(u * p, v * p, c);
    // Rasterlinien des Messblatts (bekannte Phase in mm) von Textur/Kanten ausnehmen
    const G = opt.grid, gw = 0.4;
    const onGrid = G ? (x, y) => { const u = (x + 0.5) / p + G.ou - G.px, v = (y + 0.5) / p + G.ov - G.py;
      const du = ((u % 10) + 10) % 10, dv = ((v % 10) + 10) % 10; return du < gw || du > 10 - gw || dv < gw || dv > 10 - gw; } : () => false;
    const gridM = new Uint8Array(w * h); if (G) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gridM[y * w + x] = onGrid(x, y) ? 1 : 0;
    const m = new Uint8Array(w * h), L = new Float32Array(w * h), CD = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, R0 = bgAt(x, y, 0), G0 = bgAt(x, y, 1), B0 = bgAt(x, y, 2), i = y * w + x;
      const a = data[o] / R0, c = data[o + 1] / G0, d = data[o + 2] / B0, mean = (a + c + d) / 3;
      L[i] = (data[o] + data[o + 1] + data[o + 2]) / (R0 + G0 + B0);
      CD[i] = (Math.max(a, c, d) - Math.min(a, c, d)) / Math.max(0.05, mean);
    }
    // Struktur: Teile haben Kanten/Textur, Schatten sind weich
    const Lb = boxBlur(L, w, h, Math.max(1, Math.round(p * 0.5))), dev = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) dev[i] = gridM[i] ? 0 : Math.abs(L[i] - Lb[i]);
    const tex = boxBlur(dev, w, h, Math.max(1, Math.round(p * 0.75)));
    for (let i = 0; i < w * h; i++) {
      const l = L[i];
      m[i] = (CD[i] > T.chroma || l > T.bright || l < T.deep || (l < 0.9 && tex[i] > T.tex)) ? 1 : 0;
    }
    const r1 = Math.max(1, Math.round(p * 0.2));
    let mm = morph(morph(m, w, h, r1, false), w, h, r1, true);                   // Öffnen: Rasterlinien/Rauschen weg
    const rc = Math.max(1, Math.round(p * 0.75));
    mm = morph(morph(mm, w, h, rc, true), w, h, rc, false);                       // Schließen: Lücken in Kanten zu
    mm = fillHoles(mm, w, h);
    mm = keepBig(mm, w, h, p, 0.03).out;
    const ro = Math.max(1, Math.round(p * 0.6));
    mm = morph(morph(mm, w, h, ro, false), w, h, ro, true);                       // Öffnen: dünne Schatten-Anhängsel ab
    let kb = keepBig(mm, w, h, p, opt.keepFrac || 0.12);
    mm = fillHoles(kb.out, w, h);
    // Schatten abschälen: vom Rand her neutrale, weiche, dunklere Pixel entfernen, an echten Kanten stoppen
    // Graustufen-Schließen entfernt dünne dunkle Rasterlinien, echte Kanten bleiben
    const gm = (src, r, mx) => { const t = new Float32Array(w * h), o = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = src[y * w + x]; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const q = src[y * w + k]; v = mx ? Math.max(v, q) : Math.min(v, q); } t[y * w + x] = v; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = t[y * w + x]; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const q = t[k * w + x]; v = mx ? Math.max(v, q) : Math.min(v, q); } o[y * w + x] = v; }
      return o; };
    const rg = Math.max(1, Math.round(p * 0.25));
    const Ls2 = gm(gm(L, rg, true), rg, false), k2 = 1, maxD = Math.round(p * (opt.peelMM || 12));
    const edge = new Uint8Array(w * h);
    for (let y = k2; y < h - k2; y++) for (let x = k2; x < w - k2; x++) {
      const i = y * w + x, g = Math.hypot(Ls2[i + k2] - Ls2[i - k2], Ls2[i + k2 * w] - Ls2[i - k2 * w]);
      if (g > T.edgeStep && !gridM[i]) edge[i] = 1;
    }
    const edgeD = morph(edge, w, h, 1, true);
    // Ist das Teil überwiegend farbig (Messing, Kupfer, Kunststoff)? Dann gilt jeder neutrale, glatte Randbereich als Schatten.
    let nObj = 0, nCol = 0;
    for (let i = 0; i < w * h; i++) if (mm[i]) { nObj++; if (CD[i] > T.chroma) nCol++; }
    const colored = nObj > 0 && nCol / nObj > 0.45;
    // typische Farbstärke des Teils (Median) – Schatten unter Messing sind leicht gefärbt, aber deutlich schwächer
    let cdThr = T.shadowChroma;
    if (colored) { const hist = new Uint32Array(101); for (let i = 0; i < w * h; i++) if (mm[i]) hist[Math.min(100, Math.round(CD[i] * 100))]++;
      let acc = 0, med = 0; for (let k = 0; k <= 100; k++) { acc += hist[k]; if (acc >= nObj / 2) { med = k / 100; break; } }
      cdThr = Math.min(0.4, Math.max(T.shadowChroma, med * 0.65)); }
    let texC = null;
    if (colored) { const lb = boxBlur(L, w, h, Math.max(1, Math.round(p * 0.4))), dv = new Float32Array(w * h); for (let i = 0; i < w * h; i++) dv[i] = gridM[i] ? 0 : Math.abs(L[i] - lb[i]); texC = boxBlur(dv, w, h, Math.max(1, Math.round(p * 0.5))); }
    const shadowLike = colored
      ? i => CD[i] < cdThr && L[i] < 0.97 && L[i] > 0.1 && texC[i] < T.shadowTex
      : i => CD[i] < T.shadowChroma && L[i] < 0.97 && L[i] > 0.18 && !edgeD[i];
    const depth = new Int32Array(w * h).fill(-1), q = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;
      if (mm[i] && ((x === 0 || !mm[i - 1]) || (x === w - 1 || !mm[i + 1]) || (y === 0 || !mm[i - w]) || (y === h - 1 || !mm[i + w])) && (colored ? (CD[i] < cdThr && L[i] < 0.97) : shadowLike(i))) { depth[i] = 0; q.push(i); } }
    if (opt.debug) opt.debug({ colored, nObj, nCol, cdThr, seeds: q.length, CD, L, texC });
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi]; mm[i] = 0; const d = depth[i]; if (d >= maxD) continue;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && mm[j] && depth[j] < 0 && shadowLike(j)) { depth[j] = d + 1; q.push(j); }
    }
    mm = morph(morph(mm, w, h, r1 + 1, false), w, h, r1 + 1, true);
    if (colored) { const rcl = Math.max(1, Math.round(p * 0.5)); mm = morph(morph(mm, w, h, rcl, true), w, h, rcl, false); }
    kb = keepBig(mm, w, h, p, opt.keepFrac || 0.12);
    mm = fillHoles(kb.out, w, h);
    if (!kb.comps.length) return null;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (const c of kb.comps) { x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1); y0 = Math.min(y0, c.y0); y1 = Math.max(y1, c.y1); }
    return { mask: mm, w, h, p, box: { u0: x0 / p, u1: (x1 + 1) / p, v0: y0 / p, v1: (y1 + 1) / p }, bgMM };
  }
  // Phase des 1-cm-Rasters im (entzerrten) Bild schätzen: Papierpixel nach x mod 10 mm / y mod 10 mm mitteln, dunkelste Stelle
  function gridPhase(img, p, seg) {
    const { w, h, data } = img, B = 40, sx = new Float64Array(B), nx = new Float64Array(B), sy = new Float64Array(B), ny = new Float64Array(B);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = y * w + x; if (seg && seg.mask[i]) continue;
      const u = (x + 0.5) / p, v = (y + 0.5) / p, o = i * 4;
      const l = (data[o] + data[o + 1] + data[o + 2]) / Math.max(1, seg ? seg.bgMM(u, v, 0) + seg.bgMM(u, v, 1) + seg.bgMM(u, v, 2) : 600);
      const bx = Math.floor((u % 10) / 10 * B) % B, by = Math.floor((v % 10) / 10 * B) % B;
      sx[bx] += l; nx[bx]++; sy[by] += l; ny[by]++;
    }
    const pick = (s, n) => { let best = 0, bv = 9; for (let k = 0; k < B; k++) { const a = n[k] ? s[k] / n[k] : 9; if (a < bv) { bv = a; best = k; } }
      let mean = 0, c = 0; for (let k = 0; k < B; k++) if (n[k]) { mean += s[k] / n[k]; c++; } mean /= c;
      return { ph: (best + 0.5) * 10 / B, contrast: mean - bv }; };
    const X = pick(sx, nx), Y = pick(sy, ny);
    return X.contrast > 0.015 && Y.contrast > 0.015 ? { px: X.ph, py: Y.ph } : null;
  }
  function findObject(img, p) { const s = segment(img, p); return s ? s.box : null; }

  // Stück der Maske entfernen (Antippen): Komponente am Punkt (mm) löschen
  function removeAt(seg, u, v) {
    const { mask, w, h, p } = seg, x = Math.round(u * p), y = Math.round(v * p);
    let best = -1, bd = 1e9; const R = Math.round(3 * p);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      if (mask[Y * w + X] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = Y * w + X; }
    }
    if (best < 0) return false;
    const st = [best]; mask[best] = 0;
    while (st.length) { const i = st.pop(), X = i % w, Y = (i - X) / w;
      for (const j of [X > 0 ? i - 1 : -1, X < w - 1 ? i + 1 : -1, Y > 0 ? i - w : -1, Y < h - 1 ? i + w : -1]) if (j >= 0 && mask[j]) { mask[j] = 0; st.push(j); } }
    return true;
  }
  // Ähnlich gefärbten zusammenhängenden Bereich ab Tipp-Punkt aus der Maske entfernen (z. B. Schatten am Teil)
  function floodRemove(seg, img, u, v, tol) {
    const { mask, w, h, p } = seg, d = img.data; tol = tol || 38;
    let x = Math.round(u * p), y = Math.round(v * p);
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    if (!mask[y * w + x]) { // nächstes Maskenpixel in 2 mm Umkreis
      let bd = 1e9, bx = -1, by = -1; const R = Math.round(2 * p);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && mask[Y * w + X] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; bx = X; by = Y; } }
      if (bx < 0) return 0; x = bx; y = by;
    }
    let R0 = 0, G0 = 0, B0 = 0, n = 0; const r = Math.max(1, Math.round(p * 0.4));
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h && mask[Y * w + X]) { const o = (Y * w + X) * 4; R0 += d[o]; G0 += d[o + 1]; B0 += d[o + 2]; n++; } }
    R0 /= n; G0 /= n; B0 /= n;
    const ok = i => { const o = i * 4, dr = d[o] - R0, dg = d[o + 1] - G0, db = d[o + 2] - B0; return mask[i] && Math.sqrt(dr * dr + dg * dg + db * db) < tol; };
    const seen = new Uint8Array(w * h), st = [y * w + x]; seen[y * w + x] = 1; const rm = [];
    while (st.length) { const i = st.pop(); if (!ok(i)) continue; rm.push(i); const X = i % w;
      for (const j of [X > 0 ? i - 1 : -1, X < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j]) { seen[j] = 1; st.push(j); } }
    for (const i of rm) mask[i] = 0;
    // Rasterlinien-Reste und Krümel im entfernten Bereich mitnehmen
    const cl = morph(morph(mask, w, h, Math.max(1, Math.round(p * 0.25)), false), w, h, Math.max(1, Math.round(p * 0.25)), true);
    const kb = keepBig(cl, w, h, p, 0.12).out;
    for (let i = 0; i < w * h; i++) mask[i] = mask[i] && kb[i] ? 1 : 0;
    return rm.length;
  }
  function maskBox(seg) {
    const { mask, w, h, p } = seg; let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { u0: x0 / p, u1: (x1 + 1) / p, v0: y0 / p, v1: (y1 + 1) / p };
  }

  // Maske als weiche, geglättete Alpha-Werte (mm-Koordinaten relativ zum Segmentierungsbild)
  function maskSampler(seg) {
    const { mask, w, h, p } = seg, f = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) f[i] = mask[i];
    const s = boxBlur(f, w, h, Math.max(1, Math.round(p * 0.25)));
    return (u, v) => { let X = u * p - 0.5, Y = v * p - 0.5; if (X < 0 || Y < 0 || X > w - 1.001 || Y > h - 1.001) return 0;
      const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, i = yi * w + xi;
      const a = (s[i] * (1 - fx) + s[i + 1] * fx) * (1 - fy) + (s[i + w] * (1 - fx) + s[i + w + 1] * fx) * fy;
      return Math.max(0, Math.min(1, (a - 0.38) / 0.24)); };
  }
  // Hintergrund weiß machen: img ist Ausschnitt r (mm, relativ zum Segmentierungsbild) mit q px/mm
  function whiten(img, r, q, sampler) {
    const { w, h, data } = img;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = sampler(r.u0 + (x + 0.5) / q, r.v0 + (y + 0.5) / q), o = (y * w + x) * 4;
      if (a < 1) for (let c = 0; c < 3; c++) data[o + c] = data[o + c] * a + 255 * (1 - a);
    }
    return img;
  }

  return { detectMarkers, homography, apply, frame, warp, findObject, segment, gridPhase, removeAt, floodRemove, maskBox, maskSampler, whiten, SHORT, LONG };
})();
if (typeof module !== 'undefined') module.exports = V;
