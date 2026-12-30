"""
Pruebas unitarias e integración para el Predictor Meteorológico, Climático y Ambiental.
"""

from datetime import datetime, timezone
import os
import tempfile
import unittest

import numpy as np

from predictor_clima.config import (
    HORIZONTES_TEMPORALES,
    REGIONES_INTERES,
    describir_codigo_wmo,
    detectar_region_ssa,
    latlon_a_bbox_ssa,
    latlon_a_norm_ssa,
    norm_ssa_a_latlon,
)
from predictor_clima.modelos_numericos import generar_datos_demo
from predictor_clima.motor_prediccion import (
    analizar_estado_climatico,
    predecir_estado_ambiental,
    predecir_tiempo,
    valorar_situacion_satelital,
)
from predictor_clima.satelite_goes19 import (
    analizar_arqueologia_ambiental_retrospectiva,
    analizar_multiespectral,
    calcular_elevacion_solar,
    estimar_vector_desplazamiento,
    recortar_roi,
    rgb_a_hsv_numpy,
)
from predictor_clima.visualizacion import generar_dashboard_prediccion, generar_reporte_html


class TestPredictorClima(unittest.TestCase):
    def test_config_y_wmo(self):
        self.assertEqual(len(REGIONES_INTERES), 11)
        self.assertEqual(len(HORIZONTES_TEMPORALES), 4)
        self.assertEqual(describir_codigo_wmo(0), "Cielo despejado")
        self.assertEqual(describir_codigo_wmo(95), "Tormenta eléctrica")
        self.assertEqual(describir_codigo_wmo(None), "Sin dato")

        bbox = latlon_a_bbox_ssa(-34.60, -58.38)
        self.assertEqual(len(bbox), 4)
        self.assertTrue(0.0 <= bbox[0] < bbox[2] <= 1.0)
        self.assertTrue(0.0 <= bbox[1] < bbox[3] <= 1.0)

        nx, ny = latlon_a_norm_ssa(-34.6037, -58.3816)
        inv = norm_ssa_a_latlon(nx, ny)
        self.assertIsNotNone(inv)
        self.assertAlmostEqual(inv[0], -34.6037, delta=0.08)
        self.assertAlmostEqual(inv[1], -58.3816, delta=0.08)

        self.assertEqual(detectar_region_ssa(-34.6037, -58.3816), "2")
        self.assertEqual(detectar_region_ssa(-26.8241, -65.2226), "7")
        self.assertEqual(detectar_region_ssa(40.4168, -3.7038), "outside")

    def test_elevacion_solar_dia_y_noche(self):
        # Mediodía solar en Buenos Aires (~15:50 UTC) -> elevación claramente positiva
        dt_dia = datetime(2026, 1, 15, 16, 0, tzinfo=timezone.utc)
        elev_dia = calcular_elevacion_solar(-34.60, -58.38, dt_dia)
        self.assertGreater(elev_dia, 50.0)

        # Medianoche en Buenos Aires (~03:00 UTC) -> elevación negativa
        dt_noche = datetime(2026, 1, 15, 3, 0, tzinfo=timezone.utc)
        elev_noche = calcular_elevacion_solar(-34.60, -58.38, dt_noche)
        self.assertLess(elev_noche, -10.0)

    def test_satelite_multiespectral_y_flujo_optico(self):
        img_geo = np.full((120, 160, 3), 200, dtype=np.uint8)
        img_b02 = np.full((120, 160, 3), 60, dtype=np.uint8)
        img_b03 = np.full((120, 160, 3), 140, dtype=np.uint8)
        roi, coords = recortar_roi(img_geo, (0.2, 0.2, 0.8, 0.8))
        self.assertEqual(roi.shape[0], coords[3] - coords[1])

        h, s, v = rgb_a_hsv_numpy(img_geo)
        self.assertEqual(h.shape, (120, 160))
        self.assertEqual(v[0, 0], 200)

        dt_dia = datetime(2026, 1, 15, 16, 0, tzinfo=timezone.utc)
        metricas_dia = analizar_multiespectral(
            {"01_GeoColor": img_geo, "10_Band02_Red": img_b02, "11_Band03_Veggie": img_b03},
            lat=-34.60,
            lon=-58.38,
            dt_utc=dt_dia,
        )
        self.assertTrue(metricas_dia["iluminacion_diurna"])
        self.assertGreater(metricas_dia["pseudo_ndvi_medio"], 0.35)

        dt_noche = datetime(2026, 1, 15, 3, 0, tzinfo=timezone.utc)
        metricas_noche = analizar_multiespectral(
            {"01_GeoColor": img_geo, "10_Band02_Red": img_b02, "11_Band03_Veggie": img_b03},
            lat=-34.60,
            lon=-58.38,
            dt_utc=dt_noche,
        )
        self.assertFalse(metricas_noche["iluminacion_diurna"])
        self.assertIsNone(metricas_noche["pseudo_ndvi_medio"])

        # Flujo óptico sobre patrón desplazado
        base = np.zeros((160, 160, 3), dtype=np.uint8)
        base[60:100, 60:100, :] = 255
        desplazada = np.zeros((160, 160, 3), dtype=np.uint8)
        desplazada[60:100, 68:108, :] = 255
        dx, dy, direccion = estimar_vector_desplazamiento(base, desplazada)
        self.assertGreater(dx, 0)
        self.assertIn("Este", direccion)

    def test_pipeline_demo_completo_y_reportes(self):
        meteo, aire, sat = generar_datos_demo(lat=-34.60, lon=-58.38, dias_futuro=7, dias_pasados=30)
        horizonte = HORIZONTES_TEMPORALES["4"]

        val_sat = valorar_situacion_satelital(sat)
        self.assertGreaterEqual(val_sat["indice_severidad"], 0.0)
        self.assertLessEqual(val_sat["indice_severidad"], 100.0)

        pred_t = predecir_tiempo(meteo, sat, val_sat, horizonte)
        self.assertTrue(pred_t["disponible_nwp"])
        self.assertEqual(len(pred_t["nowcasting_6h"]), 6)
        self.assertGreaterEqual(len(pred_t["pronostico_diario"]), 7)

        clima = analizar_estado_climatico(meteo, pred_t, sat)
        self.assertTrue(clima["disponible"])
        self.assertEqual(clima["dias_historicos"], 30)

        amb = predecir_estado_ambiental(aire, pred_t, clima, sat)
        self.assertTrue(amb["disponible_cams"])
        self.assertIsNotNone(amb["calidad_aire"]["us_aqi_actual"])
        self.assertGreaterEqual(amb["riesgo_incendios"]["indice"], 0.0)

        arq = analizar_arqueologia_ambiental_retrospectiva(
            "AMBA y Río de la Plata", sat, [{"horas_atras": 0.0, "ndvi": sat["pseudo_ndvi_medio"]}]
        )
        self.assertIn("diagnostico_bioma", arq)

        # Verificar generación de PNG y HTML en directorio temporal
        import predictor_clima.visualizacion as vis

        orig_out = vis.OUTPUT_DIR
        with tempfile.TemporaryDirectory() as tmpdir:
            vis.OUTPUT_DIR = tmpdir
            try:
                ruta_png = generar_dashboard_prediccion(
                    "AMBA Demo", -34.60, -58.38, meteo, pred_t, clima, amb, "test_ts"
                )
                self.assertIsNotNone(ruta_png)
                self.assertTrue(os.path.exists(ruta_png))

                ruta_html = generar_reporte_html(
                    "AMBA Demo",
                    -34.60,
                    -58.38,
                    horizonte,
                    pred_t,
                    clima,
                    amb,
                    sat,
                    {
                        "estado_evolutivo": "ESTABLE",
                        "direccion_flujo": "Cuasi-estacionario",
                        "auditoria_anterior": {"veredicto_pronostico": "OK"},
                    },
                    arq,
                    ruta_png,
                    None,
                    "test_ts",
                )
                self.assertTrue(os.path.exists(ruta_html))
                with open(ruta_html, "r", encoding="utf-8") as f:
                    html_txt = f.read()
                self.assertIn("AMBA Demo", html_txt)
                self.assertIn("data:image/png;base64,", html_txt)
            finally:
                vis.OUTPUT_DIR = orig_out


