# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo.

El formato sigue [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) y el proyecto usa [Versionado Semántico](https://semver.org/lang/es/).

## [0.2.0] - 2026-12-05

### Added

- Árboles de demostración: 400 árboles ficticios en Providencia, sobre calles reales de OpenStreetMap y con ficha completa. Se cargan al iniciar si la base está vacía y se desactivan con `DEMO_SEED=false`. Los genera `npm run generar-demo`.
- Unidades vecinales de demostración: celdas de Voronoi recortadas al límite comunal, con población ficticia que suma el Censo 2017.
- Página `analisis.html` de geoanálisis, con las técnicas del curso *Geointeligencia y Analítica Espacial para Ciudades Latinoamericanas* (UCM, 2026):
  - densidad kernel;
  - vecino más cercano (Clark-Evans);
  - hotspots con Moran global y LISA;
  - equidad por unidad vecinal (árboles por 1.000 habitantes, cobertura a 30 m y Gini).
  Cada análisis trae su mapa, su interpretación y su método.
- Módulo `public/assets/js/geoanalisis.js` sin dependencias, con pruebas en `npm test`.
- Enlace "Geoanálisis" en la navegación, y avisos de datos de demostración en el mapa y en la ficha.

## [0.1.1] - 2026-12-05

### Fixed

- El mapa del panel mostraba "API KEY REQUIRED" en cada tesela, porque CARTO ahora exige clave para sus mapas base. Se reemplaza por el mapa base gris oscuro de Esri con sus rótulos, que no pide clave.

[0.2.0]: https://github.com/dannlebeau/geopolis-arbolado/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/dannlebeau/geopolis-arbolado/releases/tag/v0.1.1
