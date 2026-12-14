/* Sim.app — sayfa durumu, olaylar ve DOM bağlama.
   Açılışta "önerilen senaryo" (BEST) matematiksel optimizasyonla hesaplanır ve ana sayı olarak gösterilir. */
(function (global) {
  'use strict';
  var Sim = (global.Sim = global.Sim || {});

  /* Önerilen senaryonun tanımı: tek yerden değiştirilebilir. */
  var BEST = { budgetMW: 10000, nuclearUnits: 0 };
  var UNIT_MW = 1200;   // Akkuyu ünitesi (4 × 1200 = 4800 MW, Wikidata)
  var BLOCK_MW = 100;
  var CAP_MW = 2000;    // optimizasyonda il + teknoloji başına üst sınır (varsayım: iletim kısıtı modellenmediği için yığılmayı önler)

  var D = null;
  var state = { add: {}, nuclearUnits: 0, layer: 'solar', showSites: true, selected: null };
  var best = { add: null, R: null };
  var busy = false;

  var nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function $(id) { return document.getElementById(id); }
  function setText(id, t) { var e = $(id); if (e) e.textContent = t; }
  function fmtMW(mw) { return mw >= 1000 ? nf1.format(mw / 1000) + ' GW' : nf0.format(mw) + ' MW'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function prov(plaka) { return D.provinces[plaka - 1] || { il: 'İl ' + plaka }; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function scenario() { return { add: state.add, nuclearMW: state.nuclearUnits * UNIT_MW }; }
  function cloneAdd(a) { var o = {}; Object.keys(a || {}).forEach(function (k) { o[k] = { solar: a[k].solar || 0, wind: a[k].wind || 0 }; }); return o; }
  function totalRenewMW(a) { var t = 0; Object.keys(a).forEach(function (k) { t += (a[k].solar || 0) + (a[k].wind || 0); }); return t; }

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

  /* ---------- Ana sayı ---------- */
  function renderHero() {
    if (!best.R) return;
    setText('hero-value', nf2.format(best.R.avoided_mt) + ' Mt CO₂/yıl');
    var a = best.add, list = Object.keys(a).map(function (k) {
      return { plaka: +k, mw: (a[k].solar || 0) + (a[k].wind || 0), s: a[k].solar || 0, w: a[k].wind || 0 };
    }).sort(function (x, y) { return y.mw - x.mw; });
    var top = list.slice(0, 3).map(function (x) {
      var t = x.s >= x.w ? 'güneş' : 'rüzgâr';
      return prov(x.plaka).il + ' (' + fmtMW(x.mw) + ' ' + t + ')';
    });
    var txt = 'Önerimiz: ' + fmtMW(BEST.budgetMW) + ' güneş + rüzgârı ' + list.length + ' ile matematiksel optimizasyonla dağıtmak (' +
      fmtMW(best.R.solar_mw) + ' güneş, ' + fmtMW(best.R.wind_mw) + ' rüzgâr' +
      (BEST.nuclearUnits ? ', ' + BEST.nuclearUnits + ' nükleer ünite' : '') + '). En büyük paylar: ' + top.join(', ') + '.';
    if (D.isMock) txt = 'ÖRNEK VERİYLE HESAPLANDI, gerçek sonuç değildir. ' + txt;
    setText('hero-sub', txt);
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
    if (best.R && best.R.avoided_t > 0) {
      var pct = (R.avoided_t / best.R.avoided_t) * 100;
      setText('kpi-vs-best', R.avoided_t > 0 ? '%' + nf0.format(pct) : '—');
    }
    var tot = totalRenewMW(state.add) + state.nuclearUnits * UNIT_MW;
    setText('total-mw', fmtMW(tot));

    if (Sim.charts) {
      Sim.charts.daily($('chart-daily'), R.daily);
      Sim.charts.fuels($('chart-fuels'), R.byFuel);
      var eq = R.added_mwh > 0 ? Sim.engine.nuclearEquivalent(R) : null;
      Sim.charts.compare($('chart-compare'), { portfolio: R, nuclearEq: eq });
    }
    renderList();
    renderMap();
    renderProvincePanel();
  }

  /* ---------- Harita ---------- */
  function renderMap() {
    if (!Sim.map) return;
    Sim.map.update({ layer: state.layer, values: Sim.engine.marginal(state.layer), add: state.add,
      sites: D.nuclearSites, showSites: state.showSites });
  }

  /* ---------- Portföy listesi ---------- */
  function renderList() {
    var el = $('selected-list'); if (!el) return;
    var keys = Object.keys(state.add).filter(function (k) { return (state.add[k].solar || 0) + (state.add[k].wind || 0) > 0; })
      .sort(function (a, b) {
        var A = state.add[a], B = state.add[b];
        return (B.solar + B.wind) - (A.solar + A.wind);
      });
    var html = '';
    if (state.nuclearUnits) {
      html += '<div class="sel-row sel-nuclear"><span class="sel-name">Akkuyu (Mersin) nükleer</span>' +
        '<span class="sel-mw">' + state.nuclearUnits + ' ünite · ' + fmtMW(state.nuclearUnits * UNIT_MW) + '</span></div>';
    }
    if (!keys.length && !state.nuclearUnits) {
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

  /* ---------- İl kutusu ---------- */
  function renderProvincePanel() {
    var el = $('province-panel'); if (!el) return;
    var pk = state.selected;
    if (!pk) { el.hidden = true; el.innerHTML = ''; return; }
    var p = prov(pk), a = state.add[pk] || { solar: 0, wind: 0 };
    var ms = Sim.engine.marginal('solar')[pk - 1], mw = Sim.engine.marginal('wind')[pk - 1];
    var cs = Sim.engine.annualCF(pk, 'solar'), cw = Sim.engine.annualCF(pk, 'wind');
    function row(kind, label, m, cf, val) {
      return '<div class="pp-ctrl" data-kind="' + kind + '">' +
        '<div class="pp-ctrl-info"><span class="pp-kind pp-' + kind + '">' + label + '</span>' +
        '<span class="pp-meta">' + nf0.format(m) + ' t CO₂/MW·yıl · KF %' + nf0.format(cf * 100) + '</span></div>' +
        '<div class="pp-stepper">' +
        '<button type="button" class="pp-btn" data-kind="' + kind + '" data-delta="-' + BLOCK_MW + '" aria-label="' + label + ' 100 MW azalt"' + (val <= 0 ? ' disabled' : '') + '>−100</button>' +
        '<strong class="pp-val">' + fmtMW(val) + '</strong>' +
        '<button type="button" class="pp-btn" data-kind="' + kind + '" data-delta="' + BLOCK_MW + '" aria-label="' + label + ' 100 MW ekle">+100</button>' +
        '</div></div>';
    }
    el.innerHTML = '<div class="pp-head"><strong class="pp-title">' + pad2(pk) + ' ' + esc(p.il) + '</strong>' +
      '<button type="button" class="pp-close" aria-label="Kapat">×</button></div>' +
      row('solar', 'Güneş', ms, cs, a.solar || 0) + row('wind', 'Rüzgâr', mw, cw, a.wind || 0) +
      '<p class="pp-note">İlk 1 MW için yıllık etki · model tahmini. Büyük eklemede doyum hesaba katılır.</p>';
    el.hidden = false;
  }

  function changeProvince(pk, kind, delta) {
    var a = state.add[pk] || (state.add[pk] = { solar: 0, wind: 0 });
    a[kind] = Math.max(0, (a[kind] || 0) + delta);
    if (!a.solar && !a.wind) delete state.add[pk];
    renderResults();
  }

  /* ---------- Kontroller ---------- */
  function setProgress(frac, text) {
    var el = $('progress'); if (!el) return;
    if (frac == null) { el.hidden = true; el.style.display = 'none'; return; }
    el.hidden = false; el.style.display = '';
    var fill = el.querySelector('.opt-progress-fill'); if (fill) fill.style.width = Math.round(frac * 100) + '%';
    var t = el.querySelector('.opt-progress-text'); if (t) t.textContent = text || ('Hesaplanıyor… %' + Math.round(frac * 100));
  }
  function setBusy(b) {
    busy = b;
    ['btn-optimize', 'btn-best', 'btn-reset'].forEach(function (id) { var e = $(id); if (e) e.disabled = b; });
  }

  function syncNuclearUI() {
    var r = $('nuclear-range'); if (r) r.value = state.nuclearUnits;
    setText('nuclear-label', state.nuclearUnits + ' ünite · ' + nf0.format(state.nuclearUnits * UNIT_MW) + ' MW');
  }
  function budgetMW() { var r = $('budget-range'); return r ? +r.value : BEST.budgetMW; }
  function syncBudgetUI() { setText('budget-label', nf0.format(budgetMW()) + ' MW'); }

  function runOptimize(budget, nuclearUnits, label) {
    if (busy) return Promise.resolve(null);
    setBusy(true);
    setProgress(0, label + ' %0');
    return Sim.engine.optimize({ budgetMW: budget, blockMW: BLOCK_MW, capMW: CAP_MW, nuclearMW: nuclearUnits * UNIT_MW,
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
    if (nr) nr.addEventListener('input', function () { state.nuclearUnits = +nr.value; syncNuclearUI(); renderResults(); });
    var br = $('budget-range');
    if (br) br.addEventListener('input', syncBudgetUI);

    var bo = $('btn-optimize');
    if (bo) bo.addEventListener('click', function () {
      runOptimize(budgetMW(), state.nuclearUnits, 'En iyi yerleşim aranıyor…').then(function (add) {
        if (add) { state.add = add; renderResults(); }
      });
    });
    var bb = $('btn-best');
    if (bb) bb.addEventListener('click', function () {
      if (!best.add) return;
      state.add = cloneAdd(best.add); state.nuclearUnits = BEST.nuclearUnits;
      if (br) br.value = BEST.budgetMW;
      syncNuclearUI(); syncBudgetUI(); renderResults();
    });
    var bz = $('btn-reset');
    if (bz) bz.addEventListener('click', function () {
      state.add = {}; state.nuclearUnits = 0; state.selected = null;
      if (Sim.map && Sim.map.select) Sim.map.select(null);
      syncNuclearUI(); renderResults();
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

  /* ---------- Doğrulama görselleri (docs/img, veri oturumunun çıktısı) ---------- */
  var IMAGES = [
    { src: 'img/gunluk_uretim_2023.png', cap: '2023 ortalama gün: kaynak bazında saatlik üretim (EPİAŞ verisinin Kaggle derlemesi; güneş yalnızca lisanslı)' },
    { src: 'img/karbon_yogunlugu_2023.png', cap: '2023 saatlik karbon yoğunluğu ve kalan yük; aylık ortalama yoğunluk (baca CO₂, IPCC 2006 katsayıları)' }
  ];
  function renderImages() {
    var el = $('validation-images'); if (!el) return;
    var html = '';
    IMAGES.forEach(function (im) {
      html += '<figure class="val-fig" style="margin:0;min-width:0;max-width:100%"><img style="display:block;max-width:100%;height:auto" src="' + im.src + '" alt="' + esc(im.cap) + '" loading="lazy" onerror="this.closest(\'figure\').remove()">' +
        '<figcaption>' + esc(im.cap) + '</figcaption></figure>';
    });
    el.innerHTML = html;
    el.hidden = false;
  }

  /* ---------- Başlat ---------- */
  function start() {
    Sim.data.load().then(function (data) {
      D = data;
      Sim.engine.init(D);
      renderBadge();
      if (Sim.map) Sim.map.init($('map'), { geojson: D.geojson, provinces: D.provinces, onSelect: selectProvince });
      bind();
      renderImages();
      var br = $('budget-range'); if (br) br.value = BEST.budgetMW;
      syncBudgetUI(); syncNuclearUI();
      renderResults();
      return runOptimize(BEST.budgetMW, BEST.nuclearUnits, 'Önerilen yerleşim hesaplanıyor…');
    }).then(function (add) {
      if (!add) return;
      best.add = add;
      best.R = Sim.engine.evaluate({ add: add, nuclearMW: BEST.nuclearUnits * UNIT_MW });
      state.add = cloneAdd(add); state.nuclearUnits = BEST.nuclearUnits;
      syncNuclearUI();
      renderHero();
      renderResults();
    }).catch(function (err) {
      console.error(err);
      var b = $('data-badge'); if (b) { b.classList.remove('is-loading'); b.classList.add('is-error'); b.textContent = 'Veri yüklenemedi'; }
      setText('hero-sub', 'Veri yüklenemedi: ' + (err && err.message ? err.message : err));
    });
  }

  Sim.app = { start: start, BEST: BEST, CAP_MW: CAP_MW, state: state, best: best };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
