// Hits NRCan's public LiDAR COGs. Skip offline with: node --test test/analysis.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTerrain, projectionAt } from '../src/terrain.js';
import { polygonMask, summarize, shoelaceArea } from '../src/analysis.js';

test('projection scale near Edmonton is about 0.985 (3% area error if ignored)', () => {
  const { k, trueNorthGridDeg } = projectionAt(-113.5, 53.5);
  assert.ok(k > 0.98 && k < 0.99);
  assert.ok(trueNorthGridDeg > 10 && trueNorthGridDeg < 20);
});

test('reads 1 m LiDAR for a ~4 ha parcel in SW Edmonton', async () => {
  const d = 0.0009, lat = 53.43, lon = -113.62;
  const poly = [[lon - d * 1.67, lat - d], [lon + d * 1.67, lat - d], [lon + d * 1.67, lat + d], [lon - d * 1.67, lat + d]];
  const t = await loadTerrain(poly);
  assert.equal(t.source.id, 'hrdem-1m');
  t.mask = polygonMask(t.poly, t.w, t.h, t.x0, t.y1, t.cell);
  const r = summarize(t);
  const ha = shoelaceArea(t.poly) / t.k ** 2 / 1e4;
  assert.ok(Math.abs(ha - (r.cells * t.g * t.g) / 1e4) / ha < 0.02, 'mask area matches polygon area');
  assert.ok(r.elev.min > 600 && r.elev.max < 750, `elevations plausible: ${r.elev.min}–${r.elev.max}`);
  assert.ok(Math.abs(r.padBalanced.cut - r.padBalanced.fill) / r.padBalanced.cut < 0.01);
  console.log({ ha: ha.toFixed(2), ...r.elev, fall: r.plane.fallPct, canopy: r.canopyPct, wet: r.wet });
});
