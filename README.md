# Site Feasibility 3D

Browser tool for first-pass land feasibility on raw or infill land around Edmonton. Draw a parcel on the map and it pulls 1 m LiDAR bare-earth and surface elevations straight from Natural Resources Canada. It then gives you a 3D terrain model, slope classes, earthwork, wet depressions, tree/structure cover, lot yield and a build-and-sell pro forma.

## Run

```bash
npm start
```

Open http://localhost:8080. Search an address (OpenStreetMap Nominatim) or enter lat, lon. No build step and no API keys. The libraries (Leaflet, three.js, geotiff.js, proj4) load from public CDNs.

## Data

| Layer | Source | Resolution |
|---|---|---|
| Bare earth (DTM) and surface (DSM) | NRCan HRDEM LiDAR mosaic, tile 3_4 (covers ~51.1–56.9°N, 110–119.8°W) | 1 m |
| Fallback where LiDAR has gaps over 20% | NRCan MRDEM-30 | 30 m |
| Basemap | Esri World Imagery / OpenStreetMap | — |

The elevation files are cloud-optimized GeoTIFFs on NRCan's public S3 bucket (`canelevation-dem`, EPSG:3979), and only the window over your parcel is downloaded. Acquisition years vary by area; the Edmonton LiDAR project is dated 2018, so recent grading and construction won't show.

## Method

- **Projection:** analysis runs on the EPSG:3979 grid. Around Edmonton that grid's scale factor is about 0.985, so distances, areas and volumes are corrected to ground values. Uncorrected, areas would be about 3% too high. Directions are rotated from grid north to true north (about 14°).
- **Slope:** Horn's method on the DTM. Classes: <0.5, 0.5–2, 2–5, 5–10, 10–15, >15%.
- **Natural fall:** least-squares plane through the parcel. Reports fall % and downhill direction.
- **Earthwork:** cut and fill to (a) a balanced flat pad at mean elevation, and (b) the best-fit plane. These are raw bank volumes with no shrink/swell, topsoil strip or design grades.
- **Wet depressions:** priority-flood fill (Barnes 2014). Cells that would pond 0.15 m or more are flagged, with total storage volume. These flag possible sloughs or wetlands for a Wetland Policy review; they are not a wetland delineation.
- **Trees/structures:** share of the parcel where DSM minus DTM exceeds 2 m.
- **Lot yield:** gross area, less steep and wet land and any other unbuildable area you enter, gives developable land. Roads, municipal reserve and stormwater are taken as percentages of developable land. The remaining net area is divided by lot frontage × depth.
- **Pro forma:** revenue, land, servicing, construction, soft and selling costs, profit, margin, and residual land value at your target margin. There are no cost defaults; you enter them.

## Tests

```bash
npm install
```

```bash
npm test
```

`test/analysis.test.js` checks the math on synthetic grids. `test/terrain.live.test.js` reads real LiDAR for a parcel in SW Edmonton and needs network access.

## Limits

Screening only. It is not a legal survey, a geotechnical or wetland assessment, or a zoning check. Parcel lines are drawn by hand: there is no title or ATS legal-land lookup.
