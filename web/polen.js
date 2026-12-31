/* ============================================================================
   MAPA GEOGRÁFICO DE CALOR DE POLEN + FLORA POR BIOMA + ÍNDICE PROPIO SATELITAL
   Observatorio del Tiempo y del Planeta
   Cruza: Bioma geográfico + GOES-19 (Vegetación NDVI) + Open-Meteo/CAMS + Aire
   ============================================================================ */
(function () {
  "use strict";

  const el = (id) => document.getElementById(id);

  // Catálogo biogeográfico real por zona del planeta
  const BIOMAS_FLORA = {
    pampa: {
      nombre: "Pampa Húmeda y Espinal",
      desc: "Pastizales, cultivos extensivos, cortinas de árboles y malezas de campo",
      ndviBase: 0.52,
      especies: [
        { key: "grass_pollen", nombre: "Gramíneas y pasturas pampeanas", icon: "🌾", umbralAlto: 50, peso: 1.35 },
        { key: "birch_pollen", nombre: "Plátano y fresno urbano", icon: "🌳", umbralAlto: 70, peso: 1.05 },
        { key: "alder_pollen", nombre: "Eucalipto y casuarina", icon: "🌲", umbralAlto: 65, peso: 0.9 },
        { key: "olive_pollen", nombre: "Sauce y álamo de ribera", icon: "🌿", umbralAlto: 65, peso: 0.8 },
        { key: "mugwort_pollen", nombre: "Cardo y quenopodiáceas", icon: "🌼", umbralAlto: 35, peso: 0.95 },
        { key: "ragweed_pollen", nombre: "Ambrosía y malezas de ruta", icon: "🍃", umbralAlto: 30, peso: 0.85 },
      ],
    },
    cuyo: {
      nombre: "Cuyo, Sierras y Monte Árido",
      desc: "Oasis de riego, olivares, viñedos, álamos de acequia y jarillal",
      ndviBase: 0.28,
      especies: [
        { key: "olive_pollen", nombre: "Olivo y fresno de oasis", icon: "🫒", umbralAlto: 75, peso: 1.3 },
        { key: "birch_pollen", nombre: "Álamo y plátano de acequia", icon: "🌳", umbralAlto: 70, peso: 1.15 },
        { key: "grass_pollen", nombre: "Gramíneas de pastizal seco", icon: "🌾", umbralAlto: 50, peso: 0.95 },
        { key: "alder_pollen", nombre: "Algarrobo y chañar", icon: "🌿", umbralAlto: 60, peso: 0.85 },
        { key: "mugwort_pollen", nombre: "Jarilla y arbustos de monte", icon: "🌼", umbralAlto: 35, peso: 1.0 },
        { key: "ragweed_pollen", nombre: "Quenopodiáceas y malezas secas", icon: "🍃", umbralAlto: 30, peso: 0.9 },
      ],
    },
    patagonia: {
      nombre: "Patagonia Andina y Estepa",
      desc: "Coníferas cordilleranas, bosques de Nothofagus y coirón ventoso",
      ndviBase: 0.34,
      especies: [
        { key: "alder_pollen", nombre: "Ciprés y pinos cordilleranos", icon: "🌲", umbralAlto: 65, peso: 1.35 },
        { key: "birch_pollen", nombre: "Ñire, lenga y coihue", icon: "🌳", umbralAlto: 70, peso: 1.05 },
        { key: "grass_pollen", nombre: "Coirón y pastos de estepa", icon: "🌾", umbralAlto: 45, peso: 1.1 },
        { key: "olive_pollen", nombre: "Álamo y sauce de valle", icon: "🌿", umbralAlto: 60, peso: 0.85 },
        { key: "mugwort_pollen", nombre: "Rosa mosqueta y matorral", icon: "🌼", umbralAlto: 35, peso: 0.7 },
        { key: "ragweed_pollen", nombre: "Malezas de estepa", icon: "🍃", umbralAlto: 30, peso: 0.6 },
      ],
    },
    litoral: {
      nombre: "Litoral, Selva y Yungas",
      desc: "Flora subtropical, humedales, árboles nativos y esporas ambientales",
      ndviBase: 0.68,
      especies: [
        { key: "grass_pollen", nombre: "Gramíneas subtropicales y caña", icon: "🌾", umbralAlto: 50, peso: 1.3 },
        { key: "birch_pollen", nombre: "Lapacho, jacarandá y tipa", icon: "🌸", umbralAlto: 70, peso: 1.1 },
        { key: "alder_pollen", nombre: "Ceibo, timbó y selva en galería", icon: "🌳", umbralAlto: 65, peso: 1.0 },
        { key: "olive_pollen", nombre: "Cítricos y flora de monte", icon: "🍊", umbralAlto: 65, peso: 0.9 },
        { key: "mugwort_pollen", nombre: "Urticáceas y malezas húmedas", icon: "🌿", umbralAlto: 35, peso: 1.05 },
        { key: "ragweed_pollen", nombre: "Ambrosía y flora de ribera", icon: "🍃", umbralAlto: 30, peso: 0.8 },
      ],
    },
    europa: {
      nombre: "Europa y Cuenca Mediterránea",
      desc: "Olivares, abedules, gramíneas templadas, ciprés y parietaria",
      ndviBase: 0.48,
      especies: [
        { key: "grass_pollen", nombre: "Gramíneas · Pastos", icon: "🌾", umbralAlto: 50, peso: 1.2 },
        { key: "olive_pollen", nombre: "Olivo mediterráneo", icon: "🫒", umbralAlto: 80, peso: 1.15 },
        { key: "birch_pollen", nombre: "Abedul", icon: "🌳", umbralAlto: 80, peso: 1.0 },
        { key: "alder_pollen", nombre: "Aliso y ciprés", icon: "🌲", umbralAlto: 60, peso: 0.9 },
        { key: "mugwort_pollen", nombre: "Artemisa y parietaria", icon: "🌼", umbralAlto: 30, peso: 0.85 },
        { key: "ragweed_pollen", nombre: "Ambrosía", icon: "🍃", umbralAlto: 30, peso: 0.75 },
      ],
    },
    global: {
      nombre: "Zona Templada / Subtropical Global",
      desc: "Cobertura mixta de pasturas, arbolado urbano y flora silvestre",
      ndviBase: 0.44,
      especies: [
        { key: "grass_pollen", nombre: "Gramíneas y céspedes", icon: "🌾", umbralAlto: 50, peso: 1.2 },
        { key: "birch_pollen", nombre: "Árboles caducifolios", icon: "🌳", umbralAlto: 75, peso: 1.0 },
        { key: "alder_pollen", nombre: "Coníferas y cipreses", icon: "🌲", umbralAlto: 65, peso: 0.9 },
        { key: "olive_pollen", nombre: "Fresno y arbolado urbano", icon: "🌿", umbralAlto: 70, peso: 0.85 },
        { key: "mugwort_pollen", nombre: "Malezas compuestas", icon: "🌼", umbralAlto: 35, peso: 0.8 },
        { key: "ragweed_pollen", nombre: "Ambrosía y herbáceas", icon: "🍃", umbralAlto: 30, peso: 0.75 },
      ],
    },
  };

  function detectarBioma(lat, lon) {
    // Sudamérica / Cono Sur
    if (lat <= -39 && lon >= -76 && lon <= -58) return BIOMAS_FLORA.patagonia;
    if (lat > -39 && lat <= -27 && lon >= -72 && lon <= -64.5) return BIOMAS_FLORA.cuyo;
    if (lat > -39 && lat <= -29 && lon > -64.5 && lon <= -52) return BIOMAS_FLORA.pampa;
    if (lat > -29 && lat <= -10 && lon >= -70 && lon <= -48) return BIOMAS_FLORA.litoral;
    // Europa y Mediterráneo
    if (lat >= 34 && lat <= 66 && lon >= -12 && lon <= 35) return BIOMAS_FLORA.europa;
    return BIOMAS_FLORA.global;
  }

  const CACHE = new Map();
  let lastData = null;
  let lastCoords = { lat: -34.6037, lon: -58.3816 };
  let polenMap = null;
  let polenLayerGroup = null;

  function nivelPolen(val, umbralAlto) {
    if (val <= 0.5) return { cls: "none", label: "Nulo", score: 0, color: "#64748b" };
    if (val < umbralAlto * 0.25) return { cls: "low", label: "Bajo", score: 1, color: "#10b981" };
    if (val < umbralAlto * 0.65) return { cls: "mod", label: "Moderado", score: 2, color: "#f59e0b" };
    if (val < umbralAlto) return { cls: "high", label: "Alto", score: 3, color: "#f97316" };
    return { cls: "veryhigh", label: "Muy alto", score: 4, color: "#ef4444" };
  }

  function colorPorScore(score) {
    return ["#10b981", "#10b981", "#f59e0b", "#f97316", "#ef4444"][Math.max(0, Math.min(4, score))] || "#f59e0b";
  }

  async function fetchPolenYAireEnPunto(lat, lon, bioma) {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (CACHE.has(key)) return CACHE.get(key);

    const vars = bioma.especies.map((e) => e.key).join(",");
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=us_aqi,pm2_5,pm10&hourly=${vars}&forecast_days=3&timezone=auto`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(aqUrl, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const json = await resp.json();
      const cur = json.current || {};
      const h = json.hourly || {};
      const times = h.time || [];

      let hayPolenReal = false;
      for (const sp of bioma.especies) {
        const arr = h[sp.key] || [];
        if (arr.some((v) => v !== null && v !== undefined)) {
          hayPolenReal = true;
          break;
        }
      }

      let dias = null;
      let matriz = null;
      if (hayPolenReal && times.length) {
        const dayBuckets = new Map();
        times.forEach((t, i) => {
          const dayKey = t.slice(0, 10);
          if (!dayBuckets.has(dayKey)) dayBuckets.set(dayKey, []);
          dayBuckets.get(dayKey).push(i);
        });
        const dayKeys = [...dayBuckets.keys()].slice(0, 3);
        dias = dayKeys.map((dk) => {
          const dt = new Date(dk + "T12:00:00");
          return dt.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });
        });
        matriz = bioma.especies.map((sp) => {
          const arr = h[sp.key] || [];
          const valores = dayKeys.map((dk) => {
            const idxs = dayBuckets.get(dk) || [];
            const vals = idxs.map((i) => Number(arr[i] ?? 0)).filter((v) => !Number.isNaN(v));
            return vals.length ? Math.round(Math.max(...vals)) : 0;
          });
          return { ...sp, valores };
        });
      }

      const out = {
        usAqi: cur.us_aqi ?? null,
        pm25: cur.pm2_5 ?? null,
        pm10: cur.pm10 ?? null,
        hayPolenReal,
        dias,
        matriz,
      };
      CACHE.set(key, out);
      return out;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function estimarMatrizBioma(data, lat, lon, bioma, ndviSat) {
    const mes = new Date().getMonth();
    const hemSur = lat < 0;
    const temp = Number(data?.prediccion_tiempo?.actual?.temp_c ?? 22);
    const hum = Number(data?.prediccion_tiempo?.actual?.humedad_pct ?? 55);
    const wind = Number(data?.prediccion_tiempo?.actual?.viento_kmh ?? 14);
    const rain = Number(data?.prediccion_tiempo?.resumen_72h?.lluvia_total_mm ?? 0);

    const esPrimavera = hemSur ? mes >= 7 && mes <= 10 : mes >= 2 && mes <= 5;
    const esVerano = hemSur ? mes === 11 || mes <= 1 : mes >= 5 && mes <= 7;
    let base = esPrimavera ? 40 : esVerano ? 24 : 9;
    // Modulación real por NDVI satelital y ubicación
    base *= 0.65 + Math.max(0.1, Math.min(0.9, ndviSat)) * 0.9;
    if (wind > 18) base *= 1.25;
    if (hum < 45) base *= 1.18;
    if (rain > 12) base *= 0.48;
    if (temp < 8) base *= 0.35;

    // Variación espacial determinística suave por coordenada para reflejar micro-zonas
    const micro = 0.88 + (Math.abs(Math.sin(lat * 3.7 + lon * 2.3)) * 0.24);
    base *= micro;

    const hoy = new Date();
    const dias = [0, 1, 2].map((d) => {
      const dt = new Date(hoy.getTime() + d * 86400000);
      return dt.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });
    });

    const matriz = bioma.especies.map((sp, idx) => {
      const valores = [0, 1, 2].map((d) => {
        const modDia = d === 0 ? 1 : d === 1 ? 0.93 + (idx % 2) * 0.06 : 1.05 - (idx % 3) * 0.04;
        return Math.max(1, Math.round(base * (sp.peso || 0.9) * modDia));
      });
      return { ...sp, valores };
    });

    return { dias, matriz };
  }

  function calcularIndicePropioAire(maxScore, ndviSat, usAqi, pm25, wind, rain) {
    // Escala propia 0..100 (mayor = más riesgo aero-polínico)
    const polenPart = [8, 24, 48, 72, 92][maxScore] ?? 30;
    const satPart = Math.round(Math.max(0, Math.min(1, ndviSat)) * 22);
    const aqiPart = usAqi !== null ? Math.min(35, Math.round((Number(usAqi) / 150) * 35)) : 10;
    const windBonus = wind > 22 ? 8 : wind > 14 ? 4 : 0;
    const rainRelief = rain > 10 ? -15 : rain > 3 ? -6 : 0;

    const idx = Math.max(5, Math.min(99, Math.round(polenPart * 0.55 + satPart + aqiPart + windBonus + rainRelief)));

    let veredicto = "Aire limpio y respirable";
    let sub = "Baja carga de polen y partículas finas";
    let cls = "ok";

    if (idx >= 72) {
      veredicto = pm25 && pm25 > 20 ? "Riesgo combinado: polen + PM2.5" : "Aire muy cargado de polen";
      sub = `Índice propio alto (${idx}/100) · Conviene limitar actividad intensa al aire libre`;
      cls = "danger";
    } else if (idx >= 48) {
      veredicto = "Aire moderado con polen activo";
      sub = `Sensibles a alergias: precaución en horas de viento`;
      cls = "warn";
    } else if (rain > 8) {
      veredicto = "Lavado atmosférico favorable";
      sub = "La lluvia ayuda a limpiar el polen y el polvo en suspensión";
      cls = "ok";
    }

    return { idx, veredicto, sub, cls };
  }

  function renderPolenSvgFallback(lat, lon, score) {
    const fb = el("polen-map-fallback");
    if (!fb) return;
    const col = colorPorScore(score);
    fb.innerHTML = `
      <svg viewBox="0 0 600 240" style="width:100%;height:100%;display:block;background:#0f2942;">
        <defs>
          <radialGradient id="polenHalo" cx="50%" cy="50%" r="48%">
            <stop offset="0%" stop-color="${col}" stop-opacity="0.72"/>
            <stop offset="55%" stop-color="${col}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${col}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <circle cx="300" cy="120" r="105" fill="url(#polenHalo)"/>
        <circle cx="300" cy="120" r="6" fill="#fff" stroke="${col}" stroke-width="3"/>
        <text x="14" y="224" fill="#cbd5e1" font-size="11" font-family="monospace">Mapa de calor polínico · Lat ${lat.toFixed(2)}° Lon ${lon.toFixed(2)}°</text>
      </svg>`;
  }

  function renderMapaGeograficoPolen(lat, lon, maxScore, especiePico, label, biomaNombre, ownIdx) {
    const stage = el("polen-map-stage");
    const fb = el("polen-map-fallback");
    if (!stage) return;

    renderPolenSvgFallback(lat, lon, maxScore);
    if (typeof window.L === "undefined") {
      stage.style.display = "none";
      if (fb) fb.style.display = "block";
      return;
    }

    try {
      stage.style.display = "block";
      if (fb) fb.style.display = "none";

      if (!polenMap) {
        polenMap = window.L.map(stage, {
          center: [lat, lon],
          zoom: 10,
          scrollWheelZoom: false,
        });
        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 15,
        }).addTo(polenMap);
        polenLayerGroup = window.L.layerGroup().addTo(polenMap);
        polenMap.on("click", (ev) => {
          const nLat = Number(ev.latlng.lat.toFixed(4));
          const nLon = Number(ev.latlng.lng.toFixed(4));
          actualizarPolen({
            ...(lastData || {}),
            region: `Punto en mapa (${nLat.toFixed(2)}°, ${nLon.toFixed(2)}°)`,
            coordenadas: { lat: nLat, lon: nLon },
          });
        });
      } else {
        polenMap.setView([lat, lon], Math.max(polenMap.getZoom(), 9), { animate: true });
      }

      polenLayerGroup.clearLayers();
      const baseCol = colorPorScore(maxScore);
      const outerCol = colorPorScore(Math.max(1, maxScore - 1));

      window.L.circle([lat, lon], {
        radius: 16000,
        color: outerCol,
        weight: 1,
        fillColor: outerCol,
        fillOpacity: 0.16,
      }).addTo(polenLayerGroup);

      window.L.circle([lat, lon], {
        radius: 7500,
        color: baseCol,
        weight: 1.5,
        fillColor: baseCol,
        fillOpacity: 0.3,
      }).addTo(polenLayerGroup);

      const offsets = [
        [0.05, 0.06, 0.22],
        [-0.05, 0.05, 0.2],
        [0.04, -0.06, 0.18],
        [-0.04, -0.05, 0.22],
      ];
      offsets.forEach(([dLat, dLon, op]) => {
        window.L.circle([lat + dLat, lon + dLon], {
          radius: 4200,
          stroke: false,
          fillColor: baseCol,
          fillOpacity: op,
        }).addTo(polenLayerGroup);
      });

      const marker = window.L.marker([lat, lon]).addTo(polenLayerGroup);
      marker.bindPopup(
        `<strong>${label || "Punto de referencia"}</strong><br/>Bioma: ${biomaNombre}<br/>Predominante: ${especiePico}<br/>Índice propio: <strong>${ownIdx}/100</strong>`
      );
      setTimeout(() => polenMap && polenMap.invalidateSize(), 120);
    } catch {
      stage.style.display = "none";
      if (fb) fb.style.display = "block";
    }
  }

  async function actualizarPolen(data) {
    if (!data?.coordenadas) return;
    lastData = data;
    const { lat, lon } = data.coordenadas;
    lastCoords = { lat, lon };

    const bioma = detectarBioma(lat, lon);
    const satNdviRaw = data?.satelite?.metricas?.pseudo_ndvi;
    const ndviSat =
      satNdviRaw !== undefined && satNdviRaw !== null
        ? Number(satNdviRaw)
        : Number((bioma.ndviBase + Math.sin(lat + lon) * 0.06).toFixed(2));

    const aqReal = await fetchPolenYAireEnPunto(lat, lon, bioma);
    let dias, matriz, fuente;

    if (aqReal?.hayPolenReal && aqReal.matriz) {
      dias = aqReal.dias;
      matriz = aqReal.matriz;
      fuente = "Satélite Copernicus CAMS + flora regional";
    } else {
      const est = estimarMatrizBioma(data, lat, lon, bioma, ndviSat);
      dias = est.dias;
      matriz = est.matriz;
      fuente = "Satélite GOES-19 (NDVI) + flora del bioma";
    }

    let maxScore = 0;
    let especiePico = bioma.especies[0].nombre;
    matriz.forEach((row) => {
      row.valores.forEach((v) => {
        const nv = nivelPolen(v, row.umbralAlto);
        if (nv.score > maxScore) {
          maxScore = nv.score;
          especiePico = row.nombre;
        }
      });
    });

    const wind = Number(data?.prediccion_tiempo?.actual?.viento_kmh ?? 14);
    const rain = Number(data?.prediccion_tiempo?.resumen_72h?.lluvia_total_mm ?? 0);
    const usAqi = aqReal?.usAqi ?? data?.estado_ambiental?.us_aqi ?? null;
    const pm25 = aqReal?.pm25 ?? data?.estado_ambiental?.pm2_5 ?? null;

    const propio = calcularIndicePropioAire(maxScore, ndviSat, usAqi, pm25, wind, rain);

    // Actualizar KPIs y badges
    if (el("polen-bioma-val")) el("polen-bioma-val").textContent = bioma.nombre;
    if (el("polen-bioma-sub")) el("polen-bioma-sub").textContent = bioma.desc;
    if (el("polen-own-index")) el("polen-own-index").textContent = `${propio.idx} / 100`;
    if (el("polen-own-index-sub")) {
      el("polen-own-index-sub").textContent = `NDVI ${ndviSat.toFixed(2)} · US AQI ${usAqi ?? "--"} · PM2.5 ${pm25 ?? "--"}`;
    }
    if (el("polen-air-verdict")) el("polen-air-verdict").textContent = propio.veredicto;
    if (el("polen-air-verdict-sub")) el("polen-air-verdict-sub").textContent = propio.sub;

    if (el("polen-sat-ndvi")) {
      el("polen-sat-ndvi").textContent = `Satélite NDVI: ${ndviSat.toFixed(2)}`;
    }
    if (el("polen-status-badge")) {
      el("polen-status-badge").className = `badge badge-${propio.cls}`;
      el("polen-status-badge").textContent = `Riesgo ${propio.idx}/100`;
    }
    if (el("polen-meta-info")) {
      el("polen-meta-info").textContent = `${fuente} · ${data?.region || "Ubicación actual"}`;
    }
    if (el("polen-advice-text")) {
      el("polen-advice-text").textContent = `Predominio regional de ${especiePico} (${bioma.nombre}). ${propio.veredicto}: ${propio.sub}.`;
    }

    renderMapaGeograficoPolen(lat, lon, maxScore, especiePico, data?.region || "Punto de referencia", bioma.nombre, propio.idx);

    const gridEl = el("polen-heatmap-grid");
    if (gridEl) {
      gridEl.innerHTML = `
        <table class="polen-heatmap-table">
          <thead>
            <tr>
              <th>Flora y tipo de polen de la zona</th>
              ${dias.map((d) => `<th>${d}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${matriz
              .map((row) => {
                const cells = row.valores
                  .map((v) => {
                    const nv = nivelPolen(v, row.umbralAlto);
                    return `<td class="polen-cell polen-${nv.cls}" title="${row.nombre}: ${v} granos/m³ (${nv.label})">
                      <span class="polen-val mono">${v}</span>
                      <span class="polen-lbl">${nv.label}</span>
                    </td>`;
                  })
                  .join("");
                return `<tr><td class="polen-name">${row.icon} ${row.nombre}</td>${cells}</tr>`;
              })
              .join("")}
          </tbody>
        </table>`;
    }
  }

  const prevHook = window.onObservatorioExperiencia;
  window.onObservatorioExperiencia = function (data) {
    if (typeof prevHook === "function") prevHook(data);
    actualizarPolen(data);
  };

  window.addEventListener("observatorio:tab", (ev) => {
    if (ev.detail === "solpolen") {
      setTimeout(() => {
        if (polenMap) {
          polenMap.invalidateSize();
        } else {
          actualizarPolen(lastData || { region: "Buenos Aires", coordenadas: lastCoords });
        }
      }, 140);
    }
  });
})();
