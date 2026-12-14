/* ==========================================================================
   Taslak B — "Canlı Gün" (Three.js r160 3B Türkiye Haritası)
   - Ortak motor: window.Sim.data / window.Sim.engine (../../data/ gerçek veri)
   - Palet: Siyah (#0a0a0b/#141416), Sonbahar (#2a1608..#ffd27a), Macenta (#ff3d7f)
   - 81 il GeoJSON -> THREE.Shape -> ExtrudeGeometry
   - 24 saat boyunca nefes alan yükselti + renk + dönen güneş ışığı + macenta kuleler
   ========================================================================== */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Sim = window.Sim;

// Projeksiyon sabitleri (sözleşmeye birebir uyumlu)
const COS39 = Math.cos((39 * Math.PI) / 180);
const SCALE_XY = 1.42; // 3B sahne ölçeği (Türkiye ~20 birim genişlik)
const BASE_DEPTH = 0.24;
const CLICK_BLOCK_MW = 200;
const UNIT_MW = 1200;

// Sonbahar renk rampası (6 basamak) + tek vurucu renk (sıcak macenta)
const AUTUMN_HEX = [0x2a1608, 0x6b2e0e, 0xb4471a, 0xe2711d, 0xf4a43a, 0xffd27a];
const AUTUMN_COLORS = AUTUMN_HEX.map((h) => new THREE.Color(h));
const ACCENT_COLOR = new THREE.Color(0xff3d7f);
const NIGHT_TINT = new THREE.Color(0x160f0c);

const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Uygulama durumu
const state = {
  D: null,
  R: null,
  tech: 'solar',           // 'solar' | 'wind'
  nuclearUnits: 0,         // 0 veya 4 (Akkuyu 4,8 GW)
  add: {},                 // { [plaka]: { solar: MW, wind: MW } }
  hour: 12.0,              // sürekli saat 0..24
  playing: true,
  speed: 1.5,              // saat / saniye (16 sn'de tam gün)
  hoveredPlaka: null,
  busy: false,
  dailyCF: null,           // Array(81) -> { solar[24], wind[24] }
  marginalSolar: null,
  marginalWind: null
};

// 3B Sahne nesneleri
let renderer, scene, camera, controls, sunLight, rimLight, ambientLight;
let mapGroup, siteGroup, pillarGroup;
const provinceMeshes = [];         // { plaka, mesh, borderLine, baseMat, centroid, targetScaleZ, curScaleZ, curColor, targetColor }
const meshByPlaka = new Map();
const capacityPillars = new Map(); // plaka -> THREE.Mesh (macenta dikey sütun)
let akkuyuBeacon = null;

// Raycaster & etkileşim
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2(-9, -9);
let pointerDownPos = { x: 0, y: 0 };
let isDraggingDial = false;

// DOM referansları
const hostEl = document.getElementById('scene-host');
const hoverEl = document.getElementById('map-hover');
const dialSvg = document.getElementById('clock-dial');
const dialHourEl = document.getElementById('dial-hour');
const dialPhaseEl = document.getElementById('dial-phase');
const btnPlay = document.getElementById('btn-play');
const btnNuclear = document.getElementById('btn-nuclear');
const nuclearTxt = document.getElementById('nuclear-txt');
const btnOptimize = document.getElementById('btn-optimize');
const btnClear = document.getElementById('btn-clear');
const loaderEl = document.getElementById('loader');
const loaderTextEl = document.getElementById('loader-text');
const dataStatusEl = document.getElementById('data-status');
const addedSummaryEl = document.getElementById('added-summary');
const windCalibEl = document.getElementById('wind-calib');
const storyCaptionEl = document.getElementById('story-caption');

const mAvoidedEl = document.getElementById('m-avoided');
const mCiEl = document.getElementById('m-ci');
const mSurplusEl = document.getElementById('m-surplus');

/* ==========================================================================
   Yardımcılar
   ========================================================================== */

function projectLonLat(lon, lat) {
  return [
    (lon - 35) * COS39 * SCALE_XY,
    (lat - 39) * SCALE_XY
  ];
}

function sampleAutumn(t, outColor) {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (AUTUMN_COLORS.length - 1);
  const i0 = Math.floor(scaled);
  const i1 = Math.min(AUTUMN_COLORS.length - 1, i0 + 1);
  const f = scaled - i0;
  return outColor.copy(AUTUMN_COLORS[i0]).lerp(AUTUMN_COLORS[i1], f);
}

