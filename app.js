import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from './vendor/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';
import * as TX from './textures.js';

// ---------- 選択肢（Blender の facade_variants と同じ考え方） ----------
const MORTAR = [['EXIST', '既存'], ['WHITE', '白'], ['BLACK', '黒'], ['GREY', 'グレー']];
const CTYPE = [['WOOD', '庇 ①'], ['METAL', '庇 ②']];       // ①＝鉄骨ブレード＋化粧板、②＝吊りワイヤーの金属庇
const CCOL = [['SILVER', 'シルバー'], ['WHITE', '白'], ['BLACK', '黒']];
const SASH = [['EXIST', '既存'], ['WHITE', '白'], ['BLACK', '黒']];
const WBC = [['WOOD', '木材'], ['WHITE', '白'], ['BLACK', '黒']];
const OPTS = { mFull: MORTAR, mTile: MORTAR, mRc: MORTAR, ctUp: CTYPE, ct1F: CTYPE, ccUp: CCOL, cc1F: CCOL, sash: SASH, wbc: WBC };
// 庇の種類は、チェックを入れた最初は ①（WOOD）。以後はその人が選んだ種類を保つ（2026-12-11 ユーザー指示）
const DEFAULT = { mFull: 'EXIST', mTile: 'EXIST', mRc: 'EXIST', caUp: false, ctUp: 'WOOD', ccUp: 'SILVER',
  ca1F: false, ct1F: 'WOOD', cc1F: 'SILVER', sash: 'EXIST', gb: false, wb: false, wbc: 'WOOD' };   // 完全な既存は 1F庇も無い
const state = { ...DEFAULT };
let recv = null;   // 共有リンクで受け取ったお気に入り一覧（見ている間だけ）

// ---------- 材料（色は Blender の値＝リニア） ----------
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const MAT_DEF = {
  band: [0.522, 0.521, 0.517, 0.82, 0], ground_conc: [0.718, 0.716, 0.71, 0.82, 0], asphalt_simple: [0.045, 0.045, 0.048, 0.9, 0],
  line_simple: [0.8, 0.8, 0.78, 0.6, 0], nb_grey_plain: [0.42, 0.42, 0.42, 0.85, 0], ceiling_white: [0.78, 0.78, 0.76, 0.8, 0],
  int_wall: [0.82, 0.81, 0.78, 0.9, 0], int_wood: [0.41, 0.235, 0.105, 0.6, 0], cano_wood: [0.41, 0.235, 0.105, 0.6, 0],
  wbox_wood: [0.476, 0.284, 0.132, 0.62, 0], wbox_white: [0.8, 0.8, 0.78, 0.55, 0], wbox_black: [0.035, 0.035, 0.035, 0.5, 0],
  steel: [0.085, 0.05, 0.042, 0.45, 0.3], alu: [0.038, 0.021, 0.012, 0.35, 0.85], alu_white: [0.8, 0.8, 0.78, 0.35, 0.2],
  alu_black: [0.03, 0.03, 0.03, 0.35, 0.2], silver: [0.62, 0.63, 0.64, 0.45, 1], canopy_black: [0.035, 0.035, 0.035, 0.9, 0],
  sus: [0.78, 0.79, 0.8, 0.35, 1], fence_green_paint: [0, 0.3, 0.2, 0.5, 0.3], hood_dark: [0.03, 0.03, 0.03, 0.8, 0],
  shed_door: [0.55, 0.56, 0.57, 0.35, 0], sign: [0.25, 0.45, 0.7, 0.4, 0], canopy_white: [0.88, 0.88, 0.87, 0.35, 0],
  gb_mortar: [0.52, 0.51, 0.48, 0.9, 0], gb_mortar_white: [0.8, 0.79, 0.76, 0.9, 0], gb_mortar_black: [0.035, 0.035, 0.035, 0.9, 0],
  bark: [0.07, 0.055, 0.04, 0.85, 0], R_grass: [0.142, 0.195, 0.055, 0.5, 0], R_soil: [0.041, 0.026, 0.015, 0.85, 0],
  R_dl_ring: [0.75, 0.75, 0.74, 0.35, 0], none: [0.6, 0.6, 0.6, 0.8, 0],
};
const MORTAR_COL = { WHITE: [0.78, 0.77, 0.74], GREY: [0.30, 0.30, 0.29], BLACK: [0.035, 0.035, 0.035] };
const mats = {};
function std(name) {
  if (mats[name]) return mats[name];
  const d = MAT_DEF[name] || MAT_DEF.none;
  const tx = TEXMAP[name];
  const m = tx?.warm
    // 木：オイル仕上げの柔らかいツヤ（薄いクリアコート）＋光を受けたときの暖かい照り（sheen）
    // （クリアコートは浅い角度で空を映して軒裏が灰色になったので使わない）
    ? new THREE.MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, envMapIntensity: 0.45, specularIntensity: 0.5,
        sheen: 0.3, sheenRoughness: 0.6, sheenColor: lin(0.75, 0.42, 0.18) })
    : new THREE.MeshStandardMaterial({ color: lin(d[0], d[1], d[2]), roughness: d[3], metalness: d[4] });
  if (tx) { m.map = tx.map; m.normalMap = tx.normalMap; m.normalScale.set(tx.ns ?? 1, tx.ns ?? 1); if (tx.white) m.color.set(0xffffff); }
  return (mats[name] = m);
}
// 手続きテクスチャ（キャンバスで生成、通信量なし）
// Pコン跡は模様に焼き込まず、pcon.json の位置に部品として置く
const T = { rc: TX.concrete(), conc: TX.concrete(), mortar: TX.mortar(), tile: TX.tile(),
  woodU: TX.wood('u'), woodV: TX.wood('v', 0.1), woodF: TX.wood('u', 0.15), asphalt: TX.asphalt() };   // 庇①の化粧板は板幅 90＋目地10
