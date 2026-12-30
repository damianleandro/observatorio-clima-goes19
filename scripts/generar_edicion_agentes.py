#!/usr/bin/env python3
"""Redacción Autónoma del Observatorio — Pipeline de 4 Agentes Especialistas.

Consulta fuentes científicas abiertas en tiempo real (Open-Meteo, ERA5 Archive,
NASA EONET, USGS y NOAA SWPC), sintetiza el estado del planeta y genera
`web/edicion_diaria.json` para su publicación automática en GitHub Pages.

Si existe la variable de entorno opcional `GEMINI_API_KEY`, el Agente Editor
puede pulir adicionalmente el titular y la crónica del día con Gemini API;
de lo contrario utiliza el motor redactor científico integrado.
"""

from __future__ import annotations

import json
import math
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_PATH = ROOT / "web" / "edicion_diaria.json"
TIMEOUT = 12

CIUDADES_CLAVE = [
    {"nombre": "Buenos Aires", "pais": "Argentina", "region": "Cono Sur", "lat": -34.6037, "lon": -58.3816},
    {"nombre": "Mendoza", "pais": "Argentina", "region": "Cordillera", "lat": -32.8895, "lon": -68.8458},
    {"nombre": "Ushuaia", "pais": "Argentina", "region": "Patagonia Austral", "lat": -54.8019, "lon": -68.3030},
    {"nombre": "Madrid", "pais": "España", "region": "Europa", "lat": 40.4168, "lon": -3.7038},
    {"nombre": "Nueva York", "pais": "Estados Unidos", "region": "América del Norte", "lat": 40.7128, "lon": -74.0060},
    {"nombre": "Tokio", "pais": "Japón", "region": "Asia Pacífico", "lat": 35.6762, "lon": 139.6503},
]

WMO_SIMPLE = {
    0: "cielo despejado",
    1: "mayormente despejado",
    2: "parcialmente nublado",
    3: "nublado",
    45: "niebla",
    48: "niebla con escarcha",
    51: "llovizna leve",
    53: "llovizna moderada",
    55: "llovizna intensa",
    61: "lluvia leve",
    63: "lluvia moderada",
    65: "lluvia fuerte",
    71: "nevada leve",
    73: "nevada moderada",
    75: "nevada intensa",
    80: "chaparrones leves",
    81: "chaparrones moderados",
    82: "chaparrones fuertes",
    95: "tormenta eléctrica",
    96: "tormenta con granizo",
    99: "tormenta severa con granizo",
}


def _get_json(url: str, timeout: int = TIMEOUT) -> Any:
    try:
        r = requests.get(url, timeout=timeout, headers={"User-Agent": "ObservatorioClimaGOES19/EditorialBot"})
        if r.status_code == 200:
            return r.json()
    except Exception:
        return None
    return None


def calcular_fase_lunar(dt_utc: datetime) -> dict[str, Any]:
    """Cálculo astronómico de fase lunar, iluminación y edad del ciclo."""
    jd = dt_utc.timestamp() / 86400.0 + 2440587.5
    synodic = 29.530588853
    frac = ((jd - 2451550.2597) / synodic) % 1.0
    edad = round(frac * synodic, 1)
    illum = round(((1.0 - math.cos(frac * 2.0 * math.pi)) / 2.0) * 100)

    if frac < 0.03 or frac >= 0.97:
        nombre, icono = "Luna Nueva", "🌑"
    elif frac < 0.22:
        nombre, icono = "Creciente Iluminante", "🌒"
    elif frac < 0.28:
        nombre, icono = "Cuarto Creciente", "🌓"
    elif frac < 0.47:
        nombre, icono = "Gibosa Creciente", "🌔"
    elif frac < 0.53:
        nombre, icono = "Luna Llena", "🌕"
    elif frac < 0.72:
        nombre, icono = "Gibosa Menguante", "🌖"
    elif frac < 0.78:
        nombre, icono = "Cuarto Menguante", "🌗"
    else:
        nombre, icono = "Luna Menguante", "🌘"

    return {"nombre": nombre, "icono": icono, "iluminacion_pct": illum, "edad_dias": edad}