function interp24(arr, hourFloat) {
  const h = ((hourFloat % 24) + 24) % 24;
  const h0 = Math.floor(h);
  const h1 = (h0 + 1) % 24;
  const f = h - h0;
  return arr[h0] * (1 - f) + arr[h1] * f;
}

function fmtMW(mw) {
  if (!mw) return '0 MW';
  return mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW';
}

function phaseLabel(h) {
  const hr = Math.floor(((h % 24) + 24) % 24);
  if (hr < 5) return 'Gece tabanı';
  if (hr < 8) return 'Gün doğumu';
  if (hr < 11) return 'Sabah artışı';
  if (hr < 15) return 'Öğle zirvesi';
  if (hr < 18) return 'İkindi geçişi';
  if (hr < 21) return 'Akşam puantı';
  return 'Gece rüzgârı';
}

function extractPlaka(feat) {
  const p = (feat && feat.properties) || {};
  if (typeof p.plaka === 'number') return p.plaka;
  if (typeof p.plaka === 'string' && /^\d+$/.test(p.plaka)) return parseInt(p.plaka, 10);
  if (typeof p.shapeISO === 'string') {
    const m = p.shapeISO.match(/TR-(\d{1,2})/i);
    if (m) return parseInt(m[1], 10);
  }
  return null;
}

function totalAddedMW() {
  let s = 0, w = 0;
  for (const k of Object.keys(state.add)) {
    s += state.add[k].solar || 0;
    w += state.add[k].wind || 0;
  }
  return { solar: s, wind: w, nuclear: state.nuclearUnits * UNIT_MW, total: s + w + state.nuclearUnits * UNIT_MW };
}

/* ==========================================================================
   Three.js Sahne Kurulumu
   ========================================================================== */

function fitCameraToViewport() {
  if (!camera || !controls) return;
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  // Dikey/dar ekranlarda tüm 81 ili (20 birim genişlik) eksiksiz çerçevele
  const distFactor = aspect < 1.15 ? (1.15 / Math.max(0.45, aspect)) : 1;
  camera.position.set(0.4, -17.5 * distFactor, 16.5 * distFactor);
  controls.update();
}

function setupScene() {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0a0a0b, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  hostEl.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0a0b, 0.012);

  camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.up.set(0, 0, 1);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.4, -0.4, 0.5);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minPolarAngle = 0.18;
  controls.minDistance = 9;
  controls.maxDistance = 65;
  controls.enablePan = true;
  fitCameraToViewport();

  // Aydınlatma: 24 saat boyunca okunaklı sonbahar tonları + sıcak güneş + macenta kenar yansıması
  ambientLight = new THREE.AmbientLight(0x6e533e, 1.55);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0xffd27a, 0x2a1608, 0.75);
  hemiLight.position.set(0, 0, 20);
  scene.add(hemiLight);

  sunLight = new THREE.DirectionalLight(0xffd27a, 2.35);
  sunLight.position.set(14, -8, 16);
  scene.add(sunLight);

  rimLight = new THREE.DirectionalLight(0xff3d7f, 0.55);
  rimLight.position.set(-14, 10, 6);
  scene.add(rimLight);

  // Çok ince karanlık ızgara tabanı (derinlik referansı, kalabalık yaratmaz)
  const grid = new THREE.GridHelper(48, 32, 0x2a231e, 0x161413);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0.4, -0.2, -0.05);
  scene.add(grid);

  mapGroup = new THREE.Group();
  pillarGroup = new THREE.Group();
  siteGroup = new THREE.Group();
  scene.add(mapGroup);
  scene.add(pillarGroup);
  scene.add(siteGroup);

  window.addEventListener('resize', onResize);
}

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  fitCameraToViewport();
}

/* ==========================================================================
   81 İl 3B Geometri Oluşturma (provinces.geojson -> ExtrudeGeometry)
   ========================================================================== */

