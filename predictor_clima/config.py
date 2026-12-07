"""
Configuración general, catálogo satelital GOES-19 (Sector SSA), regiones del Cono Sur,
horizontes de predicción y códigos meteorológicos WMO.
"""

import math
import os

# ==============================================================================
# ENDPOINTS DE NOAA STAR (GOES-19 / Sector SSA - 24 PRODUCTOS)
# ==============================================================================
RESOLUTION = "1800x1080"
ANALYSIS_RESOLUTION = "900x540"
BASE_URL = "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa"
GLM_BASE_URL = "https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa"

# Endpoints abiertos de Open-Meteo (sin necesidad de API Key)
OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
OPEN_METEO_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"

OUTPUT_DIR = "reportes_goes19"
HISTORY_FILE = os.path.join(OUTPUT_DIR, "historial_predicciones_clima.json")
LAST_FRAME_CACHE = os.path.join(OUTPUT_DIR, "cache_ultimo_frame_b13.npy")

# Límites calibrados del Sector SSA (GOES-19, longitud subsatelital -75.2°) en radianes geoestacionarios
SSA_GEOS_BOUNDS = {
    "lon0_deg": -75.2,
    "gx_min": -0.0492,
    "gx_max": 0.1408,
    "gy_top": -0.0410,
    "gy_bot": -0.1550,
}

# Catálogo oficial de los 24 productos satelitales activos (200 OK) en GOES-19 SSA
PRODUCTS = {
    "01_GeoColor": {
        "url": f"{BASE_URL}/GEOCOLOR/{RESOLUTION}.jpg",
        "titulo": "1. GeoColor (True Color / IR)",
    },
    "02_GLM_Lightning": {
        "url": f"{GLM_BASE_URL}/EXTENT3/{RESOLUTION}.jpg",
        "titulo": "2. GLM Rayos + GeoColor",
    },
    "03_AirMass": {
        "url": f"{BASE_URL}/AirMass/{RESOLUTION}.jpg",
        "titulo": "3. AirMass RGB (Masas Aire)",
    },
    "04_Sandwich": {
        "url": f"{BASE_URL}/Sandwich/{RESOLUTION}.jpg",
        "titulo": "4. Sandwich RGB (IR + Vis)",
    },
    "05_GLM_Energy": {
        "url": f"{GLM_BASE_URL}/ENERGY/{RESOLUTION}.jpg",
        "titulo": "5. GLM Energía de Rayos",
    },
    "06_DayNightMicro": {
        "url": f"{BASE_URL}/DayNightCloudMicroCombo/{RESOLUTION}.jpg",
        "titulo": "6. Cloud Microphysics Combo",
    },
    "07_FireTemp": {
        "url": f"{BASE_URL}/FireTemperature/{RESOLUTION}.jpg",
        "titulo": "7. Fire Temperature RGB",
    },
    "08_Dust": {
        "url": f"{BASE_URL}/Dust/{RESOLUTION}.jpg",
        "titulo": "8. Dust RGB (Polvo/Ceniza)",
    },
    "09_Band01_Blue": {
        "url": f"{BASE_URL}/01/{RESOLUTION}.jpg",
        "titulo": "9. B01 Visible Azul (0.47 µm)",
    },
    "10_Band02_Red": {
        "url": f"{BASE_URL}/02/{RESOLUTION}.jpg",
        "titulo": "10. B02 Visible Rojo (0.64 µm)",
    },
    "11_Band03_Veggie": {
        "url": f"{BASE_URL}/03/{RESOLUTION}.jpg",
        "titulo": "11. B03 Veggie NIR (0.86 µm)",
    },
    "12_Band04_Cirrus": {
        "url": f"{BASE_URL}/04/{RESOLUTION}.jpg",
        "titulo": "12. B04 Cirrus (1.37 µm)",
    },
    "13_Band05_SnowIce": {
        "url": f"{BASE_URL}/05/{RESOLUTION}.jpg",
        "titulo": "13. B05 Nieve/Hielo (1.6 µm)",
    },
    "14_Band06_Particle": {
        "url": f"{BASE_URL}/06/{RESOLUTION}.jpg",
        "titulo": "14. B06 Partícula Nube (2.2 µm)",
    },
    "15_Band07_ShortwaveIR": {
        "url": f"{BASE_URL}/07/{RESOLUTION}.jpg",
        "titulo": "15. B07 IR Corto (3.9 µm)",
    },
    "16_Band08_UpperWV": {
        "url": f"{BASE_URL}/08/{RESOLUTION}.jpg",
        "titulo": "16. B08 Vapor Agua Alto (6.2 µm)",
    },
    "17_Band09_MidWV": {
        "url": f"{BASE_URL}/09/{RESOLUTION}.jpg",
        "titulo": "17. B09 Vapor Agua Medio (6.9 µm)",
    },
    "18_Band10_LowWV": {
        "url": f"{BASE_URL}/10/{RESOLUTION}.jpg",
        "titulo": "18. B10 Vapor Agua Bajo (7.3 µm)",
    },
    "19_Band11_CloudPhase": {
        "url": f"{BASE_URL}/11/{RESOLUTION}.jpg",
        "titulo": "19. B11 Fase Nubosa (8.4 µm)",
    },
    "20_Band12_Ozone": {
        "url": f"{BASE_URL}/12/{RESOLUTION}.jpg",
        "titulo": "20. B12 Ozono (9.6 µm)",
    },
    "21_Band13_CleanIR": {
        "url": f"{BASE_URL}/13/{RESOLUTION}.jpg",
        "titulo": "21. B13 IR Limpio (10.3 µm)",
    },
    "22_Band14_LongwaveIR": {
        "url": f"{BASE_URL}/14/{RESOLUTION}.jpg",
        "titulo": "22. B14 IR Onda Larga (11.2 µm)",
    },
    "23_Band15_DirtyIR": {
        "url": f"{BASE_URL}/15/{RESOLUTION}.jpg",
        "titulo": "23. B15 IR Sucio (12.3 µm)",
    },
    "24_Band16_CO2": {
        "url": f"{BASE_URL}/16/{RESOLUTION}.jpg",
        "titulo": "24. B16 CO2 Onda Larga (13.3 µm)",
    },
}

