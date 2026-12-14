/* Taslak A v3 — sunum akışına göre 6 bölümlük hikâye + "Sen dene" aracı + çekmeceler.
   Bölümler: Bugün · Güneş · Rüzgâr · Nükleer · Önerimiz · Bedel. Kapanış: Sen dene.
   Tüm sayılar açılışta veriden hesaplanır (engine.js, panels.js). Vurgu rengi (cyan) yalnızca ince çizgi ve ana sayılarda. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const Sim = window.Sim, E = Sim.engine;
const BEST = { budgetMW: 10000, capMW: 2000, akkuyuUnits: 4, windShareBalanced: 0.7 };
const DENSE_LIMIT = 1000;   // kişi/km²: bu yoğunluğun üstündeki illere rüzgâr önerilmez (arazi kısıtı varsayımı)
let includeDense = false;  // kullanıcı "yoğun kentleri dahil et" ile açabilir
const UNIT_MW = 1200, BLOCK = 100;
const AUTO_MS = [9000, 9000, 9000, 9500, 10000, 9000];   // ~55 sn
const COS = Math.cos(39 * Math.PI / 180);
const proj = (lon, lat) => [(lon - 35) * COS, lat - 39];
const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = id => document.getElementById(id);
const fmtMW = mw => mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const RAMP = ['#3a2a1e', '#553a26', '#7a5230', '#a3733f', '#c99c5e', '#e8c98f'].map(c => new THREE.Color(c));
const ramp = t => { t = Math.max(0, Math.min(1, t)); const f = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(f)); return RAMP[i].clone().lerp(RAMP[i + 1], f - i); };
const HIT = new THREE.Color('#5fe9f2'), GOLD = new THREE.Color('#e9cf9c'), DIM = new THREE.Color('#4e3622'), BLACK = new THREE.Color(0), EDGE = new THREE.Color('#d8b98c');
const SOLAR_C = new THREE.Color('#cfa86a'), WIND_C = new THREE.Color('#8fb8b4');

/* ---------- Sahne ---------- */
const canvas = $('scene');
function webglOk() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return false; } }
if (!webglOk()) {
  $('loader').innerHTML = '<div class="nogl"><b>Bu bilgisayarda 3B harita açılamadı (WebGL yok).</b><br>Aynı veri ve hesaplarla çalışan klasik görünümü kullan:<br><a href="' + (window.KLASIK_URL || '../../klasik/') + '">Klasik görünümü aç →</a></div>';
  throw new Error('WebGL yok');
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a0a0b'); scene.fog = new THREE.Fog('#0a0a0b', 24, 50);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 6, maxDistance: 32, maxPolarAngle: 1.2, rotateSpeed: 0.45 });
scene.add(new THREE.AmbientLight('#ffffff', 0.25));
const key = new THREE.DirectionalLight('#ffe2c2', 1.6); key.position.set(-6, 14, 9); scene.add(key);
const fill = new THREE.DirectionalLight('#9fdfe6', 0.25); fill.position.set(9, 5, -12); scene.add(fill);
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: '#0c0c0d', roughness: 1, envMapIntensity: 0 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
const map = new THREE.Group(); map.rotation.x = -Math.PI / 2; scene.add(map);
const P = {}; const meshes = [];

function decimate(ring, eps) {
  const out = [ring[0]];
  for (let i = 1; i < ring.length; i++) { const a = out[out.length - 1], b = ring[i]; if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > eps) out.push(b); }
  return out.length >= 4 ? out : ring;
}
function buildMap(geo, provinces) {
  let minX = 1e9, maxX = -1e9;
  geo.features.forEach(f => {
    const plaka = f.properties.plaka || parseInt(String(f.properties.shapeISO).slice(3), 10);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const shapes = [], group = new THREE.Group();
    const lineMat = new THREE.LineBasicMaterial({ color: EDGE.clone(), transparent: true, opacity: 0.45 });
    polys.forEach(poly => {
      const outer = decimate(poly[0], 0.022).map(c => new THREE.Vector2(...proj(c[0], c[1])));
      const shape = new THREE.Shape(outer);
      poly.slice(1).forEach(h => shape.holes.push(new THREE.Path(decimate(h, 0.022).map(c => new THREE.Vector2(...proj(c[0], c[1]))))));
      shapes.push(shape);
      group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outer.map(v => new THREE.Vector3(v.x, v.y, 1.003))), lineMat));
    });
    const mat = new THREE.MeshPhysicalMaterial({ color: DIM.clone(), roughness: 0.5, clearcoat: 0.55, clearcoatRoughness: 0.35, envMapIntensity: 0.22, emissive: BLACK.clone(), transparent: true });
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false }), mat);
    mesh.add(group); mesh.userData.plaka = plaka; mesh.scale.z = 0.02;
    map.add(mesh); meshes.push(mesh);
    const pr = provinces[plaka - 1] || {};
    const [x, y] = proj(pr.lon || 35, pr.lat || 39);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    P[plaka] = { mesh, lineMat, x, y, delay: 0, pulse: false, cur: { h: 0.02, lift: 0, op: 1 }, tgt: { h: 0.06, lift: 0, color: DIM.clone(), emis: BLACK.clone(), line: EDGE.clone(), op: 1 } };
  });
  Object.values(P).forEach(p => { p.wave = (p.x - minX) / (maxX - minX); });
}
let pillar = null; const pillarH = { cur: 0, tgt: 0 };
function buildPillar(site) {
  const [x, y] = proj(site.lon, site.lat);
  const g = new THREE.CylinderGeometry(0.09, 0.09, 1, 40); g.translate(0, 0.5, 0);
  pillar = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: HIT, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.92, emissive: HIT, emissiveIntensity: 0.9, envMapIntensity: 0.6 }));
  pillar.position.set(x, 0, -y); pillar.scale.y = 0.001; pillar.userData.pillar = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 8, 56), new THREE.MeshBasicMaterial({ color: HIT }));
  ring.rotation.x = Math.PI / 2; scene.add(ring); pillar.userData.ring = ring;
  const foot = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 48), new THREE.MeshBasicMaterial({ color: HIT, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  foot.rotation.x = -Math.PI / 2; foot.position.set(x, 0.09, -y); scene.add(foot);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.36, 48), new THREE.MeshBasicMaterial({ color: HIT, transparent: true, opacity: 0.18, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(x, 0.085, -y); scene.add(glow);
  pillar.userData.foot = foot; pillar.userData.glow = glow;
  scene.add(pillar);
}

/* Diğer nükleer sahalar (Sinop, İğneada): taban halkası her zaman görünür, ünite eklenince sütun yükselir */
const EXTRA = []; let showCandidates = false;   // { id, site, mesh, base, h: {cur, tgt}, max, assumed }
function buildExtraSites() {
  (D.nuclearSites || []).filter(s => s.kind === 'nuclear' && s.id !== 'akkuyu').forEach(site => {
    const [x, y] = proj(site.lon, site.lat);
    const g = new THREE.CylinderGeometry(0.08, 0.08, 1, 32); g.translate(0, 0.5, 0);
    const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: '#f3ece2', roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.7, emissive: '#e9cf9c', emissiveIntensity: 0.25 }));
    mesh.position.set(x, 0, -y); mesh.scale.y = 0.001; mesh.userData.site = site.id; scene.add(mesh);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 40), new THREE.MeshBasicMaterial({ color: '#e9cf9c', transparent: true, opacity: 0.55 }));
    base.position.set(x, 0.09, -y); base.userData.site = site.id; scene.add(base);
    const unit = site.unit_mw || UNIT_MW, assumed = !site.unit_mw;
    const max = site.units || (site.mw ? Math.round(site.mw / unit) : 4);
    EXTRA.push({ id: site.id, site, mesh, base, x, z: -y, h: { cur: 0, tgt: 0 }, max, unit, assumed });
  });
}
const siteName = e => String(e.site.name || e.id).replace(/ Nükleer Güç Santrali$/, '');
const extraMW = () => EXTRA.reduce((t, e) => t + (play.extra[e.id] || 0) * e.unit, 0);
const playNucMW = () => play.units * UNIT_MW + extraMW();
function extraLabels() {
  return EXTRA.filter(e => play.extra[e.id]).map(e => ({ x: e.x, z: e.z, yw: () => e.h.cur + 0.1, html: esc(siteName(e)) + '<b>' + play.extra[e.id] + ' ünite' + (e.assumed ? ' (varsayım)' : '') + '</b>' }));
}