def consultar_ciudades_lote(ciudades: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lats = ",".join(str(c["lat"]) for c in ciudades)
    lons = ",".join(str(c["lon"]) for c in ciudades)
    meteo_url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lats}&longitude={lons}"
        "&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,weather_code"
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration"
        "&forecast_days=5&timezone=auto"
    )
    aq_url = (
        f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lats}&longitude={lons}"
        "&current=us_aqi,pm2_5&timezone=auto"
    )
    meteo_list = _get_json(meteo_url)
    aq_list = _get_json(aq_url)
    if not isinstance(meteo_list, list):
        meteo_list = [meteo_list] if isinstance(meteo_list, dict) and "current" in meteo_list else [{} for _ in ciudades]
    if not isinstance(aq_list, list):
        aq_list = [aq_list] if isinstance(aq_list, dict) and "current" in aq_list else [{} for _ in ciudades]

    salida = []
    for idx, city in enumerate(ciudades):
        meteo = meteo_list[idx] if idx < len(meteo_list) and isinstance(meteo_list[idx], dict) else {}
        aq = aq_list[idx] if idx < len(aq_list) and isinstance(aq_list[idx], dict) else {}
        curr = meteo.get("current") or {}
        daily = meteo.get("daily") or {}
        rains = [v for v in (daily.get("precipitation_sum") or []) if v is not None]
        et0s = [v for v in (daily.get("et0_fao_evapotranspiration") or []) if v is not None]
        wcode = curr.get("weather_code")
        salida.append(
            {
                **city,
                "temp_c": curr.get("temperature_2m"),
                "humedad_pct": curr.get("relative_humidity_2m"),
                "viento_kmh": curr.get("wind_speed_10m"),
                "rafagas_kmh": curr.get("wind_gusts_10m"),
                "condicion": WMO_SIMPLE.get(int(wcode), "tiempo variable") if wcode is not None else "tiempo variable",
                "lluvia_5d_mm": round(sum(rains), 1) if rains else 0.0,
                "et0_5d_mm": round(sum(et0s), 1) if et0s else 0.0,
                "us_aqi": (aq.get("current") or {}).get("us_aqi"),
                "pm2_5": (aq.get("current") or {}).get("pm2_5"),
            }
        )
    return salida


def consultar_anomalia_historica_ba(dt_utc: datetime) -> dict[str, Any]:
    """Compara la última semana en Buenos Aires contra la misma semana hace 30 años (ERA5)."""
    fin_now = dt_utc - timedelta(days=2)
    ini_now = fin_now - timedelta(days=6)
    fin_old = fin_now.replace(year=fin_now.year - 30)
    ini_old = ini_now.replace(year=ini_now.year - 30)

    def _media(ini: datetime, fin: datetime) -> float | None:
        u = (
            "https://archive-api.open-meteo.com/v1/archive?latitude=-34.6037&longitude=-58.3816"
            f"&start_date={ini.strftime('%Y-%m-%d')}&end_date={fin.strftime('%Y-%m-%d')}"
            "&daily=temperature_2m_mean&timezone=auto"
        )
        j = _get_json(u)
        vals = [v for v in ((j or {}).get("daily") or {}).get("temperature_2m_mean") or [] if v is not None]
        return round(sum(vals) / len(vals), 1) if vals else None

    t_now = _media(ini_now, fin_now)
    t_old = _media(ini_old, fin_old)
    diff = round(t_now - t_old, 1) if (t_now is not None and t_old is not None) else None
    return {
        "anio_actual": fin_now.year,
        "anio_referencia": fin_old.year,
        "temp_actual_c": t_now,
        "temp_referencia_c": t_old,
        "diferencia_c": diff,
    }


def consultar_eventos_planetarios(dt_utc: datetime) -> dict[str, Any]:
    eonet = _get_json("https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=25") or {}
    eventos_nasa = []
    for ev in (eonet.get("events") or [])[:6]:
        cats = ev.get("categories") or []
        eventos_nasa.append(
            {
                "titulo": ev.get("title", "Evento natural"),
                "categoria": cats[0].get("title", "Naturaleza") if cats else "Naturaleza",
            }
        )

    start_iso = (dt_utc - timedelta(days=1)).strftime("%Y-%m-%d")
    usgs = _get_json(
        f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=5&minmagnitude=5.0&starttime={start_iso}"
    ) or {}
    sismos = []
    for f in (usgs.get("features") or [])[:4]:
        p = f.get("properties") or {}
        sismos.append({"mag": p.get("mag"), "lugar": p.get("place", "Sin detalle")})

    kp_raw = _get_json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json") or []
    kp_val = None
    if isinstance(kp_raw, list) and kp_raw:
        try:
            kp_val = round(float(kp_raw[-1].get("Kp")), 1)
        except Exception:
            kp_val = None

    return {
        "total_nasa_activos": len(eonet.get("events") or []),
        "muestra_nasa": eventos_nasa[:4],
        "sismos_m5_24h": sismos,
        "kp_geomagnetico": kp_val,
    }


