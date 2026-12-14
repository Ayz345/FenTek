/* ==========================================================================
   Taslak B (v2 — Sakin Kartografik 3B Türkiye Atlası)
   Kullanıcı geri bildirimlerine göre revize edildi:
   - Varsayılan olarak SAKİN ve DURGUN (sürekli renk/zaman akışı yok)
   - Dengeli, alçak rölyef yükselti (Marmara/İstanbul orantısız yükselmez, dev kule yok)
   - Pembe kaldırıldı; siyah + sonbahar sarı-turuncu ana palet, 3. renk (#5ce1d6) çok ölçülü
   - Şehirlerden çıkan zarif 3B->2B oklar/lider çizgileri (callout leaders)
   - Sol/sağ kenardan açılan bilgi pencereleri (Analiz + Şehir Detayı)
   ========================================================================== */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Sim = window.Sim;

const COS39 = Math.cos((39 * Math.PI) / 180);
const SCALE_XY = 1.40;
const BASE_DEPTH = 0.22;
const CLICK_BLOCK_MW = 200;
const UNIT_MW = 1200;

// Ana palet: Sonbahar sarı-turuncu (6 ton) + ölçülü 3. renk (buzul-teal)
const AUTUMN_HEX = [0x2a1608, 0x6b2e0e, 0xb4471a, 0xe2711d, 0xf4a43a, 0xffd27a];
const AUTUMN_COLORS = AUTUMN_HEX.map((h) => new THREE.Color(h));
const ACCENT_HEX = 0x5ce1d6;
const ACCENT_COLOR = new THREE.Color(ACCENT_HEX);

const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Uygulama durumu (varsayılan: Yıllık ortalama görünüm, durgun/sakin)
const state = {
  D: null,
  R: null,
  tech: 'solar',           // 'solar' | 'wind'
  nuclearUnits: 0,         // 0 veya 4
  add: {},                 // { [plaka]: { solar: MW, wind: MW } }
  hourMode: -1,            // -1 = Yıllık ortalama (sakin, sabit renk); 0..23 = seçili saat
  playing: false,          // Varsayılan DURGUN (göz yormaz)
  playAccum: 0,
  hoveredPlaka: null,
  selectedPlaka: null,
  busy: false,
  dailyCF: null,
  marginalSolar: null,
  marginalWind: null,
  akkuyuPos: [0, 0]
};

// 3B sahne nesneleri
let renderer, scene, camera, controls, sunLight;
let mapGroup, markerGroup;
const provinceMeshes = [];
const meshByPlaka = new Map();
const accentPins = new Map(); // Seçili / eklenmiş illerde sadece ince küçük vurgu noktası (dev kule yok)
let akkuyuPin = null;

// Raycaster & etkileşim
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2(-9, -9);
let pointerDownPos = { x: 0, y: 0 };

// DOM referansları
const hostEl = document.getElementById('scene-host');
const calloutSvg = document.getElementById('callout-lines');
const calloutLayer = document.getElementById('callout-layer');
const hoverEl = document.getElementById('map-hover');

const mAvoidedEl = document.getElementById('m-avoided');
const mCiEl = document.getElementById('m-ci');
const mSurplusEl = document.getElementById('m-surplus');
const storyCaptionEl = document.getElementById('story-caption');

const timePlayBtn = document.getElementById('btn-play');
const timeSlider = document.getElementById('time-slider');
const timeReadout = document.getElementById('time-readout');
const timePhase = document.getElementById('time-phase');

const btnNuclear = document.getElementById('btn-nuclear');
const nuclearTxt = document.getElementById('nuclear-txt');
const btnOptimize = document.getElementById('btn-optimize');
const btnClear = document.getElementById('btn-clear');

const tabLeft = document.getElementById('tab-left');
const tabRight = document.getElementById('tab-right');
const drawerLeft = document.getElementById('drawer-left');
const drawerRight = document.getElementById('drawer-right');
const dPortfolioSummary = document.getElementById('d-portfolio-summary');
const dProvinceList = document.getElementById('d-province-list');
const dFuelBars = document.getElementById('d-fuel-bars');
const drTitle = document.getElementById('dr-title');
const drBody = document.getElementById('dr-body');

const dataStatusEl = document.getElementById('data-status');
const windCalibEl = document.getElementById('wind-calib');
const loaderEl = document.getElementById('loader');
const loaderTextEl = document.getElementById('loader-text');

/* ==========================================================================
   Yardımcılar
   ========================================================================== */

function projectLonLat(lon, lat) {
  return [(lon - 35) * COS39 * SCALE_XY, (lat - 39) * SCALE_XY];
}

