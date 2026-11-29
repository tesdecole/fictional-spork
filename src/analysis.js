// Pure terrain + feasibility math. Grids are row-major Float32Array, row 0 = north edge, NaN = no data.
// `g` is the ground cell size in metres (already corrected for projection scale).

export const SLOPE_CLASSES = [0.5, 2, 5, 10, 15]; // % breakpoints

export function slopePct(z, w, h, g) {
  const s = new Float32Array(w * h);
  const at = (i, j) => z[Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = at(i - 1, j - 1), b = at(i, j - 1), c = at(i + 1, j - 1);
    const d = at(i - 1, j), f = at(i + 1, j);
    const gg = at(i - 1, j + 1), hh = at(i, j + 1), ii = at(i + 1, j + 1);
    const dx = (c + 2 * f + ii - (a + 2 * d + gg)) / (8 * g); // Horn 1981
    const dy = (gg + 2 * hh + ii - (a + 2 * b + c)) / (8 * g);
    s[j * w + i] = 100 * Math.hypot(dx, dy);
  }
  return s;
}

// poly: [[x,y],...] in the grid's projected coords; x0 = west edge, y1 = north edge, cell = projected cell size.
export function polygonMask(poly, w, h, x0, y1, cell) {
  const m = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const y = y1 - (j + 0.5) * cell;
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) * cell;
      let inside = false;
      for (let k = 0, l = poly.length - 1; k < poly.length; l = k++) {
        const [xk, yk] = poly[k], [xl, yl] = poly[l];
        if ((yk > y) !== (yl > y) && x < ((xl - xk) * (y - yk)) / (yl - yk) + xk) inside = !inside;
      }
      m[j * w + i] = inside ? 1 : 0;
    }
  }
  return m;
}

export function shoelaceArea(poly) {
  let a = 0;
  for (let k = 0, l = poly.length - 1; k < poly.length; l = k++) a += poly[l][0] * poly[k][1] - poly[k][0] * poly[l][1];
  return Math.abs(a) / 2;
}

// Least-squares plane z = c0 + cx*x + cy*y over masked valid cells (x east, y south, metres).
export function bestFitPlane(z, mask, w, h, g) {
  let n = 0, sx = 0, sy = 0, sz = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; if (!mask[k] || Number.isNaN(z[k])) continue;
    n++; sx += i; sy += j; sz += z[k];
  }
  const mi = sx / n, mj = sy / n, mz = sz / n;
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; if (!mask[k] || Number.isNaN(z[k])) continue;
    const x = (i - mi) * g, y = (j - mj) * g, dz = z[k] - mz;
    xx += x * x; xy += x * y; yy += y * y; xz += x * dz; yz += y * dz;
  }
  const det = xx * yy - xy * xy;
  const cx = det ? (xz * yy - yz * xy) / det : 0, cy = det ? (yz * xx - xz * xy) / det : 0;
  // Downhill vector: east = -cx, north = +cy (y grows southward). Bearing clockwise from grid north.
  const bearing = (Math.atan2(-cx, cy) * 180 / Math.PI + 360) % 360;
  return { at: (i, j) => mz + cx * (i - mi) * g + cy * (j - mj) * g, fallPct: 100 * Math.hypot(cx, cy), gridBearing: bearing };
}

export function earthwork(z, mask, w, h, cellArea, target) {
  let cut = 0, fill = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; if (!mask[k] || Number.isNaN(z[k])) continue;
    const d = z[k] - target(i, j);
    if (d > 0) cut += d * cellArea; else fill -= d * cellArea;
  }
  return { cut, fill };
}

// Priority-flood (Barnes 2014): depth each cell would hold before spilling off the grid edge or into no-data.
export function depressionDepth(z, w, h) {
  const filled = new Float32Array(w * h).fill(NaN), done = new Uint8Array(w * h);
  const heap = []; // [level, k]
  const push = (lv, k) => { heap.push([lv, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const nb = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; if (Number.isNaN(z[k])) { done[k] = 1; continue; }
    const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1 || nb.some(([di, dj]) => Number.isNaN(z[(j + dj) * w + i + di]));
    if (edge) { done[k] = 1; filled[k] = z[k]; push(z[k], k); }
  }
  while (heap.length) {
    const [lv, k] = pop(), i = k % w, j = (k - i) / w;
    for (const [di, dj] of nb) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h) continue;
      const n = b * w + a; if (done[n]) continue;
      done[n] = 1; filled[n] = Math.max(z[n], lv); push(filled[n], n);
    }
  }
  const depth = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) depth[k] = Number.isNaN(z[k]) ? NaN : filled[k] - z[k];
  return depth;
}