# Regiones de interés del Cono Sur con coordenadas geográficas representativas + ROI SSA
REGIONES_INTERES = {
    "1": {
        "nombre": "Cono Sur Completo (Sector SSA)",
        "bbox": (0.00, 0.00, 1.00, 1.00),
        "lat": -34.60,
        "lon": -62.00,
        "bioma": "continental",
        "descripcion": "Vista panorámica completa de Argentina, Chile, Uruguay, Paraguay y sur de Brasil.",
    },
    "2": {
        "nombre": "AMBA y Río de la Plata",
        "bbox": (0.41, 0.42, 0.53, 0.55),
        "lat": -34.6037,
        "lon": -58.3816,
        "bioma": "urbano_estuario",
        "descripcion": "Buenos Aires, Conurbano, Delta del Paraná, Río de la Plata y suroeste de Uruguay.",
    },
    "3": {
        "nombre": "Región Pampeana y Centro",
        "bbox": (0.38, 0.28, 0.65, 0.54),
        "lat": -32.9468,
        "lon": -60.6393,
        "bioma": "pampeano",
        "descripcion": "Córdoba, Santa Fe, Entre Ríos, La Pampa y Provincia de Buenos Aires.",
    },
    "4": {
        "nombre": "Cuyo y Cordillera Central",
        "bbox": (0.26, 0.25, 0.45, 0.48),
        "lat": -32.8895,
        "lon": -68.8458,
        "bioma": "cordillera_arido",
        "descripcion": "Mendoza, San Juan, San Luis y sector cordillerano central.",
    },
    "5": {
        "nombre": "NOA y Litoral Norte",
        "bbox": (0.34, 0.04, 0.72, 0.30),
        "lat": -26.8083,
        "lon": -65.2176,
        "bioma": "subtropical_litoral",
        "descripcion": "Salta, Jujuy, Tucumán, Chaco, Formosa, Corrientes, Misiones y Paraguay.",
    },
    "6": {
        "nombre": "Patagonia Norte y Comahue",
        "bbox": (0.24, 0.46, 0.52, 0.72),
        "lat": -38.9516,
        "lon": -68.0591,
        "bioma": "patagonia_estepa",
        "descripcion": "Neuquén, Río Negro, Chubut y costa atlántica norpatagónica.",
    },
    "7": {
        "nombre": "Yungas Tucumanas y Cinturón Azucarero",
        "bbox": (0.37, 0.14, 0.45, 0.23),
        "lat": -26.8241,
        "lon": -65.2226,
        "bioma": "yungas",
        "descripcion": "Selva pedemontana de Tucumán/Salta, avance de caña de azúcar y detección de quemas.",
    },
    "8": {
        "nombre": "Núcleo Monocultivo Pampeano (Argentina)",
        "bbox": (0.45, 0.27, 0.59, 0.41),
        "lat": -32.6263,
        "lon": -62.6887,
        "bioma": "monocultivo_pampeano",
        "descripcion": "Núcleo sojero/maicero (Santa Fe, Córdoba, norte Bs.As.): homogeneidad agrícola y sequía.",
    },
    "9": {
        "nombre": "Borde Sur Amazónico y Pantanal",
        "bbox": (0.42, 0.00, 0.78, 0.12),
        "lat": -18.9969,
        "lon": -57.6514,
        "bioma": "amazonia_pantanal",
        "descripcion": "Transición amazónica norte del sector SSA, biomasa forestal y plumas de incendio.",
    },
    "10": {
        "nombre": "Desierto de Atacama y Salares",
        "bbox": (0.25, 0.06, 0.36, 0.22),
        "lat": -23.6509,
        "lon": -70.3975,
        "bioma": "atacama",
        "descripcion": "Norte de Chile / Puna: hiperaridez, tormentas de polvo y anomalías térmicas.",
    },
    "11": {
        "nombre": "Glaciares Patagónicos y Campos de Hielo",
        "bbox": (0.20, 0.65, 0.38, 0.94),
        "lat": -50.3379,
        "lon": -72.2648,
        "bioma": "glaciares",
        "descripcion": "Campo de Hielo Patagónico Norte y Sur, Santa Cruz y Tierra del Fuego (retroceso nival).",
    },
}

