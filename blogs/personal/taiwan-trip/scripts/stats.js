/* Shared helpers: compute per-day stats from a GeoJSON linestring and render them.
   Expects feature.properties.times (ISO strings, one per coordinate) for duration/speed. */
window.BikeTrip = (function () {
  function haversine(a, b) {
    var R = 6371000, toRad = Math.PI / 180;
    var dLat = (b[1] - a[1]) * toRad, dLon = (b[0] - a[0]) * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function compute(feature) {
    var coords = feature.geometry.coordinates;
    var dist = 0, gain = 0, loss = 0, maxKmh = 0;
    var times = feature.properties.times || [];
    var haveTimes = times.length === coords.length && times.length > 1;
    var durationS = null, movingS = 0;
    for (var i = 1; i < coords.length; i++) {
      var seg = haversine(coords[i - 1], coords[i]);
      dist += seg;
      var d = (coords[i][2] || 0) - (coords[i - 1][2] || 0);
      if (d > 0) gain += d; else loss -= d;
      if (haveTimes) {
        var dt = (new Date(times[i]) - new Date(times[i - 1])) / 1000;
        if (dt > 0) {
          var kmh = (seg / 1000) / (dt / 3600);
          if (kmh < 150) maxKmh = Math.max(maxKmh, kmh); // ignore GPS-spike segments
          if (kmh > 2) movingS += dt; // moving time excludes pauses
        }
      }
    }
    if (haveTimes) durationS = (new Date(times[times.length - 1]) - new Date(times[0])) / 1000;
    return {
      distKm: dist / 1000,
      gain: gain,
      loss: loss,
      durationS: durationS,
      avgKmh: durationS ? (dist / 1000) / (durationS / 3600) : null,
      movingAvgKmh: movingS > 0 ? (dist / 1000) / (movingS / 3600) : null,
      maxKmh: haveTimes ? maxKmh : null
    };
  }

  function fmtDuration(s) {
    if (s == null) return '—';
    var h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h + 'h' + String(m).padStart(2, '0');
  }

  function render(el, feature, labels) {
    var s = compute(feature);
    el.innerHTML =
      '<span><b>' + labels.distance + ':</b> ' + s.distKm.toFixed(1) + ' km</span>' +
      '<span><b>' + labels.elevationGain + ':</b> +' + Math.round(s.gain) + ' m</span>' +
      '<span><b>' + labels.elevationLoss + ':</b> −' + Math.round(s.loss) + ' m</span>' +
      '<span><b>' + labels.movingTime + ':</b> ' + fmtDuration(s.durationS) + '</span>' +
      '<span><b>' + labels.avgSpeed + ':</b> ' + (s.avgKmh ? s.avgKmh.toFixed(1) + ' km/h' : '—') + '</span>' +
      '<span><b>' + (labels.movingAvgSpeed || 'Moving avg') + ':</b> ' + (s.movingAvgKmh ? s.movingAvgKmh.toFixed(1) + ' km/h' : '—') + '</span>' +
      '<span><b>' + labels.maxSpeed + ':</b> ' + (s.maxKmh ? s.maxKmh.toFixed(1) + ' km/h' : '—') + '</span>';
  }

  return { compute: compute, render: render };
})();
