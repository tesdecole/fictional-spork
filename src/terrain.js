// Fetches LiDAR bare-earth (DTM) and surface (DSM) elevations from NRCan's public cloud-optimized GeoTIFFs.
import { fromUrl } from 'geotiff';
import proj4 from 'proj4';

const EPSG3979 = '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs';
const S3 = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com';
export const SOURCES = [
  // Mosaic tile 3_4 spans roughly 51.1–56.9°N, 119.8–110.0°W, which takes in Edmonton and the surrounding counties.
  { id: 'hrdem-1m', name: 'NRCan HRDEM LiDAR mosaic, 1 m', dtm: `${S3}/hrdem-mosaic-1m/3_4-mosaic-1m-dtm.tif`, dsm: `${S3}/hrdem-mosaic-1m/3_4-mosaic-1m-dsm.tif`, minCell: 1 },
  { id: 'mrdem-30', name: 'NRCan MRDEM, 30 m (no LiDAR here)', dtm: `${S3}/mrdem-30/mrdem-30-dtm.tif`, dsm: `${S3}/mrdem-30/mrdem-30-dsm.tif`, minCell: 30 },
];
const NODATA = -32767;
const tiffs = {};
const open = (url) => (tiffs[url] ??= fromUrl(url));

export const toGrid = (lonlat) => proj4(EPSG3979, lonlat);

// Lambert scale factor k (ground = grid / k) and the grid angle of true north, both measured numerically.
export function projectionAt(lon, lat) {
  const d = 0.001, a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), s = Math.sin((lat * Math.PI) / 180);
  const meridianArc = ((a * (1 - e2)) / Math.pow(1 - e2 * s * s, 1.5)) * ((d * Math.PI) / 180);
  const [x1, y1] = toGrid([lon, lat]), [x2, y2] = toGrid([lon, lat + d]);
  return { k: Math.hypot(x2 - x1, y2 - y1) / meridianArc, trueNorthGridDeg: (Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI };
}

async function read(url, bbox, w, h) {
  const r = await (await open(url)).readRasters({ bbox, width: w, height: h, resampleMethod: 'bilinear', fillValue: NODATA });
  const z = r[0] instanceof Float32Array ? r[0] : Float32Array.from(r[0]);
  for (let k = 0; k < z.length; k++) if (z[k] <= NODATA + 1) z[k] = NaN;
  return z;
}

// lonlatPoly: [[lon,lat],...]. Returns grids on a north-up EPSG:3979 window covering the parcel.
export async function loadTerrain(lonlatPoly, { maxCells = 600, onStatus = () => {} } = {}) {
  const poly = lonlatPoly.map(toGrid);
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const cx = lonlatPoly.reduce((s, p) => s + p[0], 0) / poly.length, cy = lonlatPoly.reduce((s, p) => s + p[1], 0) / poly.length;
  const proj = projectionAt(cx, cy);
  const pad = 10, span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2 * pad;
  for (const src of SOURCES) {
    const cell = Math.max(src.minCell, Math.ceil(span / maxCells));
    const x0 = Math.floor((Math.min(...xs) - pad) / cell) * cell, y1 = Math.ceil((Math.max(...ys) + pad) / cell) * cell;
    const w = Math.ceil((Math.max(...xs) + pad - x0) / cell), h = Math.ceil((y1 - Math.min(...ys) + pad) / cell);
    const bbox = [x0, y1 - h * cell, x0 + w * cell, y1];
    onStatus(`Reading ${src.name} at ${cell} m…`);
    const [z, dsm] = await Promise.all([read(src.dtm, bbox, w, h), read(src.dsm, bbox, w, h)]);
    const missing = z.reduce((n, v) => n + Number.isNaN(v), 0) / z.length;
    if (missing < 0.2 || src === SOURCES.at(-1)) return { z, dsm, w, h, cell, g: cell / proj.k, x0, y1, poly, source: src, ...proj };
    onStatus(`${src.name}: ${Math.round(missing * 100)}% gaps here, falling back…`);
  }
}
