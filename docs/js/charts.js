/* ==========================================================================
   Sim.charts — Saf SVG Analiz Grafikleri (Sıfır dış kütüphane bağımlılığı)
   Klasik global modül: window.Sim.charts
   Sözleşme:
     Sim.charts.daily(el, daily)
       daily = { residual_before[24], residual_after[24], added[24], surplus[24],
                 avoided_t[24], ci_before[24], ci_after[24] }
     Sim.charts.fuels(el, byFuel)
       byFuel = { natural_gas, coal_imported, lignite, hard_coal, other, hydro_deferred } (MWh)
     Sim.charts.compare(el, { portfolio: R, nuclearEq: R2 })
   ========================================================================== */
(function (global) {
  'use strict';

  var Sim = (global.Sim = global.Sim || {});
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function elSvg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    return node;
  }

  function fmtTr(n, dec) {
    if (n == null || !isFinite(n)) return '—';
    return Number(n).toLocaleString('tr-TR', {
      minimumFractionDigits: dec || 0,
      maximumFractionDigits: dec || 0
    });
  }

  function niceMax(val) {
    if (!val || val <= 0) return 10;
    var exp = Math.pow(10, Math.floor(Math.log10(val)));
    var frac = val / exp;
    var nice;
    if (frac <= 1.2) nice = 1.2;
    else if (frac <= 1.5) nice = 1.5;
    else if (frac <= 2) nice = 2;
    else if (frac <= 2.5) nice = 2.5;
    else if (frac <= 3) nice = 3;
    else if (frac <= 4) nice = 4;
    else if (frac <= 5) nice = 5;
    else if (frac <= 6) nice = 6;
    else if (frac <= 8) nice = 8;
    else nice = 10;
    return nice * exp;
  }

  /* ------------------------------------------------------------------------
     1) Sim.charts.daily(el, daily)
     24 saatlik ortalama kalan yük (önce vs sonra) + üretim fazlası barları
     ------------------------------------------------------------------------ */
  function daily(el, data) {
    if (!el) return;
    if (!data || !data.residual_before || data.residual_before.length < 24) {
      el.innerHTML = '<p class="empty-state">24 saatlik profil için veri bekleniyor.</p>';
      return;
    }

    var W = 880, H = 250;
    var M = { top: 18, right: 20, bottom: 34, left: 62 };
    var pw = W - M.left - M.right;
    var ph = H - M.top - M.bottom;

    var before = data.residual_before;
    var after = data.residual_after || before;
    var surplus = data.surplus || new Array(24).fill(0);

    var rawMax = 0;
    for (var i = 0; i < 24; i++) {
      if (before[i] > rawMax) rawMax = before[i];
      if (after[i] > rawMax) rawMax = after[i];
      if (surplus[i] > rawMax) rawMax = surplus[i];
    }
    var yMax = niceMax(rawMax * 1.08);

    function xPos(h) { return M.left + (h / 23) * pw; }
    function yPos(v) { return M.top + ph - (Math.max(0, v) / yMax) * ph; }

    var svg = elSvg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': '24 saatlik ortalama kalan yük ve üretim fazlası grafiği'
    });

    // Yatay kılavuz çizgileri (4 adım)
    var ticks = 4;
    for (var t = 0; t <= ticks; t++) {
      var val = (yMax / ticks) * t;
      var y = yPos(val);
      svg.appendChild(elSvg('line', {
        x1: M.left, x2: W - M.right, y1: y.toFixed(1), y2: y.toFixed(1),
        stroke: t === 0 ? '#c5cec8' : '#edf1ee',
        'stroke-width': t === 0 ? 1.5 : 1
      }));
      var lbl = elSvg('text', {
        x: M.left - 10, y: (y + 4).toFixed(1),
        'text-anchor': 'end', fill: '#58615c', 'font-size': '11'
      });
      lbl.textContent = (val >= 1000 ? fmtTr(val / 1000, 1) + ' GW' : fmtTr(val, 0) + ' MW');
      svg.appendChild(lbl);
    }

    // X ekseni saat etiketleri
    var xHours = [0, 3, 6, 9, 12, 15, 18, 21, 23];
    for (var xi = 0; xi < xHours.length; xi++) {
      var hr = xHours[xi];
      var x = xPos(hr);
      var xl = elSvg('text', {
        x: x.toFixed(1), y: H - 10,
        'text-anchor': 'middle', fill: '#58615c', 'font-size': '11'
      });
      xl.textContent = String(hr).padStart(2, '0') + ':00';
      svg.appendChild(xl);
    }

    // Azalan kalan yük alanı (önce ile sonra arası hafif dolgu, <= %14 opaklık)
    var areaPts = [];
    for (var a = 0; a < 24; a++) {
      areaPts.push((a === 0 ? 'M' : 'L') + xPos(a).toFixed(1) + ',' + yPos(before[a]).toFixed(1));
    }
    for (var b = 23; b >= 0; b--) {
      areaPts.push('L' + xPos(b).toFixed(1) + ',' + yPos(after[b]).toFixed(1));
    }
    areaPts.push('Z');
    svg.appendChild(elSvg('path', {
      d: areaPts.join(' '),
      fill: '#1b6c80',
      'fill-opacity': '0.11'
    }));

    // Üretim fazlası çubukları (sıfır değilse)
    var hasSurplus = false;
    var barW = Math.max(8, (pw / 24) * 0.56);
    for (var s = 0; s < 24; s++) {
      if (surplus[s] > 1) {
        hasSurplus = true;
        var sy = yPos(surplus[s]);
        var sh = Math.max(2, yPos(0) - sy);
        svg.appendChild(elSvg('rect', {
          x: (xPos(s) - barW / 2).toFixed(1),
          y: sy.toFixed(1),
          width: barW.toFixed(1),
          height: sh.toFixed(1),
          fill: '#b45309',
          'fill-opacity': '0.82',
          rx: 1
        }));
      }
    }

    // Önceki kalan yük çizgisi (kesikli gri)
    var dBefore = [];
    var dAfter = [];
    for (var k = 0; k < 24; k++) {
      dBefore.push((k === 0 ? 'M' : 'L') + xPos(k).toFixed(1) + ',' + yPos(before[k]).toFixed(1));
      dAfter.push((k === 0 ? 'M' : 'L') + xPos(k).toFixed(1) + ',' + yPos(after[k]).toFixed(1));
    }

    svg.appendChild(elSvg('path', {
      d: dBefore.join(' '),
      fill: 'none',
      stroke: '#6c7570',
      'stroke-width': 1.75,
      'stroke-dasharray': '5 4'
    }));

    // Yeni kalan yük çizgisi (ana veri rengi: petrol teal)
    svg.appendChild(elSvg('path', {
      d: dAfter.join(' '),
      fill: 'none',
      stroke: '#1b6c80',
      'stroke-width': 2.4,
      'stroke-linejoin': 'round'
    }));

    // En yüksek düşüş saatini ince notla işaretle
    var maxDrop = 0, maxDropH = 12;
    for (var d = 0; d < 24; d++) {
      var drop = before[d] - after[d];
      if (drop > maxDrop) { maxDrop = drop; maxDropH = d; }
    }
    if (maxDrop > 50) {
      var mx = xPos(maxDropH);
      var my = yPos(after[maxDropH]);
      svg.appendChild(elSvg('circle', {
        cx: mx.toFixed(1), cy: my.toFixed(1), r: 3.8,
        fill: '#1b6c80', stroke: '#ffffff', 'stroke-width': 1.5
      }));
      var anchor = maxDropH > 18 ? 'end' : (maxDropH < 5 ? 'start' : 'middle');
      var noteY = Math.max(M.top + 12, my - 10);
      var note = elSvg('text', {
        x: mx.toFixed(1), y: noteY.toFixed(1),
        'text-anchor': anchor, fill: '#131715', 'font-size': '11', 'font-weight': '600'
      });
      note.textContent = String(maxDropH).padStart(2, '0') + ':00 (−' + fmtTr(maxDrop, 0) + ' MW)';
      svg.appendChild(note);
    }

    el.innerHTML = '';
    el.appendChild(svg);

    // Başlıktaki inline lejantı güncelle
    var leg = document.getElementById('daily-legend');
    if (leg) {
      leg.innerHTML =
        '<span class="legend-item"><i class="legend-line legend-line-dashed"></i>Mevcut kalan yük (2023)</span>' +
        '<span class="legend-item"><i class="legend-line" style="background:#1b6c80"></i>Senaryo sonrası kalan yük</span>' +
        (hasSurplus ? '<span class="legend-item"><i class="legend-box" style="background:#b45309"></i>Üretim fazlası</span>' : '');
    }
  }

  /* ------------------------------------------------------------------------
     2) Sim.charts.fuels(el, byFuel)
     Devreden çıkan yakıtlar (sıralı yatay çubuk listesi)
     ------------------------------------------------------------------------ */
  function fuels(el, byFuel) {
    if (!el) return;
    if (!byFuel) {
      el.innerHTML = '<p class="empty-state">Yakıt kırılımı için senaryo seçin.</p>';
      return;
    }

    var items = [
      { key: 'natural_gas',    label: 'Doğal gaz',          color: '#1b6c80', val: byFuel.natural_gas || 0 },
      { key: 'coal_imported',  label: 'İthal kömür',        color: '#5c4b45', val: byFuel.coal_imported || 0 },
      { key: 'lignite',        label: 'Linyit',             color: '#8c6d5e', val: byFuel.lignite || 0 },
      { key: 'hard_coal',      label: 'Taş kömürü',         color: '#3f3835', val: byFuel.hard_coal || 0 },
      { key: 'other',          label: 'Diğer / Net ithalat', color: '#7a8a84', val: byFuel.other || 0 },
      { key: 'hydro_deferred', label: 'Ertelenen hidro*',   color: '#9db4bd', val: byFuel.hydro_deferred || 0 }
    ];

    // Büyüklüğe göre sırala, ertelenen hidro en altta kalsın
    var fossil = items.slice(0, 5).sort(function (a, b) { return b.val - a.val; });
    var ordered = fossil.concat([items[5]]);

    var total = 0;
    var maxVal = 0;
    for (var i = 0; i < ordered.length; i++) {
      if (ordered[i].val > 0) total += ordered[i].val;
      if (ordered[i].val > maxVal) maxVal = ordered[i].val;
    }

    if (total <= 0) {
      el.innerHTML = '<p class="empty-state">0 MWh — Portföye nükleer veya yenilenebilir kapasite eklendiğinde devreden çıkan yakıt dağılımı burada görünür.</p>';
      return;
    }

    var W = 540;
    var rowH = 38;
    var topPad = 8;
    var bottomPad = 26;
    var H = topPad + ordered.length * rowH + bottomPad;
    var labelW = 136;
    var valW = 112;
    var barAreaW = W - labelW - valW - 12;

    var svg = elSvg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': 'Devreden çıkan yakıtların yıllık MWh kırılımı'
    });

    for (var r = 0; r < ordered.length; r++) {
      var it = ordered[r];
      var y = topPad + r * rowH;
      var pct = total > 0 ? (it.val / total) * 100 : 0;
      var bw = maxVal > 0 ? Math.max(it.val > 0 ? 3 : 0, (it.val / maxVal) * barAreaW) : 0;

      // Yakıt etiketi
      var lbl = elSvg('text', {
        x: 0, y: y + 18,
        fill: it.key === 'hydro_deferred' ? '#58615c' : '#131715',
        'font-size': '12.5',
        'font-weight': it.key === 'hydro_deferred' ? '400' : '500'
      });
      lbl.textContent = it.label;
      svg.appendChild(lbl);

      // Arka iz (çok hafif)
      svg.appendChild(elSvg('rect', {
        x: labelW, y: y + 8, width: barAreaW, height: 12,
        fill: '#f3f6f4', rx: 2
      }));

      // Değer çubuğu
      if (bw > 0) {
        svg.appendChild(elSvg('rect', {
          x: labelW, y: y + 8, width: bw.toFixed(1), height: 12,
          fill: it.color, rx: 2
        }));
      }

      // Sağda GWh ve % pay
      var gwh = it.val / 1000;
      var txt = elSvg('text', {
        x: W, y: y + 18,
        'text-anchor': 'end', fill: '#131715', 'font-size': '12', 'font-weight': '500'
      });
      txt.textContent = (it.val > 0 ? fmtTr(gwh, gwh >= 100 ? 0 : 1) + ' GWh (' + fmtTr(pct, 0) + '%)' : '0 GWh');
      svg.appendChild(txt);
    }

    var foot = elSvg('text', {
      x: 0, y: H - 6,
      fill: '#58615c', 'font-size': '11'
    });
    foot.textContent = '*Ertelenen barajlı hidro CO₂ düşüşüne sayılmaz; biriken su diğer saatlerde kullanılır.';
    svg.appendChild(foot);

    el.innerHTML = '';
    el.appendChild(svg);
  }

  /* ------------------------------------------------------------------------
     3) Sim.charts.compare(el, { portfolio: R, nuclearEq: R2 })
     Aynı yıllık enerjide (GWh) Seçili Portföy vs Sabit Baz Yük Nükleer
     ------------------------------------------------------------------------ */
  function compare(el, opts) {
    if (!el) return;
    if (!opts || !opts.portfolio || !opts.nuclearEq || !(opts.portfolio.added_mwh > 0)) {
      el.innerHTML = '<p class="empty-state">Kıyaslama için en az bir santral veya nükleer ünite ekleyin.</p>';
      return;
    }

    var p = opts.portfolio;
    var n = opts.nuclearEq;

    var pMt = p.avoided_mt != null ? p.avoided_mt : (p.avoided_t || 0) / 1e6;
    var nMt = n.avoided_mt != null ? n.avoided_mt : (n.avoided_t || 0) / 1e6;
    var pSurGwh = (p.surplus_mwh || 0) / 1000;
    var nSurGwh = (n.surplus_mwh || 0) / 1000;
    var addedGwh = (p.added_mwh || 0) / 1000;

    var maxMt = Math.max(pMt, nMt, 0.01);

    // İki çubuklu yalın kıyas SVG'si + altında hizalı karşılaştırma tablosu
    var W = 540, H = 96;
    var labelW = 148, valW = 92;
    var barArea = W - labelW - valW - 12;

    var svg = elSvg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': 'Seçili portföy ve eşdeğer nükleer önlenen CO2 kıyası'
    });

    var rows = [
      { label: 'Seçili portföy',       val: pMt, color: '#1b6c80' },
      { label: 'Eşdeğer nükleer (%90)', val: nMt, color: '#2f5d9f' }
    ];

    for (var i = 0; i < rows.length; i++) {
      var y = 14 + i * 40;
      var bw = Math.max(4, (rows[i].val / maxMt) * barArea);

      var lb = elSvg('text', { x: 0, y: y + 15, fill: '#131715', 'font-size': '12.5', 'font-weight': '500' });
      lb.textContent = rows[i].label;
      svg.appendChild(lb);

      svg.appendChild(elSvg('rect', {
        x: labelW, y: y + 4, width: barArea, height: 14, fill: '#f3f6f4', rx: 2
      }));

      svg.appendChild(elSvg('rect', {
        x: labelW, y: y + 4, width: bw.toFixed(1), height: 14, fill: rows[i].color, rx: 2
      }));

      var vt = elSvg('text', {
        x: W, y: y + 15, 'text-anchor': 'end', fill: '#131715', 'font-size': '12.5', 'font-weight': '600'
      });
      vt.textContent = fmtTr(rows[i].val, 2) + ' Mt';
      svg.appendChild(vt);
    }

    var diffMt = pMt - nMt;
    var diffWord = Math.abs(diffMt) < 0.02
      ? 'iki seçenek neredeyse aynı yıllık CO₂ düşüşünü sağlıyor'
      : (diffMt > 0
          ? 'seçili portföy +' + fmtTr(diffMt, 2) + ' Mt CO₂/yıl daha fazla emisyon önlüyor'
          : 'eşdeğer nükleer +' + fmtTr(-diffMt, 2) + ' Mt CO₂/yıl daha fazla emisyon önlüyor');

    var pMwTotal = (p.solar_mw || 0) + (p.wind_mw || 0) + (p.nuclear_mw || 0);
    var nMwEq = n.nuclear_mw || (p.added_mwh / (8760 * 0.90));

    var wrap = document.createElement('div');
    wrap.className = 'compare-wrap';
    wrap.appendChild(svg);

    var table = document.createElement('table');
    table.className = 'compare-table';
    table.innerHTML =
      '<thead><tr>' +
      '<th>Gösterge (yıllık ' + fmtTr(addedGwh, 0) + ' GWh)</th>' +
      '<th>Seçili portföy</th>' +
      '<th>Eşdeğer nükleer</th>' +
      '</tr></thead>' +
      '<tbody>' +
      '<tr><td>Kurulu güç</td><td class="num">' + fmtTr(pMwTotal, 0) + ' MW</td><td class="num">' + fmtTr(nMwEq, 0) + ' MW</td></tr>' +
      '<tr><td>Önlenen CO₂ (model tahmini)</td><td class="num">' + fmtTr(pMt, 2) + ' Mt</td><td class="num">' + fmtTr(nMt, 2) + ' Mt</td></tr>' +
      '<tr><td>Üretim fazlası</td><td class="num">' + fmtTr(pSurGwh, 1) + ' GWh (' + fmtTr(p.surplus_hours || 0, 0) + ' sa)</td><td class="num">' + fmtTr(nSurGwh, 1) + ' GWh (' + fmtTr(n.surplus_hours || 0, 0) + ' sa)</td></tr>' +
      '</tbody>';
    wrap.appendChild(table);

    var note = document.createElement('p');
    note.className = 'compare-note';
    note.textContent = 'Aynı ' + fmtTr(addedGwh, 0) + ' GWh yıllık temiz üretim için ' + diffWord + '.';
    wrap.appendChild(note);

    el.innerHTML = '';
    el.appendChild(wrap);
  }

  Sim.charts = {
    daily: daily,
    fuels: fuels,
    compare: compare
  };
})(window);
