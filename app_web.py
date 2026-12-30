#!/usr/bin/env python3
"""
Servidor Web FastAPI para el Predictor Meteorológico, Climático y Ambiental (GOES-19 + Open-Meteo).

Características clave:
- Ejecución asíncrona por trabajos (`POST /api/predecir-async` + `GET /api/trabajo/{job_id}`)
  con progreso paso a paso para evitar cualquier timeout 503 del proxy al analizar las 24 bandas GOES-19.
- Caché en memoria con TTL de 5 minutos y conexión HTTPS persistente (`allow_redirects=False`)
  para el visor satelital en vivo (`/api/satelite/imagen/{clave}`).
- Renderizado de gráficos 100% seguro para hilos (`matplotlib.figure.Figure`).

Ejecución:
    python3 app_web.py
"""

import asyncio
from datetime import datetime
import json
import os
from pathlib import Path
import threading
import time
from typing import Callable, Optional
import uuid

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import uvicorn

from predictor_clima.config import (
    ANALYSIS_RESOLUTION,
    HISTORY_FILE,
    HORIZONTES_TEMPORALES,
    OUTPUT_DIR,
    PRODUCTS,
    REGIONES_INTERES,
    RESOLUTION,
    detectar_region_ssa,
    latlon_a_bbox_ssa,
    latlon_a_norm_ssa,
    latlon_a_norm_ssa_raw,
)
from predictor_clima.modelos_numericos import (
    buscar_ciudad,
    generar_datos_demo,
    obtener_calidad_aire,
    obtener_pronostico_meteorologico,
)
from predictor_clima.motor_prediccion import (
    analizar_estado_climatico,
    ejecutar_prediccion_temporal_y_auditoria,
    predecir_estado_ambiental,
    predecir_tiempo,
    valorar_situacion_satelital,
)
from predictor_clima.satelite_goes19 import (
    analizar_arqueologia_ambiental_retrospectiva,
    analizar_multiespectral,
    descargar_bytes_noaa,
    descargar_todos_los_productos,
    recortar_roi,
)
from predictor_clima.visualizacion import (
    generar_dashboard_prediccion,
    generar_mosaico_24_mapas,
    generar_reporte_html,
)

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
REPORTES_DIR = BASE_DIR / OUTPUT_DIR
REPORTES_DIR.mkdir(parents=True, exist_ok=True)
WEB_DIR.mkdir(parents=True, exist_ok=True)

# Caché en memoria (TTL 5 min) para imágenes satelitales GOES-19 del visor en vivo
_SAT_IMAGE_CACHE: dict[str, tuple[float, bytes]] = {}
_SAT_CACHE_TTL_SEC = 300.0
_SAT_CACHE_LOCK = threading.Lock()

# Registro de trabajos asíncronos (evita timeouts HTTP en análisis pesados de 24 bandas)
_JOBS: dict[str, dict] = {}
_JOBS_LOCK = threading.Lock()