const TEXMAP = {
  // 周辺建物（nb_grey_plain）は質感なしの無地（2026-12-11 ユーザー指示）
  band: { ...T.rc, ns: 0.5 }, ground_conc: { ...T.conc, ns: 0.3 },
  asphalt_simple: { ...T.asphalt, ns: 0.4 },
  int_wood: { ...T.woodF, white: true, warm: true, ns: 0.3 }, wbox_wood: { ...T.woodU, white: true, warm: true, ns: 0.5 },
  cano_wood: { ...T.woodV, white: true, warm: true, ns: 0.45 },
  wbox_white: { normalMap: T.woodU.normalMap, ns: 0.2 }, wbox_black: { normalMap: T.woodU.normalMap, ns: 0.2 },
  int_wall: { ...T.mortar, ns: 0.2 }, ceiling_white: { ...T.mortar, ns: 0.2 },
};
for (const k of ['WHITE', 'GREY', 'BLACK']) {
  const c = MORTAR_COL[k];
  mats['mortar_' + k] = new THREE.MeshStandardMaterial({ color: lin(...c).multiplyScalar(1.03), roughness: 0.92, metalness: 0,
    map: T.mortar.map, normalMap: T.mortar.normalMap, normalScale: new THREE.Vector2(0.5, 0.5) });
}
mats.field = new THREE.MeshStandardMaterial({ map: T.tile.map, normalMap: T.tile.normalMap, roughness: 0.88, metalness: 0 });
// ガラス：空を映す（映り込みは環境マップ、透け感は不透明度）
// 透過（transmission）：正面からは中の部屋が透け、斜めからは空が映る（フレネル）。わずかに緑がかった板ガラス
mats.glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02,
  transmission: 1, thickness: 0.008, ior: 1.52, attenuationColor: lin(0.86, 0.95, 0.92), attenuationDistance: 0.25,
  specularIntensity: 1, envMapIntensity: 1.3 });
mats.frost = mats.glass;
// ガラスブロック：厚み95、淡い緑、少しだけ拡散
mats.glassblock = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.12,
  transmission: 0.95, thickness: 0.095, ior: 1.5, attenuationColor: lin(0.72, 0.90, 0.84), attenuationDistance: 0.3,
  clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.2 });
mats.R_downlight = new THREE.MeshBasicMaterial({ color: lin(1, 0.84, 0.66) });

// ---------- シーン ----------
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.05;   // Blender（リアル）と同じ AgX
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const skyTex = TX.sky();
scene.background = skyTex;
scene.backgroundIntensity = 1.0;
scene.fog = new THREE.Fog(0xdbe3e9, 60, 170);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromEquirectangular(TX.sky(0.35)).texture;   // 照明用は青みを弱めた空（日陰が青くならないように）
scene.environmentIntensity = 0.38;
scene.add(new THREE.HemisphereLight(0xe4ecf7, 0x8d877c, 0.45));
const sun = new THREE.DirectionalLight(0xfff4e4, 3.6);           // 晴天の昼：左手前の高い太陽（正面に斜めの影が落ちる向き）
sun.position.set(-24, 30, 14); sun.target.position.set(6.4, 6, -5);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025;
sun.shadow.radius = 3;
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 20, bottom: -12, near: 5, far: 80 });
scene.add(sun, sun.target);
// 地面の照り返し（Blender の R_ground_bounce と同じ考え）：下から上へ弱い暖色の光。軒裏・庇の下が真っ暗にならない
const bounce = new THREE.DirectionalLight(0xf2e6d6, 0.7);
bounce.position.set(4, -10, 12); bounce.target.position.set(6.4, 3, 0);
scene.add(bounce, bounce.target);

