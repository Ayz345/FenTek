/* Taslak A — "Hikâye": 3B Türkiye haritası üzerinde 5 bölümlük anlatım + "Sen dene".
   Tüm sayılar açılışta veriden hesaplanır (docs/js/engine.js). */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Sim = window.Sim, E = Sim.engine;
const BEST = { budgetMW: 10000, capMW: 2000, akkuyuUnits: 4 };
const UNIT_MW = 1200, BLOCK = 100;
const COS = Math.cos(39 * Math.PI / 180);
const proj = (lon, lat) => [(lon - 35) * COS, lat - 39];
const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = id => document.getElementById(id);
const fmtMW = mw => mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW';

const RAMP = ['#2a1608', '#6b2e0e', '#b4471a', '#e2711d', '#f4a43a', '#ffd27a'].map(c => new THREE.Color(c));
const ramp = t => { t = Math.max(0, Math.min(1, t)); const f = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(f)); return RAMP[i].clone().lerp(RAMP[i + 1], f - i); };
const HIT = new THREE.Color('#3ef0ff'), SUN = new THREE.Color('#ffd27a'), DIM = new THREE.Color('#4a2c18'), BLACK = new THREE.Color(0);

/* ---------- Sahne ---------- */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a0a0b');
scene.fog = new THREE.Fog('#0a0a0b', 22, 48);
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 7, maxDistance: 32, maxPolarAngle: 1.22, rotateSpeed: 0.5 });

scene.add(new THREE.AmbientLight('#ffffff', 0.45));
const key = new THREE.DirectionalLight('#ffd9b0', 2.4); key.position.set(-6, 14, 9); scene.add(key);
const rim = new THREE.DirectionalLight('#3ef0ff', 0.5); rim.position.set(9, 5, -12); scene.add(rim);
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: '#0d0c0c', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);

const map = new THREE.Group(); map.rotation.x = -Math.PI / 2; scene.add(map);
const P = {};               // plaka -> { mesh, cur, tgt, delay, x, y }
let meshes = [];

function decimate(ring, eps) {
  const out = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    const a = out[out.length - 1], b = ring[i];
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > eps) out.push(b);
  }
  return out.length >= 4 ? out : ring;
}
function buildMap(geo, provinces) {
  const lineMat = new THREE.LineBasicMaterial({ color: '#0a0a0b', transparent: true, opacity: 0.85 });
  let minX = 1e9, maxX = -1e9;
  geo.features.forEach(f => {
    const plaka = f.properties.plaka || parseInt(String(f.properties.shapeISO).slice(3), 10);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const shapes = [];
    const group = new THREE.Group();
    polys.forEach(poly => {
      const outer = decimate(poly[0], 0.022).map(c => new THREE.Vector2(...proj(c[0], c[1])));
      const shape = new THREE.Shape(outer);
      poly.slice(1).forEach(h => shape.holes.push(new THREE.Path(decimate(h, 0.022).map(c => new THREE.Vector2(...proj(c[0], c[1]))))));
      shapes.push(shape);
      const pts = outer.map(v => new THREE.Vector3(v.x, v.y, 1.002));
      group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    });
    const geom = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
    const mat = new THREE.MeshStandardMaterial({ color: DIM.clone(), roughness: 0.7, metalness: 0.05, emissive: BLACK.clone() });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.add(group);
    mesh.userData.plaka = plaka;
    mesh.scale.z = 0.02;
    map.add(mesh); meshes.push(mesh);
    const pr = provinces[plaka - 1] || {};
    const [x, y] = proj(pr.lon || 35, pr.lat || 39);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    P[plaka] = { mesh, x, y, delay: 0, cur: { h: 0.02, lift: 0 }, tgt: { h: 0.06, lift: 0, color: DIM.clone(), emis: BLACK.clone() } };
  });
  Object.values(P).forEach(p => { p.wave = (p.x - minX) / (maxX - minX); });
}

