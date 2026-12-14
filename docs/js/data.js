/* Sim.data — docs/data dosyalarını yükler (SCHEMA.md v1).
   Bir dosya yoksa aynı biçimde ÖRNEK (sahte) veri üretir ve isMock = true döner.
   Sahte veri yalnızca geliştirme içindir; sayfa bunu belirgin biçimde etiketler. */
(function (global) {
  'use strict';
  var Sim = (global.Sim = global.Sim || {});
  var H = 8760, S = 31, NP = 81;
  var BASE = global.SIM_DATA_BASE || 'data/';   // taslak sayfalar ../../data/ verebilir

  function fetchOk(url, kind) {
    return fetch(url + (url.indexOf('?') < 0 ? (global.ASSET_V ? '?v=' + global.ASSET_V : '') : ''), { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return kind === 'bin' ? r.arrayBuffer() : r.json();
    });
  }
  function tryFetch(url, kind) {
    return fetchOk(url, kind).catch(function () { return null; });
  }

  /* ---------- Sahte veri (deterministik) ---------- */
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mockProvinces() {
    var r = rng(7);
    var list = [];
    for (var p = 1; p <= NP; p++) {
      list.push({
        plaka: p, il: 'İl ' + p, lat: 36 + 6 * r(), lon: 26 + 18 * r(),
        nufus: null, nufus_yil: null,
        cf_solar: 0, cf_wind: 0, mwh_per_mw_solar: 0, mwh_per_mw_wind: 0,
        tco2_per_mw_solar: 0, tco2_per_mw_wind: 0
      });
    }
    return list;
  }

  function mockProfiles(provinces) {
    var u8 = new Uint8Array(NP * H * 2);
    var r = rng(11);
    for (var p = 0; p < NP; p++) {
      var lat = provinces[p].lat || 39;
      var solarK = 0.95 - (lat - 36) * 0.035 + 0.05 * r();
      var windBase = 0.12 + 0.28 * r();
      var cloud = 0;
      for (var h = 0; h < H; h++) {
        var day = Math.floor(h / 24), hr = h % 24;
        if (hr === 0) cloud = r() < 0.25 ? 0.35 + 0.5 * r() : 0.95;
        var season = 0.7 + 0.3 * Math.cos(((day - 172) / 365) * 2 * Math.PI);
        var sun = Math.max(0, Math.sin(((hr - 5.5) / 13) * Math.PI));
        var cs = Math.min(1, sun * season * solarK * cloud * 0.85);
        var wnd = windBase * (1 + 0.6 * Math.sin(day / 3.1 + p) + 0.25 * Math.sin(hr / 3.8)) * (0.8 + 0.4 * r());
        var cw = Math.max(0, Math.min(1, wnd));
        var i = (p * H + h) * 2;
        u8[i] = Math.round(cs * 255);
        u8[i + 1] = Math.round(cw * 255);
      }
    }
    return { u8: u8, meta: { version: 1, provinces: NP, hours: H, kinds: ['solar', 'wind'], scale: 1 / 255, source: 'ÖRNEK VERİ' } };
  }

  var MOCK_EF = { natural_gas: 0.42, coal_imported: 0.95, lignite: 1.1, hard_coal: 1.0, other: 0.6 };

  function mockGrid() {
    var keys = ['natural_gas', 'coal_imported', 'lignite', 'hard_coal', 'hydro_dam', 'hydro_river', 'wind', 'solar',
      'geothermal', 'biomass', 'fuel_oil', 'international', 'waste_heat'];
    var src = {};
    keys.forEach(function (k) { src[k] = new Array(H); });
    var cons = new Array(H), gen = new Array(H), resid = new Array(H), ci = new Array(H);
    var r = rng(5);
    for (var h = 0; h < H; h++) {
      var day = Math.floor(h / 24), hr = h % 24;
      var c = 33000 + 4000 * Math.cos(((day - 200) / 365) * 2 * Math.PI) + 5000 * Math.sin(((hr - 8) / 24) * 2 * Math.PI) + 1500 * r();
      var solar = Math.max(0, Math.sin(((hr - 5.5) / 13) * Math.PI)) * 7000;
      var wind = 2500 + 2500 * r();
      var river = 3000, geo = 1600, bio = 800, wh = 100;
      var res = c - solar - wind - river - geo - bio - wh;
      var lig = 4500, coalI = Math.min(9000, res * 0.35), hard = 600;
      var dam = Math.max(0, (res - lig - coalI - hard) * 0.3);
      var gas = Math.max(0, res - lig - coalI - hard - dam);
      src.natural_gas[h] = gas; src.coal_imported[h] = coalI; src.lignite[h] = lig; src.hard_coal[h] = hard;
      src.hydro_dam[h] = dam; src.hydro_river[h] = river; src.wind[h] = wind; src.solar[h] = solar;
      src.geothermal[h] = geo; src.biomass[h] = bio; src.fuel_oil[h] = 0; src.international[h] = 0; src.waste_heat[h] = wh;
      cons[h] = c; gen[h] = c; resid[h] = res;
      var em = gas * MOCK_EF.natural_gas + coalI * MOCK_EF.coal_imported + lig * MOCK_EF.lignite + hard * MOCK_EF.hard_coal;
      ci[h] = Math.round((em / c) * 1000);
    }
    return { version: 1, hours: H, unit: 'MWh', consumption: cons, total_generation: gen, residual_load: resid,
      carbon_intensity_g_per_kwh: ci, sources: src, notes_tr: ['ÖRNEK VERİ'] };
  }

  /* Basit sıralı yerinden etme: önce gaz, sonra ithal kömür, ... ; %15 barajlı hidro. */
  function mockResponse(grid) {
    var C = 8, scale = 0.5;
    var u16 = new Uint16Array(C * H * S);
    var efs = [MOCK_EF.natural_gas, MOCK_EF.coal_imported, MOCK_EF.lignite, MOCK_EF.hard_coal, MOCK_EF.other];
    for (var h = 0; h < H; h++) {
      var s = grid.sources;
      var avail = [s.natural_gas[h] * 0.8, s.coal_imported[h] * 0.7, s.lignite[h] * 0.3, s.hard_coal[h] * 0.3, 0];
      var hydroAvail = s.hydro_dam[h] * 0.6;
      for (var st = 0; st < S; st++) {
        var x = st * 1000, left = x;
        var hyd = Math.min(hydroAvail, x * 0.15); left -= hyd;
        var red = [0, 0, 0, 0, 0], co2 = 0;
        for (var f = 0; f < 5 && left > 0; f++) {
          var d = Math.min(avail[f], left); red[f] = d; left -= d; co2 += d * efs[f];
        }
        var vals = [co2, red[0], red[1], red[2], red[3], red[4], hyd, Math.max(0, left)];
        for (var c = 0; c < C; c++) {
          u16[(c * H + h) * S + st] = Math.min(65535, Math.round(vals[c] / scale));
        }
      }
    }
    var keys = ['avoided_co2_t', 'natural_gas_mwh', 'coal_imported_mwh', 'lignite_mwh', 'hard_coal_mwh', 'other_mwh', 'hydro_deferred_mwh', 'surplus_mwh'];
    return { u16: u16, meta: { version: 1, hours: H, steps: S, step_mw: 1000,
      channels: keys.map(function (k) { return { key: k, scale: scale }; }), notes_tr: ['ÖRNEK VERİ'] } };
  }

  /* ---------- Yükleme ---------- */
  function load() {
    return Promise.all([
      tryFetch(BASE + 'response_meta.json', 'json'),
      tryFetch(BASE + 'response.bin', 'bin'),
      tryFetch(BASE + 'profiles_meta.json', 'json'),
      tryFetch(BASE + 'profiles.bin', 'bin'),
      tryFetch(BASE + 'grid_2023.json', 'json'),
      tryFetch(BASE + 'provinces.json', 'json'),
      tryFetch(BASE + 'provinces.geojson', 'json'),
      tryFetch(BASE + 'nuclear_sites.json', 'json')
    ]).then(function (a) {
      var mockParts = [];
      var D = { isMock: false, mockParts: mockParts };

      var provJson = a[5];
      if (provJson && provJson.provinces && provJson.provinces.length === NP) {
        D.provinces = provJson.provinces;
        D.nuclear = provJson.nuclear || { cf: 0.9, mwh_per_mw_year: 7884 };
      } else {
        mockParts.push('provinces.json');
        D.provinces = mockProvinces();
        D.nuclear = { cf: 0.9, mwh_per_mw_year: 7884, tco2_per_mw_year: 0 };
      }

      if (a[4] && a[4].residual_load && a[4].residual_load.length === H) D.grid = a[4];
      else { mockParts.push('grid_2023.json'); D.grid = mockGrid(); }

      if (a[2] && a[3] && a[3].byteLength === NP * H * 2) D.profiles = { u8: new Uint8Array(a[3]), meta: a[2] };
      else { mockParts.push('profiles.bin'); D.profiles = mockProfiles(D.provinces); }

      var steps = a[0] && a[0].steps ? a[0].steps : S;
      var nch = a[0] && a[0].channels ? a[0].channels.length : 8;
      if (a[0] && a[1] && a[1].byteLength === nch * H * steps * 2) D.response = { u16: new Uint16Array(a[1]), meta: a[0] };
      else { mockParts.push('response.bin'); D.response = mockResponse(D.grid); }

      D.nuclearSites = a[7] && a[7].sites ? a[7].sites : [];
      D.sitesNotes = a[7] && a[7].notes_tr ? a[7].notes_tr : [];

      if (a[6]) return finish(D, a[6]);
      // Sınır dosyası henüz docs/data'da yoksa (yerel geliştirme) ham kopyayı dene.
      return tryFetch('../data/raw/tr_provinces_adm1_simplified.geojson', 'json').then(function (g) {
        if (!g) mockParts.push('provinces.geojson');
        return finish(D, g);
      });
    });
  }

  function finish(D, geo) {
    D.geojson = geo || { type: 'FeatureCollection', features: [] };
    // Sahte il listesi geliyorsa adları/koordinatları ham il listesinden doldurmaya çalışma: sahte kalır.
    D.isMock = D.mockParts.length > 0;
    return D;
  }

  Sim.data = { load: load, H: H, S: S, NP: NP };
})(window);
