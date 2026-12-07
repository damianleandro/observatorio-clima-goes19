#!/usr/bin/env python3
"""
Predictor Meteorológico, Climático y Ambiental Integrado (GOES-19 + Open-Meteo)
================================================================================
Evolución del Analizador Satelital GOES-19 Cono Sur hacia un sistema completo de
predicción del tiempo (1h a 7 días), estado climático (balance hídrico de 30 días,
sequía, anomalía térmica) y estado ambiental (calidad del aire AQI/PM2.5/PM10/O3,
peligro de incendios, aerosoles/humo, vegetación Pseudo-NDVI y criósfera).

Uso interactivo:
    python3 predictor_clima_goes19.py

Uso por línea de comandos (ejemplos):
    python3 predictor_clima_goes19.py --region 2 --horizonte 3
    python3 predictor_clima_goes19.py --ciudad "Córdoba" --horizonte 4
    python3 predictor_clima_goes19.py --lat -34.60 --lon -58.38 --sin-satelite
    python3 predictor_clima_goes19.py --region 2 --horizonte 4 --demo
"""

import argparse
from datetime import datetime
import json
import os
import sys

from predictor_clima.config import (
    HISTORY_FILE,
    HORIZONTES_TEMPORALES,
    OUTPUT_DIR,
    REGIONES_INTERES,
    latlon_a_bbox_ssa,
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
    descargar_todos_los_productos,
    recortar_roi,
)
from predictor_clima.visualizacion import (
    generar_dashboard_prediccion,
    generar_mosaico_24_mapas,
    generar_reporte_html,
)


# ==============================================================================
# MENÚS INTERACTIVOS
# ==============================================================================
def seleccionar_region_interactivo() -> tuple[str, tuple[float, float, float, float], float, float]:
    """Muestra las 11 regiones del Cono Sur, búsqueda de ciudad o coordenadas manuales."""
    print("\n" + "=" * 86)
    print("  PASO 1: SELECCIÓN DE REGIÓN O CIUDAD (GOES-19 CONO SUR + MODELOS NUMÉRICOS)")
    print("=" * 86)
    for key, info in REGIONES_INTERES.items():
        print(f"  [{key:>2}] {info['nombre']:<38} -> {info['descripcion']}")
    print("  [12] Buscar cualquier ciudad por nombre (ej. Rosario, Mendoza, Santiago, Montevideo)")
    print("  [13] Coordenadas personalizadas (lat, lon) y/o recorte ROI satelital")
    print("=" * 86)

    opcion = input("Selecciona una opción [Enter = 2 (AMBA y Río de la Plata)]: ").strip() or "2"

    if opcion in REGIONES_INTERES:
        reg = REGIONES_INTERES[opcion]
        return reg["nombre"], reg["bbox"], reg["lat"], reg["lon"]

    if opcion == "12":
        consulta = input("Ingresa el nombre de la ciudad: ").strip()
        if consulta:
            resultados = buscar_ciudad(consulta, limite=5)
            if resultados:
                print("\nCiudades encontradas:")
                for idx, c in enumerate(resultados, 1):
                    admin = f", {c['admin1']}" if c["admin1"] else ""
                    print(f"  [{idx}] {c['nombre']}{admin} ({c['pais']}) -> lat={c['lat']:.3f}, lon={c['lon']:.3f}")
                sel = input("Elige el número [Enter = 1]: ").strip() or "1"
                try:
                    elegida = resultados[max(0, min(len(resultados) - 1, int(sel) - 1))]
                except ValueError:
                    elegida = resultados[0]
                etiqueta = f"{elegida['nombre']} ({elegida['pais']})" if elegida["pais"] else elegida["nombre"]
                return etiqueta, latlon_a_bbox_ssa(elegida["lat"], elegida["lon"]), elegida["lat"], elegida["lon"]
            print("  [!] No se encontraron resultados o sin conexión de geocodificación. Usando AMBA.")

    if opcion == "13":
        try:
            lat = float(input("  Latitud  (ej. -34.60): ").strip())
            lon = float(input("  Longitud (ej. -58.38): ").strip())
            usar_roi = input("  ¿Ingresar recorte ROI normalizado manual? (s/N): ").strip().lower() == "s"
            if usar_roi:
                x1 = float(input("  x1 (0.0 - 1.0): ").strip())
                y1 = float(input("  y1 (0.0 - 1.0): ").strip())
                x2 = float(input("  x2 (0.0 - 1.0): ").strip())
                y2 = float(input("  y2 (0.0 - 1.0): ").strip())
                if 0.0 <= x1 < x2 <= 1.0 and 0.0 <= y1 < y2 <= 1.0:
                    return f"Punto ({lat:.2f}, {lon:.2f})", (x1, y1, x2, y2), lat, lon
            return f"Punto ({lat:.2f}, {lon:.2f})", latlon_a_bbox_ssa(lat, lon), lat, lon
        except ValueError:
            print("  [!] Coordenadas inválidas. Se usará AMBA y Río de la Plata.")

    reg = REGIONES_INTERES["2"]
    return reg["nombre"], reg["bbox"], reg["lat"], reg["lon"]


