"""
Módulo de visualización y reportes:
  - Dashboard gráfico multipanel (PNG) de pronóstico meteorológico, climático y ambiental.
  - Mosaico satelital GOES-19 de 24 productos (grilla 4x6 PNG).
  - Reporte HTML interactivo y autocontenido listo para abrir en cualquier navegador.
"""

import base64
import html
import os

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
import matplotlib.patches as patches
import numpy as np

from .config import OUTPUT_DIR, PRODUCTS, REGIONES_INTERES


def _img_a_base64(ruta: str | None) -> str | None:
    if not ruta or not os.path.exists(ruta):
        return None
    try:
        with open(ruta, "rb") as f:
            return base64.b64encode(f.read()).decode("ascii")
    except Exception:
        return None


def generar_dashboard_prediccion(
    nombre_region: str,
    lat: float,
    lon: float,
    meteo_raw: dict | None,
    prediccion_tiempo: dict,
    estado_climatico: dict,
    estado_ambiental: dict,
    timestamp_str: str,
) -> str | None:
    """Genera el tablero gráfico PNG de 6 paneles de forma segura para hilos (OO Figure)."""
    if not prediccion_tiempo.get("disponible_nwp") or not meteo_raw:
        return None

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    ruta_salida = os.path.join(OUTPUT_DIR, f"dashboard_prediccion_{timestamp_str}.png")

    hourly = meteo_raw.get("hourly", {})
    idx_now = prediccion_tiempo.get("idx_actual_horario", 0)
    h_times = hourly.get("time", [])
    s72 = slice(idx_now, min(len(h_times), idx_now + 72))

    xs_72 = np.arange(len(h_times[s72]))
    etiquetas_x = [t[5:16].replace("T", " ") for t in h_times[s72]]

    temps = [v if v is not None else np.nan for v in hourly.get("temperature_2m", [])[s72]]
    sens = [v if v is not None else np.nan for v in hourly.get("apparent_temperature", [])[s72]]
    precs = [v if v is not None else 0.0 for v in hourly.get("precipitation", [])[s72]]
    pprobs = [v if v is not None else 0.0 for v in hourly.get("precipitation_probability", [])[s72]]
    capes = [v if v is not None else 0.0 for v in hourly.get("cape", [])[s72]]
    pres = [v if v is not None else np.nan for v in hourly.get("pressure_msl", [])[s72]]
    gusts = [v if v is not None else np.nan for v in hourly.get("wind_gusts_10m", [])[s72]]

    fig = Figure(figsize=(20, 10), dpi=115, facecolor="#0d1117")
    FigureCanvasAgg(fig)
    axes = fig.subplots(2, 3)
    for ax in axes.flatten():
        ax.set_facecolor("#161b22")
        ax.tick_params(colors="#c9d1d9", labelsize=8.5)
        for spine in ax.spines.values():
            spine.set_color("#30363d")
        ax.grid(True, linestyle="--", alpha=0.22, color="#8b949e")

    ticks_pos = list(range(0, len(xs_72), 12)) if len(xs_72) > 0 else []
    ticks_lbl = [etiquetas_x[i] for i in ticks_pos]

    # Panel 1: Temperatura y sensación térmica (72h)
    ax1 = axes[0, 0]
    ax1.plot(xs_72, temps, color="#ff7b72", linewidth=2.2, label="Temperatura (°C)")
    ax1.plot(xs_72, sens, color="#ffa657", linewidth=1.6, linestyle="--", label="Sensación térmica (°C)")
    ax1.fill_between(xs_72, temps, sens, color="#ffa657", alpha=0.12)
    ax1.set_title("1. Temperatura y Sensación Térmica (72h)", color="#e6edf3", fontsize=11, fontweight="bold")
    ax1.set_ylabel("°C", color="#c9d1d9")
    ax1.set_xticks(ticks_pos)
    ax1.set_xticklabels(ticks_lbl, rotation=22, ha="right")
    ax1.legend(facecolor="#0d1117", edgecolor="#30363d", labelcolor="#e6edf3", fontsize=8.5)

    # Panel 2: Precipitación (mm) y Probabilidad (%) + CAPE
    ax2 = axes[0, 1]
    ax2.bar(xs_72, precs, color="#58a6ff", alpha=0.8, width=0.8, label="Lluvia (mm/h)")
    ax2.set_ylim(0, max(5.0, (max(precs) if precs else 0.0) * 1.25))
    ax2.set_ylabel("Lluvia (mm/h)", color="#58a6ff")
    ax2.set_title("2. Precipitación, Probabilidad y CAPE (72h)", color="#e6edf3", fontsize=11, fontweight="bold")
    ax2.set_xticks(ticks_pos)
    ax2.set_xticklabels(ticks_lbl, rotation=22, ha="right")
    ax2_r = ax2.twinx()
    ax2_r.plot(xs_72, pprobs, color="#3fb950", linewidth=1.8, label="Prob. lluvia (%)")
    ax2_r.set_ylim(0, 105)
    ax2_r.set_ylabel("Probabilidad (%)", color="#3fb950")
    ax2_r.tick_params(colors="#3fb950", labelsize=8.5)
    for spine in ax2_r.spines.values():
        spine.set_color("#30363d")
    cape_max = max(capes) if capes else 0
    ax2.text(
        0.02,
        0.92,
        f"CAPE máx 72h: {cape_max:.0f} J/kg",
        transform=ax2.transAxes,
        color="#d2a8ff",
        fontsize=8.5,
        bbox={"facecolor": "#0d1117", "alpha": 0.75, "edgecolor": "#30363d"},
    )

    # Panel 3: Presión atmosférica y Ráfagas de viento
    ax3 = axes[0, 2]
    ax3.plot(xs_72, pres, color="#79c0ff", linewidth=2.0, label="Presión MSL (hPa)")
    ax3.set_ylabel("Presión (hPa)", color="#79c0ff")
    ax3.set_title("3. Presión Barométrica y Ráfagas (72h)", color="#e6edf3", fontsize=11, fontweight="bold")
    ax3.set_xticks(ticks_pos)
    ax3.set_xticklabels(ticks_lbl, rotation=22, ha="right")
    ax3_r = ax3.twinx()
    ax3_r.plot(xs_72, gusts, color="#f0883e", linewidth=1.6, linestyle="-.", label="Ráfagas (km/h)")
    ax3_r.set_ylabel("Ráfagas (km/h)", color="#f0883e")
    ax3_r.tick_params(colors="#f0883e", labelsize=8.5)
    for spine in ax3_r.spines.values():
        spine.set_color("#30363d")

    # Panel 4: Calidad del Aire (US AQI + PM2.5)
    ax4 = axes[1, 0]
    serie_aq = estado_ambiental.get("calidad_aire", {}).get("serie_72h", {})
    aq_t = serie_aq.get("time", [])
    aq_us = [v if v is not None else np.nan for v in serie_aq.get("us_aqi", [])]
    aq_pm25 = [v if v is not None else np.nan for v in serie_aq.get("pm2_5", [])]
    if aq_t:
        x_aq = np.arange(len(aq_t))
        ax4.plot(x_aq, aq_us, color="#56d364", linewidth=2.0, label="US AQI")
        ax4.axhline(50, color="#3fb950", linestyle=":", alpha=0.6, linewidth=1)
        ax4.axhline(100, color="#d29922", linestyle=":", alpha=0.6, linewidth=1)
        ax4.axhline(150, color="#f85149", linestyle=":", alpha=0.6, linewidth=1)
        ax4.set_ylabel("US AQI", color="#56d364")
        ax4_r = ax4.twinx()
        ax4_r.plot(x_aq, aq_pm25, color="#ffa657", linewidth=1.4, linestyle="--", label="PM2.5 (µg/m³)")
        ax4_r.set_ylabel("PM2.5 (µg/m³)", color="#ffa657")
        ax4_r.tick_params(colors="#ffa657", labelsize=8.5)
        for spine in ax4_r.spines.values():
            spine.set_color("#30363d")
        t_pos_aq = list(range(0, len(aq_t), 12))
        ax4.set_xticks(t_pos_aq)
        ax4.set_xticklabels([aq_t[i][5:16].replace("T", " ") for i in t_pos_aq], rotation=22, ha="right")
    else:
        ax4.text(0.5, 0.5, "Sin serie CAMS disponible", color="#8b949e", ha="center", va="center")
    ax4.set_title("4. Pronóstico de Calidad del Aire (AQI y PM2.5)", color="#e6edf3", fontsize=11, fontweight="bold")

    # Panel 5: Balance Hídrico Climático (últimos N días)
    ax5 = axes[1, 1]
    if estado_climatico.get("disponible") and estado_climatico.get("fechas_historicas"):
        fechas_h = estado_climatico["fechas_historicas"]
        lluvia_h = [v if v is not None else 0.0 for v in estado_climatico["lluvia_diaria_hist"]]
        et0_h = [v if v is not None else 0.0 for v in estado_climatico["et0_diaria_hist"]]
        xh = np.arange(len(fechas_h))
        ax5.bar(xh, lluvia_h, color="#388bfd", alpha=0.8, label="Precipitación (mm)")
        ax5.plot(xh, et0_h, color="#f85149", linewidth=1.8, label="Evapotranspiración ET0 (mm)")
        paso = max(1, len(fechas_h) // 6)
        ax5.set_xticks(list(range(0, len(fechas_h), paso)))
        ax5.set_xticklabels([fechas_h[i][5:] for i in range(0, len(fechas_h), paso)], rotation=22, ha="right")
        ax5.set_ylabel("mm / día", color="#c9d1d9")
        ax5.legend(facecolor="#0d1117", edgecolor="#30363d", labelcolor="#e6edf3", fontsize=8.5)
    else:
        ax5.text(0.5, 0.5, "Sin serie hídrica histórica", color="#8b949e", ha="center", va="center")
    ax5.set_title("5. Balance Hídrico Climático (Lluvia vs ET0)", color="#e6edf3", fontsize=11, fontweight="bold")

    # Panel 6: Barras de Riesgo Integrado
    ax6 = axes[1, 2]
    riesgo_met = float(prediccion_tiempo.get("indice_riesgo_meteorologico", 0.0) or 0.0)
    riesgo_inc = float(estado_ambiental.get("riesgo_incendios", {}).get("indice", 0.0) or 0.0)
    aqi_val = float(estado_ambiental.get("calidad_aire", {}).get("us_aqi_actual") or 0.0)
    aqi_norm = min(100.0, aqi_val * 0.5)
    aridez = float(estado_climatico.get("indice_aridez_p_et0", 0.8) or 0.8)
    estres_hid = min(100.0, max(0.0, (1.0 - aridez) * 100.0))

    categorias = ["Riesgo\nMeteorológico", "Peligro de\nIncendios", "Estrés\nHídrico", "Carga\nAire (AQI)"]
    valores = [riesgo_met, riesgo_inc, estres_hid, aqi_norm]
    colores = [
        "#f85149" if v >= 65 else ("#d29922" if v >= 35 else "#3fb950")
        for v in valores
    ]
    barras = ax6.barh(categorias, valores, color=colores, alpha=0.9, height=0.55)
    ax6.set_xlim(0, 108)
    ax6.set_xlabel("Índice Normalizado (0 - 100)", color="#c9d1d9")
    ax6.set_title("6. Semáforo Integrado (Tiempo, Clima y Ambiente)", color="#e6edf3", fontsize=11, fontweight="bold")
    for b, val in zip(barras, valores):
        ax6.text(val + 1.8, b.get_y() + b.get_height() / 2, f"{val:.1f}", va="center", color="#e6edf3", fontsize=9.5, fontweight="bold")

    act = prediccion_tiempo["actual"]
    fig.suptitle(
        f"PREDICTOR METEOROLÓGICO, CLIMÁTICO Y AMBIENTAL — {nombre_region} ({lat:.2f}, {lon:.2f})\n"
        f"Actual: {act.get('temp_c')} °C ({act.get('condicion')}) | Riesgo Tiempo: {prediccion_tiempo['nivel_riesgo_meteorologico']} "
        f"| Clima: {estado_climatico.get('estado_hidrico')} | Ambiente: {estado_ambiental.get('estado_ambiental')} | {timestamp_str}",
        color="white",
        fontsize=12.0,
        fontweight="bold",
        y=0.985,
    )

    fig.tight_layout(rect=[0.008, 0.01, 0.992, 0.925])
    fig.savefig(ruta_salida, facecolor=fig.get_facecolor(), dpi=115)
    fig.clear()
    return ruta_salida


def generar_mosaico_24_mapas(
    imagenes_full: dict[str, np.ndarray],
    imagenes_roi: dict[str, np.ndarray],
    bbox_pixeles: tuple[int, int, int, int],
    nombre_region: str,
    valoracion_sat: dict,
    prediccion_sat: dict,
    estado_ambiental: dict,
    timestamp_str: str,
) -> str | None:
    """Genera el panel visual de los 24 mapas GOES-19 usando Figure thread-safe."""
    if not imagenes_roi:
        return None

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    ruta_salida = os.path.join(OUTPUT_DIR, f"goes19_ssa_24mapas_{timestamp_str}.png")

    fig = Figure(figsize=(24, 13), dpi=110, facecolor="#0d1117")
    FigureCanvasAgg(fig)
    axes = fig.subplots(4, 6)
    axes_flat = axes.flatten()
    claves_ordenadas = sorted(PRODUCTS.keys())

    for idx, clave in enumerate(claves_ordenadas):
        ax = axes_flat[idx]
        titulo = PRODUCTS[clave]["titulo"]
        ax.set_facecolor("#161b22")
        ax.axis("off")

        if clave in imagenes_roi and imagenes_roi[clave] is not None:
            if clave == "21_Band13_CleanIR" and nombre_region != REGIONES_INTERES["1"]["nombre"]:
                ax.imshow(imagenes_full[clave])
                x1, y1, x2, y2 = bbox_pixeles
                rect = patches.Rectangle(
                    (x1, y1),
                    x2 - x1,
                    y2 - y1,
                    linewidth=1.8,
                    edgecolor="#00e5ff",
                    facecolor="none",
                    linestyle="--",
                )
                ax.add_patch(rect)
                ax.set_title(f"{titulo} [Ref. ROI]", color="#00e5ff", fontsize=8.8, fontweight="bold", pad=4)
            else:
                ax.imshow(imagenes_roi[clave])
                ax.set_title(titulo, color="#e6edf3", fontsize=8.8, fontweight="bold", pad=4)
        else:
            ax.text(0.5, 0.5, "No disponible\nen NOAA STAR", color="#8b949e", fontsize=9, ha="center", va="center")
            ax.set_title(titulo, color="#8b949e", fontsize=8.8, pad=4)

    proy_str = " | ".join([f"{k}: {v}" for k, v in prediccion_sat["proyecciones"].items()])
    fig.suptitle(
        f"GOES-19 (Sector SSA) — Mosaico Multiespectral de 24 Mapas | Región: {nombre_region}\n"
        f"SEVERIDAD SAT: {valoracion_sat['nivel_alerta']} ({valoracion_sat['indice_severidad']}/100) | "
        f"PROYECCIÓN [{proy_str}] ({prediccion_sat['estado_evolutivo']}) | "
        f"AMBIENTE: {estado_ambiental['estado_ambiental']} | {timestamp_str}",
        color="white",
        fontsize=11.5,
        fontweight="bold",
        y=0.985,
    )

    fig.tight_layout(rect=[0.005, 0.005, 0.995, 0.935])
    fig.savefig(ruta_salida, facecolor=fig.get_facecolor(), dpi=110)
    fig.clear()
    return ruta_salida


def generar_reporte_html(
    nombre_region: str,
    lat: float,
    lon: float,
    horizonte: dict,
    prediccion_tiempo: dict,
    estado_climatico: dict,
    estado_ambiental: dict,
    metricas_sat: dict,
    prediccion_sat: dict,
    arqueologia: dict,
    ruta_dashboard: str | None,
    ruta_mosaico: str | None,
    timestamp_str: str,
) -> str:
    """Genera un reporte HTML moderno y autocontenido con pronóstico, clima, ambiente y gráficos."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    ruta_html = os.path.join(OUTPUT_DIR, f"reporte_climatico_{timestamp_str}.html")

    act = prediccion_tiempo.get("actual", {})
    aq = estado_ambiental.get("calidad_aire", {})
    inc = estado_ambiental.get("riesgo_incendios", {})
    baro = prediccion_tiempo.get("tendencia_barometrica", {})

    alertas = prediccion_tiempo.get("alertas", [])
    if alertas:
        alertas_html = "".join(
            f'<div class="alert alert-{a["severidad"].lower()}">'
            f'<strong>[{html.escape(a["severidad"])}] {html.escape(a["tipo"])}:</strong> '
            f'{html.escape(a["detalle"])}</div>'
            for a in alertas
        )
    else:
        alertas_html = '<div class="alert alert-ok"><strong>[SIN ALERTAS]</strong> Sin alertas meteorológicas severas activas para las próximas 72h.</div>'

    filas_nowcast = ""
    for h_item in prediccion_tiempo.get("nowcasting_6h", []):
        filas_nowcast += (
            f"<tr>"
            f"<td>+{h_item['offset_h']}h ({html.escape(str(h_item['hora'])[11:16])})</td>"
            f"<td>{html.escape(str(h_item['condicion']))}</td>"
            f"<td>{h_item['temp_c']} °C (ST {h_item['sensacion_c']} °C)</td>"
            f"<td>{h_item['prob_lluvia_pct']}% / {h_item['lluvia_mm']} mm</td>"
            f"<td>{h_item['viento_kmh']} / ráf. {h_item['rafagas_kmh']} km/h</td>"
            f"<td>{h_item['presion_hpa']} hPa</td>"
            f"<td>{h_item['cape']} J/kg</td>"
            f"</tr>"
        )

    filas_diario = ""
    for d_item in prediccion_tiempo.get("pronostico_diario", []):
        filas_diario += (
            f"<tr>"
            f"<td><strong>{html.escape(str(d_item['fecha']))}</strong></td>"
            f"<td>{html.escape(str(d_item['condicion']))}</td>"
            f"<td>{d_item['temp_min_c']} °C / {d_item['temp_max_c']} °C</td>"
            f"<td>{d_item['lluvia_mm']} mm ({d_item['prob_lluvia_pct']}%)</td>"
            f"<td>{d_item['rafagas_max_kmh']} km/h</td>"
            f"<td>UV {d_item['uv_max']}</td>"
            f"<td>{d_item['et0_mm']} mm</td>"
            f"</tr>"
        )

    clima_items = "".join(f"<li>{html.escape(h)}</li>" for h in estado_climatico.get("hallazgos", []))
    amb_items = "".join(f"<li>{html.escape(h)}</li>" for h in estado_ambiental.get("hallazgos", []))
    rec_items = "".join(f"<li>{html.escape(r)}</li>" for r in estado_ambiental.get("recomendaciones", []))
    pasado_items = "".join(f"<li>{html.escape(c)}</li>" for c in arqueologia.get("comparativa_pasado", []))
    ev_items = "".join(f"<li>{html.escape(e)}</li>" for e in arqueologia.get("eventos_confirmados", []))

    dash_b64 = _img_a_base64(ruta_dashboard)
    mos_b64 = _img_a_base64(ruta_mosaico)

    dash_html = (
        f'<div class="card"><h2>Dashboard de Predicción (Tiempo, Clima y Ambiente)</h2>'
        f'<img class="chart" src="data:image/png;base64,{dash_b64}" alt="Dashboard Predicción"/></div>'
        if dash_b64
        else ""
    )
    mos_html = (
        f'<div class="card"><h2>Mosaico Satelital GOES-19 (24 Productos Multiespectrales)</h2>'
        f'<img class="chart" src="data:image/png;base64,{mos_b64}" alt="Mosaico GOES-19"/></div>'
        if mos_b64
        else ""
    )

    contenido_html = f"""<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pronóstico Meteorológico, Climático y Ambiental — {html.escape(nombre_region)}</title>
  <style>
    :root {{
      --bg: #0d1117; --card: #161b22; --border: #30363d;
      --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff;
      --ok: #3fb950; --warn: #d29922; --danger: #f85149;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0; padding: 24px; background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }}
    .container {{ max-width: 1280px; margin: 0 auto; }}
    header {{
      background: linear-gradient(135deg, #161b22, #1c2536);
      border: 1px solid var(--border); border-radius: 14px; padding: 22px 26px; margin-bottom: 18px;
    }}
    h1 {{ margin: 0 0 6px 0; font-size: 1.55rem; }}
    h2 {{ margin: 0 0 12px 0; font-size: 1.15rem; color: var(--accent); }}
    .sub {{ color: var(--muted); font-size: 0.92rem; }}
    .grid-kpi {{
      display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 14px; margin-bottom: 18px;
    }}
    .kpi {{
      background: var(--card); border: 1px solid var(--border);
      border-radius: 12px; padding: 16px;
    }}
    .kpi-label {{ color: var(--muted); font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.4px; }}
    .kpi-val {{ font-size: 1.55rem; font-weight: 700; margin: 4px 0; }}
    .kpi-sub {{ font-size: 0.85rem; color: var(--muted); }}
    .card {{
      background: var(--card); border: 1px solid var(--border);
      border-radius: 12px; padding: 18px 20px; margin-bottom: 18px;
    }}
    .grid-2 {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 16px; }}
    .alert {{
      padding: 10px 14px; border-radius: 8px; margin-bottom: 8px; font-size: 0.92rem;
      border-left: 4px solid var(--accent); background: #1c2330;
    }}
    .alert-alta {{ border-left-color: var(--danger); background: rgba(248, 81, 73, 0.12); }}
    .alert-moderada {{ border-left-color: var(--warn); background: rgba(210, 153, 34, 0.12); }}
    .alert-ok {{ border-left-color: var(--ok); background: rgba(63, 185, 80, 0.12); }}
    table {{ width: 100%; border-collapse: collapse; font-size: 0.9rem; }}
    th, td {{ padding: 9px 10px; border-bottom: 1px solid var(--border); text-align: left; }}
    th {{ color: var(--muted); font-weight: 600; }}
    ul {{ margin: 6px 0 0 18px; padding: 0; }}
    li {{ margin-bottom: 6px; }}
    img.chart {{ width: 100%; border-radius: 8px; border: 1px solid var(--border); }}
    footer {{ color: var(--muted); font-size: 0.82rem; text-align: center; margin-top: 16px; }}
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>Predictor Meteorológico, Climático y Ambiental — {html.escape(nombre_region)}</h1>
      <div class="sub">
        Coordenadas: {lat:.4f}, {lon:.4f} | Horizonte: {html.escape(horizonte["nombre"])} |
        Generado: {html.escape(timestamp_str)} | Fuentes: {html.escape(str(prediccion_tiempo.get("fuente")))} + GOES-19 ({metricas_sat.get("productos_disponibles", 0)}/24 mapas)
      </div>
    </header>

    <div class="card">
      <h2>Alertas Activas y Síntesis</h2>
      {alertas_html}
      <p style="margin:10px 0 0 0;">{html.escape(str(prediccion_tiempo.get("sintesis", "")))}</p>
    </div>

    <div class="grid-kpi">
      <div class="kpi">
        <div class="kpi-label">Temperatura Actual</div>
        <div class="kpi-val">{act.get("temp_c", "N/D")} °C</div>
        <div class="kpi-sub">Sensación: {act.get("sensacion_c", "N/D")} °C | {html.escape(str(act.get("condicion", "N/D")))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Riesgo Meteorológico</div>
        <div class="kpi-val">{prediccion_tiempo.get("indice_riesgo_meteorologico", "N/D")} / 100</div>
        <div class="kpi-sub">{html.escape(str(prediccion_tiempo.get("nivel_riesgo_meteorologico", "N/D")))} | ΔP 12h: {baro.get("delta_12h_hpa", "N/D")} hPa</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Calidad del Aire (US AQI)</div>
        <div class="kpi-val">{aq.get("us_aqi_actual", "N/D")}</div>
        <div class="kpi-sub">{html.escape(str(aq.get("categoria_actual", "N/D")))} | PM2.5: {aq.get("pm2_5", "N/D")} µg/m³</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Peligro de Incendios</div>
        <div class="kpi-val">{inc.get("indice", "N/D")} / 100</div>
        <div class="kpi-sub">Nivel: {html.escape(str(inc.get("nivel", "N/D")))} | Focos GOES-19: {inc.get("focos_satelitales", 0)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Estado Hídrico / Clima</div>
        <div class="kpi-val" style="font-size:1.05rem;">{html.escape(str(estado_climatico.get("estado_hidrico", "N/D")))}</div>
        <div class="kpi-sub">Saldo {estado_climatico.get("dias_historicos", 0)}d: {estado_climatico.get("balance_hist_mm", "N/D")} mm | P/ET0: {estado_climatico.get("indice_aridez_p_et0", "N/D")}</div>
      </div>
    </div>

    {dash_html}

    <div class="card">
      <h2>Nowcasting Horario (Próximas 6 Horas)</h2>
      <table>
        <thead>
          <tr><th>Hora</th><th>Condición</th><th>Temperatura</th><th>Lluvia</th><th>Viento</th><th>Presión</th><th>CAPE</th></tr>
        </thead>
        <tbody>{filas_nowcast or '<tr><td colspan="7">Sin datos horarios NWP.</td></tr>'}</tbody>
      </table>
    </div>

    <div class="card">
      <h2>Pronóstico Meteorológico Extendido (Diario)</h2>
      <table>
        <thead>
          <tr><th>Fecha</th><th>Condición</th><th>Mín / Máx</th><th>Lluvia (Prob.)</th><th>Ráfagas Máx</th><th>UV Máx</th><th>ET0</th></tr>
        </thead>
        <tbody>{filas_diario or '<tr><td colspan="7">Sin datos diarios NWP.</td></tr>'}</tbody>
      </table>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>Diagnóstico y Tendencia Climática</h2>
        <p><strong>Tendencia térmica:</strong> {html.escape(str(estado_climatico.get("tendencia_termica", "N/D")))}</p>
        <ul>{clima_items}</ul>
      </div>
      <div class="card">
        <h2>Estado Ambiental, Aire y Recomendaciones</h2>
        <p><strong>Estado ambiental:</strong> {html.escape(str(estado_ambiental.get("estado_ambiental", "N/D")))}</p>
        <ul>{amb_items}</ul>
        <h2 style="margin-top:14px;">Recomendaciones</h2>
        <ul>{rec_items}</ul>
      </div>
    </div>

    <div class="card">
      <h2>Teledetección Satelital GOES-19, Bioma y Auditoría</h2>
      <p><strong>Tendencia satelital:</strong> {html.escape(str(prediccion_sat.get("estado_evolutivo")))} |
         <strong>Cinemática:</strong> {html.escape(str(prediccion_sat.get("direccion_flujo")))} |
         <strong>Auditoría previa:</strong> {html.escape(str(prediccion_sat.get("auditoria_anterior", {}).get("veredicto_pronostico", "")))}</p>
      <p><strong>Bioma:</strong> {html.escape(str(arqueologia.get("diagnostico_bioma", "")))}</p>
      <ul>{pasado_items}{ev_items}</ul>
    </div>

    {mos_html}

    <footer>
      Sistema Integrado de Predicción Meteorológica, Climática y Ambiental (GOES-19 NOAA STAR + Open-Meteo ECMWF/CAMS)
    </footer>
  </div>
</body>
</html>
"""

    with open(ruta_html, "w", encoding="utf-8") as f:
        f.write(contenido_html)
    return ruta_html