class TestWebAPI(unittest.TestCase):
    def test_endpoints_web_basicos(self):
        import asyncio
        import app_web

        resp_index = asyncio.run(app_web.index())
        self.assertTrue(os.path.exists(resp_index.path))

        cfg = asyncio.run(app_web.api_config())
        self.assertEqual(len(cfg["regiones"]), 11)
        self.assertEqual(len(cfg["productos_satelite"]), 24)

        req = app_web.SolicitudPrediccion(
            region_id="2",
            horizonte_id="4",
            incluir_satelite=False,
            modo_demo=True,
            generar_archivos=False,
        )
        data = asyncio.run(app_web.api_predecir(req))
        self.assertIn("prediccion_tiempo", data)
        self.assertIn("estado_climatico", data)
        self.assertIn("estado_ambiental", data)
        self.assertIn("series_horarias_72h", data)
        self.assertIn("wind_direction_10m", data["series_horarias_72h"])
        self.assertEqual(data["coordenadas"]["region_detectada_id"], "2")

        self.assertTrue(os.path.exists(asyncio.run(app_web.manifest_webmanifest()).path))
        self.assertTrue(os.path.exists(asyncio.run(app_web.service_worker()).path))
        self.assertTrue(os.path.exists(asyncio.run(app_web.icon_svg()).path))
        self.assertTrue(os.path.exists(asyncio.run(app_web.inteligencia_js()).path))
        self.assertTrue(os.path.exists(asyncio.run(app_web.experiencia_js()).path))
        self.assertTrue(os.path.exists(asyncio.run(app_web.edicion_diaria_json()).path))


if __name__ == "__main__":
    unittest.main()
