/* Leaflet map for the Taiwan bike trip, driven by data/days.json:
   [{ id, label, legs: [{ file, mode, garmin }] }], one GeoJSON per leg in data/geojson/.
   Modes: bike (red solid), train (blue dashed), subway (green dotted). */
(function () {
  var LABELS = {
    distance: 'Distance', elevationGain: 'Elev. gain', elevationLoss: 'Elev. loss',
    movingTime: 'Moving time', avgSpeed: 'Avg speed', movingAvgSpeed: 'Moving avg', maxSpeed: 'Max speed',
    avgHr: 'Avg HR', maxHr: 'Max HR', calories: 'Calories'
  };
  var LABELS_FR = {
    distance: 'Distance', elevationGain: 'Dénivelé +', elevationLoss: 'Dénivelé −',
    movingTime: 'Temps mouv.', avgSpeed: 'Vit. moy.', movingAvgSpeed: 'Vit. mouv.', maxSpeed: 'Vit. max',
    avgHr: 'FC moy.', maxHr: 'FC max', calories: 'Calories'
  };
  var MODE_STYLE = {
    bike:   { color: '#d33', weight: 4, opacity: 0.9 },
    train:  { color: '#36c', weight: 4, dashArray: '6 6' },
    subway: { color: '#2a7', weight: 4, dashArray: '2 4' }
  };
  var MODE_ICON = { bike: '🚲', train: '🚆', subway: '🚇' };

  var TABLE_LABELS = {
    en: { day: 'Day', bikeKm: 'Bike km', gain: 'Elev. gain', loss: 'Elev. loss',
          avg: 'Avg speed', mov: 'Mov. avg', max: 'Max speed', links: 'Links', total: 'Total' },
    fr: { day: 'Jour', bikeKm: 'Km vélo', gain: 'Dénivelé +', loss: 'Dénivelé −',
          avg: 'Vitesse moy.', mov: 'Vit. mouv.', max: 'Vitesse max', links: 'Liens', total: 'Total' }
  };

  // Elevation profile: inline SVG of altitude vs distance. `segments` is a list of
  // {color, label, features}; segments are chained on a cumulative distance axis.
  var DAY_COLORS = ['#d33', '#36c', '#2a7', '#e80', '#a3c', '#0aa'];
  function renderElevation(container, segments) {
    if (!container) return;
    var W = 760, H = 140, PL = 44, PR = 8, PT = 8, PB = 20;
    var all = [];
    segments.forEach(function (seg, si) {
      var d = si === 0 ? 0 : all[all.length - 1].d; // chain: continue from previous segment
      seg.features.forEach(function (f) {
        var c = f.geometry.coordinates;
        for (var i = 0; i < c.length; i++) {
          if (i > 0) {
            var a = c[i - 1], b = c[i];
            var dlat = (b[1] - a[1]) * Math.PI / 180, dlon = (b[0] - a[0]) * Math.PI / 180;
            var h = Math.sin(dlat / 2) ** 2 + Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * Math.sin(dlon / 2) ** 2;
            d += 2 * 6371 * Math.asin(Math.sqrt(h));
          }
          if (c[i].length > 2) all.push({ d: d, e: c[i][2], color: seg.color, label: seg.label });
        }
      });
    });
    if (all.length < 2) { container.innerHTML = ''; return; }
    var maxD = all[all.length - 1].d, minE = Infinity, maxE = -Infinity;
    all.forEach(function (p) { minE = Math.min(minE, p.e); maxE = Math.max(maxE, p.e); });
    // round y-scale to nice steps
    var span = maxE - minE || 1, step = Math.pow(10, Math.floor(Math.log10(span / 2)));
    minE = Math.floor(minE / step) * step; maxE = Math.ceil(maxE / step) * step;
    function X(d) { return PL + d / maxD * (W - PL - PR); }
    function Y(e) { return PT + (1 - (e - minE) / (maxE - minE)) * (H - PT - PB); }
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '">';
    // gridlines + y labels (elevation, m)
    for (var e = minE; e <= maxE; e += step) {
      svg += '<line x1="' + PL + '" y1="' + Y(e) + '" x2="' + (W - PR) + '" y2="' + Y(e) + '" stroke="#ddd" stroke-width="1"/>' +
             '<text x="' + (PL - 4) + '" y="' + (Y(e) + 3) + '" text-anchor="end" font-size="9" fill="#888">' + Math.round(e) + '</text>';
    }
    // x labels (km)
    var xstep = maxD / 4;
    for (var x = 0; x <= maxD + 0.001; x += xstep) {
      svg += '<text x="' + X(x) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="9" fill="#888">' + x.toFixed(0) + ' km</text>';
    }
    // one polyline per segment (per day when chained)
    segments.forEach(function (seg) {
      var pts = all.filter(function (p) { return p.color === seg.color; })
        .map(function (p) { return X(p.d).toFixed(1) + ',' + Y(p.e).toFixed(1); }).join(' ');
      if (pts) svg += '<polyline fill="none" stroke="' + seg.color + '" stroke-width="2" points="' + pts + '"/>';
    });
    svg += '</svg>';
    var legend = segments.length > 1
      ? '<span class="elev-legend">' + segments.map(function (s, i) {
          return '<span style="color:' + s.color + '">■</span> ' + s.label;
        }).join(' · ') + '</span>' : '';
    container.innerHTML = svg + '<div class="elev-caption">' + legend +
      (legend ? ' · ' : '') + Math.round(minE) + '–' + Math.round(maxE) + ' m</div>';
  }

  // "Day N (YYYY-MM-DD)" with the date extrapolated from the global start_date
  function dayLabel(doc, d, lang) {
    var date = '';
    if (doc.start_date) {
      var dt = new Date(doc.start_date + 'T00:00:00');
      dt.setDate(dt.getDate() + (d.n - 1));
      date = ' (' + dt.toISOString().slice(0, 10) + ')';
    }
    return (lang === 'fr' ? 'Jour ' : 'Day ') + d.n + date;
  }

  // Build the trip summary table under the map from days.json (bike legs only).
  function buildSummaryTable(doc, container) {
    if (!container) return;
    var fr = container.dataset.lang === 'fr';
    var L = TABLE_LABELS[fr ? 'fr' : 'en'];
    var rows = doc.days.map(function (d) {
      d.label = dayLabel(doc, d, fr ? 'fr' : 'en');
      var bike = d.legs.filter(function (l) { return l.mode === 'bike'; });
      var km = bike.reduce(function (s, l) { return s + (l.km || 0); }, 0);
      var gain = bike.reduce(function (s, l) { return s + (l.gain || 0); }, 0);
      var loss = bike.reduce(function (s, l) { return s + (l.loss || 0); }, 0);
      var avgs = bike.filter(function (l) { return l.avg_kmh; });
      var movs = bike.filter(function (l) { return l.moving_avg_kmh; });
      var maxs = bike.filter(function (l) { return l.max_kmh; });
      var avg = avgs.length ? avgs.reduce(function (s, l) { return s + l.avg_kmh; }, 0) / avgs.length : null;
      var mov = movs.length ? movs.reduce(function (s, l) { return s + l.moving_avg_kmh; }, 0) / movs.length : null;
      var mx = maxs.length ? Math.max.apply(null, maxs.map(function (l) { return l.max_kmh; })) : null;
      var links = bike.map(function (l) {
        var parts = [];
        if (l.gpx) parts.push('<a href="' + l.gpx + '">GPX</a>');
        if (l.tcx) parts.push('<a href="' + l.tcx + '">TCX</a>');
        if (l.fit) parts.push('<a href="' + l.fit + '">FIT</a>');
        if (l.garmin) parts.push('<a href="' + l.garmin + '">Garmin</a>');
        return parts.join(' ');
      }).join(' ');
      var hotel = d.hotel ? '<a href="' + d.hotel + '">' + (fr ? 'Hôtel' : 'Hotel') + '</a>' : '';
      return '<tr><td>' + d.label + '</td><td>' + km.toFixed(1) + '</td><td>+' + Math.round(gain) +
        ' m</td><td>−' + Math.round(loss) + ' m</td><td>' + (avg ? avg.toFixed(1) + ' km/h' : '—') +
        '</td><td>' + (mov ? mov.toFixed(1) + ' km/h' : '—') + '</td><td>' +
        (mx ? mx.toFixed(1) + ' km/h' : '—') + '</td><td>' + links + '</td><td>' + hotel + '</td></tr>';
    });
    var t = doc.totals || {};
    rows.push('<tr><td><b>' + L.total + '</b></td><td><b>' + (t.bike_km || 0) + ' km</b></td><td><b>+' +
      (t.gain || 0) + ' m</b></td><td><b>−' + (t.loss || 0) + ' m</b></td><td colspan="5"></td></tr>');
    container.innerHTML = '<table><thead><tr><th>' + L.day + '</th><th>' + L.bikeKm + '</th><th>' +
      L.gain + '</th><th>' + L.loss + '</th><th>' + L.avg + '</th><th>' + L.mov + '</th><th>' + L.max +
      '</th><th>' + L.links + '</th><th>' + (fr ? 'Hôtel' : 'Hotel') + '</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function init(containerId, selectId) {
    var base = document.getElementById(containerId).dataset.base;
    var statsEl = document.getElementById(selectId.replace('select', 'stats'));
    var elevEl = document.getElementById('elevation-profile');
    var lang = ((document.getElementById('trip-summary-table') || {}).dataset || {}).lang === 'fr' ? LABELS_FR : LABELS;
    var map = L.map(containerId).setView([23.7, 121.0], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    var legLayer = L.layerGroup().addTo(map);
    var DAYS = [];
    var TOTALS = {};

    function load(url) { return fetch(url).then(function (r) { return r.json(); }); }

    function showDay(dayId) {
      var days = dayId === 'all' ? DAYS : DAYS.filter(function (d) { return d.id === dayId; });
      legLayer.clearLayers();
      var bounds = L.latLngBounds([]);
      var garminLinks = [];
      var bikeFeatures = [];
      var legs = [];
      days.forEach(function (d) { legs = legs.concat(d.legs.map(function (l) { return { leg: l, day: d }; })); });
      Promise.all(legs.map(function (x) {
        var leg = x.leg;
        return load(base + 'geojson/' + leg.file + '.geojson').then(function (g) {
          var f = g.features[0];
          f._day = x.day;
          if (leg.mode === 'bike') bikeFeatures.push(f);
          if (leg.garmin && garminLinks.indexOf(leg.garmin) < 0) garminLinks.push(leg.garmin);
          var l = L.geoJSON(g, { style: MODE_STYLE[leg.mode] || MODE_STYLE.bike });
          l.bindTooltip((MODE_ICON[leg.mode] || '') + ' ' + (f.properties.name || leg.file));
          legLayer.addLayer(l);
          bounds.extend(l.getBounds());
        });
      })).then(function () {
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30] });
        if (dayId === 'all') {
          renderElevation(elevEl, days.map(function (d, i) {
            return { color: DAY_COLORS[i % DAY_COLORS.length], label: d.label,
                     features: bikeFeatures.filter(function (f) { return f._day === d; }) };
          }).filter(function (s) { return s.features.length; }));
        } else {
          renderElevation(elevEl, [{ color: '#d33', label: '', features: bikeFeatures }]);
        }
        if (dayId === 'all') {
          // trip-wide stats from the manifest totals
          if (statsEl) {
            var t = TOTALS;
            statsEl.innerHTML =
              '<span><b>Bike:</b> ' + t.bike_km + ' km</span>' +
              '<span><b>Train:</b> ' + t.train_km + ' km</span>' +
              '<span><b>Subway:</b> ' + t.subway_km + ' km</span>' +
              '<span><b>Elev.:</b> +' + t.gain + ' m / −' + t.loss + ' m</span>' +
              '<span><b>Avg/day:</b> ' + t.avg_day_km + ' km</span>';
          }
          return;
        }
        if (statsEl) {
          if (bikeFeatures.length) {
            // prefer official Garmin TCX stats when available
            var tcx = bikeFeatures.map(function (f) { return f.properties.stats; }).filter(Boolean);
            if (tcx.length) {
              var km = bikeFeatures.reduce(function (s, f) { return s + BikeTrip.compute(f).distKm; }, 0);
              var avg = tcx.reduce(function (s, t) { return s + (t.avg_kmh || 0); }, 0) / tcx.length;
              var mx = Math.max.apply(null, tcx.map(function (t) { return t.max_kmh || 0; }));
              var hr = tcx.filter(function (t) { return t.avg_hr; });
              var hrMax = tcx.filter(function (t) { return t.max_hr; });
              var cal = tcx.filter(function (t) { return t.calories; });
              var mov = tcx.filter(function (t) { return t.moving_avg_kmh; });
              statsEl.innerHTML =
                '<span><b>' + lang.distance + ':</b> ' + km.toFixed(1) + ' km</span>' +
                '<span><b>' + lang.avgSpeed + ':</b> ' + avg.toFixed(1) + ' km/h</span>' +
                '<span><b>' + lang.movingAvgSpeed + ':</b> ' + (mov.length ? (mov.reduce(function (s, t) { return s + t.moving_avg_kmh; }, 0) / mov.length).toFixed(1) : '—') + ' km/h</span>' +
                '<span><b>' + lang.maxSpeed + ':</b> ' + mx.toFixed(1) + ' km/h</span>' +
                (hr.length ? '<span><b>' + lang.avgHr + ':</b> ' + Math.round(hr.reduce(function (s, t) { return s + t.avg_hr; }, 0) / hr.length) + ' bpm</span>' : '') +
                (hrMax.length ? '<span><b>' + lang.maxHr + ':</b> ' + Math.max.apply(null, hrMax.map(function (t) { return t.max_hr; })) + ' bpm</span>' : '') +
                (cal.length ? '<span><b>' + lang.calories + ':</b> ' + cal.reduce(function (s, t) { return s + t.calories; }, 0) + ' kcal</span>' : '');
            } else {
              // merge bike legs of the day into one pseudo-feature for stats
              var coords = [], times = [];
              bikeFeatures.forEach(function (f) {
                coords = coords.concat(f.geometry.coordinates);
                times = times.concat(f.properties.times || []);
              });
              BikeTrip.render(statsEl, { geometry: { coordinates: coords }, properties: { times: times } }, lang);
            }
          } else {
            statsEl.innerHTML = '<span>No bike leg this day.</span>';
          }
        }
      });
    }

    load(base + 'days.json').then(function (doc) {
      DAYS = doc.days;
      TOTALS = doc.totals || {};
      buildSummaryTable(doc, document.getElementById('trip-summary-table'));
      // train/subway totals line, also from days.json
      var mt = document.getElementById('trip-mode-totals');
      if (mt && doc.totals) {
        var fr = (document.getElementById('trip-summary-table') || {}).dataset?.lang === 'fr';
        mt.textContent = fr
          ? 'Les tronçons en train ajoutent ' + doc.totals.train_km + ' km, le métro ' + doc.totals.subway_km + ' km (non comptés ci-dessus).'
          : 'Train sections add ' + doc.totals.train_km + ' km, subway ' + doc.totals.subway_km + ' km (not counted above).';
      }

      var sel = document.getElementById(selectId);
      var fr = (document.getElementById('trip-summary-table') || {}).dataset?.lang === 'fr';
      var all = document.createElement('option');
      all.value = 'all'; all.textContent = fr ? 'Tous les jours' : 'All days';
      sel.appendChild(all);
      DAYS.forEach(function (d) {
        d.label = dayLabel(doc, d, fr ? 'fr' : 'en');
        var o = document.createElement('option');
        o.value = d.id; o.textContent = d.label;
        sel.appendChild(o);
      });
      sel.addEventListener('change', function () { showDay(sel.value); });
      sel.value = 'all';
      showDay('all');
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var el = document.getElementById('leaflet-map');
    if (el && window.L) init('leaflet-map', 'leaflet-day-select');
  });
})();
