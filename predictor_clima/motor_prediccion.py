"""
Motor Integrado de Predicción Meteorológica, Climática y Ambiental.
Fusiona:
  1. Observación satelital multiespectral GOES-19 (flujo óptico, rayos GLM, IR B13,
     FireTemp, Dust, Pseudo-NDVI, nieve/hielo).
  2. Modelos numéricos atmosféricos (Open-Meteo: temperatura, precipitación, presión,
     viento, CAPE, VPD, humedad del suelo, ET0) en ventana retrospectiva y futura.
  3. Modelos de calidad del aire y aerosoles (CAMS: AQI, PM2.5, PM10, O3, NO2, SO2, CO, polvo).
  4. Base histórica local para auditoría y verificación de precisión de pronósticos previos.
"""

from datetime import datetime
import json
import os

import numpy as np

from .config import HISTORY_FILE, LAST_FRAME_CACHE, OUTPUT_DIR, describir_codigo_wmo
from .satelite_goes19 import (
    estimar_vector_desplazamiento,
    rastrear_archivo_historico_noaa,
)


def _valor_seguro(seq: list | None, idx: int, default=None):
    if not seq or idx < 0 or idx >= len(seq):
        return default
    val = seq[idx]
    return default if val is None else val


def _media_segura(vals: list) -> float | None:
    limpios = [float(v) for v in vals if v is not None]
    if not limpios:
        return None
    return round(float(np.mean(limpios)), 2)


def _suma_segura(vals: list) -> float:
    limpios = [float(v) for v in vals if v is not None]
    return round(float(np.sum(limpios)), 2)


