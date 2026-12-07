"""
Módulo de modelos numéricos meteorológicos, climáticos y de calidad del aire.
Consulta las APIs abiertas de Open-Meteo (ECMWF / GFS / ICON / CAMS) sin API Key:
- Pronóstico meteorológico horario y diario (hasta 7-16 días) + 30 días previos para balance hídrico.
- Pronóstico de calidad del aire y aerosoles (AQI, PM2.5, PM10, O3, NO2, SO2, CO, polvo, AOD).
- Geocodificación de ciudades para consultar cualquier localidad del mundo o del Cono Sur.
"""

from datetime import datetime, timedelta, timezone
import math
import requests

from .config import (
    OPEN_METEO_AIR_QUALITY_URL,
    OPEN_METEO_FORECAST_URL,
    OPEN_METEO_GEOCODING_URL,
)


def buscar_ciudad(nombre: str, limite: int = 5, timeout: int = 12) -> list[dict]:
    """Busca ciudades por nombre usando Open-Meteo Geocoding API."""
    try:
        resp = requests.get(
            OPEN_METEO_GEOCODING_URL,
            params={"name": nombre, "count": limite, "language": "es", "format": "json"},
            timeout=timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        resultados = []
        for item in data.get("results", []):
            resultados.append(
                {
                    "nombre": item.get("name", nombre),
                    "admin1": item.get("admin1", ""),
                    "pais": item.get("country", ""),
                    "lat": float(item["latitude"]),
                    "lon": float(item["longitude"]),
                    "elevacion": item.get("elevation"),
                    "zona_horaria": item.get("timezone", "auto"),
                }
            )
        return resultados
    except Exception:
        return []


def obtener_pronostico_meteorologico(
    lat: float,
    lon: float,
    dias_futuro: int = 7,
    dias_pasados: int = 30,
    timeout: int = 18,
) -> dict | None:
    """
    Descarga el estado actual, pronóstico horario y diario (temperatura, lluvia, presión,
    viento, CAPE, VPD, humedad del suelo, ET0) más la ventana retrospectiva climática.
    """
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "timezone": "auto",
        "forecast_days": max(1, min(16, int(dias_futuro))),
        "past_days": max(1, min(92, int(dias_pasados))),
        "current": ",".join(
            [
                "temperature_2m",
                "relative_humidity_2m",
                "apparent_temperature",
                "is_day",
                "precipitation",
                "rain",
                "weather_code",
                "cloud_cover",
                "pressure_msl",
                "wind_speed_10m",
                "wind_direction_10m",
                "wind_gusts_10m",
            ]
        ),
        "hourly": ",".join(
            [
                "temperature_2m",
                "relative_humidity_2m",
                "dew_point_2m",
                "apparent_temperature",
                "precipitation_probability",
                "precipitation",
                "weather_code",
                "pressure_msl",
                "cloud_cover",
                "wind_speed_10m",
                "wind_direction_10m",
                "wind_gusts_10m",
                "cape",
                "uv_index",
                "vapour_pressure_deficit",
                "soil_moisture_0_to_7cm",
                "et0_fao_evapotranspiration",
            ]
        ),
        "daily": ",".join(
            [
                "weather_code",
                "temperature_2m_max",
                "temperature_2m_min",
                "apparent_temperature_max",
                "apparent_temperature_min",
                "precipitation_sum",
                "precipitation_probability_max",
                "wind_speed_10m_max",
                "wind_gusts_10m_max",
                "uv_index_max",
                "et0_fao_evapotranspiration",
                "sunshine_duration",
            ]
        ),
    }

    try:
        resp = requests.get(OPEN_METEO_FORECAST_URL, params=params, timeout=timeout)
        resp.raise_for_status()
        data = resp.json()
        data["_fuente"] = "OPEN_METEO_NWP"
        return data
    except Exception:
        return None