let dirty = true;   // 変化があったときだけ描く
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.2, 500);
const controls = new OrbitControls(camera, renderer.domElement);
// 下から見上げられるように（1F 軒裏の確認、2026-12-11）。地面より下には行かせない
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.72; controls.minDistance = 1.5; controls.maxDistance = 90;
controls.addEventListener('change', () => { if (camera.position.y < 0.5) camera.position.y = 0.5; });
const VIEWS = {
  persp: [[-10.5, 7.5, 21], [6.0, 7.5, -3], 35],  front: [[6.4, 8.6, 34], [6.4, 8.6, 0], 35],
  up: [[-3.9, 0.9, 3.0], [9.0, 6.0, -0.5], 62],     // R_あおり（建物左手前の歩道から見上げ）
};
function setView(k) {
  const [p, t, fov] = VIEWS[k];
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(...p); controls.target.set(...t); controls.update(); dirty = true;
}
setView('persp');

// ---------- モデル読み込み ----------
const RX_SASH = /^(f\d|m\d|gb_transom|gb_m\d|top_frame|top_mullion|sideL_win|sideB_(?!sill)|dh_sash)/;
const SASH_MATS = new Set(['steel', 'alu', 'alu_white', 'alu_black']);
const CANO_MATS = new Set(['silver', 'alu_white', 'canopy_black']);
const MORTAR_EXCLUDE = /^(shed|shed_roof|planter_L|planter_R)(\.\d+)?$/;
const meshes = [];   // { mesh, obj, mat, role }