export function summarize({ z, dsm, w, h, g, mask, steepPct = 15, pondDepth = 0.15 }) {
  const cellArea = g * g, slope = slopePct(z, w, h, g), depth = depressionDepth(z, w, h);
  const classes = new Array(SLOPE_CLASSES.length + 1).fill(0);
  let n = 0, nodata = 0, sum = 0, min = Infinity, max = -Infinity, steep = 0, canopy = 0, wet = 0, wetVol = 0, steepOrWet = 0;
  for (let k = 0; k < w * h; k++) {
    if (!mask[k]) continue;
    if (Number.isNaN(z[k])) { nodata++; continue; }
    n++; sum += z[k]; min = Math.min(min, z[k]); max = Math.max(max, z[k]);
    let c = 0; while (c < SLOPE_CLASSES.length && slope[k] >= SLOPE_CLASSES[c]) c++;
    classes[c]++;
    const isSteep = slope[k] > steepPct, isWet = depth[k] >= pondDepth;
    if (isSteep) steep++;
    if (isWet) { wet++; wetVol += depth[k] * cellArea; }
    if (isSteep || isWet) steepOrWet++;
    if (dsm && dsm[k] - z[k] > 2) canopy++;
  }
  const mean = sum / n, plane = bestFitPlane(z, mask, w, h, g);
  return {
    cells: n, nodataPct: (100 * nodata) / (n + nodata),
    elev: { min, max, mean, relief: max - min },
    slopeClasses: classes.map((c) => (100 * c) / n),
    steepHa: (steep * cellArea) / 1e4,
    steepOrWetHa: (steepOrWet * cellArea) / 1e4, // union, so overlap isn't double-counted
    canopyPct: dsm ? (100 * canopy) / n : null,
    wet: { ha: (wet * cellArea) / 1e4, m3: wetVol },
    plane,
    padBalanced: { elev: mean, ...earthwork(z, mask, w, h, cellArea, () => mean) },
    toPlane: earthwork(z, mask, w, h, cellArea, plane.at),
    slope, depth,
  };
}

// Gross → net developable → lots. Percentages are of developable land (gross minus steep/unbuildable).
export function lotYield({ grossHa, unbuildableHa = 0, roadPct, mrPct, pondPct, frontage, depth }) {
  const developableHa = Math.max(0, grossHa - unbuildableHa);
  const netHa = developableHa * (1 - (roadPct + mrPct + pondPct) / 100);
  const lots = frontage > 0 && depth > 0 ? Math.floor((netHa * 1e4) / (frontage * depth)) : 0;
  return { developableHa, netHa, lots, lotsPerGrossHa: grossHa ? lots / grossHa : 0 };
}

export function proForma({ lots, landPrice, servicingPerLot, homeSf, buildPerSf, softPct, salePrice, sellPct, targetMarginPct }) {
  const revenue = lots * salePrice;
  const servicing = lots * servicingPerLot, build = lots * homeSf * buildPerSf;
  const soft = ((servicing + build) * softPct) / 100, selling = (revenue * sellPct) / 100;
  const cost = landPrice + servicing + build + soft + selling, profit = revenue - cost;
  return {
    revenue, servicing, build, soft, selling, cost, profit,
    marginOnRevenuePct: revenue ? (100 * profit) / revenue : 0,
    marginOnCostPct: cost ? (100 * profit) / cost : 0,
    residualLandValue: revenue * (1 - targetMarginPct / 100) - (servicing + build + soft + selling),
  };
}

// Accepts what people type: "$2,000,000", "650000", "12%". Empty or unreadable → null.
export function parseNum(text) {
  const t = String(text).replace(/[$,%\s]/g, '');
  return t === '' || Number.isNaN(+t) ? null : +t;
}