/* ---------- Animasyon ---------- */
function setTargets(fn, wave = true) {
  const now = performance.now();
  Object.entries(P).forEach(([k, p]) => {
    const t = fn(+k, p); p.pulse = !!t.pulse; delete t.pulse;
    if (!t.line) t.line = EDGE.clone(); if (t.op == null) t.op = 1; if (!t.emis) t.emis = BLACK.clone();
    Object.assign(p.tgt, t); p.delay = wave ? now + p.wave * 600 : now;
  });
}
let camAnim = null;
function moveCamera(pos, target, ms = 1500) { camAnim = { t0: performance.now(), ms, p0: camera.position.clone(), p1: new THREE.Vector3(...pos), q0: controls.target.clone(), q1: new THREE.Vector3(...target) }; }
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* Ok çizgili etiketler */
const labelsEl = $('labels');
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;overflow:visible'); labelsEl.appendChild(svg);
let labels = [];
function setLabels(list) {
  labels.forEach(l => { l.el.remove(); l.line.remove(); l.dot.remove(); });
  labels = list.map(l => {
    const el = document.createElement('div'); el.className = 'lbl ' + (l.cls || ''); el.innerHTML = l.html; labelsEl.appendChild(el);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.setAttribute('fill', 'none'); line.setAttribute('stroke', l.cls === 'sun' ? 'rgba(214,169,101,.75)' : 'rgba(95,233,242,.7)'); line.setAttribute('stroke-width', '1');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.setAttribute('r', '2.5'); dot.setAttribute('fill', l.cls === 'sun' ? '#d6a965' : '#5fe9f2');
    svg.appendChild(line); svg.appendChild(dot);
    return Object.assign({}, l, { el, line, dot });
  });
}
const v3 = new THREE.Vector3();
function updateLabels() {
  const w = innerWidth, h = innerHeight, placed = [];
  labels.map(l => {
    if (l.plaka) { const p = P[l.plaka]; v3.set(p.x, p.cur.lift + p.cur.h, -p.y); } else v3.set(l.x, l.yw(), l.z);
    v3.project(camera);
    return { l, ax: (v3.x + 1) / 2 * w, ay: (1 - v3.y) / 2 * h, vis: v3.z < 1 };
  }).sort((a, b) => a.ay - b.ay).forEach(it => {
    const { l } = it;
    if (!it.vis) { l.el.style.display = 'none'; l.line.setAttribute('points', ''); l.dot.setAttribute('r', '0'); return; }
    l.el.style.display = '';
    const bw = l.el.offsetWidth || 120, bh = l.el.offsetHeight || 22, side = it.ax > w * 0.6 ? -1 : 1, bx = it.ax + side * 44;
    let by = it.ay - 56;
    for (let k = 0; k < 14; k++) {
      const r = side > 0 ? [bx, by - bh, bx + bw, by] : [bx - bw, by - bh, bx, by];
      if (!placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) { placed.push(r); break; }
      by -= bh + 6;
    }
    l.el.style.left = (side > 0 ? bx : bx - bw) + 'px'; l.el.style.top = (by - bh) + 'px';
    const ey = by - bh / 2;
    l.line.setAttribute('points', `${it.ax},${it.ay} ${it.ax + side * 18},${ey} ${bx},${ey}`);
    l.dot.setAttribute('cx', it.ax); l.dot.setAttribute('cy', it.ay); l.dot.setAttribute('r', '2.5');
  });
}
let hovered = null;
const tmpC = new THREE.Color(), PULSE = new THREE.Color('#2b1c0f'), HOVER = new THREE.Color('#20160e');
function frame(now) {
  requestAnimationFrame(frame);
  if (camAnim) { const t = Math.min(1, (now - camAnim.t0) / camAnim.ms), e = ease(t); camera.position.lerpVectors(camAnim.p0, camAnim.p1, e); controls.target.lerpVectors(camAnim.q0, camAnim.q1, e); if (t >= 1) camAnim = null; }
  const k = 0.07, pulse = 0.5 + 0.5 * Math.sin(now / 1100);
  Object.values(P).forEach(p => {
    if (now < p.delay) return;
    p.cur.h += (p.tgt.h - p.cur.h) * k; p.cur.lift += (p.tgt.lift - p.cur.lift) * k; p.cur.op += (p.tgt.op - p.cur.op) * k;
    const m = p.mesh; m.scale.z = Math.max(0.02, p.cur.h); m.position.z = p.cur.lift;
    m.material.color.lerp(p.tgt.color, k); m.material.opacity = p.cur.op; m.material.depthWrite = p.cur.op > 0.95;
    tmpC.copy(p.tgt.emis);
    if (p.pulse) tmpC.add(PULSE.clone().multiplyScalar(pulse));
    if (p.mesh === hovered) tmpC.add(HOVER);
    m.material.emissive.lerp(tmpC, 0.2);
    p.lineMat.color.lerp(p.pulse ? tmpC.copy(HIT).multiplyScalar(0.3 + 0.6 * pulse) : p.tgt.line, 0.2);
  });
  if (pillar) {
    pillarH.cur += (pillarH.tgt - pillarH.cur) * 0.06; pillar.scale.y = Math.max(0.001, pillarH.cur);
    pillar.userData.ring.position.set(pillar.position.x, pillarH.cur + 0.02, pillar.position.z); pillar.userData.ring.visible = pillarH.cur > 0.05;
    const on = pillarH.cur > 0.05, pulse2 = 0.55 + 0.45 * Math.sin(now / 700);
    pillar.userData.foot.visible = on; pillar.userData.glow.visible = on; pillar.userData.glow.material.opacity = 0.08 + 0.08 * pulse2;
  }
  EXTRA.forEach(e => { e.h.cur += (e.h.tgt - e.h.cur) * 0.06; e.mesh.scale.y = Math.max(0.001, e.h.cur); e.base.visible = mode === 'play' || showCandidates || e.h.cur > 0.05; e.base.material.opacity = mode === 'play' ? 0.55 : 0.3; });
  controls.update(); renderer.render(scene, camera); updateLabels();
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', () => { resize(); if (D) moveCamera(...CAM.home(), 600); });
const narrow = () => innerWidth < 1000;
const CAM = {
  home: () => narrow() ? [[0.4, 25, 21], [0.4, 0, 5.5]] : [[0.2, 14, 16], [0.2, 0, 1.4]],
  west: () => narrow() ? [[-4, 17, 17], [-4.5, 0, 4.5]] : [[-4.8, 8.5, 10.5], [-4.8, 0, 0.6]],
  east: () => narrow() ? [[3, 17, 17], [3, 0, 4.5]] : [[3.2, 9, 11], [2.6, 0, 1.2]],
  south: () => narrow() ? [[-1.1, 16, 15], [-1.1, 0, 4.2]] : [[-1.5, 11.5, 12.5], [-1.3, 0, 1.4]],
  focus: pk => { const p = P[pk]; return [[p.x, 5.5, -p.y + 6.5], [p.x, 0, -p.y]]; }
};

/* ---------- Veri ---------- */
let D, R0, margS, margW, Rn, recs = null, recsPromise, costs = null, penergy = null, penergyMeta = null, gasShare = 0, totalCO2 = 0, lens = null, density = [], perMWh = null;
const RAD = Math.PI / 180;
function ringArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const p1 = r[i], p2 = r[(i + 1) % r.length]; a += (p2[0] - p1[0]) * RAD * (2 + Math.sin(p1[1] * RAD) + Math.sin(p2[1] * RAD)); } return Math.abs(a * 6371.0088 * 6371.0088 / 2); }
function computeDensity() {
  density = new Array(81).fill(null);
  D.geojson.features.forEach(f => {
    const pk = f.properties.plaka || parseInt(String(f.properties.shapeISO).slice(3), 10);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const km2 = polys.reduce((t, p) => t + ringArea(p[0]) - p.slice(1).reduce((u, h) => u + ringArea(h), 0), 0);
    const pop = (D.provinces[pk - 1] || {}).nufus;
    density[pk - 1] = pop && km2 ? pop / km2 : null;
  });
}
const denseList = () => density.map((d, i) => d != null && d > DENSE_LIMIT ? i + 1 : 0).filter(Boolean);
const noWind = () => includeDense ? [] : denseList();
const unverified = pk => density[pk - 1] != null && density[pk - 1] > DENSE_LIMIT;
const norm = arr => { let a = Infinity, b = -Infinity; arr.forEach(v => { if (v == null || isNaN(v)) return; a = Math.min(a, v); b = Math.max(b, v); }); return v => (v - a) / (b - a || 1); };
const top = (arr, n) => Array.from(arr).map((v, i) => ({ plaka: i + 1, v })).sort((x, y) => y.v - x.v).slice(0, n);
const il = pk => (D.provinces[pk - 1] || {}).il || ('İl ' + pk);
const relief = t => 0.06 + 0.62 * Math.sqrt(Math.max(0, t));
const nucMW = () => BEST.akkuyuUnits * UNIT_MW;
function computePerMWh() {
  const nuc = D.nuclear && D.nuclear.tco2_per_mw_year > 0 && D.nuclear.mwh_per_mw_year > 0 ? D.nuclear.tco2_per_mw_year / D.nuclear.mwh_per_mw_year : Rn.avoided_t / Rn.added_mwh;
  const ratio = (m, k) => m.map((v, i) => { const cf = E.annualCF(i + 1, k); return cf > 0 ? v / (cf * 8760) : null; });
  const rw = ratio(margW, 'wind'), rs = ratio(margS, 'solar');
  const top15 = top(margW, 15).map(t => rw[t.plaka - 1]).filter(v => v != null);
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  perMWh = { nuc, wind: avg(top15), solar: avg(rs.filter(v => v != null)) };
}
let metrics = null;
const nucPerMW = () => (D.nuclear && D.nuclear.tco2_per_mw_year > 0) ? D.nuclear.tco2_per_mw_year : Rn.avoided_t / Rn.nuclear_mw;
function gasText() {
  const sh = metrics && metrics.marginal_shares_2023 && metrics.marginal_shares_2023.tum && metrics.marginal_shares_2023.tum.shares;
  const g = sh && sh.natural_gas;
  if (!g) return `Talep artıp azaldıkça en çok doğal gaz santralleri açılıp kısılıyor: modelimizde payı %${nf0.format(gasShare * 100)}.`;
  const alt = metrics.marginal_shares_2023_alt_empirical || {}, a = [g.empirical];
  ['daily_mean_diffs', 'anomaly_from_month_hour_mean'].forEach(k => { if (alt[k] && alt[k].natural_gas != null) a.push(alt[k].natural_gas); });
  return `Talep artıp azaldıkça en çok doğal gaz santralleri açılıp kısılıyor: modelimizde payı %${nf0.format(g.model_normalized * 100)}, gerçek veride %${nf0.format(Math.min(...a) * 100)}–${nf0.format(Math.max(...a) * 100)}.`;
}
function windNote() { const c = D.profiles && D.profiles.meta && D.profiles.meta.wind_calibration; return c && c.label_tr ? c.label_tr : 'Rüzgâr: ERA5 yeniden analiz verisi; iller arası sıralama içindir, saha ölçümü değildir.'; }
function windR() { const c = D.profiles && D.profiles.meta && D.profiles.meta.wind_calibration; return c && c.validation ? c.validation.daily_r_calibrated : null; }
const akkuyu = () => (D.nuclearSites || []).find(s => s.id === 'akkuyu') || { lon: 33.54, lat: 36.14 };
function akkuyuLabel(txt) { const s = akkuyu(); const [x, y] = proj(s.lon, s.lat); return { x, z: -y, yw: () => 0.09, html: 'Akkuyu (Mersin)<b>' + txt + '</b>' }; }
function placementLabels(a) {
  return Object.keys(a).map(k => ({ k: +k, v: a[k].solar + a[k].wind })).sort((x, y) => y.v - x.v).map(r => {
    const x = a[r.k], parts = [];
    if (x.wind) parts.push(fmtMW(x.wind) + ' rüzgâr'); if (x.solar) parts.push(fmtMW(x.solar) + ' güneş');
    return { plaka: r.k, cls: x.wind >= x.solar ? '' : 'sun', html: il(r.k) + '<b>' + parts.join(' + ') + '</b>' };
  });
}
function placementTargets(a) {
  return pk => {
    const x = a[pk];
    if (!x || x.solar + x.wind <= 0) return { h: 0.05, color: DIM.clone() };
    return { h: 0.12 + 0.24 * Math.sqrt((x.solar + x.wind) / 1000), lift: 0.2, color: (x.wind >= x.solar ? GOLD : SOLAR_C).clone(), emis: GOLD.clone().multiplyScalar(0.12), line: HIT.clone(), op: 0.8 };
  };
}