# Horizontes temporales de predicción (Meteorología + Clima + Ambiente)
HORIZONTES_TEMPORALES = {
    "1": {
        "codigo": "NOWCAST_6H",
        "nombre": "Corto Plazo / Nowcasting (1 a 6 horas)",
        "horas_proyeccion": [1, 3, 6],
        "ventana_busqueda_horas": 3,
        "dias_pronostico": 2,
        "dias_pasados": 7,
        "descripcion": "Cinemática nubosa inmediata (flujo óptico), rayos GLM, ráfagas y precipitación horaria.",
    },
    "2": {
        "codigo": "SINOPTICO_72H",
        "nombre": "Mediano Plazo / Sinóptico (24 a 72 horas)",
        "horas_proyeccion": [6, 12, 24, 48, 72],
        "ventana_busqueda_horas": 24,
        "dias_pronostico": 4,
        "dias_pasados": 14,
        "descripcion": "Avance de frentes, presión barométrica, temperaturas, lluvias y calidad de aire a 72h.",
    },
    "3": {
        "codigo": "EXTENDIDO_7D",
        "nombre": "Pronóstico Extendido Semanal (7 días)",
        "horas_proyeccion": [24, 72, 120, 168],
        "ventana_busqueda_horas": 48,
        "dias_pronostico": 7,
        "dias_pasados": 30,
        "descripcion": "Pronóstico meteorológico completo a 7 días + anomalía térmica y estado ambiental semanal.",
    },
    "4": {
        "codigo": "CLIMATICO_AMBIENTAL_30D",
        "nombre": "Diagnóstico Climático y Ambiental Integral (30 días + 7 días)",
        "horas_proyeccion": [24, 72, 168],
        "ventana_busqueda_horas": 72,
        "dias_pronostico": 7,
        "dias_pasados": 30,
        "descripcion": "Balance hídrico (P - ET0), sequía, humedad de suelo, peligro de incendios, AQI, NDVI y criósfera.",
    },
}