app = FastAPI(
    title="Predictor Meteorológico, Climático y Ambiental — GOES-19 + Open-Meteo",
    version="2.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SolicitudPrediccion(BaseModel):
    region_id: Optional[str] = Field(default=None, description="ID de región predefinida (1 a 11)")
    ciudad: Optional[str] = Field(default=None, description="Nombre de ciudad a geocodificar")
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    nombre: Optional[str] = Field(default=None)
    horizonte_id: str = Field(default="4", description="Horizonte 1 a 4")
    incluir_satelite: bool = Field(default=False, description="Descargar y analizar los 24 productos GOES-19")
    modo_demo: bool = Field(default=False, description="Usar datos sintetizados offline")
    generar_archivos: bool = Field(default=True, description="Guardar dashboard PNG, HTML y JSON")


def _construir_series_horarias_72h(meteo_raw: dict | None, idx_now: int) -> dict:
    """Extrae las próximas 72h horarias limpias para los gráficos interactivos del frontend."""
    if not meteo_raw:
        return {}
    hourly = meteo_raw.get("hourly", {})
    times = hourly.get("time", [])
    s72 = slice(idx_now, min(len(times), idx_now + 72))
    return {
        "time": times[s72],
        "temperature_2m": hourly.get("temperature_2m", [])[s72],
        "apparent_temperature": hourly.get("apparent_temperature", [])[s72],
        "precipitation": hourly.get("precipitation", [])[s72],
        "precipitation_probability": hourly.get("precipitation_probability", [])[s72],
        "pressure_msl": hourly.get("pressure_msl", [])[s72],
        "wind_speed_10m": hourly.get("wind_speed_10m", [])[s72],
        "wind_gusts_10m": hourly.get("wind_gusts_10m", [])[s72],
        "wind_direction_10m": hourly.get("wind_direction_10m", [])[s72],
        "cape": hourly.get("cape", [])[s72],
        "relative_humidity_2m": hourly.get("relative_humidity_2m", [])[s72],
        "uv_index": hourly.get("uv_index", [])[s72],
    }


def _ejecutar_prediccion_sync(
    req: SolicitudPrediccion,
    on_progress: Optional[Callable[[int, str], None]] = None,
) -> dict:
    def reportar(pct: int, msg: str):
        if on_progress:
            on_progress(pct, msg)

    reportar(5, "Resolviendo ubicación y proyección GOES-19...")

    # 1. Resolver ubicación
    if req.lat is not None and req.lon is not None:
        lat, lon = float(req.lat), float(req.lon)
        nombre_region = req.nombre or f"Punto ({lat:.2f}, {lon:.2f})"
        bbox_norm = latlon_a_bbox_ssa(lat, lon)
        region_detectada_id = detectar_region_ssa(lat, lon)
    elif req.ciudad:
        res_c = buscar_ciudad(req.ciudad, limite=1)
        if not res_c:
            raise HTTPException(status_code=404, detail=f"No se encontró la ciudad '{req.ciudad}'.")
        c = res_c[0]
        lat, lon = c["lat"], c["lon"]
        admin = f", {c['admin1']}" if c.get("admin1") else ""
        nombre_region = f"{c['nombre']}{admin} ({c['pais']})" if c.get("pais") else c["nombre"]
        bbox_norm = latlon_a_bbox_ssa(lat, lon)
        region_detectada_id = detectar_region_ssa(lat, lon)
    else:
        rid = str(req.region_id or "2")
        reg = REGIONES_INTERES.get(rid, REGIONES_INTERES["2"])
        nombre_region, bbox_norm, lat, lon = reg["nombre"], reg["bbox"], reg["lat"], reg["lon"]
        region_detectada_id = rid if rid in REGIONES_INTERES else "2"

    _, _, dentro_ssa = latlon_a_norm_ssa_raw(lat, lon)
    punto_ssa = latlon_a_norm_ssa(lat, lon)
    horizonte = HORIZONTES_TEMPORALES.get(str(req.horizonte_id), HORIZONTES_TEMPORALES["4"])

    # 2. Adquisición de datos
    imagenes_full: dict = {}
    imagenes_roi: dict = {}
    bbox_pixeles = (0, 0, 100, 100)

    if req.modo_demo:
        reportar(35, f"Generando escenario demo offline para {nombre_region}...")
        meteo_raw, aire_raw, metricas_sat = generar_datos_demo(
            lat=lat,
            lon=lon,
            dias_futuro=horizonte["dias_pronostico"],
            dias_pasados=horizonte["dias_pasados"],
        )
        usar_archivo_noaa = False
    else:
        reportar(18, f"Consultando Open-Meteo (ECMWF/GFS + 30d clima + CAMS aire) para {nombre_region}...")
        meteo_raw = obtener_pronostico_meteorologico(
            lat=lat,
            lon=lon,
            dias_futuro=horizonte["dias_pronostico"],
            dias_pasados=horizonte["dias_pasados"],
        )
        aire_raw = obtener_calidad_aire(
            lat=lat,
            lon=lon,
            dias_futuro=min(5, horizonte["dias_pronostico"]),
        )
        if req.incluir_satelite:
            reportar(42, "Descargando los 24 productos satelitales GOES-19 (NOAA STAR)...")
            imagenes_full = descargar_todos_los_productos(
                silencioso=True,
                resolucion=ANALYSIS_RESOLUTION,
            )
            for clave, img in imagenes_full.items():
                roi, coords = recortar_roi(img, bbox_norm)
                imagenes_roi[clave] = roi
                if clave == "01_GeoColor":
                    bbox_pixeles = coords
            reportar(62, f"Analizando {len(imagenes_full)}/24 bandas multiespectrales GOES-19...")
            metricas_sat = analizar_multiespectral(imagenes_roi, lat=lat, lon=lon)
            usar_archivo_noaa = len(imagenes_full) > 0
        else:
            metricas_sat = analizar_multiespectral({}, lat=lat, lon=lon)
            usar_archivo_noaa = False

        if not meteo_raw and not imagenes_full:
            raise HTTPException(
                status_code=503,
                detail="No se pudo conectar con Open-Meteo ni con NOAA STAR. Activa el Modo Demo para probar offline.",
            )

    # 3. Motor integrado de predicción
    reportar(72, "Fusionando pronóstico meteorológico, balance hídrico, AQI e histórico NOAA...")
    valoracion_sat = valorar_situacion_satelital(metricas_sat)
    prediccion_tiempo = predecir_tiempo(meteo_raw, metricas_sat, valoracion_sat, horizonte)
    estado_climatico = analizar_estado_climatico(meteo_raw, prediccion_tiempo, metricas_sat)
    estado_ambiental = predecir_estado_ambiental(aire_raw, prediccion_tiempo, estado_climatico, metricas_sat)
    prediccion_sat = ejecutar_prediccion_temporal_y_auditoria(
        nombre_region=nombre_region,
        bbox_norm=bbox_norm,
        lat=lat,
        lon=lon,
        horizonte=horizonte,
        metricas_sat=metricas_sat,
        prediccion_tiempo=prediccion_tiempo,
        img_b13_roi=imagenes_roi.get("21_Band13_CleanIR"),
        usar_archivo_noaa=usar_archivo_noaa,
        guardar_historial=not req.modo_demo,
        silencioso=True,
    )
    arqueologia = analizar_arqueologia_ambiental_retrospectiva(
        nombre_region=nombre_region,
        metricas=metricas_sat,
        serie_temporal=prediccion_sat["serie_temporal"],
    )

    # 4. Archivos descargables opcionales
    timestamp_str = datetime.now().strftime("%Y%m%d_%H%M%S")
    archivos_urls: dict[str, Optional[str]] = {
        "dashboard_png": None,
        "mosaico_goes19_png": None,
        "reporte_html": None,
        "prediccion_json": None,
    }

    if req.generar_archivos:
        reportar(88, "Generando dashboard gráfico, mosaico GOES-19 y reporte HTML...")
        ruta_dash = generar_dashboard_prediccion(
            nombre_region=nombre_region,
            lat=lat,
            lon=lon,
            meteo_raw=meteo_raw,
            prediccion_tiempo=prediccion_tiempo,
            estado_climatico=estado_climatico,
            estado_ambiental=estado_ambiental,
            timestamp_str=timestamp_str,
        )
        ruta_mos = None
        if imagenes_roi:
            ruta_mos = generar_mosaico_24_mapas(
                imagenes_full=imagenes_full,
                imagenes_roi=imagenes_roi,
                bbox_pixeles=bbox_pixeles,
                nombre_region=nombre_region,
                valoracion_sat=valoracion_sat,
                prediccion_sat=prediccion_sat,
                estado_ambiental=estado_ambiental,
                timestamp_str=timestamp_str,
            )
        ruta_html = generar_reporte_html(
            nombre_region=nombre_region,
            lat=lat,
            lon=lon,
            horizonte=horizonte,
            prediccion_tiempo=prediccion_tiempo,
            estado_climatico=estado_climatico,
            estado_ambiental=estado_ambiental,
            metricas_sat=metricas_sat,
            prediccion_sat=prediccion_sat,
            arqueologia=arqueologia,
            ruta_dashboard=ruta_dash,
            ruta_mosaico=ruta_mos,
            timestamp_str=timestamp_str,
        )
        if ruta_dash:
            archivos_urls["dashboard_png"] = f"/reportes/{os.path.basename(ruta_dash)}"
        if ruta_mos:
            archivos_urls["mosaico_goes19_png"] = f"/reportes/{os.path.basename(ruta_mos)}"
        if ruta_html:
            archivos_urls["reporte_html"] = f"/reportes/{os.path.basename(ruta_html)}"

    series_72h = _construir_series_horarias_72h(
        meteo_raw, prediccion_tiempo.get("idx_actual_horario", 0)
    )

    respuesta = {
        "generado_en": datetime.now().astimezone().isoformat(),
        "region": nombre_region,
        "coordenadas": {
            "lat": lat,
            "lon": lon,
            "bbox_ssa": list(bbox_norm),
            "punto_ssa": list(punto_ssa),
            "dentro_ssa": dentro_ssa,
            "region_detectada_id": region_detectada_id,
        },
        "horizonte": horizonte,
        "prediccion_tiempo": prediccion_tiempo,
        "series_horarias_72h": series_72h,
        "estado_climatico": estado_climatico,
        "estado_ambiental": estado_ambiental,
        "satelite_goes19": {
            "incluido": bool(req.incluir_satelite or req.modo_demo),
            "metricas": metricas_sat,
            "valoracion": valoracion_sat,
            "tendencia": {k: v for k, v in prediccion_sat.items() if k != "serie_temporal"},
            "arqueologia": arqueologia,
        },
        "archivos": archivos_urls,
    }

    if req.generar_archivos:
        ruta_json = REPORTES_DIR / f"prediccion_integral_{timestamp_str}.json"
        with open(ruta_json, "w", encoding="utf-8") as f:
            json.dump(respuesta, f, indent=2, ensure_ascii=False)
        respuesta["archivos"]["prediccion_json"] = f"/reportes/{ruta_json.name}"

    reportar(100, "Predicción completada.")
    return respuesta


def _limpiar_trabajos_antiguos():
    ahora = time.time()
    with _JOBS_LOCK:
        expirados = [jid for jid, info in _JOBS.items() if ahora - info.get("creado_ts", ahora) > 900]
        for jid in expirados:
            _JOBS.pop(jid, None)


def _ejecutar_trabajo_en_hilo(job_id: str, solicitud: SolicitudPrediccion):
    def _actualizar(pct: int, msg: str):
        with _JOBS_LOCK:
            if job_id in _JOBS:
                _JOBS[job_id]["progreso"] = pct
                _JOBS[job_id]["mensaje"] = msg

    try:
        resultado = _ejecutar_prediccion_sync(solicitud, on_progress=_actualizar)
        with _JOBS_LOCK:
            if job_id in _JOBS:
                _JOBS[job_id]["estado"] = "done"
                _JOBS[job_id]["progreso"] = 100
                _JOBS[job_id]["mensaje"] = "Predicción completada."
                _JOBS[job_id]["resultado"] = resultado
    except HTTPException as exc:
        with _JOBS_LOCK:
            if job_id in _JOBS:
                _JOBS[job_id]["estado"] = "error"
                _JOBS[job_id]["error"] = exc.detail
    except Exception as exc:
        with _JOBS_LOCK:
            if job_id in _JOBS:
                _JOBS[job_id]["estado"] = "error"
                _JOBS[job_id]["error"] = str(exc)


# ==============================================================================
# ENDPOINTS API
# ==============================================================================
@app.get("/api/config")
async def api_config():
    """Devuelve regiones del Cono Sur, horizontes temporales y catálogo de 24 productos GOES-19."""
    return {
        "regiones": REGIONES_INTERES,
        "horizontes": HORIZONTES_TEMPORALES,
        "productos_satelite": [
            {
                "clave": k,
                "titulo": v["titulo"],
                "url_proxy": f"/api/satelite/imagen/{k}",
                "url_noaa": v["url"],
                "url_noaa_med": v["url"].replace(f"/{RESOLUTION}.jpg", f"/{ANALYSIS_RESOLUTION}.jpg"),
            }
            for k, v in sorted(PRODUCTS.items())
        ],
    }


@app.get("/api/buscar-ciudad")
async def api_buscar_ciudad(q: str = Query(..., min_length=2, max_length=80)):
    """Busca ciudades vía Open-Meteo Geocoding."""
    resultados = await asyncio.to_thread(buscar_ciudad, q, 6)
    return {"resultados": resultados}


@app.post("/api/predecir")
async def api_predecir(solicitud: SolicitudPrediccion):
    """Ejecuta el motor de predicción de forma directa."""
    return await asyncio.to_thread(_ejecutar_prediccion_sync, solicitud, None)


@app.post("/api/predecir-async")
async def api_predecir_async(solicitud: SolicitudPrediccion):
    """
    Inicia una predicción en segundo plano y devuelve un `job_id` inmediato (<20ms)
    para consultar progreso en `/api/trabajo/{job_id}` sin riesgo de timeout HTTP 503.
    """
    _limpiar_trabajos_antiguos()
    job_id = uuid.uuid4().hex[:12]
    with _JOBS_LOCK:
        _JOBS[job_id] = {
            "job_id": job_id,
            "estado": "running",
            "progreso": 2,
            "mensaje": "Iniciando motor de predicción...",
            "creado_ts": time.time(),
            "resultado": None,
            "error": None,
        }

    hilo = threading.Thread(
        target=_ejecutar_trabajo_en_hilo,
        args=(job_id, solicitud),
        daemon=True,
    )
    hilo.start()
    return {"job_id": job_id, "estado": "running"}


@app.get("/api/trabajo/{job_id}")
async def api_trabajo(job_id: str):
    """Consulta el estado, porcentaje de progreso y resultado de un trabajo asíncrono."""
    with _JOBS_LOCK:
        info = _JOBS.get(job_id)
        if not info:
            raise HTTPException(status_code=404, detail="Trabajo no encontrado o expirado.")
        return {
            "job_id": info["job_id"],
            "estado": info["estado"],
            "progreso": info["progreso"],
            "mensaje": info["mensaje"],
            "resultado": info["resultado"] if info["estado"] == "done" else None,
            "error": info["error"],
        }


@app.get("/api/satelite/imagen/{clave}")
async def api_satelite_imagen(clave: str):
    """
    Proxy rápido con caché en memoria (5 min) y `allow_redirects=False` hacia
    los 24 productos en vivo GOES-19 de NOAA STAR.
    """
    if clave not in PRODUCTS:
        raise HTTPException(status_code=404, detail="Producto satelital no encontrado.")

    ahora = time.time()
    with _SAT_CACHE_LOCK:
        cached = _SAT_IMAGE_CACHE.get(clave)
        if cached and (ahora - cached[0]) < _SAT_CACHE_TTL_SEC:
            return Response(
                content=cached[1],
                media_type="image/jpeg",
                headers={"Cache-Control": "public, max-age=300", "X-Cache": "HIT"},
            )

    url_hd = PRODUCTS[clave]["url"]
    url_med = url_hd.replace(f"/{RESOLUTION}.jpg", f"/{ANALYSIS_RESOLUTION}.jpg")

    def _descargar() -> bytes | None:
        data = descargar_bytes_noaa(url_hd, timeout=10)
        if data is None:
            data = descargar_bytes_noaa(url_med, timeout=8)
        return data

    contenido = await asyncio.to_thread(_descargar)
    if contenido is None:
        raise HTTPException(
            status_code=502,
            detail=f"NOAA STAR no devolvió imagen para '{PRODUCTS[clave]['titulo']}'.",
        )

    with _SAT_CACHE_LOCK:
        _SAT_IMAGE_CACHE[clave] = (ahora, contenido)

    return Response(
        content=contenido,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=300", "X-Cache": "MISS"},
    )


@app.get("/api/historial")
async def api_historial():
    """Devuelve el historial local de ejecuciones y auditoría de pronósticos."""
    if not os.path.exists(HISTORY_FILE):
        return {"regiones": {}}
    try:
        with open(HISTORY_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return {"regiones": data}
    except Exception:
        return {"regiones": {}}


@app.get("/api/reportes-lista")
async def api_reportes_lista():
    """Lista los últimos reportes generados en `reportes_goes19/`."""
    archivos = []
    if REPORTES_DIR.exists():
        for p in sorted(REPORTES_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
            if p.is_file() and p.suffix.lower() in (".png", ".html", ".json"):
                if p.name == os.path.basename(HISTORY_FILE):
                    continue
                archivos.append(
                    {
                        "nombre": p.name,
                        "tipo": p.suffix.lower().lstrip("."),
                        "tamano_kb": round(p.stat().st_size / 1024.0, 1),
                        "modificado": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                        "url": f"/reportes/{p.name}",
                    }
                )
    return {"archivos": archivos[:24]}


# Archivos estáticos (reportes generados y frontend)
app.mount("/reportes", StaticFiles(directory=str(REPORTES_DIR)), name="reportes")
app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")


@app.get("/styles.css")
async def styles_css():
    """Sirve la hoja de estilos principal con ruta relativa."""
    css_path = WEB_DIR / "styles.css"
    if not css_path.exists():
        raise HTTPException(status_code=404, detail="styles.css no encontrado")
    return FileResponse(str(css_path), media_type="text/css")


@app.get("/app.js")
async def app_js():
    """Sirve el script principal con ruta relativa."""
    js_path = WEB_DIR / "app.js"
    if not js_path.exists():
        raise HTTPException(status_code=404, detail="app.js no encontrado")
    return FileResponse(str(js_path), media_type="application/javascript")


@app.get("/inteligencia.js")
async def inteligencia_js():
    """Sirve el módulo de lenguaje común, nuevas fuentes y síntesis interrelacionada."""
    js_path = WEB_DIR / "inteligencia.js"
    if not js_path.exists():
        raise HTTPException(status_code=404, detail="inteligencia.js no encontrado")
    return FileResponse(str(js_path), media_type="application/javascript")


@app.get("/experiencia.js")
async def experiencia_js():
    """Sirve el módulo de histórico comparativo, Luna, horóscopo lunar, cámaras en vivo y formación."""
    js_path = WEB_DIR / "experiencia.js"
    if not js_path.exists():
        raise HTTPException(status_code=404, detail="experiencia.js no encontrado")
    return FileResponse(str(js_path), media_type="application/javascript")


@app.get("/edicion_diaria.json")
async def edicion_diaria_json():
    """Sirve la última edición redactada automáticamente por los agentes especialistas."""
    p = WEB_DIR / "edicion_diaria.json"
    if not p.exists():
        raise HTTPException(status_code=404, detail="edicion_diaria.json no encontrado")
    return FileResponse(str(p), media_type="application/json")


@app.get("/manifest.webmanifest")
async def manifest_webmanifest():
    """Sirve el manifiesto PWA."""
    p = WEB_DIR / "manifest.webmanifest"
    if not p.exists():
        raise HTTPException(status_code=404, detail="manifest.webmanifest no encontrado")
    return FileResponse(str(p), media_type="application/manifest+json")


@app.get("/sw.js")
async def service_worker():
    """Sirve el Service Worker PWA."""
    p = WEB_DIR / "sw.js"
    if not p.exists():
        raise HTTPException(status_code=404, detail="sw.js no encontrado")
    return FileResponse(str(p), media_type="application/javascript")


@app.get("/icon.svg")
async def icon_svg():
    """Sirve el icono vectorial PWA."""
    p = WEB_DIR / "icon.svg"
    if not p.exists():
        raise HTTPException(status_code=404, detail="icon.svg no encontrado")
    return FileResponse(str(p), media_type="image/svg+xml")


@app.get("/")
async def index():
    """Sirve la aplicación web principal."""
    index_path = WEB_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend no encontrado en /web/index.html")
    return FileResponse(str(index_path))


if __name__ == "__main__":
    puerto = int(os.environ.get("PORT", 8000))
    print(f"Iniciando Observatorio Climático y Ambiental GOES-19 en puerto {puerto}...")
    uvicorn.run("app_web:app", host="0.0.0.0", port=puerto, reload=False)