/* ---------- Harita katmanları (yeni katman: LAYERS'a bir öğe ekle) ---------- */
const LAYERS = [
  { id: 'solar', label: 'Güneş', unit: 't CO₂ / MW · yıl', values: () => margS, ok: () => true },
  { id: 'wind', label: 'Rüzgâr', unit: 't CO₂ / MW · yıl', values: () => margW, ok: () => true },
  { id: 'best', label: 'En iyi teknoloji', unit: 't CO₂ / MW · yıl (en iyisi)', values: () => margS.map((s, i) => Math.max(s, margW[i])), ok: () => true, color: pk => margW[pk - 1] >= margS[pk - 1] ? WIND_C : SOLAR_C },
  { id: 'pop', label: 'Nüfus', unit: 'kişi', values: () => D.provinces.map(p => p.nufus), ok: () => D.provinces.every(p => p.nufus > 0) },
  { id: 'cons', label: 'Tüketim', unit: 'MWh / yıl', values: () => penergy.map(p => p && p.consumption_mwh), ok: () => penergy && penergy.some(p => p && p.consumption_mwh != null) },
  { id: 'percap', label: 'Kişi başı tüketim', unit: 'kWh / kişi', values: () => penergy.map(p => p && p.per_capita_kwh), ok: () => penergy && penergy.some(p => p && p.per_capita_kwh != null) },
  { id: 'gap', label: 'Tüketim − üretim', unit: 'GWh / yıl (+ açık, − fazla)', diverging: true, values: () => penergy.map(p => p && p.consumption_minus_generation_mwh != null ? p.consumption_minus_generation_mwh / 1000 : null), ok: () => penergy && penergy.some(p => p && p.consumption_minus_generation_mwh != null) },
  { id: 'unlic', label: 'Lisanssız yenilenebilir kurulu güç', unit: 'MW (yalnız lisanssız santraller)', values: () => penergy.map(p => p && p.unlicensed_renewable_capacity_mw != null ? p.unlicensed_renewable_capacity_mw : null), ok: () => penergy && penergy.some(p => p && p.unlicensed_renewable_capacity_mw != null) },
  { id: 'ct23', noteText: 'Climate TRACE tahmini, resmî envanter değil. İlde bulunan santrallerin 2023 doğrudan CO₂’si; ilin tükettiği elektriğin emisyonu değil. Atıf: Climate TRACE (CC BY 4.0).', dec: 1, label: 'İlde elektrik üretiminin CO₂’si, 2023 (Climate TRACE)', unit: 'Mt CO₂ · 2023 · doğrudan', values: () => penergy.map(p => p && p.ct_power_co2_mt_2023 != null ? p.ct_power_co2_mt_2023 : null), ok: () => penergy && penergy.some(p => p && p.ct_power_co2_mt_2023 != null) },
  { id: 'renew', special: pk => !!(penergy && penergy[pk - 1] && penergy[pk - 1].fossil_generation_twh_ct_2025 === 0), specialLabel: 'kayıtlı büyük fosil santral yok', noteText: 'İki kaynaktan türetilmiş tahmin (EPDK il üretimi ve Climate TRACE fosil üretimi). İlde üretilen elektriğin payı, tüketilenin değil; elektrik ulusal şebekede dolaşır.', label: 'İlde üretilen elektriğin fosil dışı payı (tahmin, 2025)', unit: '% · 2025 · tahmin', fixed: [0, 100], values: () => penergy.map(p => p && p.renewable_share_of_generation_2025_est != null && p.fossil_generation_twh_ct_2025 !== 0 ? Math.min(99, Math.round(p.renewable_share_of_generation_2025_est * 100)) : null), ok: () => penergy && penergy.some(p => p && p.renewable_share_of_generation_2025_est != null), notes: /^renewable_share_of_generation|^Yenilenebilir payı/ },
  { id: 'ctall', noteText: 'Climate TRACE tahmini, resmî envanter değil. 2025, tüm sektörler, CO₂e (20 yıl): bizim modelin CO₂ sayılarıyla toplanmaz, kıyaslanmaz. Ormancılık negatif olabilir. Atıf: Climate TRACE (CC BY 4.0).', dec: 1, label: 'İlin toplam emisyonu, tüm sektörler (Climate TRACE)', unit: 'Mt CO₂e (20 yıl) · 2025', values: () => penergy.map(p => p && p.ct_all_sectors_co2e20_mt_2025 != null ? p.ct_all_sectors_co2e20_mt_2025 : null), ok: () => penergy && penergy.some(p => p && p.ct_all_sectors_co2e20_mt_2025 != null) },
  { id: 'ct', noteText: 'Climate TRACE tahmini, resmî envanter değil. İlde bulunan fosil santrallerin 2025 emisyonu, CO₂e (20 yıl); ilin tükettiği elektriğin emisyonu değil. Atıf: Climate TRACE (CC BY 4.0).', dec: 1, label: 'İldeki fosil santrallerin emisyonu (Climate TRACE)', unit: 'Mt CO₂e (20 yıl) · 2025', values: () => penergy.map(p => p && p.ct_emissions_mtco2e20_plants_in_province != null ? p.ct_emissions_mtco2e20_plants_in_province : null), ok: () => penergy && penergy.some(p => p && p.ct_emissions_mtco2e20_plants_in_province != null) },
  { id: 'share', label: 'Yerel yenilenebilir / tüketim', unit: '%', note: true, values: () => penergy.map(p => p && p.renewable_generation_mwh != null && p.consumption_mwh ? p.renewable_generation_mwh / p.consumption_mwh * 100 : null), ok: () => penergy && penergy.some(p => p && p.renewable_generation_mwh != null && p.consumption_mwh) }
];
const GRID_NOTE = 'Elektrik ulusal şebekede dolaşır; bir ilin tükettiği elektrik o ilde üretilenle sınırlı değildir. Bu oran yerel üretimin tüketime oranıdır, ilin “temizliği” değildir.';
let layerOverride = null;
const LAYER_GROUPS = [['Potansiyel', ['solar', 'wind', 'best']], ['Tüketim ve üretim', ['cons', 'percap', 'gap', 'renew', 'unlic']], ['Emisyon', ['ct23', 'ctall', 'ct']], ['Diğer', ['pop', '']]];
let menuOpen = false;
function layerLabel(id) { const L = LAYERS.find(x => x.id === id); return id ? (L ? L.label : id) : 'Bölümün haritası'; }
function renderLayerButtons() {
  const cur = layerOverride || '';
  const groups = LAYER_GROUPS.map(([g, ids]) => {
    const items = ids.filter(id => id === '' || (LAYERS.find(x => x.id === id) || { ok: () => false }).ok());
    if (!items.length) return '';
    return `<div class="lm-group" role="presentation"><div class="lm-gh" role="presentation">${g}</div>` + items.map(id => {
      const L = LAYERS.find(x => x.id === id);
      return `<div class="lm-opt${id === cur ? ' on' : ''}" role="option" tabindex="-1" aria-selected="${id === cur}" data-layer="${id}"><span>${esc(layerLabel(id))}</span><small>${esc(L ? L.unit : 'bölüme göre değişir')}</small></div>`;
    }).join('') + '</div>';
  }).join('');
  $('layers').innerHTML = `<button type="button" id="layer-btn" class="lm-btn" aria-haspopup="listbox" aria-expanded="${menuOpen}" aria-controls="layer-pop"><span class="layers-k">Harita</span><span class="lm-cur">${esc(layerLabel(cur))}</span><span class="lm-chev" aria-hidden="true">▾</span></button>` +
    `<div id="layer-pop" class="lm-pop" role="listbox" aria-label="Harita renklendirme ölçütü"${menuOpen ? '' : ' hidden'}>${groups}</div>`;
}
function applyLayer(id) {
  const L = LAYERS.find(x => x.id === id); if (!L) return;
  layerOverride = id; renderLayerButtons();
  const vals = L.values(), n = L.fixed ? (v => (v - L.fixed[0]) / (L.fixed[1] - L.fixed[0])) : norm(vals);
  const addNow = mode === 'play' ? play.add : {};
  setTargets(pk => {
    const a = addNow[pk];
    if (a && a.solar + a.wind > 0) return placementTargets(addNow)(pk);
    const v = vals[pk - 1];
    if (L.special && L.special(pk)) return { h: 0.05, color: new THREE.Color('#4f6460') };
    if (v == null) return { h: 0.03, color: new THREE.Color('#2a2622'), op: 0.55 };
    if (L.diverging) { const m = Math.max(...vals.filter(x => x != null).map(Math.abs)) || 1, q = Math.min(1, Math.abs(v) / m);
      return { h: 0.06 + 0.5 * Math.sqrt(q), color: (v >= 0 ? ramp(0.35 + 0.65 * q) : new THREE.Color('#2a3b3a').lerp(new THREE.Color('#8fb8b4'), q)) }; }
    const t = n(v);
    return { h: relief(t) * 0.8, color: L.color ? L.color(pk).clone().multiplyScalar(0.45 + 0.55 * t) : ramp(t) };
  });
  const t5 = L.diverging ? top(vals.map(v => v == null ? -Infinity : Math.abs(v)), 6).map(t => ({ plaka: t.plaka, v: vals[t.plaka - 1] })) : top(vals.map(v => v == null ? -Infinity : v), 5);
  const vs = vals.filter(v => v != null);
  sideCard(L.label, rampLegend(fmtVal(L.fixed ? L.fixed[0] : Math.min(...vs), L), fmtVal(L.fixed ? L.fixed[1] : Math.max(...vs), L), L.unit) + (L.special && vals.some((v, i) => L.special(i + 1)) ? '<div class="row"><i class="sw" style="background:#4f6460"></i><span>' + L.specialLabel + '</span></div>' : '') + (vals.some((v, i) => v == null && !(L.special && L.special(i + 1))) ? '<div class="row"><i class="sw" style="background:#2a2622"></i><span>veri yok</span></div>' : '') + (L.color ? '<div class="row"><i class="sw" style="background:#8fb8b4"></i><span>rüzgâr</span><i class="sw" style="background:#cfa86a"></i><span>güneş</span></div>' : '') +
    (L.diverging ? '<div class="row"><i class="sw" style="background:#cfa86a"></i><span>tüketim üretimden fazla</span><i class="sw" style="background:#8fb8b4"></i><span>üretim tüketimden fazla</span></div>' : ''),
    t5.map(t => ({ plaka: t.plaka, v: Math.abs(t.v), txt: (L.diverging && t.v < 0 ? '−' : '') + fmtVal(Math.abs(t.v), L) })),
    L.noteText ? L.noteText + (penergyMeta && penergyMeta.model_year_note_tr && L.id === 'renew' ? ' ' + penergyMeta.model_year_note_tr : '') : ['cons', 'percap', 'share', 'gap', 'unlic', 'ct', 'ct23', 'ctall', 'renew'].includes(L.id) && penergyMeta ? (L.notes ? [].concat(penergyMeta.note_tr || []).filter(n => L.notes.test(n)).map(n => n.replace(/^renewable_share_of_generation_2025_est:\s*/, 'Bu pay ')) : L.id === 'ct' || L.id === 'ct23' || L.id === 'ctall' ? [].concat(penergyMeta.note_tr || []).filter(n => /Climate TRACE|CO2e|BULUNAN|bulunan/.test(n) && !/^ct_power_co2|^renewable_share|^Yenilenebilir/.test(n)).map(n => n.replace(/^ct_\* alanları:\s*/, '').replace(/^ct_\* emisyonları/, 'Emisyonlar').replace(/^ct_emissions:\s*/, 'Emisyon: ').replace(/ct_generation_intensity/g, 'Üretim yoğunluğu')).concat(['Atıf: Climate TRACE (CC BY 4.0).']) : [penergyMeta.model_year_note_tr].concat(penergyMeta.note_tr || [])).filter(Boolean).join(' ') + (penergyMeta.source_tr && !['ct', 'ct23', 'ctall', 'renew'].includes(L.id) ? ' Kaynak: ' + penergyMeta.source_tr : '') : (L.note ? GRID_NOTE : (L.id === 'wind' ? windNote() : '')));
  setHint('');
}
const fmtVal = (v, L) => L.unit === '%' ? '%' + nf0.format(v) : (L.dec ? nf1.format(v) : nf0.format(v));