function sampleAutumn(t, outColor) {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (AUTUMN_COLORS.length - 1);
  const i0 = Math.floor(scaled);
  const i1 = Math.min(AUTUMN_COLORS.length - 1, i0 + 1);
  return outColor.copy(AUTUMN_COLORS[i0]).lerp(AUTUMN_COLORS[i1], scaled - i0);
}

function fmtMW(mw) {
  if (!mw) return '0 MW';
  return mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW';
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

function phaseText(hr) {
  if (hr < 0) return 'Ortalama';
  if (hr < 6) return 'Gece';
  if (hr < 11) return 'Sabah';
  if (hr < 15) return 'Öğle';
  if (hr < 19) return 'İkindi';
  return 'Akşam';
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
   Three.js Sahne Kurulumu (Sakin Stüdyo Aydınlatması)
   ========================================================================== */

function fitCameraToViewport() {
  if (!camera || !controls) return;
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  const distFactor = aspect < 1.2 ? (1.2 / Math.max(0.48, aspect)) : 1;
  camera.position.set(0.4, -17.2 * distFactor, 17.8 * distFactor);
  controls.update();
}

function setupScene() {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0a0a0b, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  hostEl.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0a0b, 0.011);

  camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.up.set(0, 0, 1);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.4, -0.3, 0.35);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.minPolarAngle = 0.22;
  controls.minDistance = 10;
  controls.maxDistance = 60;
  controls.enablePan = true;
  fitCameraToViewport();

  // Sabit, dingin stüdyo ışığı (yanıp sönmez, renk titremez)
  scene.add(new THREE.AmbientLight(0x6b5848, 1.45));
  const hemi = new THREE.HemisphereLight(0xffdf9e, 0x1d120b, 0.72);
  hemi.position.set(0, 0, 22);
  scene.add(hemi);

  sunLight = new THREE.DirectionalLight(0xffe0a3, 1.85);
  sunLight.position.set(10, -10, 18);
  scene.add(sunLight);

  const backLight = new THREE.DirectionalLight(0x9e8c7a, 0.45);
  backLight.position.set(-14, 12, 8);
  scene.add(backLight);

  const grid = new THREE.GridHelper(46, 30, 0x241f1c, 0x151312);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0.4, -0.2, -0.04);
  scene.add(grid);

  mapGroup = new THREE.Group();
  markerGroup = new THREE.Group();
  scene.add(mapGroup);
  scene.add(markerGroup);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    fitCameraToViewport();
  });
}

/* ==========================================================================
   81 İl 3B Geometri (Alçak, Dengeli Rölyef)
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
    bevelThickness: 0.02,
    bevelSize: 0.014,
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
      color: new THREE.Color(AUTUMN_HEX[1]),
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.28,
      roughness: 0.58,
      metalness: 0.10
    });

    const mesh = new THREE.Mesh(geometry, mat);
    mesh.userData.plaka = plaka;

    const edges = new THREE.EdgesGeometry(geometry, 35);
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x0a0a0b,
      transparent: true,
      opacity: 0.72
    });
    const borderLine = new THREE.LineSegments(edges, borderMat);
    mesh.add(borderLine);

    mapGroup.add(mesh);

    const prov = D.provinces[plaka - 1];
    const centroid = prov ? projectLonLat(prov.lon, prov.lat) : [0, 0];

    const rec = {
      plaka, mesh, mat, borderMat, centroid,
      curScaleZ: 1, targetScaleZ: 1,
      curColor: new THREE.Color(AUTUMN_HEX[1]),
      targetColor: new THREE.Color(AUTUMN_HEX[1]),
      curEmissive: new THREE.Color(0x000000),
      targetEmissive: new THREE.Color(0x000000)
    };
    provinceMeshes.push(rec);
    meshByPlaka.set(plaka, rec);
  }

  // Akkuyu: dev sütun yerine zarif küçük nokta + ince taban halkası (3. renk ölçülü)
  const akkuyuSite = (D.nuclearSites || []).find((s) => s.id === 'akkuyu') || { lon: 33.541, lat: 36.144 };
  state.akkuyuPos = projectLonLat(akkuyuSite.lon, akkuyuSite.lat);
  const [ax, ay] = state.akkuyuPos;

  const pinGeo = new THREE.SphereGeometry(0.14, 16, 16);
  const pinMat = new THREE.MeshBasicMaterial({ color: ACCENT_HEX });
  akkuyuPin = new THREE.Mesh(pinGeo, pinMat);
  akkuyuPin.position.set(ax, ay, 0.55);
  akkuyuPin.visible = false;
  markerGroup.add(akkuyuPin);

  const ringGeo = new THREE.RingGeometry(0.20, 0.25, 28);
  const ringMat = new THREE.MeshBasicMaterial({
    color: ACCENT_HEX, side: THREE.DoubleSide, transparent: true, opacity: 0.55
  });
  const akkuyuRing = new THREE.Mesh(ringGeo, ringMat);
  akkuyuRing.position.set(ax, ay, 0.36);
  markerGroup.add(akkuyuRing);
}

/* ==========================================================================
   Ölçülü Vurgu Noktaları (Dev kuleler yerine ince, alçak pinler)
   ========================================================================== */

