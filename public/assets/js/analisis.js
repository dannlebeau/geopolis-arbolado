// Página de geoanálisis: carga árboles y unidades vecinales, calcula con Geoanalisis
// (assets/js/geoanalisis.js) y pinta el mapa y el panel de cada análisis.
const G = window.Geoanalisis;
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas';

const COLORES_LISA = {
  'Alto-Alto': '#e35b5b',
  'Bajo-Bajo': '#4a8fe7',
  'Alto-Bajo': '#f2a3a3',
  'Bajo-Alto': '#a9c9f5',
  'No significativo': '#4b5873',
};

const VARIABLES = {
  noSano: { etiqueta: 'Estado no sano (0/1)', alto: 'árboles no sanos', valor: (a) => (a.estado_fitosanitario === 'No sano' ? 1 : 0) },
  dap: { etiqueta: 'DAP (cm)', alto: 'árboles de DAP alto', valor: (a) => a.dap },
  altura: { etiqueta: 'Altura (m)', alto: 'árboles altos', valor: (a) => a.altura },
};

const estado = {
  analisis: 'kernel',
  radioKernel: 200,
  variable: 'noSano',
  cache: {},
};

let mapa;
let capaAnalisis;

// ── Formato ──────────────────────────────────────────────────────────────────

const fmt = (n, d = 0) => Number(n).toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtP = (p) => (p < 0.001 ? '< 0,001' : fmt(p, 3));
const esc = (s) => {
  const div = document.createElement('div');
  div.textContent = s ?? '';
  return div.innerHTML;
};
const tarjeta = (num, lbl) => `<div class="stat-mini"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`;
const metodo = (html) => `<details class="metodo"><summary>Método</summary>${html}</details>`;

// Rampa secuencial para densidad y coropletas (de fondo oscuro a verde claro).
const RAMPA = [[0, [13, 59, 46]], [0.4, [46, 154, 46]], [0.7, [166, 216, 84]], [1, [255, 255, 178]]];
function colorRampa(t) {
  for (let i = 1; i < RAMPA.length; i++) {
    if (t <= RAMPA[i][0]) {
      const [t0, c0] = RAMPA[i - 1];
      const [t1, c1] = RAMPA[i];
      const u = (t - t0) / (t1 - t0);
      return c0.map((v, k) => Math.round(v + u * (c1[k] - v)));
    }
  }
  return RAMPA[RAMPA.length - 1][1];
}
const rgb = (c) => `rgb(${c.join(',')})`;

// ── Datos ────────────────────────────────────────────────────────────────────

async function cargarDatos() {
  const [resArboles, resUv] = await Promise.all([fetch('/api/arboles'), fetch('data/providencia-uv.geojson')]);
  const arboles = await resArboles.json();
  const geo = await resUv.json();

  const limiteF = geo.features.find((f) => f.properties.tipo === 'limite');
  const [lng0, lat0] = limiteF.geometry.coordinates[0][0];
  const pr = G.proyeccionLocal(lat0, lng0);
  const aXY = (anillos) => anillos.map((r) => r.slice(0, -1).map(([lng, lat]) => pr.aXY(lat, lng)));
  const limite = aXY(limiteF.geometry.coordinates);

  const uvs = geo.features
    .filter((f) => f.properties.tipo === 'uv')
    .map((f) => ({ nombre: f.properties.nombre, poblacion: f.properties.poblacion, poligono: aXY(f.geometry.coordinates), feature: f }));

  // El análisis es comunal: los árboles capturados fuera de Providencia no entran.
  const conXY = arboles.map((a) => ({ ...a, xy: pr.aXY(a.lat, a.lng) }));
  const dentro = conXY.filter((a) => G.puntoEnPoligono(a.xy, limite));

  Object.assign(estado, {
    pr, geo, limiteF, limite, uvs,
    arboles: dentro,
    fuera: conXY.length - dentro.length,
    area: G.areaPoligono(limite),
    demo: arboles.some((a) => a.censador === 'Demo'),
  });
}

// ── Mapa ─────────────────────────────────────────────────────────────────────