/* ---------- Sağ kart ---------- */
function sideCard(title, legendHTML, rows, note, hit) {
  $('sd-title').textContent = title; $('sd-legend').innerHTML = legendHTML || '';
  const max = rows && rows.length ? Math.max(...rows.map(r => r.v || 0)) || 1 : 1;
  $('sd-list').innerHTML = (rows || []).map((r, i) => {
    const attrs = r.go != null ? `data-go="${r.go}"` : (r.plaka ? `data-focus="${r.plaka}"` : '');
    const bar = r.bar === false ? '' : `<span class="bar${hit ? ' hit' : ''}" style="width:${Math.max(6, (r.v || 0) / max * 100)}%"></span>`;
    return `<button type="button" ${attrs}><span class="n">${r.n != null ? r.n : i + 1}</span><span>${esc(r.name || il(r.plaka))}</span><span class="v${hit ? ' hit' : ''}">${r.txt != null ? r.txt : nf0.format(r.v)}</span>${bar}</button>`;
  }).join('');
  $('sd-note').textContent = note || '';
}
const rampLegend = (lo, hi, what) => `<div>${what}</div><div class="bar"></div><div class="ends"><span>${lo}</span><span>${hi}</span></div><div class="row"><span>Yükseklik ve renk aynı şeyi gösterir · ile tıkla: yakınlaş</span></div>`;

/* ---------- Bölümler ---------- */
const ROUTE = ['Bugün', 'Güneş', 'Rüzgâr', 'Nükleer', 'Önerimiz', 'Bedel', 'Sen dene'];
let recPick = 'max';
const chapters = [
  { scenario: () => ({ add: {}, units: 0, kind: 'wind' }), enter() {
    { const n1 = norm(margS); setTargets(pk => ({ h: 0.05 + 0.08 * n1(margS[pk - 1]), color: ramp(0.2 + 0.55 * n1(margS[pk - 1])) })); }
    pillarH.tgt = 0; setLabels([]); moveCamera(...CAM.home());
    sideCard('Haritada', rampLegend(nf0.format(Math.min(...margS)), nf0.format(Math.max(...margS)), '1 MW güneşin yılda önlediği CO₂ (t)'), [], 'Karbon yoğunluğu: üretilen her kWh elektrik başına salınan CO₂.');
    return { kicker: 'Bugün', title: 'Bir sonraki temiz santrali nereye, hangi türde kurmalı?', value: nf0.format(R0.intensity_before), unit: 'g CO₂ / kWh · 2023 ortalaması',
      text: gasText(),
      foot: '', hint: '→ ya da Devam ile ilerle' };
  } },
  { scenario: () => ({ add: {}, units: 0, kind: 'solar' }), enter() {
    const n = norm(margS); layerOverride = null;
    setTargets(pk => ({ h: relief(n(margS[pk - 1])), color: ramp(n(margS[pk - 1])) }));
    pillarH.tgt = 0; moveCamera(...CAM.east());
    const t5 = top(margS, 5);
    setLabels(t5.slice(0, 3).map(t => ({ plaka: t.plaka, cls: 'sun', html: il(t.plaka) + '<b>' + nf0.format(t.v) + '</b>' })));
    sideCard('Güneş: 1 MW yılda kaç ton CO₂ önler?', rampLegend(nf0.format(Math.min(...margS)), nf0.format(t5[0].v), 't CO₂ / MW · yıl'), t5, '');
    return { kicker: 'Güneş', title: 'Güneş: ' + t5.slice(0, 3).map(t => il(t.plaka)).join(', ') + ' öne çıkıyor', value: nf0.format(t5[4].v) + '–' + nf0.format(t5[0].v), unit: 't CO₂ / MW · yıl · en iyi 5 il',
      text: 'Güneşte iller arasındaki fark, ilin aldığı güneşten gelir.', foot: '', hint: '' };
  } },
  { scenario: () => ({ add: {}, units: 0, kind: 'wind' }), enter() {
    const n = norm(margW); layerOverride = null;
    setTargets(pk => ({ h: relief(n(margW[pk - 1])), color: ramp(n(margW[pk - 1])) }));
    pillarH.tgt = 0; moveCamera(...CAM.west());
    const t5 = top(margW, 5), r = windR(), v5 = top(margW.map((v, i) => unverified(i + 1) ? -1 : v), 5);
    setLabels(t5.slice(0, 3).map(t => ({ plaka: t.plaka, html: il(t.plaka) + '<b>' + nf0.format(t.v) + '</b>' + (unverified(t.plaka) ? ' <i class="warn">doğrulanmadı</i>' : '') })));
    sideCard('Rüzgâr: 1 MW yılda kaç ton CO₂ önler?', rampLegend(nf0.format(Math.min(...margW)), nf0.format(t5[0].v), 't CO₂ / MW · yıl'),
      t5.map(t => Object.assign({}, t, { name: il(t.plaka) + (unverified(t.plaka) ? ' · doğrulanmadı' : '') })),
      'Rüzgâr değerleri tahmindir, saha ölçümü değil.' + (denseList().length ? ' İstanbul: doğrulanmadı.' : ''));
    return { kicker: 'Rüzgâr', title: 'Rüzgâr: ' + v5.slice(0, 3).map(t => il(t.plaka)).join(', ') + ' öne çıkıyor', value: nf0.format(v5[4].v) + '–' + nf0.format(v5[0].v), unit: 't CO₂ / MW · yıl · en iyi 5 il',
      text: `En iyi rüzgâr ilindeki 1 MW, en iyi güneş ilindekinin ${nf1.format(v5[0].v / top(margS, 1)[0].v)} katı CO₂ önlüyor.`,
      foot: r != null ? `Rüzgâr hesabımız 2023’ün gerçek üretimiyle örtüşüyor (günlük korelasyon ${nf2.format(r)}).` : '', hint: '' };
  } },
  { scenario: () => ({ add: {}, units: BEST.akkuyuUnits, kind: 'wind' }), enter() {
    const co2 = penergy ? penergy.map(p => p && p.ct_power_co2_mt_2023 != null ? p.ct_power_co2_mt_2023 : null) : null;
    const cmax = co2 ? Math.max(...co2.filter(v => v != null)) : 0;
    setTargets(pk => { const v = co2 && co2[pk - 1]; return v ? { h: 0.05 + 0.12 * Math.sqrt(v / cmax), color: new THREE.Color('#4e3622').lerp(new THREE.Color('#9a6b45'), Math.sqrt(v / cmax)) } : { h: 0.05, color: DIM.clone() }; });
    showCandidates = true;
    pillarH.tgt = 1.1; setLabels([akkuyuLabel(fmtMW(Rn.nuclear_mw) + ' nükleer')].concat(EXTRA.map(e => ({ x: e.x, z: e.z, yw: () => 0.09, cls: 'cand', html: esc(siteName(e)) + '<b>aday saha</b>' })))); moveCamera(...CAM.south());
    sideCard('Akkuyu', `<div class="row"><i class="sw" style="background:#f3ece2"></i><span>Sütun yüksekliği = kurulu güç</span></div>`,
      [{ name: 'Kurulu güç', txt: fmtMW(Rn.nuclear_mw) }, { name: 'Kapasite faktörü', txt: '%' + nf0.format(E.nuclearCF() * 100) },
       { name: '1 MW’ın önlediği CO₂', txt: nf0.format(nucPerMW()) + ' t/yıl' }, { name: '4 ünite birlikteyken, MW başına', txt: nf0.format(Rn.avoided_t / Rn.nuclear_mw) + ' t/yıl' },
       { name: 'Yıllık üretim', txt: nf1.format(Rn.added_mwh / 1e6) + ' TWh' }, { name: 'Üretim fazlası (şebekenin kullanamadığı temiz elektrik)', txt: nf0.format(Rn.surplus_mwh / 1000) + ' GWh' }].map(r => Object.assign(r, { bar: false })),
      '');
    $('sd-legend').innerHTML += mwhCard() + (penergy ? '<p class="side-note">Renk: illerdeki fosil santrallerin 2023 CO₂’si (Climate TRACE tahmini). Akkuyu ulusal şebekeye bağlanır; hangi santralin kısılacağını model saat saat tahmin eder.</p>' : '');
    return { kicker: 'Nükleer', title: 'Akkuyu: 4 ünite, her saat aynı güç', value: nf1.format(Rn.avoided_mt), unit: 'Mt CO₂ / yıl', hit: true,
      text: `1 MW nükleer yılda ${nf0.format(nucPerMW())} t CO₂ önler; gece de, rüzgârsız günde de çalışır.`,
      foot: lens ? `1 milyar dolar ile yılda: rüzgâr ${nf2.format(lens.windY)} Mt, nükleer ${nf2.format(lens.nucY)} Mt. Ömür boyu: nükleer ${nf1.format(lens.nucL)} Mt, rüzgâr ${nf1.format(lens.windL)} Mt. Rüzgâr en iyi 5 il ortalaması; yalnız yatırım maliyeti (varsayım).` : '',
      hint: '' };
  } },
  { scenario: () => ({ add: recs ? JSON.parse(JSON.stringify(recs[recPick].add)) : {}, units: BEST.akkuyuUnits, kind: 'wind' }), enter() {
    if (!recs) { recsPromise.then(() => { if (chapter === 4 && mode === 'story') show(4); }); sideCard('Hesaplanıyor', '', [], ''); return { kicker: 'Önerimiz', title: 'Önerimiz hesaplanıyor…', value: '…', unit: '', text: '8.760 saatlik şebekede 100 MW adımlarla en iyi il ve teknoloji aranıyor.', foot: '', hint: 'Birkaç saniye…' }; }
    const r = recs[recPick];
    setTargets(placementTargets(r.add)); pillarH.tgt = 1.1; moveCamera(...CAM.home());
    setLabels(placementLabels(r.add).concat([akkuyuLabel(fmtMW(nucMW()) + ' nükleer')]));
    renderRecCards();
    const list = Object.keys(r.add).map(k => ({ plaka: +k, v: r.add[k].solar + r.add[k].wind, txt: fmtMW(r.add[k].solar + r.add[k].wind) + ' ' + (r.add[k].wind >= r.add[k].solar ? 'rüzgâr' : 'güneş') })).sort((x, y) => y.v - x.v);
    sideCard(recPick === 'max' ? 'En çok CO₂ için yerleşim' : 'Daha az üretim fazlası için yerleşim', `<div class="row"><i class="sw" style="background:#e9cf9c;outline:1px solid #5fe9f2"></i><span>Seçilen il</span><i class="sw" style="background:#f3ece2"></i><span>Akkuyu ${BEST.akkuyuUnits} ünite</span></div>`,
      list, `Varsayım: il başına en çok ${fmtMW(BEST.capMW)}; İstanbul’a rüzgâr önerilmez.`, true);
    return { kicker: 'Önerimiz', title: 'Amaca göre iki öneri', value: nf1.format(r.R.avoided_mt), unit: 'Mt CO₂ / yıl', hit: true,
      text: `İki önerinin ikisinde de Akkuyu 4 ünite ve ${fmtMW(BEST.budgetMW)} yeni güneş/rüzgâr var; fark, bütçenin hangi teknolojiye ve hangi illere gittiğinde. Seçili öneri 2023 elektrik kaynaklı CO₂’nin %${nf0.format(r.R.avoided_mt / totalCO2 * 100)} kadarını önler.`,
      foot: `Karbon yoğunluğu ${nf0.format(r.R.intensity_before)} → ${nf0.format(r.R.intensity_after)} g CO₂/kWh.`, hint: '' };
  } },
  { scenario: () => ({ add: recs ? JSON.parse(JSON.stringify(recs.balanced.add)) : {}, units: BEST.akkuyuUnits, kind: 'solar' }), enter() {
    if (!recs) { recsPromise.then(() => { if (chapter === 5 && mode === 'story') show(5); }); return { kicker: 'Bedel', title: 'Hesaplanıyor…', value: '…', unit: '', text: '', foot: '', hint: '' }; }
    const mx = recs.max, bl = recs.balanced;
    setTargets(placementTargets(bl.add)); pillarH.tgt = 1.1; moveCamera(...CAM.home());
    setLabels(placementLabels(bl.add));
    sideCard('Üretim fazlası: şebekenin alamadığı temiz elektrik', '<div>Yılda, GWh</div>',
      [{ name: 'Yalnız Akkuyu', v: Rn.surplus_mwh / 1000, txt: nf0.format(Rn.surplus_mwh / 1000) },
       { name: 'En çok CO₂ önerisi', v: mx.R.surplus_mwh / 1000, txt: nf0.format(mx.R.surplus_mwh / 1000) },
       { name: 'Daha az boşa giden', v: bl.R.surplus_mwh / 1000, txt: nf0.format(bl.R.surplus_mwh / 1000) }],
      'İletim hatları ve depolama modellenmedi.', true);
    return { kicker: 'Bedel', title: 'Bedel: boşa giden temiz elektrik', value: nf0.format(Rn.surplus_mwh / 1000) + ' → ' + nf0.format(mx.R.surplus_mwh / 1000), unit: 'GWh / yıl üretim fazlası', hit: true,
      text: `Bütçenin %${nf0.format((1 - BEST.windShareBalanced) * 100)} kadarı rüzgâr yerine güneşe giderse fazla ${nf0.format(bl.R.surplus_mwh / 1000)} GWh olur; önlenen CO₂ ${nf1.format(mx.R.avoided_mt)} → ${nf1.format(bl.R.avoided_mt)} Mt. Depolama ve esneklik şart.`,
      foot: '', next: 'Sen dene →', hint: '' };
  } }
];
function denseNote() {
  const l = denseList(); if (!l.length) return '';
  return `Varsayım: nüfus yoğunluğu ${nf0.format(DENSE_LIMIT)} kişi/km² üstündeki illere (${l.map(il).join(', ')}) rüzgâr önerilmez (arazi kısıtı)` + (includeDense ? '; şu an kapalı.' : '.');
}
function mwhCard() {
  if (!perMWh) return '';
  return `<div class="mwh"><div class="mwh-t">Üretilen her MWh neredeyse aynı karbonu önlüyor <span class="tag">model tahmini</span></div>` +
    `<div class="mwh-row"><span>Nükleer</span><b>${nf2.format(perMWh.nuc)}</b></div><div class="mwh-row"><span>Rüzgâr (en iyi 15 il)</span><b>${nf2.format(perMWh.wind)}</b></div><div class="mwh-row"><span>Güneş (81 il ort.)</span><b>${nf2.format(perMWh.solar)}</b></div>` +
    `<div class="mwh-s">t CO₂ / MWh. Farkı, santralin yılda kaç saat çalıştığı yaratıyor.</div></div>`;
}
function renderRecCards() {
  if (!recs) return;
  const card = (id, title, r, sub, why) => `<button type="button" class="rec ${recPick === id ? 'on' : ''}" data-rec="${id}"><span class="rec-t">${title}</span><strong>${nf1.format(r.R.avoided_mt)} Mt</strong><span class="rec-s">${sub}</span><span class="rec-w">${why}</span><span class="rec-s">Üretim fazlası: ${nf0.format(r.R.surplus_mwh / 1000)} GWh/yıl</span></button>`;
  const techMix = r => { const w = r.R.wind_mw, s = r.R.solar_mw; return (w ? fmtMW(w) + ' rüzgâr' : '') + (w && s ? ' + ' : '') + (s ? fmtMW(s) + ' güneş' : ''); };
  $('recs').innerHTML = card('max', 'Amaç: en çok CO₂ düşüşü', recs.max, techMix(recs.max), 'Bütçenin tamamı CO₂’yi en çok düşüren illere gider; rüzgârlı saatlerde üretim talebi aştığı için daha fazla elektrik kullanılamaz.') +
    card('balanced', 'Amaç: daha az üretim fazlası', recs.balanced, techMix(recs.balanced), 'Bütçenin %' + nf0.format((1 - BEST.windShareBalanced) * 100) + ' kadarı güneşe ayrılır; üretim saatlere yayılır, biraz daha az CO₂ düşer ama üretim fazlası azalır.');
  $('recs').hidden = false;
}