const sharedPinGeo = new THREE.SphereGeometry(0.10, 14, 14);
const sharedPinMat = new THREE.MeshBasicMaterial({ color: ACCENT_HEX });

function syncAccentPins() {
  for (const [pk, pin] of accentPins.entries()) {
    const a = state.add[pk];
    const mw = a ? (a.solar || 0) + (a.wind || 0) : 0;
    pin.visible = mw > 0;
  }
  for (const k of Object.keys(state.add)) {
    const pk = +k;
    const a = state.add[k];
    const mw = (a.solar || 0) + (a.wind || 0);
    if (mw <= 0) continue;
    const rec = meshByPlaka.get(pk);
    if (!rec) continue;
    let pin = accentPins.get(pk);
    if (!pin) {
      pin = new THREE.Mesh(sharedPinGeo, sharedPinMat);
      pin.position.set(rec.centroid[0], rec.centroid[1], 0.5);
      markerGroup.add(pin);
      accentPins.set(pk, pin);
    }
    pin.visible = true;
  }
}

/* ==========================================================================
   Hedef Yükselti ve Renk Hesabı (Sakin & Dengeli Rölyef — Marmara taşmaz)
   ========================================================================== */

function computeVisualTargets() {
  if (!state.D) return;
  const vals = state.tech === 'wind' ? state.marginalWind : state.marginalSolar;
  let minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < 81; i++) {
    if (vals[i] < minV) minV = vals[i];
    if (vals[i] > maxV) maxV = vals[i];
  }
  const spanV = Math.max(1, maxV - minV);

  const tmp = new THREE.Color();
  for (let i = 0; i < provinceMeshes.length; i++) {
    const rec = provinceMeshes[i];
    const pk = rec.plaka;
    const added = state.add[pk];
    const addedMW = added ? (added.solar || 0) + (added.wind || 0) : 0;
    const isSel = state.selectedPlaka === pk;
    const isHov = state.hoveredPlaka === pk;

    // Normalize 0..1 değeri: Yıllık modda sabit marjinal CO2 etkisi; saat modunda o saatin CF'i
    let norm;
    if (state.hourMode < 0) {
      norm = (vals[pk - 1] - minV) / spanV;
    } else {
      const cfObj = state.dailyCF[pk - 1];
      const cfNow = (state.tech === 'wind' ? cfObj.wind : cfObj.solar)[state.hourMode] || 0;
      norm = state.tech === 'wind'
        ? Math.min(1, Math.max(0, (cfNow - 0.02) / 0.34))
        : Math.min(1, cfNow / 0.65);
    }

    // DENGELİ ALÇAK RÖLYEF: Tüm iller 1.0..2.35 aralığında; eklenen iller logaritmik/tavanlı max +1.25 kabarır.
    // Böylece İstanbul ve Marmara çevre illeri asla orantısız devasa bloklara dönüşmez!
    const relief = 0.95 + norm * 1.40;
    const addLift = addedMW > 0 ? Math.min(1.25, 0.38 + Math.log1p(addedMW / 500) * 0.55) : 0;
    const focusLift = isSel ? 0.35 : (isHov ? 0.22 : 0);
    rec.targetScaleZ = relief + addLift + focusLift;

    // Renk: Yalnız sıcak sonbahar rampası; 3. renk büyük il yüzeylerini boyamaz (çok ölçülü!)
    sampleAutumn(0.14 + norm * 0.86, tmp);
    rec.targetColor.copy(tmp);

    // Çok hafif parlama sadece seçili/hover ilde veya ekli il sınırında
    if (isSel) {
      rec.targetEmissive.copy(ACCENT_COLOR).multiplyScalar(0.24);
      rec.borderMat.color.setHex(ACCENT_HEX);
      rec.borderMat.opacity = 0.95;
    } else if (isHov) {
      rec.targetEmissive.copy(AUTUMN_COLORS[5]).multiplyScalar(0.22);
      rec.borderMat.color.setHex(0xffd27a);
      rec.borderMat.opacity = 0.9;
    } else if (addedMW > 0) {
      rec.targetEmissive.copy(AUTUMN_COLORS[4]).multiplyScalar(0.12);
      rec.borderMat.color.setHex(ACCENT_HEX);
      rec.borderMat.opacity = 0.65;
    } else {
      rec.targetEmissive.setHex(0x000000);
      rec.borderMat.color.setHex(0x0a0a0b);
      rec.borderMat.opacity = 0.72;
    }
  }
}

