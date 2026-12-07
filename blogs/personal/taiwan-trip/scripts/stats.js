/* Shared helpers: compute per-day stats from a GeoJSON linestring and render them.
   Expects feature.properties.times (ISO strings, one per coordinate) for duration/speed. */
const haversine = (a, b) => {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad, dLon = (b[0] - a[0]) * toRad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export const compute = (feature) => {
  const coords = feature.geometry.coordinates;
  const times = feature.properties.times || [];
  const haveTimes = times.length === coords.length && times.length > 1;
  let dist = 0, gain = 0, loss = 0, maxKmh = 0, movingS = 0;
  for (let i = 1; i < coords.length; i++) {
    const seg = haversine(coords[i - 1], coords[i]);
    dist += seg;
    const d = (coords[i][2] || 0) - (coords[i - 1][2] || 0);
    if (d > 0) gain += d; else loss -= d;
    if (haveTimes) {
      const dt = (new Date(times[i]) - new Date(times[i - 1])) / 1000;
      if (dt > 0) {
        const kmh = (seg / 1000) / (dt / 3600);
        if (kmh < 150) maxKmh = Math.max(maxKmh, kmh); // ignore GPS-spike segments
        if (kmh > 2) movingS += dt; // moving time excludes pauses
      }
    }
  }
  const durationS = haveTimes ? (new Date(times.at(-1)) - new Date(times[0])) / 1000 : null;
  return {
    distKm: dist / 1000,
    gain, loss, durationS,
    avgKmh: durationS ? (dist / 1000) / (durationS / 3600) : null,
    movingAvgKmh: movingS > 0 ? (dist / 1000) / (movingS / 3600) : null,
    maxKmh: haveTimes ? maxKmh : null
  };
};

const fmtDuration = (s) => {
  if (s == null) return '—';
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return `${h}h${String(m).padStart(2, '0')}`;
};

export const render = (el, feature, labels) => {
  const s = compute(feature);
  el.innerHTML =
    `<span><b>${labels.distance}:</b> ${s.distKm.toFixed(1)} km</span>` +
    `<span><b>${labels.elevationGain}:</b> +${Math.round(s.gain)} m</span>` +
    `<span><b>${labels.elevationLoss}:</b> −${Math.round(s.loss)} m</span>` +
    `<span><b>${labels.movingTime}:</b> ${fmtDuration(s.durationS)}</span>` +
    `<span><b>${labels.avgSpeed}:</b> ${s.avgKmh ? s.avgKmh.toFixed(1) + ' km/h' : '—'}</span>` +
    `<span><b>${labels.movingAvgSpeed || 'Moving avg'}:</b> ${s.movingAvgKmh ? s.movingAvgKmh.toFixed(1) + ' km/h' : '—'}</span>` +
    `<span><b>${labels.maxSpeed}:</b> ${s.maxKmh ? s.maxKmh.toFixed(1) + ' km/h' : '—'}</span>`;
};