function ringToShape(ring) {
  const shape = new THREE.Shape();
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = projectLonLat(ring[i][0], ring[i][1]);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function ringToPath(ring) {
  const path = new THREE.Path();
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = projectLonLat(ring[i][0], ring[i][1]);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
  return path;
}

function buildProvinceShapes(geom) {
  const shapes = [];
  if (!geom) return shapes;
  const polys = geom.type === 'Polygon' ? [geom.coordinates]
    : (geom.type === 'MultiPolygon' ? geom.coordinates : []);

  for (const poly of polys) {
    if (!poly || !poly.length || poly[0].length < 3) continue;
    const outer = ringToShape(poly[0]);
    for (let h = 1; h < poly.length; h++) {
      if (poly[h].length >= 3) outer.holes.push(ringToPath(poly[h]));
    }
    shapes.push(outer);
  }
  return shapes;
}

function buildMapGeometry(D) {
  const features = (D.geojson && D.geojson.features) || [];
  const extrudeSettings = {
    depth: BASE_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.018,
    bevelSegments: 1,
    curveSegments: 1
  };

  for (const feat of features) {
    const plaka = extractPlaka(feat);
    if (!plaka) continue;
    const shapes = buildProvinceShapes(feat.geometry);
    if (!shapes.length) continue;

    const geometry = new THREE.ExtrudeGeometry(shapes, extrudeSettings);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(AUTUMN_HEX[0]),
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.35,
      roughness: 0.52,
      metalness: 0.14
    });

    const mesh = new THREE.Mesh(geometry, mat);
    mesh.userData.plaka = plaka;

    // İnce karanlık sınır çizgisi (il ayrımı için)
    const edges = new THREE.EdgesGeometry(geometry, 35);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x0a0a0b,
      transparent: true,
      opacity: 0.65
    });
    const borderLine = new THREE.LineSegments(edges, lineMat);
    mesh.add(borderLine);

    mapGroup.add(mesh);

    const prov = D.provinces[plaka - 1];
    const centroid = prov ? projectLonLat(prov.lon, prov.lat) : [0, 0];

    const record = {
      plaka,
      mesh,
      borderLine,
      mat,
      centroid,
      curScaleZ: 1,
      targetScaleZ: 1,
      curColor: new THREE.Color(AUTUMN_HEX[0]),
      targetColor: new THREE.Color(AUTUMN_HEX[0]),
      curEmissive: new THREE.Color(0x000000),
      targetEmissive: new THREE.Color(0x000000)
    };
    provinceMeshes.push(record);
    meshByPlaka.set(plaka, record);
  }

  // Akkuyu Nükleer Sütunu (sabit saha işareti — 4 ünite açılınca macenta ışık kulesi yükselir)
  const akkuyuSite = (D.nuclearSites || []).find((s) => s.id === 'akkuyu') || { lon: 33.541, lat: 36.144 };
  const [ax, ay] = projectLonLat(akkuyuSite.lon, akkuyuSite.lat);
  const beaconGeo = new THREE.CylinderGeometry(0.14, 0.22, 1, 16);
  beaconGeo.rotateX(Math.PI / 2);
  beaconGeo.translate(0, 0, 0.5);
  const beaconMat = new THREE.MeshStandardMaterial({
    color: ACCENT_COLOR,
    emissive: ACCENT_COLOR,
    emissiveIntensity: 0.75,
    roughness: 0.25,
    metalness: 0.3
  });
  akkuyuBeacon = new THREE.Mesh(beaconGeo, beaconMat);
  akkuyuBeacon.position.set(ax, ay, 0.25);
  akkuyuBeacon.scale.set(1, 1, 0.001);
  akkuyuBeacon.visible = false;
  siteGroup.add(akkuyuBeacon);

  // Akkuyu taban halkası (her zaman hafifçe görünen aday saha işareti)
  const ringGeo = new THREE.RingGeometry(0.24, 0.31, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff3d7f,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.55
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.set(ax, ay, 0.32);
  siteGroup.add(ringMesh);
}

/* ==========================================================================
   Portföydeki İller İçin 3B Macenta Kapasite Sütunları
   ========================================================================== */

const sharedPillarGeo = (() => {
  const g = new THREE.CylinderGeometry(0.085, 0.12, 1, 12);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, 0.5);
  return g;
})();