/* ==========================================================================
   Şehirlerden Çıkan İnce Oklar / Lider Çizgileri (3B -> 2B Ekran Projeksiyonu)
   ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';
const tmpVec3 = new THREE.Vector3();
let activeCallouts = []; // [{ id, plaka, worldPos, name, sub, isAccent, dx, dy }]

function rebuildCalloutList() {
  activeCallouts = [];
  if (!state.D) return;

  // En büyük paya sahip en fazla 3 portföy ili + varsa seçili il + açıksa Akkuyu
  const addedKeys = Object.keys(state.add)
    .map((k) => ({ pk: +k, s: state.add[k].solar || 0, w: state.add[k].wind || 0 }))
    .filter((x) => x.s + x.w > 0)
    .sort((a, b) => (b.s + b.w) - (a.s + a.w));

  const picked = [];
  if (state.selectedPlaka && state.add[state.selectedPlaka]) {
    const a = state.add[state.selectedPlaka];
    picked.push({ pk: state.selectedPlaka, s: a.solar || 0, w: a.wind || 0 });
  }
  for (const item of addedKeys) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.pk === item.pk)) picked.push(item);
  }
  // Eğer seçili il portföyde değilse yine de ok çıkar
  if (state.selectedPlaka && !picked.some((p) => p.pk === state.selectedPlaka)) {
    picked.unshift({ pk: state.selectedPlaka, s: 0, w: 0 });
    if (picked.length > 3) picked.pop();
  }

  // Marmara gibi sıkışık kuzeybatı illerinde okları yelpaze gibi dağıt (çakışmasın)
  let nwCount = 0;
  for (const item of picked) {
    const rec = meshByPlaka.get(item.pk);
    const prov = state.D.provinces[item.pk - 1];
    if (!rec || !prov) continue;
    const isNW = prov.lon < 31 && prov.lat > 39.5;
    let dx = prov.lon < 35 ? -68 : 68;
    let dy = prov.lat > 39 ? -54 : 52;
    if (isNW) {
      // Yelpaze ofseti (üst üste binmez)
      const offsets = [
        [-115, -62],
        [-22, -92],
        [92, -68]
      ];
      const off = offsets[nwCount % offsets.length];
      dx = off[0]; dy = off[1];
      nwCount++;
    }
    const mw = item.s + item.w;
    const sub = mw > 0
      ? [item.s ? fmtMW(item.s) + ' güneş' : '', item.w ? fmtMW(item.w) + ' rüzgâr' : ''].filter(Boolean).join(' · ')
      : nf0.format(state.tech === 'wind' ? state.marginalWind[item.pk - 1] : state.marginalSolar[item.pk - 1]) + ' t CO₂/MW';

    activeCallouts.push({
      id: 'p-' + item.pk,
      plaka: item.pk,
      x: rec.centroid[0],
      y: rec.centroid[1],
      zFn: () => BASE_DEPTH * rec.curScaleZ + 0.14,
      name: prov.il,
      sub,
      isAccent: item.pk === state.selectedPlaka,
      dx, dy
    });
  }

  if (state.nuclearUnits > 0) {
    activeCallouts.push({
      id: 'akkuyu',
      plaka: 33,
      x: state.akkuyuPos[0],
      y: state.akkuyuPos[1],
      zFn: () => 0.58,
      name: 'Akkuyu Nükleer',
      sub: fmtMW(state.nuclearUnits * UNIT_MW) + ' · %90 KF',
      isAccent: true,
      dx: -20,
      dy: 64
    });
  }

  // DOM kartlarını bir kez oluştur
  calloutLayer.innerHTML = '';
  for (const c of activeCallouts) {
    const card = document.createElement('div');
    card.className = 'callout-card' + (c.isAccent ? ' is-accent' : '');
    card.innerHTML = '<span class="callout-name">' + c.name + '</span><span class="callout-val">' + c.sub + '</span>';
    card.addEventListener('click', () => {
      if (c.plaka) openProvinceDrawer(c.plaka);
    });
    calloutLayer.appendChild(card);
    c.el = card;
  }
}

function updateCalloutPositions() {
  if (!activeCallouts.length) {
    calloutSvg.innerHTML = '';
    return;
  }
  const W = window.innerWidth;
  const H = window.innerHeight;
  let svgHtml = '';

  // Mobilde kalabalık olmaması için en fazla 2 ok göster
  const limit = W < 680 ? 2 : activeCallouts.length;

  for (let i = 0; i < activeCallouts.length; i++) {
    const c = activeCallouts[i];
    if (i >= limit) {
      c.el.style.display = 'none';
      continue;
    }
    tmpVec3.set(c.x, c.y, c.zFn());
    tmpVec3.project(camera);
    if (tmpVec3.z > 1) {
      c.el.style.display = 'none';
      continue;
    }
    const sx = (tmpVec3.x * 0.5 + 0.5) * W;
    const sy = (-tmpVec3.y * 0.5 + 0.5) * H;

    const ex = Math.max(90, Math.min(W - 90, sx + c.dx));
    const ey = Math.max(106, Math.min(H - 94, sy + c.dy));
    const elbowX = sx + (ex - sx) * 0.45;
    const stroke = c.isAccent ? '#5ce1d6' : '#f4a43a';

    // İnce kırık lider çizgisi + şehir ucunda küçük ok/nokta
    svgHtml +=
      '<circle cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="3" fill="' + stroke + '"/>' +
      '<polyline points="' + sx.toFixed(1) + ',' + sy.toFixed(1) + ' ' + elbowX.toFixed(1) + ',' + ey.toFixed(1) + ' ' + ex.toFixed(1) + ',' + ey.toFixed(1) + '" ' +
      'fill="none" stroke="' + stroke + '" stroke-width="1.2" stroke-opacity="0.78"/>';

    c.el.style.display = 'block';
    const cardW = c.el.offsetWidth || 120;
    const cardH = c.el.offsetHeight || 38;
    const left = ex >= sx ? ex : ex - cardW;
    c.el.style.left = Math.max(10, Math.min(W - cardW - 10, left)).toFixed(1) + 'px';
    c.el.style.top = (ey - cardH / 2).toFixed(1) + 'px';
  }
  calloutSvg.innerHTML = svgHtml;
}

/* ==========================================================================
   Kenardan Açılan Pencereler (Sol: Analiz, Sağ: Şehir Detayı)
   ========================================================================== */

