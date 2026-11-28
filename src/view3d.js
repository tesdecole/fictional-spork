import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const ramp = (t, stops) => {
  t = Math.min(1, Math.max(0, t));
  const n = stops.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i;
  return stops[i].map((c, k) => c + (stops[i + 1][k] - c) * f);
};
const ELEV = [[0.16, 0.36, 0.25], [0.55, 0.65, 0.35], [0.82, 0.74, 0.5], [0.62, 0.45, 0.3], [0.95, 0.95, 0.95]];
export const SLOPE_COLORS = ['#2f7d4f', '#8bbf5a', '#e7d36a', '#f0a04b', '#d9623b', '#8e2c2c'];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export function createView(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe6ea);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 50000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.49;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-1, 1.2, -0.6); // NW light, cartographic convention
  scene.add(sun);
  let group = null, arrow = null;

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = el;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(el);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  function show(t, r, { exag = 2, mode = 'elev' } = {}) {
    const { w, h, g, z, dsm, mask } = t;
    if (group) { scene.remove(group); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    const W = (w - 1) * g, H = (h - 1) * g, zmin = r.elev.min;
    const geo = new THREE.PlaneGeometry(W, H, w - 1, h - 1);
    const pos = geo.attributes.position, col = new Float32Array(w * h * 3);
    for (let k = 0; k < w * h; k++) {
      const v = z[k], ok = !Number.isNaN(v);
      pos.setZ(k, ok ? (v - zmin) * exag : 0);
      let c = [0.6, 0.6, 0.6];
      if (ok) {
        if (mode === 'elev') c = ramp((v - zmin) / Math.max(1, r.elev.relief), ELEV);
        else if (mode === 'slope') { let i = 0; while (i < 5 && r.slope[k] >= [0.5, 2, 5, 10, 15][i]) i++; c = hex(SLOPE_COLORS[i]); }
        else if (mode === 'cutfill') { const d = v - r.padBalanced.elev; c = ramp(0.5 + d / 6, [[0.15, 0.35, 0.8], [0.95, 0.95, 0.95], [0.8, 0.2, 0.15]]); }
        else if (mode === 'canopy') { const d = dsm[k] - v; c = d > 2 ? ramp(d / 25, [[0.45, 0.7, 0.35], [0.1, 0.35, 0.15]]) : [0.85, 0.82, 0.72]; }
        else if (mode === 'wet') { const d = r.depth[k]; c = d >= 0.15 ? ramp(d / 1.5, [[0.55, 0.8, 0.95], [0.05, 0.25, 0.6]]) : [0.85, 0.82, 0.72]; }
      }
      const dim = mask[k] ? 1 : 0.5;
      col.set([c[0] * dim, c[1] * dim, c[2] * dim], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;

    // Parcel boundary draped on terrain, densified so it doesn't cut through high ground.
    const pts = [], P = [...t.poly, t.poly[0]];
    const toLocal = (x, y) => [(x - t.x0) / t.cell - 0.5, (t.y1 - y) / t.cell - 0.5];
    for (let s = 0; s < P.length - 1; s++) {
      const [a, b] = [toLocal(...P[s]), toLocal(...P[s + 1])], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let q = 0; q <= n; q++) {
        const fi = a[0] + ((b[0] - a[0]) * q) / n, fj = a[1] + ((b[1] - a[1]) * q) / n;
        const v = z[Math.min(h - 1, Math.max(0, Math.round(fj))) * w + Math.min(w - 1, Math.max(0, Math.round(fi)))];
        pts.push(new THREE.Vector3(-W / 2 + fi * g, ((Number.isNaN(v) ? zmin : v) - zmin) * exag + 0.6, -H / 2 + fj * g));
      }
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xd4145a }));

    group = new THREE.Group();
    group.add(mesh, line);
    group.rotation.y = (t.trueNorthGridDeg * Math.PI) / 180; // true north to screen-up
    scene.add(group);
    const R = Math.max(W, H);
    if (arrow) scene.remove(arrow);
    arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(R * 0.65, 0, R * 0.1), R * 0.15, 0x222222, R * 0.05, R * 0.03);
    scene.add(arrow); // world space: points to true north
    camera.position.set(0, R * 0.7, R * 0.9);
    controls.target.set(0, (r.elev.relief * exag) / 2, 0);
  }
  return { show, snapshot: () => renderer.domElement.toDataURL('image/png') };
}
