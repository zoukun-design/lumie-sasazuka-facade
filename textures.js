// 手続きテクスチャ（画像ファイルを使わず起動時にキャンバスで作る＝通信量ゼロ）。UV は世界座標（m）。
import * as THREE from './vendor/three.module.min.js';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// 繰り返しても継ぎ目の出ない値ノイズ（octave 合成、0..1）
function noise(size, base, oct, s = 1) {
  seed = s * 9973 + 1;
  const out = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = base << o, g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    const k = size / n;
    for (let y = 0; y < size; y++) {
      const fy = y / k, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % n) * n, r1 = ((y0 + 1) % n) * n;
      for (let x = 0; x < size; x++) {
        const fx = x / k, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % n, c1 = (x0 + 1) % n;
        const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx, b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function canvasTex(w, h, fill, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), img = g.createImageData(w, h);
  fill(img.data, w, h);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

// 高さ → 法線マップ
function normalTex(h, w, hh, strength) {
  return canvasTex(w, hh, (d) => {
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const l = h[y * w + (x + w - 1) % w], r = h[y * w + (x + 1) % w];
      const u = h[((y + hh - 1) % hh) * w + x], b = h[((y + 1) % hh) * w + x];
      let nx = (l - r) * strength, ny = (b - u) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz); const i = (y * w + x) * 4;
      d[i] = (nx / len * 0.5 + 0.5) * 255; d[i + 1] = (ny / len * 0.5 + 0.5) * 255; d[i + 2] = (nz / len * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }, false);
}

const toS = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

// 打放し（RC）：雲状のむら＋細かい斑点＋気泡、Pコン跡（0.61×0.6875 ピッチ、φ35）
export function concrete({ pcon = false } = {}) {
  const S = 512, M = 2.44;                       // 1枚＝2.44m 角（Pコン 4 ピッチ）
  const big = noise(S, 3, 4, 1), fine = noise(S, 64, 2, 2), pores = noise(S, 128, 1, 3);
  const pc = [];
  if (pcon) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) pc.push([(i + 0.5) * S / 4, (j + 0.5) * S / 4]);
  const R = 0.0175 / M * S;
  const h = new Float32Array(S * S);
  const map = canvasTex(S, S, (d) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = y * S + x;
      let v = 0.95 + (big[k] - 0.5) * 0.06 + (fine[k] - 0.5) * 0.025;     // 控えめなむら
      let hv = fine[k] * 0.3;
      if (pores[k] > 0.9) { v -= 0.035; hv -= 0.15; }                    // 小さな気泡
      for (const [cx, cy] of pc) {
        const r = Math.hypot(x - cx, y - cy);
        if (r < R) { v *= 0.8; hv = -0.5; } else if (r < R + 1.2) { v *= 0.94; }
      }
      h[k] = hv;
      const c = Math.max(0, Math.min(255, v * 255)); const i = k * 4;
      d[i] = c; d[i + 1] = c; d[i + 2] = c * 0.99; d[i + 3] = 255;
    }
  });
  const nm = normalTex(h, S, S, 0.5);
  for (const t of [map, nm]) t.repeat.set(1 / M, 1 / M);
  // Pコン列を帯の中心（z=2.875+2.75n）に合わせる：v=0.125 が穴の中心
  for (const t of [map, nm]) t.offset.set(0, (0.5 * M / 4 - 0.125) / M);
  return { map, normalMap: nm };
}

// 塗り（モルタル）：大きな雲状むら±4％＋鏝むらのバンプ
export function mortar() {
  const S = 512, M = 3.0;
  const big = noise(S, 2, 4, 11), trowel = noise(S, 24, 3, 12);
  const h = new Float32Array(S * S);
  const map = canvasTex(S, S, (d) => {
    for (let k = 0; k < S * S; k++) {
      const v = 0.98 + (big[k] - 0.5) * 0.045 + (trowel[k] - 0.5) * 0.012;
      h[k] = trowel[k];
      const c = v * 255, i = k * 4; d[i] = c; d[i + 1] = c; d[i + 2] = c; d[i + 3] = 255;
    }
  });
  const nm = normalTex(h, S, S, 0.35);
  for (const t of [map, nm]) t.repeat.set(1 / M, 1 / M);
  return { map, normalMap: nm };
}

// 既存タイル：小口 108×60・目地7 の芋目地、1枚ごとのむらは無し（表面のざらつきだけ）
// 画像1枚＝横4枚×縦8段。1セル＝115×68px（整数）なので繰り返しの継ぎ目に線が出ない。
// 実寸は app.js 側で UV を合わせる（横ピッチ 0.115m、縦はタイル部 2,100 を31段＝0.06774m）。
export const TILE_NX = 4, TILE_NY = 8;
export function tile() {
  const CW = 115, CH = 68, NX = TILE_NX, NY = TILE_NY, W = CW * NX, H = CH * NY;
  const J = 3.6;                                              // 目地の半幅（px）
  const tc = [toS(0.64), toS(0.39), toS(0.22)], jc = [toS(0.58), toS(0.56), toS(0.50)];
  const h = new Float32Array(W * H);
  const hash = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const map = canvasTex(W, H, (d) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lx = x % CW + 0.5, ly = y % CH + 0.5;                 // セル内（目地はセルの縁）
      const ex = Math.min(lx - J, CW - J - lx), ey = Math.min(ly - J, CH - J - ly);
      const e = Math.min(ex, ey), k = y * W + x, i = k * 4;
      const gr = hash(x, y);
      if (e < 0) {                                                  // 目地（凹み）
        h[k] = 0; const v = 0.97 + gr * 0.03;
        d[i] = jc[0] * v; d[i + 1] = jc[1] * v; d[i + 2] = jc[2] * v;
      } else {
        h[k] = Math.min(1, 0.5 + e / 3) + gr * 0.01;                // 角は少し丸い
        const v = 0.995 + gr * 0.01 - (e < 1.0 ? 0.025 : 0);
        d[i] = tc[0] * v; d[i + 1] = tc[1] * v; d[i + 2] = tc[2] * v;
      }
      d[i + 3] = 255;
    }
  });
  const nm = normalTex(h, W, H, 1.3);
  return { map, normalMap: nm };                               // repeat は 1（UV がタイル単位）
}

