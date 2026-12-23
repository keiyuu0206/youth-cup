// ロゴの加工エンジン（背景の透明化・曲線での描き直し）。すべてブラウザの中で処理し、画像を外部のAIやサーバーには送らない。
// ロゴロッカーの切り抜き処理から、youth-cup で使う部分だけを取り出したもの。画面は web-logo.js。
// 使うもの：cutLogo（外側だけ透明にする）／redrawLogo（色ごとに曲線で描き直す。向かないロゴは null か report.ok=false）
// entry.js
var $ = () => ({});
var tick = () => new Promise((r) => setTimeout(r, 0));
function mkCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
function ctx2d(c) {
  return c.getContext("2d", { willReadFrequently: true });
}
async function blobToCanvas(blob, maxDim = 2048) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("画像を読み込めませんでした"));
      img.src = url;
    });
    let w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) {
      w = h = 1024;
    }
    let s = 1;
    const isSvg = /svg/.test(blob.type);
    if (isSvg) s = maxDim / Math.max(w, h);
    else if (Math.max(w, h) > maxDim) s = maxDim / Math.max(w, h);
    const c = mkCanvas(w * s, h * s), x = ctx2d(c);
    x.imageSmoothingQuality = "high";
    x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function cloneCanvas(src) {
  const c = mkCanvas(src.width, src.height);
  ctx2d(c).drawImage(src, 0, 0);
  return c;
}
function scaled(src, maxDim) {
  const s = Math.min(1, maxDim / Math.max(src.width, src.height));
  if (s === 1) return cloneCanvas(src);
  const c = mkCanvas(src.width * s, src.height * s), x = ctx2d(c);
  x.imageSmoothingQuality = "high";
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
var cd = (r1, g1, b1, r2, g2, b2) => {
  const a = r1 - r2, b = g1 - g2, c = b1 - b2;
  return Math.sqrt(a * a + b * b + c * c);
};
function seeded(a) {
  return function() {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function kmeans(d, n, k) {
  const rnd = seeded(42);
  const stride = Math.max(1, Math.floor(n / 25e3)), samp = [];
  for (let p = 0; p < n; p += stride) {
    const i = p * 4;
    if (d[i + 3] > 20) samp.push(d[i], d[i + 1], d[i + 2]);
  }
  const ns = samp.length / 3;
  if (ns < k) k = Math.max(1, ns | 0);
  const C = [];
  const first = Math.floor(rnd() * ns);
  C.push([samp[first * 3], samp[first * 3 + 1], samp[first * 3 + 2]]);
  while (C.length < k) {
    let best = -1, bd = -1;
    for (let t = 0; t < 64; t++) {
      const s = Math.floor(rnd() * ns), r = samp[s * 3], g = samp[s * 3 + 1], b = samp[s * 3 + 2];
      let m = 1e9;
      for (const c of C) {
        const dd = cd(r, g, b, c[0], c[1], c[2]);
        if (dd < m) m = dd;
      }
      if (m > bd) {
        bd = m;
        best = s;
      }
    }
    C.push([samp[best * 3], samp[best * 3 + 1], samp[best * 3 + 2]]);
  }
  for (let it = 0; it < 8; it++) {
    const acc = C.map(() => [0, 0, 0, 0]);
    for (let s = 0; s < ns; s++) {
      const r = samp[s * 3], g = samp[s * 3 + 1], b = samp[s * 3 + 2];
      let bi = 0, bm = 1e9;
      for (let c = 0; c < C.length; c++) {
        const dd = cd(r, g, b, C[c][0], C[c][1], C[c][2]);
        if (dd < bm) {
          bm = dd;
          bi = c;
        }
      }
      const a = acc[bi];
      a[0] += r;
      a[1] += g;
      a[2] += b;
      a[3]++;
    }
    for (let c = 0; c < C.length; c++) if (acc[c][3]) C[c] = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]];
  }
  const lab = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    let bi = 0, bm = 1e9;
    for (let c = 0; c < C.length; c++) {
      const dd = cd(d[i], d[i + 1], d[i + 2], C[c][0], C[c][1], C[c][2]);
      if (dd < bm) {
        bm = dd;
        bi = c;
      }
    }
    lab[p] = bi;
  }
  return { lab, C };
}
function components(lab, w, h) {
  const n = w * h, reg = new Int32Array(n).fill(-1), st = new Int32Array(n), regions = [];
  for (let s = 0; s < n; s++) {
    if (reg[s] >= 0) continue;
    const id = regions.length, L = lab[s];
    let top = 0;
    st[top++] = s;
    reg[s] = id;
    const R = { id, area: 0, touch: 0, bx0: w, by0: h, bx1: 0, by1: 0, r: 0, g: 0, b: 0, lab: L };
    regions.push(R);
    while (top) {
      const p = st[--top], x = p % w, y = (p - x) / w;
      R.area++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) R.touch++;
      if (x < R.bx0) R.bx0 = x;
      if (x > R.bx1) R.bx1 = x;
      if (y < R.by0) R.by0 = y;
      if (y > R.by1) R.by1 = y;
      if (x > 0 && reg[p - 1] < 0 && lab[p - 1] === L) {
        reg[p - 1] = id;
        st[top++] = p - 1;
      }
      if (x < w - 1 && reg[p + 1] < 0 && lab[p + 1] === L) {
        reg[p + 1] = id;
        st[top++] = p + 1;
      }
      if (y > 0 && reg[p - w] < 0 && lab[p - w] === L) {
        reg[p - w] = id;
        st[top++] = p - w;
      }
      if (y < h - 1 && reg[p + w] < 0 && lab[p + w] === L) {
        reg[p + w] = id;
        st[top++] = p + w;
      }
    }
  }
  return { reg, regions };
}
function boxMorph(m, w, h, r, dilate) {
  const t = new Uint8Array(m.length), o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= w) continue;
        const s = m[y * w + xx];
        if (dilate) {
          if (s) {
            v = 1;
            break;
          }
        } else {
          if (!s) {
            v = 0;
            break;
          }
        }
      }
      t[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= h) continue;
        const s = t[yy * w + x];
        if (dilate) {
          if (s) {
            v = 1;
            break;
          }
        } else {
          if (!s) {
            v = 0;
            break;
          }
        }
      }
      o[y * w + x] = v;
    }
  }
  return o;
}
function floodFromBorder(free, w, h) {
  const n = w * h, out = new Uint8Array(n), q = new Int32Array(n);
  let qh = 0, qt = 0;
  const push = (p) => {
    if (!out[p] && free[p]) {
      out[p] = 1;
      q[qt++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (qh < qt) {
    const p = q[qh++], x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return out;
}
var FEAT = ["areaFrac", "dBg", "white", "sat", "touch", "inside", "hole", "center", "content", "open", "bias"];
function analyze(A, tol) {
  const w = A.width, h = A.height, n = w * h, d = ctx2d(A).getImageData(0, 0, w, h).data;
  const res = { w, h, d, regions: [], reg: null, cands: [], keep: null, sil: null, conf: 1, mode: "uniform", bgColors: [] };
  let tb = 0, P = 0;
  for (let x = 0; x < w; x++) {
    P += 2;
    if (d[x * 4 + 3] < 20) tb++;
    if (d[((h - 1) * w + x) * 4 + 3] < 20) tb++;
  }
  for (let y = 1; y < h - 1; y++) {
    P += 2;
    if (d[y * w * 4 + 3] < 20) tb++;
    if (d[(y * w + w - 1) * 4 + 3] < 20) tb++;
  }
  if (tb / P > 0.5) {
    res.mode = "alpha";
    res.keep = new Uint8Array(n);
    for (let p = 0; p < n; p++) res.keep[p] = d[p * 4 + 3] > 20 ? 1 : 0;
    res.sil = res.keep;
    return res;
  }
  const { lab, C } = kmeans(d, n, 10);
  const { reg, regions } = components(lab, w, h);
  res.reg = reg;
  res.regions = regions;
  for (const R of regions) {
    const c = C[R.lab];
    R.r = c[0];
    R.g = c[1];
    R.b = c[2];
    R.sat = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
    R.lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  }
  const bc = new Float64Array(C.length);
  for (let x = 0; x < w; x++) {
    bc[lab[x]]++;
    bc[lab[(h - 1) * w + x]]++;
  }
  for (let y = 1; y < h - 1; y++) {
    bc[lab[y * w]]++;
    bc[lab[y * w + w - 1]]++;
  }
  let dom = 0;
  for (let c = 1; c < C.length; c++) if (bc[c] > bc[dom]) dom = c;
  const bgCl = new Uint8Array(C.length);
  if (bc[dom] / P >= 0.7) {
    res.mode = "uniform";
    res.conf = bc[dom] / P >= 0.85 ? 1 : 0.7;
    for (let c = 0; c < C.length; c++) if (c === dom || cd(C[c][0], C[c][1], C[c][2], C[dom][0], C[dom][1], C[dom][2]) <= tol) bgCl[c] = 1;
  } else {
    res.mode = "complex";
    res.conf = 0.3;
    for (let c = 0; c < C.length; c++) if (bc[c] >= 0.03 * P) bgCl[c] = 1;
    for (let c = 0; c < C.length; c++) if (!bgCl[c] && bc[c] >= 5e-3 * P) {
      for (let e = 0; e < C.length; e++) if (bgCl[e] && cd(C[c][0], C[c][1], C[c][2], C[e][0], C[e][1], C[e][2]) <= tol * 0.8) {
        bgCl[c] = 1;
        break;
      }
    }
  }
  res.bgColors = [];
  res.bgCl = bgCl;
  for (let c = 0; c < C.length; c++) if (bgCl[c]) res.bgColors.push(C[c]);
  const freeBg = new Uint8Array(n);
  for (let p = 0; p < n; p++) freeBg[p] = bgCl[lab[p]];
  const reached = floodFromBorder(freeBg, w, h);
  res.reached = reached;
  const keep0 = new Uint8Array(n);
  for (let p = 0; p < n; p++) keep0[p] = reached[p] ? 0 : 1;
  res.keep0 = keep0;
  for (const R of regions) R.bgCl = bgCl[R.lab];
  const r = Math.max(1, Math.round(Math.max(w, h) * 0.012));
  const closed = boxMorph(boxMorph(keep0, w, h, r, true), w, h, r, false);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x < r || y < r || x >= w - r || y >= h - r) {
      const p = y * w + x;
      if (!keep0[p]) closed[p] = 0;
    }
  }
  const free = new Uint8Array(n);
  for (let p = 0; p < n; p++) free[p] = closed[p] ? 0 : 1;
  const outside = floodFromBorder(free, w, h);
  const sil = new Uint8Array(n);
  for (let p = 0; p < n; p++) sil[p] = outside[p] ? 0 : 1;
  {
    const cc = components(sil, w, h);
    const parts = cc.regions.filter((R) => R.lab === 1);
    const big = parts.reduce((m, R) => Math.max(m, R.area), 0);
    const main = parts.reduce((m, R) => R.area > (m ? m.area : 0) ? R : m, null), M = Math.max(w, h);
    const drop = new Uint8Array(cc.regions.length);
    for (const R of parts) {
      if (R.area < Math.max(big * 4e-3, n * 4e-4)) drop[R.id] = 1;
      if (R === main) continue;
      const long = Math.max(R.bx1 - R.bx0 + 1, R.by1 - R.by0 + 1);
      if (R.area / long <= Math.max(4, M * 8e-3) && long > 0.15 * M) drop[R.id] = 1;
      const corner = (R.bx0 < 0.12 * w || R.bx1 > 0.88 * w) && (R.by0 < 0.12 * h || R.by1 > 0.88 * h);
      if (R.area < big * 0.02 && corner) {
        const g = Math.round(0.03 * M);
        let near = false;
        for (let y = Math.max(0, R.by0 - g); y <= Math.min(h - 1, R.by1 + g) && !near; y++) for (let x = Math.max(0, R.bx0 - g); x <= Math.min(w - 1, R.bx1 + g); x++) {
          const q = y * w + x;
          if (cc.reg[q] === main.id) {
            near = true;
            break;
          }
        }
        if (!near) drop[R.id] = 1;
      }
    }
    for (let p = 0; p < n; p++) if (sil[p] && drop[cc.reg[p]]) sil[p] = 0;
  }
  res.sil = sil;
  res.lab = lab;
  res.C = C;
  res.tol = tol;
  res.peels = [];
  res.pendingPeel = null;
  trimProtrusions(res);
  for (let k = 0; k < 3; k++) {
    const pl = findPeel(res);
    if (!pl) break;
    pl.p = PeelLearner.predict(pl.f);
    res.peels.push(pl);
    if (pl.p >= 0.75) {
      acceptPeel(res, pl, "model");
      continue;
    }
    if (pl.p >= 0.25) {
      res.pendingPeel = pl;
    } else pl.decision = "keep";
    break;
  }
  computeCands(res);
  findField(res);
  return res;
}
function fillHoles(m, w, h) {
  const free = new Uint8Array(m.length);
  for (let p = 0; p < m.length; p++) free[p] = m[p] ? 0 : 1;
  const out = floodFromBorder(free, w, h);
  const r = new Uint8Array(m.length);
  for (let p = 0; p < m.length; p++) r[p] = out[p] ? 0 : 1;
  return r;
}
function shapeIoU(m, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, a = 0;
  for (let p = 0; p < m.length; p++) if (m[p]) {
    const x = p % w, y = (p - x) / w;
    a++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (!a) return 0;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = bw / 2, ry = bh / 2, rr = Math.min(bw, bh) * 0.18;
  let ie = 0, ue = 0, ir = 0, ur = 0, iq = 0, uq = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const v = m[y * w + x];
    const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    if (v && e) ie++;
    if (v || e) ue++;
    if (v) ir++;
    ur++;
    const dx = Math.max(0, Math.abs(x - cx) - (rx - rr)), dy = Math.max(0, Math.abs(y - cy) - (ry - rr)), q = dx * dx + dy * dy <= rr * rr;
    if (v && q) iq++;
    if (v || q) uq++;
  }
  return Math.max(ie / ue, ir / ur, iq / uq);
}
function findPeel(res) {
  const { w, h, lab, C, tol } = res, n = w * h, sil = res.sil;
  let silArea = 0;
  for (let p = 0; p < n; p++) silArea += sil[p];
  if (silArea < 0.02 * n) return null;
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.015));
  const er = boxMorph(sil, w, h, r, false), band = new Uint8Array(n);
  let B = 0;
  for (let p = 0; p < n; p++) if (sil[p] && !er[p]) {
    band[p] = 1;
    B++;
  }
  if (!B) return null;
  const cnt = new Float64Array(C.length);
  for (let p = 0; p < n; p++) if (band[p]) cnt[lab[p]]++;
  let dom = 0;
  for (let c = 1; c < C.length; c++) if (cnt[c] > cnt[dom]) dom = c;
  const share = cnt[dom] / B;
  if (share < 0.5) return null;
  const lc = new Uint8Array(C.length);
  for (let c = 0; c < C.length; c++) if (c === dom || cd(C[c][0], C[c][1], C[c][2], C[dom][0], C[dom][1], C[dom][2]) <= tol) lc[c] = 1;
  const L = new Uint8Array(n), q = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let p = 0; p < n; p++) if (band[p] && lc[lab[p]]) {
    L[p] = 1;
    q[qt++] = p;
  }
  while (qh < qt) {
    const p = q[qh++], x = p % w, y = (p - x) / w;
    for (const t of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (t >= 0 && !L[t] && sil[t] && lc[lab[t]]) {
      L[t] = 1;
      q[qt++] = t;
    }
  }
  const inner = new Uint8Array(n);
  for (let p = 0; p < n; p++) inner[p] = sil[p] && !L[p] ? 1 : 0;
  const cc = components(inner, w, h);
  const keepC = new Uint8Array(cc.regions.length);
  const tBand = new Int32Array(cc.regions.length), tOut = new Int32Array(cc.regions.length);
  for (let p = 0; p < n; p++) {
    if (!inner[p]) continue;
    const id = cc.reg[p];
    if (band[p]) tBand[id]++;
    const x = p % w, y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !sil[p - 1] || !sil[p + 1] || !sil[p - w] || !sil[p + w]) tOut[id]++;
  }
  let big = 0;
  for (const R of cc.regions) if (R.lab === 1 && R.area > big) big = R.area;
  for (const R of cc.regions) {
    if (R.lab !== 1) continue;
    if (tOut[R.id] > 0) continue;
    if (tBand[R.id] / R.area > 0.5) continue;
    if (R.area < big * 2e-3) continue;
    keepC[R.id] = 1;
  }
  const kept = new Uint8Array(n);
  let ka = 0;
  for (let p = 0; p < n; p++) if (inner[p] && keepC[cc.reg[p]]) {
    kept[p] = 1;
  }
  let scx = 0, scy = 0;
  for (let p = 0; p < n; p++) if (sil[p]) {
    scx += p % w;
    scy += (p - p % w) / w;
  }
  scx /= silArea;
  scy /= silArea;
  const sR = Math.sqrt(silArea / Math.PI);
  const sumx = new Float64Array(cc.regions.length), sumy = new Float64Array(cc.regions.length);
  for (let p = 0; p < n; p++) if (inner[p] && keepC[cc.reg[p]]) {
    sumx[cc.reg[p]] += p % w;
    sumy[cc.reg[p]] += (p - p % w) / w;
  }
  let artOn = 0, La = 0;
  const radii = [];
  for (let p = 0; p < n; p++) if (L[p]) La++;
  for (const R of cc.regions) {
    if (!keepC[R.id] || R.area === big) continue;
    const d0 = Math.hypot(sumx[R.id] / R.area - scx, sumy[R.id] / R.area - scy);
    if (d0 > 0.55 * sR) {
      artOn += R.area;
      radii.push(d0);
    }
  }
  let ringLike = 0;
  if (radii.length >= 4) {
    const m = radii.reduce((a, b) => a + b, 0) / radii.length, sd = Math.sqrt(radii.reduce((a, b) => a + (b - m) * (b - m), 0) / radii.length);
    ringLike = sd / sR < 0.12 ? 1 : 0;
  }
  const art = La ? Math.min(1, artOn / (La * 0.02)) * ringLike : 0;
  const rc = Math.max(1, Math.round(Math.max(w, h) * 6e-3));
  const S2 = fillHoles(boxMorph(boxMorph(kept, w, h, rc, true), w, h, rc, false), w, h);
  for (let p = 0; p < n; p++) {
    if (S2[p] && !sil[p]) S2[p] = 0;
    ka += S2[p];
  }
  const ratio = ka / silArea;
  if (ratio < 0.06 || ratio > 0.92) return null;
  const col = C[dom], sat = Math.max(...col) - Math.min(...col), lum = col[0] * 0.3 + col[1] * 0.59 + col[2] * 0.11;
  const iou = Math.max(shapeIoU(sil, w, h), res.circle ? 0.97 : 0);
  const cc2 = new Float64Array(C.length);
  for (let p = 0; p < n; p++) if (S2[p]) cc2[lab[p]]++;
  let colours = 0, holeBg = 0;
  for (let c = 0; c < C.length; c++) {
    if (lc[c]) continue;
    if (cc2[c] >= 0.03 * ka) colours++;
    if (res.bgCl && res.bgCl[c]) holeBg += cc2[c];
  }
  holeBg /= ka;
  const f = { geo: Math.max(0, Math.min(1, (iou - 0.85) / 0.13)), share, ratio, white: lum > 225 && sat < 24 ? 1 : 0, rich: colours >= 2 ? 1 : colours === 1 ? 0.5 : 0, holeBg, art, thin: ratio > 0.8 && holeBg > 0.3 ? Math.min(1, (ratio - 0.8) / 0.12) : 0, bias: 1 };
  return { sil: S2, L, dom, lc, f, iou, p: 0, decision: "pending", color: col };
}
function acceptPeel(res, pl, src) {
  pl.decision = "remove";
  pl.source = src;
  res.sil = pl.sil;
  res.bgColors.push(pl.color);
  if (res.pendingPeel === pl) res.pendingPeel = null;
  for (let k = 0; k < 2; k++) {
    const nx = findPeel(res);
    if (!nx) break;
    nx.p = PeelLearner.predict(nx.f);
    res.peels.push(nx);
    if (nx.p >= 0.75) {
      nx.decision = "remove";
      nx.source = "model";
      res.sil = nx.sil;
      res.bgColors.push(nx.color);
      continue;
    }
    if (nx.p >= 0.25) res.pendingPeel = nx;
    else nx.decision = "keep";
    break;
  }
  res.silFull = null;
  res.prots = [];
  res.circle = null;
  trimProtrusions(res);
}
function refreshShape(res) {
  computeCands(res);
  findField(res);
}
function fitCircle(pts) {
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  const m = pts.length / 2;
  if (m < 10) return null;
  for (let i = 0; i < m; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1], z = x * x + y * y;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
    sxz += x * z;
    syz += y * z;
    sz += z;
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, m]], V = [sxz, syz, sz];
  const det = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-9) return null;
  const sol = [0, 1, 2].map((c) => det(M.map((row, r) => row.map((v, k) => k === c ? V[r] : v))) / D);
  const cx = sol[0] / 2, cy = sol[1] / 2, R = Math.sqrt(sol[2] + cx * cx + cy * cy);
  return isFinite(R) ? { cx, cy, R } : null;
}
function shapeFor(an, A, full) {
  const sh = { orig: full };
  if (an && an.circle && !(an.prots || []).some((p) => p.decision !== "remove")) {
    const k = full.width / A.width;
    sh.circle = { cx: (an.circle.cx + 0.5) * k, cy: (an.circle.cy + 0.5) * k, R: (an.circle.R + 0.5) * k };
  }
  return sh;
}
function trimProtrusions(res, stash) {
  const { w, h } = res, n = w * h, sil = res.sil;
  res.prots = stash ? stash.slice() : [];
  res.circle = null;
  let ax = 0, ay = 0, an = 0;
  for (let p = 0; p < n; p++) if (sil[p]) {
    ax += p % w;
    ay += (p - p % w) / w;
    an++;
  }
  if (an < 0.02 * n) return;
  const bpts = [];
  for (let p = 0; p < n; p++) {
    if (!sil[p]) continue;
    const x = p % w, y = (p - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !sil[p - 1] || !sil[p + 1] || !sil[p - w] || !sil[p + w]) bpts.push(x, y);
  }
  const BINS = 180;
  let c = { cx: ax / an, cy: ay / an, R: 0 };
  const radial = (c2) => {
    const rm2 = new Float32Array(BINS);
    for (let i = 0; i < bpts.length; i += 2) {
      const dx = bpts[i] - c2.cx, dy = bpts[i + 1] - c2.cy, r = Math.hypot(dx, dy), b = Math.floor((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * BINS) % BINS;
      if (r > rm2[b]) rm2[b] = r;
    }
    return rm2;
  };
  for (let it = 0; it < 3; it++) {
    const rm2 = radial(c), vals = [...rm2].filter((v) => v > 0).sort((a, b) => a - b);
    if (vals.length < BINS * 0.8) return;
    const med = vals[vals.length >> 1], inl = [];
    for (let i = 0; i < bpts.length; i += 2) {
      const r = Math.hypot(bpts[i] - c.cx, bpts[i + 1] - c.cy);
      if (Math.abs(r - med) < 0.035 * med) inl.push(bpts[i], bpts[i + 1]);
    }
    const f = fitCircle(inl);
    if (!f) return;
    c = f;
  }
  const rm = radial(c);
  let good = 0;
  for (let b = 0; b < BINS; b++) if (Math.abs(rm[b] - c.R) < 0.03 * c.R) good++;
  if (good < 0.7 * BINS) return;
  if (!stash) {
    const rings = [];
    let c0 = c;
    for (let k = 0; k < 3; k++) {
      const ring = outerRing(res, c0);
      if (!ring) break;
      rings.push(ring);
      c0 = { cx: c.cx, cy: c.cy, R: ring.Rb };
    }
    if (rings.length) {
      if (!res.silFull) res.silFull = new Uint8Array(sil);
      const rest = new Uint8Array(sil);
      for (const ring of rings) for (let p = 0; p < n; p++) if (ring.mask[p]) rest[p] = 0;
      res.sil = rest;
      trimProtrusions(res, rings);
      return;
    }
  }
  res.circle = c;
  const lim = c.R + Math.max(1.5, 0.015 * c.R), out = new Uint8Array(n);
  let any = 0;
  for (let p = 0; p < n; p++) if (sil[p]) {
    const x = p % w, y = (p - x) / w;
    if (Math.hypot(x - c.cx, y - c.cy) > lim) {
      out[p] = 1;
      any++;
    }
  }
  if (!any) return;
  const cc = components(out, w, h), disc = Math.PI * c.R * c.R;
  const binOut = (b) => rm[(b % BINS + BINS) % BINS] > c.R * 1.035;
  for (const Rg of cc.regions) {
    if (Rg.lab !== 1 || Rg.area < 3) continue;
    let rmin = 1e9, rmax = 0;
    const bins = /* @__PURE__ */ new Set(), mask = new Uint8Array(n);
    let sumx = 0, sumy = 0;
    let attached = false;
    for (let p = 0; p < n; p++) {
      if (cc.reg[p] !== Rg.id) continue;
      mask[p] = 1;
      const x = p % w, y = (p - x) / w, dx = x - c.cx, dy = y - c.cy, r = Math.hypot(dx, dy);
      if (!attached) {
        for (const t of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (t >= 0 && sil[t] && !out[t]) {
          attached = true;
          break;
        }
      }
      if (r < rmin) rmin = r;
      if (r > rmax) rmax = r;
      bins.add(Math.floor((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * BINS) % BINS);
      sumx += dx;
      sumy += dy;
    }
    const ang = Math.atan2(sumy, sumx), extent = bins.size * 360 / BINS, thick = (rmax - c.R) / c.R;
    const b0 = Math.floor((ang + Math.PI) / (2 * Math.PI) * BINS) % BINS, deg = ang * 180 / Math.PI;
    const near = (t) => {
      for (let k = -3; k <= 3; k++) if (binOut(t + k)) return true;
      return false;
    };
    const mirrorBin = (deg2) => Math.floor((deg2 * Math.PI / 180 + Math.PI) / (2 * Math.PI) * BINS);
    const selfSym = Math.abs(Math.abs(deg) - 90) < 8;
    const onAxis = Math.abs(deg) < 10 || Math.abs(deg) > 170;
    const mirror = selfSym || near(mirrorBin(180 - deg)) || !onAxis && near(mirrorBin(-deg)) ? 1 : 0;
    const border = Rg.bx0 === 0 || Rg.by0 === 0 || Rg.bx1 === w - 1 || Rg.by1 === h - 1 ? 1 : 0;
    const arc = extent >= 10 && thick < 0.12 ? 1 : 0;
    const f = { arc, mirror: arc ? 0 : mirror, area: Rg.area / disc, thick: Math.min(1, thick), border, detached: attached ? 0 : 1, bias: 1 };
    const pr = { mask, f, p: ProtLearner.predict(f), decision: "keep", source: "model" };
    pr.decision = pr.p >= 0.5 ? "remove" : "keep";
    res.prots.push(pr);
  }
  applyProtrusions(res);
}
function findField(res) {
  res.field = null;
  const c = res.circle;
  if (!c || res.mode === "alpha") return;
  const { w, h } = res, n = w * h, sil = res.sil;
  let inner = 0, art = 0, fa = 0;
  const mask = new Uint8Array(n);
  let r = 0, g = 0, b = 0;
  for (let p = 0; p < n; p++) {
    const x = p % w, y = (p - x) / w, dd = Math.hypot(x + 0.5 - c.cx, y + 0.5 - c.cy);
    if (dd < c.R * 0.5) {
      inner++;
      if (sil[p]) art++;
    }
    if (dd < c.R - 1 && !sil[p]) {
      mask[p] = 1;
      fa++;
      const q = p * 4;
      r += res.d[q];
      g += res.d[q + 1];
      b += res.d[q + 2];
    }
  }
  if (fa < 0.01 * n || !inner) return;
  const content = Math.min(1, art / inner / 0.05);
  if (content < 0.6) return;
  r /= fa;
  g /= fa;
  b /= fa;
  const sat = Math.max(r, g, b) - Math.min(r, g, b), lum = r * 0.3 + g * 0.59 + b * 0.11;
  const f = { areaFrac: fa / n, dBg: 0, white: lum > 225 && sat < 24 ? 1 : 0, sat: sat / 255, touch: 0, inside: 1, hole: Math.min(1, fa / (Math.PI * c.R * c.R)), center: 0, content, bias: 1 };
  const pr = Learner.predict(f);
  res.field = { mask, f, p: pr, decision: pr >= 0.5 ? "remove" : "keep" };
}
function outerRing(res, c) {
  const { w, h, keep0, d } = res;
  if (!keep0) return null;
  const BINS = 180, out = [];
  const at = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    return x < 0 || y < 0 || x >= w || y >= h ? 0 : keep0[y * w + x];
  };
  const tMax = Math.max(2.5, 0.02 * c.R), gMin = Math.max(1.5, 6e-3 * c.R);
  for (let b = 0; b < BINS; b++) {
    const th = (b + 0.5) / BINS * 2 * Math.PI, cs = Math.cos(th), sn = Math.sin(th);
    let r = c.R + 3, r1 = -1, r2 = -1, r3 = -1;
    for (; r > c.R * 0.75; r -= 0.5) {
      if (at(c.cx + cs * r, c.cy + sn * r)) {
        r1 = r;
        break;
      }
    }
    if (r1 < 0) continue;
    for (; r > c.R * 0.75; r -= 0.5) {
      if (!at(c.cx + cs * r, c.cy + sn * r)) {
        r2 = r;
        break;
      }
    }
    if (r2 < 0) continue;
    for (; r > c.R * 0.75; r -= 0.5) {
      if (at(c.cx + cs * r, c.cy + sn * r)) {
        r3 = r;
        break;
      }
    }
    if (r3 < 0) continue;
    if (r1 - r2 <= tMax && r2 - r3 >= gMin) out.push({ b, r1, r2, r3 });
  }
  if (out.length < 0.5 * BINS) return null;
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], Rb = med(out.map((o) => o.r3)), Rl = med(out.map((o) => o.r1));
  const lim = Rb + Math.max(1.5, 0.01 * c.R), mask = new Uint8Array(w * h);
  let area = 0;
  for (let p2 = 0; p2 < w * h; p2++) {
    if (!res.sil[p2]) continue;
    const x = p2 % w, y = (p2 - x) / w;
    if (Math.hypot(x - c.cx, y - c.cy) > lim) {
      mask[p2] = 1;
      area++;
    }
  }
  if (!area) return null;
  const sample = (rr) => {
    const R = [], G = [], B = [];
    for (const o of out) {
      const th = (o.b + 0.5) / BINS * 2 * Math.PI, x = Math.round(c.cx + Math.cos(th) * rr(o)), y = Math.round(c.cy + Math.sin(th) * rr(o));
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const q = (y * w + x) * 4;
      R.push(d[q]);
      G.push(d[q + 1]);
      B.push(d[q + 2]);
    }
    return [med(R), med(G), med(B)];
  };
  const lineC = sample((o) => (o.r1 + o.r2) / 2), bodyC = sample((o) => o.r3 - 1.5), bgC = sample((o) => (o.r2 + o.r3) / 2);
  const dd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const offPalette = dd(lineC, bodyC) > 60, faint = dd(lineC, bgC) < 0.6 * dd(bodyC, bgC);
  const f = { arc: 1, mirror: 0, area: area / (Math.PI * Rb * Rb), thick: Math.min(1, (Rl - Rb) / Rb), border: 0, detached: 1, bias: 1 };
  const p = offPalette || faint ? 0.95 : 0.55;
  return { mask, f, p, decision: p >= 0.5 ? "remove" : "keep", source: "ring", ring: true, Rb };
}
function applyProtrusions(res) {
  if (!res.prots || !res.prots.length) return;
  if (!res.silFull) res.silFull = new Uint8Array(res.sil);
  const sil = new Uint8Array(res.silFull);
  for (const pr of res.prots) if (pr.decision === "remove") {
    for (let p = 0; p < sil.length; p++) if (pr.mask[p]) sil[p] = 0;
  }
  res.sil = sil;
}
function regionContent(res, R) {
  const { w, reg } = res, bw = R.bx1 - R.bx0 + 1, bh = R.by1 - R.by0 + 1;
  if (bw < 3 || bh < 3) return 0;
  const free = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) free[y * bw + x] = reg[(y + R.by0) * w + x + R.bx0] === R.id ? 0 : 1;
  const out = floodFromBorder(free, bw, bh);
  let filled = 0;
  for (let i = 0; i < bw * bh; i++) if (!out[i]) filled++;
  const raw = filled ? Math.max(0, (filled - R.area) / filled) : 0;
  return Math.min(1, raw / 0.025);
}
function computeCands(res) {
  const { w, h, reg, regions, sil, tol } = res, n = w * h;
  res.cands = [];
  let silArea = 0, cx = 0, cy = 0;
  for (let p = 0; p < n; p++) {
    if (sil[p]) {
      silArea++;
      cx += p % w;
      cy += (p - p % w) / w;
    }
  }
  if (!silArea) {
    res.keep = new Uint8Array(n);
    res.conf = 0;
    return;
  }
  cx /= silArea;
  cy /= silArea;
  const silR = Math.sqrt(silArea / Math.PI);
  const insideCnt = new Int32Array(regions.length);
  for (let p = 0; p < n; p++) if (sil[p]) insideCnt[reg[p]]++;
  const openCnt = new Int32Array(regions.length);
  if (res.reached) {
    for (let p = 0; p < n; p++) if (res.reached[p]) openCnt[reg[p]]++;
  }
  for (const R of regions) {
    const inside = insideCnt[R.id] / R.area;
    if (inside < 0.6 || insideCnt[R.id] < 15e-4 * n) continue;
    const dBg = res.bgColors.length ? Math.min(...res.bgColors.map((c) => cd(R.r, R.g, R.b, c[0], c[1], c[2]))) : 255;
    if (!(R.bgCl || dBg <= tol * 1.8)) continue;
    const f = {
      areaFrac: R.area / n,
      dBg: dBg / 255,
      white: R.lum > 225 && R.sat < 24 ? 1 : 0,
      sat: R.sat / 255,
      touch: R.touch ? 1 : 0,
      inside,
      hole: Math.min(1, R.area / silArea),
      center: Math.min(1, Math.hypot((R.bx0 + R.bx1) / 2 - cx, (R.by0 + R.by1) / 2 - cy) / silR),
      content: 0,
      open: openCnt[R.id] / R.area,
      bias: 1
    };
    f.content = f.open > 0.5 ? 0 : regionContent(res, R);
    res.cands.push({ id: R.id, R, f, p: 0, decision: "keep", source: "rule" });
  }
  res.openCands = [];
  if (res.reached) {
    const O = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (sil[p] && res.reached[p]) O[p] = 1;
    const cc = components(O, w, h);
    for (const Rg of cc.regions) {
      if (Rg.lab !== 1 || Rg.area < 5e-4 * n) continue;
      const idx = [];
      let r = 0, g = 0, b = 0;
      for (let p = 0; p < n; p++) if (cc.reg[p] === Rg.id) {
        idx.push(p);
        r += res.d[p * 4];
        g += res.d[p * 4 + 1];
        b += res.d[p * 4 + 2];
      }
      r /= idx.length;
      g /= idx.length;
      b /= idx.length;
      const sat = Math.max(r, g, b) - Math.min(r, g, b), lum = r * 0.3 + g * 0.59 + b * 0.11;
      const bw = Rg.bx1 - Rg.bx0 + 1, bh = Rg.by1 - Rg.by0 + 1, free = new Uint8Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) free[y * bw + x] = cc.reg[(y + Rg.by0) * w + x + Rg.bx0] === Rg.id ? 0 : 1;
      const outB = floodFromBorder(free, bw, bh);
      let filled = 0;
      for (let i = 0; i < bw * bh; i++) if (!outB[i]) filled++;
      const content = Math.min(1, (filled ? Math.max(0, (filled - Rg.area) / filled) : 0) / 0.025);
      const f = { areaFrac: Rg.area / n, dBg: 0, white: lum > 225 && sat < 24 ? 1 : 0, sat: sat / 255, touch: 0, inside: 1, hole: Math.min(1, Rg.area / silArea), center: Math.min(1, Math.hypot((Rg.bx0 + Rg.bx1) / 2 - cx, (Rg.by0 + Rg.by1) / 2 - cy) / silR), content, open: 1, bias: 1 };
      const pr = Learner.predict(f);
      res.openCands.push({ idx, f, p: pr, decision: pr >= 0.5 ? "remove" : "keep" });
    }
  }
  res.keep = sil;
}
function applyDecisions(an) {
  const { w, h, reg, sil } = an, n = w * h, keep = new Uint8Array(sil);
  const rm = new Uint8Array(an.regions.length);
  for (const c of an.cands) if (c.decision === "remove") rm[c.id] = 1;
  for (let p = 0; p < n; p++) if (keep[p] && rm[reg[p]]) keep[p] = 0;
  for (const oc of an.openCands || []) if (oc.decision === "remove") for (const p of oc.idx) keep[p] = 0;
  if (an.field && an.field.decision === "keep") {
    for (let p = 0; p < n; p++) if (an.field.mask[p]) keep[p] = 1;
  }
  an.keep = keep;
  return keep;
}
var PRIOR = { areaFrac: 0, dBg: -1.2, white: -0.3, sat: -0.5, touch: 2.6, inside: -1.5, hole: 3, center: 0.6, content: -9, open: 8, bias: -1.2 };
var Learner = {
  w: { ...PRIOR },
  examples: [],
  sig: (z) => 1 / (1 + Math.exp(-z)),
  predict(f) {
    let z = 0;
    for (const k of FEAT) z += this.w[k] * (f[k] || 0);
    return this.sig(z);
  },
  train() {
    const w = { ...PRIOR };
    const ex = this.examples;
    if (ex.length) {
      for (let ep = 0; ep < 40; ep++) {
        for (const e of ex) {
          let z = 0;
          for (const k of FEAT) z += w[k] * (e.f[k] || 0);
          const p = this.sig(z), g = (p - e.y) * (e.src === "manual" ? 1 : 0.4);
          for (const k of FEAT) w[k] -= 0.35 * (g * (e.f[k] || 0) + 0.01 * (w[k] - PRIOR[k]));
        }
      }
    }
    for (const k of FEAT) {
      const lim = k === "content" ? 0 : 4;
      if (lim) w[k] = Math.max(PRIOR[k] - lim, Math.min(PRIOR[k] + lim, w[k]));
    }
    w.content = Math.min(w.content, PRIOR.content);
    this.w = w;
  },
  async add(f, y, src) {
    this.examples.push({ f, y, src, t: Date.now() });
    if (this.examples.length > 400) this.examples = this.examples.slice(-400);
    this.train();
    await this.persist();
    updateLearnPill();
  },
  async reset() {
    this.examples = [];
    PeelLearner.examples = [];
    PeelLearner.train();
    ProtLearner.examples = [];
    ProtLearner.train();
    this.train();
    await this.persist();
    updateLearnPill();
  }
};
var PPRIOR = { geo: 4, share: 1.5, ratio: -1, white: 1.5, rich: 2.5, holeBg: -5, art: -7, thin: -5, bias: -5.8 };
var PFEAT = Object.keys(PPRIOR);
var PeelLearner = {
  w: { ...PPRIOR },
  examples: [],
  predict(f) {
    let z = 0, z0 = 0;
    for (const k of PFEAT) {
      z += this.w[k] * (f[k] || 0);
      z0 += PPRIOR[k] * (f[k] || 0);
    }
    z = z0 + Math.max(-2.5, Math.min(2.5, z - z0));
    return 1 / (1 + Math.exp(-z));
  },
  train() {
    const w = { ...PPRIOR };
    for (let ep = 0; ep < 60; ep++) for (const e of this.examples) {
      let z = 0;
      for (const k of PFEAT) z += w[k] * (e.f[k] || 0);
      const p = 1 / (1 + Math.exp(-z)), g = (p - e.y) * (e.src === "manual" ? 1 : 0.5);
      for (const k of PFEAT) w[k] -= 0.4 * (g * (e.f[k] || 0) + 0.01 * (w[k] - PPRIOR[k]));
    }
    for (const k of PFEAT) w[k] = Math.max(PPRIOR[k] - 3, Math.min(PPRIOR[k] + 3, w[k]));
    this.w = w;
  }
};
var RPRIOR = { arc: 3, mirror: -4, area: -10, thick: -4, border: 4, detached: 6, bias: 0.5 };
var RFEAT = Object.keys(RPRIOR);
var ProtLearner = {
  w: { ...RPRIOR },
  examples: [],
  predict(f) {
    let z = 0, z0 = 0;
    for (const k of RFEAT) {
      z += this.w[k] * (f[k] || 0);
      z0 += RPRIOR[k] * (f[k] || 0);
    }
    z = z0 + Math.max(-2.5, Math.min(2.5, z - z0));
    return 1 / (1 + Math.exp(-z));
  },
  train() {
    const w = { ...RPRIOR };
    for (let ep = 0; ep < 60; ep++) for (const e of this.examples) {
      let z = 0;
      for (const k of RFEAT) z += w[k] * (e.f[k] || 0);
      const p = 1 / (1 + Math.exp(-z)), g = (p - e.y) * (e.src === "manual" ? 1 : 0.5);
      for (const k of RFEAT) w[k] -= 0.4 * (g * (e.f[k] || 0) + 0.01 * (w[k] - RPRIOR[k]));
    }
    for (const k of RFEAT) w[k] = Math.max(RPRIOR[k] - 3, Math.min(RPRIOR[k] + 3, w[k]));
    this.w = w;
  }
};
function updateLearnPill() {
  const m = Learner.examples.filter((e) => e.src === "manual").length + PeelLearner.examples.filter((e) => e.src === "manual").length + ProtLearner.examples.filter((e) => e.src === "manual").length, a = Learner.examples.length + PeelLearner.examples.length + ProtLearner.examples.length - m;
  $("#learnPill").textContent = "学習 " + m + "件" + (a ? "（AI " + a + "）" : "");
  $("#learnN").textContent = m;
}
function decideByModel(an) {
  let unsure = false;
  for (const c of an.cands) {
    c.p = Learner.predict(c.f);
    c.decision = c.p >= 0.5 ? "remove" : "keep";
    c.source = "model";
    if (Math.abs(c.p - 0.5) < 0.22) unsure = true;
  }
  return unsure;
}
function applyMask(full, an, tol) {
  const w = full.width, h = full.height, n = w * h, x = ctx2d(full), img = x.getImageData(0, 0, w, h), d = img.data;
  const mc = mkCanvas(an.w, an.h), mid = ctx2d(mc).createImageData(an.w, an.h);
  for (let p = 0; p < an.w * an.h; p++) {
    const v = an.keep[p] ? 255 : 0;
    mid.data[p * 4] = mid.data[p * 4 + 1] = mid.data[p * 4 + 2] = v;
    mid.data[p * 4 + 3] = 255;
  }
  ctx2d(mc).putImageData(mid, 0, 0);
  const fc = mkCanvas(w, h), fx = ctx2d(fc);
  fx.imageSmoothingEnabled = true;
  fx.imageSmoothingQuality = "high";
  fx.drawImage(mc, 0, 0, w, h);
  const M = fx.getImageData(0, 0, w, h).data;
  if (an.mode === "alpha") return;
  const src = new Uint8ClampedArray(d);
  for (let p = 0; p < n; p++) {
    const m = M[p * 4], i = p * 4;
    if (m >= 235) continue;
    if (m <= 20) {
      d[i + 3] = 0;
      continue;
    }
    const px = p % w, py = (p - px) / w;
    let br = 0, bg = 0, bb = 0, bc = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = px + dx, yy = py + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      if (M[q * 4] <= 20) {
        br += src[q * 4];
        bg += src[q * 4 + 1];
        bb += src[q * 4 + 2];
        bc++;
      }
    }
    if (!bc) {
      d[i + 3] = Math.round(d[i + 3] * m / 255);
      continue;
    }
    br /= bc;
    bg /= bc;
    bb /= bc;
    const dist = cd(src[i], src[i + 1], src[i + 2], br, bg, bb);
    let a = Math.max(0, Math.min(1, (dist - tol * 0.6) / (tol * 1.2 + 1)));
    a = Math.max(a * (m / 255), m >= 160 ? m / 255 * 0.85 : 0);
    if (a > 0.05 && a < 0.97) {
      for (let k = 0; k < 3; k++) {
        const bgk = [br, bg, bb][k];
        d[i + k] = Math.max(0, Math.min(255, (src[i + k] - bgk * (1 - a)) / a));
      }
    }
    d[i + 3] = Math.round(src[i + 3] * a);
  }
  x.putImageData(img, 0, 0);
}
function bbox(canvas) {
  const { width: w, height: h } = canvas, d = ctx2d(canvas).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 10) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function resample(src, tw, th) {
  let cur = src;
  const step = (nw, nh) => {
    const c = mkCanvas(nw, nh), x = ctx2d(c);
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = "high";
    x.drawImage(cur, 0, 0, c.width, c.height);
    cur = c;
  };
  while (cur.width * 2 < tw && cur.height * 2 < th) step(cur.width * 2, cur.height * 2);
  while (cur.width / 2 > tw && cur.height / 2 > th) step(cur.width / 2, cur.height / 2);
  step(tw, th);
  return cur;
}
function sharpen(canvas, amount = 0.55) {
  const x = ctx2d(canvas), { width: w, height: h } = canvas, img = x.getImageData(0, 0, w, h), d = img.data, s = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) {
    const i = (y * w + xx) * 4;
    if (s[i + 3] === 0) continue;
    let r = 0, g = 0, b = 0, A = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = ((y + dy) * w + xx + dx) * 4, a = s[j + 3];
      r += s[j] * a;
      g += s[j + 1] * a;
      b += s[j + 2] * a;
      A += a;
    }
    if (!A) continue;
    d[i] = s[i] + (s[i] - r / A) * amount;
    d[i + 1] = s[i + 1] + (s[i + 1] - g / A) * amount;
    d[i + 2] = s[i + 2] + (s[i + 2] - b / A) * amount;
  }
  x.putImageData(img, 0, 0);
}
function lsKmeans(S, k) {
  const ns = S.length / 3;
  if (!ns) return { C: [], N: [] };
  k = Math.min(k, ns);
  const C = [[S[0], S[1], S[2]]];
  while (C.length < k) {
    let best = 0, bd = -1;
    for (let t = 0; t < 96; t++) {
      const s = Math.floor(Math.random() * ns);
      let m = 1e9;
      for (const c of C) {
        const a = S[s * 3] - c[0], b = S[s * 3 + 1] - c[1], e = S[s * 3 + 2] - c[2], dd = a * a + b * b + e * e;
        if (dd < m) m = dd;
      }
      if (m > bd) {
        bd = m;
        best = s;
      }
    }
    if (bd <= 0) break;
    C.push([S[best * 3], S[best * 3 + 1], S[best * 3 + 2]]);
  }
  let N = new Array(C.length).fill(0);
  for (let it = 0; it < 10; it++) {
    const acc = C.map(() => [0, 0, 0, 0]);
    for (let s = 0; s < ns; s++) {
      let bi = 0, bm = 1e18;
      for (let c = 0; c < C.length; c++) {
        const a = S[s * 3] - C[c][0], b = S[s * 3 + 1] - C[c][1], e = S[s * 3 + 2] - C[c][2], dd = a * a + b * b + e * e;
        if (dd < bm) {
          bm = dd;
          bi = c;
        }
      }
      const q = acc[bi];
      q[0] += S[s * 3];
      q[1] += S[s * 3 + 1];
      q[2] += S[s * 3 + 2];
      q[3]++;
    }
    for (let c = 0; c < C.length; c++) if (acc[c][3]) C[c] = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]];
    N = acc.map((a) => a[3]);
  }
  return { C, N };
}
function lsPalette(d, w, h) {
  const S = [];
  const step = Math.max(1, Math.floor(Math.sqrt(w * h / 5e4)));
  for (let y = 1; y < h - 1; y += step) for (let x = 1; x < w - 1; x += step) {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 250) continue;
    let flat = true;
    for (const j of [i - 4, i + 4, i - w * 4, i + w * 4]) {
      if (d[j + 3] < 250 || Math.abs(d[j] - d[i]) > 14 || Math.abs(d[j + 1] - d[i + 1]) > 14 || Math.abs(d[j + 2] - d[i + 2]) > 14) {
        flat = false;
        break;
      }
    }
    if (flat) S.push(d[i], d[i + 1], d[i + 2]);
  }
  if (S.length < 90) return null;
  let { C, N } = lsKmeans(S, 16);
  const tot = N.reduce((a, b) => a + b, 0);
  let P = C.map((c, i) => ({ c, n: N[i] })).filter((p) => p.n >= tot * 2e-3);
  for (let merged = true; merged; ) {
    merged = false;
    outer: for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]) < 22) {
        const n = a.n + b.n;
        a.c = [(a.c[0] * a.n + b.c[0] * b.n) / n, (a.c[1] * a.n + b.c[1] * b.n) / n, (a.c[2] * a.n + b.c[2] * b.n) / n];
        a.n = n;
        P.splice(j, 1);
        merged = true;
        break outer;
      }
    }
  }
  return P.map((p) => p.c);
}
function cubicTaps(src, dst) {
  const idx = new Int32Array(dst * 4), wt = new Float32Array(dst * 4);
  for (let o = 0; o < dst; o++) {
    const s = (o + 0.5) * src / dst - 0.5, x0 = Math.floor(s), t = s - x0, t2 = t * t, t3 = t2 * t;
    const W = [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
    for (let k = 0; k < 4; k++) {
      idx[o * 4 + k] = Math.min(src - 1, Math.max(0, x0 - 1 + k));
      wt[o * 4 + k] = W[k];
    }
  }
  return { idx, wt };
}
function logoUpscale(src, tw, th, smooth) {
  const { data: d, width: sw, height: sh } = src, n = sw * sh, N = tw * th;
  const P = lsPalette(d, sw, sh);
  if (!P || P.length < 1 || P.length > 16) return null;
  const K = P.length, T = K;
  const K1 = new Int8Array(n), K2 = new Int8Array(n).fill(-1), TT = new Float32Array(n), A = new Float32Array(n), RES = new Float32Array(n);
  const PL = new Int8Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (d[i + 3] < 240) continue;
    let k1 = -1, d1 = 1e9;
    for (let k = 0; k < K; k++) {
      const c = P[k], dd = Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
      if (dd < d1) {
        d1 = dd;
        k1 = k;
      }
    }
    if (d1 <= 14) PL[p] = k1;
  }
  let resid = 0, opaque = 0;
  const near = new Uint8Array(K);
  for (let p = 0; p < n; p++) {
    const i = p * 4, a = d[i + 3] / 255;
    A[p] = a;
    if (a < 0.02) {
      K1[p] = -1;
      continue;
    }
    const r = d[i], g = d[i + 1], b = d[i + 2];
    let k1 = 0, d1 = 1e9, k2 = -1, d2 = 1e9;
    for (let k = 0; k < K; k++) {
      const c = P[k], dd = Math.hypot(r - c[0], g - c[1], b - c[2]);
      if (dd < d1) {
        k2 = k1;
        d2 = d1;
        k1 = k;
        d1 = dd;
      } else if (dd < d2) {
        k2 = k;
        d2 = dd;
      }
    }
    K1[p] = k1;
    TT[p] = 1;
    let err = d1;
    if (d1 > 6 && K > 1) {
      let bp = -1, bq = -1, bt = 1, bs = 1e9;
      near.fill(0);
      let nn = 0;
      const px = p % sw, py = (p - px) / sw;
      for (let yy = Math.max(0, py - 2); yy <= Math.min(sh - 1, py + 2); yy++) for (let xx = Math.max(0, px - 2); xx <= Math.min(sw - 1, px + 2); xx++) {
        const l = PL[yy * sw + xx];
        if (l >= 0 && !near[l]) {
          near[l] = 1;
          nn++;
        }
      }
      if (nn < 2) near.fill(1);
      for (let u = 0; u < K; u++) for (let v = u + 1; v < K; v++) {
        if (!near[u] || !near[v]) continue;
        const c1 = P[u], c2 = P[v], vx = c1[0] - c2[0], vy2 = c1[1] - c2[1], vz = c1[2] - c2[2], L2 = vx * vx + vy2 * vy2 + vz * vz;
        if (L2 < 1) continue;
        let t = ((r - c2[0]) * vx + (g - c2[1]) * vy2 + (b - c2[2]) * vz) / L2;
        if (t < -0.05 || t > 1.05) continue;
        t = Math.max(0, Math.min(1, t));
        const ex = r - (c2[0] + vx * t), ey = g - (c2[1] + vy2 * t), ez = b - (c2[2] + vz * t), sd = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (sd < bs) {
          bs = sd;
          bp = u;
          bq = v;
          bt = t;
        }
      }
      if (bp >= 0 && bs < Math.min(22, d1)) {
        K1[p] = bp;
        K2[p] = bq;
        TT[p] = bt;
        err = bs;
      }
    }
    if (a > 0.8) {
      opaque++;
      if (err > 26) {
        RES[p] = 1;
        resid++;
      }
    }
  }
  const residFrac = opaque ? resid / opaque : 1;
  if (residFrac > 0.35) return null;
  const hx = cubicTaps(sw, tw), vy = cubicTaps(sh, th);
  const M1 = new Float32Array(N).fill(-9), M2 = new Float32Array(N).fill(-9), I1 = new Int8Array(N), I2 = new Int8Array(N);
  const plane = new Float32Array(n), tmp = new Float32Array(sh * tw), up = new Float32Array(N);
  const upsample = () => {
    for (let y = 0; y < sh; y++) {
      const row = y * sw;
      for (let x = 0; x < tw; x++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += plane[row + hx.idx[x * 4 + k]] * hx.wt[x * 4 + k];
        tmp[y * tw + x] = s;
      }
    }
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += tmp[vy.idx[y * 4 + k] * tw + x] * vy.wt[y * 4 + k];
        up[y * tw + x] = s;
      }
    }
  };
  for (let L = 0; L <= K; L++) {
    for (let p = 0; p < n; p++) {
      let v = 0;
      if (L === T) v = 1 - A[p];
      else {
        if (K1[p] === L) v += A[p] * TT[p];
        if (K2[p] === L) v += A[p] * (1 - TT[p]);
      }
      plane[p] = v;
    }
    upsample();
    for (let q = 0; q < N; q++) {
      const v = up[q];
      if (v > M1[q]) {
        M2[q] = M1[q];
        I2[q] = I1[q];
        M1[q] = v;
        I1[q] = L;
      } else if (v > M2[q]) {
        M2[q] = v;
        I2[q] = L;
      }
    }
  }
  let Rup = null;
  if (resid && smooth) {
    plane.set(RES);
    upsample();
    Rup = up;
  }
  const scale = tw / sw, G = Math.max(1, scale * 0.32), out = new Uint8ClampedArray(N * 4);
  for (let q = 0; q < N; q++) {
    const t = Math.max(0, Math.min(1, 0.5 + (M1[q] - M2[q]) * G)), k1 = I1[q], k2 = I2[q];
    const a1 = k1 === T ? 0 : 1, a2 = M2[q] <= -8 || k2 === T ? 0 : 1, aa = a1 * t + a2 * (1 - t), o = q * 4;
    if (aa > 1e-3) {
      const c1 = a1 ? P[k1] : [0, 0, 0], c2 = a2 ? P[k2] : [0, 0, 0];
      for (let c = 0; c < 3; c++) out[o + c] = (c1[c] * a1 * t + c2[c] * a2 * (1 - t)) / aa;
    }
    out[o + 3] = aa * 255;
    if (Rup) {
      const r = Math.max(0, Math.min(1, (Rup[q] - 0.25) / 0.4));
      if (r > 0) {
        for (let c = 0; c < 4; c++) out[o + c] = out[o + c] * (1 - r) + smooth[o + c] * r;
      }
    }
  }
  return { data: out, mode: resid ? "hybrid" : "vector", colors: K };
}
function boxBlurA(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) s += a[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      t[row + x] = s / k;
      s += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      o[y * w + x] = s / k;
      s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
    }
  }
  return o;
}
function removeFringe(d, w, h, scale) {
  const N = w * h, INF = 1e9, dist = new Float32Array(N);
  for (let p = 0; p < N; p++) dist[p] = d[p * 4 + 3] > 127 ? INF : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!dist[p]) continue;
    let v = dist[p];
    if (x > 0) v = Math.min(v, dist[p - 1] + 1);
    if (y > 0) v = Math.min(v, dist[p - w] + 1);
    if (x > 0 && y > 0) v = Math.min(v, dist[p - w - 1] + 1.414);
    if (x < w - 1 && y > 0) v = Math.min(v, dist[p - w + 1] + 1.414);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) v = Math.min(v, 1);
    dist[p] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x;
    if (!dist[p]) continue;
    let v = dist[p];
    if (x < w - 1) v = Math.min(v, dist[p + 1] + 1);
    if (y < h - 1) v = Math.min(v, dist[p + w] + 1);
    if (x < w - 1 && y < h - 1) v = Math.min(v, dist[p + w + 1] + 1.414);
    if (x > 0 && y < h - 1) v = Math.min(v, dist[p + w - 1] + 1.414);
    dist[p] = v;
  }
  const t = Math.max(2, Math.ceil(scale * 1.5));
  const buckets = /* @__PURE__ */ new Map();
  let band = 0;
  for (let p = 0; p < N; p++) {
    const v = dist[p];
    if (v > t && v <= t + 3) {
      const q = p * 4, k = d[q] >> 5 << 6 | d[q + 1] >> 5 << 3 | d[q + 2] >> 5;
      buckets.set(k, (buckets.get(k) || 0) + 1);
      band++;
    }
  }
  if (band < 50) return;
  let bk = -1, bn = 0;
  buckets.forEach((v, k) => {
    if (v > bn) {
      bn = v;
      bk = k;
    }
  });
  if (bn < 0.5 * band) return;
  let or = 0, og = 0, ob = 0, oc = 0;
  for (let p = 0; p < N; p++) {
    const v = dist[p];
    if (v > t && v <= t + 3) {
      const q = p * 4, k = d[q] >> 5 << 6 | d[q + 1] >> 5 << 3 | d[q + 2] >> 5;
      if (k === bk) {
        or += d[q];
        og += d[q + 1];
        ob += d[q + 2];
        oc++;
      }
    }
  }
  const O = [or / oc, og / oc, ob / oc], far = (q) => Math.hypot(d[q] - O[0], d[q + 1] - O[1], d[q + 2] - O[2]) > 70;
  const kill = [];
  for (let p = 0; p < N; p++) {
    if (!(dist[p] > 0 && dist[p] <= t)) continue;
    const q = p * 4;
    if (!far(q)) continue;
    const x = p % w, y = (p - x) / w;
    let hit = false;
    for (let yy = Math.max(0, y - t - 2); yy <= Math.min(h - 1, y + t + 2) && !hit; yy++) for (let xx = Math.max(0, x - t - 2); xx <= Math.min(w - 1, x + t + 2); xx++) {
      const r = yy * w + xx;
      if (dist[r] > dist[p] + 0.9 && !far(r * 4)) {
        hit = true;
        break;
      }
    }
    if (hit) kill.push(p);
  }
  for (const p of kill) d[p * 4 + 3] = 0;
}
function refineEdges(img, circle, scale) {
  const { width: w, height: h, data: d } = img, N = w * h;
  removeFringe(d, w, h, scale);
  const a0 = new Float32Array(N);
  for (let p = 0; p < N; p++) a0[p] = d[p * 4 + 3] / 255;
  const r = Math.max(1, Math.min(4, Math.round(scale * 0.45)));
  const b = boxBlurA(boxBlurA(a0, w, h, r), w, h, r);
  const A = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const v = b[p];
    let t = Math.max(0, Math.min(1, (v - 0.34) / 0.32));
    t = t * t * (3 - 2 * t);
    A[p] = t;
  }
  let C = null;
  if (circle) {
    const rs = [];
    for (let k = 0; k < 360; k++) {
      const th = k * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
      let run = 0, edge = -1;
      for (let rr = circle.R * 1.12; rr > circle.R * 0.85; rr -= 0.5) {
        const x = Math.round(circle.cx + cs * rr), y = Math.round(circle.cy + sn * rr);
        if (x < 0 || y < 0 || x >= w || y >= h) {
          run = 0;
          continue;
        }
        if (A[y * w + x] >= 0.5) {
          run++;
          if (run >= 6) {
            edge = rr + 3;
            break;
          }
        } else run = 0;
      }
      if (edge > 0) rs.push(edge);
    }
    if (rs.length > 200) {
      rs.sort((x, y) => x - y);
      let Rm = rs[rs.length >> 1];
      const col = [[], [], []];
      for (let k = 0; k < 360; k += 2) {
        const th = k * Math.PI / 180, x = Math.round(circle.cx + Math.cos(th) * (Rm - 3)), y = Math.round(circle.cy + Math.sin(th) * (Rm - 3));
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const q = (y * w + x) * 4;
        if (d[q + 3] < 230) continue;
        col[0].push(d[q]);
        col[1].push(d[q + 1]);
        col[2].push(d[q + 2]);
      }
      if (col[0].length > 100) {
        const med = col.map((v) => v.sort((x, y) => x - y)[v.length >> 1]);
        let agree = 0;
        for (let i = 0; i < col[0].length; i++) if (Math.hypot(col[0][i] - med[0], col[1][i] - med[1], col[2][i] - med[2]) < 55) agree++;
        if (agree >= 0.65 * col[0].length) {
          const rr2 = [];
          for (let k = 0; k < 360; k++) {
            const th = k * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
            for (let rr = Rm + 4; rr > Rm - 8; rr -= 0.25) {
              const x = Math.floor(circle.cx + cs * rr), y = Math.floor(circle.cy + sn * rr);
              if (x < 0 || y < 0 || x >= w || y >= h) continue;
              const q = (y * w + x) * 4;
              if (d[q + 3] > 200 && Math.hypot(d[q] - med[0], d[q + 1] - med[1], d[q + 2] - med[2]) < 60) {
                rr2.push(rr + 0.35);
                break;
              }
            }
          }
          if (rr2.length >= 0.6 * 360) {
            rr2.sort((x, y) => x - y);
            Rm = rr2[rr2.length >> 1];
          }
        }
      }
      C = { cx: circle.cx, cy: circle.cy, R: Rm };
      for (let p = 0; p < N; p++) {
        const x = p % w, y = (p - x) / w, dd = Math.hypot(x + 0.5 - C.cx, y + 0.5 - C.cy);
        const ca = Math.max(0, Math.min(1, C.R - dd + 0.5));
        if (ca < A[p]) A[p] = ca;
        if (dd < C.R - 2 && a0[p] > 0.9) A[p] = Math.max(A[p], a0[p]);
      }
    }
  }
  for (let p = 0; p < N; p++) if (b[p] > 0.999 && a0[p] > 0.999 && !(C && Math.hypot(p % w + 0.5 - C.cx, (p - p % w) / w + 0.5 - C.cy) > C.R - 1.5)) A[p] = 1;
  const src = new Uint8ClampedArray(d), R = 3;
  for (let p = 0; p < N; p++) {
    const o = p * 4;
    d[o + 3] = Math.round(A[p] * 255);
    if (A[p] <= 0 || A[p] >= 0.995) {
      if (A[p] <= 0) d[o] = d[o + 1] = d[o + 2] = 0;
      continue;
    }
    const x = p % w, y = (p - x) / w;
    if (C) {
      const dx = x + 0.5 - C.cx, dy = y + 0.5 - C.cy, dd = Math.hypot(dx, dy) || 1, s = (C.R - 2.5) / dd, sx = Math.round(C.cx + dx * s - 0.5), sy = Math.round(C.cy + dy * s - 0.5);
      if (sx >= 0 && sy >= 0 && sx < w && sy < h && src[(sy * w + sx) * 4 + 3] > 240) {
        const q = (sy * w + sx) * 4;
        d[o] = src[q];
        d[o + 1] = src[q + 1];
        d[o + 2] = src[q + 2];
        continue;
      }
    }
    let best = -1, bd = 1e9;
    for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) {
      const q = yy * w + xx;
      if (src[q * 4 + 3] < 250 || A[q] < 0.995) continue;
      const dd = (xx - x) * (xx - x) + (yy - y) * (yy - y);
      if (dd < bd) {
        bd = dd;
        best = q;
      }
    }
    if (best >= 0) {
      d[o] = src[best * 4];
      d[o + 1] = src[best * 4 + 1];
      d[o + 2] = src[best * 4 + 2];
    }
  }
  return img;
}
function matteAlpha(col, coarse, w, h, scale) {
  const N = w * h, A = new Float32Array(coarse), r = Math.max(1, Math.ceil(scale));
  const blur = boxBlurA(coarse, w, h, r + 1);
  const R = Math.max(3, Math.ceil(scale) + 3);
  for (let p = 0; p < N; p++) {
    const bv = blur[p];
    if (bv <= 4e-3 || bv >= 0.996) continue;
    const x = p % w, y = (p - x) / w, o = p * 4;
    let br = 0, bgc = 0, bb = 0, bn = 0;
    for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) {
      const q = yy * w + xx;
      if (coarse[q] < 0.02 && blur[q] < 0.35) {
        const qo = q * 4;
        br += col[qo];
        bgc += col[qo + 1];
        bb += col[qo + 2];
        bn++;
      }
    }
    if (!bn) continue;
    br /= bn;
    bgc /= bn;
    bb /= bn;
    let best = -1, fr = 0, fg = 0, fb = 0;
    for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(w - 1, x + R); xx++) {
      const q = yy * w + xx;
      if (!(coarse[q] > 0.98 && blur[q] > 0.65)) continue;
      const qo = q * 4;
      const c2 = (col[qo] - br) ** 2 + (col[qo + 1] - bgc) ** 2 + (col[qo + 2] - bb) ** 2, sc2 = Math.sqrt(c2) / (1 + 0.12 * Math.hypot(xx - x, yy - y));
      if (sc2 > best) {
        best = sc2;
        fr = col[qo];
        fg = col[qo + 1];
        fb = col[qo + 2];
      }
    }
    const dBg = Math.hypot(col[o] - br, col[o + 1] - bgc, col[o + 2] - bb);
    if (best < 0) {
      A[p] = Math.min(A[p], Math.max(0, Math.min(1, (dBg - 12) / 40)));
      continue;
    }
    const vx = fr - br, vy = fg - bgc, vz = fb - bb, L2 = vx * vx + vy * vy + vz * vz;
    if (L2 < 28 * 28) {
      A[p] = Math.min(A[p], Math.max(0, Math.min(1, (dBg - 12) / 40)));
      continue;
    }
    let t = ((col[o] - br) * vx + (col[o + 1] - bgc) * vy + (col[o + 2] - bb) * vz) / L2;
    t = Math.max(0, Math.min(1, (t - 0.1) / 0.8));
    if (dBg < 18) t = 0;
    A[p] = t;
  }
  return A;
}
function hasOwnAlpha(c) {
  const d = ctx2d(c).getImageData(0, 0, c.width, c.height).data;
  let t = 0, n = 0;
  for (let i = 3; i < d.length; i += 4 * 97) {
    n++;
    if (d[i] < 250) t++;
  }
  return t > n * 0.02;
}
async function finalizeAt(canvas, opt, shape, asCanvas) {
  const bb = bbox(canvas);
  if (!bb) throw new Error("ロゴ部分が残っていません");
  const crop = mkCanvas(bb.w, bb.h);
  ctx2d(crop).drawImage(canvas, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
  const inner = Math.max(8, Math.round(opt.size * (1 - 2 * opt.pad / 100)));
  const sc = inner / Math.max(bb.w, bb.h);
  const tw = Math.max(1, Math.round(bb.w * sc)), th = Math.max(1, Math.round(bb.h * sc));
  let r = resample(crop, tw, th);
  if (opt.up !== "off" && sc > 1.2) sharpen(r);
  if ((opt.up === "logo" || opt.up === "ai") && sc > 1.15 && bb.w * bb.h <= 16e5) {
    await tick();
    try {
      const res = logoUpscale(ctx2d(crop).getImageData(0, 0, bb.w, bb.h), tw, th, ctx2d(r).getImageData(0, 0, tw, th).data);
      if (res) {
        const c = mkCanvas(tw, th), id = ctx2d(c).createImageData(tw, th);
        id.data.set(res.data);
        ctx2d(c).putImageData(id, 0, 0);
        r = c;
      }
    } catch (e) {
    }
  }
  const orig = shape && shape.orig;
  let origCrop = null;
  if (orig && !hasOwnAlpha(orig)) {
    origCrop = mkCanvas(bb.w, bb.h);
    ctx2d(origCrop).drawImage(orig, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
  }
  if (opt.up !== "off" && sc > 1.15) {
    let col = null, aiUsed = false;
    if (!col && origCrop) col = resample(origCrop, tw, th);
    if (col) {
      await tick();
      let cid = ctx2d(col).getImageData(0, 0, tw, th);
      if (aiUsed) {
        try {
          const pc = logoUpscale(cid, tw, th, cid.data);
          if (pc) {
            for (let p = 0; p < tw * th; p++) {
              const o = p * 4;
              cid.data[o] = pc.data[o];
              cid.data[o + 1] = pc.data[o + 1];
              cid.data[o + 2] = pc.data[o + 2];
            }
          }
        } catch (e) {
        }
      }
      const rid = ctx2d(r).getImageData(0, 0, tw, th), coarse = new Float32Array(tw * th);
      for (let p = 0; p < tw * th; p++) coarse[p] = rid.data[p * 4 + 3] / 255;
      const alpha = origCrop ? matteAlpha(cid.data, coarse, tw, th, sc) : coarse;
      if (origCrop) {
        const od = ctx2d(resample(origCrop, tw, th)).getImageData(0, 0, tw, th).data;
        let n0 = 0, mr = 0, mg = 0, mb = 0;
        for (let p = 0; p < tw * th; p++) if (coarse[p] < 0.02) {
          mr += od[p * 4];
          mg += od[p * 4 + 1];
          mb += od[p * 4 + 2];
          n0++;
        }
        if (n0 > 50) {
          mr /= n0;
          mg /= n0;
          mb /= n0;
          let v = 0;
          for (let p = 0; p < tw * th; p++) if (coarse[p] < 0.02) v += (od[p * 4] - mr) ** 2 + (od[p * 4 + 1] - mg) ** 2 + (od[p * 4 + 2] - mb) ** 2;
          if (Math.sqrt(v / n0) < 22) {
            const like = (p) => Math.hypot(od[p * 4] - mr, od[p * 4 + 1] - mg, od[p * 4 + 2] - mb) < 26 && Math.hypot(cid.data[p * 4] - mr, cid.data[p * 4 + 1] - mg, cid.data[p * 4 + 2] - mb) < 34;
            const N = tw * th, cand = new Uint8Array(N);
            for (let p = 0; p < N; p++) if (alpha[p] >= 0.05 && like(p)) cand[p] = 1;
            const lab = new Int32Array(N).fill(-1), st = new Int32Array(N), maxA = Math.max(30, Math.round(N * 3e-3));
            for (let s0 = 0; s0 < N; s0++) {
              if (!cand[s0] || lab[s0] >= 0) continue;
              let top = 0, list = [], touch = false;
              st[top++] = s0;
              lab[s0] = s0;
              while (top) {
                const p = st[--top];
                list.push(p);
                const x = p % tw, y = (p - x) / tw;
                for (const t of [x > 0 ? p - 1 : -1, x < tw - 1 ? p + 1 : -1, y > 0 ? p - tw : -1, y < th - 1 ? p + tw : -1]) {
                  if (t < 0) continue;
                  if (alpha[t] < 0.05) touch = true;
                  if (cand[t] && lab[t] < 0) {
                    lab[t] = s0;
                    st[top++] = t;
                  }
                }
              }
              if (touch && list.length <= maxA) for (const p of list) alpha[p] = 0;
            }
          }
        }
      }
      const useCol = opt.up === "ai" && aiUsed;
      for (let p = 0; p < tw * th; p++) {
        const o = p * 4;
        if (useCol) {
          rid.data[o] = cid.data[o];
          rid.data[o + 1] = cid.data[o + 1];
          rid.data[o + 2] = cid.data[o + 2];
        }
        rid.data[o + 3] = Math.round(alpha[p] * 255);
      }
      ctx2d(r).putImageData(rid, 0, 0);
    }
  }
  await tick();
  try {
    const id = ctx2d(r).getImageData(0, 0, tw, th);
    const circ = shape && shape.circle ? { cx: (shape.circle.cx - bb.x) * sc, cy: (shape.circle.cy - bb.y) * sc, R: shape.circle.R * sc } : null;
    refineEdges(id, circ, origCrop ? 1 : Math.max(1, sc));
    ctx2d(r).putImageData(id, 0, 0);
  } catch (e) {
  }
  const out = mkCanvas(opt.size, opt.size);
  ctx2d(out).drawImage(r, Math.round((opt.size - tw) / 2), Math.round((opt.size - th) / 2));
  if (asCanvas) return out;
  return await new Promise((res) => out.toBlob(res, "image/png"));
}
function edgeClarity(A, keep) {
  const w = A.width, h = A.height, d = ctx2d(A).getImageData(0, 0, w, h).data;
  let s1 = 0, s4 = 0, n = 0;
  const col = (x, y) => {
    const o = (y * w + x) * 4;
    return [d[o], d[o + 1], d[o + 2]];
  }, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let y = 3; y < h - 3; y += 2) for (let x = 3; x < w - 3; x += 2) {
    const p = y * w + x;
    if (!keep[p]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (keep[p + dy * w + dx]) continue;
      const far = dist(col(x - 2 * dx, y - 2 * dy), col(x + 3 * dx, y + 3 * dy));
      if (far < 40) break;
      s1 += Math.max(dist(col(x, y), col(x + dx, y + dy)), dist(col(x - dx, y - dy), col(x, y)));
      s4 += far;
      n++;
      break;
    }
  }
  return n < 20 ? 1 : s1 / s4;
}
function vecResample(f, sw, sh, tw, th) {
  const hx = cubicTaps(sw, tw), vy = cubicTaps(sh, th), tmp = new Float32Array(sh * tw), out = new Float32Array(tw * th);
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < tw; x++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += f[row + hx.idx[x * 4 + k]] * hx.wt[x * 4 + k];
      tmp[y * tw + x] = s;
    }
  }
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += tmp[vy.idx[y * 4 + k] * tw + x] * vy.wt[y * 4 + k];
    out[y * tw + x] = s;
  }
  return out;
}
function vecContours(F, w, h) {
  const W = w + 2, val = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : F[y * w + x];
  const hk = (x, y) => ((y + 1) * W + (x + 1)) * 2, vk = (x, y) => ((y + 1) * W + (x + 1)) * 2 + 1, pts = /* @__PURE__ */ new Map(), adj = /* @__PURE__ */ new Map();
  const pt = (key, x1, y1, v1, x2, y2, v2) => {
    if (!pts.has(key)) {
      const t = Math.max(0, Math.min(1, (0.5 - v1) / (v2 - v1 || 1e-6)));
      pts.set(key, [x1 + (x2 - x1) * t + 0.5, y1 + (y2 - y1) * t + 0.5]);
    }
    return key;
  };
  const link = (a, b) => {
    (adj.get(a) || adj.set(a, []).get(a)).push(b);
    (adj.get(b) || adj.set(b, []).get(b)).push(a);
  };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const tl = val(x, y), tr = val(x + 1, y), br = val(x + 1, y + 1), bl = val(x, y + 1);
    const c = (tl >= 0.5 ? 1 : 0) | (tr >= 0.5 ? 2 : 0) | (br >= 0.5 ? 4 : 0) | (bl >= 0.5 ? 8 : 0);
    if (c === 0 || c === 15) continue;
    const T = () => pt(hk(x, y), x, y, tl, x + 1, y, tr), B = () => pt(hk(x, y + 1), x, y + 1, bl, x + 1, y + 1, br), L = () => pt(vk(x, y), x, y, tl, x, y + 1, bl), R = () => pt(vk(x + 1, y), x + 1, y, tr, x + 1, y + 1, br);
    const mid = (tl + tr + br + bl) / 4 >= 0.5;
    switch (c) {
      case 1:
      case 14:
        link(L(), T());
        break;
      case 2:
      case 13:
        link(T(), R());
        break;
      case 3:
      case 12:
        link(L(), R());
        break;
      case 4:
      case 11:
        link(R(), B());
        break;
      case 6:
      case 9:
        link(T(), B());
        break;
      case 7:
      case 8:
        link(L(), B());
        break;
      case 5:
        if (mid) {
          link(T(), R());
          link(B(), L());
        } else {
          link(L(), T());
          link(R(), B());
        }
        break;
      case 10:
        if (mid) {
          link(L(), T());
          link(R(), B());
        } else {
          link(T(), R());
          link(B(), L());
        }
        break;
    }
  }
  const seen = /* @__PURE__ */ new Set(), loops = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let prev = -1, cur = start;
    while (cur !== void 0 && !seen.has(cur)) {
      seen.add(cur);
      loop.push(pts.get(cur));
      const nb = adj.get(cur);
      const nx = nb[0] !== prev ? nb[0] : nb[1];
      prev = cur;
      cur = nx;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}