def obtener_calidad_aire(
    lat: float,
    lon: float,
    dias_futuro: int = 5,
    timeout: int = 15,
) -> dict | None:
    """
    Descarga el estado actual y pronóstico horario de calidad del aire y aerosoles
    (US AQI, European AQI, PM2.5, PM10, O3, NO2, SO2, CO, polvo mineral y AOD).
    """
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "timezone": "auto",
        "forecast_days": max(1, min(5, int(dias_futuro))),
        "current": ",".join(
            [
                "european_aqi",
                "us_aqi",
                "pm10",
                "pm2_5",
                "carbon_monoxide",
                "nitrogen_dioxide",
                "sulphur_dioxide",
                "ozone",
                "dust",
                "aerosol_optical_depth",
                "uv_index",
            ]
        ),
        "hourly": ",".join(
            [
                "european_aqi",
                "us_aqi",
                "pm10",
                "pm2_5",
                "ozone",
                "nitrogen_dioxide",
                "sulphur_dioxide",
                "carbon_monoxide",
                "dust",
                "aerosol_optical_depth",
            ]
        ),
    }

    try:
        resp = requests.get(OPEN_METEO_AIR_QUALITY_URL, params=params, timeout=timeout)
        resp.raise_for_status()
        data = resp.json()
        data["_fuente"] = "OPEN_METEO_CAMS"
        return data
    except Exception:
        return None