# Códigos WMO estándar de tiempo presente y pronosticado
WMO_CODES = {
    0: "Cielo despejado",
    1: "Mayormente despejado",
    2: "Parcialmente nublado",
    3: "Cubierto / nublado",
    45: "Niebla",
    48: "Niebla con escarcha",
    51: "Llovizna débil",
    53: "Llovizna moderada",
    55: "Llovizna densa",
    56: "Llovizna helada débil",
    57: "Llovizna helada intensa",
    61: "Lluvia débil",
    63: "Lluvia moderada",
    65: "Lluvia fuerte",
    66: "Lluvia helada débil",
    67: "Lluvia helada fuerte",
    71: "Nevada débil",
    73: "Nevada moderada",
    75: "Nevada intensa",
    77: "Granizo fino / nieve granular",
    80: "Chaparrones débiles",
    81: "Chaparrones moderados",
    82: "Chaparrones violentos",
    85: "Chaparrones de nieve débiles",
    86: "Chaparrones de nieve intensos",
    95: "Tormenta eléctrica",
    96: "Tormenta con granizo leve",
    99: "Tormenta severa con granizo fuerte",
}


def describir_codigo_wmo(codigo: int | None) -> str:
    """Devuelve la descripción legible en español para un código meteorológico WMO."""
    if codigo is None:
        return "Sin dato"
    return WMO_CODES.get(int(codigo), f"Condición WMO {codigo}")


def latlon_a_norm_ssa_raw(lat: float, lon: float) -> tuple[float, float, bool]:
    """
    Proyecta (lat, lon) a coordenadas normalizadas sin recortar (nx, ny) sobre GOES-19 Sector SSA
    e indica si el punto cae dentro del campo visible del Sector SSA.
    """
    r_eq = 6378137.0
    r_pol = 6356752.31414
    h_sat = 42164160.0
    e2 = (r_eq**2 - r_pol**2) / (r_eq**2)

    phi = math.radians(lat)
    lam = math.radians(lon)
    lam0 = math.radians(SSA_GEOS_BOUNDS["lon0_deg"])

    phi_c = math.atan((r_pol**2 / r_eq**2) * math.tan(phi))
    r_c = r_pol / math.sqrt(1.0 - e2 * math.cos(phi_c) ** 2)
    sx = h_sat - r_c * math.cos(phi_c) * math.cos(lam - lam0)
    sy = -r_c * math.cos(phi_c) * math.sin(lam - lam0)
    sz = r_c * math.sin(phi_c)

    # Verificar que el punto está en el hemisferio visible por el satélite
    visible_disco = (h_sat * (h_sat - sx) - sy**2 - (r_eq**2 / r_pol**2) * sz**2) > 0 and sx > 0

    gx = math.asin(-sy / math.sqrt(sx**2 + sy**2 + sz**2))
    gy = math.atan2(sz, sx)

    nx = (gx - SSA_GEOS_BOUNDS["gx_min"]) / (SSA_GEOS_BOUNDS["gx_max"] - SSA_GEOS_BOUNDS["gx_min"])
    ny_full = (SSA_GEOS_BOUNDS["gy_top"] - gy) / (SSA_GEOS_BOUNDS["gy_top"] - SSA_GEOS_BOUNDS["gy_bot"])
    ny = ny_full / 0.962

    dentro_ssa = visible_disco and (0.0 <= nx <= 1.0) and (0.0 <= ny <= 1.0)
    return round(nx, 4), round(ny, 4), dentro_ssa


def latlon_a_norm_ssa(lat: float, lon: float) -> tuple[float, float]:
    """
    Proyecta coordenadas geográficas (lat, lon) a coordenadas normalizadas (x, y) en [0, 1]
    sobre la imagen oficial GOES-19 Sector SSA usando la proyección geoestacionaria (λ0 = -75.2°).
    """
    nx, ny, _ = latlon_a_norm_ssa_raw(lat, lon)
    return round(max(0.0, min(1.0, nx)), 4), round(max(0.0, min(1.0, ny)), 4)


