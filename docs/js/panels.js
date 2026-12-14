/* Sim.panels — taslaklardan bağımsız ortak bilgi katmanı (koyu cam tema).
   Sim.recs.compute(opts)        -> Promise<{ max, balanced, nuc }>  iki öneri kartı, veriden
   Sim.panels.details(el, ctx)   -> Ayrıntı çekmecesi (24 saat, yakıtlar, nükleer kıyası, karışım, 1 milyar USD)
   Sim.panels.method(el, D)      -> Veri ve Yöntem çekmecesi (doğrulama 2023/2024, Ember, kalibrasyon, sınırlar, kaynaklar)
   Tüm sayılar veriden hesaplanır; maliyet verisi yoksa o bölüm gösterilmez. */
(function (global) {
  'use strict';
  var Sim = (global.Sim = global.Sim || {});
  var E = function () { return Sim.engine; };
  var BASE = function () { return global.SIM_DATA_BASE || 'data/'; };
  var nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nf3 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmtMW(mw) { return mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW'; }
  function num(v, f) { return v == null || isNaN(v) ? '—' : f.format(v); }
  var TAG = '<span class="pn-tag">model tahmini</span>', ASSUME = '<span class="pn-tag pn-assume">varsayım</span>';
  var C = { ink: '#f3ece2', mute: '#a39a8f', grid: 'rgba(243,236,226,.10)', before: '#80552f', after: '#e9cf9c', surplus: '#5fe9f2' };

  /* ---------- Stil (bir kez) ---------- */
  function injectStyle() {
    if (document.getElementById('pn-style')) return;
    var st = document.createElement('style'); st.id = 'pn-style';
    st.textContent = [
      '.pn{color:#f3ece2;font-size:13px;line-height:1.5}',
      '.pn h3{font-family:Fraunces,Georgia,serif;font-weight:500;font-size:17px;margin:18px 0 6px}',
      '.pn h3:first-child{margin-top:0}',
      '.pn p{margin:4px 0;color:#d8cfc3}',
      '.pn .pn-sub{color:#a39a8f;font-size:12px}',
      '.pn-tag{font-size:10.5px;color:#a39a8f;border:1px solid rgba(243,236,226,.16);border-radius:999px;padding:1px 7px;margin-left:6px;white-space:nowrap;vertical-align:middle}',
      '.pn-assume{color:#e9cf9c;border-color:rgba(233,207,156,.35)}',
      '.pn svg{display:block;width:100%;height:auto}',
      '.pn table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:12.5px}',
      '.pn th,.pn td{padding:6px 8px;border-bottom:1px solid rgba(243,236,226,.08);text-align:right;white-space:nowrap}',
      '.pn th:first-child,.pn td:first-child{text-align:left}',
      '.pn th{color:#a39a8f;font-weight:500;font-size:11.5px}',
      '.pn .is-weak{color:#e9a86a}.pn .is-neg{color:#ff8c6b}',
      '.pn .pn-best td{color:#5fe9f2}',
      '.pn .pn-scroll{overflow-x:auto;margin:6px 0}',
      '.pn .pn-note{font-size:11.5px;color:#a39a8f;margin:6px 0 0;padding:8px 10px;border-left:2px solid rgba(233,207,156,.4);background:rgba(255,255,255,.03);border-radius:0 8px 8px 0}',
      '.pn ul{margin:6px 0;padding-left:18px;color:#d8cfc3}.pn li{margin:3px 0}',
      '.pn .pn-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:#a39a8f;margin:4px 0}',
      '.pn .pn-legend i{display:inline-block;width:14px;height:3px;border-radius:2px;margin-right:6px;vertical-align:middle}',
      '.pn .pn-bar{display:grid;grid-template-columns:110px 1fr 110px;gap:8px;align-items:center;margin:5px 0}',
      '.pn .pn-bar .t{height:8px;border-radius:4px;background:rgba(243,236,226,.07);overflow:hidden}',
      '.pn .pn-bar .f{height:100%;border-radius:4px;background:linear-gradient(90deg,#80552f,#e9cf9c)}',
      '.pn .pn-bar .f.h{background:rgba(163,154,143,.45)}',
      '.pn .pn-bar .v{text-align:right;font-variant-numeric:tabular-nums}',
      '.pn figure{margin:10px 0}.pn figure img{display:block;max-width:100%;height:auto;border-radius:10px}.pn figcaption{font-size:11.5px;color:#a39a8f;margin-top:4px}',
      '.pn .pn-wait{color:#a39a8f;font-style:italic}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------- Veri yardımcıları ---------- */
  var cache = {};
  function getJSON(name) {
    if (!cache[name]) cache[name] = fetch(BASE() + name + (global.ASSET_V ? '?v=' + global.ASSET_V : ''), { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(name); return r.json(); }).catch(function () { return null; });
    return cache[name];
  }

  /* İki öneri kartı: "En çok CO₂" ve "Daha az boşa giden". */
  function computeRecs(opts) {
    opts = opts || {};
    var budget = opts.budgetMW || 10000, cap = opts.capMW || 2000, nuc = opts.nuclearMW == null ? 4800 : opts.nuclearMW;
    var windShare = opts.windShare == null ? 0.7 : opts.windShare, noWind = opts.noWind || [];
    var out = { nuc: E().evaluate({ add: {}, nuclearMW: nuc }), params: { budget: budget, cap: cap, nuc: nuc, windShare: windShare } };
    return E().optimize({ budgetMW: budget, capMW: cap, nuclearMW: nuc, noWind: noWind, onProgress: opts.onProgress && function (f) { opts.onProgress(f * 0.5); } })
      .then(function (add) {
        out.max = { add: add, R: E().evaluate({ add: add, nuclearMW: nuc }) };
        return mixPlacement(budget, windShare, cap, nuc, noWind, opts.onProgress && function (f) { opts.onProgress(0.5 + f * 0.5); });
      }).then(function (add) {
        out.balanced = { add: add, R: E().evaluate({ add: add, nuclearMW: nuc }) };
        return out;
      });
  }
  /* Önce rüzgâr payı, üstüne güneş payı optimize edilir. */
  function mixPlacement(budget, windShare, cap, nuc, noWind, onProgress) {
    var wMW = Math.round(budget * windShare / 100) * 100, sMW = budget - wMW;
    return E().optimize({ budgetMW: wMW, capMW: cap, kinds: ['wind'], noWind: noWind || [], nuclearMW: nuc, onProgress: onProgress && function (f) { onProgress(f * 0.5); } })
      .then(function (wa) { return E().optimize({ budgetMW: sMW, capMW: cap, kinds: ['solar'], baseAdd: wa, nuclearMW: nuc, onProgress: onProgress && function (f) { onProgress(0.5 + f * 0.5); } }); });
  }

  /* ---------- Grafikler (koyu) ---------- */
  function dailyChart(d) {
    var W = 640, Hh = 230, m = { l: 44, r: 12, t: 12, b: 28 }, pw = W - m.l - m.r, ph = Hh - m.t - m.b;
    var mx = 0; for (var i = 0; i < 24; i++) mx = Math.max(mx, d.residual_before[i], d.residual_after[i] + d.surplus[i]);
    mx = Math.ceil(mx / 5000) * 5000 || 1;
    var x = function (h) { return m.l + h / 23 * pw; }, y = function (v) { return m.t + ph - Math.max(0, v) / mx * ph; };
    var path = function (a) { return a.map(function (v, h) { return (h ? 'L' : 'M') + x(h).toFixed(1) + ',' + y(v).toFixed(1); }).join(''); };
    var g = '';
    for (var k = 0; k <= mx; k += 5000) g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(k) + '" y2="' + y(k) + '" stroke="' + C.grid + '"/><text x="' + (m.l - 6) + '" y="' + (y(k) + 4) + '" fill="' + C.mute + '" font-size="10" text-anchor="end">' + nf0.format(k / 1000) + '</text>';
    for (var hh = 0; hh < 24; hh += 3) g += '<text x="' + x(hh) + '" y="' + (Hh - 8) + '" fill="' + C.mute + '" font-size="10" text-anchor="middle">' + (hh < 10 ? '0' : '') + hh + ':00</text>';
    var sur = d.surplus.map(function (v, h) { return x(h).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
    var area = '<polygon points="' + m.l + ',' + y(0) + ' ' + sur + ' ' + x(23) + ',' + y(0) + '" fill="rgba(95,233,242,.18)" stroke="' + C.surplus + '" stroke-width="1"/>';
    return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="24 saatlik ortalama kalan yük ve üretim fazlası">' + g + area +
      '<path d="' + path(d.residual_before) + '" fill="none" stroke="' + C.before + '" stroke-width="2"/>' +
      '<path d="' + path(d.residual_after) + '" fill="none" stroke="' + C.after + '" stroke-width="2.2"/>' +
      '<text x="' + m.l + '" y="' + (m.t + 2) + '" fill="' + C.mute + '" font-size="10">GW</text></svg>' +
      '<div class="pn-legend"><span><i style="background:' + C.before + '"></i>Bugünkü kalan yük</span><span><i style="background:' + C.after + '"></i>Senaryodan sonra</span><span><i style="background:' + C.surplus + '"></i>Üretim fazlası</span></div>';
  }
  var FUEL_TR = { natural_gas: 'Doğal gaz', coal_imported: 'İthal kömür', lignite: 'Linyit', hard_coal: 'Taş kömürü', other: 'Diğer / net ithalat', hydro_deferred: 'Ertelenen barajlı hidro' };
  function fuelBars(byFuel) {
    var keys = Object.keys(FUEL_TR), mx = 1;
    keys.forEach(function (k) { mx = Math.max(mx, byFuel[k] || 0); });
    return keys.map(function (k) {
      var v = byFuel[k] || 0;
      return '<div class="pn-bar"><span>' + FUEL_TR[k] + '</span><div class="t"><div class="f' + (k === 'hydro_deferred' ? ' h' : '') + '" style="width:' + (v / mx * 100).toFixed(1) + '%"></div></div><span class="v">' + nf0.format(v / 1000) + ' GWh</span></div>';
    }).join('') + '<p class="pn-sub">Ertelenen barajlı hidro CO₂ düşüşüne sayılmaz: su sonra başka saatte kullanılır.</p>';
  }

  /* ---------- Ayrıntı çekmecesi ---------- */
  var mixCache = null, usdCache = null;
  function details(el, ctx) {
    injectStyle();
    var R = ctx.R, eq = R.added_mwh > 0 ? E().nuclearEquivalent(R) : null;
    var html = '<div class="pn">' +
      '<h3>Ortalama bir gün ' + TAG + '</h3><p class="pn-sub">Kalan yük: tüketimden rüzgâr, güneş, akarsu, jeotermal ve biyokütle çıkınca fosil ve barajlı santrallerin karşılaması gereken kısım. Üretim fazlası: şebekenin kullanamadığı temiz elektrik.</p>' +
      dailyChart(R.daily) +
      '<h3>Hangi yakıt azaldı? ' + TAG + '</h3>' + fuelBars(R.byFuel) +
      (eq ? '<h3>Aynı enerjiyi nükleer üretseydi ' + TAG + '</h3><div class="pn-scroll"><table><thead><tr><th></th><th>Bu senaryo</th><th>Aynı yıllık enerjide nükleer</th></tr></thead><tbody>' +
        '<tr><td>Kurulu güç</td><td>' + fmtMW(R.solar_mw + R.wind_mw + R.nuclear_mw) + '</td><td>' + fmtMW(eq.nuclear_mw) + '</td></tr>' +
        '<tr><td>Yıllık üretim</td><td>' + nf1.format(R.added_mwh / 1e6) + ' TWh</td><td>' + nf1.format(eq.added_mwh / 1e6) + ' TWh</td></tr>' +
        '<tr><td>Önlenen CO₂</td><td>' + nf2.format(R.avoided_mt) + ' Mt</td><td>' + nf2.format(eq.avoided_mt) + ' Mt</td></tr>' +
        '<tr><td>Üretim fazlası</td><td>' + nf0.format(R.surplus_mwh / 1000) + ' GWh</td><td>' + nf0.format(eq.surplus_mwh / 1000) + ' GWh</td></tr></tbody></table></div>' : '') +
      '<h3>Rüzgâr ve güneşi karıştırmak ' + TAG + '</h3><p class="pn-sub">Akkuyu 4 ünite + 10 GW; önce rüzgâr payı, üstüne güneş payı optimize edildi.</p><div id="pn-mix"><p class="pn-wait">Hesaplanıyor…</p></div>' +
      '<h3>1 milyar dolar yatırım ne kadar CO₂ önler? ' + TAG + ASSUME + '</h3><div id="pn-usd"><p class="pn-wait">Hesaplanıyor…</p></div>' +
      '</div>';
    el.innerHTML = html;
    fillMix(el.querySelector('#pn-mix'), ctx);
    fillUSD(el.querySelector('#pn-usd'), ctx.noWind || []);
  }
  function fillMix(box, ctx) {
    var shares = [1, 0.7, 0.5, 0.3, 0];
    var nuc = ctx.nuclearMW == null ? 4800 : ctx.nuclearMW;
    var run = mixCache || (mixCache = shares.reduce(function (p, w) {
      return p.then(function (rows) { return mixPlacement(10000, w, 2000, nuc, ctx.noWind || []).then(function (add) { rows.push({ w: w, R: E().evaluate({ add: add, nuclearMW: nuc }) }); return rows; }); });
    }, Promise.resolve([])));
    run.then(function (rows) {
      var best = Math.max.apply(null, rows.map(function (r) { return r.R.avoided_t; }));
      box.innerHTML = '<div class="pn-scroll"><table><thead><tr><th>Rüzgâr / güneş</th><th>Önlenen CO₂</th><th>Üretim fazlası</th><th>Fazla saat</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr' + (r.R.avoided_t === best ? ' class="pn-best"' : '') + '><td>%' + nf0.format(r.w * 100) + ' / %' + nf0.format((1 - r.w) * 100) + '</td><td>' + nf2.format(r.R.avoided_mt) + ' Mt</td><td>' + nf0.format(r.R.surplus_mwh / 1000) + ' GWh</td><td>' + nf0.format(r.R.surplus_hours) + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="pn-note">Güneş öğlen, rüzgâr çoğunlukla gece ve kışın üretir; karışım, aynı saatlerde yığılan fazlayı azaltır ama MW başına önlenen CO₂\'yi düşürür.</p>';
    });
  }
  function fillUSD(box, noWind) {
    getJSON('costs.json').then(function (costs) {
      var T = costs && costs.technologies;
      if (!T || !(T.solar && T.solar.capex_usd_per_kw > 0 && T.wind && T.wind.capex_usd_per_kw > 0 && T.nuclear && T.nuclear.capex_usd_per_kw > 0)) {
        box.innerHTML = '<p class="pn-sub">Maliyet verisi yok; bu karşılaştırma gösterilmiyor.</p>'; return;
      }
      var run = usdCache || (usdCache = (function () {
        var rows = [];
        function one(label, kind, usdkw, life, src) {
          if (!(usdkw > 0)) return Promise.resolve();
          var mw = 1e9 / (usdkw * 1000);
          if (kind === 'nuclear') { var R = E().evaluate({ add: {}, nuclearMW: mw }); rows.push({ label: label, mw: mw, R: R, life: life, src: src }); return Promise.resolve(); }
          /* En iyi 5 il (yoğun kent kuralıyla): her ile ayrı ayrı 1 milyar dolar konur, yıllık önlenen CO2 ortalanır */
          var marg = E().marginal(kind), ex = {}; (kind === 'wind' ? noWind : []).forEach(function (pk) { ex[pk] = true; });
          var best5 = Array.prototype.map.call(marg, function (v, i) { return { pk: i + 1, v: ex[i + 1] ? -1 : v }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
          var sum = 0;
          best5.forEach(function (b) { var add = {}; add[b.pk] = { solar: kind === 'solar' ? mw : 0, wind: kind === 'wind' ? mw : 0 }; sum += E().evaluate({ add: add }).avoided_t; });
          rows.push({ label: label, mw: mw, R: { avoided_mt: sum / best5.length / 1e6 }, life: life, src: src });
          return Promise.resolve();
        }
        var A = costs.akkuyu;
        return one('Nükleer (IEA/NEA)', 'nuclear', T.nuclear.capex_usd_per_kw, T.nuclear.lifetime_years, nf0.format(T.nuclear.capex_usd_per_kw) + ' dolar/kW')
          .then(function () { return A ? one('Nükleer (Akkuyu açıklaması)', 'nuclear', A.capex_usd_per_kw, T.nuclear.lifetime_years, nf0.format(A.capex_usd_per_kw) + ' dolar/kW') : null; })
          .then(function () { return one('Rüzgâr, en iyi 5 il ort. (IRENA)', 'wind', T.wind.capex_usd_per_kw, T.wind.lifetime_years, nf0.format(T.wind.capex_usd_per_kw) + ' dolar/kW'); })
          .then(function () { return one('Rüzgâr, en iyi 5 il ort. (Türkiye maliyeti)', 'wind', T.wind.turkiye_usd_per_kw, T.wind.lifetime_years, nf0.format(T.wind.turkiye_usd_per_kw || 0) + ' dolar/kW'); })
          .then(function () { return one('Güneş, en iyi 5 il ort. (IRENA)', 'solar', T.solar.capex_usd_per_kw, T.solar.lifetime_years, nf0.format(T.solar.capex_usd_per_kw) + ' dolar/kW'); })
          .then(function () { return one('Güneş, en iyi 5 il ort. (Türkiye maliyeti)', 'solar', T.solar.turkiye_usd_per_kw, T.solar.lifetime_years, nf0.format(T.solar.turkiye_usd_per_kw || 0) + ' dolar/kW'); })
          .then(function () { return rows; });
      })());
      run.then(function (rows) {
        var notes = [costs.note_tr].concat(costs.comparability_tr || []);
        if (costs.lifetime_note_tr) notes.push(costs.lifetime_note_tr);
        else notes.push('Ömür boyu değer: iskonto yok; şebeke 2023\'teki gibi sabit varsayıldı. Şebeke temizlendikçe gerçek değer düşer.');
        box.innerHTML = '<div class="pn-scroll"><table><thead><tr><th>1 milyar dolar ile</th><th>Maliyet</th><th>Kurulu güç</th><th>Yılda önlenen</th><th>Ömür</th><th>Ömür boyu</th></tr></thead><tbody>' +
          rows.map(function (r) {
            return '<tr><td>' + esc(r.label) + '</td><td>' + r.src + '</td><td>' + fmtMW(r.mw) + '</td><td>' + nf2.format(r.R.avoided_mt) + ' Mt</td><td>' + (r.life || '—') + ' yıl</td><td>' + (r.life ? nf1.format(r.R.avoided_mt * r.life) + ' Mt' : '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="pn-note"><ul>' + notes.filter(Boolean).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>' +
          '<p class="pn-sub">Kaynaklar: ' + ['solar', 'wind', 'nuclear'].map(function (k) { return esc((T[k].kaynak || '').split('.')[0]); }).filter(Boolean).join(' · ') + (costs.akkuyu ? ' · Akkuyu: ' + esc((costs.akkuyu.kaynak || '').split(',')[0]) : '') + '</p>';
      });
    });
  }

  /* ---------- Veri ve Yöntem çekmecesi ---------- */
  var SRC = { natural_gas: 'Doğal gaz', coal_imported: 'İthal kömür', lignite: 'Linyit', hard: 'Taş kömürü + asfaltit', hydro_dam: 'Barajlı hidro', international: 'Net ithalat', fuel_oil: 'Fuel-oil' };
  function vTable(title, lv, ms, alt) {
    lv = lv || {}; ms = ms || {}; alt = alt || {};
    var dm = alt.daily_mean_diffs || {}, an = alt.anomaly_from_month_hour_mean || {};
    var pct = function (v) { return v == null ? '—' : '%' + nf1.format(v * 100); };
    return '<h3>' + esc(title) + '</h3><div class="pn-scroll"><table><thead><tr><th>Kaynak</th><th>Düzey R²</th><th>Ort. saatlik hata</th><th>Hata / ort.</th><th>Pay: saatlik fark</th><th>Günlük fark</th><th>Ay-saat anomalisi</th><th>Model payı</th><th>Fark (puan)</th></tr></thead><tbody>' +
      Object.keys(SRC).filter(function (k) { return lv[k] || ms[k]; }).map(function (k) {
        var L = lv[k] || {}, S = ms[k] || {};
        var rc = L.R2 == null ? '' : (L.R2 < 0 ? 'is-neg' : (L.R2 < 0.5 ? 'is-weak' : ''));
        var dc = S.diff_pts != null && Math.abs(S.diff_pts) > 15 ? 'is-weak' : '';
        return '<tr><td>' + SRC[k] + '</td><td class="' + rc + '">' + num(L.R2, nf3) + '</td><td>' + (L.MAE_MWh == null ? '—' : nf0.format(L.MAE_MWh) + ' MW') + '</td><td>' + (L.MAE_pct_of_mean == null ? '—' : '%' + nf1.format(L.MAE_pct_of_mean)) + '</td><td>' + pct(S.empirical) + '</td><td>' + pct(dm[k]) + '</td><td>' + pct(an[k]) + '</td><td>' + pct(S.model_normalized) + '</td><td class="' + dc + '">' + (S.diff_pts == null ? '—' : nf1.format(S.diff_pts)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* Gerçek verideki gaz payı aralığı: saatlik fark, günlük fark, ay-saat anomalisi */
  function gasRange(M) {
    var a = [], s = M.marginal_shares_2023 && M.marginal_shares_2023.tum && M.marginal_shares_2023.tum.shares, alt = M.marginal_shares_2023_alt_empirical || {};
    if (s && s.natural_gas && s.natural_gas.empirical != null) a.push(s.natural_gas.empirical);
    ['daily_mean_diffs', 'anomaly_from_month_hour_mean'].forEach(function (k) { if (alt[k] && alt[k].natural_gas != null) a.push(alt[k].natural_gas); });
    if (!a.length) return '—';
    return '%' + nf0.format(Math.min.apply(null, a) * 100) + '–' + nf0.format(Math.max.apply(null, a) * 100);
  }
  /* Basit yöntem (eklenen MWh × ortalama yoğunluk) ile model kıyası; yapı bilinmiyorsa genel tablo */
  function baselineHTML(B) {
    var rows = Array.isArray(B) ? B : (Array.isArray(B.rows) ? B.rows : null);
    var h = '<h3>Basit yöntemle kıyas ' + TAG + '</h3><p class="pn-sub">Basit yöntem: eklenen enerji × 2023 ortalama karbon yoğunluğu. Küçük eklemede ikisi yakın; büyük eklemede basit yöntem fazla tahmin eder, çünkü üretim fazlasını göremez.</p>';
    var note = B.note_tr ? '<p class="pn-note">' + esc(Array.isArray(B.note_tr) ? B.note_tr.join(' ') : B.note_tr) + '</p>' : '';
    if (!rows || !rows.length) return h + note;
    var LBL = { added_GW: 'Eklenen sabit güç (GW)', added_TWh: 'Enerji (TWh)', simple_avg_intensity_MtCO2: 'Basit yöntem (Mt)', model_MtCO2: 'Model (Mt)', model_over_simple: 'Model / basit', surplus_TWh: 'Üretim fazlası (TWh)', hydro_deferred_TWh: 'Ertelenen hidro (TWh)' };
    var keys = Object.keys(rows[0]);
    return h + '<div class="pn-scroll"><table><thead><tr>' + keys.map(function (k) { return '<th>' + esc(LBL[k] || k) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + keys.map(function (k) { var v = r[k]; return '<td>' + (typeof v === 'number' ? (Math.abs(v) >= 100 ? nf0.format(v) : nf2.format(v)) : esc(v)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' + note;
  }
  function list(arr, prefix) { return (arr || []).map(function (s) { return '<li>' + esc((prefix || '') + s) + '</li>'; }).join(''); }
  function method(el, D) {
    injectStyle();
    el.innerHTML = '<div class="pn"><p class="pn-wait">Yükleniyor…</p></div>';
    Promise.all([getJSON('model_metrics.json'), getJSON('costs.json')]).then(function (a) {
      var M = a[0] || {}, costs = a[1], T = M.test_2024, tum = function (x) { return x && x.tum && x.tum.shares; };
      var cal = (D.profiles && D.profiles.meta && D.profiles.meta.wind_calibration) || {}, val = cal.validation || M.wind_calibration || {};
      var h = '<div class="pn">';
      h += '<h3>Yöntem, üç adımda</h3><ul>' +
        '<li><b>Şebeke modeli:</b> 2018–2023 saatlik EPİAŞ verisiyle, kalan yük değişince hangi santralin üretiminin ne kadar değiştiği öğrenildi (makine öğrenmesi). Bu tepki 0–30 GW eklemede saat saat tabloya döküldü.</li>' +
        '<li><b>Konum:</b> 81 il için 2023 saatlik güneş ve rüzgâr kapasite faktörü (ERA5 yeniden analiz).</li>' +
        '<li><b>Yerleşim:</b> bütçe 100 MW adımlarla, o an en çok CO₂ düşüren il + teknolojiye verilir (matematiksel optimizasyon).</li></ul>';
      var gas23 = tum(M.marginal_shares_2023) && tum(M.marginal_shares_2023).natural_gas;
      h += '<p class="pn-note">Kömür santralleri neredeyse sabit çalıştığı için düzey R² onlarda düşük çıkar; yük değişimini çoğunlukla doğal gaz karşılıyor' +
        (gas23 ? ' (model ' + '%' + nf0.format(gas23.model_normalized * 100) + ', gerçek veride ' + gasRange(M) + ')' : '') + '. Ortalama saatlik hata MW cinsindendir.</p>';
      h += vTable('Model doğrulama: test yılı 2023', M.level_test_2023, tum(M.marginal_shares_2023), M.marginal_shares_2023_alt_empirical);
      if (T) h += vTable('Model doğrulama: test yılı 2024 (eğitim ' + (T.train_years || '') + ')', T.level, tum(T.marginal_shares), T.marginal_shares_alt_empirical);
      var dev = (M.large_deviations_gt15pts || []).map(function (s) { return '2023: ' + s; }).concat(T && T.large_deviations_gt15pts ? T.large_deviations_gt15pts.map(function (s) { return '2024: ' + s; }) : []);
      if (dev.length) h += '<p class="pn-note">15 puandan büyük sapmalar: ' + dev.map(esc).join(' · ') + '</p>';
      if (T && T.ember_2024_twh_check) {
        var EL = { Coal: 'Kömür', Gas: 'Doğal gaz', Hydro: 'Hidro', Wind: 'Rüzgâr', Solar: 'Güneş', 'Total generation': 'Toplam üretim' };
        h += '<h3>2024 verisi Ember ile (TWh)</h3><div class="pn-scroll"><table><thead><tr><th>Kaynak</th><th>Veri seti</th><th>Ember</th><th>Fark</th></tr></thead><tbody>' +
          Object.keys(T.ember_2024_twh_check).map(function (k) {
            var v = T.ember_2024_twh_check[k], d = v.ember ? (v.dataset / v.ember - 1) * 100 : null;
            return '<tr><td>' + esc(EL[k] || k) + '</td><td>' + num(v.dataset, nf1) + '</td><td>' + num(v.ember, nf1) + '</td><td class="' + (d != null && Math.abs(d) > 5 ? 'is-weak' : '') + '">' + (d == null ? '—' : (d >= 0 ? '+' : '−') + '%' + nf1.format(Math.abs(d))) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      if (M.baseline_comparison) h += baselineHTML(M.baseline_comparison);
      if (cal.label_tr || val.k) {
        h += '<h3>Rüzgâr kalibrasyonu</h3><p>' + esc(cal.label_tr || '') + '</p>';
        if (val.hourly_r_calibrated != null) h += '<p class="pn-sub">Ulusal rüzgâr üretimiyle korelasyon: saatlik r = ' + nf3.format(val.hourly_r_calibrated) + (val.daily_r_calibrated != null ? ', günlük r = ' + nf3.format(val.daily_r_calibrated) : '') + (val.target_fleet_cf != null ? ' · hedef filo kapasite faktörü %' + nf1.format(val.target_fleet_cf * 100) : '') + '</p>';
      }
      var lim = list(M.limits_tr);
      if (lim) h += '<h3>Bilinen sınırlar</h3><ul>' + lim + '</ul>';
      var notes = list(M.notes_tr) + (T ? list(T.notes_tr, '2024: ') : '');
      if (notes) h += '<h3>Notlar</h3><ul>' + notes + '</ul>';
      if (costs) h += '<h3>Maliyet kaynakları ' + ASSUME + '</h3><ul>' + ['solar', 'wind', 'nuclear'].map(function (k) { var t = costs.technologies[k]; return t ? '<li>' + ({ solar: 'Güneş', wind: 'Rüzgâr', nuclear: 'Nükleer' })[k] + ': ' + esc(t.kaynak) + ' (' + esc(t.sayfa_tablo) + ')</li>' : ''; }).join('') +
        (costs.akkuyu ? '<li>Akkuyu: ' + esc(costs.akkuyu.kaynak) + '</li>' : '') + '</ul>';
      h += '<h3>Veri kaynakları ve lisanslar</h3><ul><li><b>EPİAŞ Şeffaflık Platformu saatlik üretim ve tüketim 2018–2023 (Kaggle derlemesi)</b>: şebeke modeli, kalan yük, karbon yoğunluğu · <span class="pn-sub">lisans doğrulanamadı</span></li><li><b>Hourly Electricity Production & Weather of Turkey (Kaggle, EPİAŞ + Open-Meteo derlemesi)</b>: 2024 sınama seti · <span class="pn-sub">MIT</span></li><li><b>Open-Meteo Historical Weather API, ERA5 yeniden analiz (model)</b>: il güneş ve rüzgâr profilleri · <span class="pn-sub">CC BY 4.0; ERA5: Copernicus</span></li><li><b>Ember yıllık ve aylık elektrik verisi</b>: karşılaştırma, rüzgâr kalibrasyonu · <span class="pn-sub">CC BY 4.0</span></li><li><b>PVGIS 5.3 (AB JRC, model)</b>: güneş profilinin doğrulanması · <span class="pn-sub">lisans metni doğrulanamadı</span></li><li><b>EPDK 2025 Elektrik Piyasası Gelişim Raporu ve Aralık 2025 aylık sektör raporu</b>: il tüketimi, kurulu güç, üretim · <span class="pn-sub">atıfla kullanılır</span></li><li><b>TÜİK ADNKS il nüfusları 2025</b>: nüfus, kişi başı göstergeler, nüfus yoğunluğu · <span class="pn-sub">kaynak gösterilerek kullanılabilir</span></li><li><b>Climate TRACE (santral ve il tahminleri, model)</b>: il emisyon ve fosil dışı payı katmanları · <span class="pn-sub">CC BY 4.0</span></li><li><b>IRENA, Renewable Power Generation Costs in 2025</b>: güneş ve rüzgâr yatırım maliyeti · <span class="pn-sub">atıfla serbest kullanım</span></li><li><b>IEA ve OECD-NEA, Projected Costs of Generating Electricity 2020</b>: nükleer yatırım maliyeti, ömürler · <span class="pn-sub">lisans bilgisi çelişkili</span></li><li><b>Akkuyu proje bedeli açıklaması (Interfax, 13.06.2024)</b>: Akkuyu maliyet karşılaştırması · <span class="pn-sub">haber; yalnız atıf</span></li><li><b>WRI Global Power Plant Database v1.3</b>: santral konumları · <span class="pn-sub">CC BY 4.0</span></li><li><b>Wikidata</b>: il listesi, nükleer sahalar · <span class="pn-sub">CC0</span></li><li><b>geoBoundaries / OpenStreetMap il sınırları</b>: harita · <span class="pn-sub">CC BY-SA 2.0</span></li><li><b>IPCC 2006 yakıt katsayıları (AB 2018/2066 Ek VI üzerinden)</b>: doğrudan CO₂ hesabı · <span class="pn-sub">lisans doğrulanamadı</span></li></ul>' +
        '<p class="pn-sub">Tam liste, bağlantılar ve dosyalar: <a href="https://github.com/Ayz345/FenTek/blob/main/VERI_KAYNAKLARI.md" target="_blank" rel="noopener" style="color:#5fe9f2">VERI_KAYNAKLARI.md</a></p>';
      h += '<h3>Doğrulama görselleri</h3>' +
        '<figure><img src="' + BASE().replace(/data\/$/, '') + 'img/gunluk_uretim_2023.png" alt="2023 ortalama gün, kaynak bazında saatlik üretim" loading="lazy" onerror="this.parentNode.remove()"><figcaption>2023 ortalama gün: kaynak bazında saatlik üretim</figcaption></figure>' +
        '<figure><img src="' + BASE().replace(/data\/$/, '') + 'img/karbon_yogunlugu_2023.png" alt="2023 saatlik karbon yoğunluğu ve kalan yük" loading="lazy" onerror="this.parentNode.remove()"><figcaption>2023 saatlik karbon yoğunluğu ve kalan yük; aylık ortalama</figcaption></figure>';
      h += '</div>';
      el.innerHTML = h;
    });
  }

  Sim.recs = { compute: computeRecs, mixPlacement: mixPlacement };
  Sim.panels = { details: details, method: method, injectStyle: injectStyle };
})(window);