/* Akkuyu sütunu */
let pillar = null, pillarH = { cur: 0, tgt: 0 };
function buildPillar(site) {
  const [x, y] = proj(site.lon, site.lat);
  const g = new THREE.CylinderGeometry(0.2, 0.2, 1, 40); g.translate(0, 0.5, 0);
  pillar = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: HIT, emissive: HIT, emissiveIntensity: 2.2 }));
  pillar.position.set(x, 0, -y); pillar.scale.y = 0.001; pillar.userData.pillar = true;
  const glow = new THREE.PointLight('#3ef0ff', 0, 6); glow.position.set(0, 1, 0); pillar.add(glow); pillar.userData.glow = glow;
  scene.add(pillar);
}

/* ---------- Animasyon ---------- */
function setTargets(fn, wave = true) {
  const now = performance.now();
  Object.entries(P).forEach(([k, p]) => { const t = fn(+k, p); Object.assign(p.tgt, t); p.delay = wave ? now + p.wave * 700 : now; });
}
let camAnim = null;
function moveCamera(pos, target, ms = 1400) {
  camAnim = { t0: performance.now(), ms, p0: camera.position.clone(), p1: new THREE.Vector3(...pos), q0: controls.target.clone(), q1: new THREE.Vector3(...target) };
}
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

let labels = [];
const labelsEl = $('labels');
function setLabels(list) {
  labels = list; labelsEl.innerHTML = '';
  list.forEach(l => { const d = document.createElement('div'); d.className = 'lbl ' + (l.cls || ''); d.innerHTML = l.html; labelsEl.appendChild(d); l.el = d; });
}
const v3 = new THREE.Vector3();
function updateLabels() {
  const w = innerWidth, h = innerHeight;
  labels.forEach(l => {
    if (l.plaka) { const p = P[l.plaka]; v3.set(p.x, p.cur.lift + p.cur.h + 0.15, -p.y); }
    else v3.set(l.x, l.yw(), l.z);
    v3.project(camera);
    l.el.style.left = ((v3.x + 1) / 2 * w) + 'px';
    l.el.style.top = ((1 - v3.y) / 2 * h) + 'px';
    l.el.style.display = v3.z < 1 ? '' : 'none';
  });
}

