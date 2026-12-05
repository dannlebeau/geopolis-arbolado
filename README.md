# Geopolis · Catastro de Arbolado

Plataforma de captura y gestión para el servicio de Catastro de Arbolado Urbano de Geopolis Consultores.

**Demo en vivo:** [arbolado.geopolis.cl](https://arbolado.geopolis.cl/) (token de equipo: `Prueba01`)

## Qué es

- **Mapa público** (`index.html`): catastro visible por cualquiera, sin login. Mapa Leaflet + lista filtrable + exportación CSV.
- **Ficha por árbol** (`arbol.html?id=`): detalle público de cada ejemplar (equivalente a "Arbotag Vecino").
- **Captura en terreno** (`captura.html`): formulario para el equipo, protegido por sesión. Se registran los datos a mano (especie, altura, DAP, diagnóstico) y se sube la fotografía.
- **Geoanálisis** (`analisis.html`): densidad kernel, vecino más cercano (Clark-Evans), hotspots con Moran global y LISA, y equidad por unidad vecinal (árboles por 1.000 habitantes, cobertura a 30 m y Gini). Técnicas del curso *Geointeligencia y Analítica Espacial para Ciudades Latinoamericanas* (Universidad Complutense de Madrid, 2026). Ver [Geoanálisis](#geoanálisis).
- **Login de equipo** (`login.html`): un solo token compartido (`TEAM_TOKEN`) para censadores/administradores.

## Datos de demostración

Si la base está vacía al iniciar, el servidor carga **400 árboles ficticios** en Providencia (`public/data/arboles-demo.json`). Como Render borra la base en cada despliegue, la demo nunca queda vacía. Se marcan con `censador = "Demo"` y la interfaz lo avisa. Para desactivarlo: `DEMO_SEED=false`.

- Los árboles están sobre las veredas de calles reales de OpenStreetMap, con especies frecuentes del arbolado de Santiago y atributos verosímiles. El mal estado se concentra a propósito en un sector, para que el análisis de hotspots tenga algo que encontrar.
- Las **unidades vecinales son de demostración**: OSM no tiene las oficiales, así que son celdas de Voronoi recortadas al límite comunal (`public/data/providencia-uv.geojson`). Su población es ficticia, proporcional al área, y suma la del Censo 2017 (142.079).
- Para regenerarlos (necesita internet; semilla fija): `npm run generar-demo`.

## Geoanálisis

Los cálculos están en `public/assets/js/geoanalisis.js`: funciones puras, sin dependencias, que corren en el navegador y en Node. Usan una proyección equirectangular local en metros.

| Análisis | Qué responde | Método |
|---|---|---|
| Densidad kernel | Dónde se concentra el arbolado y dónde falta | Kernel cuártico en grilla de 25 m, radio configurable |
| Vecino más cercano | Si el arbolado está agrupado, al azar o disperso | Índice R de Clark-Evans con z y p (sin corrección de borde) |
| Hotspots | Dónde se agrupan los árboles no sanos (o los de mayor DAP o altura) | Moran global y LISA con 8 vecinos más cercanos y permutaciones (999 y 499) |
| Equidad por UV | Qué unidades vecinales tienen menos árboles por habitante | Árboles por 1.000 hab. y por ha, % no sano, cobertura a 30 m y Gini |

Solo entran los árboles dentro del límite de Providencia. Pruebas con casos de resultado conocido: `npm test`.

## Sobre el análisis con IA

El pipeline de visión computacional (`Arbocensus_expert_system`: SAM + Depth Anything + Grounding DINO + clasificador de especie) requiere Python/PyTorch y GPU con soporte CUDA, y no está conectado todavía. Cada árbol se guarda con `ia_estado = "pendiente"` — el campo ya existe en la base de datos para que, cuando el pipeline esté listo, un proceso pueda escribir sobre el mismo registro sin cambiar el esquema.

## Correr en local

```bash
cp .env.example .env   # editar TEAM_TOKEN
npm install
npm start               # http://localhost:4100
npm test                # pruebas del geoanálisis
```

## Stack

Express + `node:sqlite` (sin dependencias nativas) + `multer` para las fotos. Frontend estático (sin build), mismo lenguaje visual que geopolis.cl (Space Grotesk / Inter / JetBrains Mono, tema oscuro cian/verde).

## Desplegar en Render (demo)

`geopolis.cl` se sirve estático desde GitHub Pages, que no puede correr este backend — por eso esta app vive en su propio servicio Node en Render.

1. Entra a [render.com](https://render.com) e inicia sesión con tu cuenta de GitHub.
2. **New +** → **Blueprint** → selecciona el repo `dannlebeau/geopolis-arbolado`. Render detecta `render.yaml` automáticamente y propone el servicio `geopolis-arbolado`.
3. Antes de confirmar, define la variable de entorno `TEAM_TOKEN` (no tiene valor por defecto, queda como secreto tuyo — no se sube al repo).
4. Deploy. La primera vez tarda unos minutos; Render te da una URL del tipo `https://geopolis-arbolado.onrender.com` (o con un sufijo si ese nombre ya está tomado).

**Dominio propio:** el servicio está conectado a `arbolado.geopolis.cl` vía un CNAME en Cloudflare (el DNS de `geopolis.cl` vive ahí, no en NIC Chile, aunque el dominio esté registrado ahí) apuntando a `geopolis-arbolado.onrender.com`, con el registro en modo "DNS only" (nube gris, sin proxy) para que Render pueda verificar el dominio y emitir el certificado TLS.

**Limitaciones del tier gratis** (aceptables para una demo, no para datos reales):
- El servicio "duerme" tras ~15 min sin tráfico; la primera visita después de eso tarda 30-50s en responder.
- El disco no es persistente: cada redeploy (o reinicio) borra la base de datos y las fotos subidas. Para producción real, hay que sumar un disco persistente de pago o migrar a Postgres.
