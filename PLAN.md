# Plan: árboles de demostración y geoanálisis

Objetivo: que el catastro muestre ~400 árboles de demostración en Providencia, con su ficha completa, y una página de geoanálisis con las técnicas del curso *Geointeligencia y Analítica Espacial para Ciudades Latinoamericanas* (Universidad Complutense de Madrid, 2026).

Rama: `feat/geoanalisis-arbolado`.

## Decisiones

- **Zona:** Providencia. El límite comunal viene de OpenStreetMap. OSM no tiene las unidades vecinales, así que se generan **unidades vecinales de demostración** (celdas de Voronoi recortadas al límite) con población ficticia proporcional al área (total ≈ Censo 2017). Todo queda rotulado como demo.
- **Árboles:** ~400 puntos sobre las calles reales de OSM (vereda, a 6–8 m del eje), con semilla fija para que sean reproducibles. Atributos verosímiles con especies frecuentes de Santiago. El mal estado se concentra a propósito en un sector, para que los hotspots tengan algo que encontrar.
- **Carga:** semilla al iniciar. Si la base está vacía, el servidor carga los árboles demo (Render borra la base en cada despliegue). Se desactiva con `DEMO_SEED=false`.
- **Análisis:** en el navegador, sin dependencias nuevas, en un módulo de funciones puras (`public/assets/js/geoanalisis.js`) que también se prueba con `node --test`.

## Pasos

1. **Generador de datos** (`scripts/generar-demo.js`): descarga el límite y las calles de OSM y escribe `public/data/providencia-uv.geojson` y `public/data/arboles-demo.json`.
   *Prueba:* los archivos existen, hay ~400 árboles y todos caen dentro del límite y tienen una UV asignada.
2. **Semilla al iniciar** (`server/db.js`).
   *Prueba:* con la base vacía, `GET /api/arboles` devuelve ~400 árboles; si se reinicia, no se duplican.
3. **Módulo de geoanálisis** con:
   - densidad kernel (cuártico);
   - vecino más cercano (Clark-Evans);
   - Moran global y LISA con permutaciones;
   - equidad por UV (árboles por 1.000 habitantes, densidad, % no sano, cobertura a 30 m y Gini).
   *Prueba:* `npm test` con casos de resultado conocido:
   - una grilla regular da R > 1 (disperso);
   - un patrón agrupado da R < 1;
   - un patrón en bloques da I de Moran > 0;
   - un tablero de ajedrez da I < 0;
   - un reparto igual da Gini 0.
4. **Página `analisis.html`**: mapa más un panel con 4 pestañas (resultado, interpretación y método).
   *Prueba:* abrirla en el navegador, recorrer las pestañas sin errores de consola y revisar las capturas.
5. **Avisos de demo** en el mapa público, enlace "Geoanálisis" en la navegación, README y CHANGELOG (0.2.0).
   *Prueba:* recorrer mapa, ficha y análisis; probar con la base vacía y con `DEMO_SEED=false`.
6. Commit, push y PR.

## Estado

- [x] 1 · [x] 2 · [x] 3 · [x] 4 · [x] 5 · [x] 6 (2026-12-05)
- Ajuste: el primer foco de mal estado daba un hotspot débil (I = 0,08, 7 árboles Alto-Alto). Se amplió y ahora da I = 0,125 (z ≈ 5,5) con 16-17 Alto-Alto.
- Pendiente fuera de alcance: el catastro no tiene selector de tema Sistema / Claro / Oscuro (es solo oscuro desde antes).
