// Pruebas del módulo de geoanálisis con casos de resultado conocido. Correr: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../public/assets/js/geoanalisis.js');

const grilla = (lado, paso) => {
  const pts = [];
  for (let i = 0; i < lado; i++) for (let j = 0; j < lado; j++) pts.push([i * paso + paso / 2, j * paso + paso / 2]);
  return pts;
};

test('áreas y punto en polígono', () => {
  const cuadrado = [[[0, 0], [10, 0], [10, 10], [0, 10]]];
  assert.equal(G.areaPoligono(cuadrado), 100);
  const conHueco = [[[0, 0], [10, 0], [10, 10], [0, 10]], [[4, 4], [6, 4], [6, 6], [4, 6]]];
  assert.equal(G.areaPoligono(conHueco), 96);
  assert.ok(G.puntoEnPoligono([1, 1], conHueco));
  assert.ok(!G.puntoEnPoligono([5, 5], conHueco), 'el hueco no cuenta como dentro');
  assert.ok(!G.puntoEnPoligono([11, 5], conHueco));
});

test('la proyección local ida y vuelta conserva la posición', () => {
  const pr = G.proyeccionLocal(-33.43, -70.61);
  const [x, y] = pr.aXY(-33.44, -70.6);
  const [lat, lng] = pr.aLatLng(x, y);
  assert.ok(Math.abs(lat + 33.44) < 1e-9 && Math.abs(lng + 70.6) < 1e-9);
  assert.ok(Math.abs(y + 1111.95) < 1, '0,01° de latitud ≈ 1.112 m');
});

test('Voronoi cubre el rectángulo y el recorte convexo funciona', () => {
  const caja = [0, 0, 100, 100];
  const celdas = G.voronoi([[25, 25], [75, 25], [25, 75], [75, 75]], caja);
  const total = celdas.reduce((s, c) => s + Math.abs(G.areaConSigno(c)), 0);
  assert.ok(Math.abs(total - 10000) < 1e-6);
  celdas.forEach((c) => assert.ok(Math.abs(Math.abs(G.areaConSigno(c)) - 2500) < 1e-6));
  const recorte = G.recortarPorConvexo([[0, 0], [100, 0], [100, 100], [0, 100]], [[50, 50], [150, 50], [150, 150], [50, 150]]);
  assert.ok(Math.abs(Math.abs(G.areaConSigno(recorte)) - 2500) < 1e-6);
});

test('Clark-Evans: una grilla regular es dispersa', () => {
  const pts = grilla(20, 10); // 400 puntos, área 200 × 200
  const r = G.clarkEvans(pts, 200 * 200);
  // En una grilla cuadrada d̄obs = paso y d̄esp = paso / 2 → R = 2.
  assert.ok(Math.abs(r.R - 2) < 1e-9);
  assert.equal(r.patron, 'disperso');
});

test('Clark-Evans: puntos en racimos son agrupados', () => {
  const rnd = G.azar(7);
  const pts = [];
  for (const [cx, cy] of [[100, 100], [800, 200], [400, 900]]) {
    for (let i = 0; i < 60; i++) pts.push([cx + rnd() * 20, cy + rnd() * 20]);
  }
  const r = G.clarkEvans(pts, 1000 * 1000);
  assert.ok(r.R < 0.5);
  assert.equal(r.patron, 'agrupado');
});

test('Clark-Evans: puntos aleatorios uniformes dan R cercano a 1', () => {
  const rnd = G.azar(11);
  const pts = Array.from({ length: 500 }, () => [rnd() * 1000, rnd() * 1000]);
  const r = G.clarkEvans(pts, 1000 * 1000);
  // Sin corrección de borde R sale algo mayor que 1.
  assert.ok(r.R > 0.9 && r.R < 1.15, `R = ${r.R}`);
});

test('Moran: bloques de valores parecidos dan I positivo y significativo', () => {
  const pts = grilla(12, 10);
  const valores = pts.map(([x]) => (x < 60 ? 1 : 0)); // mitad izquierda alta
  const r = G.moranGlobal(valores, G.pesosKnn(pts, 4), 199);
  assert.ok(r.I > 0.5, `I = ${r.I}`);
  assert.ok(r.p <= 0.01);
});

test('Moran: un tablero de ajedrez da I negativo', () => {
  const pts = grilla(12, 10);
  const valores = pts.map(([x, y]) => ((Math.floor(x / 10) + Math.floor(y / 10)) % 2));
  const r = G.moranGlobal(valores, G.pesosKnn(pts, 4), 199);
  assert.ok(r.I < -0.5, `I = ${r.I}`);
});

test('LISA marca el bloque alto como Alto-Alto y el bajo como Bajo-Bajo', () => {
  const pts = grilla(12, 10);
  const valores = pts.map(([x]) => (x < 60 ? 1 : 0));
  // Con 0/1 en mitades y k = 4, el azar iguala el máximo un 6 % de las veces (p ≥ 0,06);
  // con k = 8 (lo que usa la app) baja a ~0,4 %.
  const res = G.lisa(valores, G.pesosKnn(pts, 8), 199);
  const izquierdaLejos = res.filter((_, i) => pts[i][0] < 30);
  const derechaLejos = res.filter((_, i) => pts[i][0] > 90);
  assert.ok(izquierdaLejos.every((r) => r.cuadrante === 'Alto-Alto'));
  assert.ok(derechaLejos.every((r) => r.cuadrante === 'Bajo-Bajo'));
});

test('densidad kernel: la masa total ≈ número de puntos', () => {
  const pts = [[500, 500], [520, 480]];
  const d = G.densidadKernel(pts, [0, 0, 1000, 1000], 5, 100);
  let suma = 0;
  for (const v of d.valores) suma += v; // árboles/ha × (área de celda en ha)
  const masa = suma * (5 * 5) / 10000;
  assert.ok(Math.abs(masa - 2) < 0.02, `masa = ${masa}`);
});

test('Gini y equidad por unidad vecinal', () => {
  assert.equal(G.gini([5, 5, 5, 5]), 0);
  assert.ok(Math.abs(G.gini([0, 0, 0, 10]) - 0.75) < 1e-9);
  const unidades = [
    { nombre: 'A', poligono: [[[0, 0], [100, 0], [100, 100], [0, 100]]], poblacion: 1000 },
    { nombre: 'B', poligono: [[[100, 0], [200, 0], [200, 100], [100, 100]]], poblacion: 1000 },
  ];
  const arboles = [
    { xy: [50, 50], noSano: true },
    { xy: [20, 20], noSano: false },
    { xy: [150, 50], noSano: false },
  ];
  const r = G.equidad(unidades, arboles, { radio: 30, celda: 5 });
  assert.equal(r.filas[0].arboles, 2);
  assert.equal(r.filas[0].porMilHab, 2);
  assert.equal(r.filas[0].pctNoSano, 50);
  assert.equal(r.filas[1].porHa, 1);
  assert.ok(r.filas[1].cobertura > 25 && r.filas[1].cobertura < 30, 'un árbol cubre π·30² ≈ 28 % de 1 ha');
  assert.equal(r.brecha, 2);
});