def seleccionar_horizonte_interactivo() -> dict:
    """Permite seleccionar el horizonte temporal de predicción."""
    print("\n" + "=" * 86)
    print("  PASO 2: SELECCIÓN DE HORIZONTE DE PREDICCIÓN (TIEMPO, CLIMA Y AMBIENTE)")
    print("=" * 86)
    for key, info in HORIZONTES_TEMPORALES.items():
        print(f"  [{key}] {info['nombre']}")
        print(f"      {info['descripcion']}")
    print("=" * 86)

    opcion = input("Selecciona el horizonte [Enter = 4 (Integral 30d + 7d)]: ").strip() or "4"
    return HORIZONTES_TEMPORALES.get(opcion, HORIZONTES_TEMPORALES["4"])


# ==============================================================================
# IMPRESIÓN DEL INFORME EN CONSOLA
# ==============================================================================
def imprimir_informe_consola(
    nombre_region: str,
    lat: float,
    lon: float,
    horizonte: dict,
    prediccion_tiempo: dict,
    estado_climatico: dict,
    estado_ambiental: dict,
    metricas_sat: dict,
    valoracion_sat: dict,
    prediccion_sat: dict,
    arqueologia: dict,
):
    """Imprime un informe estructurado de predicción meteorológica, climática y ambiental."""
    act = prediccion_tiempo.get("actual", {})
    baro = prediccion_tiempo.get("tendencia_barometrica", {})
    res72 = prediccion_tiempo.get("resumen_72h", {})

    print("\n" + "=" * 86)
    print(f"  1. ESTADO ACTUAL Y ALERTAS METEOROLÓGICAS — {nombre_region.upper()} ({lat:.2f}, {lon:.2f})")
    print("=" * 86)
    print(f"  • FUENTES ACTIVAS             : {prediccion_tiempo.get('fuente')} + GOES-19 ({metricas_sat.get('productos_disponibles', 0)}/24 mapas)")
    print(f"  • NIVEL DE RIESGO TIEMPO      : {prediccion_tiempo['nivel_riesgo_meteorologico']} ({prediccion_tiempo['indice_riesgo_meteorologico']}/100)")
    if prediccion_tiempo.get("disponible_nwp"):
        print(f"  • CONDICIÓN ACTUAL            : {act.get('condicion')} | {act.get('temp_c')} °C (Sensación: {act.get('sensacion_c')} °C)")
        print(f"  • HUMEDAD / ROCÍO / PRESIÓN   : HR {act.get('humedad_pct')}% | Rocío {act.get('punto_rocio_c')} °C | {act.get('presion_hpa')} hPa")
        print(f"  • VIENTO / RÁFAGAS / NUBES    : {act.get('viento_kmh')} km/h ({act.get('viento_dir_txt')}) | Ráfagas {act.get('rafagas_kmh')} km/h | Nubes {act.get('nubosidad_pct')}%")
        print(f"  • TENDENCIA BAROMÉTRICA       : Δ3h={baro.get('delta_3h_hpa')} hPa | Δ12h={baro.get('delta_12h_hpa')} hPa -> {baro.get('interpretacion')}")
    else:
        print(f"  • SÍNTESIS                    : {prediccion_tiempo['sintesis']}")

    alertas = prediccion_tiempo.get("alertas", [])
    if alertas:
        print("-" * 86)
        print("  ALERTAS ACTIVAS:")
        for al in alertas:
            print(f"   [!] [{al['severidad']}] {al['tipo']}: {al['detalle']}")
    else:
        print("  • ALERTAS ACTIVAS             : Ninguna alerta meteorológica severa para las próximas 72h.")

    # 2. Nowcasting 6h y Pronóstico Diario
    if prediccion_tiempo.get("nowcasting_6h"):
        print("\n" + "=" * 86)
        print("  2. PREDICCIÓN DEL TIEMPO — NOWCASTING (PRÓXIMAS 6 HORAS)")
        print("=" * 86)
        print("  Hora  | Condición                  | Temp (ST)     | Lluvia (Prob)  | Viento/Ráf.    | CAPE")
        print("  " + "-" * 84)
        for h in prediccion_tiempo["nowcasting_6h"]:
            hora_txt = str(h["hora"])[11:16]
            cond_txt = str(h["condicion"])[:26]
            print(
                f"  {hora_txt:<5} | {cond_txt:<26} | {h['temp_c']:>4.1f}° ({h['sensacion_c']:>4.1f}°) | "
                f"{h['lluvia_mm']:>4.1f}mm ({h['prob_lluvia_pct']:>3}%) | "
                f"{h['viento_kmh']:>4.0f}/{h['rafagas_kmh']:<4.0f} km/h | {h['cape']:>5.0f}"
            )

    if prediccion_tiempo.get("pronostico_diario"):
        print("\n" + "=" * 86)
        print(f"  3. PRONÓSTICO EXTENDIDO DIARIO — {horizonte['nombre'].upper()}")
        print("=" * 86)
        print("  Fecha      | Condición                  | Mín / Máx     | Lluvia (Prob)  | Ráfagas | UV  | ET0")
        print("  " + "-" * 84)
        for d in prediccion_tiempo["pronostico_diario"]:
            cond_txt = str(d["condicion"])[:26]
            print(
                f"  {d['fecha']:<10} | {cond_txt:<26} | {d['temp_min_c']:>4.1f}° / {d['temp_max_c']:>4.1f}° | "
                f"{d['lluvia_mm']:>5.1f}mm ({d['prob_lluvia_pct']:>3}%) | "
                f"{d['rafagas_max_kmh']:>5.0f}km/h| {d['uv_max']:>3.1f} | {d['et0_mm']:>4.1f}"
            )
        print(
            f"  Resumen 72h: Lluvia={res72.get('precipitacion_total_mm')} mm | "
            f"Prob. máx={res72.get('prob_lluvia_max_pct')}% | CAPE máx={res72.get('cape_max')} J/kg | "
            f"Ráfaga máx={res72.get('rafaga_max_kmh')} km/h"
        )

    # 4. Estado Climático
    print("\n" + "=" * 86)
    print("  4. ESTADO Y TENDENCIA CLIMÁTICA (BALANCE HÍDRICO, SEQUÍA Y ANOMALÍA TÉRMICA)")
    print("=" * 86)
    print(f"  • ESTADO HÍDRICO              : {estado_climatico.get('estado_hidrico')}")
    print(f"  • TENDENCIA TÉRMICA           : {estado_climatico.get('tendencia_termica')}")
    for h in estado_climatico.get("hallazgos", []):
        print(f"   - {h}")

    # 5. Estado Ambiental y Calidad del Aire
    aq = estado_ambiental.get("calidad_aire", {})
    inc = estado_ambiental.get("riesgo_incendios", {})
    print("\n" + "=" * 86)
    print("  5. PREDICCIÓN AMBIENTAL, CALIDAD DEL AIRE Y PELIGRO DE INCENDIOS")
    print("=" * 86)
    print(f"  • ESTADO AMBIENTAL GENERAL    : {estado_ambiental.get('estado_ambiental')}")
    print(f"  • CALIDAD DEL AIRE (US AQI)   : {aq.get('us_aqi_actual', 'N/D')} ({aq.get('categoria_actual')}) | Pico 72h: {aq.get('us_aqi_pico_72h', 'N/D')} ({aq.get('categoria_pico_72h')})")
    print(f"  • CONTAMINANTES               : PM2.5={aq.get('pm2_5', 'N/D')} µg/m³ | PM10={aq.get('pm10', 'N/D')} µg/m³ | O3={aq.get('ozone', 'N/D')} µg/m³ | Polvo={aq.get('dust', 'N/D')} µg/m³")
    print(f"  • PELIGRO DE INCENDIOS        : {inc.get('indice')}/100 ({inc.get('nivel')}) | Focos GOES-19={inc.get('focos_satelitales')} | Humo={inc.get('humo_pct')}%")
    for h in estado_ambiental.get("hallazgos", []):
        print(f"   - {h}")
    print("  RECOMENDACIONES:")
    for r in estado_ambiental.get("recomendaciones", []):
        print(f"   * {r}")

    # 6. Teledetección GOES-19, Bioma y Auditoría
    aud = prediccion_sat.get("auditoria_anterior", {})
    print("\n" + "=" * 86)
    print("  6. TELEDETECCIÓN GOES-19, BIOMA Y AUDITORÍA DE PRONÓSTICO PREVIO")
    print("=" * 86)
    print(f"  • SEVERIDAD SATELITAL GOES-19 : {valoracion_sat['nivel_alerta']} ({valoracion_sat['indice_severidad']}/100) | Elev. solar: {metricas_sat.get('elevacion_solar_deg', 'N/D')}°")
    print(f"  • EVOLUCIÓN / CINEMÁTICA      : {prediccion_sat['estado_evolutivo']} ({prediccion_sat['pendiente_hr']:+.2f} pts/h) | {prediccion_sat['direccion_flujo']}")
    proy_txt = " | ".join([f"{k}: {v}/100" for k, v in prediccion_sat["proyecciones"].items()])
    print(f"  • PROYECCIONES RIESGO         : {proy_txt}")
    print(f"  • AUDITORÍA PRONÓSTICO PREVIO : {aud.get('veredicto_pronostico')}")
    print(f"  • BIOMA                       : {arqueologia.get('diagnostico_bioma')}")
    for comp in arqueologia.get("comparativa_pasado", []):
        print(f"   - [PASADO vs PRESENTE] {comp}")
    for ev in arqueologia.get("eventos_confirmados", []):
        print(f"   - {ev}")
    print("=" * 86)


