// Centroides de los municipios de España a partir de es-atlas 0.6.0 (TopoJSON del IGN, MIT).
// Uso: node scripts/centroides.js [salida.json]   (lo ejecuta prep.py; requiere `npm install`)
// Escribe [{id, name, lon, lat}] con el código INE de 5 cifras. Incluye las 8.213 piezas de
// la capa, también los terrenos compartidos («Comunidad de…», códigos 53xxx/54xxx), que
// scripts/geocode.py descarta al casar porque no pertenecen a ninguna provincia.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';
import { geoArea, geoCentroid, geoPath } from 'd3-geo';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const atlasPath = require.resolve('es-atlas/es/municipalities.json');
const version = JSON.parse(readFileSync(require.resolve('es-atlas/package.json'), 'utf8')).version;
const out = resolve(root, process.argv[2] || 'data/geo/municipios_centroides.json');

const topo = JSON.parse(readFileSync(atlasPath, 'utf8'));
const fc = feature(topo, topo.objects.municipalities);
const round = (v) => Math.round(v * 1e5) / 1e5;
// Centroide esférico (d3.geoCentroid): en un municipio cóncavo puede caer fuera de su
// término, pero aquí solo sitúa el municipio de forma aproximada. Tres piezas del atlas
// tienen el anillo invertido (área de casi toda la esfera); para ellas se usa el centroide
// plano, que no depende del sentido del anillo (sin esto, la Facería de Aldape caía en el
// Pacífico).
const planar = geoPath();
const rows = fc.features
  .map((f) => {
    const [lon, lat] = geoArea(f) > 2 * Math.PI ? planar.centroid(f) : geoCentroid(f);
    return { id: String(f.id), name: f.properties.name, lon: round(lon), lat: round(lat) };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

// Comprobación: todos los centroides caen en la caja de España (Canarias incluida).
const outside = rows.filter((r) => !(r.lon > -18.5 && r.lon < 4.6 && r.lat > 27.5 && r.lat < 44));
if (outside.length) {
  console.error('Centroides fuera de España:', outside.map((r) => `${r.id} ${r.name} (${r.lon}, ${r.lat})`).join('; '));
  process.exit(1);
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(rows) + '\n');
console.log(`es-atlas ${version}: ${rows.length} municipios → ${out}`);
