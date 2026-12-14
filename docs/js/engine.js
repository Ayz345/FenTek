/* Sim.engine — tarayıcıdaki şebeke hesabı (SCHEMA.md v1).
   Her saat h için eklenen güç P(h) = Σ il kapasitesi × CF(il, h) + nükleer × CF_nükleer.
   Tepki tablosundan (8.760 saat × 31 basamak, 0–30 GW) P(h) için doğrusal ara değer okunur, yıl boyunca toplanır.
   "En iyi yerleşim": açgözlü matematiksel optimizasyon (her adımda 100 MW, en çok CO2 düşüren il + teknoloji). */
(function (global) {
  'use strict';
  var Sim = (global.Sim = global.Sim || {});
  var H = 8760, NP = 81;
  var CH = { co2: 0, natural_gas: 1, coal_imported: 2, lignite: 3, hard_coal: 4, other: 5, hydro_deferred: 6, surplus: 7 };
  var FUELS = ['natural_gas', 'coal_imported', 'lignite', 'hard_coal', 'other', 'hydro_deferred'];

  var D = null, S = 31, STEP = 1000, MAXP = 30000;
  var T = [];            // T[c] = Float32Array(H*S), gerçek birimde
  var cfS = null, cfW = null;   // Float32Array(NP*H)
  var nucCF = 0.9;
  var genArr = null, emisBefore = null; // saatlik toplam üretim (MWh), saatlik emisyon (t)
  var marg = { solar: null, wind: null };

  function init(data) {
    D = data;
    var meta = D.response.meta;
    S = meta.steps || 31;
    STEP = meta.step_mw || 1000;
    MAXP = (S - 1) * STEP;
    var u16 = D.response.u16;
    var nch = meta.channels.length;
    T = [];
    for (var c = 0; c < nch; c++) {
      var sc = meta.channels[c].scale;
      var a = new Float32Array(H * S);
      var off = c * H * S;
      for (var i = 0; i < H * S; i++) a[i] = u16[off + i] * sc;
      T.push(a);
    }
    var u8 = D.profiles.u8;
    var k = D.profiles.meta && D.profiles.meta.scale ? D.profiles.meta.scale : 1 / 255;
    cfS = new Float32Array(NP * H); cfW = new Float32Array(NP * H);
    for (var p = 0; p < NP; p++) {
      for (var h = 0; h < H; h++) {
        var j = (p * H + h) * 2;
        cfS[p * H + h] = u8[j] * k;
        cfW[p * H + h] = u8[j + 1] * k;
      }
    }
    nucCF = (D.nuclear && D.nuclear.cf) || 0.9;
    var g = D.grid;
    genArr = new Float64Array(H); emisBefore = new Float64Array(H);
    var gen = g.total_generation || g.consumption;
    for (var t = 0; t < H; t++) {
      genArr[t] = gen[t];
      emisBefore[t] = (g.carbon_intensity_g_per_kwh[t] * gen[t]) / 1000; // g/kWh × MWh = kg → t
    }
    computeMarginal();
  }

  /* Tablodan ara değer: kanal c, saat h, güç x (MW). x > MAXP ise üst basamak. */
  function look(c, h, x) {
    if (x <= 0) return 0;
    var f = x / STEP;
    if (f >= S - 1) return T[c][h * S + S - 1];
    var s0 = f | 0, w = f - s0, b = h * S + s0, a = T[c];
    return a[b] + w * (a[b + 1] - a[b]);
  }

  /* İl başına 1 MW'ın ilk basamaktaki yıllık etkisi (t CO2 / MW / yıl). provinces.json doluysa onu kullan. */
  function computeMarginal() {
    marg.solar = new Float64Array(NP); marg.wind = new Float64Array(NP);
    var co2 = T[CH.co2];
    for (var p = 0; p < NP; p++) {
      var pr = D.provinces[p] || {};
      var ss = 0, ww = 0;
      if (pr.tco2_per_mw_solar > 0 && pr.tco2_per_mw_wind > 0 && !D.isMock) {
        ss = pr.tco2_per_mw_solar; ww = pr.tco2_per_mw_wind;
      } else {
        for (var h = 0; h < H; h++) {
          var m = co2[h * S + 1] / STEP; // t CO2 / MWh, ilk basamak
          ss += cfS[p * H + h] * m; ww += cfW[p * H + h] * m;
        }
      }
      marg.solar[p] = ss; marg.wind[p] = ww;
    }
  }
  function marginal(kind) { return kind === 'wind' ? marg.wind : marg.solar; }

  /* Senaryodan saatlik eklenen güç (MW). */
  function powerSeries(sc) {
    var P = new Float64Array(H);
    var nuc = (sc.nuclearMW || 0) * nucCF;
    if (nuc) for (var h = 0; h < H; h++) P[h] = nuc;
    var add = sc.add || {};
    Object.keys(add).forEach(function (key) {
      var p = (+key) - 1, a = add[key];
      if (p < 0 || p >= NP || !a) return;
      var s = +a.solar || 0, w = +a.wind || 0, o = p * H;
      if (s) for (var h1 = 0; h1 < H; h1++) P[h1] += s * cfS[o + h1];
      if (w) for (var h2 = 0; h2 < H; h2++) P[h2] += w * cfW[o + h2];
    });
    return P;
  }

  function zeros24() { var a = new Array(24); for (var i = 0; i < 24; i++) a[i] = 0; return a; }

  function evaluate(sc) {
    sc = sc || {};
    var P = powerSeries(sc);
    var byFuel = {}; FUELS.forEach(function (f) { byFuel[f] = 0; });
    var avoided = 0, surplus = 0, surplusHours = 0, added = 0, emB = 0, emA = 0, genT = 0;
    var d = { residual_before: zeros24(), residual_after: zeros24(), added: zeros24(), surplus: zeros24(),
      avoided_t: zeros24(), ci_before: zeros24(), ci_after: zeros24() };
    var resid = D.grid.residual_load, ci = D.grid.carbon_intensity_g_per_kwh;
    var days = H / 24;
    for (var h = 0; h < H; h++) {
      var x = P[h], hr = h % 24;
      var av = look(CH.co2, h, x);
      var su = look(CH.surplus, h, x);
      if (x > MAXP) su += x - MAXP;
      for (var f = 0; f < FUELS.length; f++) byFuel[FUELS[f]] += look(f + 1, h, x);
      avoided += av; surplus += su; added += x;
      if (su > 1) surplusHours++;
      var eb = emisBefore[h], ea = Math.max(0, eb - av);
      emB += eb; emA += ea; genT += genArr[h];
      d.residual_before[hr] += resid[h];
      d.residual_after[hr] += resid[h] - (x - su);
      d.added[hr] += x; d.surplus[hr] += su; d.avoided_t[hr] += av;
      d.ci_before[hr] += ci[h];
      d.ci_after[hr] += genArr[h] > 0 ? (ea / genArr[h]) * 1000 : 0;
    }
    Object.keys(d).forEach(function (k) { for (var i = 0; i < 24; i++) d[k][i] /= days; });
    var sMW = 0, wMW = 0, add = sc.add || {};
    Object.keys(add).forEach(function (k) { sMW += +add[k].solar || 0; wMW += +add[k].wind || 0; });
    return {
      avoided_t: avoided, avoided_mt: avoided / 1e6, byFuel: byFuel,
      surplus_mwh: surplus, surplus_hours: surplusHours, added_mwh: added,
      solar_mw: sMW, wind_mw: wMW, nuclear_mw: sc.nuclearMW || 0,
      intensity_before: genT ? (emB / genT) * 1000 : 0,
      intensity_after: genT ? (emA / genT) * 1000 : 0,
      daily: d
    };
  }

  /* Aynı yıllık enerjiyi sabit üreten nükleer. */
  function nuclearEquivalent(R) {
    var mw = R.added_mwh / (H * nucCF);
    return evaluate({ add: {}, nuclearMW: mw });
  }

  /* Açgözlü optimizasyon. Her adımda blockMW'ı en çok CO2 düşüren (il, teknoloji) çiftine verir. */
  function optimize(opts) {
    opts = opts || {};
    var budget = Math.max(0, opts.budgetMW || 0), block = opts.blockMW || 100;
    var cap = opts.capMW > 0 ? opts.capMW : Infinity; // il + teknoloji başına üst sınır (MW)
    var nSteps = Math.round(budget / block);
    var kinds = opts.kinds || ['solar', 'wind'];
    var useS = kinds.indexOf('solar') >= 0, useW = kinds.indexOf('wind') >= 0;
    var noW = {}; (opts.noWind || []).forEach(function (pk) { noW[pk - 1] = true; });
    var add = {};
    Object.keys(opts.baseAdd || {}).forEach(function (k) { add[k] = { solar: opts.baseAdd[k].solar || 0, wind: opts.baseAdd[k].wind || 0 }; });
    var P = powerSeries({ add: add, nuclearMW: opts.nuclearMW || 0 });
    var cur = new Float64Array(H);
    for (var h = 0; h < H; h++) cur[h] = look(CH.co2, h, P[h]);
    var co2 = T[CH.co2];
    var lastS = (S - 1);
    // Bir adayın kazancı: Σ_h co2(P + b·cf) − co2(P)
    function gain(cf, o) {
      var g = 0;
      for (var h = 0; h < H; h++) {
        var c = cf[o + h];
        if (c === 0) continue;
        var x = P[h] + block * c;
        var f = x / STEP, v;
        if (f >= lastS) v = co2[h * S + lastS];
        else { var s0 = f | 0, b = h * S + s0; v = co2[b] + (f - s0) * (co2[b + 1] - co2[b]); }
        g += v - cur[h];
      }
      return g;
    }
    var step = 0;
    return new Promise(function (resolve) {
      function tick() {
        var t0 = Date.now();
        while (step < nSteps && Date.now() - t0 < 40) {
          var best = -Infinity, bp = -1, bk = 0;
          for (var p = 0; p < NP; p++) {
            var ap = add[p + 1] || { solar: 0, wind: 0 };
            if (useS && ap.solar + block <= cap) { var gs = gain(cfS, p * H); if (gs > best) { best = gs; bp = p; bk = 0; } }
            if (useW && !noW[p] && ap.wind + block <= cap) { var gw = gain(cfW, p * H); if (gw > best) { best = gw; bp = p; bk = 1; } }
          }
          if (bp < 0 || best <= 0) { step = nSteps; break; }
          var arr = bk ? cfW : cfS, o = bp * H;
          for (var h2 = 0; h2 < H; h2++) {
            var c = arr[o + h2];
            if (c === 0) continue;
            P[h2] += block * c;
            cur[h2] = look(CH.co2, h2, P[h2]);
          }
          var key = bp + 1;
          if (!add[key]) add[key] = { solar: 0, wind: 0 };
          add[key][bk ? 'wind' : 'solar'] += block;
          step++;
        }
        if (opts.onProgress) opts.onProgress(nSteps ? step / nSteps : 1);
        if (step < nSteps) setTimeout(tick, 0);
        else resolve(add);
      }
      tick();
    });
  }

  /* Eşit yatırım: her adımda "eklenen dolar başına en çok önlenen CO2" veren adayı seçer.
     Adaylar: il + güneş/rüzgâr (blockMW), nükleer ünite (unitMW tek blok, sabit güç).
     opts: { budgetUSD, usdPerKW:{solar,wind,nuclear}, blockMW, capMW, unitMW, maxUnits, baseNuclearMW, kinds, onProgress } */
  function optimizeUSD(opts) {
    opts = opts || {};
    var budget = Math.max(0, opts.budgetUSD || 0), block = opts.blockMW || 100;
    var cap = opts.capMW > 0 ? opts.capMW : Infinity;
    var usd = opts.usdPerKW || {};
    var kinds = opts.kinds || ['solar', 'wind', 'nuclear'];
    var costS = usd.solar > 0 && kinds.indexOf('solar') >= 0 ? block * 1000 * usd.solar : Infinity;
    var costW = usd.wind > 0 && kinds.indexOf('wind') >= 0 ? block * 1000 * usd.wind : Infinity;
    var unitMW = opts.unitMW || 1200, maxUnits = opts.maxUnits == null ? Infinity : opts.maxUnits;
    var costN = usd.nuclear > 0 && kinds.indexOf('nuclear') >= 0 ? unitMW * 1000 * usd.nuclear : Infinity;
    var noW = {}; (opts.noWind || []).forEach(function (pk) { noW[pk - 1] = true; });
    var P = powerSeries({ add: {}, nuclearMW: opts.baseNuclearMW || 0 });
    var cur = new Float64Array(H);
    for (var h = 0; h < H; h++) cur[h] = look(CH.co2, h, P[h]);
    var add = {}, units = 0, spent = 0;
    var co2 = T[CH.co2], lastS = S - 1;
    function val(h, x) {
      var f = x / STEP;
      if (f >= lastS) return co2[h * S + lastS];
      var s0 = f | 0, b = h * S + s0; return co2[b] + (f - s0) * (co2[b + 1] - co2[b]);
    }
    function gainCF(cf, o) {
      var g = 0;
      for (var h = 0; h < H; h++) { var c = cf[o + h]; if (c === 0) continue; g += val(h, P[h] + block * c) - cur[h]; }
      return g;
    }
    function gainNuc() {
      var d = unitMW * nucCF, g = 0;
      for (var h = 0; h < H; h++) g += val(h, P[h] + d) - cur[h];
      return g;
    }
    return new Promise(function (resolve) {
      function tick() {
        var t0 = Date.now(), done = false;
        while (!done && Date.now() - t0 < 40) {
          var left = budget - spent, best = 0, bp = -1, bk = -1;
          for (var p = 0; p < NP; p++) {
            var ap = add[p + 1] || { solar: 0, wind: 0 };
            if (costS <= left && ap.solar + block <= cap) { var gs = gainCF(cfS, p * H) / costS; if (gs > best) { best = gs; bp = p; bk = 0; } }
            if (costW <= left && !noW[p] && ap.wind + block <= cap) { var gw = gainCF(cfW, p * H) / costW; if (gw > best) { best = gw; bp = p; bk = 1; } }
          }
          if (costN <= left && units < maxUnits) { var gn = gainNuc() / costN; if (gn > best) { best = gn; bp = -1; bk = 2; } }
          if (bk < 0) { done = true; break; }
          if (bk === 2) {
            var d = unitMW * nucCF;
            for (var h2 = 0; h2 < H; h2++) { P[h2] += d; cur[h2] = val(h2, P[h2]); }
            units++; spent += costN;
          } else {
            var arr = bk ? cfW : cfS, o = bp * H;
            for (var h3 = 0; h3 < H; h3++) { var c = arr[o + h3]; if (c === 0) continue; P[h3] += block * c; cur[h3] = val(h3, P[h3]); }
            var key = bp + 1;
            if (!add[key]) add[key] = { solar: 0, wind: 0 };
            add[key][bk ? 'wind' : 'solar'] += block;
            spent += bk ? costW : costS;
          }
        }
        if (opts.onProgress) opts.onProgress(budget ? Math.min(1, spent / budget) : 1);
        if (!done) setTimeout(tick, 0);
        else resolve({ add: add, nuclearUnits: units, nuclearMW: units * unitMW, spentUSD: spent });
      }
      tick();
    });
  }

  /* İl için 24 saatlik ortalama CF (güneş, rüzgâr). */
  function provinceDaily(plaka) {
    var p = plaka - 1, s = zeros24(), w = zeros24(), days = H / 24;
    for (var h = 0; h < H; h++) { s[h % 24] += cfS[p * H + h]; w[h % 24] += cfW[p * H + h]; }
    for (var i = 0; i < 24; i++) { s[i] /= days; w[i] /= days; }
    return { solar: s, wind: w };
  }
  function annualCF(plaka, kind) {
    var a = kind === 'wind' ? cfW : cfS, o = (plaka - 1) * H, t = 0;
    for (var h = 0; h < H; h++) t += a[o + h];
    return t / H;
  }

  Sim.engine = {
    init: init, evaluate: evaluate, optimize: optimize, optimizeUSD: optimizeUSD, marginal: marginal,
    nuclearEquivalent: nuclearEquivalent, provinceDaily: provinceDaily, annualCF: annualCF,
    nuclearCF: function () { return nucCF; }
  };
})(window);