let chapter = 0, mode = 'story';
function renderRoute() {
  const cur = mode === 'play' ? 6 : chapter;
  $('route').innerHTML = ROUTE.map((t, i) => `<button type="button" data-step="${i}" class="${i === cur ? 'on' : (i < cur ? 'done' : '')}${i === 6 ? ' play' : ''}" ${i === cur ? 'aria-current="step"' : ''} title="${t}"><i>${i < cur ? '✓' : (i === 6 ? '→' : i + 1)}</i><span>${t}</span></button>`).join('');
}
function setHint(t, hit) { $('hint-text').textContent = t; $('hint').classList.toggle('hit', !!hit); $('hint').hidden = !t; }
function show(i, fromHash) {
  EXTRA.forEach(e => { e.h.tgt = 0; }); showCandidates = false;
  mode = 'story'; $('story').hidden = false; $('tools').hidden = true; layerOverride = null; renderLayerButtons();
  chapter = Math.max(0, Math.min(chapters.length - 1, i));
  $('recs').hidden = true;
  const c = chapters[chapter].enter();
  $('st-num').textContent = String(chapter + 1).padStart(2, '0');
  $('st-kicker').textContent = c.kicker || '';
  $('st-title').textContent = c.title; $('st-text').textContent = c.text;
  $('st-value').textContent = c.value; $('st-value').classList.toggle('is-hit', !!c.hit);
  $('st-unit').textContent = c.unit; $('st-foot').textContent = c.foot || ''; $('st-foot').hidden = !c.foot;
  const nx = $('next'); nx.textContent = c.next || 'Devam →'; nx.classList.toggle('is-hit', !!c.next);
  $('prev').disabled = chapter === 0;
  setHint(c.hint || '', !!c.next);
  renderRoute();
  if (!fromHash) history.replaceState(null, '', '#bolum-' + (chapter + 1));
  if (drawerOpen) openDrawer(drawerOpen);
}