function syncCapacityPillars() {
  // Önce mevcut olmayanları gizle
  for (const [pk, mesh] of capacityPillars.entries()) {
    const a = state.add[pk];
    const mw = a ? (a.solar || 0) + (a.wind || 0) : 0;
    if (mw <= 0) {
      mesh.visible = false;
      mesh.userData.targetHeight = 0.001;
    }
  }

  // Eklenen her il için ince parlayan macenta sütun
  for (const k of Object.keys(state.add)) {
    const pk = +k;
    const a = state.add[k];
    const mw = (a.solar || 0) + (a.wind || 0);
    if (mw <= 0) continue;
    const rec = meshByPlaka.get(pk);
    if (!rec) continue;

    let pillar = capacityPillars.get(pk);
    if (!pillar) {
      const mat = new THREE.MeshStandardMaterial({
        color: ACCENT_COLOR,
        emissive: ACCENT_COLOR,
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.25
      });
      pillar = new THREE.Mesh(sharedPillarGeo, mat);
      pillar.position.set(rec.centroid[0], rec.centroid[1], 0);
      pillar.scale.set(1, 1, 0.01);
      pillar.userData.curHeight = 0.01;
      pillarGroup.add(pillar);
      capacityPillars.set(pk, pillar);
    }
    pillar.visible = true;
    pillar.userData.targetHeight = 0.55 + Math.min(2.8, (mw / 2000) * 2.4);
  }
}

/* ==========================================================================
   24 Saatlik Dairesel Zaman Kadranı (SVG + Sürükleme)
   ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  return el;
}

function buildClockDial() {
  dialSvg.innerHTML = '';
  const cx = 90, cy = 90, rOuter = 76, rInner = 64;

  // Arka halka
  dialSvg.appendChild(svgEl('circle', {
    cx, cy, r: 70, fill: 'none', stroke: 'rgba(243,236,226,0.10)', 'stroke-width': 8
  }));

  // 24 saatlik dilim çubukları (veri güncellenince renk/uzunluk alır)
  const gTicks = svgEl('g', { id: 'dial-ticks' });
  for (let h = 0; h < 24; h++) {
    const ang = ((h / 24) * 360 - 90) * (Math.PI / 180);
    const x1 = cx + Math.cos(ang) * rInner;
    const y1 = cy + Math.sin(ang) * rInner;
    const x2 = cx + Math.cos(ang) * rOuter;
    const y2 = cy + Math.sin(ang) * rOuter;
    gTicks.appendChild(svgEl('line', {
      x1: x1.toFixed(1), y1: y1.toFixed(1),
      x2: x2.toFixed(1), y2: y2.toFixed(1),
      stroke: '#6b2e0e', 'stroke-width': h % 6 === 0 ? 3.2 : 2,
      'stroke-linecap': 'round', 'data-h': h
    }));
  }
  dialSvg.appendChild(gTicks);

  // 4 ana saat etiketi (00, 06, 12, 18)
  const labels = [
    { t: '00', x: 90, y: 11 },
    { t: '06', x: 171, y: 94 },
    { t: '12', x: 90, y: 176 },
    { t: '18', x: 10, y: 94 }
  ];
  for (const lb of labels) {
    const txt = svgEl('text', {
      x: lb.x, y: lb.y, 'text-anchor': 'middle',
      fill: '#a39a8f', 'font-size': '9.5', 'font-family': 'IBM Plex Sans, sans-serif'
    });
    txt.textContent = lb.t;
    dialSvg.appendChild(txt);
  }

  // Aktif saat kolu (macenta nokta)
  dialSvg.appendChild(svgEl('circle', {
    id: 'dial-knob', cx: 90, cy: 160, r: 6.5,
    fill: '#ff3d7f', stroke: '#0a0a0b', 'stroke-width': 2
  }));
}

function updateClockDialAppearance() {
  const h = ((state.hour % 24) + 24) % 24;
  const ang = ((h / 24) * 360 - 90) * (Math.PI / 180);
  const knob = document.getElementById('dial-knob');
  if (knob) {
    knob.setAttribute('cx', (90 + Math.cos(ang) * 70).toFixed(1));
    knob.setAttribute('cy', (90 + Math.sin(ang) * 70).toFixed(1));
  }

  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  dialHourEl.textContent = String(hh).padStart(2, '0') + ':' + String(mm >= 30 ? 30 : 0).padStart(2, '0');
  dialPhaseEl.textContent = phaseLabel(h);
  dialSvg.setAttribute('aria-valuenow', String(hh));

  // 24 saatlik çubukları günlük üretim fazlası / eklenen temiz güç ile boya
  const gTicks = document.getElementById('dial-ticks');
  if (gTicks && state.R && state.R.daily) {
    const d = state.R.daily;
    const maxAdd = Math.max(1, ...d.added);
    const lines = gTicks.children;
    for (let i = 0; i < 24; i++) {
      const line = lines[i];
      if (!line) continue;
      if (d.surplus[i] > 20) {
        line.setAttribute('stroke', '#ff3d7f');
      } else {
        const norm = Math.min(1, d.added[i] / maxAdd);
        const colIdx = Math.min(5, Math.floor(norm * 5.99));
        line.setAttribute('stroke', '#' + AUTUMN_HEX[colIdx].toString(16).padStart(6, '0'));
      }
    }
  }
}

function setHourFromPointer(evt) {
  const rect = dialSvg.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = evt.clientX - cx;
  const dy = evt.clientY - cy;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  if (deg < 0) deg += 360;
  state.hour = (deg / 360) * 24;
  state.playing = false;
  btnPlay.textContent = 'Oynat';
  updateClockDialAppearance();
  updateInstantReadout();
}

/* ==========================================================================
   Motor Değerlendirme ve HUD Güncelleme
   ========================================================================== */