function vecArea(l) {
  let a = 0;
  for (let i = 0; i < l.length; i++) {
    const p = l[i], q = l[(i + 1) % l.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
function rbPalette(d, w, h) {
  let P = lsPalette(d, w, h);
  if (!P) return null;
  const coreOf = () => {
    const n0 = w * h, lab = new Int8Array(n0).fill(-1);
    for (let p = 0; p < n0; p++) {
      const i = p * 4;
      if (d[i + 3] < 240) continue;
      let bk = -1, bd = 1e9;
      for (let k = 0; k < P.length; k++) {
        const c = P[k], dd = Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
        if (dd < bd) {
          bd = dd;
          bk = k;
        }
      }
      lab[p] = bk;
    }
    const tot = new Float64Array(P.length), core = new Float64Array(P.length);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const p = y * w + x, l = lab[p];
      if (l < 0) continue;
      tot[l]++;
      let ok = true;
      for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (lab[p + dy * w + dx] !== l) {
        ok = false;
        break;
      }
      if (ok) core[l]++;
    }
    return { tot, core: [...core].map((c, k) => tot[k] ? c / tot[k] : 0) };
  };
  for (let it = 0; it < 8 && P.length > 2; it++) {
    const { tot, core } = coreOf();
    let done = false;
    const thin = [...P.keys()].filter((k) => core[k] < 0.15).sort((a, b) => core[a] - core[b]);
    for (const k of thin) {
      const c = P[k];
      let best = -1, bd = 1e9;
      for (let j = 0; j < P.length; j++) {
        if (j === k) continue;
        const dd = Math.hypot(c[0] - P[j][0], c[1] - P[j][1], c[2] - P[j][2]);
        if (dd < bd) {
          bd = dd;
          best = j;
        }
      }
      if (best >= 0 && bd < 48) {
        P.splice(k, 1);
        done = true;
        break;
      }
      let mix = false;
      for (let u = 0; u < P.length && !mix; u++) for (let v = u + 1; v < P.length; v++) {
        if (u === k || v === k) continue;
        const a = P[u], b = P[v], vx = a[0] - b[0], vy = a[1] - b[1], vz = a[2] - b[2], L2 = vx * vx + vy * vy + vz * vz;
        if (L2 < 40 * 40) continue;
        const t = ((c[0] - b[0]) * vx + (c[1] - b[1]) * vy + (c[2] - b[2]) * vz) / L2;
        if (t < 0.12 || t > 0.88) continue;
        if (Math.hypot(c[0] - (b[0] + vx * t), c[1] - (b[1] + vy * t), c[2] - (b[2] + vz * t)) < 16) {
          mix = true;
          break;
        }
      }
      if (mix) {
        P.splice(k, 1);
        done = true;
        break;
      }
    }
    if (!done) break;
  }
  return P;
}
var rdV = { sub: (a, b) => [a[0] - b[0], a[1] - b[1]], add: (a, b) => [a[0] + b[0], a[1] + b[1]], mul: (a, s) => [a[0] * s, a[1] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1], len: (a) => Math.hypot(a[0], a[1]), nrm: (a) => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
} };
function rdDist(m, w, h) {
  const D = new Float32Array(w * h).fill(99);
  for (let p = 0; p < w * h; p++) if (m[p]) D[p] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    let v = D[p];
    if (!v) continue;
    if (x) v = Math.min(v, D[p - 1] + 1);
    if (y) {
      v = Math.min(v, D[p - w] + 1);
      if (x) v = Math.min(v, D[p - w - 1] + 1.414);
      if (x < w - 1) v = Math.min(v, D[p - w + 1] + 1.414);
    }
    D[p] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x;
    let v = D[p];
    if (!v) continue;
    if (x < w - 1) v = Math.min(v, D[p + 1] + 1);
    if (y < h - 1) {
      v = Math.min(v, D[p + w] + 1);
      if (x < w - 1) v = Math.min(v, D[p + w + 1] + 1.414);
      if (x) v = Math.min(v, D[p + w - 1] + 1.414);
    }
    D[p] = v;
  }
  return D;
}
function rdFields(d, w, h, P) {
  const n = w * h, K = P.length, A = new Float32Array(n), F = P.map(() => new Float32Array(n)), pure = P.map(() => new Uint8Array(n));
  let res = 0, op = 0;
  const df = (i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
  for (let p = 0; p < n; p++) {
    A[p] = d[p * 4 + 3] / 255;
    if (d[p * 4 + 3] < 230) continue;
    let b = 0, bd = 1e9;
    for (let k = 0; k < K; k++) {
      const q = df(p * 4, P[k]);
      if (q < bd) {
        bd = q;
        b = k;
      }
    }
    if (bd <= 24) pure[b][p] = 1;
  }
  const D = pure.map((m) => rdDist(m, w, h));
  for (let p = 0; p < n; p++) {
    if (A[p] < 0.02) continue;
    const i = p * 4;
    let k1 = 0, d1 = 1e9;
    for (let k = 0; k < K; k++) {
      const q = df(i, P[k]);
      if (q < d1) {
        d1 = q;
        k1 = k;
      }
    }
    let bu = k1, bv = -1, bt = 1, err = d1, best = d1 + 4 * Math.min(D[k1][p], d1 < 60 ? 4 : 16);
    if (d1 > 10) for (let u = 0; u < K; u++) for (let v = u + 1; v < K; v++) {
      const a = P[u], b = P[v], x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2], L = x * x + y * y + z * z;
      if (L < 400) continue;
      const t = Math.max(0, Math.min(1, ((d[i] - b[0]) * x + (d[i + 1] - b[1]) * y + (d[i + 2] - b[2]) * z) / L)), e = Math.hypot(d[i] - b[0] - x * t, d[i + 1] - b[1] - y * t, d[i + 2] - b[2] - z * t);
      const c = e + 4 * (Math.min(D[u][p], 16) + Math.min(D[v][p], 16)) - 6;
      if (c < best) {
        best = c;
        bu = u;
        bv = v;
        bt = t;
        err = e;
      }
    }
    F[bu][p] += A[p] * bt;
    if (bv >= 0) F[bv][p] += A[p] * (1 - bt);
    if (A[p] > 0.8) {
      op++;
      if (err > 34) res++;
    }
  }
  const lab = new Int8Array(n).fill(-1);
  for (let p = 0; p < n; p++) if (A[p] >= 0.5) {
    let b = 0;
    for (let k = 1; k < K; k++) if (F[k][p] > F[b][p]) b = k;
    lab[p] = b;
  }
  const seen = new Uint8Array(n);
  for (let q = 0; q < n; q++) {
    if (seen[q] || lab[q] < 0) continue;
    const c = lab[q], L = [q];
    seen[q] = 1;
    for (let i = 0; i < L.length; i++) {
      const p = L[i], x = p % w;
      for (const t of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (t >= 0 && t < n && !seen[t] && lab[t] === c) {
        seen[t] = 1;
        L.push(t);
      }
    }
    if (L.length > 60) continue;
    const me = new Set(L), cnt = new Float64Array(K);
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (const p of L) {
      const x = p % w, y = (p - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    for (let y = Math.max(0, y0 - 9); y <= Math.min(h - 1, y1 + 9); y++) for (let x = Math.max(0, x0 - 9); x <= Math.min(w - 1, x1 + 9); x++) {
      const p = y * w + x;
      if (lab[p] >= 0 && !me.has(p)) cnt[lab[p]]++;
    }
    const tot = cnt.reduce((a, b2) => a + b2, 0);
    if (!tot || cnt[c] > 0.02 * tot) continue;
    const mean = (k) => {
      let e = 0;
      for (const p of L) e += df(p * 4, P[k]);
      return e / L.length;
    }, own = mean(c);
    let b = -1, be = 1e9;
    for (let k = 0; k < K; k++) if (k !== c && cnt[k] > 0.08 * tot) {
      const e = mean(k);
      if (e < be) {
        be = e;
        b = k;
      }
    }
    if (b < 0 || be > own + (L.length < 6 ? 90 : 50)) continue;
    const near = new Set(L);
    for (const p of L) for (const t of [p - 1, p + 1, p - w, p + w]) if (t >= 0 && t < n) near.add(t);
    for (const p of near) {
      F[b][p] += F[c][p];
      F[c][p] = 0;
    }
    for (const p of L) lab[p] = b;
  }
  return { A, F, resid: op ? res / op : 1 };
}
function rdFit(Q, t1, t2, tol, win, out, dep) {
  const { sub, add, mul, dot, len, nrm } = rdV, n = Q.length;
  if (n < 2) return;
  const p0 = Q[0], p3 = Q[n - 1], seg = len(sub(p3, p0));
  if (n < 4) {
    out.push([p0, add(p0, mul(t1, seg / 3)), add(p3, mul(t2, seg / 3)), p3]);
    return;
  }
  let u = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + len(sub(Q[i], Q[i - 1])));
  const T = u[n - 1] || 1;
  u = u.map((v) => v / T);
  const bez = (c2, t) => {
    const m = 1 - t, a2 = m * m * m, b2 = 3 * m * m * t, e = 3 * m * t * t, f = t * t * t;
    return [a2 * c2[0][0] + b2 * c2[1][0] + e * c2[2][0] + f * c2[3][0], a2 * c2[0][1] + b2 * c2[1][1] + e * c2[2][1] + f * c2[3][1]];
  };
  let c, mx = 0, sp = n >> 1;
  for (let it = 0; it < 6; it++) {
    let a2 = 0, b2 = 0, e = 0, x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      const t = u[i], m = 1 - t, b1 = 3 * t * m * m, b22 = 3 * t * t * m, A1 = mul(t1, b1), A2 = mul(t2, b22), q = sub(Q[i], add(mul(p0, m * m * m + b1), mul(p3, t * t * t + b22)));
      a2 += dot(A1, A1);
      b2 += dot(A1, A2);
      e += dot(A2, A2);
      x += dot(A1, q);
      y += dot(A2, q);
    }
    const det = a2 * e - b2 * b2;
    let g = det ? (x * e - y * b2) / det : 0, k = det ? (a2 * y - b2 * x) / det : 0;
    if (!(g > 0.02 * T) || !(k > 0.02 * T) || g > 2 * T || k > 2 * T) g = k = seg / 3;
    c = [p0, add(p0, mul(t1, g)), add(p3, mul(t2, k)), p3];
    mx = 0;
    for (let i = 1; i < n - 1; i++) {
      const r = len(sub(bez(c, u[i]), Q[i]));
      if (r > mx) {
        mx = r;
        sp = i;
      }
    }
    if (mx <= tol) {
      out.push(c);
      return;
    }
    if (mx > tol * 6) break;
    u = u.map((t, i) => {
      if (!i || i === n - 1) return t;
      const m = 1 - t, p = sub(bez(c, t), Q[i]), d1 = add(add(mul(sub(c[1], c[0]), 3 * m * m), mul(sub(c[2], c[1]), 6 * m * t)), mul(sub(c[3], c[2]), 3 * t * t)), de = dot(d1, d1);
      return de ? Math.max(0, Math.min(1, t - dot(p, d1) / de)) : t;
    });
  }
  if (dep > 14) {
    out.push(c);
    return;
  }
  sp = Math.max(2, Math.min(n - 3, sp));
  const a = Math.max(0, sp - win), b = Math.min(n - 1, sp + win), tc = nrm(sub(Q[a], Q[b]));
  rdFit(Q.slice(0, sp + 1), t1, tc, tol, win, out, dep + 1);
  rdFit(Q.slice(sp), mul(tc, -1), t2, tol, win, out, dep + 1);
}
function rdLine(q) {
  let x = 0, y = 0;
  const n = q.length;
  for (const p of q) {
    x += p[0];
    y += p[1];
  }
  x /= n;
  y /= n;
  let a = 0, b = 0, c = 0;
  for (const p of q) {
    const u = p[0] - x, v = p[1] - y;
    a += u * u;
    b += u * v;
    c += v * v;
  }
  const t = 0.5 * Math.atan2(2 * b, a - c), D = [Math.cos(t), Math.sin(t)];
  let e = 0;
  for (const p of q) e = Math.max(e, Math.abs((p[0] - x) * D[1] - (p[1] - y) * D[0]));
  return { c: [x, y], d: D, e };
}
function rdPath(loop, U, S) {
  const { sub, add, mul, dot, len, nrm } = rdV, f = (v) => Math.round(v * S * 100) / 100;
  let per = 0;
  for (let i2 = 0; i2 < loop.length; i2++) per += len(sub(loop[(i2 + 1) % loop.length], loop[i2]));
  const L = Math.max(12, Math.round(per / (U * 0.25)));
  if (per < U * 4) return "";
  let pts = [], acc = 0, i = 0, next = 0, a = loop[0];
  while (pts.length < L && i <= loop.length) {
    const b = loop[(i + 1) % loop.length], s = len(sub(b, a));
    while (next <= acc + s && pts.length < L) {
      const t = s ? (next - acc) / s : 0;
      pts.push(add(a, mul(sub(b, a), t)));
      next += per / L;
    }
    acc += s;
    a = b;
    i++;
  }
  const n = pts.length, at = (k) => pts[(k % n + n) % n];
  const cf = fitCircle(pts.flat());
  if (cf && cf.R > 2 * U) {
    let m = 0;
    for (const p of pts) m = Math.max(m, Math.abs(Math.hypot(p[0] - cf.cx, p[1] - cf.cy) - cf.R));
    if (m <= 0.5 * U) return `M${f(cf.cx - cf.R)} ${f(cf.cy)}a${f(cf.R)} ${f(cf.R)} 0 1 0 ${f(2 * cf.R)} 0a${f(cf.R)} ${f(cf.R)} 0 1 0 ${f(-2 * cf.R)} 0Z`;
  }
  const sm = pts.map((_, k) => {
    let x = 0, y = 0, w = 0;
    for (let j = -4; j <= 4; j++) {
      const q = at(k + j), g = Math.exp(-j * j / 8);
      x += q[0] * g;
      y += q[1] * g;
      w += g;
    }
    return [x / w, y / w];
  }), sa = (k) => sm[(k % n + n) % n];
  const arm = Math.min(9, n >> 3), turn = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const u = nrm(sub(sa(k), sa(k - arm))), v = nrm(sub(sa(k + arm), sa(k)));
    turn[k] = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  }
  const C = [];
  for (let k = 0; k < n; k++) {
    if (turn[k] < 0.62) continue;
    let ok = true;
    for (let j = 1; j <= arm && ok; j++) if (turn[(k + j) % n] > turn[k] || turn[(k - j + n) % n] >= turn[k]) ok = false;
    if (!ok) continue;
    const lo = 5, hi = Math.min(15, Math.max(8, arm + 4)), B = [], E = [];
    for (let j = lo; j <= hi; j++) {
      B.push(at(k - j));
      E.push(at(k + j));
    }
    const l1 = rdLine(B), l2 = rdLine(E), cr = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0];
    if (l1.e > 0.35 * U || l2.e > 0.35 * U || Math.abs(cr) < 0.45) {
      if (turn[k] > 1.25) C.push({ k, p: at(k), cut: 1 });
      continue;
    }
    const t = ((l2.c[0] - l1.c[0]) * l2.d[1] - (l2.c[1] - l1.c[1]) * l2.d[0]) / cr, X = add(l1.c, mul(l1.d, t)), r = len(sub(X, at(k)));
    if (r < 1.9 * U) C.push({ k, p: X, cut: 4 });
    else if (turn[k] > 1.25) C.push({ k, p: at(k), cut: 1 });
  }
  const segs = [], tol = 0.3 * U, win = 7, tan = (q, r) => {
    const m = Math.min(win, q.length - 1);
    return r ? nrm(sub(q[q.length - 1 - m], q[q.length - 1])) : nrm(sub(q[m], q[0]));
  };
  if (!C.length) {
    const q = sm.concat([sm[0]]), t = nrm(sub(sa(win), sa(-win)));
    rdFit(q, t, mul(t, -1), tol, win, segs, 0);
  } else for (let c = 0; c < C.length; c++) {
    const a2 = C[c], b = C[(c + 1) % C.length], e = b.k > a2.k ? b.k : b.k + n, q = [a2.p];
    for (let j = a2.k + a2.cut; j <= e - b.cut; j++) q.push(sa(j));
    q.push(b.p);
    let m = 0;
    const v = sub(b.p, a2.p), l = len(v) || 1;
    for (const p of q) {
      const r = sub(p, a2.p);
      m = Math.max(m, Math.abs(r[0] * v[1] - r[1] * v[0]) / l);
    }
    if (m <= 0.42 * U || q.length < 4) {
      segs.push([a2.p, null, null, b.p]);
      continue;
    }
    rdFit(q, tan(q, 0), tan(q, 1), tol, win, segs, 0);
  }
  let o = `M${f(segs[0][0][0])} ${f(segs[0][0][1])}`;
  for (const s of segs) o += s[1] ? `C${f(s[1][0])} ${f(s[1][1])} ${f(s[2][0])} ${f(s[2][1])} ${f(s[3][0])} ${f(s[3][1])}` : `L${f(s[3][0])} ${f(s[3][1])}`;
  return o + "Z";
}
function rdLocal(f, w, h, DT) {
  const R = 2, n = w * h, lo = new Float32Array(n), hi = new Float32Array(n), a = new Float32Array(n), b = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 9, q = -9;
    for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) {
      const v = f[y * w + u];
      if (v < m) m = v;
      if (v > q) q = v;
    }
    a[y * w + x] = m;
    b[y * w + x] = q;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 9, q = -9;
    for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++) {
      m = Math.min(m, a[v * w + x]);
      q = Math.max(q, b[v * w + x]);
    }
    lo[y * w + x] = m;
    hi[y * w + x] = q;
  }
  const mid = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const g = hi[p] - lo[p], t = DT[p] < 4 ? 0 : Math.max(0, Math.min(1, (g - 0.12) / 0.1));
    mid[p] = 0.5 + t * Math.max(-0.33, Math.min(0.33, (hi[p] + lo[p]) / 2 - 0.5));
  }
  const m2 = boxBlurA(mid, w, h, 1), o = new Float32Array(n);
  for (let p = 0; p < n; p++) o[p] = f[p] - m2[p] + 0.5;
  return o;
}
function rdRedraw(img, N) {
  const { width: w, height: h } = img, n = w * h, d = new Uint8ClampedArray(img.data);
  let seed = 42;
  const mr = Math.random;
  Math.random = () => {
    seed = seed * 1664525 + 1013904223 >>> 0;
    return seed / 4294967296;
  };
  let P;
  try {
    P = rbPalette(d, w, h);
  } finally {
    Math.random = mr;
  }
  if (!P || P.length < 2 || P.length > 10) return null;
  const M = (() => {
    let a = new Float32Array(n);
    for (let p = 0; p < n; p++) a[p] = d[p * 4 + 3] / 255;
    const b = boxBlurA(boxBlurA(a, w, h, 1), w, h, 1);
    for (let p = 0; p < n; p++) if (d[p * 4 + 3] > 0) d[p * 4 + 3] = 255 * Math.max(0, Math.min(1, (b[p] - 0.5) * 1.8 + 0.5));
    return rdFields(d, w, h, P);
  })();
  if (M.resid > 0.12) return null;
  const K = P.length, F = M.F, area = F.map((f) => f.reduce((a, b) => a + b, 0)), G = 3;
  const votes = new Float64Array(K);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (M.A[p] < 0.5 || M.A[p - 1] >= 0.5 && M.A[p + 1] >= 0.5 && M.A[p - w] >= 0.5 && M.A[p + w] >= 0.5) continue;
    let b = 0;
    for (let k = 1; k < K; k++) if (F[k][p] > F[b][p]) b = k;
    votes[b]++;
  }
  let e = 0;
  for (let k = 1; k < K; k++) if (votes[k] > votes[e]) e = k;
  const ord = [e, ...[...P.keys()].filter((k) => k !== e && area[k] > n * 2e-4).sort((a, b) => area[b] - area[a])];
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let p = 0; p < n; p++) if (M.A[p] > 0.5) {
    const x = p % w, y = (p - x) / w;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const s = N / Math.max(x1 - x0 + 1, y1 - y0 + 1), ox = (N - (x1 - x0 + 1) * s) / 2 - x0 * s, oy = (N - (y1 - y0 + 1) * s) / 2 - y0 * s, Q = 2, big = mkCanvas(N * Q, N * Q), c = ctx2d(big);
  c.setTransform(Q, 0, 0, Q, ox * Q, oy * Q);
  const tr = new Uint8Array(n);
  for (let p = 0; p < n; p++) tr[p] = M.A[p] < 0.5 ? 1 : 0;
  const DT = rdDist(tr, w, h);
  const layers = [], hi = new Float32Array(n);
  for (let i = ord.length - 1; i >= 0; i--) {
    const k = ord[i], f = new Float32Array(n);
    const low = new Uint8Array(n);
    for (let p = 0; p < n; p++) low[p] = hi[p] + F[k][p] < 0.5 ? 1 : 0;
    const D = rdDist(low, w, h);
    for (let p = 0; p < n; p++) f[p] = F[k][p] + (D[p] > 2.2 ? hi[p] : 0);
    const loops = vecContours(vecResample(rdLocal(f, w, h, DT), w, h, w * G, h * G), w * G, h * G);
    let o = "";
    for (const l of loops) if (Math.abs(vecArea(l)) >= 3.5 * G * G) o += rdPath(l, G, s / G);
    layers.unshift([k, o]);
    for (let p = 0; p < n; p++) hi[p] += F[k][p];
  }
  for (const [k, o] of layers) {
    c.fillStyle = `rgb(${P[k].map(Math.round)})`;
    if (o) c.fill(new Path2D(o), "evenodd");
  }
  const out = resample(big, N, N), rep = { colors: K, kept: 0 };
  const chk = mkCanvas(w, h), cc = ctx2d(chk);
  cc.imageSmoothingQuality = "high";
  cc.drawImage(resample(out, Math.max(1, Math.round(N / s)), Math.max(1, Math.round(N / s))), -ox / s, -oy / s, N / s, N / s);
  const r = cc.getImageData(0, 0, w, h).data, E = new Float32Array(n);
  const lum = (q) => {
    const o = new Float32Array(n);
    for (let p = 0; p < n; p++) o[p] = 0.3 * q[p * 4] + 0.59 * q[p * 4 + 1] + 0.11 * q[p * 4 + 2];
    return o;
  }, Ls = lum(d), Lr = lum(r), ms = boxBlurA(Ls, w, h, 3), mr2 = boxBlurA(Lr, w, h, 3), mul2 = (a, b) => {
    const o = new Float32Array(n);
    for (let p = 0; p < n; p++) o[p] = a[p] * b[p];
    return boxBlurA(o, w, h, 3);
  }, ss = mul2(Ls, Ls), rr = mul2(Lr, Lr), sr = mul2(Ls, Lr);
  for (let p = 0; p < n; p++) {
    if (DT[p] < 6) continue;
    const vs = ss[p] - ms[p] * ms[p], vr = rr[p] - mr2[p] * mr2[p];
    if (vs < 30) continue;
    E[p] = 1 - (sr[p] - ms[p] * mr2[p]) / Math.sqrt(vs * Math.max(vr, vs * 0.25) + 1);
  }
  const B = boxBlurA(E, w, h, 2), bad = new Uint8Array(n);
  let cnt = 0;
  const TH = 0.22;
  for (let p = 0; p < n; p++) if (B[p] > TH && DT[p] > 3) {
    bad[p] = 1;
    cnt++;
  }
  if (cnt > 12) {
    const D = rdDist(bad, w, h), mk = mkCanvas(w, h), mi = ctx2d(mk).createImageData(w, h);
    let ar = 0;
    for (let p = 0; p < n; p++) {
      const v = Math.max(0, Math.min(1, (5 - D[p]) / 2)) * Math.max(0, Math.min(1, (DT[p] - 2) / 2));
      mi.data[p * 4 + 3] = v * 255;
      ar += v * M.A[p];
    }
    ctx2d(mk).putImageData(mi, 0, 0);
    const sc = mkCanvas(w, h);
    ctx2d(sc).putImageData(new ImageData(d, w, h), 0, 0);
    const pt = mkCanvas(N, N), pc = ctx2d(pt);
    pc.imageSmoothingQuality = "high";
    pc.drawImage(sc, ox, oy, w * s, h * s);
    pc.globalCompositeOperation = "destination-in";
    pc.drawImage(mk, ox, oy, w * s, h * s);
    const oc = ctx2d(out);
    oc.globalCompositeOperation = "destination-out";
    oc.drawImage(mk, ox, oy, w * s, h * s);
    oc.globalCompositeOperation = "lighter";
    oc.drawImage(pt, 0, 0);
    oc.globalCompositeOperation = "source-over";
    rep.kept = ar / M.A.reduce((a, b) => a + b, 0);
  }
  rep.paths = layers.map((l) => l[1].length);
  rep.resid = M.resid;
  rep.ok = rep.kept <= 0.04;
  return { canvas: out, report: rep };
}
function cutEdges(src, an, size) {
  const W = Math.max(1, Math.round(src.width * size)), H = Math.max(1, Math.round(src.height * size)), n = W * H;
  const out = resample(src, W, H), x = ctx2d(out), id = x.getImageData(0, 0, W, H), d = id.data;
  const mc = mkCanvas(an.w, an.h), mi = ctx2d(mc).createImageData(an.w, an.h);
  for (let p = 0; p < an.w * an.h; p++) {
    mi.data[p * 4] = an.keep[p] ? 255 : 0;
    mi.data[p * 4 + 3] = 255;
  }
  ctx2d(mc).putImageData(mi, 0, 0);
  const fc = mkCanvas(W, H), fx = ctx2d(fc);
  fx.imageSmoothingQuality = "high";
  fx.drawImage(mc, 0, 0, W, H);
  const M = fx.getImageData(0, 0, W, H).data, off = new Uint8Array(n);
  for (let p = 0; p < n; p++) off[p] = M[p * 4] < 128 ? 1 : 0;
  const kp = new Uint8Array(n);
  for (let p = 0; p < n; p++) kp[p] = off[p] ? 0 : 1;
  const farK = rdDist(kp, W, H), sp = 3 * size + 2;
  let r = 0, g = 0, b = 0, c = 0, v = 0;
  for (let p = 0; p < n; p++) if (farK[p] > sp) {
    r += d[p * 4];
    g += d[p * 4 + 1];
    b += d[p * 4 + 2];
    c++;
  }
  if (c < n * 4e-3) return null;
  r /= c;
  g /= c;
  b /= c;
  const e = new Float32Array(n);
  for (let p = 0; p < n; p++) e[p] = Math.hypot(d[p * 4] - r, d[p * 4 + 1] - g, d[p * 4 + 2] - b);
  for (let p = 0; p < n; p++) if (farK[p] > sp) v += e[p] * e[p];
  v = Math.sqrt(v / c);
  if (v > 20) return null;
  const T = Math.max(22, v * 3), O = new Uint8Array(n), D = new Int16Array(n), q = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let p = 0; p < n; p++) if (off[p] && (e[p] < T || farK[p] > sp)) {
    O[p] = 1;
    q[qt++] = p;
  }
  const reach = Math.round(Math.max(W, H) * 0.045);
  while (qh < qt) {
    const p = q[qh++];
    if (D[p] >= reach) continue;
    const px = p % W, py = (p - px) / W;
    for (const t of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1]) if (t >= 0 && !O[t] && e[t] < T) {
      O[t] = 1;
      D[t] = D[p] + 1;
      q[qt++] = t;
    }
  }
  {
    const seen = new Uint8Array(n), lim = Math.pow(7 * size, 2);
    for (let s0 = 0; s0 < n; s0++) {
      if (O[s0] || seen[s0]) continue;
      let h0 = 0, t0 = 0, mx = 0;
      q[t0++] = s0;
      seen[s0] = 1;
      while (h0 < t0) {
        const p = q[h0++];
        if (e[p] > mx) mx = e[p];
        const px = p % W, py = (p - px) / W;
        for (const t of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1]) if (t >= 0 && !O[t] && !seen[t]) {
          seen[t] = 1;
          q[t0++] = t;
        }
      }
      if (t0 < lim && mx < 110) for (let i = 0; i < t0; i++) O[q[i]] = 1;
    }
  }
  const DT = rdDist(O, W, H), depth = Math.max(1.6, 1.5 * size), al = new Float32Array(n), col = new Uint8ClampedArray(d);
  for (let p = 0; p < n; p++) {
    if (O[p]) continue;
    if (DT[p] > depth + 2.5 * size + 1) {
      al[p] = 1;
      continue;
    }
    let u = p;
    for (let k = 0; k < 40 && DT[u] < depth; k++) {
      const ux = u % W, uy = (u - ux) / W;
      let m = u;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = ux + dx, yy = uy + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const t = yy * W + xx;
        if (DT[t] > DT[m]) m = t;
      }
      if (m === u) break;
      u = m;
    }
    if (u === p) {
      al[p] = DT[p] >= depth ? 1 : Math.min(1, e[p] / 60);
      continue;
    }
    const fr = d[u * 4] - r, fg = d[u * 4 + 1] - g, fb = d[u * 4 + 2] - b, L = fr * fr + fg * fg + fb * fb;
    if (L < 400) {
      al[p] = 1;
      continue;
    }
    const a = ((d[p * 4] - r) * fr + (d[p * 4 + 1] - g) * fg + (d[p * 4 + 2] - b) * fb) / L;
    al[p] = Math.max(0, Math.min(1, (a - 0.5) * Math.max(1.2, size) + 0.5));
    if (a < 0.97) {
      col[p * 4] = d[u * 4];
      col[p * 4 + 1] = d[u * 4 + 1];
      col[p * 4 + 2] = d[u * 4 + 2];
    }
  }
  const sm = size > 1.3 ? boxBlurA(al, W, H, 1) : al;
  for (let p = 0; p < n; p++) {
    const a = size > 1.3 ? Math.max(0, Math.min(1, (sm[p] - 0.5) * 1.6 + 0.5)) : al[p];
    d[p * 4] = col[p * 4];
    d[p * 4 + 1] = col[p * 4 + 1];
    d[p * 4 + 2] = col[p * 4 + 2];
    d[p * 4 + 3] = Math.round(a * 255);
  }
  for (let p = 0; p < n; p++) if (O[p] && d[p * 4 + 3] > 0) {
    const px = p % W, py = (p - px) / W;
    let R = 0, G = 0, B = 0, k = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = px + dx, yy = py + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const t = yy * W + xx;
      if (!O[t]) {
        R += col[t * 4];
        G += col[t * 4 + 1];
        B += col[t * 4 + 2];
        k++;
      }
    }
    if (k) {
      d[p * 4] = R / k;
      d[p * 4 + 1] = G / k;
      d[p * 4 + 2] = B / k;
    }
  }
  x.putImageData(id, 0, 0);
  return out;
}
async function cutLogo(src) {
  const A = scaled(src, 720), an = analyze(A, 40);
  await tick();
  let sure = true, alt = null;
  if (an.mode !== "alpha") {
    const pl = an.pendingPeel;
    if (pl) {
      an.pendingPeel = null;
      sure = false;
      if (pl.p >= 0.5) {
        acceptPeel(an, pl, "model");
        refreshShape(an);
        an.pendingPeel = null;
      } else pl.decision = "keep";
    }
    if (an.prots && an.prots.length) {
      applyProtrusions(an);
      refreshShape(an);
    }
    if (decideByModel(an)) sure = false;
    applyDecisions(an);
    if (an.mode === "complex" || an.conf < 0.7) sure = false;
    let on = 0, diff = 0;
    for (let p = 0; p < an.keep.length; p++) {
      if (an.sil[p]) on++;
      if (an.sil[p] && !an.keep[p]) diff++;
    }
    if (on && diff > on * 4e-3) alt = an.sil;
  }
  const n = an.w * an.h;
  let c = 0;
  for (let p = 0; p < n; p++) if (an.keep[p]) c++;
  c /= n;
  if (c < 0.01) return null;
  if (c > 0.985 && an.mode !== "alpha") return null;
  an.bgCount = (an.peels || []).filter((p) => p.decision === "remove").length;
  const clarity = an.mode === "alpha" ? 1 : edgeClarity(A, an.keep);
  const render = async () => {
    const work = cloneCanvas(src);
    applyMask(work, an, 40);
    await tick();
    const b = bbox(work);
    if (!b) return null;
    const m = Math.max(b.w, b.h);
    const k = Math.max(640, m * 1.25) / m, plain = an.mode === "uniform" && !an.bgCount;
    const own = plain ? cutEdges(src, an, k) : null;
    return { m, canvas: own || (an.mode === "alpha" ? resample(work, work.width * k, work.height * k) : await finalizeAt(work, { size: Math.round(m * k), pad: 0, up: "soft" }, shapeFor(an, A, src), true)) };
  };
  const main = await render();
  if (!main) return null;
  let keepAlt = null;
  if (alt) {
    an.keep = alt;
    const r = await render();
    keepAlt = r && r.canvas;
  }
  return { canvas: main.canvas, keepAlt, sure, clarity, srcSize: main.m };
}
function redrawLogo(canvas, size) {
  return rdRedraw(ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height), size);
}
export {
  bbox,
  blobToCanvas,
  ctx2d,
  cutLogo,
  mkCanvas,
  redrawLogo,
  resample,
  scaled
};