function toggleDrawer(side, forceOpen) {
  const drawer = side === 'left' ? drawerLeft : drawerRight;
  const tab = side === 'left' ? tabLeft : tabRight;
  const open = typeof forceOpen === 'boolean' ? forceOpen : drawer.hidden;
  drawer.hidden = !open;
  tab.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function renderLeftDrawer() {
  const R = state.R;
  if (!R || !state.D) return;
  const sums = totalAddedMW();
  const keys = Object.keys(state.add)
    .filter((k) => (state.add[k].solar || 0) + (state.add[k].wind || 0) > 0)
    .sort((a, b) => ((state.add[b].solar + state.add[b].wind) - (state.add[a].solar + state.add[a].wind)));

  dPortfolioSummary.textContent = sums.total > 0
    ? fmtMW(sums.total) + ' toplam (' + keys.length + ' il' + (sums.nuclear ? ' + Akkuyu 4,8 GW' : '') + ')'
    : 'Henüz kapasite eklenmedi.';

  let listHtml = '';
  if (state.nuclearUnits > 0) {
    listHtml += '<div class="d-list-row is-nuc"><span>Akkuyu Nükleer</span><span class="d-list-val">' + fmtMW(state.nuclearUnits * UNIT_MW) + '</span></div>';
  }
  for (const k of keys) {
    const a = state.add[k];
    const prov = state.D.provinces[+k - 1];
    const parts = [];
    if (a.solar) parts.push(fmtMW(a.solar) + ' G');
    if (a.wind) parts.push(fmtMW(a.wind) + ' R');
    listHtml += '<div class="d-list-row"><button type="button" data-focus-plaka="' + k + '">' +
      String(+k).padStart(2, '0') + ' ' + prov.il + '</button><span class="d-list-val">' + parts.join(' · ') + '</span></div>';
  }
  dProvinceList.innerHTML = listHtml || '<p class="drawer-note">Haritada bir ile tıklayın veya "Önerimiz" düğmesine basın.</p>';

  // Yakıt kırılımı yatay barlar
  const fuels = [
    { label: 'Doğal gaz', val: R.byFuel.natural_gas || 0 },
    { label: 'İthal kömür', val: R.byFuel.coal_imported || 0 },
    { label: 'Linyit', val: R.byFuel.lignite || 0 },
    { label: 'Ertelenen hidro*', val: R.byFuel.hydro_deferred || 0 }
  ];
  const maxF = Math.max(1, ...fuels.map((f) => f.val));
  dFuelBars.innerHTML = fuels.map((f) => {
    const pct = Math.min(100, (f.val / maxF) * 100);
    return '<div class="d-bar-row"><div class="d-bar-head"><span>' + f.label + '</span><strong>' +
      nf0.format(f.val / 1000) + ' GWh</strong></div><div class="d-bar-track"><div class="d-bar-fill" style="width:' +
      pct.toFixed(1) + '%"></div></div></div>';
  }).join('');
}

function renderRightDrawer() {
  const pk = state.selectedPlaka;
  if (!pk || !state.D) {
    drTitle.textContent = 'Bir şehir seçin';
    drBody.innerHTML = '<p class="drawer-note">Haritada herhangi bir ile tıkladığınızda o ilin güneş/rüzgâr potansiyeli ve kapasite kontrolleri burada açılır.</p>';
    return;
  }
  const prov = state.D.provinces[pk - 1];
  const a = state.add[pk] || { solar: 0, wind: 0 };
  const ms = state.marginalSolar[pk - 1];
  const mw = state.marginalWind[pk - 1];
  const cs = Sim.engine.annualCF(pk, 'solar') * 100;
  const cw = Sim.engine.annualCF(pk, 'wind') * 100;

  drTitle.textContent = String(pk).padStart(2, '0') + ' ' + prov.il;
  drBody.innerHTML =
    '<div class="dr-stat-grid">' +
      '<div class="dr-stat"><span>1 MW güneş (model)</span><strong>' + nf0.format(ms) + ' t CO₂/yıl</strong></div>' +
      '<div class="dr-stat"><span>1 MW rüzgâr (model)</span><strong>' + nf0.format(mw) + ' t CO₂/yıl</strong></div>' +
      '<div class="dr-stat"><span>Yıllık güneş KF</span><strong>%' + nf1.format(cs) + '</strong></div>' +
      '<div class="dr-stat"><span>Yıllık rüzgâr KF</span><strong>%' + nf1.format(cw) + '</strong></div>' +
    '</div>' +
    '<div class="dr-ctrl"><span class="dr-ctrl-lbl">Güneş kapasitesi</span>' +
      '<div class="dr-stepper">' +
        '<button type="button" class="dr-btn" data-dr-kind="solar" data-dr-delta="-200"' + (a.solar <= 0 ? ' disabled' : '') + '>−200</button>' +
        '<strong class="dr-val">' + fmtMW(a.solar) + '</strong>' +
        '<button type="button" class="dr-btn" data-dr-kind="solar" data-dr-delta="200">+200</button>' +
      '</div></div>' +
    '<div class="dr-ctrl"><span class="dr-ctrl-lbl">Rüzgâr kapasitesi</span>' +
      '<div class="dr-stepper">' +
        '<button type="button" class="dr-btn" data-dr-kind="wind" data-dr-delta="-200"' + (a.wind <= 0 ? ' disabled' : '') + '>−200</button>' +
        '<strong class="dr-val">' + fmtMW(a.wind) + '</strong>' +
        '<button type="button" class="dr-btn" data-dr-kind="wind" data-dr-delta="200">+200</button>' +
      '</div></div>' +
    '<p class="drawer-note">İlk 1 MW değerleri marjinal model tahminidir. Büyük eklemelerde 8.760 saat boyunca doğrusal olmayan doyma hesaplanır.</p>';
}

function openProvinceDrawer(plaka) {
  state.selectedPlaka = plaka;
  computeVisualTargets();
  rebuildCalloutList();
  renderRightDrawer();
  toggleDrawer('right', true);
}

/* ==========================================================================
   Motor Değerlendirme ve HUD Güncelleme
   ========================================================================== */

function evaluatePortfolio() {
  state.R = Sim.engine.evaluate({
    add: state.add,
    nuclearMW: state.nuclearUnits * UNIT_MW
  });
  syncAccentPins();
  computeVisualTargets();
  rebuildCalloutList();
  updateMetrics();
  renderLeftDrawer();
  renderRightDrawer();
}

function updateMetrics() {
  const R = state.R;
  if (!R) return;
  mAvoidedEl.textContent = nf2.format(R.avoided_mt) + ' Mt/yıl';

  if (state.hourMode < 0) {
    mCiEl.textContent = nf0.format(R.intensity_before) + ' → ' + nf0.format(R.intensity_after) + ' g/kWh';
    mSurplusEl.textContent = nf0.format(R.surplus_mwh / 1000) + ' GWh/yıl';
  } else {
    const hr = state.hourMode;
    mCiEl.textContent = nf0.format(R.daily.ci_before[hr]) + ' → ' + nf0.format(R.daily.ci_after[hr]) + ' g/kWh';
    const sur = R.daily.surplus[hr];
    mSurplusEl.textContent = sur >= 1000 ? nf1.format(sur / 1000) + ' GW' : nf0.format(sur) + ' MW';
  }

  const nucOn = state.nuclearUnits > 0;
  btnNuclear.classList.toggle('is-on', nucOn);
  btnNuclear.setAttribute('aria-pressed', nucOn ? 'true' : 'false');
  nuclearTxt.textContent = nucOn ? 'Akkuyu 4,8 GW' : 'Akkuyu 0 GW';

  const sums = totalAddedMW();
  const nProv = Object.keys(state.add).length;
  storyCaptionEl.textContent = sums.total > 0
    ? fmtMW(sums.total) + ' (' + nProv + ' il' + (sums.nuclear ? ' + Akkuyu' : '') + ') · ok etiketine veya ile tıkla, yan pencerelerden detayı aç'
    : 'İle sol tık (+200 MW), sağ tık (−200 MW) · kenardaki sekmelerden analiz ve şehir detayını aç';
}

function updateTimeUI() {
  timeSlider.value = String(state.hourMode);
  timeReadout.textContent = state.hourMode < 0 ? 'Yıllık' : String(state.hourMode).padStart(2, '0') + ':00';
  timePhase.textContent = phaseText(state.hourMode);
  timePlayBtn.textContent = state.playing ? '❚❚' : '▶';
  timePlayBtn.classList.toggle('is-playing', state.playing);
  computeVisualTargets();
  updateMetrics();
}

/* ==========================================================================
   Yumuşak Render Döngüsü (Titreşim Yok, Göz Yormaz)
   ========================================================================== */

let lastTs = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;

  // Sadece kullanıcı oynat'a bastıysa sakin tempoda (1.2 saniyede 1 saat) ilerler
  if (state.playing) {
    state.playAccum += dt;
    if (state.playAccum >= 1.2) {
      state.playAccum = 0;
      state.hourMode = state.hourMode < 0 ? 6 : (state.hourMode + 1) % 24;
      updateTimeUI();
    }
  }

  const lerpK = 1 - Math.exp(-dt * 7);
  for (let i = 0; i < provinceMeshes.length; i++) {
    const rec = provinceMeshes[i];
    rec.curScaleZ += (rec.targetScaleZ - rec.curScaleZ) * lerpK;
    rec.curColor.lerp(rec.targetColor, lerpK);
    rec.curEmissive.lerp(rec.targetEmissive, lerpK);

    rec.mesh.scale.z = rec.curScaleZ;
    rec.mat.color.copy(rec.curColor);
    rec.mat.emissive.copy(rec.curEmissive);

    const pin = accentPins.get(rec.plaka);
    if (pin && pin.visible) {
      pin.position.z = BASE_DEPTH * rec.curScaleZ + 0.12;
    }
  }

  if (akkuyuPin) {
    akkuyuPin.visible = state.nuclearUnits > 0;
  }

  controls.update();
  renderer.render(scene, camera);
  updateCalloutPositions();
}