function worldUV(geo) {          // 面の向きで (x,y)/(z,y)/(x,z) を使う世界座標UV（m）。非インデックス化して面ごとに
  const g = geo.toNonIndexed(); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  const sx = 1, sy = 1;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay > ax && ay > az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax > az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u * sx; uv[i * 2 + 1] = v * sy;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// 既存タイルのUV（単位＝タイル1枚、画像は横4×縦8枚）。段は各タイル部の上端から割る（Blender の patch_field_rows と同じ考え：
// タイル部 2,100＝31段、1F エントランス 2,550＝38段）。横は建物の端から 0.115 ピッチ。
const TILE_ZONES = [[0, 2.55, 38], [3.2, 5.3, 31], [5.95, 8.05, 31], [8.7, 10.8, 31]];
function tileUV(geo) {
  const g = geo.toNonIndexed(); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let t = 0; t < p.count; t += 3) {
    const cy = (p.getY(t) + p.getY(t + 1) + p.getY(t + 2)) / 3;
    let z = TILE_ZONES.find(([b, top]) => cy >= b - 0.01 && cy <= top + 0.01) || [0, 0, 0];
    const pitch = z[2] ? (z[1] - z[0]) / z[2] : 0.06774;
    const ax = Math.abs(n.getX(t)), ay = Math.abs(n.getY(t)), az = Math.abs(n.getZ(t));
    for (let i = t; i < t + 3; i++) {
      let u, v;
      if (ay > ax && ay > az) { u = p.getX(i) / 0.115; v = p.getZ(i) / pitch; }
      else { u = (ax > az ? p.getZ(i) : p.getX(i)) / 0.115; v = (p.getY(i) - z[1]) / pitch; }
      uv[i * 2] = u / TX.TILE_NX; uv[i * 2 + 1] = v / TX.TILE_NY;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

async function loadModel() {
  const [meta, buf] = await Promise.all([
    fetch('model.json').then(r => r.json()),
    fetch('model.bin').then(r => r.arrayBuffer()),
  ]);
  const q = new Uint16Array(buf, 0, meta.nPos);
  const idxOff = meta.nPos * 2 + (meta.nPos % 2 ? 2 : 0);
  const idx = new Uint32Array(buf, idxOff);
  for (const o of meta.objects) {
    for (const p of o.parts) {
      const pos = new Float32Array(p.nv * 3);
      for (let i = 0; i < p.nv; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = p.lo[a] + q[(p.v + i) * 3 + a] * p.sc[a];   // 部品ごとの量子化
      let geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(idx.slice(p.i, p.i + p.ni), 1));
      geo = p.mat === 'field' ? tileUV(geo) : worldUV(geo);
      const role = roleOf(o, p.mat);
      const mesh = new THREE.Mesh(geo, std(p.mat));
      const transp = /glass|frost/.test(p.mat);
      mesh.castShadow = !transp && !/^(road|walk|site_ground|ground|R_far|edge_line)/.test(o.name);
      mesh.receiveShadow = true;
      if (transp) mesh.renderOrder = 2;
      scene.add(mesh);
      meshes.push({ mesh, obj: o, mat: p.mat, role });
    }
  }
}

function roleOf(o, mat) {
  if (o.fv_toggle === 'canopy' && CANO_MATS.has(mat)) return 'cano';
  if (RX_SASH.test(o.name) && SASH_MATS.has(mat)) return 'sash';
  if (/^gb_mortar/.test(o.name)) return 'joint';
  if (/^wbox\d+$/.test(o.name) && /^wbox_/.test(mat)) return 'wbox';
  if ((mat === 'field' || mat === 'band') && !MORTAR_EXCLUDE.test(o.name)) return mat;
  return 'fixed';
}

// ---------- 葉（点ごとに小さな葉の板をインスタンス表示） ----------
const LEAF_COL = {
  fol_g_dark_g_mid: [[0.085, 0.175, 0.035], [0.19, 0.32, 0.06]], fol_g_dark_g_light: [[0.085, 0.175, 0.035], [0.24, 0.38, 0.07]],
  fol_g_mid_g_light: [[0.13, 0.25, 0.05], [0.27, 0.42, 0.08]], fol_g_light_g_silver: [[0.11, 0.18, 0.07], [0.2, 0.28, 0.16]],
  fol_g_light_g_yellow: [[0.14, 0.22, 0.04], [0.28, 0.36, 0.07]],
};
const leafSets = [];
async function loadLeaves() {
  const [head, buf] = await Promise.all([
    fetch('leaves.json').then(r => r.json()), fetch('leaves.bin').then(r => r.arrayBuffer())]);
  const leafGeo = new THREE.BufferGeometry();                          // ひし形の葉（長さ8cm）
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.022, 0.04, 0, 0, 0.085, 0, -0.022, 0.04, 0], 3));
  leafGeo.setIndex([0, 1, 2, 0, 2, 3]); leafGeo.computeVertexNormals();
  const flGeo = new THREE.CircleGeometry(0.022, 5);
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const c = new THREE.Color(), cA = new THREE.Color(), cB = new THREE.Color();
  const FL = [lin(0.86, 0.86, 0.83), lin(0.92, 0.74, 0.10)];
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const h of head) {
    const pts = new Float32Array(buf, h.offset, h.count * 3);
    const flower = h.key === 'flower';
    const im = new THREE.InstancedMesh(flower ? flGeo : leafGeo, leafMat, h.count);
    const col = LEAF_COL[h.key] || LEAF_COL.fol_g_mid_g_light;
    cA.copy(lin(...col[0])); cB.copy(lin(...col[1]));
    for (let i = 0; i < h.count; i++) {
      v.set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
      e.set(rnd() * Math.PI * 2, rnd() * Math.PI * 2, rnd() * Math.PI * 2); qt.setFromEuler(e);
      const k = flower ? 1 : 0.75 + rnd() * 0.6; s.set(k, k, k);
      im.setMatrixAt(i, m.compose(v, qt, s));
      if (flower) c.copy(FL[rnd() < 0.5 ? 0 : 1]); else c.copy(cA).lerp(cB, rnd());
      im.setColorAt(i, c);
    }
    im.castShadow = !flower; im.receiveShadow = true;
    scene.add(im);
    leafSets.push({ im, toggle: h.toggle });
  }
}