/* ---------- Sen dene (hikâyeyle ortak durum) ---------- */
const play = { add: {}, units: 0, extra: {}, kind: 'wind' };
function enterPlay(fromChapter) {
  stopAuto();
  if (fromChapter != null) { const s = chapters[fromChapter].scenario(); play.add = s.add; play.units = s.units; play.extra = {}; setKind(s.kind); }
  mode = 'play'; $('story').hidden = true; $('tools').hidden = false; layerOverride = null; renderLayerButtons();
  moveCamera(...CAM.home()); renderRoute(); renderPlay();
  history.replaceState(null, '', '#sen-dene');
}
function setKind(k) {
  play.kind = k; document.querySelectorAll('.chip').forEach(x => x.classList.toggle('is-on', x.dataset.kind === k));
  const st = $('step2'); if (st) st.textContent = k === 'both' ? 'İle tıkla: +100 MW (ilin en iyi kaynağı)' : 'İle tıkla: +100 MW ' + (k === 'wind' ? 'rüzgâr' : 'güneş');
  clearOptResult();
}
function clearOptResult() { const r = $('opt-result'); if (r) { r.hidden = true; r.textContent = ''; } }
const kindLabel = k => k === 'both' ? 'ilin en iyi kaynağı' : (k === 'wind' ? 'rüzgâr' : 'güneş');
/* 'İkisi birlikte': o ilde MW başına daha çok CO₂ önleyen kaynak (yoğun kent kuralı geçerli) */
function bestKind(pk) { const wOk = includeDense || !unverified(pk); return wOk && margW[pk - 1] >= margS[pk - 1] ? 'wind' : 'solar'; }
let lastR = null;
function renderPlay() {
  const marg = play.kind === 'wind' ? margW : play.kind === 'solar' ? margS : margS.map((v, i) => bestKind(i + 1) === 'wind' ? margW[i] : v), n = norm(marg);
  const pulseSet = new Set(top(marg, 3).map(t => t.plaka).filter(pk => !play.add[pk]));
  if (!layerOverride) setTargets(pk => {
    const a = play.add[pk];
    if (a && a.solar + a.wind > 0) return placementTargets(play.add)(pk);
    return { h: 0.05 + 0.22 * Math.sqrt(n(marg[pk - 1])), color: ramp(0.12 + 0.88 * n(marg[pk - 1])), pulse: pulseSet.has(pk) };
  }, false); else applyLayer(layerOverride);
  pillarH.tgt = play.units * 0.28; EXTRA.forEach(e => { e.h.tgt = (play.extra[e.id] || 0) * 0.28; });
  const ls = placementLabels(play.add).concat(extraLabels()); if (play.units) ls.push(akkuyuLabel(play.units + ' ünite'));
  setLabels(ls);
  const R = lastR = E.evaluate({ add: play.add, nuclearMW: playNucMW() });
  const tot = Object.values(play.add).reduce((s, a) => s + a.solar + a.wind, 0) + playNucMW();
  const pct = recs && recs.max.R.avoided_t > 0 ? R.avoided_t / recs.max.R.avoided_t * 100 : 0;
  const rows = Object.keys(play.add).map(k => ({ plaka: +k, v: play.add[k].solar + play.add[k].wind, txt: fmtMW(play.add[k].solar + play.add[k].wind) })).sort((x, y) => y.v - x.v);
  EXTRA.forEach(e => { if (play.extra[e.id]) rows.unshift({ name: siteName(e) + ' nükleer' + (e.assumed ? ' (varsayım)' : ''), v: play.extra[e.id] * e.unit, txt: play.extra[e.id] + ' ünite' }); });
  if (play.units) rows.unshift({ name: 'Akkuyu nükleer', v: play.units * UNIT_MW, txt: play.units + ' ünite' });
  if (!layerOverride) sideCard('Senin senaryon', `<div class="kpis">
      <div class="kpi"><span>Önlenen CO₂ <span class="tag">model tahmini</span></span><strong class="hit">${nf2.format(R.avoided_mt)} Mt</strong></div>
      <div class="kpi"><span>Karbon yoğunluğu</span><strong>${nf0.format(R.intensity_before)} → ${nf0.format(R.intensity_after)} g</strong></div>
      <div class="kpi"><span>Üretim fazlası</span><strong>${nf0.format(R.surplus_mwh / 1000)} GWh · ${nf0.format(R.surplus_hours)} sa</strong></div></div>
    <div class="goal">“En çok CO₂” önerimize göre: <b>%${nf0.format(pct)}</b> · toplam ${fmtMW(tot)}<div class="track"><div class="fill" style="width:${Math.min(100, pct)}%"></div></div></div>`,
    rows, '', true);
  if (!rows.length && !layerOverride) $('sd-list').innerHTML = `<div class="empty">Kenarı ışıldayan iller ${play.kind === 'both' ? 'rüzgâr ve güneşte' : (play.kind === 'wind' ? 'rüzgâr' : 'güneş') + ' için'} en iyileri.</div>`;
  setHint(rows.length ? '' : 'Bir ile tıkla: +100 MW (' + kindLabel(play.kind) + ')', true);
  if (drawerOpen === 'details') openDrawer('details');
}
function changeProv(pk, d) {
  const a = play.add[pk] || (play.add[pk] = { solar: 0, wind: 0 });
  let k = play.kind === 'both' ? bestKind(pk) : play.kind;
  if (d < 0 && !a[k]) k = k === 'wind' ? 'solar' : 'wind';
  a[k] = Math.max(0, a[k] + d);
  if (!a.solar && !a.wind) delete play.add[pk];
  renderPlay();
}
function setOptProgress(f, txt) {
  const el = $('opt-progress'); if (f == null) { el.hidden = true; return; }
  el.hidden = false; el.querySelector('.fill').style.width = Math.round(f * 100) + '%'; el.querySelector('span').textContent = txt + ' %' + Math.round(f * 100);
}
const BUDGET_OPTS = { gw: [['100', '100 MW'], ['500', '500 MW'], ['1000', '1 GW'], ['5000', '5 GW'], ['10000', '10 GW'], ['15000', '15 GW'], ['20000', '20 GW']], usd: [['usd1', '1 milyar dolar'], ['usd5', '5 milyar dolar'], ['usd10', '10 milyar dolar'], ['usd20', '20 milyar dolar']] };
function setBudgetUnit(u) {
  if (u === 'usd' && !costs) u = 'gw';
  document.querySelectorAll('[data-unit]').forEach(b => b.classList.toggle('on', b.dataset.unit === u));
  $('opt-budget').innerHTML = BUDGET_OPTS[u].map(([v, t]) => `<option value="${v}"${v === '10000' || v === 'usd10' ? ' selected' : ''}>${t}</option>`).join('');
}
const KIND_LABEL = { wind: 'Rüzgâr için', solar: 'Güneş için', both: 'Rüzgâr ve güneş için' };
function runOptimize() {
  const b = $('opt-budget').value, cap = +$('opt-cap').value;
  const kSel = play.kind, kinds = kSel === 'both' ? ['solar', 'wind'] : [kSel];
  const before = E.evaluate({ add: play.add, nuclearMW: playNucMW() });
  const btn = $('opt-run'); btn.disabled = true;
  let p;
  if (b.startsWith('usd')) {
    if (!costs) { setHint('Maliyet verisi yok; dolar bütçesi kullanılamıyor'); btn.disabled = false; return; }
    const T = costs.technologies;
    p = E.optimizeUSD({ budgetUSD: +b.slice(3) * 1e9, usdPerKW: { solar: T.solar.capex_usd_per_kw, wind: T.wind.capex_usd_per_kw, nuclear: T.nuclear.capex_usd_per_kw },
      capMW: cap, maxUnits: 0, noWind: noWind(), baseNuclearMW: playNucMW(), kinds: kinds, onProgress: f => setOptProgress(f, 'Dolar başına en iyi yerleşim') })
      .then(o => o.add);
  } else p = E.optimize({ budgetMW: +b, capMW: cap, nuclearMW: playNucMW(), noWind: noWind(), kinds: kinds, onProgress: f => setOptProgress(f, 'En iyi yerleşim aranıyor') });
  p.then(add => {
    const oldKeys = new Set(Object.keys(play.add));
    play.add = add; setOptProgress(null); btn.disabled = false;
    Object.keys(add).forEach(k => { if (P[k]) { P[k].cur.h = 0.02; P[k].cur.lift = 0; } });
    renderPlay(); moveCamera(...CAM.home(), 900);
    const R = E.evaluate({ add, nuclearMW: playNucMW() }), n = Object.keys(add).length, changed = Object.keys(add).filter(k => !oldKeys.has(k)).length;
    const d = R.avoided_mt - before.avoided_mt;
    $('opt-result').textContent = `${KIND_LABEL[kSel]} en iyi yerleşim: ${n} il, ${nf2.format(R.avoided_mt)} Mt CO₂/yıl` + (Math.abs(d) < 0.005 ? ' · öncekiyle aynı' : ` · öncekine göre ${d > 0 ? '+' : '−'}${nf2.format(Math.abs(d))} Mt`) + (changed ? ` · ${changed} yeni il` : '') +
      (kSel === 'both' && R.solar_mw === 0 && R.wind_mw > 0 ? '. MW başına rüzgâr daha çok CO₂ önlediği için bütçenin tamamı rüzgâra gitti; yalnız güneşi görmek için “Güneş”i seç.' : '');
    $('opt-result').hidden = false;
  });
}