function evaluatePortfolio() {
  state.R = Sim.engine.evaluate({
    add: state.add,
    nuclearMW: state.nuclearUnits * UNIT_MW
  });
  syncCapacityPillars();
  updateStaticReadout();
  updateInstantReadout();
  updateClockDialAppearance();
}

function updateStaticReadout() {
  const R = state.R;
  if (!R) return;
  mAvoidedEl.textContent = nf2.format(R.avoided_mt) + ' Mt/yıl';

  const sums = totalAddedMW();
  const parts = [];
  if (sums.nuclear) parts.push(fmtMW(sums.nuclear) + ' Akkuyu');
  if (sums.solar) parts.push(fmtMW(sums.solar) + ' güneş');
  if (sums.wind) parts.push(fmtMW(sums.wind) + ' rüzgâr');
  addedSummaryEl.textContent = parts.length ? parts.join(' + ') : '0 MW eklendi';

  const nucOn = state.nuclearUnits > 0;
  btnNuclear.classList.toggle('is-on', nucOn);
  btnNuclear.setAttribute('aria-pressed', nucOn ? 'true' : 'false');
  nuclearTxt.textContent = nucOn ? 'Akkuyu 4,8 GW' : 'Akkuyu 0 GW';

  // Hikâye cümlesi portföyün durumunu 1 satırda özetler
  const nProv = Object.keys(state.add).length;
  if (sums.total === 0) {
    storyCaptionEl.textContent = 'Harita şu an 81 ilin saatlik potansiyelini soluyor · herhangi bir ile tıklayıp +200 MW ekle.';
  } else {
    storyCaptionEl.textContent =
      fmtMW(sums.total) + ' temiz kapasite (' + nProv + ' il' + (sums.nuclear ? ' + Akkuyu' : '') +
      ') · haritaya tıkla ekle, sağ tıkla azalt.';
  }
}

function updateInstantReadout() {
  const R = state.R;
  if (!R || !R.daily) return;
  const ciBefore = interp24(R.daily.ci_before, state.hour);
  const ciAfter = interp24(R.daily.ci_after, state.hour);
  const surplusMW = interp24(R.daily.surplus, state.hour);

  mCiEl.textContent = nf0.format(ciBefore) + ' → ' + nf0.format(ciAfter) + ' g/kWh';
  mSurplusEl.textContent = surplusMW >= 1000
    ? nf1.format(surplusMW / 1000) + ' GW'
    : nf0.format(surplusMW) + ' MW';
  mSurplusEl.classList.toggle('is-alert', surplusMW > 80);
}

/* ==========================================================================
   3B Animasyon Döngüsü (Nefes Alan Harita + Dönen Güneş + Macenta Sütunlar)
   ========================================================================== */

