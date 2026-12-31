/* ============================================================================
   MAPA DE CALOR DE POLEN Y ALERGIAS RESPIRATORIAS
   Observatorio del Tiempo y del Planeta
   Fuente primaria: Open-Meteo Air Quality (Copernicus CAMS Pollen)
   Respaldo bioclimático: estimación por estación, viento, humedad y lluvia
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
  let lastCoords = null;

  function nivelPolen(val, umbralAlto) {
    if (val <= 0.5) return { cls: "none", label: "Nulo", score: 0 };
    if (val < umbralAlto * 0.25) return { cls: "low", label: "Bajo", score: 1 };
    if (val < umbralAlto * 0.65) return { cls: "mod", label: "Moderado", score: 2 };
    if (val < umbralAlto) return { cls: "high", label: "Alto", score: 3 };
    return { cls: "veryhigh", label: "Muy alto", score: 4 };
  }

  function estimarPolenBioclimatico(data) {
    const lat = data?.coordenadas?.lat ?? -34.6;
    const mes = new Date().getMonth(); // 0..11
    const hemSur = lat < 0;
    const temp = Number(data?.prediccion_tiempo?.actual?.temp_c ?? 20);
    const hum = Number(data?.prediccion_tiempo?.actual?.humedad_pct ?? 55);
    const wind = Number(data?.prediccion_tiempo?.actual?.viento_kmh ?? 12);
    const rain = Number(data?.prediccion_tiempo?.resumen_72h?.lluvia_total_mm ?? 0);

    // Factor estacional (primavera/verano temprano = pico polínico)
    const esPrimavera = hemSur ? mes >= 7 && mes <= 10 : mes >= 2 && mes <= 5;
    const esVerano = hemSur ? mes === 11 || mes <= 1 : mes >= 5 && mes <= 7;
    let base = esPrimavera ? 38 : esVerano ? 22 : 8;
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

    return { fuente: "Estimación bioclimática local (estación, viento, humedad y lluvia)", dias, matriz, esEstimado: true };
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

      // Verificar si hay datos reales no nulos (CAMS cubre Europa con alta precisión)
      let hayDatos = false;
      for (const sp of ESPECIES) {
        const arr = h[sp.key] || [];
        if (arr.some((v) => v !== null && v !== undefined)) {
          hayDatos = true;
          break;
        }
      }
      if (!hayDatos) return null;

      // Agrupar picos diarios (3 días)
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

      const out = { fuente: "Open-Meteo Air Quality · Copernicus CAMS", dias, matriz, esEstimado: false };
      CACHE.set(key, out);
      return out;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function renderMapaCalorPolen(info, data) {
    const gridEl = el("polen-heatmap-grid");
    const badgeEl = el("polen-status-badge");
    const metaEl = el("polen-meta-info");
    const adviceEl = el("polen-advice-text");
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
    if (metaEl) {
      metaEl.textContent = `${info.fuente} · ${data?.region || "Ubicación actual"}`;
    }
    if (adviceEl) {
      adviceEl.textContent = st.consejo;
    }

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
    const { lat, lon } = data.coordenadas;
    lastCoords = { lat, lon };
    const real = await fetchPolenReal(lat, lon);
    const info = real || estimarPolenBioclimatico(data);
    renderMapaCalorPolen(info, data);
  }

  // Envolver hook global sin romper experiencia.js ni sol_sombra.js
  const prevHook = window.onObservatorioExperiencia;
  window.onObservatorioExperiencia = function (data) {
    if (typeof prevHook === "function") prevHook(data);
    actualizarPolen(data);
  };

  window.addEventListener("observatorio:tab", (ev) => {
    if (ev.detail === "ambiente" && lastCoords && !el("polen-heatmap-grid")?.innerHTML.trim()) {
      actualizarPolen({ coordenadas: lastCoords });
    }
  });
})();