def generar_datos_demo(
    lat: float = -34.6037,
    lon: float = -58.3816,
    dias_futuro: int = 7,
    dias_pasados: int = 30,
) -> tuple[dict, dict, dict]:
    """
    Genera un conjunto coherente de datos meteorológicos, de calidad del aire y satelitales
    para pruebas offline o demostración cuando no haya conectividad externa.
    """
    ahora = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    inicio_hist = ahora - timedelta(days=dias_pasados)
    total_dias = dias_pasados + dias_futuro
    total_horas = total_dias * 24

    hourly_time = []
    temp_h, rh_h, dew_h, app_h = [], [], [], []
    pprob_h, prec_h, wcode_h, pres_h = [], [], [], []
    cloud_h, wspd_h, wdir_h, wgust_h = [], [], [], []
    cape_h, uv_h, vpd_h, soil_h, et0_h = [], [], [], [], []

    for i in range(total_horas):
        t = inicio_hist + timedelta(hours=i)
        hourly_time.append(t.strftime("%Y-%m-%dT%H:00"))
        ciclo_diurno = math.sin((t.hour - 9) * math.pi / 12.0)
        onda_sinoptica = math.sin(i / 48.0)

        # Simula acercamiento de frente frío en las próximas 18-36h
        horas_desde_ahora = (t - ahora).total_seconds() / 3600.0
        frente = math.exp(-((horas_desde_ahora - 24.0) ** 2) / 140.0)

        temp = round(21.5 + 5.2 * ciclo_diurno + 2.5 * onda_sinoptica - 4.5 * max(0.0, (horas_desde_ahora - 28) / 48.0), 1)
        rh = int(max(25, min(98, 58 - 18 * ciclo_diurno + 30 * frente)))
        dew = round(temp - ((100 - rh) / 5.0), 1)
        app = round(temp + (0.04 * (rh - 50) if temp > 20 else -0.8), 1)
        pres = round(1015.5 - 7.5 * frente + 3.0 * onda_sinoptica, 1)
        cloud = int(max(5, min(100, 28 + 68 * frente + 15 * onda_sinoptica)))
        pprob = int(max(0, min(95, round(85 * frente + 10 * max(0.0, onda_sinoptica)))))
        prec = round(5.8 * frente, 2) if frente > 0.35 else (0.4 if i % 97 == 0 else 0.0)
        wspd = round(14.0 + 26.0 * frente + 4.0 * abs(ciclo_diurno), 1)
        wgust = round(wspd * 1.48, 1)
        wdir = int((45 + 165 * frente) % 360)
        cape = round(max(0.0, 1450.0 * frente + 120.0 * max(0.0, ciclo_diurno)), 1)
        uv = round(max(0.0, 8.2 * max(0.0, ciclo_diurno) * (1.0 - 0.65 * (cloud / 100.0))), 1)
        vpd = round(max(0.15, (1.0 - rh / 100.0) * 2.4), 2)
        soil = round(max(0.12, min(0.42, 0.24 + 0.05 * frente)), 3)
        et0 = round(max(0.0, 0.42 * max(0.0, ciclo_diurno)), 2)

        if prec >= 3.0 and cape >= 700:
            wc = 95
        elif prec >= 2.0:
            wc = 63
        elif prec > 0.2:
            wc = 61
        elif cloud >= 80:
            wc = 3
        elif cloud >= 45:
            wc = 2
        else:
            wc = 1 if cloud >= 20 else 0

        temp_h.append(temp)
        rh_h.append(rh)
        dew_h.append(dew)
        app_h.append(app)
        pprob_h.append(pprob)
        prec_h.append(prec)
        wcode_h.append(wc)
        pres_h.append(pres)
        cloud_h.append(cloud)
        wspd_h.append(wspd)
        wdir_h.append(wdir)
        wgust_h.append(wgust)
        cape_h.append(cape)
        uv_h.append(uv)
        vpd_h.append(vpd)
        soil_h.append(soil)
        et0_h.append(et0)

    daily_time, d_wc, d_tmax, d_tmin, d_amax, d_amin = [], [], [], [], [], []
    d_psum, d_pprob, d_wmax, d_gmax, d_uv, d_et0, d_sun = [], [], [], [], [], [], []

    for d in range(total_dias):
        s, e = d * 24, (d + 1) * 24
        daily_time.append((inicio_hist + timedelta(days=d)).strftime("%Y-%m-%d"))
        d_tmax.append(max(temp_h[s:e]))
        d_tmin.append(min(temp_h[s:e]))
        d_amax.append(max(app_h[s:e]))
        d_amin.append(min(app_h[s:e]))
        d_psum.append(round(sum(prec_h[s:e]), 1))
        d_pprob.append(max(pprob_h[s:e]))
        d_wmax.append(max(wspd_h[s:e]))
        d_gmax.append(max(wgust_h[s:e]))
        d_uv.append(max(uv_h[s:e]))
        d_et0.append(round(sum(et0_h[s:e]), 2))
        d_sun.append(round(max(2.0, 11.5 * (1.0 - (sum(cloud_h[s:e]) / 24.0) / 140.0)) * 3600.0, 0))
        d_wc.append(max(wcode_h[s:e]))

    idx_now = dias_pasados * 24
    meteo_demo = {
        "_fuente": "MODO_DEMO_OFFLINE",
        "latitude": lat,
        "longitude": lon,
        "timezone": "UTC",
        "current": {
            "time": hourly_time[idx_now],
            "temperature_2m": temp_h[idx_now],
            "relative_humidity_2m": rh_h[idx_now],
            "apparent_temperature": app_h[idx_now],
            "is_day": 1,
            "precipitation": prec_h[idx_now],
            "rain": prec_h[idx_now],
            "weather_code": wcode_h[idx_now],
            "cloud_cover": cloud_h[idx_now],
            "pressure_msl": pres_h[idx_now],
            "wind_speed_10m": wspd_h[idx_now],
            "wind_direction_10m": wdir_h[idx_now],
            "wind_gusts_10m": wgust_h[idx_now],
        },
        "hourly": {
            "time": hourly_time,
            "temperature_2m": temp_h,
            "relative_humidity_2m": rh_h,
            "dew_point_2m": dew_h,
            "apparent_temperature": app_h,
            "precipitation_probability": pprob_h,
            "precipitation": prec_h,
            "weather_code": wcode_h,
            "pressure_msl": pres_h,
            "cloud_cover": cloud_h,
            "wind_speed_10m": wspd_h,
            "wind_direction_10m": wdir_h,
            "wind_gusts_10m": wgust_h,
            "cape": cape_h,
            "uv_index": uv_h,
            "vapour_pressure_deficit": vpd_h,
            "soil_moisture_0_to_7cm": soil_h,
            "et0_fao_evapotranspiration": et0_h,
        },
        "daily": {
            "time": daily_time,
            "weather_code": d_wc,
            "temperature_2m_max": d_tmax,
            "temperature_2m_min": d_tmin,
            "apparent_temperature_max": d_amax,
            "apparent_temperature_min": d_amin,
            "precipitation_sum": d_psum,
            "precipitation_probability_max": d_pprob,
            "wind_speed_10m_max": d_wmax,
            "wind_gusts_10m_max": d_gmax,
            "uv_index_max": d_uv,
            "et0_fao_evapotranspiration": d_et0,
            "sunshine_duration": d_sun,
        },
    }

    aq_horas = 120
    aq_time, aqi_us, aqi_eu, pm25, pm10, o3, no2, so2, co, dust, aod = (
        [], [], [], [], [], [], [], [], [], [], []
    )
    for i in range(aq_horas):
        t = ahora + timedelta(hours=i)
        aq_time.append(t.strftime("%Y-%m-%dT%H:00"))
        pico = math.exp(-((i - 14.0) ** 2) / 180.0)
        p25 = round(9.5 + 14.0 * pico, 1)
        p10 = round(18.0 + 24.0 * pico, 1)
        us = int(min(180, round(32 + 46 * pico)))
        eu = int(min(100, round(24 + 34 * pico)))
        aqi_us.append(us)
        aqi_eu.append(eu)
        pm25.append(p25)
        pm10.append(p10)
        o3.append(round(52.0 + 28.0 * math.sin(i / 6.0), 1))
        no2.append(round(12.0 + 10.0 * pico, 1))
        so2.append(round(3.2 + 2.5 * pico, 1))
        co.append(round(210.0 + 85.0 * pico, 1))
        dust.append(round(8.0 + 18.0 * pico, 1))
        aod.append(round(0.14 + 0.19 * pico, 2))

    aire_demo = {
        "_fuente": "MODO_DEMO_OFFLINE",
        "current": {
            "time": aq_time[0],
            "us_aqi": aqi_us[0],
            "european_aqi": aqi_eu[0],
            "pm2_5": pm25[0],
            "pm10": pm10[0],
            "ozone": o3[0],
            "nitrogen_dioxide": no2[0],
            "sulphur_dioxide": so2[0],
            "carbon_monoxide": co[0],
            "dust": dust[0],
            "aerosol_optical_depth": aod[0],
            "uv_index": uv_h[idx_now],
        },
        "hourly": {
            "time": aq_time,
            "us_aqi": aqi_us,
            "european_aqi": aqi_eu,
            "pm2_5": pm25,
            "pm10": pm10,
            "ozone": o3,
            "nitrogen_dioxide": no2,
            "sulphur_dioxide": so2,
            "carbon_monoxide": co,
            "dust": dust,
            "aerosol_optical_depth": aod,
        },
    }

    sat_demo = {
        "elevacion_solar_deg": 42.5,
        "iluminacion_diurna": True,
        "productos_disponibles": 0,
        "cobertura_nubosa_pct": 46.2,
        "area_rayos_pct": 0.08,
        "celdas_electricas": 2,
        "aire_seco_pct": 14.5,
        "aire_humedo_pct": 31.8,
        "conveccion_sandwich_pct": 3.4,
        "densidad_vientos_altura_pct": 1.2,
        "focos_calor_pct": 0.01,
        "nucleos_calor": 1,
        "polvo_ceniza_pct": 1.4,
        "humedad_altura_b08_pct": 28.0,
        "topes_frios_b13_pct": 7.6,
        "topes_extremos_b13_pct": 1.4,
        "pseudo_ndvi_medio": 0.214,
        "vegetacion_vigorosa_pct": 52.3,
        "suelo_arido_estres_pct": 18.4,
        "indice_monocultivo_pct": 38.5,
        "pluma_humo_aerosol_pct": 1.8,
        "nube_toxica_pirocumulo_pct": 0.0,
        "nieve_hielo_pct": 0.0,
        "intrusion_ozono_pct": 6.2,
        "nubes_precipitantes_b11_pct": 12.5,
        "saturacion_columna_wv_pct": 38.4,
    }
    return meteo_demo, aire_demo, sat_demo