# ==============================================================================
# PIPELINE PRINCIPAL
# ==============================================================================
def ejecutar_programa(args: argparse.Namespace) -> dict:
    """Ejecuta el pipeline completo de descarga, fusión, predicción, visualización y exportación."""
    # 1. Resolver ubicación (región, ciudad, coordenadas o menú interactivo)
    if args.lat is not None and args.lon is not None:
        lat, lon = float(args.lat), float(args.lon)
        nombre_region = args.nombre or f"Punto ({lat:.2f}, {lon:.2f})"
        bbox_norm = latlon_a_bbox_ssa(lat, lon)
    elif args.ciudad:
        res_c = buscar_ciudad(args.ciudad, limite=1)
        if res_c:
            c = res_c[0]
            lat, lon = c["lat"], c["lon"]
            nombre_region = f"{c['nombre']} ({c['pais']})" if c["pais"] else c["nombre"]
            bbox_norm = latlon_a_bbox_ssa(lat, lon)
        else:
            print(f"[!] No se pudo geocodificar '{args.ciudad}'. Usando AMBA por defecto.")
            reg = REGIONES_INTERES["2"]
            nombre_region, bbox_norm, lat, lon = reg["nombre"], reg["bbox"], reg["lat"], reg["lon"]
    elif args.region:
        reg = REGIONES_INTERES.get(str(args.region), REGIONES_INTERES["2"])
        nombre_region, bbox_norm, lat, lon = reg["nombre"], reg["bbox"], reg["lat"], reg["lon"]
    else:
        nombre_region, bbox_norm, lat, lon = seleccionar_region_interactivo()

    # 2. Resolver horizonte temporal
    if args.horizonte:
        horizonte = HORIZONTES_TEMPORALES.get(str(args.horizonte), HORIZONTES_TEMPORALES["4"])
    elif args.region or args.ciudad or (args.lat is not None):
        horizonte = HORIZONTES_TEMPORALES["4"]
    else:
        horizonte = seleccionar_horizonte_interactivo()

    # 3. Adquisición de datos (Modo Demo Offline vs Fuentes Reales)
    imagenes_full: dict = {}
    imagenes_roi: dict = {}
    bbox_pixeles = (0, 0, 100, 100)

    if args.demo:
        print("\n[MODO DEMO OFFLINE] Generando datos meteorológicos, climáticos, AQI y satelitales sintéticos...")
        meteo_raw, aire_raw, metricas_sat = generar_datos_demo(
            lat=lat,
            lon=lon,
            dias_futuro=horizonte["dias_pronostico"],
            dias_pasados=horizonte["dias_pasados"],
        )
        usar_archivo_noaa = False
    else:
        print(f"\nConsultando modelos numéricos meteorológicos y climáticos para {nombre_region} ({lat:.3f}, {lon:.3f})...")
        meteo_raw = obtener_pronostico_meteorologico(
            lat=lat,
            lon=lon,
            dias_futuro=horizonte["dias_pronostico"],
            dias_pasados=horizonte["dias_pasados"],
        )
        print("  -> Pronóstico meteorológico y balance 30d (Open-Meteo):", "OK" if meteo_raw else "No disponible")

        aire_raw = obtener_calidad_aire(lat=lat, lon=lon, dias_futuro=min(5, horizonte["dias_pronostico"]))
        print("  -> Pronóstico calidad del aire (CAMS/Open-Meteo):", "OK" if aire_raw else "No disponible")

        if not args.sin_satelite:
            imagenes_full = descargar_todos_los_productos(silencioso=args.silencioso)
            for clave, img in imagenes_full.items():
                roi, coords = recortar_roi(img, bbox_norm)
                imagenes_roi[clave] = roi
                if clave == "01_GeoColor":
                    bbox_pixeles = coords
            metricas_sat = analizar_multiespectral(imagenes_roi, lat=lat, lon=lon)
            usar_archivo_noaa = len(imagenes_full) > 0
        else:
            metricas_sat = analizar_multiespectral({}, lat=lat, lon=lon)
            usar_archivo_noaa = False

        if not meteo_raw and not imagenes_full:
            print("\n[ERROR] No se pudo conectar ni con Open-Meteo ni con NOAA STAR.")
            print("        Puedes probar el sistema sin conexión ejecutando con --demo.")
            sys.exit(1)

    # 4. Motor de fusión y predicción (Tiempo + Clima + Ambiente + Satélite)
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
        guardar_historial=not args.demo,
        silencioso=args.silencioso,
    )
    arqueologia = analizar_arqueologia_ambiental_retrospectiva(
        nombre_region=nombre_region,
        metricas=metricas_sat,
        serie_temporal=prediccion_sat["serie_temporal"],
    )

    # 5. Informe en consola
    imprimir_informe_consola(
        nombre_region=nombre_region,
        lat=lat,
        lon=lon,
        horizonte=horizonte,
        prediccion_tiempo=prediccion_tiempo,
        estado_climatico=estado_climatico,
        estado_ambiental=estado_ambiental,
        metricas_sat=metricas_sat,
        valoracion_sat=valoracion_sat,
        prediccion_sat=prediccion_sat,
        arqueologia=arqueologia,
    )

    # 6. Generación de salidas gráficas, HTML y JSON
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    timestamp_str = datetime.now().strftime("%Y%m%d_%H%M")
    ruta_dashboard = None
    ruta_mosaico = None
    ruta_html = None

    if not args.solo_texto:
        ruta_dashboard = generar_dashboard_prediccion(
            nombre_region=nombre_region,
            lat=lat,
            lon=lon,
            meteo_raw=meteo_raw,
            prediccion_tiempo=prediccion_tiempo,
            estado_climatico=estado_climatico,
            estado_ambiental=estado_ambiental,
            timestamp_str=timestamp_str,
        )
        if imagenes_roi:
            ruta_mosaico = generar_mosaico_24_mapas(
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
            ruta_dashboard=ruta_dashboard,
            ruta_mosaico=ruta_mosaico,
            timestamp_str=timestamp_str,
        )

    resumen_json = {
        "generado_en": datetime.now().astimezone().isoformat(),
        "region": nombre_region,
        "coordenadas": {"lat": lat, "lon": lon, "bbox_ssa": list(bbox_norm)},
        "horizonte": horizonte,
        "prediccion_tiempo": prediccion_tiempo,
        "estado_climatico": {
            k: v
            for k, v in estado_climatico.items()
            if k not in ("fechas_historicas", "lluvia_diaria_hist", "et0_diaria_hist")
        },
        "estado_ambiental": {
            **estado_ambiental,
            "calidad_aire": {
                k: v for k, v in estado_ambiental.get("calidad_aire", {}).items() if k != "serie_72h"
            },
        },
        "satelite_goes19": {
            "metricas": metricas_sat,
            "valoracion": valoracion_sat,
            "tendencia": {k: v for k, v in prediccion_sat.items() if k != "serie_temporal"},
            "arqueologia": arqueologia,
        },
        "archivos_generados": {
            "dashboard_png": ruta_dashboard,
            "mosaico_goes19_png": ruta_mosaico,
            "reporte_html": ruta_html,
            "historial_json": HISTORY_FILE,
        },
    }

    ruta_json = os.path.join(OUTPUT_DIR, f"prediccion_integral_{timestamp_str}.json")
    with open(ruta_json, "w", encoding="utf-8") as f:
        json.dump(resumen_json, f, indent=2, ensure_ascii=False)

    print("\nARCHIVOS GENERADOS:")
    if ruta_dashboard:
        print(f"  [OK] Dashboard de predicción PNG : {ruta_dashboard}")
    if ruta_mosaico:
        print(f"  [OK] Mosaico GOES-19 (24 mapas)  : {ruta_mosaico}")
    if ruta_html:
        print(f"  [OK] Reporte interactivo HTML    : {ruta_html}")
    print(f"  [OK] Predicción estructurada JSON: {ruta_json}")
    print(f"  [OK] Base histórica local        : {HISTORY_FILE}\n")

    return resumen_json