def _direccion_viento_texto(grados: float | None) -> str:
    if grados is None:
        return "N/D"
    sectores = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]
    return sectores[int((float(grados) + 22.5) // 45) % 8]


def _encontrar_indice_actual_horario(tiempos_horarios: list[str], tiempo_actual: str | None) -> int:
    if not tiempos_horarios:
        return 0
    if tiempo_actual:
        prefijo = tiempo_actual[:13]
        for i, t in enumerate(tiempos_horarios):
            if t.startswith(prefijo):
                return i
    ahora_iso = datetime.now().strftime("%Y-%m-%dT%H")
    for i, t in enumerate(tiempos_horarios):
        if t.startswith(ahora_iso):
            return i
    return max(0, len(tiempos_horarios) - 24)


def _clasificar_aqi_us(aqi: float | None) -> tuple[str, str]:
    if aqi is None:
        return "SIN DATO", "Sin datos numéricos de calidad de aire."
    aqi = float(aqi)
    if aqi <= 50:
        return "BUENA", "Aire limpio; apto para toda actividad al aire libre."
    if aqi <= 100:
        return "MODERADA", "Calidad aceptable; personas muy sensibles pueden notar leve molestia."
    if aqi <= 150:
        return "DAÑINA PARA GRUPOS SENSIBLES", "Reducir esfuerzo prolongado al aire libre en niños, mayores y asmáticos."
    if aqi <= 200:
        return "INSALUBRE", "Evitar ejercicio intenso al aire libre; posible humo, polvo o smog elevado."
    if aqi <= 300:
        return "MUY INSALUBRE", "Alerta sanitaria ambiental: permanecer en interiores y ventilar con filtrado."
    return "PELIGROSA", "Emergencia de calidad del aire: exposición peligrosa para toda la población."


# ==============================================================================
# 1. VALORACIÓN SATELITAL DE SEVERIDAD CONVECTIVA
# ==============================================================================
def valorar_situacion_satelital(m: dict) -> dict:
    """Cruza las métricas satelitales GOES-19 para calcular el Índice de Severidad (0-100)."""
    score = 0.0
    factores: list[str] = []

    celdas = m.get("celdas_electricas", 0) or 0
    area_rayos = m.get("area_rayos_pct", 0.0) or 0.0
    if celdas > 0 or area_rayos > 0.01:
        pts = min(35.0, (celdas * 3.0) + (area_rayos * 15.0))
        score += pts
        factores.append(f"Actividad eléctrica GLM: {celdas} celda(s) ({area_rayos}% del área).")

    topes_ext = m.get("topes_extremos_b13_pct", 0.0) or 0.0
    topes_frios = m.get("topes_frios_b13_pct", 0.0) or 0.0
    if topes_ext > 0.2 or topes_frios > 2.0:
        pts = min(25.0, (topes_ext * 2.5) + (topes_frios * 0.4))
        score += pts
        factores.append(f"Desarrollo vertical profundo (B13): {topes_ext}% muy fríos / {topes_frios}% fríos.")

    conv_sand = m.get("conveccion_sandwich_pct", 0.0) or 0.0
    if conv_sand > 0.5:
        pts = min(15.0, conv_sand * 1.5)
        score += pts
        factores.append(f"Textura convectiva severa en Sandwich RGB ({conv_sand}%).")

    seco = m.get("aire_seco_pct", 0.0) or 0.0
    humedo = m.get("aire_humedo_pct", 0.0) or 0.0
    if seco > 5.0 and humedo > 5.0:
        pts = min(15.0, min(seco, humedo) * 0.6)
        score += pts
        factores.append(f"Gradiente baroclínico: aire seco ({seco}%) frente a aire húmedo ({humedo}%).")

    nubes = m.get("cobertura_nubosa_pct", 0.0) or 0.0
    if nubes > 10.0:
        score += min(10.0, nubes * 0.12)

    score = round(min(100.0, score), 1)
    if score >= 65:
        nivel = "ALTO / SEVERO"
        resumen = "Tormentas severas organizadas con convección profunda y actividad eléctrica."
    elif score >= 35:
        nivel = "MODERADO / PRECAUCIÓN"
        resumen = "Inestabilidad significativa con núcleos convectivos y contraste de masas."
    elif score >= 15:
        nivel = "BAJO / INESTABLE"
        resumen = "Nubosidad variable con focos aislados de inestabilidad."
    else:
        nivel = "ESTABLE / DESPEJADO"
        resumen = "Condiciones satelitales estables sin convección profunda."

    if not factores:
        factores.append("Sin señales satelitales de convección severa, rayos ni choque frontal intenso.")

    return {
        "indice_severidad": score,
        "nivel_alerta": nivel,
        "resumen_ejecutivo": resumen,
        "factores": factores,
    }


# ==============================================================================
# 2. PREDICCIÓN METEOROLÓGICA (NOWCASTING 1-6H + SINÓPTICO 24-72H + 7 DÍAS)
# ==============================================================================
def predecir_tiempo(
    meteo_raw: dict | None,
    metricas_sat: dict,
    valoracion_sat: dict,
    horizonte: dict,
) -> dict:
    """
    Construye el pronóstico meteorológico completo fusionando datos numéricos (Open-Meteo)
    con observaciones satelitales GOES-19.
    """
    alertas: list[dict] = []

    if not meteo_raw:
        # Degradación elegante si solo hay datos satelitales
        prob_lluvia_sat = min(
            95,
            int(
                round(
                    (metricas_sat.get("topes_extremos_b13_pct", 0.0) or 0.0) * 3.0
                    + (metricas_sat.get("topes_frios_b13_pct", 0.0) or 0.0) * 1.1
                    + (metricas_sat.get("nubes_precipitantes_b11_pct", 0.0) or 0.0) * 0.9
                    + (metricas_sat.get("cobertura_nubosa_pct", 0.0) or 0.0) * 0.25
                    + (15.0 if (metricas_sat.get("celdas_electricas", 0) or 0) > 0 else 0.0)
                )
            ),
        )
        return {
            "disponible_nwp": False,
            "fuente": "SOLO_SATELITE_GOES19",
            "actual": {
                "condicion": valoracion_sat["resumen_ejecutivo"],
                "nubosidad_pct": metricas_sat.get("cobertura_nubosa_pct"),
                "prob_lluvia_estimada_pct": prob_lluvia_sat,
            },
            "tendencia_barometrica": {
                "delta_3h_hpa": None,
                "delta_12h_hpa": None,
                "interpretacion": "Sin telemetría de presión en superficie (solo satélite).",
            },
            "nowcasting_6h": [],
            "pronostico_diario": [],
            "resumen_72h": {
                "precipitacion_total_mm": None,
                "prob_lluvia_max_pct": prob_lluvia_sat,
                "cape_max": None,
                "rafaga_max_kmh": None,
            },
            "indice_riesgo_meteorologico": valoracion_sat["indice_severidad"],
            "nivel_riesgo_meteorologico": valoracion_sat["nivel_alerta"],
            "alertas": alertas,
            "sintesis": f"Pronóstico satelital activo (sin datos NWP). Probabilidad de lluvia estimada: {prob_lluvia_sat}%.",
        }

    curr = meteo_raw.get("current", {})
    hourly = meteo_raw.get("hourly", {})
    daily = meteo_raw.get("daily", {})

    h_times = hourly.get("time", [])
    idx_now = _encontrar_indice_actual_horario(h_times, curr.get("time"))

    # Tendencia barométrica (últimas 3h y próximas 12h) para detectar frentes y ciclogénesis
    pres_arr = hourly.get("pressure_msl", [])
    p_now = _valor_seguro(pres_arr, idx_now, curr.get("pressure_msl"))
    p_prev3 = _valor_seguro(pres_arr, idx_now - 3, p_now)
    p_fut12 = _valor_seguro(pres_arr, idx_now + 12, p_now)

    delta_3h = round(float(p_now - p_prev3), 1) if (p_now is not None and p_prev3 is not None) else None
    delta_12h = round(float(p_fut12 - p_now), 1) if (p_now is not None and p_fut12 is not None) else None

    if delta_12h is not None and delta_12h <= -6.0:
        interp_pres = "DESCENSO BAROMÉTRICO RÁPIDO: Acercamiento de frente activo o ciclogénesis."
        alertas.append(
            {
                "tipo": "SISTEMA FRONTAL / BAJA PRESIÓN",
                "severidad": "ALTA",
                "detalle": f"Caída barométrica prevista de {delta_12h:+.1f} hPa en las próximas 12h.",
            }
        )
    elif delta_12h is not None and delta_12h <= -3.0:
        interp_pres = "PRESIÓN EN DESCENSO: Inestabilización gradual / aproximación de vaguada."
    elif delta_12h is not None and delta_12h >= 4.0:
        interp_pres = "ASCENSO BAROMÉTRICO MARCADO: Ingreso de alta presión / aire más seco y estable."
    else:
        interp_pres = "PRESIÓN ESTABLE: Sin cambios frontales abruptos inmediatos."

    # Nowcasting horario (próximas 6 horas)
    nowcast_6h = []
    for offset in range(1, 7):
        j = idx_now + offset
        if j >= len(h_times):
            break
        nowcast_6h.append(
            {
                "hora": h_times[j],
                "offset_h": offset,
                "temp_c": _valor_seguro(hourly.get("temperature_2m"), j),
                "sensacion_c": _valor_seguro(hourly.get("apparent_temperature"), j),
                "humedad_pct": _valor_seguro(hourly.get("relative_humidity_2m"), j),
                "prob_lluvia_pct": _valor_seguro(hourly.get("precipitation_probability"), j, 0),
                "lluvia_mm": _valor_seguro(hourly.get("precipitation"), j, 0.0),
                "viento_kmh": _valor_seguro(hourly.get("wind_speed_10m"), j),
                "rafagas_kmh": _valor_seguro(hourly.get("wind_gusts_10m"), j),
                "presion_hpa": _valor_seguro(hourly.get("pressure_msl"), j),
                "cape": _valor_seguro(hourly.get("cape"), j, 0.0),
                "nubosidad_pct": _valor_seguro(hourly.get("cloud_cover"), j),
                "condicion": describir_codigo_wmo(_valor_seguro(hourly.get("weather_code"), j)),
            }
        )

    # Ventana de las próximas 72 horas para estadísticas sinópticas
    s72 = slice(idx_now, min(len(h_times), idx_now + 72))
    prec_72h = _suma_segura(hourly.get("precipitation", [])[s72])
    prob_max_72h = max([v for v in hourly.get("precipitation_probability", [])[s72] if v is not None] or [0])
    cape_max_72h = max([v for v in hourly.get("cape", [])[s72] if v is not None] or [0.0])
    rafaga_max_72h = max([v for v in hourly.get("wind_gusts_10m", [])[s72] if v is not None] or [0.0])
    temp_max_72h = max([v for v in hourly.get("temperature_2m", [])[s72] if v is not None] or [0.0])
    temp_min_72h = min([v for v in hourly.get("temperature_2m", [])[s72] if v is not None] or [0.0])
    uv_max_72h = max([v for v in hourly.get("uv_index", [])[s72] if v is not None] or [0.0])

    # Pronóstico diario (solo días presentes y futuros)
    d_times = daily.get("time", [])
    fecha_hoy = (curr.get("time") or datetime.now().strftime("%Y-%m-%d"))[:10]
    idx_hoy = 0
    for i, d_str in enumerate(d_times):
        if d_str >= fecha_hoy:
            idx_hoy = i
            break

    pronostico_diario = []
    for i in range(idx_hoy, len(d_times)):
        sun_sec = _valor_seguro(daily.get("sunshine_duration"), i, 0.0) or 0.0
        pronostico_diario.append(
            {
                "fecha": d_times[i],
                "condicion": describir_codigo_wmo(_valor_seguro(daily.get("weather_code"), i)),
                "weather_code": _valor_seguro(daily.get("weather_code"), i),
                "temp_min_c": _valor_seguro(daily.get("temperature_2m_min"), i),
                "temp_max_c": _valor_seguro(daily.get("temperature_2m_max"), i),
                "sensacion_min_c": _valor_seguro(daily.get("apparent_temperature_min"), i),
                "sensacion_max_c": _valor_seguro(daily.get("apparent_temperature_max"), i),
                "lluvia_mm": _valor_seguro(daily.get("precipitation_sum"), i, 0.0),
                "prob_lluvia_pct": _valor_seguro(daily.get("precipitation_probability_max"), i, 0),
                "viento_max_kmh": _valor_seguro(daily.get("wind_speed_10m_max"), i),
                "rafagas_max_kmh": _valor_seguro(daily.get("wind_gusts_10m_max"), i),
                "uv_max": _valor_seguro(daily.get("uv_index_max"), i),
                "et0_mm": _valor_seguro(daily.get("et0_fao_evapotranspiration"), i, 0.0),
                "horas_sol": round(float(sun_sec) / 3600.0, 1),
            }
        )

    # Alertas meteorológicas integradas (NWP + GOES-19)
    celdas_glm = metricas_sat.get("celdas_electricas", 0) or 0
    if cape_max_72h >= 1200 or celdas_glm >= 3 or any(
        (d.get("weather_code") or 0) >= 95 for d in pronostico_diario[:3]
    ):
        alertas.append(
            {
                "tipo": "TORMENTAS ELÉCTRICAS / CONVECCIÓN",
                "severidad": "ALTA" if (cape_max_72h >= 1800 or celdas_glm >= 5) else "MODERADA",
                "detalle": f"CAPE pico {cape_max_72h:.0f} J/kg en 72h y {celdas_glm} celda(s) GLM activas.",
            }
        )

    lluvia_24h_max = max([d["lluvia_mm"] for d in pronostico_diario[:3]] or [0.0])
    if lluvia_24h_max >= 30.0 or prec_72h >= 60.0:
        alertas.append(
            {
                "tipo": "LLUVIAS INTENSAS / ANEGAMIENTO",
                "severidad": "ALTA" if lluvia_24h_max >= 50.0 else "MODERADA",
                "detalle": f"Acumulado previsto de {prec_72h:.1f} mm en 72h (pico diario {lluvia_24h_max:.1f} mm).",
            }
        )

    if rafaga_max_72h >= 60.0:
        alertas.append(
            {
                "tipo": "VIENTOS FUERTES / RÁFAGAS",
                "severidad": "ALTA" if rafaga_max_72h >= 85.0 else "MODERADA",
                "detalle": f"Ráfagas estimadas de hasta {rafaga_max_72h:.0f} km/h en las próximas 72h.",
            }
        )

    if temp_max_72h >= 35.0:
        alertas.append(
            {
                "tipo": "CALOR EXTREMO / ESTRÉS TÉRMICO",
                "severidad": "ALTA" if temp_max_72h >= 38.0 else "MODERADA",
                "detalle": f"Temperatura máxima prevista de {temp_max_72h:.1f} °C en 72h.",
            }
        )

    if temp_min_72h <= 2.0:
        alertas.append(
            {
                "tipo": "HELADAS / FRÍO INTENSO",
                "severidad": "ALTA" if temp_min_72h <= -2.0 else "MODERADA",
                "detalle": f"Temperatura mínima prevista de {temp_min_72h:.1f} °C (riesgo de helada agrometeorológica).",
            }
        )

    if uv_max_72h >= 8.0:
        alertas.append(
            {
                "tipo": "RADIACIÓN UV MUY ALTA / EXTREMA",
                "severidad": "MODERADA" if uv_max_72h < 11.0 else "ALTA",
                "detalle": f"Índice UV máximo de {uv_max_72h:.1f}. Usar protección solar entre 10:00 y 16:00.",
            }
        )

    # Índice de riesgo meteorológico fusionado (0-100)
    score_nwp = 0.0
    score_nwp += min(30.0, cape_max_72h / 60.0)
    score_nwp += min(25.0, prec_72h * 0.45)
    score_nwp += min(20.0, max(0.0, rafaga_max_72h - 25.0) * 0.35)
    score_nwp += min(15.0, abs(min(0.0, delta_12h or 0.0)) * 2.2)
    score_nwp += 10.0 if (temp_max_72h >= 36.0 or temp_min_72h <= 0.0) else 0.0
    score_nwp = min(100.0, score_nwp)

    if metricas_sat.get("productos_disponibles", 0) > 0:
        indice_fusion = round(0.45 * valoracion_sat["indice_severidad"] + 0.55 * score_nwp, 1)
    else:
        indice_fusion = round(score_nwp, 1)

    if indice_fusion >= 65:
        nivel_riesgo = "ALTO / SEVERO"
    elif indice_fusion >= 38:
        nivel_riesgo = "MODERADO / PRECAUCIÓN"
    elif indice_fusion >= 18:
        nivel_riesgo = "BAJO / VARIABLE"
    else:
        nivel_riesgo = "ESTABLE / FAVORABLE"

    actual = {
        "hora_local": curr.get("time"),
        "condicion": describir_codigo_wmo(curr.get("weather_code")),
        "temp_c": curr.get("temperature_2m"),
        "sensacion_c": curr.get("apparent_temperature"),
        "humedad_pct": curr.get("relative_humidity_2m"),
        "punto_rocio_c": _valor_seguro(hourly.get("dew_point_2m"), idx_now),
        "presion_hpa": curr.get("pressure_msl"),
        "viento_kmh": curr.get("wind_speed_10m"),
        "rafagas_kmh": curr.get("wind_gusts_10m"),
        "viento_dir_deg": curr.get("wind_direction_10m"),
        "viento_dir_txt": _direccion_viento_texto(curr.get("wind_direction_10m")),
        "nubosidad_pct": curr.get("cloud_cover"),
        "lluvia_actual_mm": curr.get("precipitation", 0.0),
        "cape_actual": _valor_seguro(hourly.get("cape"), idx_now, 0.0),
        "vpd_kpa": _valor_seguro(hourly.get("vapour_pressure_deficit"), idx_now),
        "humedad_suelo_m3": _valor_seguro(hourly.get("soil_moisture_0_to_7cm"), idx_now),
    }

    sintesis = (
        f"Actual: {actual['temp_c']} °C ({actual['condicion']}), HR {actual['humedad_pct']}%, "
        f"viento {actual['viento_kmh']} km/h ({actual['viento_dir_txt']}), presión {actual['presion_hpa']} hPa. "
        f"En 72h: mín {temp_min_72h:.1f} °C / máx {temp_max_72h:.1f} °C, lluvia acumulada {prec_72h:.1f} mm "
        f"(prob. máx {prob_max_72h}%), ráfagas hasta {rafaga_max_72h:.0f} km/h."
    )

    return {
        "disponible_nwp": True,
        "fuente": meteo_raw.get("_fuente", "OPEN_METEO_NWP"),
        "idx_actual_horario": idx_now,
        "idx_hoy_diario": idx_hoy,
        "actual": actual,
        "tendencia_barometrica": {
            "delta_3h_hpa": delta_3h,
            "delta_12h_hpa": delta_12h,
            "interpretacion": interp_pres,
        },
        "nowcasting_6h": nowcast_6h,
        "pronostico_diario": pronostico_diario,
        "resumen_72h": {
            "precipitacion_total_mm": prec_72h,
            "prob_lluvia_max_pct": int(prob_max_72h),
            "cape_max": round(float(cape_max_72h), 1),
            "rafaga_max_kmh": round(float(rafaga_max_72h), 1),
            "temp_min_c": round(float(temp_min_72h), 1),
            "temp_max_c": round(float(temp_max_72h), 1),
            "uv_max": round(float(uv_max_72h), 1),
        },
        "indice_riesgo_meteorologico": indice_fusion,
        "nivel_riesgo_meteorologico": nivel_riesgo,
        "alertas": alertas,
        "sintesis": sintesis,
    }


# ==============================================================================
# 3. DIAGNÓSTICO Y TENDENCIA CLIMÁTICA (BALANCE HÍDRICO, SEQUÍA, ANOMALÍA TÉRMICA)
# ==============================================================================
def analizar_estado_climatico(
    meteo_raw: dict | None,
    prediccion_tiempo: dict,
    metricas_sat: dict,
) -> dict:
    """
    Analiza la ventana retrospectiva (hasta 30 días) y futura (7 días) para diagnosticar
    balance hídrico (P - ET0), humedad de suelo, sequía/superávit y tendencia térmica.
    """
    if not meteo_raw or not prediccion_tiempo.get("disponible_nwp"):
        ndvi = metricas_sat.get("pseudo_ndvi_medio")
        estado = "SIN TELEMETRÍA CLIMÁTICA NWP"
        if ndvi is not None and ndvi < 0.08:
            estado = "ESTRÉS HÍDRICO SATELITAL (PSEUDO-NDVI BAJO)"
        return {
            "disponible": False,
            "estado_hidrico": estado,
            "tendencia_termica": "N/D",
            "hallazgos": ["No se pudieron descargar datos climáticos de 30 días; análisis basado solo en satélite."],
        }

    daily = meteo_raw.get("daily", {})
    idx_hoy = prediccion_tiempo.get("idx_hoy_diario", 0)

    d_times = daily.get("time", [])
    d_prec = daily.get("precipitation_sum", [])
    d_et0 = daily.get("et0_fao_evapotranspiration", [])
    d_tmax = daily.get("temperature_2m_max", [])
    d_tmin = daily.get("temperature_2m_min", [])

    # Ventana pasada (hasta 30 días previos)
    p_pasado = d_prec[:idx_hoy]
    et0_pasado = d_et0[:idx_hoy]
    dias_hist = len(p_pasado)

    lluvia_hist_mm = _suma_segura(p_pasado)
    et0_hist_mm = _suma_segura(et0_pasado)
    balance_hist_mm = round(lluvia_hist_mm - et0_hist_mm, 1)
    indice_aridez = round(lluvia_hist_mm / max(1.0, et0_hist_mm), 2)

    # Ventana futura (próximos 7 días)
    p_fut = d_prec[idx_hoy : idx_hoy + 7]
    et0_fut = d_et0[idx_hoy : idx_hoy + 7]
    lluvia_fut_mm = _suma_segura(p_fut)
    et0_fut_mm = _suma_segura(et0_fut)
    balance_fut_mm = round(lluvia_fut_mm - et0_fut_mm, 1)

    # Tendencia térmica (últimos 7 días vs días anteriores, y proyección próxima semana)
    t_medias_hist = [
        (mx + mn) / 2.0
        for mx, mn in zip(d_tmax[:idx_hoy], d_tmin[:idx_hoy])
        if mx is not None and mn is not None
    ]
    t_medias_fut = [
        (mx + mn) / 2.0
        for mx, mn in zip(d_tmax[idx_hoy : idx_hoy + 7], d_tmin[idx_hoy : idx_hoy + 7])
        if mx is not None and mn is not None
    ]

    t_media_30d = _media_segura(t_medias_hist)
    t_media_7d_rec = _media_segura(t_medias_hist[-7:]) if len(t_medias_hist) >= 7 else t_media_30d
    t_media_7d_fut = _media_segura(t_medias_fut)

    anomalia_rec = (
        round(t_media_7d_rec - t_media_30d, 1)
        if (t_media_7d_rec is not None and t_media_30d is not None)
        else 0.0
    )
    anomalia_fut = (
        round(t_media_7d_fut - t_media_30d, 1)
        if (t_media_7d_fut is not None and t_media_30d is not None)
        else 0.0
    )

    if anomalia_fut >= 2.0:
        tendencia_termica = f"CALENTAMIENTO PROYECTADO ({anomalia_fut:+.1f} °C sobre la media de {dias_hist}d)"
    elif anomalia_fut <= -2.0:
        tendencia_termica = f"ENFRIAMIENTO PROYECTADO ({anomalia_fut:+.1f} °C bajo la media de {dias_hist}d)"
    else:
        tendencia_termica = f"RÉGIMEN TÉRMICO ESTABLE ({anomalia_fut:+.1f} °C vs media de {dias_hist}d)"

    # Clasificación hídrica y de sequía
    humedad_suelo = prediccion_tiempo["actual"].get("humedad_suelo_m3")
    if indice_aridez < 0.25 and balance_hist_mm < -50:
        estado_hidrico = "SEQUÍA SEVERA / DÉFICIT HÍDRICO CRÍTICO"
    elif indice_aridez < 0.55 and balance_hist_mm < -20:
        estado_hidrico = "DÉFICIT HÍDRICO / ESTRÉS MODERADO"
    elif indice_aridez > 1.35 and lluvia_hist_mm > 90:
        estado_hidrico = "SUPERÁVIT HÍDRICO / RIESGO DE SATURACIÓN"
    else:
        estado_hidrico = "EQUILIBRIO HÍDRICO NORMAL"

    # Proyección de evolución hídrica a 7 días
    if balance_fut_mm > 15.0:
        proyeccion_hidrica = f"RECUPERACIÓN / RECARGA HÍDRICA PREVISTA (+{balance_fut_mm:.1f} mm netos en 7 días)."
    elif balance_fut_mm < -20.0:
        proyeccion_hidrica = f"AGRAVAMIENTO DEL DÉFICIT HÍDRICO ({balance_fut_mm:.1f} mm netos en 7 días)."
    else:
        proyeccion_hidrica = f"BALANCE HÍDRICO SEMANAL ESTABLE ({balance_fut_mm:+.1f} mm netos en 7 días)."

    hallazgos = [
        f"Balance hídrico últimos {dias_hist} días: Lluvia {lluvia_hist_mm:.1f} mm vs ET0 {et0_hist_mm:.1f} mm "
        f"(Saldo: {balance_hist_mm:+.1f} mm | Relación P/ET0: {indice_aridez:.2f}).",
        f"Proyección hídrica próximos 7 días: Lluvia {lluvia_fut_mm:.1f} mm vs ET0 {et0_fut_mm:.1f} mm. {proyeccion_hidrica}",
        f"Temperatura media {dias_hist}d: {t_media_30d} °C | Últimos 7d: {t_media_7d_rec} °C ({anomalia_rec:+.1f} °C) | "
        f"Próximos 7d: {t_media_7d_fut} °C ({anomalia_fut:+.1f} °C).",
    ]
    if humedad_suelo is not None:
        nivel_suelo = "SECO" if humedad_suelo < 0.16 else ("ÓPTIMO" if humedad_suelo < 0.34 else "SATURADO")
        hallazgos.append(f"Humedad superficial del suelo (0-7 cm): {humedad_suelo:.3f} m³/m³ ({nivel_suelo}).")

    ndvi = metricas_sat.get("pseudo_ndvi_medio")
    if ndvi is not None:
        hallazgos.append(
            f"Validación satelital GOES-19: Pseudo-NDVI = {ndvi:.3f} "
            f"(vegetación activa {metricas_sat.get('vegetacion_vigorosa_pct', 0)}%, "
            f"estrés superficial {metricas_sat.get('suelo_arido_estres_pct', 0)}%)."
        )

    return {
        "disponible": True,
        "dias_historicos": dias_hist,
        "fechas_historicas": d_times[:idx_hoy],
        "lluvia_diaria_hist": p_pasado,
        "et0_diaria_hist": et0_pasado,
        "lluvia_hist_mm": lluvia_hist_mm,
        "et0_hist_mm": et0_hist_mm,
        "balance_hist_mm": balance_hist_mm,
        "indice_aridez_p_et0": indice_aridez,
        "lluvia_fut_7d_mm": lluvia_fut_mm,
        "et0_fut_7d_mm": et0_fut_mm,
        "balance_fut_7d_mm": balance_fut_mm,
        "humedad_suelo_m3": humedad_suelo,
        "temp_media_hist_c": t_media_30d,
        "temp_media_7d_fut_c": t_media_7d_fut,
        "anomalia_termica_fut_c": anomalia_fut,
        "estado_hidrico": estado_hidrico,
        "proyeccion_hidrica": proyeccion_hidrica,
        "tendencia_termica": tendencia_termica,
        "hallazgos": hallazgos,
    }


# ==============================================================================
# 4. PREDICCIÓN AMBIENTAL, CALIDAD DEL AIRE Y PELIGRO DE INCENDIOS
# ==============================================================================
def predecir_estado_ambiental(
    aire_raw: dict | None,
    prediccion_tiempo: dict,
    estado_climatico: dict,
    metricas_sat: dict,
) -> dict:
    """
    Fusiona calidad del aire CAMS (AQI, PM2.5, PM10, O3, NO2, SO2, polvo) con
    riesgo meteorológico de incendios (FWI/VPD) y teledetección GOES-19 (focos de calor,
    humo, polvo, NDVI, nieve/hielo y ozono).
    """
    hallazgos: list[str] = []
    recomendaciones: list[str] = []

    # A. Calidad del aire numérica (CAMS / Open-Meteo)
    aqi_actual = None
    aqi_eu_actual = None
    aqi_pico_72h = None
    hora_pico_aqi = None
    pm25_actual = None
    pm10_actual = None
    o3_actual = None
    no2_actual = None
    polvo_cams = None
    aod_actual = None
    contaminante_dominante = "N/D"
    serie_aq_72h = {"time": [], "us_aqi": [], "pm2_5": [], "pm10": [], "dust": []}

    if aire_raw:
        c_aq = aire_raw.get("current", {})
        h_aq = aire_raw.get("hourly", {})

        aqi_actual = c_aq.get("us_aqi")
        aqi_eu_actual = c_aq.get("european_aqi")
        pm25_actual = c_aq.get("pm2_5")
        pm10_actual = c_aq.get("pm10")
        o3_actual = c_aq.get("ozone")
        no2_actual = c_aq.get("nitrogen_dioxide")
        polvo_cams = c_aq.get("dust")
        aod_actual = c_aq.get("aerosol_optical_depth")

        h_times = h_aq.get("time", [])
        idx_aq = _encontrar_indice_actual_horario(h_times, c_aq.get("time"))
        s72 = slice(idx_aq, min(len(h_times), idx_aq + 72))

        aq_us_72 = h_aq.get("us_aqi", [])[s72]
        t_72 = h_times[s72]
        serie_aq_72h = {
            "time": t_72,
            "us_aqi": aq_us_72,
            "pm2_5": h_aq.get("pm2_5", [])[s72],
            "pm10": h_aq.get("pm10", [])[s72],
            "dust": h_aq.get("dust", [])[s72],
        }

        validos = [(val, t_72[i]) for i, val in enumerate(aq_us_72) if val is not None]
        if validos:
            aqi_pico_72h, hora_pico_aqi = max(validos, key=lambda x: x[0])

        # Contaminante dominante aproximado (razón contra umbrales OMS/EPA)
        razones = {
            "PM2.5": (pm25_actual or 0.0) / 15.0,
            "PM10": (pm10_actual or 0.0) / 45.0,
            "Ozono (O3)": (o3_actual or 0.0) / 100.0,
            "NO2": (no2_actual or 0.0) / 25.0,
            "Polvo Mineral": (polvo_cams or 0.0) / 50.0,
        }
        contaminante_dominante = max(razones, key=razones.get)

    cat_aqi_actual, rec_aqi = _clasificar_aqi_us(aqi_actual)
    cat_aqi_pico, _ = _clasificar_aqi_us(aqi_pico_72h)
    if aqi_actual is not None:
        hallazgos.append(
            f"Calidad del aire actual: US AQI {aqi_actual} ({cat_aqi_actual}) | EU AQI {aqi_eu_actual} | "
            f"PM2.5: {pm25_actual} µg/m³ | PM10: {pm10_actual} µg/m³ | O3: {o3_actual} µg/m³."
        )
        if aqi_pico_72h is not None:
            hallazgos.append(
                f"Pronóstico calidad del aire 72h: pico previsto de US AQI {aqi_pico_72h} ({cat_aqi_pico}) "
                f"alrededor de {hora_pico_aqi} (dominante: {contaminante_dominante})."
            )
        recomendaciones.append(rec_aqi)

    # B. Índice de Peligro de Incendios (0-100) fusionando NWP + clima + GOES-19
    actual_met = prediccion_tiempo.get("actual", {})
    res72 = prediccion_tiempo.get("resumen_72h", {})
    temp_ref = res72.get("temp_max_c") if res72.get("temp_max_c") is not None else actual_met.get("temp_c")
    rh_ref = actual_met.get("humedad_pct")
    viento_ref = res72.get("rafaga_max_kmh") or actual_met.get("viento_kmh") or 0.0
    vpd_ref = actual_met.get("vpd_kpa") or 0.0
    aridez = estado_climatico.get("indice_aridez_p_et0", 0.8) if estado_climatico.get("disponible") else 0.8
    focos_sat = metricas_sat.get("nucleos_calor", 0) or 0
    humo_sat = metricas_sat.get("pluma_humo_aerosol_pct", 0.0) or 0.0

    fire_score = 0.0
    if temp_ref is not None:
        fire_score += min(25.0, max(0.0, (float(temp_ref) - 15.0) * 1.1))
    if rh_ref is not None:
        fire_score += min(25.0, max(0.0, (70.0 - float(rh_ref)) * 0.55))
    fire_score += min(18.0, max(0.0, float(viento_ref) - 15.0) * 0.35)
    fire_score += min(12.0, float(vpd_ref) * 4.5)
    if aridez < 0.6:
        fire_score += min(15.0, (0.6 - aridez) * 30.0)
    if focos_sat > 0:
        fire_score += min(25.0, 10.0 + focos_sat * 4.0)
    if humo_sat > 2.0:
        fire_score += min(10.0, humo_sat * 1.5)
    if (res72.get("precipitacion_total_mm") or 0.0) >= 15.0:
        fire_score *= 0.65

    indice_incendio = round(min(100.0, fire_score), 1)
    if indice_incendio >= 75:
        nivel_incendio = "EXTREMO"
        recomendaciones.append("Riesgo EXTREMO de incendios: prohibición absoluta de quemas y máxima alerta forestal.")
    elif indice_incendio >= 50:
        nivel_incendio = "ALTO"
        recomendaciones.append("Riesgo ALTO de incendios: evitar quemas rurales y vigilar focos de calor.")
    elif indice_incendio >= 28:
        nivel_incendio = "MODERADO"
    else:
        nivel_incendio = "BAJO"

    hallazgos.append(
        f"Índice de peligro de incendios: {indice_incendio}/100 ({nivel_incendio}) | "
        f"Focos GOES-19: {focos_sat} | Humo B01: {humo_sat}% | VPD: {vpd_ref} kPa."
    )

    # C. Integración ecológica GOES-19 (NDVI, polvo, nieve/hielo, ozono)
    polvo_sat = metricas_sat.get("polvo_ceniza_pct", 0.0) or 0.0
    nieve_sat = metricas_sat.get("nieve_hielo_pct")
    ozono_sat = metricas_sat.get("intrusion_ozono_pct", 0.0) or 0.0
    ndvi = metricas_sat.get("pseudo_ndvi_medio")

    if polvo_sat > 3.5 or (polvo_cams or 0.0) > 60.0:
        hallazgos.append(
            f"Polvo mineral / aerosoles elevados: Dust RGB GOES-19 = {polvo_sat}% | CAMS Dust = {polvo_cams} µg/m³."
        )
    if nieve_sat is not None and nieve_sat > 1.0:
        hallazgos.append(f"Criósfera superficial activa: {nieve_sat}% de cobertura nival/glaciar (Banda 05).")
    if ozono_sat > 15.0:
        hallazgos.append(f"Intrusión estratosférica de ozono detectada en {ozono_sat}% del área (Banda 12).")
    if ndvi is not None:
        hallazgos.append(
            f"Estado vegetal GOES-19: Pseudo-NDVI = {ndvi:.3f} "
            f"(vigorosa: {metricas_sat.get('vegetacion_vigorosa_pct', 0)}% | estrés: {metricas_sat.get('suelo_arido_estres_pct', 0)}%)."
        )

    # Estado ambiental consolidado
    if (aqi_actual or 0) > 150 or indice_incendio >= 75 or (focos_sat > 0 and humo_sat > 2.5):
        estado_ambiental = "ALERTA AMBIENTAL CRÍTICA"
    elif (aqi_actual or 0) > 100 or indice_incendio >= 50 or polvo_sat > 4.0:
        estado_ambiental = "PRECAUCIÓN AMBIENTAL"
    elif estado_climatico.get("disponible") and "SEQUÍA" in estado_climatico.get("estado_hidrico", ""):
        estado_ambiental = "ESTRÉS HÍDRICO / VULNERABILIDAD ECOLÓGICA"
    else:
        estado_ambiental = "NORMAL / FAVORABLE"

    if not recomendaciones:
        recomendaciones.append("Condiciones ambientales estables; sin restricciones sanitarias o ecológicas relevantes.")

    return {
        "disponible_cams": aire_raw is not None,
        "estado_ambiental": estado_ambiental,
        "calidad_aire": {
            "us_aqi_actual": aqi_actual,
            "eu_aqi_actual": aqi_eu_actual,
            "categoria_actual": cat_aqi_actual,
            "us_aqi_pico_72h": aqi_pico_72h,
            "categoria_pico_72h": cat_aqi_pico,
            "hora_pico_72h": hora_pico_aqi,
            "contaminante_dominante": contaminante_dominante,
            "pm2_5": pm25_actual,
            "pm10": pm10_actual,
            "ozone": o3_actual,
            "no2": no2_actual,
            "dust": polvo_cams,
            "aod": aod_actual,
            "serie_72h": serie_aq_72h,
        },
        "riesgo_incendios": {
            "indice": indice_incendio,
            "nivel": nivel_incendio,
            "focos_satelitales": focos_sat,
            "humo_pct": humo_sat,
        },
        "hallazgos": hallazgos,
        "recomendaciones": recomendaciones,
    }


# ==============================================================================
# 5. PROYECCIÓN SATELITAL + BASE HISTÓRICA LOCAL + AUDITORÍA DE PRONÓSTICOS
# ==============================================================================
def evaluar_pronostico_anterior(
    registros_locales: list[dict],
    ahora_dt: datetime,
    indice_actual: float,
    temp_actual: float | None,
    metricas_sat: dict,
    dx: float,
    dy: float,
    direccion_flujo: str,
) -> dict:
    """
    Compara el estado actual (satelital + temperatura) con la última predicción guardada
    en la base local y evalúa alertas de desplazamiento nuboso.
    """
    nubosidad = metricas_sat.get("cobertura_nubosa_pct", 0.0) or 0.0
    topes_frios = metricas_sat.get("topes_frios_b13_pct", 0.0) or 0.0
    topes_ext = metricas_sat.get("topes_extremos_b13_pct", 0.0) or 0.0
    celdas_rayos = metricas_sat.get("celdas_electricas", 0) or 0

    velocidad_px = float(np.hypot(dx, dy))
    alertas_movimiento = []
    if velocidad_px >= 12.0 and (nubosidad > 25.0 or topes_frios > 3.0):
        alertas_movimiento.append(
            f"DESPLAZAMIENTO RÁPIDO ({velocidad_px:.1f} px/captura): {direccion_flujo} con masa nubosa densa ({nubosidad}%)."
        )
    elif velocidad_px >= 6.0 and (topes_frios > 2.0 or celdas_rayos > 0):
        alertas_movimiento.append(
            f"ADVECCIÓN CONVECTIVA ACTIVA: Núcleos desplazándose ({direccion_flujo}, {velocidad_px:.1f} px/captura)."
        )
    elif topes_ext > 1.0 and velocidad_px < 4.0:
        alertas_movimiento.append(
            "ANCLAJE / ESTACIONARIEDAD CONVECTIVA: Topes muy fríos con bajo desplazamiento (riesgo de lluvias acumuladas)."
        )
    else:
        alertas_movimiento.append(f"Movimiento nuboso regular ({direccion_flujo}).")

    if not registros_locales:
        return {
            "tiene_previo": False,
            "veredicto_pronostico": "Primera ejecución en esta región: se establece la línea base histórica.",
            "alertas_movimiento": alertas_movimiento,
        }

    ultimo = registros_locales[-1]
    try:
        dt_prev = datetime.fromisoformat(ultimo["timestamp"])
        if dt_prev.tzinfo is None:
            dt_prev = dt_prev.replace(tzinfo=ahora_dt.tzinfo)
        horas_transcurridas = max(0.05, (ahora_dt - dt_prev).total_seconds() / 3600.0)
    except Exception:
        horas_transcurridas = 1.0

    indice_prev = ultimo.get("indice_riesgo", ultimo.get("indice_severidad", indice_actual))
    proys_prev = ultimo.get("proyecciones_emitidas", {})
    objetivo_esperado = indice_prev
    etiqueta_plazo = "base"

    if proys_prev:
        mejor_diff = float("inf")
        for k_plazo, val_p in proys_prev.items():
            try:
                h_p = float(k_plazo.replace("+", "").replace("h", ""))
                if abs(h_p - horas_transcurridas) < mejor_diff:
                    mejor_diff = abs(h_p - horas_transcurridas)
                    objetivo_esperado = float(val_p)
                    etiqueta_plazo = k_plazo
            except ValueError:
                continue

    error_idx = indice_actual - objetivo_esperado
    if abs(error_idx) <= 6.0:
        precision_txt = f"PRONÓSTICO PREVIO CUMPLIDO (desvío {error_idx:+.1f} pts vs {etiqueta_plazo})."
    elif error_idx > 6.0:
        precision_txt = f"INTENSIFICACIÓN MAYOR A LO PREVISTO ({error_idx:+.1f} pts sobre {objetivo_esperado}/100)."
    else:
        precision_txt = f"EVOLUCIÓN MÁS BENIGNA ({error_idx:+.1f} pts bajo {objetivo_esperado}/100)."

    nota_temp = ""
    temp_prev_pred = ultimo.get("temp_prevista_6h")
    if temp_actual is not None and temp_prev_pred is not None and 2.0 <= horas_transcurridas <= 10.0:
        err_t = temp_actual - temp_prev_pred
        nota_temp = f" | Error térmico vs pronóstico previo: {err_t:+.1f} °C."

    veredicto = (
        f"Hace {horas_transcurridas:.1f}h el riesgo era {indice_prev}/100 (ahora {indice_actual}/100). "
        f"{precision_txt}{nota_temp}"
    )

    return {
        "tiene_previo": True,
        "veredicto_pronostico": veredicto,
        "alertas_movimiento": alertas_movimiento,
    }


def ejecutar_prediccion_temporal_y_auditoria(
    nombre_region: str,
    bbox_norm: tuple[float, float, float, float],
    lat: float,
    lon: float,
    horizonte: dict,
    metricas_sat: dict,
    prediccion_tiempo: dict,
    img_b13_roi: np.ndarray | None,
    usar_archivo_noaa: bool = True,
    guardar_historial: bool = True,
    silencioso: bool = False,
) -> dict:
    """
    Combina base histórica local + archivo NOAA STAR + flujo óptico para proyectar
    el índice de riesgo meteorológico, auditar el pronóstico previo y persistir historial.
    """
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    historial_local: dict = {}
    if guardar_historial and os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                historial_local = json.load(f)
        except Exception:
            historial_local = {}

    registros_locales = historial_local.get(nombre_region, [])
    ahora_dt = datetime.now().astimezone()
    ventana_hrs = horizonte["ventana_busqueda_horas"]
    indice_actual = prediccion_tiempo["indice_riesgo_meteorologico"]

    # 1. Cinemática espacial GOES-19 (flujo óptico)
    dx, dy, direccion_flujo = 0.0, 0.0, "Sin frame satelital previo"
    if img_b13_roi is not None:
        if os.path.exists(LAST_FRAME_CACHE):
            try:
                prev_data = np.load(LAST_FRAME_CACHE, allow_pickle=True).item()
                if prev_data.get("region") == nombre_region:
                    dx, dy, direccion_flujo = estimar_vector_desplazamiento(prev_data["img"], img_b13_roi)
            except Exception:
                pass
        if guardar_historial:
            try:
                np.save(LAST_FRAME_CACHE, {"region": nombre_region, "img": img_b13_roi})
            except Exception:
                pass

    # 2. Recuperar serie histórica local (separación mínima 15 min para evitar derivadas inestables)
    serie_combinada = []
    for reg in registros_locales:
        try:
            dt_reg = datetime.fromisoformat(reg["timestamp"])
            if dt_reg.tzinfo is None:
                dt_reg = dt_reg.replace(tzinfo=ahora_dt.tzinfo)
            diff_h = (ahora_dt - dt_reg).total_seconds() / 3600.0
            if 0.25 <= diff_h <= ventana_hrs:
                serie_combinada.append(
                    {
                        "horas_atras": -diff_h,
                        "indice": reg.get("indice_riesgo", reg.get("indice_severidad", 0.0)),
                        "topes_extremos": reg.get("metricas_sat", {}).get("topes_extremos_b13_pct", 0.0),
                        "nubosidad": reg.get("metricas_sat", {}).get("cobertura_nubosa_pct", 0.0),
                        "ndvi": reg.get("metricas_sat", {}).get("pseudo_ndvi_medio"),
                        "nieve": reg.get("metricas_sat", {}).get("nieve_hielo_pct"),
                        "focos": reg.get("metricas_sat", {}).get("nucleos_calor", 0),
                        "origen": "BASE_LOCAL",
                    }
                )
        except Exception:
            continue

    # 3. Complementar con archivo histórico de NOAA STAR si hace falta
    if usar_archivo_noaa and len(serie_combinada) < 3:
        muestras_noaa = rastrear_archivo_historico_noaa(
            ventana_hrs, bbox_norm, lat=lat, lon=lon, silencioso=silencioso
        )
        for m_noaa in muestras_noaa:
            dt_noaa = datetime.fromisoformat(m_noaa["timestamp"])
            diff_h = (ahora_dt - dt_noaa).total_seconds() / 3600.0
            if diff_h >= 0.25:
                serie_combinada.append(
                    {
                        "horas_atras": -diff_h,
                        "indice": m_noaa["indice_severidad"],
                        "topes_extremos": m_noaa["metricas"].get("topes_extremos_b13_pct", 0.0),
                        "nubosidad": m_noaa["metricas"].get("cobertura_nubosa_pct", 0.0),
                        "ndvi": m_noaa["metricas"].get("pseudo_ndvi_medio"),
                        "nieve": m_noaa["metricas"].get("nieve_hielo_pct"),
                        "focos": 0,
                        "origen": "NOAA_ARCHIVE",
                    }
                )

    serie_combinada.append(
        {
            "horas_atras": 0.0,
            "indice": indice_actual,
            "topes_extremos": metricas_sat.get("topes_extremos_b13_pct", 0.0),
            "nubosidad": metricas_sat.get("cobertura_nubosa_pct", 0.0),
            "ndvi": metricas_sat.get("pseudo_ndvi_medio"),
            "nieve": metricas_sat.get("nieve_hielo_pct"),
            "focos": metricas_sat.get("nucleos_calor", 0),
            "origen": "ACTUAL",
        }
    )
    serie_combinada.sort(key=lambda x: x["horas_atras"])

    # 4. Regresión lineal ponderada (mayor peso a puntos recientes, acotada físicamente)
    xs = np.array([p["horas_atras"] for p in serie_combinada], dtype=np.float64)
    ys = np.array([p["indice"] for p in serie_combinada], dtype=np.float64)
    if len(xs) >= 2 and (np.max(xs) - np.min(xs)) >= 0.25:
        pesos = np.exp(xs / max(6.0, float(ventana_hrs)))
        pendiente_hr, _ = np.polyfit(xs, ys, 1, w=pesos)
    else:
        pendiente_hr = 0.0

    # Ajuste con tendencia barométrica NWP si está disponible
    delta_12h = prediccion_tiempo.get("tendencia_barometrica", {}).get("delta_12h_hpa")
    if delta_12h is not None and abs(pendiente_hr) < 0.2:
        pendiente_hr += -delta_12h * 0.25

    pendiente_hr = float(np.clip(pendiente_hr, -15.0, 15.0))

    proyecciones = {}
    for h_futuro in horizonte["horas_proyeccion"]:
        factor_amortiguacion = 1.0 / (1.0 + 0.05 * h_futuro)
        val_proj = indice_actual + (pendiente_hr * h_futuro * factor_amortiguacion)
        proyecciones[f"+{h_futuro}h"] = round(float(np.clip(val_proj, 0.0, 100.0)), 1)

    if pendiente_hr >= 1.5:
        estado_evolutivo = "INTENSIFICACIÓN ACTIVA / INESTABILIZACIÓN RÁPIDA"
    elif pendiente_hr >= 0.35:
        estado_evolutivo = "DETERIORO PROGRESIVO"
    elif pendiente_hr <= -1.5:
        estado_evolutivo = "MEJORAMIENTO ACELERADO / DISIPACIÓN"
    elif pendiente_hr <= -0.35:
        estado_evolutivo = "ESTABILIZACIÓN GRADUAL"
    else:
        estado_evolutivo = "RÉGIMEN ESTACIONARIO / PERSISTENCIA"

    temp_actual = prediccion_tiempo.get("actual", {}).get("temp_c")
    auditoria = evaluar_pronostico_anterior(
        registros_locales,
        ahora_dt,
        indice_actual,
        temp_actual,
        metricas_sat,
        dx,
        dy,
        direccion_flujo,
    )

    now6 = prediccion_tiempo.get("nowcasting_6h", [])
    temp_prevista_6h = now6[-1]["temp_c"] if now6 else None

    if guardar_historial:
        registros_locales.append(
            {
                "timestamp": ahora_dt.isoformat(),
                "indice_riesgo": indice_actual,
                "temp_actual_c": temp_actual,
                "temp_prevista_6h": temp_prevista_6h,
                "proyecciones_emitidas": proyecciones,
                "metricas_sat": metricas_sat,
            }
        )
        historial_local[nombre_region] = registros_locales[-500:]
        with open(HISTORY_FILE, "w", encoding="utf-8") as f:
            json.dump(historial_local, f, indent=2, ensure_ascii=False)

    return {
        "horizonte_nombre": horizonte["nombre"],
        "estado_evolutivo": estado_evolutivo,
        "pendiente_hr": round(float(pendiente_hr), 2),
        "direccion_flujo": direccion_flujo,
        "dx": dx,
        "dy": dy,
        "proyecciones": proyecciones,
        "puntos_analizados": len(serie_combinada),
        "serie_temporal": serie_combinada,
        "auditoria_anterior": auditoria,
    }