// ---------- Pコン跡（export_pcon.py が施工の考え方で配置：帯の中心の列・区間ごとに約600等分・端から150以上） ----------
// φ35 のモルタル詰め（少し暗い色）、周りに細い影の輪。打放しをモルタルで塗る案では隠す。
const pconSets = [];
async function loadPcon() {
  const list = await fetch('pcon.json').then(r => r.json());
  const plug = new THREE.CircleGeometry(0.0175, 20);
  const ring = new THREE.RingGeometry(0.0175, 0.0205, 20);
  const mPlug = new THREE.MeshStandardMaterial({ color: lin(0.36, 0.36, 0.35), roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mRing = new THREE.MeshStandardMaterial({ color: lin(0.25, 0.25, 0.245), roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const groups = { ev: list.filter(h => h[6] === 'ev_block'), main: list.filter(h => h[6] !== 'ev_block') };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (const [key, hs] of Object.entries(groups)) {
    for (const [geo, mat, off] of [[plug, mPlug, 0.0004], [ring, mRing, 0.0002]]) {   // 壁面に貼る（凹みは色と輪で表現）
      const im = new THREE.InstancedMesh(geo, mat, hs.length);
      hs.forEach((h, i) => {
        n.set(h[3], h[4], h[5]).normalize(); q.setFromUnitVectors(z, n);
        p.set(h[0], h[1], h[2]).addScaledVector(n, off + 0.0006);
        im.setMatrixAt(i, m.compose(p, q, one));
      });
      im.receiveShadow = true;
      scene.add(im); pconSets.push({ im, key });
    }
  }
}

// ---------- 状態 → 表示 ----------
function apply(preview = false) {
  if (state.gb && state.sash === 'EXIST') state.sash = 'WHITE';      // ガラスブロック中はサッシ「既存」を選べない
  const full = state.mFull !== 'EXIST';
  const sashMat = { EXIST: 'steel', WHITE: 'alu_white', BLACK: 'alu_black' }[state.sash];
  const jointMat = { EXIST: 'gb_mortar', WHITE: 'gb_mortar_white', BLACK: 'gb_mortar_black' }[state.sash];
  const canoMat = { SILVER: 'silver', WHITE: 'alu_white', BLACK: 'canopy_black' };
  const wboxMat = { WOOD: 'wbox_wood', WHITE: 'wbox_white', BLACK: 'wbox_black' }[state.wbc];
  for (const it of meshes) {
    const o = it.obj, lv = o.fv_cano_lv || (o.name.includes('win') ? 'UP' : '1F');
    let mat = it.mat;
    switch (it.role) {
      case 'field': if (full) mat = 'mortar_' + state.mFull; else if (state.mTile !== 'EXIST') mat = 'mortar_' + state.mTile; break;
      case 'band':
        if (full) mat = 'mortar_' + state.mFull;
        else if (state.mRc !== 'EXIST' && o.name !== 'ev_block') mat = 'mortar_' + state.mRc;
        break;
      case 'sash': mat = sashMat; break;
      case 'joint': mat = jointMat; break;
      case 'cano': mat = canoMat[lv === 'UP' ? state.ccUp : state.cc1F]; break;
      case 'wbox': mat = wboxMat; break;
    }
    it.mesh.material = mats[mat] || std(mat);
    // 表示
    const t = o.fv_toggle;
    let vis = true;
    if (t === 'canopy') {
      const show = lv === 'UP' ? state.caUp : state.ca1F, typ = lv === 'UP' ? state.ctUp : state.ct1F;
      vis = show && (o.fv_cano || 'METAL') === typ;
    } else if (t === 'glassblock' || t === 'glassblock_orig' || t === 'win_frame') {
      vis = (t === 'glassblock' ? state.gb : t === 'glassblock_orig' ? !state.gb : true) && !(state.wb && o.fv_upper);
    } else if (t === 'dh') vis = state.wb && o.fv_dhmode === (state.gb ? 'gb' : 'orig');
    else if (t === 'wbox') vis = state.wb;
    it.mesh.visible = vis;
  }
  for (const l of leafSets) l.im.visible = l.toggle === 'wbox' ? state.wb : true;
  for (const s of pconSets) s.im.visible = !full && (s.key === 'ev' || state.mRc === 'EXIST');   // EV棟は RC部の塗りの対象外
  dirty = true;
  if (preview) return;            // 「既存と比べる」で一時的に表示するときは UI・URL を変えない
  syncUI();
  renderFavMark();
  if (!recv) history.replaceState(null, '', '#' + encodeState());   // 受け取った一覧を見ている間は共有リンクの # を残す
}

// ---------- UI（色見本で選ぶ。タブ：外壁／庇／窓） ----------
// 見本の表示（CSS の背景）。既存は今の仕上げを小さく描いた見本
const SW = {
  mortar: { EXIST: 'var(--sw-exist)', WHITE: '#f8f7f4', BLACK: '#2a2a2a', GREY: '#8b8b87' },
  mTile: { EXIST: 'var(--sw-tile)' }, mRc: { EXIST: 'var(--sw-rc)' },
  ccol: { SILVER: 'linear-gradient(135deg,#f2f3f4,#a9adb1 55%,#e3e5e7)', WHITE: '#fafaf9', BLACK: '#262626' },
  sash: { EXIST: '#4a3328', WHITE: '#fafaf9', BLACK: '#1f1f1f' },
  wbc: { WOOD: 'var(--sw-wood)', WHITE: '#fafaf8', BLACK: '#262626' },
};
const SW_OF = { mFull: 'mortar', mTile: 'mortar', mRc: 'mortar', ccUp: 'ccol', cc1F: 'ccol', sash: 'sash', wbc: 'wbc' };
const optEls = document.querySelectorAll('.opts[data-key]');
for (const el of optEls) {
  const key = el.dataset.key;
  for (const [v, label] of OPTS[key]) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.v = v; b.setAttribute('aria-pressed', 'false');
    if (SW_OF[key]) {
      const bg = (SW[key] && SW[key][v]) || SW[SW_OF[key]][v];
      b.className = 'sw'; b.innerHTML = `<i></i><span>${label}</span>`; b.firstChild.style.background = bg;   // style 属性は CSP で禁止なので CSSOM で
    } else {
      b.className = 'card'; b.innerHTML = `<b>${label}</b>`;   // 庇の種類の説明は付けない（2026-12-11 ユーザー指示）
    }
    b.addEventListener('click', () => { if (!b.disabled) { state[key] = v; apply(); } });
    el.appendChild(b);
  }
}
const toggles = document.querySelectorAll('.tg[data-key]');
for (const t of toggles) t.addEventListener('click', () => { state[t.dataset.key] = !state[t.dataset.key]; apply(); });

function syncUI() {
  const full = state.mFull !== 'EXIST';
  for (const el of optEls) {
    const key = el.dataset.key;
    for (const b of el.children) {
      const on = state[key] === b.dataset.v;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      b.disabled = (full && (key === 'mTile' || key === 'mRc')) || (key === 'sash' && b.dataset.v === 'EXIST' && state.gb);
    }
  }
  for (const t of toggles) { t.classList.toggle('on', !!state[t.dataset.key]); t.setAttribute('aria-checked', !!state[t.dataset.key]); }
  document.getElementById('fullNote').hidden = !full;  for (const [sel, off] of [['#grpUp', !state.caUp], ['#grp1F', !state.ca1F], ['#grpWb', !state.wb], ['#grpParts', full]])
    document.querySelector(sel).classList.toggle('off', off);
  // 既存から変えた項目の数は、閉じたときの「仕様を選ぶ」ボタンにだけ出す（タブの数字は付けない：2026-12-11 ユーザー指示）
  const keys = ['mFull', 'mTile', 'mRc', 'caUp', 'ca1F', 'sash', 'gb', 'wb'];
  const total = keys.filter(k => state[k] !== DEFAULT[k]).length;
  const ob = document.querySelector('#panelOpen em'); ob.textContent = total || ''; ob.hidden = !total;
}

// タブ
for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => {
  for (const x of document.querySelectorAll('.tab')) x.setAttribute('aria-selected', x === t);
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.dataset.pane !== t.dataset.tab;
});

// URL の # に組み合わせを入れる（共有用。個人情報は入らない）
const KEYS = Object.keys(DEFAULT);
function encodeState() { return KEYS.map(k => typeof state[k] === 'boolean' ? (state[k] ? '1' : '0') : state[k]).join('.'); }
// 組み合わせの文字列 → 状態（不正な値は捨てる。戻り値 null＝読めない）
function parseCode(s) {
  const a = String(s).split('.');
  if (a.length !== KEYS.length) return null;
  const o = { ...DEFAULT };
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    if (typeof DEFAULT[k] === 'boolean') { if (a[i] !== '0' && a[i] !== '1') return null; o[k] = a[i] === '1'; }
    else { if (!OPTS[k].some(([v]) => v === a[i])) return null; o[k] = a[i]; }
  }
  return o;
}
function decodeState(s) { const o = parseCode(s); if (o) Object.assign(state, o); }

document.getElementById('reset').onclick = () => { Object.assign(state, DEFAULT); apply(); toast('既存に戻しました'); };

// ---------- お気に入り ----------
// 登録はこの端末のブラウザ（localStorage）に保存。共有は一覧まるごとを1本のリンク（#favs=…）にする。
// リンクに入るのは案の名前と組み合わせの記号だけ（個人情報は入らない）。受け取った側は見るだけで、自分の一覧は上書きしない。
const FAV_KEY = 'lumie_favs_v1', FAV_MAX = 30, NAME_MAX = 20;
const LBL = (k, v) => (OPTS[k].find(([x]) => x === v) || [, v])[1];
function summary(s) {
  const p = [];
  if (s.mFull !== 'EXIST') p.push(`外壁 全面${LBL('mFull', s.mFull)}`);
  else {
    if (s.mTile !== 'EXIST') p.push(`タイル部 ${LBL('mTile', s.mTile)}`);
    if (s.mRc !== 'EXIST') p.push(`RC部 ${LBL('mRc', s.mRc)}`);
  }
  if (s.caUp) p.push(`2〜4F ${LBL('ctUp', s.ctUp)} ${LBL('ccUp', s.ccUp)}`);
  if (s.ca1F) p.push(`1F ${LBL('ct1F', s.ct1F)} ${LBL('cc1F', s.cc1F)}`);
  if (s.sash !== 'EXIST') p.push(`サッシ ${LBL('sash', s.sash)}`);
  if (s.gb) p.push('ガラスブロック');
  if (s.wb) p.push(`ウィンドウボックス ${LBL('wbc', s.wbc)}`);
  return p.length ? p.join('・') : '既存のまま';
}
const cleanName = (n, i) => (String(n || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, NAME_MAX)) || `案${i + 1}`;
function loadFavs() {
  try {
    const a = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
    return Array.isArray(a) ? a.filter(f => f && parseCode(f.c)).slice(0, FAV_MAX).map((f, i) => ({ n: cleanName(f.n, i), c: f.c })) : [];
  } catch { return []; }
}
let favs = loadFavs();
const saveFavs = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch {} };