/* ==========================================================================
   Etkileşim Bağlama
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
  const marg = state.tech === 'wind' ? state.marginalWind[plaka - 1] : state.marginalSolar[plaka - 1];
  const added = state.add[plaka];
  const addedText = added && (added.solar || added.wind)
    ? [added.solar ? fmtMW(added.solar) + ' G' : '', added.wind ? fmtMW(added.wind) + ' R' : ''].filter(Boolean).join(' · ')
    : '—';

  hoverEl.innerHTML =
    '<strong>' + String(plaka).padStart(2, '0') + ' ' + prov.il + '</strong>' +
    '<div class="mh-row"><span>1 MW yıllık etki</span><span>' + nf0.format(marg) + ' t CO₂</span></div>' +
    '<div class="mh-row"><span>Portföyde</span><span class="' + (added ? 'mh-accent' : '') + '">' + addedText + '</span></div>';

  hoverEl.hidden = false;
  const w = hoverEl.offsetWidth || 184;
  const h = hoverEl.offsetHeight || 72;
  const left = clientX + 16 + w > window.innerWidth ? clientX - w - 16 : clientX + 16;
  const top = clientY + 14 + h > window.innerHeight ? clientY - h - 14 : clientY + 14;
  hoverEl.style.left = Math.max(8, left) + 'px';
  hoverEl.style.top = Math.max(8, top) + 'px';
}

function adjustProvince(plaka, kind, deltaMW) {
  const cur = state.add[plaka] || { solar: 0, wind: 0 };
  cur[kind] = Math.max(0, (cur[kind] || 0) + deltaMW);
  if (cur.solar <= 0 && cur.wind <= 0) delete state.add[plaka];
  else state.add[plaka] = cur;
  state.selectedPlaka = plaka;
  evaluatePortfolio();
}

function bindEvents() {
  const dom = renderer.domElement;

  dom.addEventListener('pointermove', (e) => {
    const pk = pickProvince(e.clientX, e.clientY);
    if (pk !== state.hoveredPlaka) {
      state.hoveredPlaka = pk;
      computeVisualTargets();
    }
    updateHoverCard(pk, e.clientX, e.clientY);
  });

  dom.addEventListener('pointerleave', () => {
    state.hoveredPlaka = null;
    computeVisualTargets();
    hoverEl.hidden = true;
    hostEl.classList.remove('is-hovering');
  });

  dom.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  dom.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
    const pk = pickProvince(e.clientX, e.clientY);
    if (!pk) return;
    if (e.button === 0) {
      adjustProvince(pk, state.tech, CLICK_BLOCK_MW);
      toggleDrawer('right', true);
    } else if (e.button === 2) {
      adjustProvince(pk, state.tech, -CLICK_BLOCK_MW);
    }
    updateHoverCard(pk, e.clientX, e.clientY);
  });

  dom.addEventListener('contextmenu', (e) => e.preventDefault());

  // İnce saat çubuğu (varsayılan: Yıllık = -1, isteğe bağlı saat seçimi 0..23)
  timeSlider.addEventListener('input', () => {
    state.playing = false;
    state.hourMode = parseInt(timeSlider.value, 10);
    updateTimeUI();
  });

  timePlayBtn.addEventListener('click', () => {
    state.playing = !state.playing;
    if (state.playing && state.hourMode < 0) state.hourMode = 6;
    state.playAccum = 0;
    updateTimeUI();
  });

  // Teknoloji seçimi
  document.querySelectorAll('[data-tech]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tech = btn.getAttribute('data-tech') === 'wind' ? 'wind' : 'solar';
      document.querySelectorAll('[data-tech]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      computeVisualTargets();
      rebuildCalloutList();
    });
  });

  // Akkuyu
  btnNuclear.addEventListener('click', () => {
    state.nuclearUnits = state.nuclearUnits > 0 ? 0 : 4;
    evaluatePortfolio();
  });

  // Önerimiz
  btnOptimize.addEventListener('click', async () => {
    if (state.busy) return;
    state.busy = true;
    btnOptimize.disabled = true;
    btnOptimize.textContent = 'Hesaplanıyor…';
    state.nuclearUnits = 4;
    state.add = await Sim.engine.optimize({
      budgetMW: 10000,
      blockMW: 100,
      capMW: 2000,
      nuclearMW: state.nuclearUnits * UNIT_MW,
      onProgress: (f) => { btnOptimize.textContent = '%' + Math.round(f * 100); }
    });
    state.busy = false;
    btnOptimize.disabled = false;
    btnOptimize.textContent = 'Önerimiz (10 GW)';
    evaluatePortfolio();
  });

  // Sıfırla
  btnClear.addEventListener('click', () => {
    state.add = {};
    state.nuclearUnits = 0;
    state.selectedPlaka = null;
    evaluatePortfolio();
  });

  // Kenar pencere sekmeleri ve kapatma butonları
  tabLeft.addEventListener('click', () => toggleDrawer('left'));
  tabRight.addEventListener('click', () => toggleDrawer('right'));
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => toggleDrawer(b.getAttribute('data-close'), false));
  });

  // Sol pencereden ile tıklayınca sağ şehir penceresini aç
  dProvinceList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-focus-plaka]');
    if (btn) openProvinceDrawer(+btn.getAttribute('data-focus-plaka'));
  });

  // Sağ pencereden +200 / -200 kontrolü
  drBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dr-kind]');
    if (!btn || !state.selectedPlaka) return;
    adjustProvince(state.selectedPlaka, btn.getAttribute('data-dr-kind'), +btn.getAttribute('data-dr-delta'));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      toggleDrawer('left', false);
      toggleDrawer('right', false);
    }
  });
}

/* ==========================================================================
   Başlat
   ========================================================================== */

