"""
Módulo satelital GOES-19 (NOAA STAR - Sector SSA):
Descarga concurrente de los 24 productos satelitales, rastreo de archivo histórico
en NOAA, procesamiento multiespectral (con control solar día/noche), cinemática
nubosa (flujo óptico) y arqueología ambiental retrospectiva por bioma.
"""

import io
import math
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

import numpy as np
import requests
from requests.adapters import HTTPAdapter
from PIL import Image

from .config import ANALYSIS_RESOLUTION, BASE_URL, PRODUCTS, RESOLUTION

_NOAA_HEADERS = {"User-Agent": "Mozilla/5.0 (GOES19-Weather-Climate-Predictor/5.2)"}


def _crear_sesion_noaa() -> requests.Session:
    """Crea una sesión HTTP con pool de conexiones persistentes hacia NOAA STAR."""
    sesion = requests.Session()
    adaptador = HTTPAdapter(pool_connections=16, pool_maxsize=16)
    sesion.mount("https://", adaptador)
    sesion.headers.update(_NOAA_HEADERS)
    return sesion


_SESION_NOAA = _crear_sesion_noaa()


# ==============================================================================
# UTILIDADES GEOMÉTRICAS, SOLARES Y DE IMAGEN
# ==============================================================================
def calcular_elevacion_solar(lat: float, lon: float, dt_utc: datetime | None = None) -> float:
    """
    Calcula el ángulo aproximado de elevación solar (en grados) para (lat, lon) en UTC.
    Permite validar si las bandas visibles (B01, B02, B03, B05 / Pseudo-NDVI) tienen
    iluminación solar suficiente (> 8°) antes de interpretar reflectancias superficiales.
    """
    if dt_utc is None:
        dt_utc = datetime.now(timezone.utc)
    elif dt_utc.tzinfo is None:
        dt_utc = dt_utc.replace(tzinfo=timezone.utc)
    else:
        dt_utc = dt_utc.astimezone(timezone.utc)

    dia_anio = dt_utc.timetuple().tm_yday
    hora_utc = dt_utc.hour + dt_utc.minute / 60.0 + dt_utc.second / 3600.0

    # Declinación solar aproximada (en radianes)
    decl = math.radians(23.44) * math.sin(math.radians((360.0 / 365.0) * (dia_anio - 81)))
    # Hora solar local aproximada y ángulo horario
    hora_solar = hora_utc + lon / 15.0
    angulo_horario = math.radians(15.0 * (hora_solar - 12.0))
    lat_rad = math.radians(lat)

    sin_elev = (
        math.sin(lat_rad) * math.sin(decl)
        + math.cos(lat_rad) * math.cos(decl) * math.cos(angulo_horario)
    )
    sin_elev = max(-1.0, min(1.0, sin_elev))
    return round(math.degrees(math.asin(sin_elev)), 2)


def recortar_roi(
    imagen: np.ndarray,
    bbox_norm: tuple[float, float, float, float],
) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """Recorta una matriz de imagen usando coordenadas normalizadas (x1, y1, x2, y2)."""
    alto, ancho = imagen.shape[:2]
    x1 = max(0, min(ancho - 1, int(bbox_norm[0] * ancho)))
    y1 = max(0, min(alto - 1, int(bbox_norm[1] * alto)))
    x2 = max(x1 + 1, min(ancho, int(bbox_norm[2] * ancho)))
    y2 = max(y1 + 1, min(alto, int(bbox_norm[3] * alto)))
    return imagen[y1:y2, x1:x2], (x1, y1, x2, y2)