const $ = (id) => document.getElementById(id);
function favItem(f, i, mine) {
  const li = document.createElement('li');
  li.className = 'fav'; li.dataset.code = f.c;
  const head = document.createElement('div'); head.className = 'fh';
  const num = document.createElement('span'); num.className = 'no'; num.textContent = i + 1;
  let name;
  if (mine) {   // 名前はその場で書き換えられる
    name = document.createElement('input'); name.className = 'fn'; name.value = f.n; name.maxLength = NAME_MAX;
    name.setAttribute('aria-label', '案の名前');
    name.addEventListener('change', () => { f.n = cleanName(name.value, i); name.value = f.n; saveFavs(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
  } else { name = document.createElement('b'); name.className = 'fn'; name.textContent = f.n; }
  head.append(num, name);
  if (mine) {
    const del = document.createElement('button'); del.type = 'button'; del.className = 'icon sm'; del.title = '削除'; del.setAttribute('aria-label', `${f.n} を削除`);
    del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    del.onclick = () => { favs.splice(i, 1); saveFavs(); renderFavs(); toast('削除しました'); };
    head.append(del);
  }
  const sum = document.createElement('p'); sum.className = 'fs'; sum.textContent = summary(parseCode(f.c));
  const show = document.createElement('button'); show.type = 'button'; show.className = 'btn sm'; show.textContent = 'この案を表示';
  show.onclick = () => { Object.assign(state, parseCode(f.c)); apply(); };
  li.append(head, sum, show);
  return li;
}
function renderFavs() {
  const list = $('favList'); list.replaceChildren(...favs.map((f, i) => favItem(f, i, true)));
  $('favEmpty').hidden = favs.length > 0;
  $('favShareBox').hidden = favs.length === 0;
  $('favAdd').disabled = favs.length >= FAV_MAX;
  if (recv) {
    $('favRecvN').textContent = `（${recv.length}件）`;
    $('favRecvList').replaceChildren(...recv.map((f, i) => favItem(f, i, false)));
  }
  $('favRecv').hidden = !recv; $('favMine').hidden = !!recv;
  renderFavMark();
}
// いま表示している案に印。ツールバーの★は登録済みなら塗る
function renderFavMark() {
  const code = encodeState();
  for (const li of document.querySelectorAll('.fav')) li.classList.toggle('cur', li.dataset.code === code);
  const starred = favs.some(f => f.c === code);
  $('star').classList.toggle('on', starred);
  $('star').title = starred ? 'お気に入りに登録済み' : 'お気に入りに登録';
}
function addFav() {
  const c = encodeState();
  if (favs.some(f => f.c === c)) { toast('この組み合わせは登録済みです'); return; }
  if (favs.length >= FAV_MAX) { toast(`登録は${FAV_MAX}件までです`); return; }
  let n = favs.length; while (favs.some(f => f.n === `案${n + 1}`)) n++;
  favs.push({ n: `案${n + 1}`, c }); saveFavs(); renderFavs();
  toast(`お気に入りに登録しました（${favs.length}件）`);
}
$('favAdd').onclick = addFav;
$('star').onclick = () => { if (recv) closeRecv(); addFav(); };
$('favShare').onclick = async () => {
  const url = location.origin + location.pathname + '#favs=' + encodeURIComponent(JSON.stringify(favs.map(f => [f.n, f.c])));
  try { await navigator.clipboard.writeText(url); toast(`お気に入り${favs.length}件のリンクをコピーしました`); }
  catch { prompt('このリンクをコピーして送ってください', url); }
};
function closeRecv() { recv = null; renderFavs(); history.replaceState(null, '', '#' + encodeState()); }
$('favRecvClose').onclick = closeRecv;
function openTab(name) { document.querySelector(`.tab[data-tab="${name}"]`).click(); }

// 開いたときの # ：#favs=…（共有された一覧）か、組み合わせ1つ
{
  const h = location.hash.slice(1);
  if (h.startsWith('favs=')) {
    try {
      const a = JSON.parse(decodeURIComponent(h.slice(5)));
      if (Array.isArray(a)) recv = a.filter(x => Array.isArray(x) && parseCode(x[1])).slice(0, FAV_MAX).map((x, i) => ({ n: cleanName(x[0], i), c: x[1] }));
    } catch {}
    if (recv && recv.length) Object.assign(state, parseCode(recv[0].c));   // 1件目を表示
    else recv = null;
  } else if (h) decodeState(decodeURIComponent(h));
}
renderFavs();
if (recv) openTab('fav');
document.getElementById('shot').onclick = () => {
  draw(true);
  const a = document.createElement('a');
  a.href = renderer.domElement.toDataURL('image/png'); a.download = 'ルミークアン笹塚_外装案.png'; a.click();
  toast('画像を保存しました');
};
for (const b of document.querySelectorAll('#views button')) b.onclick = () => {
  for (const x of document.querySelectorAll('#views button')) x.classList.toggle('on', x === b);
  setView(b.dataset.view);
};
// 押している間だけ既存を表示
const cmp = document.getElementById('compare');
let held = null;
const cmpOn = (e) => { e.preventDefault(); if (held) return; held = { ...state }; Object.assign(state, DEFAULT); apply(true); cmp.classList.add('on'); };
const cmpOff = () => { if (!held) return; Object.assign(state, held); held = null; apply(true); cmp.classList.remove('on'); };
cmp.addEventListener('pointerdown', cmpOn);
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) cmp.addEventListener(ev, cmpOff);
cmp.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') cmpOn(e); });
cmp.addEventListener('keyup', cmpOff);
let toastT;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800);
}
const panel = document.getElementById('panel'), openBtn = document.getElementById('panelOpen');
// 「仕様を選ぶ」は画面下のツールバーの中。押すたびにパネルを開け閉めする
function setPanel(open) {
  panel.classList.toggle('closed', !open);
  openBtn.classList.toggle('on', open); openBtn.setAttribute('aria-expanded', open);
}
document.getElementById('panelClose').onclick = () => setPanel(false);
openBtn.onclick = () => setPanel(panel.classList.contains('closed'));
if (matchMedia('(max-width: 760px)').matches) setPanel(false);   // スマホは閉じた状態で始める（建物を先に見せる）

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});

// 動きがないときは描かない（ノートPC・スマホで重くしない）
controls.addEventListener('change', () => (dirty = true));
for (const el of document.querySelectorAll('#panel button, #panel input')) el.addEventListener('click', () => (dirty = true));
addEventListener('resize', () => (dirty = true));
// 陰影（AO）：入隅・庇の下・目地まわりを暗くする。動かしている間は省き、止まったら1回だけ AO 付きで描く
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 12 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
gtao.blendIntensity = 0.6;   // 陰影は控えめに
composer.addPass(gtao);
composer.addPass(new OutputPass());
addEventListener('resize', () => composer.setSize(innerWidth, innerHeight));
let settled = false;
function draw(ao) { gtao.enabled = ao; composer.render(); }
renderer.setAnimationLoop(() => {
  if (controls.update() || dirty) { draw(false); dirty = false; settled = false; }
  else if (!settled) { draw(true); settled = true; }
});

Promise.all([loadModel(), loadLeaves(), loadPcon()]).then(() => {
  apply(); dirty = true;
  document.getElementById('loading').classList.add('done');
}).catch(err => {
  document.getElementById('loading').textContent = '読み込みに失敗しました。ページを再読み込みしてください。';
  console.error(err);
});
