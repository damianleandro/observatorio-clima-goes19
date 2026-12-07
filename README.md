# Observatorio Meteorológico, Climático y Ambiental (GOES-19 + Open-Meteo)

Aplicación web abierta de **uso público no comercial**, científico y educativo para monitorear y predecir el **tiempo atmosférico** (1h a 7 días), el **estado climático** (balance hídrico de 30 días, sequía y anomalía térmica), el **estado ambiental** (calidad del aire AQI/PM2.5/PM10/O₃/NO₂/polvo, peligro de incendios, aerosoles, vegetación Pseudo-NDVI y criósfera) y las **24 bandas satelitales en vivo del satélite GOES-19** (Sector SSA — Cono Sur y ciudades del mundo).

## Acceso Web Público Abierto (GitHub Pages)

- **Aplicación web abierta:** https://damianleandro.github.io/observatorio-clima-goes19/

La interfaz web funciona **100 % abierta desde el navegador** (sin registro ni API Keys) conectándose directamente a las APIs abiertas de **Open-Meteo** y al CDN público de **NOAA STAR GOES-19**, además de ofrecer un **Modo Demo offline** y generación local de reportes descargables (HTML, PNG y JSON).

> **Aviso de uso público no comercial:** Esta aplicación y su despliegue público están destinados exclusivamente a fines públicos no comerciales, educativos, comunitarios y de investigación. Los datos meteorológicos, climáticos y de calidad del aire provistos por [Open-Meteo](https://open-meteo.com/) (ECMWF / GFS / CAMS) se distribuyen bajo licencia **CC BY 4.0 Non-Commercial** (uso no comercial); las imágenes GOES-19 provienen de [NOAA NESDIS STAR](https://www.star.nesdis.noaa.gov/goes/) (dominio público). Consulta el archivo [`LICENSE`](LICENSE) para más detalles.

## Estructura del proyecto

- `web/`: Frontend web híbrido (HTML/CSS/JS + SVG + HTML5 Canvas) compatible tanto con **GitHub Pages** (ejecución autónoma en navegador) como con el servidor FastAPI local.
- `app_web.py`: Servidor web FastAPI con caché en memoria para imágenes GOES-19, trabajos asíncronos y generación de reportes en disco.
- `predictor_clima_goes19.py`: Punto de entrada interactivo y por línea de comandos (CLI).
- `predictor_clima/config.py`: Catálogo de 24 productos GOES-19 (NOAA STAR), 11 regiones del Cono Sur con coordenadas + ROI SSA, horizontes de predicción y códigos WMO.
- `predictor_clima/satelite_goes19.py`: Descarga concurrente GOES-19, rastreo de archivo histórico NOAA, validación solar día/noche, filtrado de bordes cartográficos, flujo óptico y arqueología ambiental por bioma.
- `predictor_clima/modelos_numericos.py`: Cliente abierto (sin API Key) para pronósticos meteorológicos y balance de 30 días (Open-Meteo ECMWF/GFS), calidad del aire (CAMS), geocodificación de ciudades y modo `--demo` offline.
- `predictor_clima/motor_prediccion.py`: Motor de fusión satélite + modelo numérico, detección de frentes barométricos, alertas, balance hídrico ($P - ET_0$), índice de peligro de incendios y auditoría contra pronósticos previos.
- `predictor_clima/visualizacion.py`: Dashboard multipanel (PNG), mosaico satelital de 24 mapas (PNG) y reporte HTML autocontenido.
- `tests/test_predictor.py`: Pruebas unitarias y de integración.
- `Dockerfile`, `render.yaml`, `Procfile`: Configuración lista para desplegar el backend FastAPI en contenedores o plataformas PaaS.

## Instalación y ejecución local (Python / FastAPI / CLI)

```bash
pip install -r requirements.txt
```

### Interfaz Web con Servidor FastAPI
```bash
python3 app_web.py
```
Luego abrir `http://localhost:8000` en el navegador.

### Modo interactivo (consola)
```bash
python3 predictor_clima_goes19.py
```

### Modo línea de comandos (CLI)
```bash
# Predicción integral (satélite GOES-19 + modelos numéricos + clima + ambiente) para AMBA
python3 predictor_clima_goes19.py --region 2 --horizonte 4

# Buscar cualquier ciudad por nombre (pronóstico semanal rápido sin descargar 24 mapas)
python3 predictor_clima_goes19.py --ciudad "Córdoba" --horizonte 3 --sin-satelite

# Coordenadas personalizadas
python3 predictor_clima_goes19.py --lat -32.89 --lon -68.85 --nombre "Mendoza" --horizonte 4

# Prueba offline (modo demostración)
python3 predictor_clima_goes19.py --region 2 --horizonte 4 --demo
```

## Pruebas

```bash
python3 -m unittest discover -s tests -v
```

## Salidas generadas en modo servidor/CLI (`reportes_goes19/`)

- `dashboard_prediccion_<timestamp>.png`: Gráficos de temperatura, lluvia/CAPE, presión/ráfagas, AQI/PM2.5, balance hídrico 30 días y semáforo de riesgos.
- `goes19_ssa_24mapas_<timestamp>.png`: Mosaico de los 24 productos satelitales GOES-19.
- `reporte_climatico_<timestamp>.html`: Reporte interactivo autocontenido listo para abrir en el navegador.
- `prediccion_integral_<timestamp>.json`: Datos estructurados de toda la predicción.
- `historial_predicciones_clima.json`: Base histórica local para auditar precisión entre ejecuciones.

## Licencia y créditos

- **Código fuente:** Licencia [MIT](LICENSE).
- **Imágenes satelitales:** NOAA / NESDIS / STAR — GOES-19 Sector SSA (dominio público).
- **Datos numéricos meteorológicos, climáticos y de calidad del aire:** [Open-Meteo](https://open-meteo.com/) (ECMWF, GFS, ICON, CAMS), bajo licencia [CC BY 4.0 Non-Commercial](https://creativecommons.org/licenses/by/4.0/) únicamente para uso no comercial.