let lastFrameTs = performance.now();
const tmpColor = new THREE.Color();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrameTs) / 1000);
  lastFrameTs = now;

  if (state.playing && !isDraggingDial) {
    state.hour = (state.hour + dt * state.speed) % 24;
    updateClockDialAppearance();
    updateInstantReadout();
  }

  // Güneş ışığı 24 saat boyunca doğudan batıya kavis çizer (gece de harita sıcak kehribar silüetini korur)
  const sunAngle = ((state.hour - 6) / 12) * Math.PI; // 06:00 doğu, 12:00 tepe, 18:00 batı
  const sunUp = Math.max(0, Math.sin(sunAngle));
  sunLight.position.set(
    -Math.cos(sunAngle) * 18,
    -6 - sunUp * 6,
    8 + sunUp * 14
  );
  sunLight.intensity = 1.25 + sunUp * 1.45;
  ambientLight.intensity = 1.35 + sunUp * 0.4;

  // Anlık üretim fazlası yüksekse kenar ışığı sıcak macenta nabzı verir
  const instantSurplus = state.R && state.R.daily ? interp24(state.R.daily.surplus, state.hour) : 0;
  const surplusFactor = Math.min(1, instantSurplus / 1800);
  rimLight.intensity = 0.42 + surplusFactor * 1.0;

  // 81 ilin yükseltisini ve sonbahar rengini akıcı güncelle
  const lerpK = 1 - Math.exp(-dt * 8);
  for (let i = 0; i < provinceMeshes.length; i++) {
    const rec = provinceMeshes[i];
    const cfObj = state.dailyCF ? state.dailyCF[rec.plaka - 1] : null;
    const cfNow = cfObj ? interp24(state.tech === 'wind' ? cfObj.wind : cfObj.solar, state.hour) : 0;

    const added = state.add[rec.plaka];
    const addedMW = added ? (added.solar || 0) + (added.wind || 0) : 0;
    const isHovered = state.hoveredPlaka === rec.plaka;

    // 1) Yükselti: saatlik potansiyel nefes alır + eklenen kapasite ili belirgin yükseltir
    // Rüzgârda ERA5 il merkezi CF'leri 0.05..0.38 bandında olduğu için ölçek 0.34'e göre normalize edilir
    const cfNorm = state.tech === 'wind'
      ? Math.min(1, Math.max(0, (cfNow - 0.02) / 0.34))
      : Math.min(1, cfNow / 0.65);
    const addBoost = addedMW > 0 ? 1.8 + Math.min(5.2, (addedMW / 2000) * 4.6) : 0;
    rec.targetScaleZ = 0.9 + cfNorm * 4.2 + addBoost + (isHovered ? 1.1 : 0);

    // 2) Renk: Sonbahar sarı-turuncu rampası — gece/düşük saatte bile sıcak koyu amber taban görünür
    const rampT = 0.14 + cfNorm * 0.86;
    sampleAutumn(rampT, tmpColor);
    if (addedMW > 0) {
      tmpColor.lerp(ACCENT_COLOR, 0.36 + surplusFactor * 0.22);
    }
    rec.targetColor.copy(tmpColor);

    // 3) Emissive parıltı (hover veya eklenmiş kapasite veya yüksek CF)
    if (isHovered) {
      rec.targetEmissive.copy(ACCENT_COLOR).multiplyScalar(0.55);
    } else if (addedMW > 0) {
      rec.targetEmissive.copy(ACCENT_COLOR).multiplyScalar(0.22 + surplusFactor * 0.28);
    } else {
      rec.targetEmissive.copy(rec.targetColor).multiplyScalar(0.10 + cfNorm * 0.22);
    }

    rec.curScaleZ += (rec.targetScaleZ - rec.curScaleZ) * lerpK;
    rec.curColor.lerp(rec.targetColor, lerpK);
    rec.curEmissive.lerp(rec.targetEmissive, lerpK);

    rec.mesh.scale.z = rec.curScaleZ;
    rec.mat.color.copy(rec.curColor);
    rec.mat.emissive.copy(rec.curEmissive);

    // Portföy sütununu ilin üst yüzeyine oturt
    const pillar = capacityPillars.get(rec.plaka);
    if (pillar && pillar.visible) {
      const topZ = BASE_DEPTH * rec.curScaleZ + 0.02;
      pillar.position.z = topZ;
      pillar.userData.curHeight += (pillar.userData.targetHeight - pillar.userData.curHeight) * lerpK;
      pillar.scale.z = pillar.userData.curHeight;
    }
  }

  // Akkuyu nükleer kulesi animasyonu
  if (akkuyuBeacon) {
    const targetH = state.nuclearUnits > 0 ? 0.9 + state.nuclearUnits * 0.55 : 0.001;
    akkuyuBeacon.visible = state.nuclearUnits > 0 || akkuyuBeacon.scale.z > 0.04;
    if (akkuyuBeacon.visible) {
      akkuyuBeacon.scale.z += (targetH - akkuyuBeacon.scale.z) * lerpK;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

/* ==========================================================================
   Harita Etkileşimleri (Hover, Sol Tık +200 MW, Sağ Tık -200 MW)
   ========================================================================== */

function pickProvince(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(mapGroup.children, false);
  return hits.length ? hits[0].object.userData.plaka : null;
}

function updateHoverCard(plaka, clientX, clientY) {
  if (!plaka || !state.D) {
    hoverEl.hidden = true;
    hostEl.classList.remove('is-hovering');
    return;
  }
  hostEl.classList.add('is-hovering');
  const prov = state.D.provinces[plaka - 1];
  const cfObj = state.dailyCF[plaka - 1];
  const sNow = interp24(cfObj.solar, state.hour) * 100;
  const wNow = interp24(cfObj.wind, state.hour) * 100;
  const marg = state.tech === 'wind' ? state.marginalWind[plaka - 1] : state.marginalSolar[plaka - 1];
  const added = state.add[plaka];
  const addedText = added && (added.solar || added.wind)
    ? [added.solar ? fmtMW(added.solar) + ' güneş' : '', added.wind ? fmtMW(added.wind) + ' rüzgâr' : ''].filter(Boolean).join(' + ')
    : 'Henüz yok';

  hoverEl.innerHTML =
    '<strong><span>' + String(plaka).padStart(2, '0') + ' ' + prov.il + '</span></strong>' +
    '<div class="mh-row"><span>Anlık güneş / rüzgâr KF</span><span>%' + nf0.format(sNow) + ' / %' + nf0.format(wNow) + '</span></div>' +
    '<div class="mh-row"><span>1 MW yıllık etki (model)</span><span>' + nf0.format(marg) + ' t CO₂</span></div>' +
    '<div class="mh-row"><span>Eklenen kapasite</span><span class="' + (added ? 'mh-accent' : '') + '">' + addedText + '</span></div>' +
    '<div class="mh-hint">Sol tık: +200 MW ' + (state.tech === 'wind' ? 'rüzgâr' : 'güneş') + ' · Sağ tık: −200 MW</div>';

  hoverEl.hidden = false;
  const pad = 16;
  const w = hoverEl.offsetWidth || 210;
  const h = hoverEl.offsetHeight || 110;
  const left = clientX + pad + w > window.innerWidth ? clientX - w - pad : clientX + pad;
  const top = clientY + pad + h > window.innerHeight ? clientY - h - pad : clientY + pad;
  hoverEl.style.left = Math.max(8, left) + 'px';
  hoverEl.style.top = Math.max(8, top) + 'px';
}

function adjustProvince(plaka, deltaMW) {
  const cur = state.add[plaka] || { solar: 0, wind: 0 };
  const nextVal = Math.max(0, (cur[state.tech] || 0) + deltaMW);
  cur[state.tech] = nextVal;
  if (cur.solar <= 0 && cur.wind <= 0) delete state.add[plaka];
  else state.add[plaka] = cur;
  evaluatePortfolio();
}

function bindEvents() {
  const dom = renderer.domElement;

  dom.addEventListener('pointermove', (e) => {
    const pk = pickProvince(e.clientX, e.clientY);
    state.hoveredPlaka = pk;
    updateHoverCard(pk, e.clientX, e.clientY);
  });

  dom.addEventListener('pointerleave', () => {
    state.hoveredPlaka = null;
    hoverEl.hidden = true;
    hostEl.classList.remove('is-hovering');
  });

  dom.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  dom.addEventListener('pointerup', (e) => {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 6) return; // kamera sürükleme
    const pk = pickProvince(e.clientX, e.clientY);
    if (!pk) return;
    if (e.button === 0) adjustProvince(pk, CLICK_BLOCK_MW);
    else if (e.button === 2) adjustProvince(pk, -CLICK_BLOCK_MW);
    updateHoverCard(pk, e.clientX, e.clientY);
  });

  dom.addEventListener('contextmenu', (e) => e.preventDefault());

  // Dairesel kadran etkileşimi
  dialSvg.addEventListener('pointerdown', (e) => {
    isDraggingDial = true;
    dialSvg.setPointerCapture(e.pointerId);
    setHourFromPointer(e);
  });
  dialSvg.addEventListener('pointermove', (e) => {
    if (isDraggingDial) setHourFromPointer(e);
  });
  dialSvg.addEventListener('pointerup', (e) => {
    isDraggingDial = false;
    try { dialSvg.releasePointerCapture(e.pointerId); } catch (_) {}
  });
  dialSvg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      state.playing = false; btnPlay.textContent = 'Oynat';
      state.hour = (state.hour + 1) % 24;
      updateClockDialAppearance(); updateInstantReadout();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      state.playing = false; btnPlay.textContent = 'Oynat';
      state.hour = (state.hour + 23) % 24;
      updateClockDialAppearance(); updateInstantReadout();
    }
  });

  btnPlay.addEventListener('click', () => {
    state.playing = !state.playing;
    btnPlay.textContent = state.playing ? 'Duraklat' : 'Oynat';
  });

  // Teknoloji seçici (Güneş / Rüzgâr)
  document.querySelectorAll('[data-tech]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tech = btn.getAttribute('data-tech') === 'wind' ? 'wind' : 'solar';
      document.querySelectorAll('[data-tech]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
  });

  // Akkuyu 4 ünite aç / kapat
  btnNuclear.addEventListener('click', () => {
    state.nuclearUnits = state.nuclearUnits > 0 ? 0 : 4;
    evaluatePortfolio();
  });

  // Önerimiz: Akkuyu 4 ünite + 10 GW matematiksel optimizasyon (2 GW il+teknoloji sınırı)
  btnOptimize.addEventListener('click', async () => {
    if (state.busy) return;
    state.busy = true;
    btnOptimize.disabled = true;
    btnOptimize.textContent = 'Optimize ediliyor…';
    state.nuclearUnits = 4;
    const bestAdd = await Sim.engine.optimize({
      budgetMW: 10000,
      blockMW: 100,
      capMW: 2000,
      nuclearMW: state.nuclearUnits * UNIT_MW,
      onProgress: (f) => {
        btnOptimize.textContent = 'Hesaplanıyor %' + Math.round(f * 100);
      }
    });
    state.add = bestAdd;
    state.busy = false;
    btnOptimize.disabled = false;
    btnOptimize.textContent = 'Önerimiz (10 GW)';
    evaluatePortfolio();
  });

  // Sıfırla
  btnClear.addEventListener('click', () => {
    state.add = {};
    state.nuclearUnits = 0;
    evaluatePortfolio();
  });
}

