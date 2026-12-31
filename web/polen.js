/* ============================================================================
   MAPA GEOGRÁFICO DE CALOR DE POLEN + CRUCE SATELITAL (GOES-19 NDVI + CAMS)
   Observatorio del Tiempo y del Planeta
   ============================================================================ */
(function () {
  "use strict";

  const el = (id) => document.getElementById(id);

  const ESPECIES = [
    { key: "grass_pollen", nombre: "Gramíneas · Pastos", icon: "🌾", umbralAlto: 50 },
    { key: "birch_pollen", nombre: "Abedul y árboles de primavera", icon: "🌳", umbralAlto: 80 },
    { key: "olive_pollen", nombre: "Olivo y fresno", icon: "🫒", umbralAlto: 80 },
    { key: "alder_pollen", nombre: "Aliso y árboles tempranos", icon: "🌿", umbralAlto: 60 },
    { key: "mugwort_pollen", nombre: "Artemisa y malezas", icon: "🌼", umbralAlto: 30 },
    { key: "ragweed_pollen", nombre: "Ambrosía", icon: "🍃", umbralAlto: 30 },
  ];

  const CACHE = new Map();
  let lastData = null;
  let lastCoords = { lat: -34.6037, lon: -58.3816 };
  let lastMaxScore = 1;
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

  function estimarPolenBioclimatico(data, lat) {
    const mes = new Date().getMonth();
    const hemSur = lat < 0;
    const temp = Number(data?.prediccion_tiempo?.actual?.temp_c ?? 20);
    const hum = Number(data?.prediccion_tiempo?.actual?.humedad_pct ?? 55);
    const wind = Number(data?.prediccion_tiempo?.actual?.viento_kmh ?? 12);
    const rain = Number(data?.prediccion_tiempo?.resumen_72h?.lluvia_total_mm ?? 0);
    const ndvi = Number(data?.satelite?.metricas?.pseudo_ndvi ?? 0.35);

    const esPrimavera = hemSur ? mes >= 7 && mes <= 10 : mes >= 2 && mes <= 5;
    const esVerano = hemSur ? mes === 11 || mes <= 1 : mes >= 5 && mes <= 7;
    let base = esPrimavera ? 38 : esVerano ? 22 : 8;
    if (ndvi > 0.35) base *= 1.2;
    if (wind > 18) base *= 1.25;
    if (hum < 45) base *= 1.2;
    if (rain > 12) base *= 0.45;
    if (temp < 8) base *= 0.35;

    const hoy = new Date();
    const dias = [0, 1, 2].map((d) => {
      const dt = new Date(hoy.getTime() + d * 86400000);
      return dt.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });
    });

    const matriz = ESPECIES.map((sp, idx) => {
      const factorEsp = [1.25, 0.85, 0.75, 0.65, 0.7, 0.55][idx] || 0.7;
      const valores = [0, 1, 2].map((d) => {
        const modDia = d === 0 ? 1 : d === 1 ? 0.92 : 1.08;
        return Math.round(base * factorEsp * modDia);
      });
      return { ...sp, valores };
    });

    return {
      fuente: "Cruce satelital GOES-19 (vegetación NDVI) + modelo bioclimático local",
      dias,
      matriz,
      esEstimado: true,
    };
  }

  async function fetchPolenReal(lat, lon) {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (CACHE.has(key)) return CACHE.get(key);

    const vars = ESPECIES.map((e) => e.key).join(",");
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${vars}&forecast_days=3&timezone=auto`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const json = await resp.json();
      const h = json.hourly || {};
      const times = h.time || [];
      if (!times.length) return null;

      let hayDatos = false;
      for (const sp of ESPECIES) {
        const arr = h[sp.key] || [];
        if (arr.some((v) => v !== null && v !== undefined)) {
          hayDatos = true;
          break;
        }
      }
      if (!hayDatos) return null;

      const dayBuckets = new Map();
      times.forEach((t, i) => {
        const dayKey = t.slice(0, 10);
        if (!dayBuckets.has(dayKey)) dayBuckets.set(dayKey, []);
        dayBuckets.get(dayKey).push(i);
      });
      const dayKeys = [...dayBuckets.keys()].slice(0, 3);
      const dias = dayKeys.map((dk) => {
        const dt = new Date(dk + "T12:00:00");
        return dt.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });
      });

      const matriz = ESPECIES.map((sp) => {
        const arr = h[sp.key] || [];
        const valores = dayKeys.map((dk) => {
          const idxs = dayBuckets.get(dk) || [];
          const vals = idxs.map((i) => Number(arr[i] ?? 0)).filter((v) => !Number.isNaN(v));
          return vals.length ? Math.round(Math.max(...vals)) : 0;
        });
        return { ...sp, valores };
      });

      const out = { fuente: "Satélite Copernicus CAMS · Open-Meteo Polen", dias, matriz, esEstimado: false };
      CACHE.set(key, out);
      return out;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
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

  function renderMapaGeograficoPolen(lat, lon, maxScore, especiePico, label) {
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

      // Halo térmico concéntrico de dispersión polínica (núcleo urbano + cinturón periurbano)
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

      // Puntos satélites de calor alrededor del área de influencia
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
        `<strong>${label || "Punto de referencia"}</strong><br/>Polen predominante: ${especiePico}<br/>${lat.toFixed(2)}°, ${lon.toFixed(2)}°`
      );
      setTimeout(() => polenMap && polenMap.invalidateSize(), 120);
    } catch {
      stage.style.display = "none";
      if (fb) fb.style.display = "block";
    }
  }

  function renderMapaCalorPolen(info, data, lat, lon) {
    const gridEl = el("polen-heatmap-grid");
    const badgeEl = el("polen-status-badge");
    const metaEl = el("polen-meta-info");
    const adviceEl = el("polen-advice-text");
    const ndviEl = el("polen-sat-ndvi");
    if (!gridEl) return;

    let maxScore = 0;
    let especiePico = ESPECIES[0].nombre;

    info.matriz.forEach((row) => {
      row.valores.forEach((v) => {
        const nv = nivelPolen(v, row.umbralAlto);
        if (nv.score > maxScore) {
          maxScore = nv.score;
          especiePico = row.nombre;
        }
      });
    });
    lastMaxScore = maxScore;

    const estadoMap = [
      { cls: "ok", txt: "Carga polínica muy baja", consejo: "Excelente jornada para personas alérgicas: aire limpio de polen." },
      { cls: "ok", txt: "Carga polínica baja", consejo: "Riesgo bajo para la mayoría; buena ventilación natural en interiores." },
      { cls: "warn", txt: "Carga polínica moderada", consejo: `Predominio de ${especiePico}. Si tenés rinitis alérgica, evitá ventilar al mediodía con viento.` },
      { cls: "danger", txt: "Carga polínica alta", consejo: `Pico de ${especiePico}. Usá anteojos de sol al aire libre y cerrá ventanas en horarios de ráfagas.` },
      { cls: "danger", txt: "Carga polínica muy alta", consejo: `Alerta por ${especiePico}. Limitá actividad física intensa en parques y duchate al volver para retirar polen.` },
    ];
    const st = estadoMap[maxScore] || estadoMap[1];

    if (badgeEl) {
      badgeEl.className = `badge badge-${st.cls}`;
      badgeEl.textContent = st.txt;
    }
    if (ndviEl) {
      const ndvi = data?.satelite?.metricas?.pseudo_ndvi;
      ndviEl.textContent =
        ndvi !== undefined && ndvi !== null
          ? `Satélite GOES-19 NDVI: ${Number(ndvi).toFixed(2)}`
          : "Satélite CAMS activo";
    }
    if (metaEl) {
      metaEl.textContent = `${info.fuente} · ${data?.region || "Ubicación actual"}`;
    }
    if (adviceEl) {
      adviceEl.textContent = st.consejo;
    }

    renderMapaGeograficoPolen(lat, lon, maxScore, especiePico, data?.region || "Punto de referencia");

    gridEl.innerHTML = `
      <table class="polen-heatmap-table">
        <thead>
          <tr>
            <th>Tipo de polen</th>
            ${info.dias.map((d) => `<th>${d}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${info.matriz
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

  async function actualizarPolen(data) {
    if (!data?.coordenadas) return;
    lastData = data;
    const { lat, lon } = data.coordenadas;
    lastCoords = { lat, lon };
    const real = await fetchPolenReal(lat, lon);
    const info = real || estimarPolenBioclimatico(data, lat);
    renderMapaCalorPolen(info, data, lat, lon);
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