def refinar_con_gemini_si_disponible(borrador: dict[str, Any]) -> dict[str, Any]:
    """Si GEMINI_API_KEY está presente en el entorno, pule el titular y la crónica."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return borrador
    try:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.0-flash:generateContent?key={api_key}"
        )
        prompt = (
            "Sos el editor jefe de un observatorio ciudadano de difusión científica y conciencia ambiental. "
            "Reescribí únicamente el titular y el resumen_editorial del siguiente JSON en español claro, "
            "cálido e ilustrativo (sin paréntesis técnicos ni inventar números). "
            "Devolvé solo JSON válido con claves 'titular' y 'resumen_editorial'.\n"
            + json.dumps(
                {
                    "titular": borrador["titular"],
                    "resumen_editorial": borrador["resumen_editorial"],
                    "ciudades": borrador["ciudades_monitoreadas"],
                    "anomalia": borrador["anomalia_historica"],
                },
                ensure_ascii=False,
            )
        )
        resp = requests.post(
            url,
            json={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=15,
        )
        if resp.status_code == 200:
            txt = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
            txt = txt.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            parsed = json.loads(txt)
            if parsed.get("titular") and parsed.get("resumen_editorial"):
                borrador["titular"] = parsed["titular"]
                borrador["resumen_editorial"] = parsed["resumen_editorial"]
                borrador["motor_editorial"] = "Agentes Especialistas + Gemini API"
    except Exception:
        pass
    return borrador


def construir_edicion() -> dict[str, Any]:
    ahora = datetime.now(timezone.utc)
    ciudades = consultar_ciudades_lote(CIUDADES_CLAVE)
    anomalia = consultar_anomalia_historica_ba(ahora)
    planeta = consultar_eventos_planetarios(ahora)
    luna = calcular_fase_lunar(ahora)

    con_temp = [c for c in ciudades if c.get("temp_c") is not None]
    mas_calida = max(con_temp, key=lambda x: x["temp_c"]) if con_temp else None
    mas_fria = min(con_temp, key=lambda x: x["temp_c"]) if con_temp else None
    mas_lluviosa = max(ciudades, key=lambda x: x.get("lluvia_5d_mm") or 0) if ciudades else None

    # Agente 1: Meteorólogo Sinóptico
    if mas_calida and mas_fria:
        texto_sinoptico = (
            f"El contraste térmico del planeta hoy va desde {mas_calida['temp_c']} °C en {mas_calida['nombre']} "
            f"({mas_calida['condicion']}) hasta {mas_fria['temp_c']} °C en {mas_fria['nombre']} ({mas_fria['condicion']}). "
            f"En los próximos 5 días, el mayor acumulado de lluvia entre las estaciones monitoreadas se proyecta en "
            f"{mas_lluviosa['nombre']} con {mas_lluviosa['lluvia_5d_mm']} mm."
        )
    else:
        texto_sinoptico = "Seguimiento atmosférico activo sobre las principales estaciones del Cono Sur, Europa, América y Asia."

    # Agente 2: Climático y Ambiental
    diff = anomalia.get("diferencia_c")
    if diff is not None:
        tendencia_txt = (
            f"En Buenos Aires, esta semana promedia {anomalia['temp_actual_c']} °C frente a "
            f"{anomalia['temp_referencia_c']} °C en la misma fecha de {anomalia['anio_referencia']} "
            f"({'+' if diff >= 0 else ''}{diff} °C en 30 años)."
        )
    else:
        tendencia_txt = "El registro histórico ERA5 permite contrastar cada semana actual contra décadas pasadas."

    aqi_vals = [c for c in ciudades if c.get("us_aqi") is not None]
    mejor_aire = min(aqi_vals, key=lambda x: x["us_aqi"]) if aqi_vals else None
    texto_ambiental = (
        f"{tendencia_txt} NASA EONET monitorea actualmente {planeta['total_nasa_activos']} eventos naturales activos en el mundo "
        f"y USGS registró {len(planeta['sismos_m5_24h'])} sismos importantes en las últimas 24 horas. "
        + (
            f"Entre las ciudades seguidas, el aire más limpio hoy se respira en {mejor_aire['nombre']} con un índice US AQI de {mejor_aire['us_aqi']}."
            if mejor_aire
            else ""
        )
    ).strip()

    # Agente 3: Agroecológico y Experimental
    ba = ciudades[0]
    balance_ba = round((ba.get("lluvia_5d_mm") or 0) - (ba.get("et0_5d_mm") or 0), 1)
    experimentos_mes = [
        ("Quinua Andina", "resistente a suelos secos y amplitud térmica"),
        ("Lavanda Mediterránea", "excelente para atraer polinizadores con bajo consumo de agua"),
        ("Palta / Aguacate en microclima", "ideal para probar protección contra viento y heladas"),
        ("Azafrán de otoño", "cultivo de altísimo valor que aprovecha suelos drenados"),
    ]
    exp_nombre, exp_nota = experimentos_mes[ahora.timetuple().tm_yday % len(experimentos_mes)]
    texto_agro = (
        f"Desafío creativo de esta edición: probá simular **{exp_nombre}** en tu ubicación ({exp_nota}). "
        f"Como referencia en la región pampeana, el balance hídrico de los próximos 5 días proyecta "
        f"{'+' if balance_ba >= 0 else ''}{balance_ba} mm (lluvia {ba.get('lluvia_5d_mm', 0)} mm frente a una evaporación de {ba.get('et0_5d_mm', 0)} mm). "
        "Mantener cobertura vegetal viva en huertas y suelos ayuda a conservar humedad y reducir el estrés térmico."
    )

    # Agente 4: Astronómico y Editor Jefe
    kp = planeta.get("kp_geomagnetico")
    kp_txt = f"Índice geomagnético Kp en {kp} ({'actividad solar elevada' if kp and kp >= 4.5 else 'actividad solar tranquila'})." if kp is not None else "Actividad solar bajo vigilancia permanente."
    texto_astro = (
        f"Hoy la Luna transita la fase de {luna['icono']} {luna['nombre']} con {luna['iluminacion_pct']}% de iluminación "
        f"(día {luna['edad_dias']} del ciclo). {kp_txt}"
    )

    titular = (
        f"Pulso del Planeta: {mas_calida['nombre']} lidera el calor con {mas_calida['temp_c']} °C bajo {luna['nombre']}"
        if mas_calida
        else f"Edición Autónoma del Observatorio bajo {luna['nombre']}"
    )
    resumen = (
        f"Edición generada automáticamente el {ahora.strftime('%d/%m/%Y a las %H:%M UTC')} por los 4 agentes especialistas "
        "del observatorio. Combina lecturas en tiempo real de estaciones globales, archivo climático histórico, vigilancia "
        "ambiental de NASA/USGS y astronomía lunar para difundir ciencia abierta y conciencia climática."
    )

    edicion = {
        "generado_utc": ahora.isoformat(),
        "fecha_legible": ahora.strftime("%d/%m/%Y · %H:%M UTC"),
        "motor_editorial": "Redacción Autónoma de 4 Agentes Especialistas",
        "titular": titular,
        "resumen_editorial": resumen,
        "luna": luna,
        "anomalia_historica": anomalia,
        "planeta": planeta,
        "ciudades_monitoreadas": ciudades,
        "articulos": [
            {
                "id": "sinoptico",
                "agente": "Agente Meteorólogo Sinóptico",
                "icono": "🌤️",
                "titulo": "Panorama Atmosférico del Día y la Semana",
                "contenido": texto_sinoptico,
            },
            {
                "id": "ambiental",
                "agente": "Agente Climático y Ambiental",
                "icono": "🌍",
                "titulo": "Concientización Climática y Pulso Planetario",
                "contenido": texto_ambiental,
            },
            {
                "id": "agro",
                "agente": "Agente Agroecológico y Experimental",
                "icono": "🌱",
                "titulo": "Experimento Creativo y Cuidado del Suelo",
                "contenido": texto_agro,
            },
            {
                "id": "astronomia",
                "agente": "Agente Astronómico y Editor Jefe",
                "icono": "🌙",
                "titulo": "Ciclo Lunar y Clima Espacial",
                "contenido": texto_astro,
            },
        ],
    }

    edicion = refinar_con_gemini_si_disponible(edicion)

    # Preservar historial de las últimas 6 ediciones anteriores
    prev_archivo = []
    if OUTPUT_PATH.exists():
        try:
            anterior = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
            if anterior.get("titular") and anterior.get("fecha_legible"):
                prev_archivo.append(
                    {
                        "fecha_legible": anterior["fecha_legible"],
                        "titular": anterior["titular"],
                        "resumen": anterior.get("resumen_editorial", ""),
                    }
                )
            for item in anterior.get("archivo_ediciones") or []:
                if item.get("fecha_legible") != anterior.get("fecha_legible"):
                    prev_archivo.append(item)
        except Exception:
            pass

    edicion["archivo_ediciones"] = prev_archivo[:6]
    return edicion


def main() -> None:
    edicion = construir_edicion()
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(edicion, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Edición autónoma generada en {OUTPUT_PATH} ({edicion['fecha_legible']})")
    print(f"Titular: {edicion['titular']}")


if __name__ == "__main__":
    main()
