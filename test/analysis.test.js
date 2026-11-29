import test from 'node:test';
import assert from 'node:assert/strict';
import { slopePct, polygonMask, shoelaceArea, bestFitPlane, earthwork, depressionDepth, summarize, lotYield, proForma, parseNum } from '../src/analysis.js';

const grid = (w, h, f) => Float32Array.from({ length: w * h }, (_, k) => f(k % w, Math.floor(k / w)));
const all = (w, h) => new Uint8Array(w * h).fill(1);

test('slope of a 5% plane is 5% everywhere', () => {
  const g = 2, z = grid(20, 20, (i) => 100 + 0.05 * i * g);
  for (const s of slopePct(z, 20, 20, g).slice(21, 39)) assert.ok(Math.abs(s - 5) < 1e-3);
});

test('best-fit plane recovers fall and downhill bearing', () => {
  const g = 1, z = grid(30, 30, (i, j) => 50 - 0.02 * j * g); // lower to the south (j grows south)
  const p = bestFitPlane(z, all(30, 30), 30, 30, g);
  assert.ok(Math.abs(p.fallPct - 2) < 1e-3);
  assert.ok(Math.abs(p.gridBearing - 180) < 1e-6);
});

test('balanced pad on a plane: cut equals fill, matches hand calc', () => {
  const w = 10, h = 1, z = grid(w, h, (i) => i); // 0..9, mean 4.5
  const { cut, fill } = earthwork(z, all(w, h), w, h, 1, () => 4.5);
  assert.equal(cut, 0.5 + 1.5 + 2.5 + 3.5 + 4.5);
  assert.equal(cut, fill);
});

test('polygon mask and area', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(shoelaceArea(sq), 100);
  assert.equal(polygonMask(sq, 10, 10, 0, 10, 1).reduce((a, b) => a + b), 100);
  assert.equal(polygonMask(sq, 20, 20, -5, 15, 1).reduce((a, b) => a + b), 100);
});

test('depression depth finds a 1 m pit and nothing on a plane', () => {
  const z = grid(9, 9, (i, j) => (i === 4 && j === 4 ? 9 : 10));
  const d = depressionDepth(z, 9, 9);
  assert.equal(d[4 * 9 + 4], 1);
  assert.equal(d.reduce((a, b) => a + b), 1);
  assert.equal(depressionDepth(grid(9, 9, (i) => i), 9, 9).reduce((a, b) => a + b), 0);
});

test('summarize handles no-data cells', () => {
  const z = grid(10, 10, (i) => (i === 0 ? NaN : 100));
  const r = summarize({ z, dsm: null, w: 10, h: 10, g: 1, mask: all(10, 10) });
  assert.equal(r.cells, 90);
  assert.equal(r.nodataPct, 10);
  assert.equal(r.elev.relief, 0);
});

test('lot yield and pro forma arithmetic', () => {
  const y = lotYield({ grossHa: 10, unbuildableHa: 2, roadPct: 30, mrPct: 10, pondPct: 10, frontage: 10, depth: 40 });
  assert.equal(y.developableHa, 8);
  assert.ok(Math.abs(y.netHa - 4) < 1e-9);
  assert.equal(y.lots, 100);
  const p = proForma({ lots: 100, landPrice: 1e6, servicingPerLot: 1e4, homeSf: 1000, buildPerSf: 200, softPct: 10, salePrice: 4e5, sellPct: 5, targetMarginPct: 10 });
  assert.equal(p.revenue, 4e7);
  assert.equal(p.cost, 1e6 + 1e6 + 2e7 + 2.1e6 + 2e6);
  assert.equal(p.profit, 4e7 - 2.61e7);
  assert.equal(p.residualLandValue, 4e7 * 0.9 - 2.51e7);
});

test('parseNum accepts typed money and percents', () => {
  assert.equal(parseNum('$2,000,000'), 2e6);
  assert.equal(parseNum(' 12 % '), 12);
  assert.equal(parseNum('-1.5'), -1.5);
  assert.equal(parseNum(''), null);
  assert.equal(parseNum('abc'), null);
});
