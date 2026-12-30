#!/usr/bin/env python3
"""Agente Editor Dedicado del Observatorio (Gemini API — google-genai Interactions API).

Recorre la página web (`web/index.html`) sección por sección, extrae los textos
visibles orientados al público (títulos, subtítulos, etiquetas y guías) y utiliza
`gemini-helium` a través de `client.interactions.create(...)` para reescribirlos
con un estilo claro, divulgativo, riguroso y libre de tecnicismos crudos o
paréntesis innecesarios.

Uso:
    GEMINI_API_KEY=... python3 scripts/agente_editor_gemini.py --dry-run
    GEMINI_API_KEY=... python3 scripts/agente_editor_gemini.py --apply
"""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
INDEX_HTML = ROOT / "web" / "index.html"
REPORT_PATH = ROOT / "scripts" / "editorial_report.json"

MODEL_NAME = "gemini-helium"

SYSTEM_GUIDE = """Sos el Agente Editor Jefe de 'Observatorio del Tiempo y del Planeta', un espacio abierto de difusión, experimentación y concientización sobre el clima y el ambiente.

Reglas editoriales estrictas:
1. Escribí en español rioplatense/neutro cálido, claro, ilustrativo y riguroso.
2. Cuando aparezca un concepto técnico, mantené el nombre correcto acompañado de una explicación cotidiana natural, sin abusar de paréntesis ni siglas sin contexto.
3. Eliminá cualquier rastro de fase de pruebas, jerga interna de desarrollo o menciones a "API key", "demo" técnico o "productos generados".
4. Respetá la brevedad de cada elemento de interfaz (títulos cortos, subtítulos de una frase, etiquetas concisas).
5. Nunca modifiques variables, unidades reales (°C, mm, km/h, hPa) ni emojis funcionales que ayuden a navegar.
6. Devolvé estrictamente un objeto JSON válido que mapee cada índice numérico (string) a su texto reescrito."""

EDITABLE_PATTERN = re.compile(
    r'(<(?P<tag>h1|h2|h3|span|p|label)\b[^>]*class="[^"]*(?:brand-sub|card-title|card-subtitle|plain-summary-text|pollutant-desc|pollutant-origin|aqi-ref-item|horo-disclaimer)[^"]*"[^>]*>)(?P<text>[^<>{}]+)(</(?P=tag)>)'
)


def extraer_segmentos(html: str) -> list[dict[str, Any]]:
    segmentos: list[dict[str, Any]] = []
    for idx, match in enumerate(EDITABLE_PATTERN.finditer(html)):
        texto = match.group("text").strip()
        if len(texto) < 12 or texto in ("---", "--", "-- °C"):
            continue
        segmentos.append(
            {
                "id": str(idx),
                "start": match.start("text"),
                "end": match.end("text"),
                "original": match.group("text"),
                "limpio": texto,
            }
        )
    return segmentos


def reescribir_lote_con_gemini(lote: list[dict[str, Any]], api_key: str) -> dict[str, str]:
    from google import genai

    client = genai.Client(api_key=api_key)
    payload = {item["id"]: item["limpio"] for item in lote}
    interaction = client.interactions.create(
        model=MODEL_NAME,
        system_instruction=SYSTEM_GUIDE,
        input=(
            "Revisá y reescribí los siguientes textos de la página web siguiendo las reglas editoriales. "
            "Si un texto ya es excelente, podés conservarlo o pulirlo levemente. "
            "Devolvé únicamente JSON válido con las mismas claves.\n\n"
            + json.dumps(payload, ensure_ascii=False, indent=2)
        ),
    )
    raw = (interaction.output_text or "").strip()
    raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    parsed = json.loads(raw)
    return {str(k): str(v).strip() for k, v in parsed.items() if isinstance(v, str) and v.strip()}


def ejecutar_editor(apply_changes: bool = False, batch_size: int = 25) -> dict[str, Any]:
    html = INDEX_HTML.read_text(encoding="utf-8")
    segmentos = extraer_segmentos(html)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()

    if not api_key:
        raise RuntimeError(
            "Falta GEMINI_API_KEY en el entorno. Configurala para ejecutar el Agente Editor con Gemini API (gemini-helium)."
        )

    propuestas: dict[str, str] = {}
    for i in range(0, len(segmentos), batch_size):
        lote = segmentos[i : i + batch_size]
        propuestas.update(reescribir_lote_con_gemini(lote, api_key))

    cambios: list[dict[str, str]] = []
    nuevo_html = html
    # Reemplazar de atrás hacia adelante para preservar offsets
    for seg in reversed(segmentos):
        nuevo = propuestas.get(seg["id"])
        if nuevo and nuevo != seg["limpio"] and "<" not in nuevo and ">" not in nuevo:
            cambios.append({"id": seg["id"], "antes": seg["limpio"], "despues": nuevo})
            nuevo_html = nuevo_html[: seg["start"]] + nuevo + nuevo_html[seg["end"] :]

    cambios.reverse()
    reporte = {
        "modelo": MODEL_NAME,
        "archivo": str(INDEX_HTML.relative_to(ROOT)),
        "segmentos_analizados": len(segmentos),
        "cambios_propuestos": len(cambios),
        "aplicado": apply_changes,
        "cambios": cambios,
    }
    REPORT_PATH.write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding="utf-8")

    if apply_changes and cambios:
        INDEX_HTML.write_text(nuevo_html, encoding="utf-8")

    return reporte


def main() -> None:
    parser = argparse.ArgumentParser(description="Agente Editor Dedicado con Gemini API (gemini-helium)")
    parser.add_argument("--apply", action="store_true", help="Aplica las reescrituras directamente sobre web/index.html")
    parser.add_argument("--dry-run", action="store_true", help="Solo genera el reporte sin modificar archivos")
    args = parser.parse_args()

    reporte = ejecutar_editor(apply_changes=bool(args.apply and not args.dry_run))
    print(
        f"Agente Editor ({reporte['modelo']}): {reporte['segmentos_analizados']} textos analizados, "
        f"{reporte['cambios_propuestos']} mejoras generadas (aplicado={reporte['aplicado']})."
    )


if __name__ == "__main__":
    main()