/* ---------- Çekmeceler ---------- */
let drawerOpen = null;
const DRAWER_TITLE = { details: 'Ayrıntı: bu senaryonun şebekeye etkisi', rank: 'Hangi illere yatırım?', method: 'Veri ve yöntem', goals: 'Bu proje hangi hedeflere hizmet ediyor?' };
function currentScenario() {
  if (mode === 'play') return { add: play.add, nuclearMW: playNucMW() };
  const s = chapters[chapter].scenario(); return { add: s.add, nuclearMW: s.units * UNIT_MW };
}
function openDrawer(kind) {
  drawerOpen = kind; $('drawer').classList.add('open'); $('drawer').setAttribute('aria-hidden', 'false');
  $('drawer-title').textContent = DRAWER_TITLE[kind];
  document.querySelectorAll('[data-drawer]').forEach(b => b.classList.toggle('on', b.dataset.drawer === kind));
  const body = $('drawer-body');
  if (kind === 'details') {
    const sc = currentScenario(), R = E.evaluate(sc);
    if (R.added_mwh <= 0) { Sim.panels.injectStyle(); body.innerHTML = '<div class="pn"><p>Bu bölümde eklenmiş santral yok. “Önerimiz” bölümüne geç ya da Sen dene’de bir ile tıkla.</p></div>'; return; }
    Sim.panels.details(body, { R, nuclearMW: nucMW(), noWind: noWind() });
  } else if (kind === 'method') Sim.panels.method(body, D);
  else if (kind === 'goals') renderGoals(body);
  else renderRank(body, false);
}
function closeDrawer() { drawerOpen = null; $('drawer').classList.remove('open'); $('drawer').setAttribute('aria-hidden', 'true'); document.querySelectorAll('[data-drawer]').forEach(b => b.classList.remove('on')); }
function renderGoals(body) {
  Sim.panels.injectStyle();
  const mt = recs ? nf1.format(recs.max.R.avoided_mt) : '35,6';
  const item = (t, txt, extra) => `<h3>${t}</h3><p>${txt}</p>${extra || ''}`;
  body.innerHTML = '<div class="pn goals">' +
    item('COP31 · 35’e 35 taahhüdü', 'COP31’de ilan edilen gönüllü hedef: elektriğin küresel nihai enerji tüketimindeki payını 2035’e kadar %35’e çıkarmak. Daha çok elektrik, daha çok temiz santral demek; bu araç o santrallerin nereye ve hangi türde kurulacağını karşılaştırıyor.',
      '<p class="pn-sub"><a href="https://www.milliyet.com.tr/ekonomi/cop31-baskani-kurumdan-turk-dunyasina-35e-35-elektrifikasyon-taahhudu-daveti-7701813" target="_blank" rel="noopener" style="color:#5fe9f2">Kaynak</a></p>') +
    item('BM Sürdürülebilir Kalkınma Amacı 7 · Erişilebilir ve temiz enerji (hedef 7.2)', '81 ilin saatlik güneş ve rüzgâr profilleri, yeni yenilenebilir kapasitenin hangi illerde daha çok işe yarayacağını gösteriyor.') +
    item('Amaç 13 · İklim eylemi (hedef 13.2)', `Her senaryonun yılda önlediği CO₂, enerji planlamasına bir iklim ölçütü ekliyor. Örnek: Akkuyu ve 10 GW rüzgârla yılda ${mt} Mt (model tahmini).`) +
    item('Amaç 9 · Sanayi, yenilikçilik ve altyapı (hedef 9.4)', 'Model, temiz üretim eklendiğinde hangi fosil santralin kısıldığını ve ne kadar üretim fazlası oluştuğunu gösteriyor; bu, altyapı ve teknoloji seçimini destekler.') +
    '<p class="pn-note">Bu eşleştirme projenin planlamaya ve öğrenmeye katkısını gösterir; hedef göstergelerinde gerçekleşmiş bir ilerleme iddiası değildir.</p></div>';
}
function renderRank(body, all) {
  Sim.panels.injectStyle();
  const T = costs && costs.technologies;
  const recAdd = recs ? recs.max.add : {};
  const rows = D.provinces.map((p, i) => {
    const s = margS[i], w = margW[i], wOk = includeDense || !unverified(i + 1), kind = wOk && w >= s ? 'wind' : 'solar', v = kind === 'wind' ? w : s;
    const usd = T && T[kind] && T[kind].capex_usd_per_kw > 0 ? v / (T[kind].capex_usd_per_kw * 1000) * 1e9 / 1e6 : null;
    const a = recAdd[i + 1];
    return { plaka: i + 1, kind, v, usd, rec: a ? a.solar + a.wind : 0 };
  }).sort((a, b) => b.v - a.v);
  const shown = all ? rows : rows.slice(0, 10);
  body.innerHTML = '<div class="pn"><p class="pn-sub">Sıralama: 1 MW’ın yılda önlediği CO₂ (ilk megavat). Satıra tıkla: harita o ile gider. ' + (T ? '1 milyar dolar sütunu yalnız yatırım maliyetiyle, ilk megavat doğrusal tahmindir <span class="pn-tag pn-assume">varsayım</span>.' : '') + '</p>' +
    '<div class="pn-scroll"><table class="rank-table"><thead><tr><th>#</th><th>İl</th><th>Önerilen tür</th><th>t CO₂ / MW · yıl</th>' + (T ? '<th>Mt / 1 milyar dolar · yıl</th>' : '') + '<th>Önerimizde</th></tr></thead><tbody>' +
    shown.map((r, i) => `<tr data-focus="${r.plaka}" style="cursor:pointer"${r.rec ? ' class="pn-best"' : ''}><td>${i + 1}</td><td>${esc(il(r.plaka))}</td><td>${r.kind === 'wind' ? 'Rüzgâr' : 'Güneş'}${unverified(r.plaka) ? ' <span class="pn-tag pn-assume">rüzgâr doğrulanmadı</span>' : ''}</td><td>${nf0.format(r.v)}</td>${T ? `<td>${r.usd == null ? '—' : nf2.format(r.usd)}</td>` : ''}<td>${r.rec ? fmtMW(r.rec) : '—'}</td></tr>`).join('') +
    '</tbody></table></div>' + (all ? '' : '<p><button type="button" class="pill" id="rank-all">Tüm 81 ili göster</button></p>') +
    '<p class="pn-note">' + esc(windNote() + ' ' + denseNote()) + '</p></div>';
  const ra = body.querySelector('#rank-all'); if (ra) ra.addEventListener('click', () => renderRank(body, true));
}

/* ---------- Otomatik oynatma ---------- */
let autoTimer = null;
function startAuto() {
  $('btn-auto').setAttribute('aria-pressed', 'true'); $('btn-auto').textContent = '❚❚ Durdur'; closeDrawer();
  show(0);
  const step = () => { autoTimer = setTimeout(() => { if (chapter < chapters.length - 1) { show(chapter + 1); step(); } else stopAuto(); }, AUTO_MS[chapter]); };
  step();
}
function stopAuto() { clearTimeout(autoTimer); autoTimer = null; $('btn-auto').setAttribute('aria-pressed', 'false'); $('btn-auto').textContent = '▶ Oynat'; }

/* ---------- İl kartı (üzerine gelince / dokununca) ---------- */
function provinceCard(pk) {
  const p = D.provinces[pk - 1] || {}, a = play.add[pk], ra = recs && recs.max.add[pk], pe = penergy && penergy[pk - 1];
  let h = `<b>${esc(il(pk))}</b>` +
    `<div class="tr"><span>1 MW güneş</span>${nf0.format(margS[pk - 1])} t CO₂/yıl</div>` +
    `<div class="tr"><span>1 MW rüzgâr${unverified(pk) ? ' <i class="warn">doğrulanmadı</i>' : ''}</span>${nf0.format(margW[pk - 1])} t CO₂/yıl</div>` +
    (p.cf_solar != null ? `<div class="tr"><span>Güneş verimi (KF)</span>%${nf1.format(p.cf_solar * 100)}</div>` : '') +
    (p.cf_wind != null ? `<div class="tr"><span>Rüzgâr verimi (KF, kalibre)</span>%${nf1.format(p.cf_wind * 100)}</div>` : '') +
    (p.nufus ? `<div class="tr"><span>Nüfus${p.nufus_yil ? ' (' + p.nufus_yil + ')' : ''}</span>${nf0.format(p.nufus)}</div>` : '') +
    (density[pk - 1] != null ? `<div class="tr"><span>Nüfus yoğunluğu</span>${nf0.format(density[pk - 1])} kişi/km²</div>` : '') +
    (pe && pe.consumption_mwh != null ? `<div class="tr"><span>Faturalanan tüketim${pe.consumption_year ? ' (' + pe.consumption_year + ')' : ''}</span>${nf0.format(pe.consumption_mwh / 1000)} GWh</div>` : '') +
    (pe && pe.per_capita_kwh != null ? `<div class="tr"><span>Kişi başı</span>${nf0.format(pe.per_capita_kwh)} kWh</div>` : '') +
    (pe && pe.generation_mwh != null ? `<div class="tr"><span>Brüt üretim</span>${nf0.format(pe.generation_mwh / 1000)} GWh</div>` : '') +
    (pe && pe.consumption_minus_generation_mwh != null ? `<div class="tr"><span>Tüketim − üretim</span>${pe.consumption_minus_generation_mwh < 0 ? '−' : ''}${nf0.format(Math.abs(pe.consumption_minus_generation_mwh) / 1000)} GWh</div>` : '') +
    (pe && pe.fossil_generation_twh_ct_2025 === 0 ? `<div class="tr"><span>Fosil dışı payı (tahmin, 2025)</span>kayıtlı büyük fosil santral yok</div>` : pe && pe.renewable_share_of_generation_2025_est != null ? `<div class="tr"><span>Fosil dışı payı (tahmin, 2025)</span>%${Math.min(99, Math.round(pe.renewable_share_of_generation_2025_est * 100))}</div>` : '') +
    (pe && pe.unlicensed_renewable_capacity_mw != null ? `<div class="tr"><span>Lisanssız yenilenebilir</span>${fmtMW(pe.unlicensed_renewable_capacity_mw)}</div>` : '') +
    (pe && pe.ct_power_co2_mt_2023 != null ? `<div class="tr"><span>Elektrik üretimi CO₂ 2023 (Climate TRACE)</span>${nf1.format(pe.ct_power_co2_mt_2023)} Mt${pe.ct_power_plants_2023 != null ? ' · ' + pe.ct_power_plants_2023 + ' santral' : ''}</div>` : '') +
    (pe && pe.ct_fossil_plants ? `<div class="tr"><span>Fosil santral (Climate TRACE ${pe.ct_year || ''})</span>${pe.ct_fossil_plants} · ${nf1.format(pe.ct_emissions_mtco2e20_plants_in_province || 0)} Mt CO₂e₂₀</div>` : '') +
    (pe && Array.isArray(pe.flags_tr) && pe.flags_tr.length ? `<div class="flag">${pe.flags_tr.map(esc).join(' ')}</div>` : '') +
    (ra ? `<div class="tr"><span>Önerimizde</span>${fmtMW(ra.solar + ra.wind)}</div>` : '') +
    (a ? `<div class="tr"><span>Senin senaryonda</span><em>${fmtMW(a.solar + a.wind)}</em></div>` : '');
  h += mode === 'play' ? `<em>tıkla: +100 MW ${play.kind === 'both' ? (bestKind(pk) === 'wind' ? 'rüzgâr' : 'güneş') : kindLabel(play.kind)}</em>` : '<em>tıkla: yakınlaş</em>';
  return h;
}

