/* Leaflet map for the Taiwan bike trip, driven by data/days.json:
   { start_date, days: [{ id, n, label?, legs: [{ file, mode, garmin, ... }] }], totals }.
   One GeoJSON per leg in data/geojson/. Modes: bike, train, subway.
   In "All days" mode bike legs use the per-day elevation palette; train/subway keep
   their fixed dashed styles. */
import { compute, render } from './stats.js';

const LABELS = {
  distance: 'Distance', elevationGain: 'Elev. gain', elevationLoss: 'Elev. loss',
  movingTime: 'Moving time', avgSpeed: 'Avg speed', movingAvgSpeed: 'Moving avg', maxSpeed: 'Max speed',
  avgHr: 'Avg HR', maxHr: 'Max HR', calories: 'Calories'
};
const LABELS_FR = {
  distance: 'Distance', elevationGain: 'Dénivelé +', elevationLoss: 'Dénivelé −',
  movingTime: 'Temps mouv.', avgSpeed: 'Vit. moy.', movingAvgSpeed: 'Vit. mouv.', maxSpeed: 'Vit. max',
  avgHr: 'FC moy.', maxHr: 'FC max', calories: 'Calories'
};
const MODE_STYLE = {
  bike:   { color: '#d33', weight: 4, opacity: 0.9 },
  train:  { color: '#36c', weight: 4, dashArray: '6 6' },
  subway: { color: '#2a7', weight: 4, dashArray: '2 4' }
};
const MODE_ICON = { bike: '🚲', train: '🚆', subway: '🚇' };
const DAY_COLORS = ['#d33', '#36c', '#2a7', '#e80', '#a3c', '#0aa'];
const TABLE_LABELS = {
  en: { day: 'Day', bikeKm: 'Bike km', gain: 'Elev. gain', loss: 'Elev. loss',
        avg: 'Avg speed', mov: 'Mov. avg', max: 'Max speed', links: 'Links', total: 'Total' },
  fr: { day: 'Jour', bikeKm: 'Km vélo', gain: 'Dénivelé +', loss: 'Dénivelé −',
        avg: 'Vitesse moy.', mov: 'Vit. mouv.', max: 'Vitesse max', links: 'Liens', total: 'Total' }
};

const load = (url) => fetch(url).then((r) => r.json());

// "Day N (YYYY-MM-DD)" with the date extrapolated from the global start_date
const dayLabel = (doc, d, lang) => {
  let date = '';
  if (doc.start_date) {
    const dt = new Date(`${doc.start_date}T00:00:00`);
    dt.setDate(dt.getDate() + (d.n - 1));
    date = ` (${dt.toISOString().slice(0, 10)})`;
  }
  return `${lang === 'fr' ? 'Jour' : 'Day'} ${d.n}${date}`;
};

