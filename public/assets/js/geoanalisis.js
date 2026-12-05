/*
 * Geoanálisis del catastro de arbolado: funciones puras y sin dependencias.
 * Se usan en el navegador (window.Geoanalisis), en las pruebas (`npm test`) y en el
 * generador de datos demo (scripts/generar-demo.js).
 *
 * Coordenadas: los cálculos van en metros sobre una proyección equirectangular local,
 * cuyo error a escala comunal es menor al 0,1 %. Un polígono es un arreglo de anillos
 * [exterior, ...huecos] y cada anillo un arreglo de puntos [x, y] (sin repetir el primero).
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Geoanalisis = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const R_TIERRA = 6371008.8;
  const RAD = Math.PI / 180;

  // ── Utilidades ────────────────────────────────────────────────────────────

  /** Generador pseudoaleatorio con semilla (mulberry32), para resultados reproducibles. */
  function azar(semilla) {
    let a = semilla >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Función de distribución normal estándar (aproximación de Abramowitz y Stegun 7.1.26). */
  function normalCdf(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t *
      Math.exp(-(z * z) / 2);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  function media(v) {
    return v.reduce((s, x) => s + x, 0) / v.length;
  }

  function desviacion(v) {
    const m = media(v);
    return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1));
  }

  // ── Proyección y geometría ────────────────────────────────────────────────

  /** Proyección local en metros centrada en (lat0, lng0). */
  function proyeccionLocal(lat0, lng0) {
    const k = Math.cos(lat0 * RAD);
    return {
      aXY: (lat, lng) => [(lng - lng0) * RAD * R_TIERRA * k, (lat - lat0) * RAD * R_TIERRA],
      aLatLng: (x, y) => [lat0 + y / R_TIERRA / RAD, lng0 + x / (R_TIERRA * k) / RAD],
    };
  }

  /** Área con signo (positiva si el anillo va en sentido antihorario). */
  function areaConSigno(anillo) {
    let s = 0;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      s += (anillo[j][0] * anillo[i][1]) - (anillo[i][0] * anillo[j][1]);
    }
    return s / 2;
  }

  function areaPoligono(poligono) {
    const [exterior, ...huecos] = poligono;
    return Math.abs(areaConSigno(exterior)) - huecos.reduce((s, h) => s + Math.abs(areaConSigno(h)), 0);
  }

  function puntoEnAnillo(p, anillo) {
    let dentro = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [xi, yi] = anillo[i];
      const [xj, yj] = anillo[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }

  function puntoEnPoligono(p, poligono) {
    const [exterior, ...huecos] = poligono;
    return puntoEnAnillo(p, exterior) && !huecos.some((h) => puntoEnAnillo(p, h));
  }

  /** Recorta un anillo al semiplano a·x + b·y ≤ c (Sutherland–Hodgman). */
  function recortarSemiplano(anillo, a, b, c) {
    const fuera = (p) => a * p[0] + b * p[1] - c;
    const salida = [];
    for (let i = 0; i < anillo.length; i++) {
      const p = anillo[i];
      const q = anillo[(i + 1) % anillo.length];
      const fp = fuera(p);
      const fq = fuera(q);
      if (fp <= 0) salida.push(p);
      if ((fp <= 0) !== (fq <= 0)) {
        const t = fp / (fp - fq);
        salida.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    return salida;
  }

  /** Recorta un anillo cualquiera por un polígono convexo. */
  function recortarPorConvexo(anillo, convexo) {
    const c = areaConSigno(convexo) < 0 ? [...convexo].reverse() : convexo;
    let r = anillo;
    for (let i = 0; i < c.length && r.length > 0; i++) {
      const p = c[i];
      const q = c[(i + 1) % c.length];
      // Interior a la izquierda de p→q: (q−p) × (x−p) ≥ 0  ⇔  a·x + b·y ≤ c.
      const a = q[1] - p[1];
      const b = -(q[0] - p[0]);
      r = recortarSemiplano(r, a, b, a * p[0] + b * p[1]);
    }
    return r;
  }

  /** Celdas de Voronoi de `semillas` dentro del rectángulo [minX, minY, maxX, maxY]. */
  function voronoi(semillas, [minX, minY, maxX, maxY]) {
    return semillas.map((s, i) => {
      let celda = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
      semillas.forEach((t, j) => {
        if (i === j) return;
        // Más cerca de s que de t: (t − s)·x ≤ (|t|² − |s|²) / 2.
        celda = recortarSemiplano(celda, t[0] - s[0], t[1] - s[1], (t[0] ** 2 + t[1] ** 2 - s[0] ** 2 - s[1] ** 2) / 2);
      });
      return celda;
    });
  }

  function cajaDe(puntos) {
    const xs = puntos.map((p) => p[0]);
    const ys = puntos.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  // ── Vecino más cercano (Clark-Evans) ──────────────────────────────────────

  /** Para cada punto, distancia e índice de su vecino más cercano. */
  function vecinosMasCercanos(puntos) {
    return puntos.map((p, i) => {
      let mejor = Infinity;
      let indice = -1;
      puntos.forEach((q, j) => {
        if (i === j) return;
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < mejor) { mejor = d; indice = j; }
      });
      return { distancia: mejor, indice };
    });
  }

  /**
   * Índice de Clark-Evans R = d̄obs / d̄esp, con d̄esp = 0,5 / √λ y λ = n / A.
   * R < 1: agrupado; R ≈ 1: aleatorio; R > 1: disperso. Sin corrección de borde.
   */
  function clarkEvans(puntos, area) {
    const n = puntos.length;
    const vecinos = vecinosMasCercanos(puntos);
    const dObs = media(vecinos.map((v) => v.distancia));
    const lambda = n / area;
    const dEsp = 0.5 / Math.sqrt(lambda);
    const error = 0.26136 / Math.sqrt(n * lambda);
    const z = (dObs - dEsp) / error;
    const p = 2 * (1 - normalCdf(Math.abs(z)));
    const R = dObs / dEsp;
    let patron = 'aleatorio';
    if (p < 0.05) patron = R < 1 ? 'agrupado' : 'disperso';
    return { n, area, dObs, dEsp, R, z, p, patron, vecinos };
  }

  // ── Densidad kernel ───────────────────────────────────────────────────────

  /**
   * Densidad kernel cuártica (bicuadrada) sobre una grilla de celdas de `celda` metros.
   * K(d) = 3 / (π h²) · (1 − d² / h²)² si d < h. Devuelve árboles por hectárea.
   */
  function densidadKernel(puntos, caja, celda, h) {
    const [minX, minY, maxX, maxY] = caja;
    const columnas = Math.ceil((maxX - minX) / celda);
    const filas = Math.ceil((maxY - minY) / celda);
    const valores = new Float64Array(columnas * filas);
    const k = 3 / (Math.PI * h * h);
    const alcance = Math.ceil(h / celda);
    puntos.forEach(([px, py]) => {
      const c0 = Math.floor((px - minX) / celda);
      const f0 = Math.floor((py - minY) / celda);
      for (let f = Math.max(0, f0 - alcance); f <= Math.min(filas - 1, f0 + alcance); f++) {
        for (let c = Math.max(0, c0 - alcance); c <= Math.min(columnas - 1, c0 + alcance); c++) {
          const x = minX + (c + 0.5) * celda;
          const y = minY + (f + 0.5) * celda;
          const d2 = (x - px) ** 2 + (y - py) ** 2;
          if (d2 < h * h) valores[f * columnas + c] += k * (1 - d2 / (h * h)) ** 2;
        }
      }
    });
    for (let i = 0; i < valores.length; i++) valores[i] *= 10000; // por m² → por ha
    let maximo = 0;
    for (const v of valores) if (v > maximo) maximo = v;
    return { columnas, filas, celda, caja, valores, maximo };
  }

  // ── Autocorrelación espacial (Moran y LISA) ───────────────────────────────

  /** Pesos de los k vecinos más cercanos, estandarizados por fila (cada vecino pesa 1/k). */
  function pesosKnn(puntos, k) {
    return puntos.map((p, i) => puntos
      .map((q, j) => ({ j, d: i === j ? Infinity : (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, k)
      .map((v) => v.j));
  }

  function estandarizar(valores) {
    const m = media(valores);
    return valores.map((v) => v - m);
  }

  function moranDe(z, vecinos) {
    let num = 0;
    let den = 0;
    for (let i = 0; i < z.length; i++) {
      let rezago = 0;
      for (const j of vecinos[i]) rezago += z[j];
      num += z[i] * (rezago / vecinos[i].length);
      den += z[i] * z[i];
    }
    return num / den; // con pesos estandarizados por fila, S0 = n
  }

  function barajar(v, rnd) {
    const r = v.slice();
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }

  /** I de Moran global con inferencia por permutaciones (pseudo p de una cola, como GeoDa). */
  function moranGlobal(valores, vecinos, permutaciones = 999, semilla = 12345) {
    const z = estandarizar(valores);
    const I = moranDe(z, vecinos);
    const esperado = -1 / (valores.length - 1);
    const rnd = azar(semilla);
    const simulados = [];
    for (let s = 0; s < permutaciones; s++) simulados.push(moranDe(barajar(z, rnd), vecinos));
    const extremos = simulados.filter((x) => (I >= esperado ? x >= I : x <= I)).length;
    const zScore = (I - media(simulados)) / desviacion(simulados);
    return { I, esperado, z: zScore, p: (extremos + 1) / (permutaciones + 1), permutaciones };
  }

  /**
   * LISA (Moran local) con permutación condicional: para cada observación se mantiene su
   * valor y se sortean sus vecinos entre las demás. Cuadrantes: Alto-Alto, Bajo-Bajo,
   * Alto-Bajo y Bajo-Alto; "No significativo" si p > alfa.
   */
  function lisa(valores, vecinos, permutaciones = 499, alfa = 0.05, semilla = 54321) {
    const n = valores.length;
    const z = estandarizar(valores);
    const m2 = z.reduce((s, x) => s + x * x, 0) / n;
    const rnd = azar(semilla);
    return z.map((zi, i) => {
      const k = vecinos[i].length;
      const rezago = vecinos[i].reduce((s, j) => s + z[j], 0) / k;
      const Ii = (zi / m2) * rezago;
      let extremos = 0;
      for (let s = 0; s < permutaciones; s++) {
        let suma = 0;
        const usados = new Set([i]);
        for (let t = 0; t < k; t++) {
          let j;
          do { j = Math.floor(rnd() * n); } while (usados.has(j));
          usados.add(j);
          suma += z[j];
        }
        const Is = (zi / m2) * (suma / k);
        if (Ii >= 0 ? Is >= Ii : Is <= Ii) extremos++;
      }
      const p = (extremos + 1) / (permutaciones + 1);
      let cuadrante = 'No significativo';
      if (p <= alfa && zi !== 0) {
        if (zi > 0) cuadrante = rezago > 0 ? 'Alto-Alto' : 'Alto-Bajo';
        else cuadrante = rezago < 0 ? 'Bajo-Bajo' : 'Bajo-Alto';
      }
      return { Ii, rezago, p, cuadrante };
    });
  }

  // ── Equidad por unidad vecinal ────────────────────────────────────────────

  /** Coeficiente de Gini (0 = reparto igual, 1 = todo en una unidad). */
  function gini(valores) {
    const n = valores.length;
    const m = media(valores);
    if (n === 0 || m === 0) return 0;
    let suma = 0;
    for (const a of valores) for (const b of valores) suma += Math.abs(a - b);
    return suma / (2 * n * n * m);
  }

  /**
   * Indicadores por unidad vecinal. `unidades`: [{ nombre, poligono (XY), poblacion }].
   * `arboles`: [{ xy, noSano }]. La cobertura es el % de la superficie de la UV con un
   * árbol a menos de `radio` metros, medida sobre una grilla de `celda` metros.
   */
  function equidad(unidades, arboles, { radio = 30, celda = 10 } = {}) {
    const filas = unidades.map((u) => {
      const dentro = arboles.filter((a) => puntoEnPoligono(a.xy, u.poligono));
      const areaHa = areaPoligono(u.poligono) / 10000;
      const noSanos = dentro.filter((a) => a.noSano).length;
      // Cobertura: celdas de la UV con algún árbol a menos de `radio`.
      const [minX, minY, maxX, maxY] = cajaDe(u.poligono[0]);
      const cercanos = arboles.filter((a) => a.xy[0] > minX - radio && a.xy[0] < maxX + radio &&
        a.xy[1] > minY - radio && a.xy[1] < maxY + radio);
      let celdas = 0;
      let cubiertas = 0;
      for (let y = minY + celda / 2; y < maxY; y += celda) {
        for (let x = minX + celda / 2; x < maxX; x += celda) {
          if (!puntoEnPoligono([x, y], u.poligono)) continue;
          celdas++;
          if (cercanos.some((a) => (a.xy[0] - x) ** 2 + (a.xy[1] - y) ** 2 < radio * radio)) cubiertas++;
        }
      }
      return {
        nombre: u.nombre,
        arboles: dentro.length,
        areaHa,
        poblacion: u.poblacion,
        porMilHab: u.poblacion ? (dentro.length / u.poblacion) * 1000 : 0,
        porHa: dentro.length / areaHa,
        pctNoSano: dentro.length ? (noSanos / dentro.length) * 100 : 0,
        cobertura: celdas ? (cubiertas / celdas) * 100 : 0,
      };
    });
    const tasas = filas.map((f) => f.porMilHab);
    const positivas = tasas.filter((t) => t > 0);
    return {
      filas,
      gini: gini(tasas),
      brecha: positivas.length ? Math.max(...tasas) / Math.min(...positivas) : 0,
    };
  }

  return {
    azar,
    normalCdf,
    proyeccionLocal,
    areaConSigno,
    areaPoligono,
    puntoEnPoligono,
    recortarSemiplano,
    recortarPorConvexo,
    voronoi,
    cajaDe,
    vecinosMasCercanos,
    clarkEvans,
    densidadKernel,
    pesosKnn,
    moranGlobal,
    lisa,
    gini,
    equidad,
  };
});