/* ---------- Fare / dokunma ---------- */
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let downAt = null;
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(meshes.concat(pillar ? [pillar] : [], EXTRA.map(e => e.mesh), EXTRA.map(e => e.base)), false)[0];
  return hit ? hit.object : null;
}
function showTip(o, e) {
  const tip = $('tip');
  if (!o) { tip.hidden = true; return; }
  const ex = o.userData.site && EXTRA.find(e => e.id === o.userData.site);
  if (ex) { tip.innerHTML = `<b>${esc(siteName(ex))}</b><div class="tr"><span>Durum</span>${esc(ex.site.status || '')}</div>` +
    (ex.site.mw ? `<div class="tr"><span>Açıklanan güç</span>${fmtMW(ex.site.mw)} (Wikidata)</div>` : `<div class="tr"><span>Güç</span>aday saha, güç açıklanmadı</div>`) +
    `<div class="tr"><span>Ünite</span>${fmtMW(ex.unit)}${ex.assumed ? ' · varsayım' : ''}</div>` + (play.extra[ex.id] ? `<div class="tr"><span>Senaryoda</span><em>${play.extra[ex.id]} ünite</em></div>` : '') +
    `<em>${mode === 'play' ? 'tıkla: +1 ünite · sağ tık: −1' : 'Sen dene’de ünite eklenebilir'}</em>`;
    tip.hidden = false; tip.style.left = Math.min(innerWidth - 240, e.clientX + 14) + 'px'; tip.style.top = Math.min(innerHeight - tip.offsetHeight - 10, e.clientY + 14) + 'px'; return; }
  tip.innerHTML = o.userData.pillar ? `<b>Akkuyu</b><div class="tr"><span>Kurulu güç</span>${fmtMW(nucMW())}</div><em>${mode === 'play' ? 'tıkla: +1 ünite (1,2 GW)' : 'nükleer, sabit üretim'}</em>` : provinceCard(o.userData.plaka);
  tip.hidden = false;
  tip.style.left = Math.min(innerWidth - 240, e.clientX + 14) + 'px'; tip.style.top = Math.min(innerHeight - tip.offsetHeight - 10, e.clientY + 14) + 'px';
}
canvas.addEventListener('pointermove', e => {
  if (!D || e.pointerType === 'touch') return;
  const o = pick(e); hovered = o && o.userData.plaka ? o : null;
  canvas.classList.toggle('is-pointer', !!o); showTip(o, e);
});
canvas.addEventListener('pointerleave', () => { $('tip').hidden = true; hovered = null; });
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downAt || Math.abs(e.clientX - downAt[0]) + Math.abs(e.clientY - downAt[1]) > 6) return;
  const o = pick(e);
  if (e.pointerType === 'touch') showTip(o, e);
  if (!o) return;
  if (mode !== 'play') { if (o.userData.plaka) focusProv(o.userData.plaka); else if (o.userData.site) { enterPlay(chapter); } return; }
  if (o.userData.site) { const ex = EXTRA.find(x => x.id === o.userData.site); const u = play.extra[ex.id] || 0; play.extra[ex.id] = e.button === 2 ? Math.max(0, u - 1) : (u + 1) % (ex.max + 1); renderPlay(); return; }
  if (o.userData.pillar) { play.units = e.button === 2 ? Math.max(0, play.units - 1) : (play.units + 1) % (BEST.akkuyuUnits + 1); renderPlay(); return; }
  changeProv(o.userData.plaka, e.button === 2 ? -BLOCK : BLOCK);
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
function focusProv(pk) { if (P[pk]) moveCamera(...CAM.focus(pk), 1100); }

/* ---------- Düğmeler ve klavye ---------- */
const go = i => i === 6 ? enterPlay(chapter) : show(i);
$('next').addEventListener('click', () => { stopAuto(); chapter < chapters.length - 1 ? show(chapter + 1) : enterPlay(chapter); });
$('prev').addEventListener('click', () => { stopAuto(); show(chapter - 1); });
$('try').addEventListener('click', () => enterPlay(chapter));
$('route').addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (b) { stopAuto(); go(+b.dataset.step); } });
$('sd-list').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go != null) { stopAuto(); go(+b.dataset.go); return; }
  if (b.dataset.focus) focusProv(+b.dataset.focus);
});
$('recs').addEventListener('click', e => { const b = e.target.closest('[data-rec]'); if (b) { recPick = b.dataset.rec; show(4); } });
function pickLayer(v) { menuOpen = false; if (!v) { layerOverride = null; renderLayerButtons(); mode === 'play' ? renderPlay() : show(chapter); } else applyLayer(v); const b = $('layer-btn'); if (b) b.focus(); }
function setMenu(open) { menuOpen = open; renderLayerButtons(); if (open) { const o = $('layer-pop').querySelector('.lm-opt.on') || $('layer-pop').querySelector('.lm-opt'); if (o) o.focus(); } }
$('layers').addEventListener('click', e => {
  if (e.target.closest('#layer-btn')) { setMenu(!menuOpen); return; }
  const o = e.target.closest('.lm-opt'); if (o) pickLayer(o.dataset.layer);
});
$('layers').addEventListener('keydown', e => {
  const opts = [...$('layers').querySelectorAll('.lm-opt')], i = opts.indexOf(document.activeElement);
  if (e.target.closest('#layer-btn') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setMenu(true); return; }
  if (!menuOpen) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); (opts[i + 1] || opts[0]).focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); (opts[i - 1] || opts[opts.length - 1]).focus(); }
  else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); pickLayer(opts[i].dataset.layer); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(false); $('layer-btn').focus(); }
});
document.addEventListener('pointerdown', e => { if (menuOpen && !e.target.closest('#layers')) setMenu(false); });
document.querySelectorAll('[data-drawer]').forEach(b => b.addEventListener('click', () => drawerOpen === b.dataset.drawer ? closeDrawer() : openDrawer(b.dataset.drawer)));
$('drawer-close').addEventListener('click', closeDrawer);
$('drawer-body').addEventListener('click', e => { const r = e.target.closest('[data-focus]'); if (r) focusProv(+r.dataset.focus); });
$('btn-auto').addEventListener('click', () => autoTimer ? stopAuto() : startAuto());
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('select, input, textarea')) return;
  if (e.key === 'Escape') { if (drawerOpen) closeDrawer(); else if (mode === 'play') show(chapter); return; }
  if (mode !== 'story') return;
  if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); $('next').click(); }
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); $('prev').click(); }
});
addEventListener('hashchange', () => { const m = location.hash.match(/bolum-(\d)/); if (m) show(+m[1] - 1, true); else if (location.hash === '#sen-dene') enterPlay(chapter); });
document.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => { setKind(b.dataset.kind); renderPlay(); }));
$('t-reset').addEventListener('click', () => { play.add = {}; play.units = 0; play.extra = {}; renderPlay(); });
$('t-best').addEventListener('click', () => { if (!recs) return; play.add = JSON.parse(JSON.stringify(recs.max.add)); play.units = BEST.akkuyuUnits; play.extra = {}; renderPlay(); });
$('t-story').addEventListener('click', () => show(chapter));
$('opt-run').addEventListener('click', runOptimize);
['opt-budget', 'opt-cap', 'opt-dense'].forEach(id => { const e = $(id); if (e) e.addEventListener('change', clearOptResult); });
document.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => { setBudgetUnit(b.dataset.unit); clearOptResult(); }));
const dense = $('opt-dense');
if (dense) dense.addEventListener('change', () => { includeDense = dense.checked; renderPlay(); });

/* ---------- Başlat ---------- */
Sim.data.load().then(data => {
  D = data; E.init(D);
  const b = $('badge');
  if (D.isMock) { b.textContent = 'ÖRNEK VERİ: gerçek sonuç değildir'; b.classList.add('is-mock'); } else { b.textContent = ''; b.hidden = true; }
  margS = Array.from(E.marginal('solar')); margW = Array.from(E.marginal('wind'));
  R0 = E.evaluate({ add: {}, nuclearMW: 0 });
  Rn = E.evaluate({ add: {}, nuclearMW: nucMW() });
  const R1 = E.evaluate({ add: {}, nuclearMW: 1000 / E.nuclearCF() });
  gasShare = R1.byFuel.natural_gas / R1.added_mwh;
  totalCO2 = 0; for (let h = 0; h < 8760; h++) totalCO2 += D.grid.carbon_intensity_g_per_kwh[h] * D.grid.total_generation[h] / 1000; totalCO2 /= 1e6;
  computeDensity(); computePerMWh();
  buildMap(D.geojson, D.provinces); buildPillar(akkuyu()); buildExtraSites();
  resize(); camera.position.set(...CAM.home()[0].map(v => v * 1.5)); controls.target.set(...CAM.home()[1]);
  requestAnimationFrame(frame);
  renderLayerButtons();
  recsPromise = Sim.recs.compute({ budgetMW: BEST.budgetMW, capMW: BEST.capMW, nuclearMW: nucMW(), windShare: BEST.windShareBalanced, noWind: noWind() })
    .then(r => { recs = r; if (mode === 'play') renderPlay(); });
  const m = location.hash.match(/bolum-(\d)/);
  if (location.hash === '#sen-dene') enterPlay(0); else show(m ? +m[1] - 1 : 0, true);
  setTimeout(() => $('loader').classList.add('done'), 300);
  setTimeout(() => { $('loader').hidden = true; }, 1200);
  canvas.addEventListener('webglcontextlost', ev => { ev.preventDefault(); const l = $('loader'); l.hidden = false; l.classList.remove('done');
    l.innerHTML = '<div class="nogl"><b>3B harita bu tarayıcıda durdu.</b><br>Sayfayı yenile ya da <a href="' + (window.KLASIK_URL || '../../klasik/') + '">klasik görünümü aç →</a></div>'; });
  // Maliyet ve il enerji verisi (isteğe bağlı)
  fetch((window.SIM_DATA_BASE || 'data/') + 'costs.json' + (window.ASSET_V ? '?v=' + window.ASSET_V : ''), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(c => {
    const T = c && c.technologies;
    if (T && T.wind && T.wind.capex_usd_per_kw > 0 && T.nuclear && T.nuclear.capex_usd_per_kw > 0) {
      costs = c;
      const mwW = 1e9 / (T.wind.capex_usd_per_kw * 1000), mwN = 1e9 / (T.nuclear.capex_usd_per_kw * 1000);
      const best5 = top(margW.map((v, i) => noWind().includes(i + 1) ? -1 : v), 5);
      const windY = best5.reduce((t, b) => { const add = {}; add[b.plaka] = { solar: 0, wind: mwW }; return t + E.evaluate({ add }).avoided_mt; }, 0) / best5.length;
      const RW = { avoided_mt: windY }, RN = E.evaluate({ add: {}, nuclearMW: mwN });
      lens = { windY: RW.avoided_mt, nucY: RN.avoided_mt, windL: RW.avoided_mt * (T.wind.lifetime_years || 0), nucL: RN.avoided_mt * (T.nuclear.lifetime_years || 0) };
      if (mode === 'story' && chapter === 3) show(3, true);
    } else { const u = document.querySelector('[data-unit="usd"]'); if (u) u.hidden = true; }
    setBudgetUnit('gw');
  });
  fetch((window.SIM_DATA_BASE || 'data/') + 'model_metrics.json' + (window.ASSET_V ? '?v=' + window.ASSET_V : ''), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => { metrics = j; if (j && mode === 'story' && chapter === 0) show(0, true); });
  fetch((window.SIM_DATA_BASE || 'data/') + 'province_energy.json' + (window.ASSET_V ? '?v=' + window.ASSET_V : ''), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
    if (j && Array.isArray(j.provinces)) { penergy = []; penergyMeta = j; j.provinces.forEach(p => { penergy[p.plaka - 1] = p; }); renderLayerButtons(); if (mode === 'story' && chapter === 3) show(3, true); }
  });
  if (/[?&]oto=1/.test(location.search)) setTimeout(startAuto, 800);
}).catch(err => { console.error(err); $('loader').textContent = 'Veri yüklenemedi: ' + (err && err.message || err); });

window.__draftA = { show, enterPlay, play, get recs() { return recs; }, P, focusProv, renderPlay, openDrawer, closeDrawer, applyLayer, startAuto, stopAuto };