async function start() {
  try {
    setupScene();
    const D = await Sim.data.load();
    state.D = D;
    Sim.engine.init(D);

    state.dailyCF = new Array(81);
    for (let p = 1; p <= 81; p++) state.dailyCF[p - 1] = Sim.engine.provinceDaily(p);
    state.marginalSolar = Sim.engine.marginal('solar');
    state.marginalWind = Sim.engine.marginal('wind');

    dataStatusEl.textContent = D.isMock ? 'ÖRNEK VERİ' : '2023 gerçek veri';
    const calib = D.profiles && D.profiles.meta && D.profiles.meta.wind_calibration && D.profiles.meta.wind_calibration.label_tr;
    if (windCalibEl && calib) {
      windCalibEl.textContent = calib;
      windCalibEl.hidden = false;
    }

    buildMapGeometry(D);
    bindEvents();

    loaderTextEl.textContent = 'Önerilen 10 GW + Akkuyu yerleşimi hesaplanıyor…';
    state.nuclearUnits = 4;
    state.add = await Sim.engine.optimize({
      budgetMW: 10000,
      blockMW: 100,
      capMW: 2000,
      nuclearMW: state.nuclearUnits * UNIT_MW
    });
    evaluatePortfolio();
    updateTimeUI();

    loaderEl.classList.add('is-done');
    setTimeout(() => { loaderEl.style.display = 'none'; }, 350);

    lastTs = performance.now();
    requestAnimationFrame(animate);
  } catch (err) {
    console.error(err);
    loaderTextEl.textContent = 'Yükleme hatası: ' + (err && err.message ? err.message : err);
  }
}

start();