let hovered = null;
function frame(now) {
  requestAnimationFrame(frame);
  if (camAnim) {
    const t = Math.min(1, (now - camAnim.t0) / camAnim.ms), e = ease(t);
    camera.position.lerpVectors(camAnim.p0, camAnim.p1, e); controls.target.lerpVectors(camAnim.q0, camAnim.q1, e);
    if (t >= 1) camAnim = null;
  }
  const k = 0.085;
  Object.values(P).forEach(p => {
    if (now < p.delay) return;
    p.cur.h += (p.tgt.h - p.cur.h) * k; p.cur.lift += (p.tgt.lift - p.cur.lift) * k;
    const m = p.mesh; m.scale.z = Math.max(0.02, p.cur.h); m.position.z = p.cur.lift;
    m.material.color.lerp(p.tgt.color, k);
    const em = p.mesh === hovered ? p.tgt.emis.clone().add(new THREE.Color('#2a1d12')) : p.tgt.emis;
    m.material.emissive.lerp(em, 0.2);
  });
  if (pillar) {
    pillarH.cur += (pillarH.tgt - pillarH.cur) * 0.06;
    pillar.scale.y = Math.max(0.001, pillarH.cur);
    pillar.userData.glow.intensity = pillarH.cur > 0.05 ? 3 : 0;
    pillar.userData.glow.position.y = 1;
  }
  controls.update();
  renderer.render(scene, camera);
  updateLabels();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
const narrow = () => innerWidth < 720;
const CAM = {
  home: () => narrow() ? [[0.4, 25, 21], [0.4, 0, 5.5]] : [[-0.4, 14.5, 16.5], [-1.3, 0, 0.9]],
  west: () => narrow() ? [[-4, 17, 17], [-4.5, 0, 4.5]] : [[-6.5, 8.5, 10], [-6.8, 0, -0.4]],
  south: () => narrow() ? [[-1.1, 15, 19], [-1.1, 0, 7]] : [[-4.6, 7.5, 12.5], [-3.4, 0.6, 2.4]]
};

/* ---------- Veri ve hikâye ---------- */
let D, R0, margS, margW, Rn, best = null, bestPromise;
const norm = arr => { let a = Infinity, b = -Infinity; arr.forEach(v => { a = Math.min(a, v); b = Math.max(b, v); }); return v => (v - a) / (b - a || 1); };
const top = (arr, n) => Array.from(arr).map((v, i) => ({ plaka: i + 1, v })).sort((x, y) => y.v - x.v).slice(0, n);
const il = pk => (D.provinces[pk - 1] || {}).il || ('İl ' + pk);

function fossilShare() {
  const s = D.grid.sources, keys = ['natural_gas', 'coal_imported', 'lignite', 'hard_coal', 'fuel_oil'];
  let f = 0, t = 0;
  for (let h = 0; h < 8760; h++) { keys.forEach(k => { f += s[k][h]; }); t += D.grid.total_generation[h]; }
  return f / t;
}

const chapters = [
  {
    enter() {
      setTargets(pk => ({ h: 0.06 + 0.04 * ((pk * 37) % 7) / 7, lift: 0, color: ramp(0.18 + 0.12 * ((pk * 53) % 5) / 5), emis: BLACK.clone() }));
      pillarH.tgt = 0; setLabels([]); moveCamera(...CAM.home());
      return { title: 'Bir sonraki temiz santrali nereye kurmalı?', value: nf0.format(R0.intensity_before), unit: 'g CO₂ / kWh, 2023 ortalaması',
        text: `2023'te Türkiye elektriğinin %${nf0.format(fossilShare() * 100)}'i fosil yakıttan geldi. Yeni bir temiz santral bu üretimin bir kısmını yerinden eder; ne kadarını edeceği, nereye ve hangi türde kurulduğuna bağlı.`,
        foot: '8.760 saatlik gerçek şebeke verisi · haritayı sürükleyip çevirebilirsin' };
    }
  },
  {
    enter() {
      const n = norm(margS);
      setTargets(pk => ({ h: 0.08 + 1.5 * Math.pow(n(margS[pk - 1]), 1.6), lift: 0, color: ramp(n(margS[pk - 1])), emis: BLACK.clone() }));
      pillarH.tgt = 0; moveCamera(...CAM.home());
      const t3 = top(margS, 3);
      setLabels(t3.map(t => ({ plaka: t.plaka, cls: 'sun', html: il(t.plaka) + '<b>' + nf0.format(t.v) + '</b>' })));
      return { title: 'Güneş: güney ve doğu yükseliyor', value: nf0.format(t3[0].v), unit: 't CO₂ / MW · yıl · ' + il(t3[0].plaka),
        text: 'Yükseklik ve renk: o ile kurulan 1 MW güneş panelinin yılda önlediği CO₂. İller arasındaki fark, ilin aldığı güneşten gelir; en iyi il ile en zayıf il arasında %' +
          nf0.format((t3[0].v / Math.min(...margS) - 1) * 100) + ' fark var.',
        foot: 'İlk megavat için yıllık etki · büyük eklemelerde şebeke doyar' };
    }
  },
  {
    enter() {
      const n = norm(margW);
      setTargets(pk => ({ h: 0.08 + 1.9 * Math.pow(n(margW[pk - 1]), 1.3), lift: 0, color: ramp(n(margW[pk - 1])), emis: BLACK.clone() }));
      pillarH.tgt = 0; moveCamera(...CAM.west());
      const t3 = top(margW, 3), med = Array.from(margW).sort((a, b) => a - b)[40];
      setLabels(t3.map(t => ({ plaka: t.plaka, html: il(t.plaka) + '<b>' + nf0.format(t.v) + '</b>' })));
      const pts = D.provinces.some(p => p.wind_points > 0);
      return { title: 'Rüzgâr bambaşka bir harita çiziyor', value: nf0.format(t3[0].v), unit: 't CO₂ / MW · yıl · ' + il(t3[0].plaka),
        text: `Rüzgârda iller arası fark çok daha büyük: ${il(t3[0].plaka)}, ortanca ilin ${nf1.format(t3[0].v / med)} katı. Öne çıkanlar: ${t3.map(t => il(t.plaka)).join(', ')}.`,
        foot: windNote() };
    }
  },
  {
    enter() {
      setTargets(() => ({ h: 0.05, lift: 0, color: DIM.clone(), emis: BLACK.clone() }));
      pillarH.tgt = 2.6; setLabels([akkuyuLabel()]); moveCamera(...CAM.south());
      return { title: 'Nükleer: Akkuyu her saat aynı', value: nf2.format(Rn.avoided_mt), unit: 'Mt CO₂ / yıl', hit: true,
        text: `Akkuyu'nun ${BEST.akkuyuUnits} ünitesi (${fmtMW(Rn.nuclear_mw)}) yılın her saati sabit üretir: kapasite faktörü %${nf0.format(E.nuclearCF() * 100)}, yılda ${nf1.format(Rn.added_mwh / 1e6)} TWh.`,
        foot: `Şebekenin yerinden edemediği üretim (üretim fazlası): ${nf0.format(Rn.surplus_mwh / 1000)} GWh/yıl` };
    }
  },
  {
    enter() {
      const fin = () => {
        const a = best.add;
        setTargets(pk => {
          const x = a[pk];
          if (!x) return { h: 0.05, lift: 0, color: DIM.clone(), emis: BLACK.clone() };
          const mw = x.solar + x.wind, isW = x.wind >= x.solar;
          return { h: 0.15 + mw / 1000 * 0.45, lift: 0.55, color: (isW ? HIT : SUN).clone(), emis: (isW ? HIT : SUN).clone().multiplyScalar(0.35) };
        });
        pillarH.tgt = 2.6; moveCamera(...CAM.home());
        setLabels(Object.keys(a).map(k => ({ plaka: +k, cls: a[k].wind >= a[k].solar ? '' : 'sun',
          html: il(+k) + '<b>' + fmtMW(a[k].solar + a[k].wind) + ' ' + (a[k].wind >= a[k].solar ? 'rüzgâr' : 'güneş') + '</b>' })).concat([akkuyuLabel()]));
        const R = best.R;
        const techs = [R.wind_mw > 0 ? 'rüzgâr' : null, R.solar_mw > 0 ? 'güneş' : null].filter(Boolean).join(' ve ');
        return { title: 'Önerimiz: Akkuyu + doğru illerde ' + techs, value: nf2.format(R.avoided_mt), unit: 'Mt CO₂ / yıl', hit: true, next: 'Sen dene →',
          text: `Akkuyu ${BEST.akkuyuUnits} ünite + ${fmtMW(BEST.budgetMW)} güneş ve rüzgâr, matematiksel optimizasyonla ${Object.keys(a).length} ile yerleşti. Şebeke yoğunluğu ${nf0.format(R.intensity_before)} → ${nf0.format(R.intensity_after)} g CO₂/kWh.`,
          foot: `Bedeli: üretim fazlası ${nf0.format(Rn.surplus_mwh / 1000)} → ${nf0.format(R.surplus_mwh / 1000)} GWh; esneklik ve depolama ihtiyacı büyür. Varsayım: il + teknoloji başına en çok ${fmtMW(BEST.capMW)}.` };
      };
      if (best) return fin();
      bestPromise.then(() => { if (chapter === 4) show(4); });
      return { title: 'Önerimiz hesaplanıyor…', value: '…', unit: '', text: '8.760 saatlik şebekede 100 MW adımlarla en iyi il ve teknoloji aranıyor.', foot: '' };
    }
  }
];
function windNote() {
  const m = D.profiles && D.profiles.meta, c = m && m.wind_calibration;
  if (c && c.label_tr) return c.label_tr;
  return 'Rüzgâr: ERA5 yeniden analiz verisi; iller arası sıralama içindir, saha ölçümü değildir.';
}
function akkuyuLabel() {
  const s = akkuyu();
  const [x, y] = proj(s.lon, s.lat);
  return { x, z: -y, yw: () => pillarH.cur + 0.2, html: 'Akkuyu<b>' + fmtMW(BEST.akkuyuUnits * UNIT_MW) + ' nükleer</b>' };
}
const akkuyu = () => (D.nuclearSites || []).find(s => s.id === 'akkuyu') || { lon: 33.54, lat: 36.14 };

let chapter = 0, mode = 'story';
function show(i) {
  chapter = Math.max(0, Math.min(chapters.length - 1, i));
  const c = chapters[chapter].enter();
  $('st-num').textContent = String(chapter + 1).padStart(2, '0');
  $('st-title').textContent = c.title;
  $('st-text').textContent = c.text;
  $('st-value').textContent = c.value; $('st-value').classList.toggle('is-hit', !!c.hit);
  $('st-unit').textContent = c.unit;
  $('st-foot').textContent = c.foot || '';
  const nx = $('next'); nx.textContent = c.next || 'Devam →'; nx.classList.toggle('is-hit', !!c.next);
  $('prev').disabled = chapter === 0;
  $('dots').innerHTML = chapters.map((_, j) => '<i class="' + (j === chapter ? 'on' : '') + '"></i>').join('');
}

/* ---------- Sen dene ---------- */
const play = { add: {}, units: 0, kind: 'solar' };
function playScenario() { return { add: play.add, nuclearMW: play.units * UNIT_MW }; }
function enterPlay() {
  mode = 'play';
  $('story').hidden = true; $('hud').hidden = false; $('tools').hidden = false;
  moveCamera(...CAM.home());
  renderPlay();
}
function exitPlay() { mode = 'story'; $('story').hidden = false; $('hud').hidden = true; $('tools').hidden = true; show(chapter); }
function renderPlay() {
  const marg = play.kind === 'wind' ? margW : margS, n = norm(marg);
  setTargets(pk => {
    const a = play.add[pk];
    if (a && a.solar + a.wind > 0) {
      const isW = a.wind >= a.solar, c = (isW ? HIT : SUN);
      return { h: 0.2 + (a.solar + a.wind) / 1000 * 0.5, lift: 0.35, color: c.clone(), emis: c.clone().multiplyScalar(0.3) };
    }
    return { h: 0.05 + 0.35 * n(marg[pk - 1]), lift: 0, color: ramp(0.15 + 0.85 * n(marg[pk - 1])).multiplyScalar(0.7), emis: BLACK.clone() };
  }, false);
  pillarH.tgt = play.units * 0.65;
  const ls = Object.keys(play.add).map(k => {
    const a = play.add[k], parts = [];
    if (a.wind) parts.push(fmtMW(a.wind) + ' rüzgâr'); if (a.solar) parts.push(fmtMW(a.solar) + ' güneş');
    return { plaka: +k, cls: a.wind >= a.solar ? '' : 'sun', html: il(+k) + '<b>' + parts.join(' + ') + '</b>' };
  });
  if (play.units) { const l = akkuyuLabel(); l.html = 'Akkuyu<b>' + play.units + ' ünite</b>'; ls.push(l); }
  setLabels(ls);
  const R = E.evaluate(playScenario());
  $('h-avoided').textContent = nf2.format(R.avoided_mt) + ' Mt';
  $('h-ci').textContent = nf0.format(R.intensity_before) + ' → ' + nf0.format(R.intensity_after) + ' g';
  $('h-surplus').textContent = nf0.format(R.surplus_mwh / 1000) + ' GWh';
  const tot = Object.values(play.add).reduce((s, a) => s + a.solar + a.wind, 0) + play.units * UNIT_MW;
  $('h-vs').textContent = tot ? `Toplam ${fmtMW(tot)} · bizim çözümün %${best ? nf0.format(R.avoided_t / best.R.avoided_t * 100) : '…'}'i` : 'Bir ile tıklayarak başla';
}
function changeProv(pk, d) {
  const a = play.add[pk] || (play.add[pk] = { solar: 0, wind: 0 });
  a[play.kind] = Math.max(0, a[play.kind] + d);
  if (!a.solar && !a.wind) delete play.add[pk];
  renderPlay();
}

/* ---------- Fare ---------- */
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let downAt = null;
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const objs = pillar ? meshes.concat([pillar]) : meshes;
  const hit = ray.intersectObjects(objs, false)[0];
  return hit ? hit.object : null;
}
canvas.addEventListener('pointermove', e => {
  if (!D) return;
  const o = pick(e), tip = $('tip');
  hovered = o && o.userData.plaka ? o : null;
  canvas.classList.toggle('is-pointer', !!o && mode === 'play');
  if (!o) { tip.hidden = true; return; }
  let html;
  if (o.userData.pillar) html = `<b>Akkuyu</b><br><span>${mode === 'play' ? 'tıkla: +1 ünite (1,2 GW)' : 'nükleer, sabit üretim'}</span>`;
  else {
    const pk = o.userData.plaka, a = play.add[pk];
    html = `<b>${il(pk)}</b><br><span>Güneş</span> ${nf0.format(margS[pk - 1])} · <span>Rüzgâr</span> ${nf0.format(margW[pk - 1])} t CO₂/MW·yıl`;
    if (mode === 'play') html += a ? `<br>${fmtMW(a.solar + a.wind)} eklendi` : `<br><span>tıkla: +100 MW ${play.kind === 'wind' ? 'rüzgâr' : 'güneş'}</span>`;
  }
  tip.innerHTML = html; tip.hidden = false;
  tip.style.left = Math.min(innerWidth - 200, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
});
canvas.addEventListener('pointerleave', () => { $('tip').hidden = true; hovered = null; });
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downAt || Math.abs(e.clientX - downAt[0]) + Math.abs(e.clientY - downAt[1]) > 6) return; // sürükleme
  const o = pick(e); if (!o) return;
  if (mode !== 'play') { enterPlay(); }
  if (o.userData.pillar) { if (e.button === 2) play.units = Math.max(0, play.units - 1); else play.units = (play.units + 1) % (BEST.akkuyuUnits + 1); renderPlay(); return; }
  changeProv(o.userData.plaka, e.button === 2 ? -BLOCK : BLOCK);
});
canvas.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- Düğmeler ---------- */
$('next').addEventListener('click', () => chapter < chapters.length - 1 ? show(chapter + 1) : enterPlay());
$('prev').addEventListener('click', () => show(chapter - 1));
addEventListener('keydown', e => {
  if (mode !== 'story') return;
  if (e.key === 'ArrowRight') $('next').click();
  if (e.key === 'ArrowLeft') show(chapter - 1);
});
document.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => {
  play.kind = b.dataset.kind;
  document.querySelectorAll('.chip').forEach(x => x.classList.toggle('is-on', x === b));
  renderPlay();
}));
$('t-reset').addEventListener('click', () => { play.add = {}; play.units = 0; renderPlay(); });
$('t-best').addEventListener('click', () => {
  if (!best) return;
  play.add = JSON.parse(JSON.stringify(best.add)); play.units = BEST.akkuyuUnits; renderPlay();
});
$('t-story').addEventListener('click', exitPlay);

