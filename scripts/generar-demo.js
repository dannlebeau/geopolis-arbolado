#!/usr/bin/env node
/*
 * Genera los datos de demostración del catastro en Providencia:
 *   - public/data/providencia-uv.geojson: límite comunal (OpenStreetMap) y unidades vecinales
 *     DE DEMOSTRACIÓN (celdas de Voronoi recortadas al límite, con población ficticia).
 *   - public/data/arboles-demo.json: ~400 árboles ficticios sobre las veredas de calles reales.
 *
 * Usa la semilla SEMILLA, así que dos corridas con los mismos datos de OSM dan lo mismo.
 * Necesita internet (Nominatim y Overpass). El servidor no lo corre: usa los archivos generados.
 * Uso: npm run generar-demo
 */
const fs = require('node:fs');
const path = require('node:path');
const G = require('../public/assets/js/geoanalisis.js');

const SEMILLA = 2026;
const TOTAL_ARBOLES = 400;
const UNIDADES = 8;
const POBLACION_COMUNA = 142079; // Censo 2017, Providencia
const SALIDA = path.join(__dirname, '..', 'public', 'data');
const AGENTE = 'geopolis-arbolado-demo/1.0';

const rnd = G.azar(SEMILLA);
const elegir = (lista) => lista[Math.floor(rnd() * lista.length)];
const ponderado = (pares) => {
  const total = pares.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of pares) if ((r -= w) <= 0) return v;
  return pares[pares.length - 1][0];
};
const entre = (a, b) => a + rnd() * (b - a);
const redondear = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// Especies frecuentes del arbolado urbano de Santiago. tamaño: 1 menor, 2 mediano, 3 mayor.
const ESPECIES = [
  { comun: 'Plátano oriental', cientifica: 'Platanus × acerifolia', familia: 'Platanaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 3, peso: 18 },
  { comun: 'Liquidámbar', cientifica: 'Liquidambar styraciflua', familia: 'Altingiaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 2, peso: 10 },
  { comun: 'Jacarandá', cientifica: 'Jacaranda mimosifolia', familia: 'Bignoniaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 2, peso: 9 },
  { comun: 'Acer negundo', cientifica: 'Acer negundo', familia: 'Sapindaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 2, peso: 8 },
  { comun: 'Fresno', cientifica: 'Fraxinus excelsior', familia: 'Oleaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 3, peso: 8 },
  { comun: 'Ciruelo de flor', cientifica: 'Prunus cerasifera', familia: 'Rosaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 1, peso: 9 },
  { comun: 'Tilo', cientifica: 'Tilia platyphyllos', familia: 'Malvaceae', origen: 'Exótica', hoja: 'Caduca', tamano: 3, peso: 5 },
  { comun: 'Aromo australiano', cientifica: 'Acacia dealbata', familia: 'Fabaceae', origen: 'Exótica', hoja: 'Perenne', tamano: 2, peso: 4 },
  { comun: 'Quillay', cientifica: 'Quillaja saponaria', familia: 'Quillajaceae', origen: 'Endémica', hoja: 'Perenne', tamano: 2, peso: 7 },
  { comun: 'Peumo', cientifica: 'Cryptocarya alba', familia: 'Lauraceae', origen: 'Endémica', hoja: 'Perenne', tamano: 2, peso: 5 },
  { comun: 'Maitén', cientifica: 'Maytenus boaria', familia: 'Celastraceae', origen: 'Nativa', hoja: 'Perenne', tamano: 2, peso: 6 },
  { comun: 'Pimiento', cientifica: 'Schinus molle', familia: 'Anacardiaceae', origen: 'Nativa', hoja: 'Perenne', tamano: 2, peso: 5 },
];

const DEFECTOS = ['Inclinación pronunciada', 'Ramas secas en copa', 'Cavidad en el tronco', 'Corteza incluida en la horquilla', 'Raíces expuestas'];
const PLAGAS = ['Presencia de chanchito blanco', 'Pudrición en la base', 'Clorosis foliar', 'Exudado de savia'];
const CONFLICTOS = ['Interferencia con cableado aéreo', 'Levantamiento de vereda', 'Obstruye luminaria', 'Interfiere con la visibilidad de señalética', 'Copa sobre la calzada'];

async function obtener(url, opciones = {}) {
  for (let intento = 1; intento <= 3; intento++) {
    const res = await fetch(url, { ...opciones, headers: { 'User-Agent': AGENTE, ...(opciones.headers || {}) } });
    if (res.ok) return res.json();
    console.warn(`  ${res.status} en ${url.slice(0, 60)}…, reintento ${intento}`);
    await new Promise((r) => setTimeout(r, 5000 * intento));
  }
  throw new Error(`No se pudo obtener ${url}`);
}

async function overpass(consulta) {
  const servidores = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  for (const s of servidores) {
    try {
      return await obtener(s, { method: 'POST', body: new URLSearchParams({ data: consulta }) });
    } catch (e) {
      console.warn(`  ${s} falló: ${e.message}`);
    }
  }
  throw new Error('Overpass no respondió');
}

/** Polígono más grande del GeoJSON, como anillos [lng, lat]. */
function poligonoMayor(geometria) {
  const poligonos = geometria.type === 'Polygon' ? [geometria.coordinates] : geometria.coordinates;
  return poligonos
    .map((p) => p.map((anillo) => anillo.slice(0, -1)))
    .sort((a, b) => Math.abs(G.areaConSigno(b[0])) - Math.abs(G.areaConSigno(a[0])))[0];
}

async function main() {
  console.log('1/4 Límite comunal (Nominatim)…');
  const [lugar] = await obtener('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q: 'Providencia, Región Metropolitana de Santiago, Chile', format: 'jsonv2', polygon_geojson: '1', limit: '1',
  }));
  if (!lugar || lugar.osm_type !== 'relation') throw new Error('No se encontró el límite de Providencia');
  const limiteLngLat = poligonoMayor(lugar.geojson);

  const lat0 = Number(lugar.lat);
  const lng0 = Number(lugar.lon);
  const pr = G.proyeccionLocal(lat0, lng0);
  const limite = limiteLngLat.map((anillo) => anillo.map(([lng, lat]) => pr.aXY(lat, lng)));
  const area = G.areaPoligono(limite);
  console.log(`   ${limite[0].length} vértices, ${(area / 1e6).toFixed(2)} km²`);

  console.log('2/4 Calles (Overpass)…');
  const datos = await overpass(`[out:json][timeout:90];
    area(${3600000000 + Number(lugar.osm_id)})->.c;
    way(area.c)["highway"~"^(primary|secondary|tertiary|residential|living_street|unclassified)$"];
    out geom;`);
  const segmentos = [];
  for (const via of datos.elements) {
    const nombre = via.tags.name || null;
    const pts = via.geometry.map((g) => pr.aXY(g.lat, g.lon));
    for (let i = 0; i < pts.length - 1; i++) {
      const largo = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (largo > 5) segmentos.push({ a: pts[i], b: pts[i + 1], largo, nombre });
    }
  }
  const largoTotal = segmentos.reduce((s, g) => s + g.largo, 0);
  console.log(`   ${datos.elements.length} vías, ${(largoTotal / 1000).toFixed(1)} km`);

  console.log('3/4 Unidades vecinales de demostración…');
  // Semillas con k-medias sobre puntos uniformes dentro del límite: celdas de tamaño parecido.
  const caja = G.cajaDe(limite[0]);
  const muestras = [];
  while (muestras.length < 4000) {
    const p = [entre(caja[0], caja[2]), entre(caja[1], caja[3])];
    if (G.puntoEnPoligono(p, limite)) muestras.push(p);
  }
  let semillas = muestras.slice(0, UNIDADES);
  for (let it = 0; it < 30; it++) {
    const sumas = semillas.map(() => [0, 0, 0]);
    muestras.forEach((p) => {
      let k = 0;
      semillas.forEach((s, i) => {
        if ((p[0] - s[0]) ** 2 + (p[1] - s[1]) ** 2 < (p[0] - semillas[k][0]) ** 2 + (p[1] - semillas[k][1]) ** 2) k = i;
      });
      sumas[k][0] += p[0]; sumas[k][1] += p[1]; sumas[k][2]++;
    });
    semillas = sumas.map((s, i) => (s[2] ? [s[0] / s[2], s[1] / s[2]] : semillas[i]));
  }
  semillas.sort((a, b) => a[0] - b[0]); // numeradas de poniente a oriente
  const celdas = G.voronoi(semillas, [caja[0] - 10, caja[1] - 10, caja[2] + 10, caja[3] + 10]);
  const factores = semillas.map(() => entre(0.7, 1.3));
  const unidades = celdas.map((celda, i) => {
    const poligono = [G.recortarPorConvexo(limite[0], celda)];
    return { nombre: `UV demo ${i + 1}`, poligono, peso: G.areaPoligono(poligono) * factores[i] };
  });
  const pesoTotal = unidades.reduce((s, u) => s + u.peso, 0);
  unidades.forEach((u) => { u.poblacion = Math.round((POBLACION_COMUNA * u.peso) / pesoTotal); });

  console.log('4/4 Árboles…');
  // Densidad distinta por UV, para que el análisis de equidad tenga brechas que mostrar.
  const densidades = [1.6, 1.3, 1.1, 1, 0.9, 0.7, 0.5, 0.35].sort(() => rnd() - 0.5);
  const maxDensidad = Math.max(...densidades);
  // Foco de mal estado: centro de una UV, para que Moran/LISA encuentren un clúster.
  const foco = semillas[2];
  const elegirSegmento = () => {
    let r = rnd() * largoTotal;
    for (const g of segmentos) if ((r -= g.largo) <= 0) return g;
    return segmentos[segmentos.length - 1];
  };
  const arboles = [];
  let intentos = 0;
  while (arboles.length < TOTAL_ARBOLES && intentos++ < 200000) {
    const g = elegirSegmento();
    const t = rnd();
    const dx = (g.b[0] - g.a[0]) / g.largo;
    const dy = (g.b[1] - g.a[1]) / g.largo;
    const lado = rnd() < 0.5 ? -1 : 1;
    const desvio = entre(6, 8) * lado; // vereda a 6–8 m del eje
    const xy = [g.a[0] + t * (g.b[0] - g.a[0]) - dy * desvio, g.a[1] + t * (g.b[1] - g.a[1]) + dx * desvio];
    if (!G.puntoEnPoligono(xy, limite)) continue;
    const uv = unidades.findIndex((u) => G.puntoEnPoligono(xy, u.poligono));
    if (uv < 0 || rnd() > densidades[uv] / maxDensidad) continue;
    if (arboles.some((a) => (a.xy[0] - xy[0]) ** 2 + (a.xy[1] - xy[1]) ** 2 < 8 * 8)) continue;
    arboles.push({ xy, uv, calle: g.nombre });
  }

  const salida = arboles.map((a, i) => {
    const esp = ponderado(ESPECIES.map((e) => [e, e.peso]));
    const fase = ponderado([['Juvenil', 25], ['Adulto', 55], ['Maduro', 20]]);
    const escala = { Juvenil: 0.35, Adulto: 0.75, Maduro: 1 }[fase] * (0.55 + 0.25 * esp.tamano);
    const altura = redondear(Math.max(1.5, entre(10, 22) * escala), 1);
    const dap = Math.round(Math.max(5, entre(45, 95) * escala));
    const d2 = (a.xy[0] - foco[0]) ** 2 + (a.xy[1] - foco[1]) ** 2;
    const noSano = rnd() < 0.06 + 0.74 * Math.exp(-d2 / (2 * 450 ** 2));
    const defectos = [];
    if (noSano) defectos.push(elegir(PLAGAS));
    if (rnd() < (noSano ? 0.6 : 0.15)) defectos.push(elegir(DEFECTOS));
    const conflicto = rnd() < 0.35 ? elegir(CONFLICTOS) : null;
    let manejo = 'Mantención rutinaria';
    if (noSano && defectos.length > 1) manejo = 'Evaluar reemplazo';
    else if (noSano) manejo = 'Poda sanitaria y control fitosanitario';
    else if (conflicto) manejo = 'Poda de despeje';
    else if (fase === 'Juvenil') manejo = 'Poda de formación';
    const [lat, lng] = pr.aLatLng(a.xy[0], a.xy[1]);
    const fecha = new Date(Date.UTC(2026, 10, 2 + Math.floor((i / TOTAL_ARBOLES) * 28), 13 + Math.floor(rnd() * 8), Math.floor(rnd() * 60)));
    return {
      sector: 'Providencia (demo)',
      unidad_vecinal: unidades[a.uv].nombre,
      direccion: `${a.calle || 'Calle sin nombre'}, Providencia`,
      lat: redondear(lat, 6),
      lng: redondear(lng, 6),
      tipo_superficie: ponderado([['Platabanda', 50], ['Taza en vereda', 35], ['Bandejón central', 15]]),
      especie_comun: esp.comun,
      especie_cientifica: esp.cientifica,
      familia: esp.familia,
      origen: esp.origen,
      tipo_hoja: esp.hoja,
      fase_desarrollo: fase,
      altura,
      dap,
      estado_fitosanitario: noSano ? 'No sano' : 'Sano',
      defectos_estructurales: defectos.join('; ') || null,
      conflicto_urbano: conflicto,
      manejo_recomendado: manejo,
      censador: 'Demo',
      created_at: fecha.toISOString(),
    };
  });

  const aLngLat = (anillo) => {
    const r = anillo.map(([x, y]) => { const [la, ln] = pr.aLatLng(x, y); return [redondear(ln, 6), redondear(la, 6)]; });
    return [...r, r[0]];
  };
  const geojson = {
    type: 'FeatureCollection',
    metadata: {
      descripcion: 'Límite comunal de Providencia (OpenStreetMap, ODbL) y unidades vecinales DE DEMOSTRACIÓN: no son las oficiales. Población ficticia, proporcional al área, que suma el Censo 2017.',
      generado: 'scripts/generar-demo.js',
      semilla: SEMILLA,
    },
    features: [
      { type: 'Feature', properties: { tipo: 'limite', nombre: 'Providencia' }, geometry: { type: 'Polygon', coordinates: limite.map(aLngLat) } },
      ...unidades.map((u) => ({
        type: 'Feature',
        properties: { tipo: 'uv', nombre: u.nombre, poblacion: u.poblacion, demo: true },
        geometry: { type: 'Polygon', coordinates: u.poligono.map(aLngLat) },
      })),
    ],
  };

  fs.mkdirSync(SALIDA, { recursive: true });
  fs.writeFileSync(path.join(SALIDA, 'providencia-uv.geojson'), JSON.stringify(geojson));
  fs.writeFileSync(path.join(SALIDA, 'arboles-demo.json'), JSON.stringify(salida, null, 1));
  const noSanos = salida.filter((a) => a.estado_fitosanitario === 'No sano').length;
  console.log(`Listo: ${salida.length} árboles (${noSanos} no sanos) en ${unidades.length} UV demo.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