def norm_ssa_a_latlon(nx: float, ny: float) -> tuple[float, float] | None:
    """
    Proyección inversa: convierte coordenadas normalizadas (nx, ny) en [0, 1] sobre la
    imagen GOES-19 Sector SSA (porción sin banner) a (lat, lon) geográficas.
    """
    r_eq = 6378137.0
    r_pol = 6356752.31414
    h_sat = 42164160.0

    nx_c = max(0.0, min(1.0, float(nx)))
    ny_c = max(0.0, min(1.0, float(ny)))
    ny_full = ny_c * 0.962

    gx = SSA_GEOS_BOUNDS["gx_min"] + nx_c * (SSA_GEOS_BOUNDS["gx_max"] - SSA_GEOS_BOUNDS["gx_min"])
    gy = SSA_GEOS_BOUNDS["gy_top"] - ny_full * (SSA_GEOS_BOUNDS["gy_top"] - SSA_GEOS_BOUNDS["gy_bot"])

    ux = math.cos(gx) * math.cos(gy)
    uy = -math.sin(gx)
    uz = math.cos(gx) * math.sin(gy)

    a = ux**2 + uy**2 + ((r_eq**2) / (r_pol**2)) * (uz**2)
    b = -2.0 * h_sat * ux
    c = h_sat**2 - r_eq**2
    disc = b**2 - 4.0 * a * c
    if disc < 0:
        return None

    r_dist = (-b - math.sqrt(disc)) / (2.0 * a)
    x = h_sat - r_dist * ux
    y = -r_dist * uy
    z = r_dist * uz

    lam0 = math.radians(SSA_GEOS_BOUNDS["lon0_deg"])
    lon_rad = lam0 + math.atan2(y, x)
    lat_rad = math.atan(((r_eq**2) / (r_pol**2)) * (z / math.sqrt(x**2 + y**2)))
    return round(math.degrees(lat_rad), 4), round(math.degrees(lon_rad), 4)


def detectar_region_ssa(lat: float, lon: float, max_dist_deg: float = 6.2) -> str:
    """
    Asigna automáticamente el ID de región GOES-19 SSA correspondiente a (lat, lon):
    - Si cae dentro del Sector SSA y a <= max_dist_deg de una región específica (2..11),
      devuelve la región más cercana.
    - Si cae dentro del Sector SSA pero lejos de los centros regionales, devuelve 'auto'.
    - Si cae fuera del Sector SSA, devuelve 'outside'.
    """
    _, _, dentro_ssa = latlon_a_norm_ssa_raw(lat, lon)
    if not dentro_ssa:
        return "outside"

    candidatas = []
    for rid, info in REGIONES_INTERES.items():
        if rid == "1":
            continue
        dist = math.hypot(lat - info["lat"], lon - info["lon"])
        if dist <= max_dist_deg:
            candidatas.append((dist, rid))

    if candidatas:
        candidatas.sort(key=lambda item: item[0])
        return candidatas[0][1]
    return "auto"


def latlon_a_bbox_ssa(lat: float, lon: float, radio_norm: float = 0.065) -> tuple[float, float, float, float]:
    """
    Calcula un recorte normalizado (x1, y1, x2, y2) centrado con precisión geoestacionaria
    sobre el Sector SSA de GOES-19 a partir de (lat, lon).
    """
    cx, cy = latlon_a_norm_ssa(lat, lon)
    cx = max(radio_norm, min(1.0 - radio_norm, cx))
    cy = max(radio_norm, min(1.0 - radio_norm, cy))

    x1 = round(max(0.0, cx - radio_norm), 3)
    y1 = round(max(0.0, cy - radio_norm), 3)
    x2 = round(min(1.0, cx + radio_norm), 3)
    y2 = round(min(1.0, cy + radio_norm), 3)
    return (x1, y1, x2, y2)