// 木（年輪の筋。along='u' は横方向、'v' は縦方向に繊維）。色は WOOD_TONE
// 木のぬくもり（2026-12-11）：WOOD_TONE を基調に、板ごとの色の差（蜂蜜色〜飴色）、山形の板目、細い繊維の筋。
// board＝板幅(m)。0 なら板割りなし。1枚＝0.9m 角。
export function wood(along = 'u', board = 0) {
  const S = 512, M = 0.9;
  const n1 = noise(S, 4, 3, 31), n2 = noise(S, 16, 3, 32), n3 = noise(S, 2, 3, 33);
  const HONEY = [0.56, 0.33, 0.15], BASE = [0.50, 0.30, 0.14], AME = [0.43, 0.24, 0.10], LATE = [0.31, 0.17, 0.07];
  const hash = (n) => { n = (n * 374761393) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const h = new Float32Array(S * S);
  const map = canvasTex(S, S, (d) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = y * S + x, a = along === 'u' ? y : x, b = along === 'u' ? x : y;   // a：繊維に直交、b：繊維方向
      const am = a / S * M, bm = b / S * M;
      const bi = board ? Math.floor(am / board) : 0, br = hash(bi + 7);           // 板ごとの乱数
      // 板目：繊維方向にゆっくり曲がる山形（筍目）
      const cath = Math.abs(((am + br * 0.05) % (board || M)) - (board || M) / 2) * 0.6;
      const phase = (am * 55 + cath * 30 * Math.sin(bm * 2.2 + br * 6) + n1[k] * 4 + br * 10);
      const ring = Math.pow(Math.abs(Math.sin(phase * Math.PI)), 10);
      const fiber = (hash(a * 13 + bi) - 0.5) * 0.10 * (0.6 + n2[k] * 0.8);      // 細い繊維の筋
      // 板の地色：蜂蜜色〜飴色を板ごとに、さらに長い色むら
      const tone = Math.min(1, Math.max(0, br * 0.8 + (n3[k] - 0.5) * 0.5));
      const ground = BASE.map((c, j) => tone < 0.5 ? HONEY[j] + (c - HONEY[j]) * tone * 2 : c + (AME[j] - c) * (tone - 0.5) * 2);
      const f = Math.min(1, ring * 0.38);
      const i = k * 4;
      h[k] = -f * 0.8 + fiber * 0.5;
      for (let c = 0; c < 3; c++) {
        const lc = ground[c] + (LATE[c] - ground[c]) * f;
        d[i + c] = toS(Math.max(0, lc * (1 + fiber)));
      }
      d[i + 3] = 255;
    }
  });
  const nm = normalTex(h, S, S, 0.35);
  for (const t of [map, nm]) t.repeat.set(1 / M, 1 / M);
  return { map, normalMap: nm };
}

// アスファルト（骨材の粒）
export function asphalt() {
  const S = 512, M = 2.0;
  const n = noise(S, 128, 2, 41), big = noise(S, 4, 3, 42);
  const h = new Float32Array(S * S);
  const map = canvasTex(S, S, (d) => {
    for (let k = 0; k < S * S; k++) {
      const v = 0.85 + (n[k] - 0.5) * 0.35 + (big[k] - 0.5) * 0.1; h[k] = n[k];
      const c = Math.max(0, v * 255), i = k * 4; d[i] = c; d[i + 1] = c; d[i + 2] = c; d[i + 3] = 255;
    }
  });
  const nm = normalTex(h, S, S, 0.8);
  for (const t of [map, nm]) t.repeat.set(1 / M, 1 / M);
  return { map, normalMap: nm };
}

// 空（上：青、地平線：明るい白、下：地面の灰色）。背景と映り込み用の正距円筒
export function sky(sat = 1) {
  const W = 512, H = 256;
  const hor = [0.86, 0.90, 0.93], gnd = [0.42, 0.41, 0.39];
  const top = [0.30, 0.52, 0.80].map((c, j) => hor[j] * 0.75 + (c - hor[j] * 0.75) * sat);
  const n = noise(W, 4, 4, 51);
  const t = canvasTex(W, H, (d) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const e = 0.5 - y / H, i = (y * W + x) * 4;          // e>0：空
      let c;
      if (e > 0) {
        const s = Math.pow(Math.min(1, e * 2.2), 0.6);
        c = hor.map((h, j) => h + (top[j] - h) * s);
        const cl = Math.max(0, n[(y % W) * W + x] - 0.55) * 1.6 * (1 - s * 0.3);  // 薄い雲
        c = c.map(v => v + (0.97 - v) * Math.min(1, cl));
      } else {
        const s = Math.min(1, -e * 6);
        c = hor.map((h, j) => h + (gnd[j] - h) * s);
      }
      d[i] = c[0] * 255; d[i + 1] = c[1] * 255; d[i + 2] = c[2] * 255; d[i + 3] = 255;
    }
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