/* ==========================================================================
   Başlatma Akışı
   ========================================================================== */

async function start() {
  try {
    setupScene();
    buildClockDial();

    loaderTextEl.textContent = '2023 şebeke tepki tablosu ve 81 il profilleri yükleniyor…';
    const D = await Sim.data.load();
    state.D = D;
    Sim.engine.init(D);

    // 81 ilin 24 saatlik ortalama güneş/rüzgâr CF profillerini önbelleğe al (anlık 60fps için)
    state.dailyCF = new Array(81);
    for (let p = 1; p <= 81; p++) {
      state.dailyCF[p - 1] = Sim.engine.provinceDaily(p);
    }
    state.marginalSolar = Sim.engine.marginal('solar');
    state.marginalWind = Sim.engine.marginal('wind');

    if (D.isMock) {
      dataStatusEl.textContent = 'ÖRNEK VERİ';
      dataStatusEl.classList.add('is-mock-text');
    } else {
      dataStatusEl.textContent = '2023 gerçek veri';
    }

    // Fable isteği: rüzgâr kalibrasyon notunu profiles_meta.wind_calibration.label_tr'den göster
    const calibLabel = D.profiles && D.profiles.meta && D.profiles.meta.wind_calibration && D.profiles.meta.wind_calibration.label_tr;
    if (windCalibEl && calibLabel) {
      windCalibEl.textContent = calibLabel;
      windCalibEl.hidden = false;
    }

    loaderTextEl.textContent = '81 il 3B geometrisi oluşturuluyor…';
    buildMapGeometry(D);
    bindEvents();

    // Açılışta boş ekran yerine önerilen senaryoyu hemen hesapla (etkileyici ilk kare)
    loaderTextEl.textContent = 'Önerilen 10 GW + Akkuyu yerleşimi hesaplanıyor…';
    state.nuclearUnits = 4;
    state.add = await Sim.engine.optimize({
      budgetMW: 10000,
      blockMW: 100,
      capMW: 2000,
      nuclearMW: state.nuclearUnits * UNIT_MW
    });
    evaluatePortfolio();

    loaderEl.classList.add('is-done');
    setTimeout(() => { loaderEl.style.display = 'none'; }, 400);

    lastFrameTs = performance.now();
    requestAnimationFrame(animate);
  } catch (err) {
    console.error(err);
    loaderTextEl.textContent = 'Yükleme hatası: ' + (err && err.message ? err.message : err);
  }
}

start();