// Elevation profile: inline SVG of altitude vs distance. `segments` is a list of
// {color, label, features}; segments are chained on a cumulative distance axis.
const renderElevation = (container, segments) => {
  if (!container) return;
  const W = 760, H = 140, PL = 44, PR = 8, PT = 8, PB = 20;
  const all = [];
  segments.forEach((seg, si) => {
    let d = si === 0 ? 0 : all[all.length - 1].d; // chain: continue from previous segment
    seg.features.forEach((f) => {
      const c = f.geometry.coordinates;
      for (let i = 0; i < c.length; i++) {
        if (i > 0) {
          const [a, b] = [c[i - 1], c[i]];
          const dlat = (b[1] - a[1]) * Math.PI / 180, dlon = (b[0] - a[0]) * Math.PI / 180;
          const h = Math.sin(dlat / 2) ** 2 + Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * Math.sin(dlon / 2) ** 2;
          d += 2 * 6371 * Math.asin(Math.sqrt(h));
        }
        if (c[i].length > 2) all.push({ d, e: c[i][2], color: seg.color, label: seg.label });
      }
    });
  });
  if (all.length < 2) { container.innerHTML = ''; return; }
  const maxD = all[all.length - 1].d;
  let minE = Infinity, maxE = -Infinity;
  all.forEach((p) => { minE = Math.min(minE, p.e); maxE = Math.max(maxE, p.e); });
  const span = maxE - minE || 1, step = Math.pow(10, Math.floor(Math.log10(span / 2)));
  minE = Math.floor(minE / step) * step; maxE = Math.ceil(maxE / step) * step;
  const X = (d) => PL + d / maxD * (W - PL - PR);
  const Y = (e) => PT + (1 - (e - minE) / (maxE - minE)) * (H - PT - PB);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">`;
  for (let e = minE; e <= maxE; e += step) { // y gridlines + labels (m)
    svg += `<line x1="${PL}" y1="${Y(e)}" x2="${W - PR}" y2="${Y(e)}" stroke="#ddd" stroke-width="1"/>` +
           `<text x="${PL - 4}" y="${Y(e) + 3}" text-anchor="end" font-size="9" fill="#888">${Math.round(e)}</text>`;
  }
  for (let x = 0; x <= maxD + 0.001; x += maxD / 4) { // x labels (km)
    svg += `<text x="${X(x)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#888">${Math.round(x)} km</text>`;
  }
  segments.forEach((seg) => { // one polyline per segment (per day when chained)
    const pts = all.filter((p) => p.color === seg.color)
      .map((p) => `${X(p.d).toFixed(1)},${Y(p.e).toFixed(1)}`).join(' ');
    if (pts) svg += `<polyline fill="none" stroke="${seg.color}" stroke-width="2" points="${pts}"/>`;
  });
  svg += '</svg>';
  const legend = segments.length > 1
    ? `<span class="elev-legend">${segments.map((s) => `<span style="color:${s.color}">■</span> ${s.label}`).join(' · ')}</span>` : '';
  container.innerHTML = svg + `<div class="elev-caption">${legend}${legend ? ' · ' : ''}${Math.round(minE)}–${Math.round(maxE)} m</div>`;
};

// Build the trip summary table under the map from days.json (bike legs only).
const buildSummaryTable = (doc, container) => {
  if (!container) return;
  const fr = container.dataset.lang === 'fr';
  const L = TABLE_LABELS[fr ? 'fr' : 'en'];
  const rows = doc.days.map((d) => {
    const bike = d.legs.filter((l) => l.mode === 'bike');
    const km = bike.reduce((s, l) => s + (l.km || 0), 0);
    const gain = bike.reduce((s, l) => s + (l.gain || 0), 0);
    const loss = bike.reduce((s, l) => s + (l.loss || 0), 0);
    const avgOf = (key) => {
      const v = bike.filter((l) => l[key]);
      return v.length ? v.reduce((s, l) => s + l[key], 0) / v.length : null;
    };
    const maxOf = (key) => {
      const v = bike.filter((l) => l[key]);
      return v.length ? Math.max(...v.map((l) => l[key])) : null;
    };
    const avg = avgOf('avg_kmh'), mov = avgOf('moving_avg_kmh'), mx = maxOf('max_kmh');
    const links = bike.map((l) => {
      const parts = [];
      if (l.gpx) parts.push(`<a href="${l.gpx}">GPX</a>`);
      if (l.tcx) parts.push(`<a href="${l.tcx}">TCX</a>`);
      if (l.fit) parts.push(`<a href="${l.fit}">FIT</a>`);
      if (l.garmin) parts.push(`<a href="${l.garmin}">Garmin</a>`);
      return parts.join(' ');
    }).join(' ');
    const a = d.accommodation;
    const hotel = a ? `<a href="${a.link || a}">${a.accommodation_name || (fr ? 'Hébergement' : 'Accommodation')}</a>` : '';
    return `<tr><td>${d.label}</td><td>${km.toFixed(1)}</td><td>+${Math.round(gain)} m</td><td>−${Math.round(loss)} m</td>` +
      `<td>${avg ? avg.toFixed(1) + ' km/h' : '—'}</td><td>${mov ? mov.toFixed(1) + ' km/h' : '—'}</td>` +
      `<td>${mx ? mx.toFixed(1) + ' km/h' : '—'}</td><td>${links}</td><td>${hotel}</td></tr>`;
  });
  const t = doc.totals || {};
  rows.push(`<tr><td><b>${L.total}</b></td><td><b>${t.bike_km || 0} km</b></td><td><b>+${t.gain || 0} m</b></td>` +
    `<td><b>−${t.loss || 0} m</b></td><td colspan="5"></td></tr>`);
  container.innerHTML = `<table><thead><tr><th>${L.day}</th><th>${L.bikeKm}</th><th>${L.gain}</th><th>${L.loss}</th>` +
    `<th>${L.avg}</th><th>${L.mov}</th><th>${L.max}</th><th>${L.links}</th><th>${fr ? 'Hébergement' : 'Accommodation'}</th></tr></thead>` +
    `<tbody>${rows.join('')}</tbody></table>`;
};

