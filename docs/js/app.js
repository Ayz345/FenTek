/* Sim.app — sayfa durumu, olaylar ve DOM bağlama.
   Açılışta önerilen senaryo matematiksel optimizasyonla veriden hesaplanır; hiçbir sonuç sayısı koda gömülü değildir. */
(function (global) {
  'use strict';
  var Sim = (global.Sim = global.Sim || {});

  /* Önerilen senaryo: Akkuyu 4 ünite + 10 GW optimize güneş/rüzgâr (Fable kararı). */
  var BEST = { budgetMW: 10000, nuclear: { akkuyu: 4 }, capMW: 2000 };
  var BLOCK_MW = 100;
  var ASSUMED_UNIT_MW = 1200;   // ünite gücü açıklanmamış sahalar için varsayım
  var MAX_UNITS = 4;

  var D = null;
  var state = { add: {}, nuc: { akkuyu: 0, sinop: 0, igneada: 0 }, layer: 'solar', showSites: true, selected: null, capMW: BEST.capMW };
  var best = { add: null, R: null, Rn: null, Rr: null, addR: null };
  var busy = false;
  var SITES = {};   // id -> { site, unitMW, assumed }

  var nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nf3 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  function $(id) { return document.getElementById(id); }
  function setText(id, t) { var e = $(id); if (e) e.textContent = t; }
  function fmtMW(mw) { return mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW'; }
  function fmtMt(mt) { return nf2.format(mt) + ' Mt CO₂/yıl'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function prov(plaka) { return D.provinces[plaka - 1] || { il: 'İl ' + plaka }; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function cfPct() { return '%' + nf0.format(Sim.engine.nuclearCF() * 100); }

  /* ---------- Nükleer sahalar ---------- */
  function setupSites() {
    (D.nuclearSites || []).forEach(function (s) {
      if (s.kind !== 'nuclear') return;
      var unit = s.unit_mw || null, assumed = false;
      if (!unit) { unit = ASSUMED_UNIT_MW; assumed = true; }
      SITES[s.id] = { site: s, unitMW: unit, assumed: assumed };
    });
    if (!SITES.akkuyu) SITES.akkuyu = { site: { id: 'akkuyu', name: 'Akkuyu', il: 'Mersin', mw: 4800 }, unitMW: 1200, assumed: true };
    Object.keys(state.nuc).forEach(function (k) { if (!SITES[k]) delete state.nuc[k]; });
  }
  function nucMW(nuc) {
    var t = 0; Object.keys(nuc || {}).forEach(function (k) { if (SITES[k]) t += (nuc[k] || 0) * SITES[k].unitMW; }); return t;
  }
  function maxUnits(id) {
    var S = SITES[id]; if (!S) return 0;
    if (S.site.units) return S.site.units;
    if (S.site.mw && !S.assumed) return Math.round(S.site.mw / S.unitMW);
    return MAX_UNITS;
  }

  function scenario() { return { add: state.add, nuclearMW: nucMW(state.nuc) }; }
  function cloneAdd(a) { var o = {}; Object.keys(a || {}).forEach(function (k) { o[k] = { solar: a[k].solar || 0, wind: a[k].wind || 0 }; }); return o; }
  function totalRenewMW(a) { var t = 0; Object.keys(a).forEach(function (k) { t += (a[k].solar || 0) + (a[k].wind || 0); }); return t; }
  function placementText(a, n) {
    return Object.keys(a).map(function (k) {
      return { plaka: +k, mw: (a[k].solar || 0) + (a[k].wind || 0), s: a[k].solar || 0, w: a[k].wind || 0 };
    }).sort(function (x, y) { return y.mw - x.mw; }).slice(0, n || 99).map(function (x) {
      var parts = [];
      if (x.w) parts.push(fmtMW(x.w) + ' rüzgâr');
      if (x.s) parts.push(fmtMW(x.s) + ' güneş');
      return prov(x.plaka).il + ' ' + parts.join(' + ');
    }).join(', ');
  }

  /* ---------- Rozet ---------- */
  function renderBadge() {
    var b = $('data-badge'); if (!b) return;
    b.classList.remove('is-loading');
    if (D.isMock) {
      document.body.classList.add('is-mock');
      b.classList.add('is-mock');
      b.textContent = 'ÖRNEK VERİ: gerçek model çıktısı bekleniyor (' + D.mockParts.join(', ') + ')';
    } else {
      document.body.classList.remove('is-mock');
      b.classList.add('is-real');
      b.textContent = '2023 şebeke verisi · model tahmini';
    }
  }

  /* ---------- Ana bölüm: üç sayı ---------- */
  function renderHero() {
    var Rn = best.Rn, Rc = best.R, Rr = best.Rr;
    if (Rn) {
      setText('hero-nuclear', fmtMt(Rn.avoided_mt));
      setText('hero-nuclear-sub', fmtMW(Rn.nuclear_mw) + ' sabit baz yük · KF ' + cfPct() + ' · ' + nf1.format(Rn.added_mwh / 1e6) +
        ' TWh/yıl · üretim fazlası ' + nf0.format(Rn.surplus_mwh / 1000) + ' GWh');
    }
    if (Rc) {
      setText('hero-value', fmtMt(Rc.avoided_mt));
      setText('hero-combined', fmtMt(Rc.avoided_mt));
      setText('hero-combined-sub', 'Üretim fazlası ' + nf0.format(Rc.surplus_mwh / 1000) + ' GWh (' + nf0.format(Rc.surplus_hours) + ' saat)' +
        (Rn ? '; yalnız nükleerde ' + nf0.format(Rn.surplus_mwh / 1000) + ' GWh' : '') + '. Esneklik / depolama ihtiyacı büyür.');
      var txt = 'Önerimiz: Akkuyu ' + (BEST.nuclear.akkuyu || 0) + ' ünite (' + fmtMW(nucMW(BEST.nuclear)) + ') + ' + fmtMW(BEST.budgetMW) +
        ' güneş ve rüzgâr, matematiksel optimizasyonla: ' + placementText(best.add) + '. Şebeke yoğunluğu ' +
        nf0.format(Rc.intensity_before) + ' → ' + nf0.format(Rc.intensity_after) + ' g CO₂/kWh.';
      if (D.isMock) txt = 'ÖRNEK VERİYLE HESAPLANDI, gerçek sonuç değildir. ' + txt;
      setText('hero-sub', txt);
    }
    if (Rr) {
      setText('hero-renew', fmtMt(Rr.avoided_mt));
      setText('hero-renew-sub', 'Optimize yerleşim: ' + placementText(best.addR, 4) + (Object.keys(best.addR).length > 4 ? '…' : ''));
    }
    if (Rn && Rc && Rr) {
      var diff = Rc.avoided_mt - (Rn.avoided_mt + Rr.avoided_mt);
      setText('hero-overlap', (diff >= 0 ? '+' : '−') + nf2.format(Math.abs(diff)) + ' Mt: birlikte değer, ayrı ayrı toplamdan ' +
        (diff >= 0 ? 'büyük' : 'küçük') + ' (model belirsizliği içinde)');
    }
  }

  /* ---------- Senaryo sonuçları ---------- */
  function renderResults() {
    var R = Sim.engine.evaluate(scenario());
    state.lastR = R;
    setText('kpi-avoided', nf2.format(R.avoided_mt) + ' Mt/yıl');
    setText('kpi-ci-before', nf0.format(R.intensity_before) + ' g/kWh');
    setText('kpi-ci-after', nf0.format(R.intensity_after) + ' g/kWh');
    setText('kpi-surplus-gwh', nf0.format(R.surplus_mwh / 1000) + ' GWh');
    setText('kpi-surplus-h', nf0.format(R.surplus_hours) + ' saat');
    if (best.R && best.R.avoided_t > 0) setText('kpi-vs-best', R.avoided_t > 0 ? '%' + nf0.format((R.avoided_t / best.R.avoided_t) * 100) : '—');
    setText('total-mw', fmtMW(totalRenewMW(state.add) + nucMW(state.nuc)));

    if (Sim.charts) {
      Sim.charts.daily($('chart-daily'), R.daily);
      Sim.charts.fuels($('chart-fuels'), R.byFuel);
      Sim.charts.compare($('chart-compare'), { portfolio: R, nuclearEq: R.added_mwh > 0 ? Sim.engine.nuclearEquivalent(R) : null });
    }
    renderList(); renderNuclearUI(); renderMap(); renderProvincePanel();
  }

  function renderMap() {
    if (!Sim.map) return;
    Sim.map.update({ layer: state.layer, values: Sim.engine.marginal(state.layer), add: state.add, sites: D.nuclearSites, showSites: state.showSites });
  }

  /* ---------- Portföy listesi ---------- */
  function renderList() {
    var el = $('selected-list'); if (!el) return;
    var keys = Object.keys(state.add).filter(function (k) { return (state.add[k].solar || 0) + (state.add[k].wind || 0) > 0; })
      .sort(function (a, b) { var A = state.add[a], B = state.add[b]; return (B.solar + B.wind) - (A.solar + A.wind); });
    var html = '';
    Object.keys(state.nuc).forEach(function (id) {
      var u = state.nuc[id]; if (!u) return;
      var S = SITES[id];
      html += '<div class="sel-row sel-nuclear"><span class="sel-name">' + esc(siteLabel(S.site)) + ' nükleer</span>' +
        '<span class="sel-mw">' + u + ' ünite · ' + fmtMW(u * S.unitMW) + (S.assumed ? ' (varsayım)' : '') + '</span></div>';
    });
    if (!keys.length && !html) {
      el.innerHTML = '<p class="empty-state">Henüz il eklenmedi. Haritadan bir ile tıklayın veya "En iyi yerleşimi bul" düğmesini çalıştırın.</p>';
      return;
    }
    keys.forEach(function (k) {
      var a = state.add[k], parts = [];
      if (a.solar) parts.push('<span class="sel-solar">' + fmtMW(a.solar) + ' güneş</span>');
      if (a.wind) parts.push('<span class="sel-wind">' + fmtMW(a.wind) + ' rüzgâr</span>');
      html += '<div class="sel-row" data-plaka="' + k + '">' +
        '<button type="button" class="sel-name" data-open="' + k + '">' + pad2(+k) + ' ' + esc(prov(+k).il) + '</button>' +
        '<span class="sel-mw">' + parts.join(' · ') + '</span>' +
        '<button type="button" class="sel-remove" data-remove="' + k + '" aria-label="' + esc(prov(+k).il) + ' ilini çıkar">×</button></div>';
    });
    el.innerHTML = html;
  }
  function shortName(site) { return String(site.name || site.id).replace(/ Nükleer Güç Santrali$/, ''); }
  function siteLabel(site) { var n = shortName(site); return site.il && site.il !== n ? n + ' (' + site.il + ')' : n; }

  /* ---------- Nükleer denetimleri ---------- */
  function renderNuclearUI() {
    var r = $('nuclear-range');
    var ak = state.nuc.akkuyu || 0, A = SITES.akkuyu;
    if (r) { r.max = maxUnits('akkuyu'); r.value = ak; }
    setText('nuclear-label', ak + ' ünite · ' + nf0.format(ak * A.unitMW) + ' MW · KF ' + cfPct());
    var el = $('nuclear-extra'); if (!el) return;
    var html = '';
    ['sinop', 'igneada'].forEach(function (id) {
      var S = SITES[id]; if (!S) return;
      var u = state.nuc[id] || 0, mx = maxUnits(id);
      var meta = S.site.mw ? 'Önerilen saha · ' + fmtMW(S.site.mw) + ' (Wikidata) · ünite ' + fmtMW(S.unitMW) + ' varsayım'
        : 'Aday saha, güç açıklanmadı · ünite ' + fmtMW(S.unitMW) + ' varsayım';
      html += '<div class="nx-row" data-site="' + id + '"><div class="nx-info"><span class="nx-name">' + esc(siteLabel(S.site)) + '</span>' +
        '<span class="nx-meta">' + esc(meta) + '</span></div>' +
        '<div class="nx-stepper"><button type="button" class="nx-btn" data-site="' + id + '" data-delta="-1" aria-label="' + esc(shortName(S.site)) + ' bir ünite azalt"' + (u <= 0 ? ' disabled' : '') + '>−</button>' +
        '<strong class="nx-val">' + u + ' ünite</strong>' +
        '<button type="button" class="nx-btn" data-site="' + id + '" data-delta="1" aria-label="' + esc(shortName(S.site)) + ' bir ünite ekle"' + (u >= mx ? ' disabled' : '') + '>+</button></div>' +
        (S.assumed || !S.site.units ? '<span class="assume-tag">varsayım</span>' : '') + '</div>';
    });
    el.innerHTML = html;
  }

  /* ---------- İl kutusu ---------- */
  function renderProvincePanel() {
    var el = $('province-panel'); if (!el) return;
    var pk = state.selected;
    if (!pk) { el.hidden = true; el.innerHTML = ''; return; }
    var p = prov(pk), a = state.add[pk] || { solar: 0, wind: 0 };
    function row(kind, label, val) {
      var m = Sim.engine.marginal(kind)[pk - 1], cf = Sim.engine.annualCF(pk, kind);
      var extra = '';
      if (kind === 'wind' && p.cf_wind_center != null) {
        extra = p.wind_points > 0 ? ' · il içi ERA5 noktası (il merkezi %' + nf0.format(p.cf_wind_center * 100) + ')' : ' · il merkezi verisi';
      }
      return '<div class="pp-ctrl" data-kind="' + kind + '">' +
        '<div class="pp-ctrl-info"><span class="pp-kind pp-' + kind + '">' + label + '</span>' +
        '<span class="pp-meta">' + nf0.format(m) + ' t CO₂/MW·yıl · KF %' + nf0.format(cf * 100) + esc(extra) + '</span></div>' +
        '<div class="pp-stepper">' +
        '<button type="button" class="pp-btn" data-kind="' + kind + '" data-delta="-' + BLOCK_MW + '" aria-label="' + label + ' 100 MW azalt"' + (val <= 0 ? ' disabled' : '') + '>−100</button>' +
        '<strong class="pp-val">' + fmtMW(val) + '</strong>' +
        '<button type="button" class="pp-btn" data-kind="' + kind + '" data-delta="' + BLOCK_MW + '" aria-label="' + label + ' 100 MW ekle">+100</button>' +
        '</div></div>';
    }
    el.innerHTML = '<div class="pp-head"><strong class="pp-title">' + pad2(pk) + ' ' + esc(p.il) + '</strong>' +
      '<button type="button" class="pp-close" aria-label="Kapat">×</button></div>' +
      row('solar', 'Güneş', a.solar || 0) + row('wind', 'Rüzgâr', a.wind || 0) +
      '<p class="pp-note">İlk 1 MW için yıllık etki · model tahmini. Büyük eklemede doyum hesaba katılır.</p>';
    el.hidden = false;
  }
  function changeProvince(pk, kind, delta) {
    var a = state.add[pk] || (state.add[pk] = { solar: 0, wind: 0 });
    a[kind] = Math.max(0, (a[kind] || 0) + delta);
    if (!a.solar && !a.wind) delete state.add[pk];
    renderResults();
  }

  /* ---------- Model doğrulama tablosu (model_metrics.json olduğu gibi) ---------- */
  var SRC_LABEL = { natural_gas: 'Doğal gaz', coal_imported: 'İthal kömür', lignite: 'Linyit', hard: 'Taş kömürü + asfaltit',
    hydro_dam: 'Barajlı hidro', international: 'Net ithalat', fuel_oil: 'Fuel-oil' };
  function num(v, f) { return v == null || isNaN(v) ? '—' : f.format(v); }
  function metricsTable(title, lv, ms, alt) {
    lv = lv || {}; ms = ms || {}; alt = alt || {};
    var dm = alt.daily_mean_diffs || {}, an = alt.anomaly_from_month_hour_mean || {};
    var pct = function (v) { return v == null ? '—' : '%' + nf1.format(v * 100); };
    var keys = Object.keys(SRC_LABEL).filter(function (k) { return lv[k] || ms[k]; });
    var rows = keys.map(function (k) {
      var L = lv[k] || {}, S = ms[k] || {};
      var r2c = L.R2 == null ? 'num' : (L.R2 < 0 ? 'num is-neg is-weak' : (L.R2 < 0.5 ? 'num is-weak' : 'num'));
      var dc = S.diff_pts != null && Math.abs(S.diff_pts) > 15 ? 'num is-weak' : 'num';
      return '<tr><td>' + SRC_LABEL[k] + '</td><td class="' + r2c + '">' + num(L.R2, nf3) + '</td>' +
        '<td class="num">' + (L.MAE_pct_of_mean == null ? '—' : '%' + nf1.format(L.MAE_pct_of_mean)) + '</td>' +
        '<td class="num">' + pct(S.empirical) + '</td><td class="num">' + pct(dm[k]) + '</td><td class="num">' + pct(an[k]) + '</td>' +
        '<td class="num">' + pct(S.model_normalized) + '</td><td class="' + dc + '">' + (S.diff_pts == null ? '—' : nf1.format(S.diff_pts)) + '</td></tr>';
    }).join('');
    return '<div class="metrics-block" style="min-width:0;flex:1 1 440px"><h4 class="method-title">' + esc(title) + '</h4>' +
      '<div class="table-scroll" style="overflow-x:auto"><table class="metrics-table"><thead><tr>' +
      '<th>Kaynak</th><th>Düzey R²</th><th>MAE / ort.</th><th>Pay: saatlik fark</th><th>Günlük ort. fark</th><th>Ay-saat anomalisi</th><th>Model payı</th><th>Fark (puan)</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }
  function liList(arr) { return (arr || []).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join(''); }
  function renderMetrics() {
    var el = $('model-metrics'); if (!el) return;
    fetch((global.SIM_DATA_BASE || 'data/') + 'model_metrics.json' + (global.ASSET_V ? '?v=' + global.ASSET_V : ''), { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (M) {
      var tum = function (x) { return x && x.tum && x.tum.shares; };
      var html = '<h3 class="method-title">Model doğrulama: eğitimde görülmeyen yıllar, olduğu gibi</h3>' +
        '<div class="metrics-pair" style="display:flex;flex-wrap:wrap;gap:24px">' +
        metricsTable('Test 2023', M.level_test_2023, tum(M.marginal_shares_2023), M.marginal_shares_2023_alt_empirical);
      var T = M.test_2024;
      if (T) html += metricsTable('Test 2024' + (T.train_years ? ' (eğitim ' + esc(T.train_years) + ')' : ''), T.level, tum(T.marginal_shares), T.marginal_shares_alt_empirical);
      html += '</div>';
      var dev = (M.large_deviations_gt15pts || []).map(function (s) { return '2023 ' + s; })
        .concat(T && T.large_deviations_gt15pts ? T.large_deviations_gt15pts.map(function (s) { return '2024 ' + s; }) : []);
      if (dev.length) html += '<p class="control-hint"><strong>15 puandan büyük sapmalar:</strong> ' + dev.map(esc).join(' · ') + '</p>';
      if (T && T.ember_2024_twh_check) {
        var EL = { Coal: 'Kömür', Gas: 'Doğal gaz', Hydro: 'Hidro', Wind: 'Rüzgâr', Solar: 'Güneş', 'Total generation': 'Toplam üretim' };
        var er = Object.keys(T.ember_2024_twh_check).map(function (k) {
          var v = T.ember_2024_twh_check[k], d = v.ember ? (v.dataset / v.ember - 1) * 100 : null;
          return '<tr><td>' + esc(EL[k] || k) + '</td><td class="num">' + num(v.dataset, nf1) + '</td><td class="num">' + num(v.ember, nf1) + '</td>' +
            '<td class="' + (d != null && Math.abs(d) > 5 ? 'num is-weak' : 'num') + '">' + (d == null ? '—' : (d >= 0 ? '+' : '−') + '%' + nf1.format(Math.abs(d))) + '</td></tr>';
        }).join('');
        html += '<h4 class="method-title">2024 veri kontrolü: veri seti ve Ember (TWh)</h4><div class="table-scroll" style="overflow-x:auto"><table class="metrics-table">' +
          '<thead><tr><th>Kaynak</th><th>Veri seti</th><th>Ember</th><th>Fark</th></tr></thead><tbody>' + er + '</tbody></table></div>';
      }
      var lim = liList(M.limits_tr);
      if (lim) html += '<h4 class="method-title">Bilinen sınırlar (veri oturumu)</h4><ul class="limits-list">' + lim + '</ul>';
      var notes = liList(M.notes_tr) + (T ? liList((T.notes_tr || []).map(function (s) { return '2024: ' + s; })) : '');
      if (notes) html += '<h4 class="method-title">Notlar</h4><ul class="limits-list">' + notes + '</ul>';
      el.innerHTML = html;
      el.hidden = false;
    }).catch(function () { el.hidden = true; });
  }

  /* ---------- Doğrulama görselleri (docs/img, veri oturumunun çıktısı) ---------- */
  var IMG_BASE = (global.SIM_DATA_BASE || 'data/').replace(/data\/$/, '');
  var IMAGES = [
    { src: IMG_BASE + 'img/gunluk_uretim_2023.png', cap: '2023 ortalama gün: kaynak bazında saatlik üretim (EPİAŞ verisinin Kaggle derlemesi; güneş yalnızca lisanslı)' },
    { src: IMG_BASE + 'img/karbon_yogunlugu_2023.png', cap: '2023 saatlik karbon yoğunluğu ve kalan yük; aylık ortalama yoğunluk (baca CO₂, IPCC 2006 katsayıları)' }
  ];
  function renderImages() {
    var el = $('validation-images'); if (!el) return;
    el.innerHTML = IMAGES.map(function (im) {
      return '<figure class="val-fig" style="margin:0;min-width:0;max-width:100%"><img style="display:block;max-width:100%;height:auto" src="' + im.src +
        '" alt="' + esc(im.cap) + '" loading="lazy" onerror="this.closest(\'figure\').remove()"><figcaption>' + esc(im.cap) + '</figcaption></figure>';
    }).join('');
    el.hidden = false;
  }

  /* ---------- Kontroller ---------- */
  function setProgress(frac, text) {
    var el = $('progress'); if (!el) return;
    if (frac == null) { el.hidden = true; el.style.display = 'none'; return; }
    el.hidden = false; el.style.display = '';
    var fill = el.querySelector('.opt-progress-fill'); if (fill) fill.style.width = Math.round(frac * 100) + '%';
    var t = el.querySelector('.opt-progress-text'); if (t) t.textContent = text || ('Hesaplanıyor… %' + Math.round(frac * 100));
  }
  function setBusy(b) { busy = b; ['btn-optimize', 'btn-best', 'btn-reset'].forEach(function (id) { var e = $(id); if (e) e.disabled = b; }); }
  function budgetMW() { var r = $('budget-range'); return r ? +r.value : BEST.budgetMW; }
  function syncBudgetUI() { setText('budget-label', nf0.format(budgetMW()) + ' MW'); }

  /* Yeni sayfayla aynı kural: nüfus yoğunluğu 1.000 kişi/km² üstündeki illere rüzgâr önerilmez (arazi kısıtı varsayımı). */
  var DENSE_LIMIT = 1000, denseCache = null;
  function ringArea(r) { var a = 0, R = Math.PI / 180; for (var i = 0; i < r.length; i++) { var p1 = r[i], p2 = r[(i + 1) % r.length]; a += (p2[0] - p1[0]) * R * (2 + Math.sin(p1[1] * R) + Math.sin(p2[1] * R)); } return Math.abs(a * 6371.0088 * 6371.0088 / 2); }
  function denseProvinces() {
    if (denseCache) return denseCache;
    denseCache = [];
    ((D.geojson && D.geojson.features) || []).forEach(function (f) {
      var pk = f.properties.plaka || parseInt(String(f.properties.shapeISO).slice(3), 10);
      var polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      var km2 = polys.reduce(function (t, p) { return t + ringArea(p[0]) - p.slice(1).reduce(function (u, h) { return u + ringArea(h); }, 0); }, 0);
      var pop = (D.provinces[pk - 1] || {}).nufus;
      if (pop && km2 && pop / km2 > DENSE_LIMIT) denseCache.push(pk);
    });
    return denseCache;
  }

  function runOptimize(budget, nuclearMW, capMW, label) {
    setBusy(true);
    setProgress(0, label + ' %0');
    return Sim.engine.optimize({ budgetMW: budget, blockMW: BLOCK_MW, capMW: capMW, nuclearMW: nuclearMW, noWind: denseProvinces(),
      onProgress: function (f) { setProgress(f, label + ' %' + Math.round(f * 100)); } })
      .then(function (add) { setBusy(false); setProgress(null); return add; });
  }

  function bind() {
    document.querySelectorAll('[data-layer]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.layer = b.getAttribute('data-layer') === 'wind' ? 'wind' : 'solar';
        document.querySelectorAll('[data-layer]').forEach(function (x) {
          var on = x === b; x.classList.toggle('is-active', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderMap();
      });
    });
    var ts = $('toggle-sites');
    if (ts) ts.addEventListener('change', function () { state.showSites = ts.checked; renderMap(); });
    var nr = $('nuclear-range');
    if (nr) nr.addEventListener('input', function () { state.nuc.akkuyu = +nr.value; renderResults(); });
    var nx = $('nuclear-extra');
    if (nx) nx.addEventListener('click', function (e) {
      var b = e.target.closest('.nx-btn'); if (!b) return;
      var id = b.getAttribute('data-site');
      state.nuc[id] = Math.max(0, Math.min(maxUnits(id), (state.nuc[id] || 0) + (+b.getAttribute('data-delta'))));
      renderResults();
    });
    var br = $('budget-range');
    if (br) br.addEventListener('input', syncBudgetUI);
    var cs = $('cap-select');
    if (cs) { cs.value = String(state.capMW); cs.addEventListener('change', function () { state.capMW = +cs.value; }); }

    var bo = $('btn-optimize');
    if (bo) bo.addEventListener('click', function () {
      if (busy) return;
      runOptimize(budgetMW(), nucMW(state.nuc), state.capMW, 'En iyi yerleşim aranıyor…').then(function (add) { state.add = add; renderResults(); });
    });
    var bb = $('btn-best');
    if (bb) bb.addEventListener('click', function () {
      if (busy || !best.add) return;
      state.add = cloneAdd(best.add); state.nuc = { akkuyu: 0, sinop: 0, igneada: 0 };
      Object.keys(BEST.nuclear).forEach(function (k) { state.nuc[k] = BEST.nuclear[k]; });
      state.capMW = BEST.capMW; if (cs) cs.value = String(state.capMW);
      if (br) br.value = BEST.budgetMW;
      syncBudgetUI(); renderResults();
    });
    var bz = $('btn-reset');
    if (bz) bz.addEventListener('click', function () {
      if (busy) return;
      state.add = {}; state.nuc = { akkuyu: 0, sinop: 0, igneada: 0 }; state.selected = null;
      if (Sim.map && Sim.map.select) Sim.map.select(null);
      renderResults();
    });
    var sl = $('selected-list');
    if (sl) sl.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove]');
      if (rm) { delete state.add[rm.getAttribute('data-remove')]; renderResults(); return; }
      var op = e.target.closest('[data-open]');
      if (op) selectProvince(+op.getAttribute('data-open'));
    });
    var pp = $('province-panel');
    if (pp) pp.addEventListener('click', function (e) {
      if (e.target.closest('.pp-close')) { selectProvince(null); return; }
      var btn = e.target.closest('.pp-btn');
      if (btn && state.selected) changeProvince(state.selected, btn.getAttribute('data-kind'), +btn.getAttribute('data-delta'));
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.selected) selectProvince(null); });
  }
  function selectProvince(pk) {
    state.selected = pk || null;
    if (Sim.map && Sim.map.select) Sim.map.select(state.selected);
    renderProvincePanel();
  }

  /* ---------- Başlat ---------- */
  function start() {
    Sim.data.load().then(function (data) {
      D = data;
      Sim.engine.init(D);
      setupSites();
      renderBadge();
      if (Sim.map) Sim.map.init($('map'), { geojson: D.geojson, provinces: D.provinces, onSelect: selectProvince });
      bind(); renderImages(); renderMetrics();
      var br = $('budget-range'); if (br) br.value = BEST.budgetMW;
      syncBudgetUI();
      var bestNuc = nucMW(BEST.nuclear);
      best.Rn = Sim.engine.evaluate({ add: {}, nuclearMW: bestNuc });
      Object.keys(BEST.nuclear).forEach(function (k) { state.nuc[k] = BEST.nuclear[k]; });
      renderHero(); renderResults();
      return runOptimize(BEST.budgetMW, bestNuc, BEST.capMW, 'Önerilen yerleşim hesaplanıyor (1/2)…').then(function (add) {
        best.add = add;
        best.R = Sim.engine.evaluate({ add: add, nuclearMW: bestNuc });
        state.add = cloneAdd(add);
        renderHero(); renderResults();
        return runOptimize(BEST.budgetMW, 0, BEST.capMW, 'Yalnız güneş + rüzgâr kıyası (2/2)…');
      }).then(function (addR) {
        best.addR = addR;
        best.Rr = Sim.engine.evaluate({ add: addR, nuclearMW: 0 });
        renderHero();
      });
    }).catch(function (err) {
      console.error(err);
      var b = $('data-badge'); if (b) { b.classList.remove('is-loading'); b.classList.add('is-error'); b.textContent = 'Veri yüklenemedi'; }
      setText('hero-sub', 'Veri yüklenemedi: ' + (err && err.message ? err.message : err));
    });
  }

  Sim.app = { start: start, BEST: BEST, state: state, best: best };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