function initMapa() {
  mapa = L.map('map', { preferCanvas: true, zoomSnap: 0.25 });
  const opciones = { maxZoom: 20, maxNativeZoom: 16 };
  L.tileLayer(`${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
    ...opciones,
    attribution: 'Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
  }).addTo(mapa);
  L.tileLayer(`${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, opciones).addTo(mapa);

  capaAnalisis = L.layerGroup().addTo(mapa);
  L.geoJSON(estado.geo, {
    filter: (f) => f.properties.tipo === 'uv',
    style: { color: '#7a8fad', weight: 1, dashArray: '4 4', fill: false },
    interactive: false,
  }).addTo(mapa);
  const limite = L.geoJSON(estado.limiteF, { style: { color: '#56bf56', weight: 2, fill: false }, interactive: false }).addTo(mapa);
  mapa.fitBounds(limite.getBounds(), { padding: [10, 10] });
}

function popupArbol(a, extra = '') {
  return `<strong>${esc(a.especie_comun)}</strong><br>${esc(a.direccion || '')}<br>
    ${esc(a.unidad_vecinal || '')} · ${esc(a.estado_fitosanitario || 'Sin evaluar')}${extra}<br>
    <a href="arbol.html?id=${a.id}">Ver ficha</a>`;
}

function puntosContexto() {
  estado.arboles.forEach((a) => {
    L.circleMarker([a.lat, a.lng], { radius: 2.2, color: '#e8f0ff', weight: 0, fillOpacity: 0.7 })
      .bindPopup(popupArbol(a))
      .addTo(capaAnalisis);
  });
}

// ── Densidad kernel ──────────────────────────────────────────────────────────

const CELDA_KERNEL = 25;

function mascaraComuna(d) {
  if (estado.cache.mascara) return estado.cache.mascara;
  const [minX, minY] = d.caja;
  const m = new Uint8Array(d.columnas * d.filas);
  for (let f = 0; f < d.filas; f++) {
    for (let c = 0; c < d.columnas; c++) {
      const p = [minX + (c + 0.5) * d.celda, minY + (f + 0.5) * d.celda];
      m[f * d.columnas + c] = G.puntoEnPoligono(p, estado.limite) ? 1 : 0;
    }
  }
  estado.cache.mascara = m;
  return m;
}

function analisisKernel() {
  const h = estado.radioKernel;
  const clave = `kernel-${h}`;
  if (!estado.cache[clave]) {
    const d = G.densidadKernel(estado.arboles.map((a) => a.xy), G.cajaDe(estado.limite[0]), CELDA_KERNEL, h);
    const m = mascaraComuna(d);
    let celdas = 0;
    let vacias = 0;
    let suma = 0;
    for (let i = 0; i < m.length; i++) {
      if (!m[i]) continue;
      celdas++;
      suma += d.valores[i];
      if (d.valores[i] < 1e-9) vacias++;
    }
    estado.cache[clave] = { d, pctVacio: (vacias / celdas) * 100, mediaHa: suma / celdas };
  }
  const { d, pctVacio, mediaHa } = estado.cache[clave];
  const m = mascaraComuna(d);

  // Pinta la grilla en un canvas (fila 0 = sur, por eso se invierte) y lo pone sobre el mapa.
  const canvas = document.createElement('canvas');
  canvas.width = d.columnas;
  canvas.height = d.filas;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(d.columnas, d.filas);
  for (let f = 0; f < d.filas; f++) {
    for (let c = 0; c < d.columnas; c++) {
      const i = f * d.columnas + c;
      const v = d.valores[i];
      if (!m[i] || v < 1e-9) continue;
      const t = Math.min(1, v / d.maximo);
      const [r, g, b] = colorRampa(t);
      const k = ((d.filas - 1 - f) * d.columnas + c) * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b;
      img.data[k + 3] = Math.round(255 * (0.25 + 0.7 * t));
    }
  }
  ctx.putImageData(img, 0, 0);
  const [minX, minY] = d.caja;
  const sw = estado.pr.aLatLng(minX, minY);
  const ne = estado.pr.aLatLng(minX + d.columnas * d.celda, minY + d.filas * d.celda);
  L.imageOverlay(canvas.toDataURL(), [sw, ne], { opacity: 0.9, interactive: false }).addTo(capaAnalisis);
  puntosContexto();

  pintarLeyenda(`<span>Árboles por hectárea</span>
    <div class="rampa" style="background:linear-gradient(90deg,${[0, 0.4, 0.7, 1].map((t) => rgb(colorRampa(t))).join(',')})"></div>
    <div class="rampa-ejes"><span>0</span><span>${fmt(d.maximo, 1)}</span></div>`);

  return `
    <h2>Densidad kernel</h2>
    <div class="control">
      <label for="radioKernel">Radio de búsqueda (h)</label>
      <select id="radioKernel">${[100, 200, 300, 500].map((v) => `<option value="${v}" ${v === h ? 'selected' : ''}>${v} m</option>`).join('')}</select>
    </div>
    <div class="stats-row">
      ${tarjeta(fmt(d.maximo, 1), 'Árboles/ha en el punto más denso')}
      ${tarjeta(fmt(mediaHa, 2), 'Árboles/ha promedio comunal')}
      ${tarjeta(`${fmt(pctVacio, 0)} %`, `De la comuna sin árboles catastrados a menos de ${h} m`)}
    </div>
    <p class="interpretacion">La superficie suaviza los ${fmt(estado.arboles.length)} árboles en una densidad continua.
      Los focos claros concentran el arbolado catastrado; las zonas sin color no tienen ningún árbol a menos de ${h} m
      y son candidatas a <strong>plantación</strong> o a <strong>completar el catastro</strong>.
      Un radio mayor muestra tendencias de barrio; uno menor, cuadras.</p>
    ${metodo(`<p>Para cada celda de ${CELDA_KERNEL} m se suma la contribución de los árboles a menos de <em>h</em> metros con el kernel cuártico:</p>
      <p class="formula">K(d) = 3 / (π h²) · (1 − d² / h²)²,  si d &lt; h</p>
      <p>La superficie integra al número de árboles; se expresa en árboles por hectárea. La elección de <em>h</em> manda más que la del kernel.</p>`)}
  `;
}

// ── Vecino más cercano ───────────────────────────────────────────────────────

function analisisVecino() {
  if (!estado.cache.vecino) estado.cache.vecino = G.clarkEvans(estado.arboles.map((a) => a.xy), estado.area);
  const r = estado.cache.vecino;
  const distancias = r.vecinos.map((v) => v.distancia).sort((a, b) => a - b);
  const mediana = distancias[Math.floor(distancias.length / 2)];

  estado.arboles.forEach((a, i) => {
    const b = estado.arboles[r.vecinos[i].indice];
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#56bf56', weight: 1.2, opacity: 0.7, interactive: false }).addTo(capaAnalisis);
  });
  estado.arboles.forEach((a, i) => {
    L.circleMarker([a.lat, a.lng], { radius: 3, color: '#050d1a', weight: 1, fillColor: '#e8f0ff', fillOpacity: 0.95 })
      .bindPopup(popupArbol(a, `<br>Vecino más cercano a ${fmt(r.vecinos[i].distancia, 1)} m`))
      .addTo(capaAnalisis);
  });
  pintarLeyenda('<span><i class="linea-leyenda"></i> Línea al vecino más cercano de cada árbol</span>');

  const lectura = {
    agrupado: 'están <strong>agrupados</strong>: más cerca entre sí de lo que estarían repartidos al azar. Es lo esperable en arbolado de calle, que sigue la red vial y se concentra en algunas cuadras.',
    disperso: 'están <strong>dispersos</strong>: más regulares que el azar, como una plantación con distancia fija.',
    aleatorio: 'no se distinguen de un reparto <strong>aleatorio</strong> (completamente al azar en la comuna).',
  }[r.patron];

  return `
    <h2>Vecino más cercano (Clark-Evans)</h2>
    <div class="stats-row">
      ${tarjeta(fmt(r.R, 2), 'Índice R')}
      ${tarjeta(`${fmt(r.dObs, 1)} m`, 'Distancia media observada')}
      ${tarjeta(`${fmt(r.dEsp, 1)} m`, 'Esperada si fuera al azar')}
    </div>
    <div class="stats-row">
      ${tarjeta(fmt(r.z, 2), 'z')}
      ${tarjeta(fmtP(r.p), 'p (dos colas)')}
      ${tarjeta(`${fmt(mediana, 1)} m`, 'Mediana de la distancia')}
    </div>
    <p class="interpretacion">Con R = ${fmt(r.R, 2)} (z = ${fmt(r.z, 2)}; p ${r.p < 0.001 ? '< 0,001' : '= ' + fmt(r.p, 3)}), los árboles catastrados ${lectura}</p>
    ${metodo(`<p>Se compara la distancia media de cada árbol a su vecino más cercano con la esperada bajo aleatoriedad espacial completa en el área de la comuna (${fmt(estado.area / 1e6, 2)} km²):</p>
      <p class="formula">R = d̄obs / d̄esp,  d̄esp = 0,5 / √λ,  λ = n / A</p>
      <p class="formula">z = (d̄obs − d̄esp) / (0,26136 / √(n·λ))</p>
      <p>R &lt; 1 indica agrupamiento; R ≈ 1, azar; R &gt; 1, dispersión. No se corrige el efecto de borde, que tiende a subir R.</p>`)}
  `;
}

// ── Moran y LISA ─────────────────────────────────────────────────────────────

const K_VECINOS = 8;

function analisisMoran() {
  const v = VARIABLES[estado.variable];
  const clave = `moran-${estado.variable}`;
  if (!estado.cache.pesos) estado.cache.pesos = G.pesosKnn(estado.arboles.map((a) => a.xy), K_VECINOS);
  if (!estado.cache[clave]) {
    const valores = estado.arboles.map((a) => Number(v.valor(a)) || 0);
    estado.cache[clave] = {
      global: G.moranGlobal(valores, estado.cache.pesos, 999),
      local: G.lisa(valores, estado.cache.pesos, 499),
    };
  }
  const { global: mg, local } = estado.cache[clave];
  const conteo = {};
  local.forEach((l) => { conteo[l.cuadrante] = (conteo[l.cuadrante] || 0) + 1; });

  // Primero los no significativos, para que los clústeres queden encima.
  const orden = estado.arboles.map((a, i) => i).sort((i, j) => (local[i].cuadrante === 'No significativo' ? -1 : 0) - (local[j].cuadrante === 'No significativo' ? -1 : 0));
  orden.forEach((i) => {
    const a = estado.arboles[i];
    const l = local[i];
    const ns = l.cuadrante === 'No significativo';
    L.circleMarker([a.lat, a.lng], { radius: ns ? 3 : 5.5, color: '#050d1a', weight: 1, fillColor: COLORES_LISA[l.cuadrante], fillOpacity: ns ? 0.7 : 0.95 })
      .bindPopup(popupArbol(a, `<br>LISA: <strong>${l.cuadrante}</strong> (p = ${fmtP(l.p)})`))
      .addTo(capaAnalisis);
  });
  pintarLeyenda(Object.entries(COLORES_LISA)
    .map(([k, c]) => `<span><i class="punto-leyenda" style="background:${c}"></i>${k} (${conteo[k] || 0})</span>`).join(''));

  const significativo = mg.p <= 0.05;
  let lectura;
  if (!significativo) lectura = `no muestra autocorrelación espacial significativa: los ${v.alto} se reparten como al azar.`;
  else if (mg.I > 0) lectura = `muestra <strong>autocorrelación positiva</strong>: los ${v.alto} tienden a estar cerca de otros iguales.`;
  else lectura = `muestra <strong>autocorrelación negativa</strong>: valores altos y bajos se alternan más de lo esperable.`;
  const hh = conteo['Alto-Alto'] || 0;

  return `
    <h2>Hotspots: Moran global y LISA</h2>
    <div class="control">
      <label for="variableMoran">Variable</label>
      <select id="variableMoran">${Object.entries(VARIABLES).map(([k, x]) => `<option value="${k}" ${k === estado.variable ? 'selected' : ''}>${x.etiqueta}</option>`).join('')}</select>
    </div>
    <div class="stats-row">
      ${tarjeta(fmt(mg.I, 3), 'I de Moran')}
      ${tarjeta(fmt(mg.esperado, 4), 'E[I] bajo azar')}
      ${tarjeta(fmt(mg.z, 2), 'z (permutaciones)')}
      ${tarjeta(fmtP(mg.p), `pseudo p (${mg.permutaciones} perm.)`)}
    </div>
    <p class="interpretacion">La variable <em>${esc(v.etiqueta)}</em> ${lectura}
      ${hh ? `LISA identifica <strong>${hh} árboles en clústeres Alto-Alto</strong> (en rojo): ahí conviene priorizar ${estado.variable === 'noSano' ? 'la inspección fitosanitaria y el manejo por sector' : 'la gestión de ejemplares de mayor porte'}.` : ''}
      Los puntos Alto-Bajo y Bajo-Alto son atípicos: árboles distintos a su entorno.</p>
    ${metodo(`<p>Vecindad: los ${K_VECINOS} árboles más cercanos, con pesos estandarizados por fila. Con z = x − x̄:</p>
      <p class="formula">I = Σᵢ zᵢ · (Σⱼ wᵢⱼ zⱼ) / Σᵢ zᵢ²</p>
      <p class="formula">Iᵢ = (zᵢ / m₂) · Σⱼ wᵢⱼ zⱼ,  m₂ = Σ zᵢ² / n</p>
      <p>La significancia se obtiene por permutaciones: ${mg.permutaciones} para el global y 499 condicionales (se fija el valor del árbol y se sortean sus vecinos) para cada LISA, con α = 0,05 y sin corrección por comparaciones múltiples.</p>`)}
  `;
}

// ── Equidad por unidad vecinal ───────────────────────────────────────────────

function analisisEquidad() {
  if (!estado.cache.equidad) {
    estado.cache.equidad = G.equidad(
      estado.uvs.map((u) => ({ nombre: u.nombre, poligono: u.poligono, poblacion: u.poblacion })),
      estado.arboles.map((a) => ({ xy: a.xy, noSano: a.estado_fitosanitario === 'No sano' })),
      { radio: 30, celda: 10 }
    );
  }
  const eq = estado.cache.equidad;
  const tasas = eq.filas.map((f) => f.porMilHab);
  const min = Math.min(...tasas);
  const max = Math.max(...tasas);
  const color = (v) => rgb(colorRampa(max > min ? (v - min) / (max - min) : 1));

  estado.uvs.forEach((u, i) => {
    const f = eq.filas[i];
    L.geoJSON(u.feature, { style: { color: '#050d1a', weight: 1, fillColor: color(f.porMilHab), fillOpacity: 0.7 } })
      .bindTooltip(`<strong>${esc(f.nombre)}</strong><br>${fmt(f.porMilHab, 2)} árboles por 1.000 hab.`, { sticky: true })
      .addTo(capaAnalisis);
  });
  puntosContexto();
  pintarLeyenda(`<span>Árboles por 1.000 habitantes</span>
    <div class="rampa" style="background:linear-gradient(90deg,${[0, 0.4, 0.7, 1].map((t) => rgb(colorRampa(t))).join(',')})"></div>
    <div class="rampa-ejes"><span>${fmt(min, 2)}</span><span>${fmt(max, 2)}</span></div>`);

  const porTasa = [...eq.filas].sort((a, b) => b.porMilHab - a.porMilHab);
  const mejor = porTasa[0];
  const peor = porTasa[porTasa.length - 1];
  const nivel = eq.gini < 0.2 ? 'baja' : eq.gini < 0.35 ? 'moderada' : 'alta';
  const totalCeldas = eq.filas.reduce((s, f) => s + f.areaHa, 0);
  const coberturaComunal = eq.filas.reduce((s, f) => s + f.cobertura * f.areaHa, 0) / totalCeldas;

  const tabla = document.getElementById('tablaEquidad');
  tabla.hidden = false;
  tabla.innerHTML = `
    <h2>Indicadores por unidad vecinal</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Unidad vecinal</th><th>Árboles</th><th>Población</th><th>Por 1.000 hab.</th><th>Por ha</th><th>% no sano</th><th>Cobertura a 30 m</th></tr></thead>
      <tbody>${porTasa.map((f) => `<tr>
        <td><i class="punto-leyenda" style="background:${color(f.porMilHab)}"></i>${esc(f.nombre)}</td>
        <td>${fmt(f.arboles)}</td><td>${fmt(f.poblacion)}</td><td>${fmt(f.porMilHab, 2)}</td>
        <td>${fmt(f.porHa, 2)}</td><td>${fmt(f.pctNoSano, 1)} %</td><td>${fmt(f.cobertura, 1)} %</td></tr>`).join('')}
      </tbody>
    </table></div>`;

  return `
    <h2>Equidad por unidad vecinal</h2>
    <div class="stats-row">
      ${tarjeta(fmt(eq.gini, 2), 'Gini de árboles por habitante')}
      ${tarjeta(`${fmt(eq.brecha, 1)}×`, 'Brecha entre la UV mejor y peor dotada')}
      ${tarjeta(`${fmt(coberturaComunal, 1)} %`, 'De la comuna con un árbol a menos de 30 m')}
    </div>
    <p class="interpretacion"><strong>${esc(mejor.nombre)}</strong> tiene ${fmt(mejor.porMilHab, 2)} árboles por 1.000 habitantes y
      <strong>${esc(peor.nombre)}</strong> ${fmt(peor.porMilHab, 2)}: una brecha de ${fmt(eq.brecha, 1)} veces.
      El Gini de ${fmt(eq.gini, 2)} indica una desigualdad <strong>${nivel}</strong> entre unidades vecinales.
      Las UV con menos árboles por habitante y menor cobertura son las primeras candidatas para un plan de plantación.</p>
    ${metodo(`<p>Por unidad vecinal se cuentan los árboles dentro del polígono y se calculan:</p>
      <ul>
        <li>Árboles por 1.000 habitantes y por hectárea.</li>
        <li>% de árboles no sanos.</li>
        <li>Cobertura: % de la superficie (grilla de 10 m) con un árbol a menos de 30 m, aproximación a la sombra disponible.</li>
      </ul>
      <p class="formula">Gini = Σᵢ Σⱼ |xᵢ − xⱼ| / (2 n² x̄)</p>
      <p>0 es un reparto igual entre UV y 1 la concentración total. Las bandas baja / moderada / alta (0,2 y 0,35) son orientativas.</p>`)}
  `;
}

// ── Orquestación ─────────────────────────────────────────────────────────────

const ANALISIS = { kernel: analisisKernel, vecino: analisisVecino, moran: analisisMoran, equidad: analisisEquidad };

function pintarLeyenda(html) {
  document.getElementById('leyenda').innerHTML = html;
}

function mostrar(nombre) {
  estado.analisis = nombre;
  document.querySelectorAll('[role=tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.analisis === nombre)));
  document.getElementById('panel').setAttribute('aria-labelledby', `tab-${nombre}`);
  document.getElementById('tablaEquidad').hidden = true;
  capaAnalisis.clearLayers();

  let html = ANALISIS[nombre]();
  if (estado.fuera > 0) {
    html += `<p class="nota">${fmt(estado.fuera)} árboles capturados fuera de Providencia no entran en el análisis.</p>`;
  }
  const panel = document.getElementById('panel');
  panel.innerHTML = html;

  panel.querySelector('#radioKernel')?.addEventListener('change', (e) => {
    estado.radioKernel = Number(e.target.value);
    mostrar('kernel');
  });
  panel.querySelector('#variableMoran')?.addEventListener('change', (e) => {
    estado.variable = e.target.value;
    mostrar('moran');
  });
}

async function init() {
  try {
    await cargarDatos();
  } catch (err) {
    document.getElementById('panel').innerHTML = '<div class="empty-state"><i class="fas fa-triangle-exclamation"></i>No se pudieron cargar los datos.</div>';
    mostrarToast('No se pudo cargar el catastro', 'error');
    return;
  }
  document.getElementById('avisoDemo').hidden = !estado.demo;
  initMapa();

  if (estado.arboles.length < 10) {
    document.getElementById('panel').innerHTML = '<div class="empty-state"><i class="fas fa-tree"></i>Se necesitan al menos 10 árboles catastrados en Providencia para el geoanálisis.</div>';
    return;
  }

  document.querySelectorAll('[role=tab]').forEach((t) => t.addEventListener('click', () => mostrar(t.dataset.analisis)));
  mostrar('kernel');
}

init();