function init(containerId, selectId) {
  const base = document.getElementById(containerId).dataset.base;
  const statsEl = document.getElementById(selectId.replace('select', 'stats'));
  const elevEl = document.getElementById('elevation-profile');
  const lang = (document.getElementById('trip-summary-table')?.dataset || {}).lang === 'fr' ? LABELS_FR : LABELS;
  const map = L.map(containerId).setView([23.7, 121.0], 7);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  const legLayer = L.layerGroup().addTo(map);
  const hotelLayer = L.layerGroup().addTo(map);
  let DAYS = [];
  let TOTALS = {};

  const showDay = (dayId) => {
    const days = dayId === 'all' ? DAYS : DAYS.filter((d) => d.id === dayId);
    legLayer.clearLayers();
    hotelLayer.clearLayers();
    let bounds = L.latLngBounds([]);
    const garminLinks = [];
    const bikeFeatures = [];
    const legs = [];
    days.forEach((d, i) => legs.push(...d.legs.map((l) => ({ leg: l, day: d, dayIndex: i }))));
    Promise.all(legs.map(({ leg, day, dayIndex }) =>
      load(`${base}geojson/${leg.file}.geojson`).then((g) => {
        const f = g.features[0];
        f._day = day;
        if (leg.mode === 'bike') bikeFeatures.push(f);
        if (leg.garmin && !garminLinks.includes(leg.garmin)) garminLinks.push(leg.garmin);
        // in "all days" mode, bike legs get the per-day elevation palette;
        // train/subway always keep their fixed dashed styles
        const style = (dayId === 'all' && leg.mode === 'bike')
          ? { color: DAY_COLORS[dayIndex % DAY_COLORS.length], weight: 3, opacity: 0.85 }
          : (MODE_STYLE[leg.mode] || MODE_STYLE.bike);
        const l = L.geoJSON(g, { style });
        l.bindTooltip(`${MODE_ICON[leg.mode] || ''} ${f.properties.name || leg.file}`);
        legLayer.addLayer(l);
        bounds.extend(l.getBounds());
      })
    )).then(() => {
      // accommodation markers for the shown day(s)
      days.forEach((d) => {
        const a = d.accommodation;
        if (a?.accommodation_lat) {
          L.marker([a.accommodation_lat, a.accommodation_lon], {
            icon: L.divIcon({ html: '🏨', className: '', iconSize: [22, 22] })
          }).bindTooltip(`🏨 ${a.accommodation_name || 'Accommodation'}`).addTo(hotelLayer);
        }
      });
    }).then(() => {
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30] });
      if (dayId === 'all') {
        renderElevation(elevEl, days.map((d, i) => ({
          color: DAY_COLORS[i % DAY_COLORS.length], label: d.label,
          features: bikeFeatures.filter((f) => f._day === d)
        })).filter((s) => s.features.length));
      } else {
        renderElevation(elevEl, [{ color: '#d33', label: '', features: bikeFeatures }]);
      }
      if (dayId === 'all') {
        if (statsEl) {
          statsEl.innerHTML =
            `<span><b>Bike:</b> ${TOTALS.bike_km} km</span>` +
            `<span><b>Train:</b> ${TOTALS.train_km} km</span>` +
            `<span><b>Subway:</b> ${TOTALS.subway_km} km</span>` +
            `<span><b>Elev.:</b> +${TOTALS.gain} m / −${TOTALS.loss} m</span>` +
            `<span><b>Avg/day:</b> ${TOTALS.avg_day_km} km</span>`;
        }
        return;
      }
      if (statsEl) {
        if (bikeFeatures.length) {
          // prefer official Garmin TCX/FIT stats when available
          const tcx = bikeFeatures.map((f) => f.properties.stats).filter(Boolean);
          if (tcx.length) {
            const km = bikeFeatures.reduce((s, f) => s + compute(f).distKm, 0);
            const avg = tcx.reduce((s, t) => s + (t.avg_kmh || 0), 0) / tcx.length;
            const mx = Math.max(...tcx.map((t) => t.max_kmh || 0));
            const mov = tcx.filter((t) => t.moving_avg_kmh);
            const hr = tcx.filter((t) => t.avg_hr);
            const hrMax = tcx.filter((t) => t.max_hr);
            const cal = tcx.filter((t) => t.calories);
            statsEl.innerHTML =
              `<span><b>${lang.distance}:</b> ${km.toFixed(1)} km</span>` +
              `<span><b>${lang.avgSpeed}:</b> ${avg.toFixed(1)} km/h</span>` +
              `<span><b>${lang.movingAvgSpeed}:</b> ${mov.length ? (mov.reduce((s, t) => s + t.moving_avg_kmh, 0) / mov.length).toFixed(1) : '—'} km/h</span>` +
              `<span><b>${lang.maxSpeed}:</b> ${mx.toFixed(1)} km/h</span>` +
              (hr.length ? `<span><b>${lang.avgHr}:</b> ${Math.round(hr.reduce((s, t) => s + t.avg_hr, 0) / hr.length)} bpm</span>` : '') +
              (hrMax.length ? `<span><b>${lang.maxHr}:</b> ${Math.max(...hrMax.map((t) => t.max_hr))} bpm</span>` : '') +
              (cal.length ? `<span><b>${lang.calories}:</b> ${cal.reduce((s, t) => s + t.calories, 0)} kcal</span>` : '');
          } else {
            const coords = [], times = [];
            bikeFeatures.forEach((f) => {
              coords.push(...f.geometry.coordinates);
              times.push(...(f.properties.times || []));
            });
            render(statsEl, { geometry: { coordinates: coords }, properties: { times } }, lang);
          }
        } else {
          statsEl.innerHTML = '<span>No bike leg this day.</span>';
        }
        if (garminLinks.length) {
          statsEl.innerHTML += `<span><b>Garmin:</b> ${garminLinks.map((u, i) => `<a href="${u}">activity ${i + 1}</a>`).join(', ')}</span>`;
        }
      }
    });
  };

  load(`${base}days.json`).then((doc) => {
    DAYS = doc.days;
    TOTALS = doc.totals || {};
    buildSummaryTable(doc, document.getElementById('trip-summary-table'));
    const mt = document.getElementById('trip-mode-totals');
    if (mt && doc.totals) {
      const fr = document.getElementById('trip-summary-table')?.dataset?.lang === 'fr';
      mt.textContent = fr
        ? `Les tronçons en train ajoutent ${doc.totals.train_km} km, le métro ${doc.totals.subway_km} km (non comptés ci-dessus).`
        : `Train legs add ${doc.totals.train_km} km, subway ${doc.totals.subway_km} km (not counted above).`;
    }

    const sel = document.getElementById(selectId);
    const fr = document.getElementById('trip-summary-table')?.dataset?.lang === 'fr';
    const all = document.createElement('option');
    all.value = 'all'; all.textContent = fr ? 'Tous les jours' : 'All days';
    sel.appendChild(all);
    DAYS.forEach((d) => {
      d.label = dayLabel(doc, d, fr ? 'fr' : 'en');
      const o = document.createElement('option');
      o.value = d.id; o.textContent = d.label;
      sel.appendChild(o);
    });
    sel.addEventListener('change', () => showDay(sel.value));
    sel.value = 'all';
    showDay('all');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const el = document.getElementById('leaflet-map');
  if (el && window.L) init('leaflet-map', 'leaflet-day-select');
});