/* ---------- Başlat ---------- */
Sim.data.load().then(data => {
  D = data; E.init(D);
  const b = $('badge');
  if (D.isMock) { b.textContent = 'ÖRNEK VERİ: gerçek sonuç değildir'; b.classList.add('is-mock'); }
  else b.textContent = '2023 şebeke verisi · model tahmini';
  margS = E.marginal('solar'); margW = E.marginal('wind');
  R0 = E.evaluate({ add: {}, nuclearMW: 0 });
  Rn = E.evaluate({ add: {}, nuclearMW: BEST.akkuyuUnits * UNIT_MW });
  buildMap(D.geojson, D.provinces);
  buildPillar(akkuyu());
  resize();
  camera.position.set(...CAM.home()[0].map(v => v * 1.6)); controls.target.set(...CAM.home()[1]);
  requestAnimationFrame(frame);
  show(0);
  setTimeout(() => $('loader').classList.add('done'), 300);
  bestPromise = E.optimize({ budgetMW: BEST.budgetMW, blockMW: BLOCK, capMW: BEST.capMW, nuclearMW: BEST.akkuyuUnits * UNIT_MW })
    .then(add => { best = { add, R: E.evaluate({ add, nuclearMW: BEST.akkuyuUnits * UNIT_MW }) }; if (mode === 'play') renderPlay(); });
}).catch(err => { console.error(err); $('loader').textContent = 'Veri yüklenemedi: ' + (err && err.message || err); });

window.__draftA = { show, enterPlay, play, get best() { return best; }, P };
