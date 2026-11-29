import { loadTerrain } from './terrain.js';
import { summarize, polygonMask, shoelaceArea, lotYield, proForma, parseNum, SLOPE_CLASSES } from './analysis.js';
import { createView, SLOPE_COLORS } from './view3d.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : v.toLocaleString('en-CA', { maximumFractionDigits: d, minimumFractionDigits: d }));
const money = (v) => (v < 0 ? '−$' : '$') + fmt(Math.abs(v));
const AC_PER_HA = 2.4710538;
const rows = (el, list) => { el.innerHTML = list.map(([k, v, cls]) => `<tr${cls ? ` class="${cls}"` : ''}><td>${k}</td><td>${v}</td></tr>`).join(''); };
const compass = (b) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];

// Map
const map = L.map('map').setView([53.5461, -113.4938], 11);
const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' });
const ref = (n) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/Reference/${n}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19 });
const labels = L.layerGroup([ref('World_Transportation'), ref('World_Boundaries_and_Places')]);
imagery.addTo(map); labels.addTo(map);
L.control.layers({ Imagery: imagery, Streets: streets }, { 'Street names': labels }).addTo(map);

let pts = [], closed = false, shape = null, terrain = null, result = null;
const draw = () => {
  shape?.remove();
  shape = pts.length ? (closed ? L.polygon(pts, { color: '#d4145a' }) : L.polyline(pts, { color: '#d4145a', dashArray: '4 4' })).addTo(map) : null;
  $('finish').disabled = closed || pts.length < 3;
  $('undo').disabled = closed || !pts.length;
  $('run').disabled = !closed;
};
map.on('click', (e) => { if (!closed) { pts.push(e.latlng); draw(); } });
$('finish').onclick = () => { closed = true; draw(); map.fitBounds(shape.getBounds(), { padding: [30, 30] }); };
$('undo').onclick = () => { pts.pop(); draw(); };
$('clear').onclick = () => { pts = []; closed = false; draw(); };
$('search').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('goto').value.trim(), m = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
  if (m) return map.setView([+m[1], +m[2]], 17);
  if (!q) return;
  status('Searching…');
  try {
    // OpenStreetMap Nominatim, biased to the Edmonton region. shortcut: public endpoint allows ~1 search/s, move to a paid geocoder if many users share it.
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ca&viewbox=-115.5,54.5,-111.5,52.8&q=${encodeURIComponent(q)}`);
    const [hit] = await res.json();
    if (!hit) return status('No match. Try adding "Edmonton" or the county.');
    map.setView([+hit.lat, +hit.lon], 17);
    status(hit.display_name);
  } catch { status('Address search failed. Check the connection or enter lat, lon.'); }
};
const status = (s) => { $('status').textContent = s; };

// 3D
const view = createView($('view3d'));
const legends = {
  elev: () => `Low <i style="background:#295c40"></i><i style="background:#d1bd80"></i><i style="background:#f2f2f2"></i> High`,
  slope: () => ['<0.5', ...SLOPE_CLASSES.slice(1).map((s, i) => `${SLOPE_CLASSES[i]}–${s}`), '>15'].map((l, i) => `<i style="background:${SLOPE_COLORS[i]}"></i>${l}%`).join(''),
  cutfill: () => `<i style="background:#2659cc"></i>Fill <i style="background:#f2f2f2"></i>Pad <i style="background:#cc3326"></i>Cut (±3 m scale)`,
  canopy: () => `<i style="background:#73b359"></i>Over 2 m above ground`,
  wet: () => `<i style="background:#8cccf2"></i>≥0.15 m deep <i style="background:#0d4099"></i>1.5 m+`,
};
const render3d = () => {
  $('legend').innerHTML = legends[$('mode').value]();
  if (terrain) view.show(terrain, result, { exag: +$('exag').value || 1, mode: $('mode').value });
};
$('mode').onchange = render3d;
$('exag').onchange = render3d;

// Inputs (remembered per browser for convenience)
const inputs = [...document.querySelectorAll('[data-k]')];
try { const saved = JSON.parse(localStorage.getItem('feasibility-inputs') || '{}'); inputs.forEach((el) => { if (saved[el.dataset.k] != null) el.value = saved[el.dataset.k]; }); } catch {}
const values = () => Object.fromEntries(inputs.map((el) => [el.dataset.k, parseNum(el.value)]));
inputs.forEach((el) => el.addEventListener('input', () => {
  try { localStorage.setItem('feasibility-inputs', JSON.stringify(values())); } catch {}
  if (el.dataset.k === 'steepPct' && terrain) analyze(); else updateFinance();
}));

function analyze() {
  const v = values();
  result = summarize({ ...terrain, steepPct: v.steepPct ?? 15 });
  const r = result, e = r.elev, gross = shoelaceArea(terrain.poly) / terrain.k ** 2 / 1e4;
  r.grossHa = gross;
  const sc = ['<0.5', ...SLOPE_CLASSES.slice(1).map((s, i) => `${SLOPE_CLASSES[i]}–${s}`), '>15'];
  rows($('terrain'), [
    ['Source', `${terrain.source.name} · ${fmt(terrain.g, 1)} m cells`],
    ['LiDAR can predate recent grading or construction (Edmonton survey: 2018). Compare with the imagery.', '', 'note'],
    ['Gross area', `${fmt(gross, 2)} ha · ${fmt(gross * AC_PER_HA, 2)} ac`],
    ['Elevation min / max', `${fmt(e.min, 1)} / ${fmt(e.max, 1)} m`],
    ['Relief', `${fmt(e.relief, 1)} m`],
    ['Natural fall (best-fit plane)', `${fmt(r.plane.fallPct, 2)}% to ${compass((r.plane.gridBearing - terrain.trueNorthGridDeg + 360) % 360)}`],
    ...sc.map((l, i) => [`Slope ${l}%`, `${fmt(r.slopeClasses[i], 1)}% of site`]),
    [`Steeper than ${v.steepPct ?? 15}%`, `${fmt(r.steepHa, 2)} ha`],
    ['Wet depressions ≥0.15 m', `${fmt(r.wet.ha, 2)} ha · ${fmt(r.wet.m3)} m³`],
    ['Trees / structures >2 m', r.canopyPct == null ? '–' : `${fmt(r.canopyPct, 1)}% of site`],
    [`Balanced flat pad @ ${fmt(r.padBalanced.elev, 2)} m`, `cut ${fmt(r.padBalanced.cut)} / fill ${fmt(r.padBalanced.fill)} m³`],
    ['Smooth to best-fit plane', `cut ${fmt(r.toPlane.cut)} / fill ${fmt(r.toPlane.fill)} m³`],
    ...(r.nodataPct > 1 ? [['No-data cells inside parcel', `${fmt(r.nodataPct, 1)}%`, 'flag']] : []),
    ...(r.slopeClasses[0] > 50 ? [['Over half the site is under 0.5% slope: lot grading will likely need imported fill', '', 'flag']] : []),
  ]);
  updateFinance();
  render3d();
}

function updateFinance() {
  if (!result) {
    const msg = [['Draw a parcel and tap Analyze terrain first. The lot count comes from the terrain.', '']];
    return rows($('yield'), msg), rows($('proforma'), msg);
  }
  const v = values();
  const unbuildableHa = (v.excludeWet ? result.steepOrWetHa : result.steepHa) + (v.otherHa || 0);
  const y = lotYield({ grossHa: result.grossHa, unbuildableHa, roadPct: v.roadPct ?? 0, mrPct: v.mrPct ?? 0, pondPct: v.pondPct ?? 0, frontage: v.frontage, depth: v.depth });
  rows($('yield'), [
    ['Unbuildable (steep + wet + other)', `${fmt(unbuildableHa, 2)} ha`],
    ['Developable', `${fmt(y.developableHa, 2)} ha`],
    ['Net residential', `${fmt(y.netHa, 2)} ha`],
    ['Lots', fmt(y.lots)],
    ['Lots per gross ha', fmt(y.lotsPerGrossHa, 1)],
  ]);
  const need = ['landPrice', 'servicingPerLot', 'homeSf', 'buildPerSf', 'softPct', 'salePrice', 'sellPct', 'targetMarginPct'];
  const missing = need.filter((k) => v[k] == null);
  if (missing.length) return rows($('proforma'), [[`Enter ${missing.length} more input${missing.length > 1 ? 's' : ''} above`, '']]);
  const p = proForma({ lots: y.lots, ...v });
  rows($('proforma'), [
    ['Revenue', money(p.revenue)],
    ['Land', money(v.landPrice)],
    ['Servicing', money(p.servicing)],
    ['Construction', money(p.build)],
    ['Soft costs', money(p.soft)],
    ['Selling costs', money(p.selling)],
    ['Total cost', money(p.cost)],
    ['Profit', money(p.profit), p.profit < 0 ? 'flag' : ''],
    ['Margin on sales / on cost', `${fmt(p.marginOnRevenuePct, 1)}% / ${fmt(p.marginOnCostPct, 1)}%`],
    ['Residual land value at target margin', money(p.residualLandValue)],
  ]);
}

$('run').onclick = async () => {
  $('run').disabled = true;
  try {
    terrain = await loadTerrain(pts.map((p) => [p.lng, p.lat]), { onStatus: status });
    terrain.mask = polygonMask(terrain.poly, terrain.w, terrain.h, terrain.x0, terrain.y1, terrain.cell);
    if (!terrain.mask.some(Boolean)) throw new Error('Parcel is smaller than one grid cell.');
    analyze();
    status(`Done · ${terrain.w}×${terrain.h} grid`);
  } catch (err) {
    console.error(err); status(`Failed: ${err.message}`);
  } finally { $('run').disabled = !closed; }
};
$('print').onclick = () => { if (terrain) $('shot').src = view.snapshot(); setTimeout(print, 100); };
$('legend').innerHTML = legends.elev();
updateFinance();