def construir_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Predictor Meteorológico, Climático y Ambiental (GOES-19 + Open-Meteo)."
    )
    parser.add_argument("--region", type=str, help="ID de región predefinida (1 a 11).")
    parser.add_argument("--ciudad", type=str, help="Nombre de ciudad a geocodificar (ej. 'Rosario').")
    parser.add_argument("--lat", type=float, help="Latitud personalizada (ej. -34.60).")
    parser.add_argument("--lon", type=float, help="Longitud personalizada (ej. -58.38).")
    parser.add_argument("--nombre", type=str, help="Nombre descriptivo para coordenadas personalizadas.")
    parser.add_argument(
        "--horizonte",
        type=str,
        choices=["1", "2", "3", "4"],
        help="Horizonte: 1=Nowcast 6h, 2=Sinóptico 72h, 3=Semanal 7d, 4=Climático/Ambiental 30d+7d.",
    )
    parser.add_argument(
        "--sin-satelite",
        action="store_true",
        help="Omite la descarga de los 24 mapas GOES-19 para obtener una predicción rápida solo con NWP y CAMS.",
    )
    parser.add_argument(
        "--solo-texto",
        action="store_true",
        help="No genera imágenes PNG ni reporte HTML (solo consola + JSON).",
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="Ejecuta en modo demostración offline con datos coherentes sintetizados.",
    )
    parser.add_argument("--silencioso", action="store_true", help="Reduce mensajes de progreso de descarga.")
    return parser


def main():
    parser = construir_parser()
    args = parser.parse_args()
    ejecutar_programa(args)


if __name__ == "__main__":
    main()
