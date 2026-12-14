/* ==========================================================================
   Sim.map — 81 İl İnteraktif SVG Harita, Choropleth, Seçim ve Saha Pinleri
   Klasik global modül: window.Sim.map
   Sözleşme:
     Sim.map.init(el, { geojson, provinces, onSelect(plaka) })
     Sim.map.update({ layer: 'solar'|'wind', values: Float64Array(81), add, sites, showSites })
     Sim.map.select(plaka | null)  (isteğe bağlı vurgulama)
   ========================================================================== */
(function (global) {
  'use strict';

  var Sim = (global.Sim = global.Sim || {});
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // Türkiye için cos(39°) enlem düzeltmeli equirectangular projeksiyon
  var VIEW_W = 920;
  var VIEW_H = 440;
  var PAD = 18;
  var COS_LAT = Math.cos((39 * Math.PI) / 180);

  // 6 basamaklı renk-körü dostu sıralı skalalar (sıfır gökkuşağı)
  var PALETTES = {
    solar: ['#fef9e7', '#fae6b1', '#f0c766', '#dc9d28', '#b8780d', '#865306'],
    wind:  ['#eef6f8', '#cce5ec', '#95cbd8', '#54a6ba', '#237e93', '#135364']
  };

  var state = {
    container: null,
    svg: null,
    gProvinces: null,
    gBadges: null,
    gSites: null,
    pathsByPlaka: Object.create(null),
    provincesByPlaka: Object.create(null),
    centroidsByPlaka: Object.create(null),
    proj: null,
    onSelect: null,
    selectedPlaka: null,
    lastUpdate: null,
    tooltipEl: null,
    legendEl: null
  };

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

  function extractPlaka(feature) {
    var p = (feature && feature.properties) || {};
    if (typeof p.plaka === 'number' && p.plaka >= 1 && p.plaka <= 81) {
      return p.plaka;
    }
    if (typeof p.plaka === 'string' && /^\d+$/.test(p.plaka)) {
      return parseInt(p.plaka, 10);
    }
    if (typeof p.shapeISO === 'string') {
      var m = p.shapeISO.match(/TR-(\d{1,2})/i);
      if (m) return parseInt(m[1], 10);
    }
    return null;
  }

  function computeProjection(geojson, provinces) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    function visit(coord) {
      var x = coord[0] * COS_LAT;
      var y = -coord[1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    if (geojson && Array.isArray(geojson.features) && geojson.features.length) {
      for (var i = 0; i < geojson.features.length; i++) {
        var geom = geojson.features[i].geometry;
        if (!geom) continue;
        if (geom.type === 'Polygon') {
          for (var r = 0; r < geom.coordinates.length; r++) {
            var ring = geom.coordinates[r];
            for (var c = 0; c < ring.length; c++) visit(ring[c]);
          }
        } else if (geom.type === 'MultiPolygon') {
          for (var mp = 0; mp < geom.coordinates.length; mp++) {
            var poly = geom.coordinates[mp];
            for (var r2 = 0; r2 < poly.length; r2++) {
              var ring2 = poly[r2];
              for (var c2 = 0; c2 < ring2.length; c2++) visit(ring2[c2]);
            }
          }
        }
      }
    } else if (Array.isArray(provinces) && provinces.length) {
      for (var j = 0; j < provinces.length; j++) {
        visit([provinces[j].lon, provinces[j].lat]);
      }
    }

    if (!isFinite(minX)) {
      minX = 25.6 * COS_LAT; maxX = 44.8 * COS_LAT;
      minY = -42.1; maxY = -35.8;
    }

    var spanX = Math.max(maxX - minX, 0.001);
    var spanY = Math.max(maxY - minY, 0.001);
    var scale = Math.min((VIEW_W - 2 * PAD) / spanX, (VIEW_H - 2 * PAD) / spanY);
    var offsetX = (VIEW_W - spanX * scale) / 2 - minX * scale;
    var offsetY = (VIEW_H - spanY * scale) / 2 - minY * scale;

    return function project(lon, lat) {
      return [
        +(lon * COS_LAT * scale + offsetX).toFixed(2),
        +(-lat * scale + offsetY).toFixed(2)
      ];
    };
  }

  function ringToPath(ring, project) {
    if (!ring || ring.length < 2) return '';
    var parts = new Array(ring.length);
    for (var i = 0; i < ring.length; i++) {
      var pt = project(ring[i][0], ring[i][1]);
      parts[i] = (i === 0 ? 'M' : 'L') + pt[0] + ',' + pt[1];
    }
    return parts.join('') + 'Z';
  }

  function geometryToPath(geom, project) {
    if (!geom) return '';
    var d = [];
    if (geom.type === 'Polygon') {
      for (var r = 0; r < geom.coordinates.length; r++) {
        d.push(ringToPath(geom.coordinates[r], project));
      }
    } else if (geom.type === 'MultiPolygon') {
      for (var p = 0; p < geom.coordinates.length; p++) {
        var poly = geom.coordinates[p];
        for (var r2 = 0; r2 < poly.length; r2++) {
          d.push(ringToPath(poly[r2], project));
        }
      }
    }
    return d.join(' ');
  }

  function formatInt(n) {
    if (n == null || isNaN(n)) return '—';
    return Math.round(n).toLocaleString('tr-TR');
  }

  function formatPct(cf) {
    if (cf == null || isNaN(cf)) return '—';
    return '%' + (cf * 100).toFixed(1).replace('.', ',');
  }

  function colorForValue(val, minV, maxV, palette) {
    if (val == null || isNaN(val)) return '#edf1ee';
    var t = maxV > minV ? (val - minV) / (maxV - minV) : 0.5;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    var idx = Math.min(palette.length - 1, Math.floor(t * palette.length));
    return palette[idx];
  }

  function showTooltip(evt, html) {
    var tip = state.tooltipEl;
    if (!tip || !state.container) return;
    tip.innerHTML = html;
    tip.hidden = false;

    var stage = state.container.parentElement || state.container;
    var rect = stage.getBoundingClientRect();
    var x = evt.clientX - rect.left + 14;
    var y = evt.clientY - rect.top - 10;

    var tipW = tip.offsetWidth || 200;
    var tipH = tip.offsetHeight || 80;
    if (x + tipW > rect.width - 10) x = evt.clientX - rect.left - tipW - 14;
    if (x < 8) x = 8;
    if (y + tipH > rect.height - 10) y = rect.height - tipH - 10;
    if (y < 8) y = 8;

    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function hideTooltip() {
    if (state.tooltipEl) state.tooltipEl.hidden = true;
  }

  function renderLegend(layer, minV, maxV) {
    var leg = state.legendEl;
    if (!leg) return;
    var palette = PALETTES[layer] || PALETTES.solar;
    var label = layer === 'wind' ? 'Rüzgâr (t CO₂/MW·yıl)' : 'Güneş (t CO₂/MW·yıl)';
    var swatches = '';
    for (var i = 0; i < palette.length; i++) {
      swatches += '<span class="legend-swatch" style="background:' + palette[i] + '"></span>';
    }
    leg.innerHTML =
      '<span>' + label + ':</span>' +
      '<strong>' + formatInt(minV) + '</strong>' +
      '<span class="legend-swatches" aria-hidden="true">' + swatches + '</span>' +
      '<strong>' + formatInt(maxV) + '</strong>';
  }

  function buildProvinceTooltip(plaka) {
    var prov = state.provincesByPlaka[plaka];
    var name = prov ? prov.il : ('İl #' + plaka);
    var upd = state.lastUpdate || {};
    var layer = upd.layer || 'solar';
    var vals = upd.values;
    var val = vals && vals.length >= plaka ? vals[plaka - 1] : null;
    var add = (upd.add && upd.add[plaka]) || null;

    var rows = [];
    rows.push('<strong>' + String(plaka).padStart(2, '0') + ' ' + name + '</strong>');
    rows.push(
      '<div class="tt-row"><span>' +
      (layer === 'wind' ? 'Rüzgâr marjinal etki' : 'Güneş marjinal etki') +
      '</span><span class="tt-val">' + formatInt(val) + ' t CO₂/MW·yıl</span></div>'
    );
    if (prov) {
      if (prov.cf_solar != null) {
        rows.push('<div class="tt-row"><span>Güneş / Rüzgâr CF</span><span class="tt-val">' + formatPct(prov.cf_solar) + ' / ' + formatPct(prov.cf_wind) + '</span></div>');
      }
    }
    if (add && (add.solar > 0 || add.wind > 0)) {
      var parts = [];
      if (add.solar > 0) parts.push(formatInt(add.solar) + ' MW güneş');
      if (add.wind > 0) parts.push(formatInt(add.wind) + ' MW rüzgâr');
      rows.push('<div class="tt-row"><span>Portföyde</span><span class="tt-val">' + parts.join(' + ') + '</span></div>');
    }
    rows.push('<div class="tt-row"><span>İşlem</span><span class="tt-val">Kapasite eklemek için tıkla</span></div>');
    return rows.join('');
  }

  function init(el, opts) {
    opts = opts || {};
    state.container = el;
    state.onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
    state.tooltipEl = document.getElementById('map-tooltip');
    state.legendEl = document.getElementById('map-legend');
    state.pathsByPlaka = Object.create(null);
    state.provincesByPlaka = Object.create(null);
    state.centroidsByPlaka = Object.create(null);

    var provinces = opts.provinces || [];
    for (var i = 0; i < provinces.length; i++) {
      var pr = provinces[i];
      if (pr && pr.plaka != null) {
        state.provincesByPlaka[pr.plaka] = pr;
      }
    }

    var geojson = opts.geojson;
    var project = computeProjection(geojson, provinces);
    state.proj = project;

    // İllerin merkez koordinatlarını projekte et (rozet yerleşimi için)
    for (var p = 1; p <= 81; p++) {
      var prItem = state.provincesByPlaka[p];
      if (prItem && prItem.lon != null && prItem.lat != null) {
        state.centroidsByPlaka[p] = project(prItem.lon, prItem.lat);
      }
    }

    el.innerHTML = '';
    var svg = elSvg('svg', {
      viewBox: '0 0 ' + VIEW_W + ' ' + VIEW_H,
      preserveAspectRatio: 'xMidYMid meet',
      'aria-label': 'Türkiye 81 İl Haritası'
    });

    var gProvinces = elSvg('g', { class: 'map-provinces' });
    var gBadges = elSvg('g', { class: 'map-badges' });
    var gSites = elSvg('g', { class: 'map-sites' });
    svg.appendChild(gProvinces);
    svg.appendChild(gBadges);
    svg.appendChild(gSites);

    if (geojson && Array.isArray(geojson.features) && geojson.features.length) {
      for (var f = 0; f < geojson.features.length; f++) {
        var feat = geojson.features[f];
        var plaka = extractPlaka(feat);
        if (!plaka) continue;
        var dStr = geometryToPath(feat.geometry, project);
        if (!dStr) continue;

        var path = elSvg('path', {
          d: dStr,
          class: 'province-path',
          'data-plaka': plaka,
          fill: '#edf1ee',
          tabindex: '0',
          role: 'button',
          'aria-label': (state.provincesByPlaka[plaka] ? state.provincesByPlaka[plaka].il : ('İl ' + plaka))
        });

        (function (pk) {
          path.addEventListener('mousemove', function (e) {
            showTooltip(e, buildProvinceTooltip(pk));
          });
          path.addEventListener('mouseleave', hideTooltip);
          path.addEventListener('click', function () {
            select(pk);
            if (state.onSelect) state.onSelect(pk);
          });
          path.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              select(pk);
              if (state.onSelect) state.onSelect(pk);
            }
          });
        })(plaka);

        gProvinces.appendChild(path);
        state.pathsByPlaka[plaka] = path;
      }
    } else {
      // GeoJSON gelmezse il merkezlerinden temiz nokta haritası (yedek)
      for (var k = 0; k < provinces.length; k++) {
        var item = provinces[k];
        var pt = project(item.lon, item.lat);
        var circle = elSvg('circle', {
          cx: pt[0],
          cy: pt[1],
          r: 8,
          class: 'province-path',
          'data-plaka': item.plaka,
          fill: '#edf1ee',
          tabindex: '0',
          role: 'button',
          'aria-label': item.il
        });
        (function (pk) {
          circle.addEventListener('mousemove', function (e) {
            showTooltip(e, buildProvinceTooltip(pk));
          });
          circle.addEventListener('mouseleave', hideTooltip);
          circle.addEventListener('click', function () {
            select(pk);
            if (state.onSelect) state.onSelect(pk);
          });
        })(item.plaka);
        gProvinces.appendChild(circle);
        state.pathsByPlaka[item.plaka] = circle;
      }
    }

    el.appendChild(svg);
    state.svg = svg;
    state.gProvinces = gProvinces;
    state.gBadges = gBadges;
    state.gSites = gSites;
  }

  function select(plaka) {
    if (state.selectedPlaka && state.pathsByPlaka[state.selectedPlaka]) {
      state.pathsByPlaka[state.selectedPlaka].classList.remove('is-selected');
    }
    state.selectedPlaka = plaka || null;
    if (state.selectedPlaka && state.pathsByPlaka[state.selectedPlaka]) {
      state.pathsByPlaka[state.selectedPlaka].classList.add('is-selected');
    }
  }

  function update(opts) {
    if (!state.svg || !opts) return;
    state.lastUpdate = opts;

    var layer = opts.layer === 'wind' ? 'wind' : 'solar';
    var values = opts.values;
    var add = opts.add || {};
    var sites = opts.sites || [];
    var showSites = opts.showSites !== false;
    var palette = PALETTES[layer];

    var minV = Infinity, maxV = -Infinity;
    if (values && values.length) {
      for (var i = 0; i < values.length; i++) {
        var v = values[i];
        if (v != null && isFinite(v)) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    if (!isFinite(minV)) { minV = 0; maxV = 1; }

    for (var plaka = 1; plaka <= 81; plaka++) {
      var node = state.pathsByPlaka[plaka];
      if (!node) continue;
      var val = values && values.length >= plaka ? values[plaka - 1] : null;
      node.setAttribute('fill', colorForValue(val, minV, maxV, palette));

      var entry = add[plaka];
      var totalMW = entry ? ((entry.solar || 0) + (entry.wind || 0)) : 0;
      if (totalMW > 0) {
        node.classList.add('has-capacity');
      } else {
        node.classList.remove('has-capacity');
      }
    }

    renderLegend(layer, minV, maxV);

    // Portföydeki iller için kapasite rozetleri
    state.gBadges.innerHTML = '';
    for (var pkStr in add) {
      if (!Object.prototype.hasOwnProperty.call(add, pkStr)) continue;
      var pk = parseInt(pkStr, 10);
      var item = add[pkStr];
      var mw = (item.solar || 0) + (item.wind || 0);
      if (mw <= 0) continue;
      var pt = state.centroidsByPlaka[pk];
      if (!pt) continue;

      var r = Math.min(13, Math.max(7.5, 6 + Math.sqrt(mw / 250)));
      var label = mw >= 1000 ? (mw / 1000).toFixed(1).replace('.', ',') + 'G' : String(Math.round(mw));
      var g = elSvg('g', { transform: 'translate(' + pt[0] + ',' + pt[1] + ')' });
      g.appendChild(elSvg('circle', { r: r.toFixed(1), class: 'province-badge-circle' }));
      var txt = elSvg('text', { class: 'province-badge-text' });
      txt.textContent = label;
      g.appendChild(txt);
      state.gBadges.appendChild(g);
    }

    // Nükleer & kömür saha pinleri
    state.gSites.innerHTML = '';
    if (showSites && Array.isArray(sites) && state.proj) {
      for (var s = 0; s < sites.length; s++) {
        var site = sites[s];
        if (site.lon == null || site.lat == null) continue;
        var spt = state.proj(site.lon, site.lat);
        var isNuclear = site.kind === 'nuclear';

        var marker;
        if (isNuclear) {
          // Elmas biçimli nükleer saha işareti
          marker = elSvg('rect', {
            x: (spt[0] - 5).toFixed(1),
            y: (spt[1] - 5).toFixed(1),
            width: 10,
            height: 10,
            rx: 1.5,
            transform: 'rotate(45 ' + spt[0] + ' ' + spt[1] + ')',
            class: 'site-marker site-marker-nuclear'
          });
        } else {
          // Kömür santrali (SMR dönüşüm adayı) dairesi
          var cr = site.mw >= 1000 ? 4.8 : 3.6;
          marker = elSvg('circle', {
            cx: spt[0],
            cy: spt[1],
            r: cr,
            class: 'site-marker site-marker-coal'
          });
        }

        (function (st) {
          marker.addEventListener('mousemove', function (e) {
            var kindLabel = st.kind === 'nuclear' ? 'Nükleer aday saha' : 'Kömür santrali (SMR adayı)';
            var mwText = st.mw ? formatInt(st.mw) + ' MW' : '—';
            var html =
              '<strong>' + st.name + '</strong>' +
              '<div class="tt-row"><span>Tür</span><span class="tt-val">' + kindLabel + '</span></div>' +
              '<div class="tt-row"><span>Kapasite</span><span class="tt-val">' + mwText + '</span></div>' +
              (st.status ? '<div class="tt-row"><span>Durum</span><span class="tt-val">' + st.status + '</span></div>' : '');
            showTooltip(e, html);
          });
          marker.addEventListener('mouseleave', hideTooltip);
          marker.addEventListener('click', function () {
            if (st.plaka && state.onSelect) {
              select(st.plaka);
              state.onSelect(st.plaka);
            }
          });
        })(site);

        state.gSites.appendChild(marker);
      }
    }
  }

  Sim.map = {
    init: init,
    update: update,
    select: select
  };
})(window);