def rgb_a_hsv_numpy(imagen_rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Convierte una imagen RGB (uint8) a canales HSV en escala estándar (H: 0-179, S: 0-255, V: 0-255)."""
    rgb = imagen_rgb.astype(np.float32) / 255.0
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]

    cmax = np.max(rgb, axis=2)
    cmin = np.min(rgb, axis=2)
    delta = cmax - cmin

    h = np.zeros_like(cmax)
    mask = delta > 1e-5

    idx_r = mask & (cmax == r)
    idx_g = mask & (cmax == g)
    idx_b = mask & (cmax == b)

    h[idx_r] = 60.0 * (((g[idx_r] - b[idx_r]) / delta[idx_r]) % 6.0)
    h[idx_g] = 60.0 * (((b[idx_g] - r[idx_g]) / delta[idx_g]) + 2.0)
    h[idx_b] = 60.0 * (((r[idx_b] - g[idx_b]) / delta[idx_b]) + 4.0)

    h_cv = (h / 2.0).astype(np.uint8)
    s_norm = np.divide(delta, cmax, out=np.zeros_like(cmax), where=cmax > 1e-5)
    s_cv = (s_norm * 255.0).astype(np.uint8)
    v_cv = (cmax * 255.0).astype(np.uint8)
    return h_cv, s_cv, v_cv


def contar_nucleos_conectados(mascara_binaria: np.ndarray, min_pixeles: int = 12) -> int:
    """Cuenta componentes conectados en una máscara booleana usando BFS en NumPy puro."""
    bin_sub = mascara_binaria[::2, ::2]
    visitado = np.zeros_like(bin_sub, dtype=bool)
    filas, cols = bin_sub.shape
    nucleos = 0
    min_sub = max(2, min_pixeles // 4)

    ys, xs = np.where(bin_sub)
    for y0, x0 in zip(ys, xs):
        if visitado[y0, x0]:
            continue
        cola = [(y0, x0)]
        visitado[y0, x0] = True
        tamano = 0
        while cola:
            cy, cx = cola.pop()
            tamano += 1
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < filas and 0 <= nx < cols:
                        if bin_sub[ny, nx] and not visitado[ny, nx]:
                            visitado[ny, nx] = True
                            cola.append((ny, nx))
        if tamano >= min_sub:
            nucleos += 1
    return nucleos


# ==============================================================================
# DESCARGA DE PRODUCTOS GOES-19 Y ARCHIVO HISTÓRICO NOAA STAR
# ==============================================================================
def descargar_bytes_noaa(url: str, timeout: int = 10) -> bytes | None:
    """
    Descarga bytes de una imagen NOAA STAR con allow_redirects=False para evitar
    el bug de redirección 301->http:// (puerto 80) que cuelga las peticiones ante archivos faltantes.
    """
    try:
        resp = _SESION_NOAA.get(url, timeout=timeout, allow_redirects=False)
        if resp.status_code != 200 or not resp.content:
            return None
        return resp.content
    except Exception:
        return None


def descargar_imagen_url(url: str, timeout: int = 10) -> np.ndarray | None:
    """Descarga una imagen desde NOAA STAR, recorta el banner inferior y devuelve un array RGB."""
    contenido = descargar_bytes_noaa(url, timeout=timeout)
    if contenido is None:
        return None
    try:
        img_pil = Image.open(io.BytesIO(contenido)).convert("RGB")
        img_np = np.array(img_pil)
        alto = img_np.shape[0]
        return img_np[: int(alto * 0.962), :, :]
    except Exception:
        return None


def descargar_todos_los_productos(
    silencioso: bool = False,
    resolucion: str = RESOLUTION,
) -> dict[str, np.ndarray]:
    """Descarga simultáneamente los 24 productos satelitales actuales usando hilos y pool HTTPS."""
    imagenes: dict[str, np.ndarray] = {}
    total = len(PRODUCTS)
    if not silencioso:
        print(f"\nConectando con NOAA STAR (GOES-19 / Sector SSA - {resolucion})...")
        print(f"Descargando {total} productos satelitales en paralelo...")

    def _descargar_producto(url_base: str) -> np.ndarray | None:
        url_obj = url_base.replace(f"/{RESOLUTION}.jpg", f"/{resolucion}.jpg")
        img = descargar_imagen_url(url_obj, timeout=10)
        if img is None and resolucion != RESOLUTION:
            img = descargar_imagen_url(url_base, timeout=10)
        return img

    with ThreadPoolExecutor(max_workers=12) as executor:
        futuros = {
            executor.submit(_descargar_producto, info["url"]): clave
            for clave, info in PRODUCTS.items()
        }
        completados = 0
        for futuro in as_completed(futuros):
            clave = futuros[futuro]
            completados += 1
            res = futuro.result()
            if res is not None:
                imagenes[clave] = res
                if not silencioso:
                    print(f"  [{completados:02d}/{total:02d}] {PRODUCTS[clave]['titulo']:<32} -> OK")
            else:
                if not silencioso:
                    print(f"  [{completados:02d}/{total:02d}] {PRODUCTS[clave]['titulo']:<32} -> No disponible")

    return imagenes


def rastrear_archivo_historico_noaa(
    ventana_horas: int,
    bbox_norm: tuple[float, float, float, float],
    lat: float = -34.6,
    lon: float = -58.4,
    silencioso: bool = False,
) -> list[dict]:
    """
    Consulta el índice histórico en NOAA STAR para Banda 13 (IR), GeoColor y bandas
    ecológicas dentro de la ventana temporal solicitada, con descargas rápidas sin cuelgues.
    """
    if not silencioso:
        print(f"\nRastreando archivo histórico en NOAA STAR (últimas {ventana_horas} horas)...")
    url_indice_b13 = f"{BASE_URL}/13/"
    muestras_historicas: list[dict] = []

    try:
        resp = _SESION_NOAA.get(url_indice_b13, timeout=10, allow_redirects=False)
        if resp.status_code != 200:
            return []

        patron = re.compile(rf"(\d{{11}})_GOES19-ABI-ssa-13-{ANALYSIS_RESOLUTION}\.jpg")
        timestamps_encontrados = sorted(set(patron.findall(resp.text)))
        if not timestamps_encontrados:
            if not silencioso:
                print("  [!] No se pudo listar el directorio histórico de NOAA; se usará base local.")
            return []

        ahora_utc = datetime.now(timezone.utc)
        limite_utc = ahora_utc - timedelta(hours=ventana_horas)

        candidatos = []
        for ts_str in timestamps_encontrados:
            try:
                dt_utc = datetime.strptime(ts_str, "%Y%j%H%M").replace(tzinfo=timezone.utc)
                if dt_utc >= limite_utc:
                    candidatos.append((ts_str, dt_utc))
            except ValueError:
                continue

        if len(candidatos) < 2:
            if not silencioso:
                print(f"  [!] Solo hay {len(candidatos)} captura(s) históricas en las últimas {ventana_horas}h.")
            return []

        num_muestras = min(4, len(candidatos))
        indices = np.linspace(0, len(candidatos) - 2, num_muestras, dtype=int)
        seleccionados = [candidatos[i] for i in sorted(set(indices))]

        if not silencioso:
            print(
                f"  -> Encontradas {len(candidatos)} capturas en NOAA. "
                f"Analizando {len(seleccionados)} puntos históricos clave..."
            )

        def procesar_muestra_historica(ts_str: str, dt_utc: datetime) -> dict | None:
            es_dia = calcular_elevacion_solar(lat, lon, dt_utc) >= 8.0
            urls = {
                "b13": f"{BASE_URL}/13/{ts_str}_GOES19-ABI-ssa-13-{ANALYSIS_RESOLUTION}.jpg",
                "geo": f"{BASE_URL}/GEOCOLOR/{ts_str}_GOES19-ABI-ssa-GEOCOLOR-{ANALYSIS_RESOLUTION}.jpg",
            }
            if es_dia:
                urls["b02"] = f"{BASE_URL}/02/{ts_str}_GOES19-ABI-ssa-02-{ANALYSIS_RESOLUTION}.jpg"
                urls["b03"] = f"{BASE_URL}/03/{ts_str}_GOES19-ABI-ssa-03-{ANALYSIS_RESOLUTION}.jpg"
                urls["b05"] = f"{BASE_URL}/05/{ts_str}_GOES19-ABI-ssa-05-{ANALYSIS_RESOLUTION}.jpg"

            imgs_t = {}
            with ThreadPoolExecutor(max_workers=len(urls)) as sub_ex:
                futs = {sub_ex.submit(descargar_imagen_url, u, 6): k for k, u in urls.items()}
                for f in as_completed(futs):
                    imgs_t[futs[f]] = f.result()

            img_b13 = imgs_t.get("b13")
            if img_b13 is None:
                return None

            roi_b13, _ = recortar_roi(img_b13, bbox_norm)
            h, s, v = rgb_a_hsv_numpy(roi_b13)
            topes_frios = float(np.mean((s > 110) & (v > 90) & (h >= 85) & (h <= 165)) * 100)
            topes_extremos = float(np.mean((s > 130) & (v > 120) & ((h >= 125) | (h <= 15))) * 100)

            nubosidad = 0.0
            img_geo = imgs_t.get("geo")
            if img_geo is not None:
                roi_geo, _ = recortar_roi(img_geo, bbox_norm)
                lum = (
                    0.299 * roi_geo[:, :, 0].astype(np.float32)
                    + 0.587 * roi_geo[:, :, 1].astype(np.float32)
                    + 0.114 * roi_geo[:, :, 2].astype(np.float32)
                )
                nubosidad = float(np.mean(lum > (155.0 if es_dia else 115.0)) * 100)

            ndvi_hist = None
            nieve_hist = None
            img_b02, img_b03, img_b05 = imgs_t.get("b02"), imgs_t.get("b03"), imgs_t.get("b05")
            if es_dia and img_b02 is not None and img_b03 is not None:
                roi_b02, _ = recortar_roi(img_b02, bbox_norm)
                roi_b03, _ = recortar_roi(img_b03, bbox_norm)
                b02_f = roi_b02.astype(np.float32)
                b03_f = roi_b03.astype(np.float32)
                sin_borde = (np.ptp(b02_f, axis=2) < 25.0) & (np.ptp(b03_f, axis=2) < 25.0)
                red = np.mean(b02_f, axis=2)
                nir = np.mean(b03_f, axis=2)
                mask_suelo = sin_borde & (red < 155) & (nir > 35)
                if np.any(mask_suelo):
                    ndvi_vals = (nir[mask_suelo] - red[mask_suelo]) / (
                        nir[mask_suelo] + red[mask_suelo] + 1e-5
                    )
                    ndvi_hist = round(float(np.clip(np.mean(ndvi_vals), -1.0, 1.0)), 3)

            if es_dia and img_b02 is not None and img_b05 is not None:
                roi_b02, _ = recortar_roi(img_b02, bbox_norm)
                roi_b05, _ = recortar_roi(img_b05, bbox_norm)
                b02_f = roi_b02.astype(np.float32)
                b05_f = roi_b05.astype(np.float32)
                sin_borde = (np.ptp(b02_f, axis=2) < 25.0) & (np.ptp(b05_f, axis=2) < 25.0)
                b02_m = np.mean(b02_f, axis=2)
                b05_m = np.mean(b05_f, axis=2)
                nieve_hist = round(float(np.mean(sin_borde & (b02_m > 140.0) & (b05_m < 75.0)) * 100), 2)

            indice_est = min(100.0, round(topes_extremos * 3.2 + topes_frios * 0.8 + nubosidad * 0.25, 1))
            dt_local = dt_utc.astimezone()

            return {
                "timestamp": dt_local.isoformat(),
                "origen": "NOAA_ARCHIVE",
                "indice_severidad": indice_est,
                "metricas": {
                    "cobertura_nubosa_pct": round(nubosidad, 2),
                    "topes_frios_b13_pct": round(topes_frios, 2),
                    "topes_extremos_b13_pct": round(topes_extremos, 2),
                    "pseudo_ndvi_medio": ndvi_hist,
                    "nieve_hielo_pct": nieve_hist,
                    "celdas_electricas": 0,
                },
            }

        with ThreadPoolExecutor(max_workers=4) as ex:
            tareas = [ex.submit(procesar_muestra_historica, ts, dt) for ts, dt in seleccionados]
            for t in as_completed(tareas):
                dato = t.result()
                if dato is not None:
                    muestras_historicas.append(dato)

        muestras_historicas.sort(key=lambda x: x["timestamp"])
        if not silencioso:
            print(f"  -> Serie histórica reconstruida ({len(muestras_historicas)} puntos temporales).")
        return muestras_historicas

    except Exception as e:
        if not silencioso:
            print(f"  [!] No se pudo acceder al archivo histórico web ({e}). Se usará base local.")
        return []


# ==============================================================================
# ANÁLISIS MULTIESPECTRAL (CON VALIDACIÓN SOLAR DÍA / NOCHE)
# ==============================================================================
def analizar_multiespectral(
    imagenes_roi: dict[str, np.ndarray],
    lat: float = -34.6,
    lon: float = -58.4,
    dt_utc: datetime | None = None,
) -> dict:
    """Extrae indicadores meteorológicos y ecológicos cuantitativos del recorte GOES-19."""
    elev_solar = calcular_elevacion_solar(lat, lon, dt_utc)
    es_dia = elev_solar >= 8.0

    metricas: dict = {
        "elevacion_solar_deg": elev_solar,
        "iluminacion_diurna": es_dia,
        "productos_disponibles": len(imagenes_roi),
    }

    if not imagenes_roi:
        return metricas

    # 1. GeoColor (Nubosidad densa)
    if "01_GeoColor" in imagenes_roi:
        geo = imagenes_roi["01_GeoColor"].astype(np.float32)
        luminancia = 0.299 * geo[:, :, 0] + 0.587 * geo[:, :, 1] + 0.114 * geo[:, :, 2]
        umbral_nube = 155.0 if es_dia else 115.0
        metricas["cobertura_nubosa_pct"] = round(float(np.mean(luminancia > umbral_nube) * 100), 2)

    # 2. GLM Rayos
    if "02_GLM_Lightning" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["02_GLM_Lightning"])
        mascara_rayos = (s > 165) & (v > 175) & ((h <= 32) | (h >= 138))
        metricas["area_rayos_pct"] = round(float(np.mean(mascara_rayos) * 100), 3)
        metricas["celdas_electricas"] = contar_nucleos_conectados(mascara_rayos, min_pixeles=10)

    # 3. AirMass RGB
    if "03_AirMass" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["03_AirMass"])
        aire_seco = (s > 125) & (v > 95) & ((h <= 14) | (h >= 165))
        aire_humedo = (s > 95) & (v > 95) & (h >= 38) & (h <= 85)
        metricas["aire_seco_pct"] = round(float(np.mean(aire_seco) * 100), 2)
        metricas["aire_humedo_pct"] = round(float(np.mean(aire_humedo) * 100), 2)

    # 4. Sandwich RGB
    if "04_Sandwich" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["04_Sandwich"])
        conveccion_profunda = (s > 140) & (v > 140) & ((h <= 25) | (h >= 135))
        metricas["conveccion_sandwich_pct"] = round(float(np.mean(conveccion_profunda) * 100), 2)

    # 5. GLM Energía de Rayos (ENERGY)
    if "05_GLM_Energy" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["05_GLM_Energy"])
        energia_activa = (s > 155) & (v > 165) & ((h <= 38) | (h >= 135))
        metricas["energia_rayos_glm_pct"] = round(float(np.mean(energia_activa) * 100), 3)

    # 6. Fire Temperature RGB (válido día y noche - infrarrojo)
    if "07_FireTemp" in imagenes_roi:
        r = imagenes_roi["07_FireTemp"][:, :, 0].astype(np.float32)
        g = imagenes_roi["07_FireTemp"][:, :, 1].astype(np.float32)
        b = imagenes_roi["07_FireTemp"][:, :, 2].astype(np.float32)
        focos_calor = (r > 210) & (g > 110) & (b < 90)
        metricas["focos_calor_pct"] = round(float(np.mean(focos_calor) * 100), 3)
        metricas["nucleos_calor"] = contar_nucleos_conectados(focos_calor, min_pixeles=6)

    # 7. Dust RGB (válido día y noche - bandas IR 11, 13, 15)
    if "08_Dust" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["08_Dust"])
        polvo_mask = (s > 140) & (v > 130) & (h >= 135) & (h <= 168)
        metricas["polvo_ceniza_pct"] = round(float(np.mean(polvo_mask) * 100), 2)

    # 8. Banda 08 Vapor de Agua Alto (6.2 µm)
    if "16_Band08_UpperWV" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["16_Band08_UpperWV"])
        humedad_alta = (s > 100) & (v > 110) & (h >= 75) & (h <= 145)
        metricas["humedad_altura_b08_pct"] = round(float(np.mean(humedad_alta) * 100), 2)

    # 9. Banda 13 IR Limpio (10.3 µm)
    if "21_Band13_CleanIR" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["21_Band13_CleanIR"])
        topes_frios = (s > 110) & (v > 90) & (h >= 85) & (h <= 165)
        topes_extremos = (s > 130) & (v > 120) & ((h >= 125) | (h <= 15))
        metricas["topes_frios_b13_pct"] = round(float(np.mean(topes_frios) * 100), 2)
        metricas["topes_extremos_b13_pct"] = round(float(np.mean(topes_extremos) * 100), 2)

    # 10. Módulo Ecológico Diurno: Pseudo-NDVI (Banda 03 Veggie vs Banda 02 Red)
    if "11_Band03_Veggie" in imagenes_roi and "10_Band02_Red" in imagenes_roi:
        if es_dia:
            b03_rgb = imagenes_roi["11_Band03_Veggie"].astype(np.float32)
            b02_rgb = imagenes_roi["10_Band02_Red"].astype(np.float32)
            sin_borde = (np.ptp(b02_rgb, axis=2) < 25.0) & (np.ptp(b03_rgb, axis=2) < 25.0)
            nir = np.mean(b03_rgb, axis=2)
            red = np.mean(b02_rgb, axis=2)
            mascara_suelo = sin_borde & (red < 155) & (nir > 35)
            if np.any(mascara_suelo):
                ndvi_vals = (nir[mascara_suelo] - red[mascara_suelo]) / (
                    nir[mascara_suelo] + red[mascara_suelo] + 1e-5
                )
                ndvi_mean = float(np.clip(np.mean(ndvi_vals), -1.0, 1.0))
                metricas["pseudo_ndvi_medio"] = round(ndvi_mean, 3)
                metricas["vegetacion_vigorosa_pct"] = round(float(np.mean(ndvi_vals > 0.22) * 100), 2)
                metricas["suelo_arido_estres_pct"] = round(float(np.mean(ndvi_vals < 0.05) * 100), 2)
                std_ndvi = float(np.std(ndvi_vals))
                if ndvi_mean > 0.14 and std_ndvi < 0.095:
                    metricas["indice_monocultivo_pct"] = round(min(100.0, (0.12 - std_ndvi) * 900.0), 1)
                else:
                    metricas["indice_monocultivo_pct"] = round(max(0.0, (0.14 - std_ndvi) * 350.0), 1)
            else:
                metricas["pseudo_ndvi_medio"] = None
                metricas["vegetacion_vigorosa_pct"] = 0.0
                metricas["suelo_arido_estres_pct"] = 0.0
                metricas["indice_monocultivo_pct"] = None
        else:
            metricas["pseudo_ndvi_medio"] = None
            metricas["vegetacion_vigorosa_pct"] = None
            metricas["suelo_arido_estres_pct"] = None
            metricas["indice_monocultivo_pct"] = None

    # 11. Humo / Aerosoles finos y Nubes Tóxicas (requiere luz solar para B01/B02)
    if "09_Band01_Blue" in imagenes_roi and "10_Band02_Red" in imagenes_roi:
        if es_dia:
            b01_rgb = imagenes_roi["09_Band01_Blue"].astype(np.float32)
            b02_rgb = imagenes_roi["10_Band02_Red"].astype(np.float32)
            sin_borde = (np.ptp(b01_rgb, axis=2) < 25.0) & (np.ptp(b02_rgb, axis=2) < 25.0)
            blue = np.mean(b01_rgb, axis=2)
            red = np.mean(b02_rgb, axis=2)
            humo_mask = sin_borde & (blue > red + 14.0) & (blue > 65.0) & (blue < 195.0)
            metricas["pluma_humo_aerosol_pct"] = round(float(np.mean(humo_mask) * 100), 2)

            nube_toxica_mask = humo_mask.copy()
            if "15_Band07_ShortwaveIR" in imagenes_roi:
                b07 = np.mean(imagenes_roi["15_Band07_ShortwaveIR"].astype(np.float32), axis=2)
                nube_toxica_mask = nube_toxica_mask & (b07 > 135.0)
            metricas["nube_toxica_pirocumulo_pct"] = round(float(np.mean(nube_toxica_mask) * 100), 2)
        else:
            metricas["pluma_humo_aerosol_pct"] = 0.0
            metricas["nube_toxica_pirocumulo_pct"] = 0.0

    # 12. Nieve / Hielo Superficial (Banda 05 vs Banda 02 - diurno)
    if "13_Band05_SnowIce" in imagenes_roi and "10_Band02_Red" in imagenes_roi:
        if es_dia:
            b05_rgb = imagenes_roi["13_Band05_SnowIce"].astype(np.float32)
            b02_rgb = imagenes_roi["10_Band02_Red"].astype(np.float32)
            sin_borde = (np.ptp(b05_rgb, axis=2) < 25.0) & (np.ptp(b02_rgb, axis=2) < 25.0)
            b05 = np.mean(b05_rgb, axis=2)
            b02 = np.mean(b02_rgb, axis=2)
            nieve_mask = sin_borde & (b02 > 140.0) & (b05 < 75.0)
            metricas["nieve_hielo_pct"] = round(float(np.mean(nieve_mask) * 100), 2)
        else:
            metricas["nieve_hielo_pct"] = None

    # 13. Ozono Estratosférico (Banda 12 - IR)
    if "20_Band12_Ozone" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["20_Band12_Ozone"])
        metricas["intrusion_ozono_pct"] = round(
            float(np.mean((s > 100) & (h >= 95) & (h <= 155)) * 100), 2
        )

    # 14. Potencial de Precipitación / Lluvias (Banda 11 Fase Nubosa + B09/B10 Vapor de Agua)
    if "19_Band11_CloudPhase" in imagenes_roi:
        h, s, v = rgb_a_hsv_numpy(imagenes_roi["19_Band11_CloudPhase"])
        nubes_precipitantes = (s > 105) & (v > 100) & (h >= 80) & (h <= 165)
        metricas["nubes_precipitantes_b11_pct"] = round(float(np.mean(nubes_precipitantes) * 100), 2)

    if "17_Band09_MidWV" in imagenes_roi and "18_Band10_LowWV" in imagenes_roi:
        _, s9, v9 = rgb_a_hsv_numpy(imagenes_roi["17_Band09_MidWV"])
        _, s10, v10 = rgb_a_hsv_numpy(imagenes_roi["18_Band10_LowWV"])
        columna_humeda = ((s9 > 95) & (v9 > 105)) & ((s10 > 95) & (v10 > 105))
        metricas["saturacion_columna_wv_pct"] = round(float(np.mean(columna_humeda) * 100), 2)

    return metricas


def estimar_vector_desplazamiento(
    img_prev: np.ndarray,
    img_curr: np.ndarray,
) -> tuple[float, float, str]:
    """Calcula el vector de desplazamiento (dx, dy) entre capturas mediante correlación cruzada."""
    if img_prev.shape != img_curr.shape:
        return 0.0, 0.0, "Sin referencia espacial compatible"

    g1 = np.mean(img_prev.astype(np.float32), axis=2)[::4, ::4]
    g2 = np.mean(img_curr.astype(np.float32), axis=2)[::4, ::4]
    h, w = g1.shape
    if h < 20 or w < 20:
        return 0.0, 0.0, "Recorte demasiado pequeño"

    margen = 6
    plantilla = g1[margen : h - margen, margen : w - margen]
    mejor_error = float("inf")
    mejor_dx, mejor_dy = 0, 0

    for dy in range(-margen, margen + 1):
        for dx in range(-margen, margen + 1):
            ventana = g2[margen + dy : h - margen + dy, margen + dx : w - margen + dx]
            error = float(np.mean(np.abs(plantilla - ventana)))
            if error < mejor_error:
                mejor_error = error
                mejor_dx, mejor_dy = dx * 4, dy * 4

    if abs(mejor_dx) < 2 and abs(mejor_dy) < 2:
        direccion = "Cuasi-estacionario"
    else:
        ang = np.degrees(np.arctan2(-mejor_dy, mejor_dx)) % 360
        sectores = [
            "Este (E)",
            "Noreste (NE)",
            "Norte (N)",
            "Noroeste (NO)",
            "Oeste (O)",
            "Suroeste (SO)",
            "Sur (S)",
            "Sureste (SE)",
        ]
        direccion = f"Avance hacia el {sectores[int((ang + 22.5) // 45) % 8]}"

    return float(mejor_dx), float(mejor_dy), direccion


def analizar_arqueologia_ambiental_retrospectiva(
    nombre_region: str,
    metricas: dict,
    serie_temporal: list[dict],
) -> dict:
    """
    Evalúa evolución retrospectiva de cobertura vegetal (Pseudo-NDVI), balance nival/glaciar,
    detección espectral determinista de nubes tóxicas/polvo/sequía y diagnóstico por bioma.
    """
    eventos_confirmados: list[str] = []
    comparativa_pasado: list[str] = []

    es_dia = metricas.get("iluminacion_diurna", True)
    ndvi_actual = metricas.get("pseudo_ndvi_medio")
    veg_actual = metricas.get("vegetacion_vigorosa_pct")
    estres_actual = metricas.get("suelo_arido_estres_pct")
    mono_pct = metricas.get("indice_monocultivo_pct")
    nube_tox = metricas.get("nube_toxica_pirocumulo_pct", 0.0)
    humo = metricas.get("pluma_humo_aerosol_pct", 0.0)
    polvo = metricas.get("polvo_ceniza_pct", 0.0)
    focos = metricas.get("nucleos_calor", 0)
    nieve_actual = metricas.get("nieve_hielo_pct")

    # 1. Comparativa retrospectiva de áreas verdes
    ndvis_pasados = [p["ndvi"] for p in serie_temporal[:-1] if p.get("ndvi") is not None]
    if not es_dia:
        comparativa_pasado.append(
            f"Captura nocturna (elevación solar {metricas.get('elevacion_solar_deg', 0):.1f}°): "
            "bandas visibles/NDVI en pausa hasta el amanecer; se mantienen activas bandas IR (fuego, polvo, topes nubosos)."
        )
    elif ndvi_actual is not None and ndvis_pasados:
        ndvi_inicial = ndvis_pasados[0]
        ndvi_promedio_pasado = float(np.mean(ndvis_pasados))
        delta_vs_inicio = ndvi_actual - ndvi_inicial
        horas_span = abs(serie_temporal[0]["horas_atras"]) if serie_temporal else 0.0
        if delta_vs_inicio >= 0.02:
            veredicto_verde = (
                f"MEJORA DE COBERTURA VERDE (+{delta_vs_inicio:.3f} NDVI en {horas_span:.1f}h): "
                f"Pasó de {ndvi_inicial:.3f} (media {ndvi_promedio_pasado:.3f}) a {ndvi_actual:.3f} ({veg_actual}% vigorosa)."
            )
        elif delta_vs_inicio <= -0.02:
            veredicto_verde = (
                f"DETERIORO / PÉRDIDA DE VIGOR VERDE ({delta_vs_inicio:+.3f} NDVI en {horas_span:.1f}h): "
                f"Cayó desde {ndvi_inicial:.3f} hacia {ndvi_actual:.3f} (estrés hídrico en {estres_actual}% del área)."
            )
        else:
            veredicto_verde = (
                f"ESTABILIDAD DE MASA VEGETAL (Δ {delta_vs_inicio:+.3f} NDVI en {horas_span:.1f}h): "
                f"Se mantiene en torno a {ndvi_actual:.3f} ({veg_actual}% vegetación activa)."
            )
        comparativa_pasado.append(veredicto_verde)
    elif ndvi_actual is not None:
        comparativa_pasado.append(
            f"Línea base verde actual: Pseudo-NDVI = {ndvi_actual:.3f} ({veg_actual}% vigorosa | {estres_actual}% árida/estrés)."
        )
    else:
        comparativa_pasado.append(
            "Nubosidad densa o falta de cobertura satelital impide medir evolución superficial del suelo hoy."
        )

    # 2. Comparativa retrospectiva de glaciares / nieve
    nieves_pasadas = [p["nieve"] for p in serie_temporal[:-1] if p.get("nieve") is not None]
    if nieves_pasadas and nieve_actual is not None:
        nieve_ini = nieves_pasadas[0]
        delta_nieve = nieve_actual - nieve_ini
        comparativa_pasado.append(
            f"Balance nival/glaciar (B05 vs B02): {nieve_ini:.1f}% -> {nieve_actual:.1f}% ({delta_nieve:+.1f}% en la ventana)."
        )

    # 3. Detección espectral de eventos ambientales críticos
    if nube_tox > 0.8 or (focos > 0 and humo > 3.0):
        eventos_confirmados.append(
            f"[FÍSICA ESPECTRAL] NUBE TÓXICA / PIROCÚMULO ACTIVO: "
            f"Dispersión fina azul (B01: {humo}%), anomalía térmica (FireTemp: {focos} focos) y aerosoles densos ({nube_tox}%)."
        )
    if polvo > 4.0:
        eventos_confirmados.append(
            f"[FÍSICA ESPECTRAL] TORMENTA DE POLVO / CENIZA MINERAL (Dust RGB: {polvo}%): "
            "Aerosoles gruesos en suspensión degradando la calidad del aire."
        )
    if (
        es_dia
        and ndvi_actual is not None
        and (estres_actual or 0.0) > 65.0
        and metricas.get("cobertura_nubosa_pct", 0.0) < 20.0
    ):
        eventos_confirmados.append(
            f"[FÍSICA ESPECTRAL] SEQUÍA SUPERFICIAL / HIPERARIDEZ ({estres_actual}% suelo desnudo o estresado): "
            "Baja absorción clorofílica combinada con cielo despejado persistente."
        )
    if es_dia and mono_pct is not None and mono_pct >= 55.0:
        eventos_confirmados.append(
            f"[PATRÓN DE MONOCULTIVO / EXPANSIÓN AGRÍCOLA - {mono_pct}%]: "
            "Alta reflectancia NIR uniforme con baja varianza espacial."
        )

    # 4. Diagnóstico por bioma
    reg_low = nombre_region.lower()
    veg_txt = f"{veg_actual}%" if veg_actual is not None else "N/D (noche/nubes)"
    est_txt = f"{estres_actual}%" if estres_actual is not None else "N/D"
    nieve_txt = f"{nieve_actual}%" if nieve_actual is not None else "N/D"

    if "yungas" in reg_low or "azucar" in reg_low:
        diagnostico_bioma = (
            f"BIOMA YUNGAS TUCUMANAS / CAÑA DE AZÚCAR: Vigor verde={veg_txt}, Monocultivo={mono_pct or 'N/D'}%, "
            f"Focos={focos}, Humo={humo}%."
        )
    elif "monocultivo" in reg_low or "pampeana" in reg_low:
        diagnostico_bioma = (
            f"NÚCLEO AGRÍCOLA PAMPEANO: Homogeneidad={mono_pct or 'N/D'}%, Estrés/Barbecho={est_txt}, "
            f"NDVI={ndvi_actual if ndvi_actual is not None else 'N/D'}."
        )
    elif "amaz" in reg_low or "pantanal" in reg_low:
        diagnostico_bioma = (
            f"BORDE SUR AMAZÓNICO Y PANTANAL: Biomasa verde={veg_txt}, Focos ígneos={focos}, Humo={humo}%."
        )
    elif "atacama" in reg_low:
        diagnostico_bioma = (
            f"DESIERTO DE ATACAMA Y SALARES: Hiperaridez={est_txt}, Polvo={polvo}%, "
            f"Nubosidad={metricas.get('cobertura_nubosa_pct', 'N/D')}%."
        )
    elif "glaciar" in reg_low or "patagonia" in reg_low:
        diagnostico_bioma = (
            f"GLACIARES PATAGÓNICOS / PATAGONIA: Cobertura nival/glaciar={nieve_txt}, "
            f"Nubosidad={metricas.get('cobertura_nubosa_pct', 'N/D')}%."
        )
    else:
        diagnostico_bioma = (
            f"DIAGNÓSTICO REGIONAL ({nombre_region}): Vegetación vigorosa={veg_txt}, "
            f"Estrés/Aridez={est_txt}, Focos={focos}, Nieve/Hielo={nieve_txt}."
        )

    if not eventos_confirmados:
        eventos_confirmados.append(
            "Sin eventos satelitales ambientales extremos (nubes tóxicas, tormentas de polvo o quemas masivas) confirmados."
        )

    return {
        "diagnostico_bioma": diagnostico_bioma,
        "comparativa_pasado": comparativa_pasado,
        "eventos_confirmados": eventos_confirmados,
    }
