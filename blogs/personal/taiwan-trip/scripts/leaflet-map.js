/* Leaflet map for the Taiwan bike trip, driven by data/days.json:
   [{ id, label, legs: [{ file, mode, garmin }] }], one GeoJSON per leg in data/geojson/.
   Modes: bike (red solid), train (blue dashed), subway (green dotted). */
(function () {
  var LABELS = {
    distance: 'Distance', elevationGain: 'Elev. gain', elevationLoss: 'Elev. loss',
    movingTime: 'Moving time', avgSpeed: 'Avg speed', movingAvgSpeed: 'Moving avg', maxSpeed: 'Max speed'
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
      return '<tr><td>' + d.label + '</td><td>' + km.toFixed(1) + '</td><td>+' + Math.round(gain) +
        ' m</td><td>−' + Math.round(loss) + ' m</td><td>' + (avg ? avg.toFixed(1) + ' km/h' : '—') +
        '</td><td>' + (mov ? mov.toFixed(1) + ' km/h' : '—') + '</td><td>' +
        (mx ? mx.toFixed(1) + ' km/h' : '—') + '</td><td>' + links + '</td></tr>';
    });
    var t = doc.totals || {};
    rows.push('<tr><td><b>' + L.total + '</b></td><td><b>' + (t.bike_km || 0) + ' km</b></td><td><b>+' +
      (t.gain || 0) + ' m</b></td><td><b>−' + (t.loss || 0) + ' m</b></td><td colspan="4"></td></tr>');
    container.innerHTML = '<table><thead><tr><th>' + L.day + '</th><th>' + L.bikeKm + '</th><th>' +
      L.gain + '</th><th>' + L.loss + '</th><th>' + L.avg + '</th><th>' + L.mov + '</th><th>' + L.max +
      '</th><th>' + L.links + '</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function init(containerId, selectId) {
    var base = document.getElementById(containerId).dataset.base;
    var statsEl = document.getElementById(selectId.replace('select', 'stats'));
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
      days.forEach(function (d) { legs = legs.concat(d.legs); });
      Promise.all(legs.map(function (leg) {
        return load(base + 'geojson/' + leg.file + '.geojson').then(function (g) {
          var f = g.features[0];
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
              var mov = tcx.filter(function (t) { return t.moving_avg_kmh; });
              statsEl.innerHTML =
                '<span><b>' + LABELS.distance + ':</b> ' + km.toFixed(1) + ' km</span>' +
                '<span><b>' + LABELS.avgSpeed + ':</b> ' + avg.toFixed(1) + ' km/h</span>' +
                '<span><b>' + LABELS.movingAvgSpeed + ':</b> ' + (mov.length ? (mov.reduce(function (s, t) { return s + t.moving_avg_kmh; }, 0) / mov.length).toFixed(1) : '—') + ' km/h</span>' +
                '<span><b>' + LABELS.maxSpeed + ':</b> ' + mx.toFixed(1) + ' km/h</span>' +
                (hr.length ? '<span><b>Avg HR:</b> ' + Math.round(hr.reduce(function (s, t) { return s + t.avg_hr; }, 0) / hr.length) + ' bpm</span>' : '');
            } else {
              // merge bike legs of the day into one pseudo-feature for stats
              var coords = [], times = [];
              bikeFeatures.forEach(function (f) {
                coords = coords.concat(f.geometry.coordinates);
                times = times.concat(f.properties.times || []);
              });
              BikeTrip.render(statsEl, { geometry: { coordinates: coords }, properties: { times: times } }, LABELS);
            }
          } else {
            statsEl.innerHTML = '<span>No bike leg this day.</span>';
          }
          if (garminLinks.length) {
            statsEl.innerHTML += '<span><b>Garmin:</b> ' + garminLinks.map(function (u, i) {
              return '<a href="' + u + '">activity ' + (i + 1) + '</a>';
            }).join(', ') + '</span>';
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
          : 'Train legs add ' + doc.totals.train_km + ' km, subway ' + doc.totals.subway_km + ' km (not counted above).';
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
