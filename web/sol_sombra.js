/**
 * Observatorio del Tiempo y del Planeta — Módulo de Horas de Sol y Mapa Interactivo de Sol y Sombra
 * Cálculo astronómico solar (NOAA), horas de sol efectivas y simulador de sombras sobre Leaflet + SVG.
 */
(function () {
  "use strict";

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;

  const state = {
    lat: -34.6037,
    lon: -58.3816,
    placeName: "Buenos Aires",
    utcOffsetHours: -3,
    cloudCover: 25,
    sunshineSecondsApi: null,
    dateStr: "",
    minutesLocal: 720,
    objectHeight: 2.0,
    customPoint: false,
    leafletMap: null,
    leafletLayerGroup: null,
    initialized: false,
  };

  function el(id) {
    return document.getElementById(id);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function toISODate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatMinutesHHMM(totalMin) {
    if (!Number.isFinite(totalMin)) return "--:--";
    let m = Math.round(totalMin) % 1440;
    if (m < 0) m += 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function formatDurationHoursMin(hours) {
    if (!Number.isFinite(hours) || hours < 0) return "--";
    const totalMin = Math.round(hours * 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${String(m).padStart(2, "0")}m`;
  }

  function azimuthToCardinal(az) {
    const dirs = [
      "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
      "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO",
    ];
    const idx = Math.round((((az % 360) + 360) % 360) / 22.5) % 16;
    return dirs[idx];
  }

  function getDayOfYear(dateStr) {
    const parts = (dateStr || "").split("-").map(Number);
    const d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
    const start = new Date(d.getFullYear(), 0, 0);
    const diff = d - start;
    return Math.floor(diff / 86400000);
  }

  /**
   * Cálculo astronómico solar basado en ecuaciones NOAA.
   */
  function calcularPosicionSolar(lat, lon, dateStr, minutesLocal, utcOffsetHours) {
    const doy = getDayOfYear(dateStr);
    const hourFrac = (minutesLocal - 720) / 60;
    const gamma = ((2 * Math.PI) / 365) * (doy - 1 + hourFrac / 24);

    // Ecuación del tiempo (minutos)
    const eqtime =
      229.18 *
      (0.000075 +
        0.001868 * Math.cos(gamma) -
        0.032077 * Math.sin(gamma) -
        0.014615 * Math.cos(2 * gamma) -
        0.040849 * Math.sin(2 * gamma));

    // Declinación solar (radianes)
    const decl =
      0.006918 -
      0.399912 * Math.cos(gamma) +
      0.070257 * Math.sin(gamma) -
      0.006758 * Math.cos(2 * gamma) +
      0.000907 * Math.sin(2 * gamma) -
      0.002697 * Math.cos(3 * gamma) +
      0.00148 * Math.sin(3 * gamma);

    const latRad = lat * DEG;

    // Ángulo horario de amanecer / atardecer (depresión estándar 90.833°)
    const cosHa0 =
      Math.cos(90.833 * DEG) / (Math.cos(latRad) * Math.cos(decl)) -
      Math.tan(latRad) * Math.tan(decl);

    let sunriseMin = null;
    let sunsetMin = null;
    let daylightHours = 0;
    let polarState = null;

    if (cosHa0 > 1) {
      polarState = "noche_polar";
      daylightHours = 0;
    } else if (cosHa0 < -1) {
      polarState = "sol_medianoche";
      daylightHours = 24;
    } else {
      const ha0Deg = Math.acos(clamp(cosHa0, -1, 1)) * RAD;
      sunriseMin = 720 - 4 * (lon + ha0Deg) - eqtime + utcOffsetHours * 60;
      sunsetMin = 720 - 4 * (lon - ha0Deg) - eqtime + utcOffsetHours * 60;
      daylightHours = (sunsetMin - sunriseMin) / 60;
    }

    // Azimut aproximado de amanecer y atardecer
    const cosAzRise = clamp(Math.sin(decl) / Math.max(0.0001, Math.cos(latRad)), -1, 1);
    const sunriseAz = Math.acos(cosAzRise) * RAD; // 0°=N, 90°=E
    const sunsetAz = (360 - sunriseAz) % 360;

    // Posición instantánea del sol en minutesLocal
    const timeOffset = eqtime + 4 * lon - 60 * utcOffsetHours;
    const tst = minutesLocal + timeOffset;
    let haDeg = tst / 4 - 180;
    if (haDeg < -180) haDeg += 360;
    if (haDeg > 180) haDeg -= 360;
    const haRad = haDeg * DEG;

    const sinElev =
      Math.sin(latRad) * Math.sin(decl) +
      Math.cos(latRad) * Math.cos(decl) * Math.cos(haRad);
    const elevRad = Math.asin(clamp(sinElev, -1, 1));
    const elevationDeg = elevRad * RAD;

    const denom = Math.cos(latRad) * Math.cos(elevRad);
    let cosAz = 0;
    if (Math.abs(denom) > 1e-6) {
      cosAz = clamp((Math.sin(decl) - Math.sin(latRad) * Math.sin(elevRad)) / denom, -1, 1);
    }
    let azimuthDeg = Math.acos(cosAz) * RAD;
    if (haDeg > 0) {
      azimuthDeg = (360 - azimuthDeg) % 360;
    }

    const shadowAzimuthDeg = (azimuthDeg + 180) % 360;

    return {
      elevationDeg,
      azimuthDeg,
      shadowAzimuthDeg,
      sunriseMin,
      sunsetMin,
      daylightHours,
      sunriseAz,
      sunsetAz,
      polarState,
    };
  }

  /**
   * Calcula destino geográfico (lat, lon) a partir de origen, rumbo (grados) y distancia (metros).
   */
  function destinoGeo(lat, lon, bearingDeg, distanceMeters) {
    const R = 6371000;
    const brng = bearingDeg * DEG;
    const lat1 = lat * DEG;
    const lon1 = lon * DEG;
    const dR = distanceMeters / R;

    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng)
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
        Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
      );
    return [lat2 * RAD, lon2 * RAD];
  }

  function calcularHorasSolEfectivas(daylightHours) {
    if (Number.isFinite(state.sunshineSecondsApi) && state.sunshineSecondsApi >= 0) {
      return Math.min(daylightHours, state.sunshineSecondsApi / 3600);
    }
    const cloud = clamp(Number(state.cloudCover) || 0, 0, 100);
    const factor = 1 - 0.72 * (cloud / 100);
    return Math.max(0, daylightHours * factor);
  }

  function recomendacionOrientacion(lat) {
    const absLat = Math.abs(lat);
    const tilt = Math.round(clamp(absLat, 10, 55));
    if (lat < -2) {
      return `Orientar hacia el Norte (0°) con inclinación ~${tilt}° · Huerta: exposición Norte/Noreste sin sombras altas al Norte.`;
    }
    if (lat > 2) {
      return `Orientar hacia el Sur (180°) con inclinación ~${tilt}° · Huerta: exposición Sur/Sureste sin obstáculos al Sur.`;
    }
    return `Zona ecuatorial: paneles casi horizontales (~${tilt}°) · Sol alto casi todo el año.`;
  }

  function renderFallbackSVG(solar, shadowMeters) {
    const wrap = el("sun-shadow-fallback");
    if (!wrap) return;

    const cx = 180;
    const cy = 140;
    const r = 105;

    const pt = (azDeg, dist) => {
      const rad = (azDeg - 90) * DEG;
      return [cx + dist * Math.cos(rad), cy + dist * Math.sin(rad)];
    };

    const [rx, ry] = pt(solar.sunriseAz, r);
    const [sx, sy] = pt(solar.sunsetAz, r);
    const [sunX, sunY] = pt(solar.azimuthDeg, r * 0.9);
    const shadowDistPx =
      solar.elevationDeg > 0.5
        ? clamp(shadowMeters * 4.5, 16, r * 0.95)
        : 0;
    const [shX, shY] = pt(solar.shadowAzimuthDeg, shadowDistPx);

    const isDay = solar.elevationDeg > 0;

    wrap.innerHTML = `
      <svg viewBox="0 0 360 280" class="sun-fallback-svg" role="img" aria-label="Brújula interactiva de Sol y Sombra">
        <defs>
          <radialGradient id="sunGlowGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#fde047" stop-opacity="0.9"/>
            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect x="0" y="0" width="360" height="280" rx="12" fill="var(--bg-subtle, #f1f5f9)"/>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border, #cbd5e1)" stroke-width="1.5" stroke-dasharray="4 4"/>
        <circle cx="${cx}" cy="${cy}" r="${r * 0.5}" fill="none" stroke="var(--border, #cbd5e1)" stroke-width="1" opacity="0.6"/>
        <text x="${cx}" y="${cy - r - 8}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #64748b)">N</text>
        <text x="${cx}" y="${cy + r + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #64748b)">S</text>
        <text x="${cx + r + 12}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #64748b)">E</text>
        <text x="${cx - r - 12}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #64748b)">O</text>

        <!-- Amanecer y Atardecer -->
        <line x1="${cx}" y1="${cy}" x2="${rx.toFixed(1)}" y2="${ry.toFixed(1)}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5 4" opacity="0.8"/>
        <line x1="${cx}" y1="${cy}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}" stroke="#ea580c" stroke-width="2" stroke-dasharray="5 4" opacity="0.8"/>

        ${
          isDay
            ? `
          <!-- Rayo solar actual -->
          <line x1="${cx}" y1="${cy}" x2="${sunX.toFixed(1)}" y2="${sunY.toFixed(1)}" stroke="#eab308" stroke-width="3"/>
          <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="14" fill="url(#sunGlowGrad)"/>
          <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="6" fill="#facc15" stroke="#b45309" stroke-width="1.5"/>

          <!-- Vector de sombra proyectada -->
          <line x1="${cx}" y1="${cy}" x2="${shX.toFixed(1)}" y2="${shY.toFixed(1)}" stroke="#1e293b" stroke-width="5" stroke-linecap="round" opacity="0.85"/>
          <circle cx="${shX.toFixed(1)}" cy="${shY.toFixed(1)}" r="4" fill="#1e293b"/>
        `
            : `<text x="${cx}" y="${cy - 18}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--text-muted, #64748b)">🌙 Sol bajo el horizonte (noche)</text>`
        }

        <!-- Punto del objeto -->
        <circle cx="${cx}" cy="${cy}" r="5.5" fill="var(--accent, #0b6e99)" stroke="#ffffff" stroke-width="2"/>
      </svg>
    `;
  }

  function initOrUpdateLeaflet(solar, shadowMeters) {
    const mapEl = el("sun-shadow-map");
    const fallbackEl = el("sun-shadow-fallback");
    if (!mapEl) return;

    if (typeof window.L === "undefined") {
      mapEl.style.display = "none";
      if (fallbackEl) fallbackEl.style.display = "block";
      return;
    }

    mapEl.style.display = "block";
    if (fallbackEl) fallbackEl.style.display = "none";

    if (!state.leafletMap) {
      state.leafletMap = window.L.map(mapEl, {
        center: [state.lat, state.lon],
        zoom: 16,
        zoomControl: true,
        attributionControl: true,
      });

      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap",
      }).addTo(state.leafletMap);

      state.leafletLayerGroup = window.L.layerGroup().addTo(state.leafletMap);

      state.leafletMap.on("click", (ev) => {
        state.lat = Number(ev.latlng.lat.toFixed(5));
        state.lon = Number(ev.latlng.lng.toFixed(5));
        state.placeName = `Punto (${state.lat.toFixed(4)}, ${state.lon.toFixed(4)})`;
        state.customPoint = true;
        state.utcOffsetHours = Math.round(state.lon / 15);
        renderAll();
      });
    } else {
      const center = state.leafletMap.getCenter();
      const distDeg = Math.hypot(center.lat - state.lat, center.lng - state.lon);
      if (distDeg > 0.01) {
        state.leafletMap.setView([state.lat, state.lon], 16);
      }
    }

    const lg = state.leafletLayerGroup;
    lg.clearLayers();

    const origin = [state.lat, state.lon];
    const refDist = 90; // metros para líneas de amanecer/atardecer/sol

    // 1. Línea de amanecer (dorado suave)
    const riseEnd = destinoGeo(state.lat, state.lon, solar.sunriseAz, refDist);
    window.L.polyline([origin, riseEnd], {
      color: "#f59e0b",
      weight: 2.5,
      dashArray: "6, 6",
      opacity: 0.85,
    })
      .bindTooltip(`🌅 Amanecer (${Math.round(solar.sunriseAz)}° ${azimuthToCardinal(solar.sunriseAz)})`)
      .addTo(lg);

    // 2. Línea de atardecer (naranja)
    const setEnd = destinoGeo(state.lat, state.lon, solar.sunsetAz, refDist);
    window.L.polyline([origin, setEnd], {
      color: "#ea580c",
      weight: 2.5,
      dashArray: "6, 6",
      opacity: 0.85,
    })
      .bindTooltip(`🌇 Atardecer (${Math.round(solar.sunsetAz)}° ${azimuthToCardinal(solar.sunsetAz)})`)
      .addTo(lg);

    if (solar.elevationDeg > 0) {
      // 3. Rayo solar actual
      const sunEnd = destinoGeo(state.lat, state.lon, solar.azimuthDeg, refDist * 0.95);
      window.L.polyline([origin, sunEnd], {
        color: "#eab308",
        weight: 3.5,
        opacity: 0.95,
      })
        .bindTooltip(`☀️ Sol (${solar.azimuthDeg.toFixed(1)}° ${azimuthToCardinal(solar.azimuthDeg)} · Elev. ${solar.elevationDeg.toFixed(1)}°)`)
        .addTo(lg);

      window.L.circleMarker(sunEnd, {
        radius: 7,
        color: "#b45309",
        fillColor: "#facc15",
        fillOpacity: 1,
        weight: 2,
      }).addTo(lg);

      // 4. Vector de sombra proyectada
      if (Number.isFinite(shadowMeters) && shadowMeters > 0) {
        const visualShadowMeters = clamp(shadowMeters, 2, 180);
        const shadowEnd = destinoGeo(
          state.lat,
          state.lon,
          solar.shadowAzimuthDeg,
          visualShadowMeters
        );
        window.L.polyline([origin, shadowEnd], {
          color: "#1e293b",
          weight: 6,
          opacity: 0.82,
        })
          .bindTooltip(`🌑 Sombra: ${shadowMeters.toFixed(1)} m hacia ${azimuthToCardinal(solar.shadowAzimuthDeg)}`)
          .addTo(lg);

        window.L.circleMarker(shadowEnd, {
          radius: 4.5,
          color: "#0f172a",
          fillColor: "#334155",
          fillOpacity: 0.95,
          weight: 1.5,
        }).addTo(lg);
      }
    }

    // Marcador central del objeto
    window.L.circleMarker(origin, {
      radius: 7,
      color: "#ffffff",
      fillColor: "#0b6e99",
      fillOpacity: 1,
      weight: 2.5,
    })
      .bindTooltip(`${state.placeName} · Altura objeto: ${state.objectHeight.toFixed(1)} m`)
      .addTo(lg);
  }

  function renderAll() {
    if (!el("card-sun-shadow")) return;

    const solar = calcularPosicionSolar(
      state.lat,
      state.lon,
      state.dateStr,
      state.minutesLocal,
      state.utcOffsetHours
    );

    const effHours = calcularHorasSolEfectivas(solar.daylightHours);
    const isDay = solar.elevationDeg > 0.5;
    const shadowMeters = isDay
      ? state.objectHeight / Math.tan(solar.elevationDeg * DEG)
      : Infinity;

    // KPIs
    const kpiDaylight = el("sun-kpi-daylight");
    const kpiEffective = el("sun-kpi-effective");
    const kpiEffectiveSub = el("sun-kpi-effective-sub");
    const kpiRiseSet = el("sun-kpi-riseset");
    const kpiElevAz = el("sun-kpi-elev-az");

    if (kpiDaylight) kpiDaylight.textContent = formatDurationHoursMin(solar.daylightHours);
    if (kpiEffective) kpiEffective.textContent = formatDurationHoursMin(effHours);
    if (kpiEffectiveSub) {
      kpiEffectiveSub.textContent =
        state.sunshineSecondsApi != null
          ? "Dato Open-Meteo (sunshine_duration)"
          : `Estimado con nubosidad ${Math.round(state.cloudCover)}%`;
    }
    if (kpiRiseSet) {
      if (solar.polarState === "sol_medianoche") {
        kpiRiseSet.textContent = "Sol de medianoche (24 h)";
      } else if (solar.polarState === "noche_polar") {
        kpiRiseSet.textContent = "Noche polar (0 h)";
      } else {
        kpiRiseSet.textContent = `${formatMinutesHHMM(solar.sunriseMin)} / ${formatMinutesHHMM(solar.sunsetMin)}`;
      }
    }
    if (kpiElevAz) {
      kpiElevAz.textContent = `${solar.elevationDeg.toFixed(1)}° · ${Math.round(solar.azimuthDeg)}° ${azimuthToCardinal(solar.azimuthDeg)}`;
    }

    // Etiquetas vivas de controles
    const lblTime = el("sun-time-label");
    const lblHeight = el("sun-height-label");
    const lblCoords = el("sun-coords-badge");
    if (lblTime) lblTime.textContent = formatMinutesHHMM(state.minutesLocal);
    if (lblHeight) lblHeight.textContent = `${state.objectHeight.toFixed(1)} m`;
    if (lblCoords) {
      lblCoords.textContent = `${state.placeName} · ${state.lat.toFixed(3)}, ${state.lon.toFixed(3)}`;
    }

    // Resultados de sombra y orientación
    const outLen = el("sun-shadow-length");
    const outDir = el("sun-shadow-dir");
    const outOrient = el("sun-panel-orient");

    if (outLen) {
      if (!isDay) {
        outLen.textContent = "Sin sombra (noche)";
      } else if (shadowMeters > 200) {
        outLen.textContent = `> 200 m (sol rasante)`;
      } else {
        outLen.textContent = `${shadowMeters.toFixed(2)} m`;
      }
    }
    if (outDir) {
      outDir.textContent = isDay
        ? `${Math.round(solar.shadowAzimuthDeg)}° (${azimuthToCardinal(solar.shadowAzimuthDeg)})`
        : "Sol bajo el horizonte";
    }
    if (outOrient) {
      outOrient.textContent = recomendacionOrientacion(state.lat);
    }

    renderFallbackSVG(solar, shadowMeters);
    initOrUpdateLeaflet(solar, shadowMeters);
  }

  function syncFromWeatherData(data) {
    if (!data) return;
    if (data.coordenadas && Number.isFinite(data.coordenadas.lat) && Number.isFinite(data.coordenadas.lon)) {
      state.lat = Number(data.coordenadas.lat);
      state.lon = Number(data.coordenadas.lon);
      state.customPoint = false;
    }
    if (data.region || data.ubicacion) {
      state.placeName = data.region || data.ubicacion;
    }
    if (Number.isFinite(data.utc_offset_seconds)) {
      state.utcOffsetHours = data.utc_offset_seconds / 3600;
    } else {
      state.utcOffsetHours = Math.round(state.lon / 15);
    }

    // Nubosidad y sunshine_duration si están presentes
    const cloud =
      data.actual?.nubosidad ??
      data.current?.cloud_cover ??
      data.metricas?.nubosidad ??
      null;
    if (cloud != null && Number.isFinite(Number(cloud))) {
      state.cloudCover = Number(cloud);
    }
    const sunDur =
      data.daily?.sunshine_duration?.[0] ??
      data.diario?.sunshine_duration?.[0] ??
      data.sunshine_duration ??
      null;
    state.sunshineSecondsApi = sunDur != null && Number.isFinite(Number(sunDur)) ? Number(sunDur) : null;

    renderAll();
  }

  function bindEvents() {
    if (state.initialized) return;
    state.initialized = true;

    const now = new Date();
    state.dateStr = toISODate(now);
    state.minutesLocal = Math.round((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
    if (state.minutesLocal > 1410) state.minutesLocal = 1410;

    const timeSlider = el("sun-time-slider");
    const heightSlider = el("sun-height-slider");
    const dateInput = el("sun-date-input");

    if (timeSlider) {
      timeSlider.value = String(state.minutesLocal);
      timeSlider.addEventListener("input", () => {
        state.minutesLocal = Number(timeSlider.value);
        renderAll();
      });
    }

    if (heightSlider) {
      heightSlider.value = String(state.objectHeight);
      heightSlider.addEventListener("input", () => {
        state.objectHeight = Number(heightSlider.value);
        renderAll();
      });
    }

    if (dateInput) {
      dateInput.value = state.dateStr;
      dateInput.addEventListener("change", () => {
        if (dateInput.value) {
          state.dateStr = dateInput.value;
          renderAll();
        }
      });
    }

    // Botón "Ahora"
    el("sun-btn-now")?.addEventListener("click", () => {
      const n = new Date();
      state.dateStr = toISODate(n);
      state.minutesLocal = Math.min(1410, Math.round((n.getHours() * 60 + n.getMinutes()) / 15) * 15);
      if (dateInput) dateInput.value = state.dateStr;
      if (timeSlider) timeSlider.value = String(state.minutesLocal);
      renderAll();
    });

    // Presets de fecha (solsticios)
    document.querySelectorAll("[data-sun-date-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const year = new Date().getFullYear();
        const preset = btn.getAttribute("data-sun-date-preset");
        if (preset === "verano") {
          state.dateStr = state.lat < 0 ? `${year}-12-21` : `${year}-06-21`;
        } else if (preset === "invierno") {
          state.dateStr = state.lat < 0 ? `${year}-06-21` : `${year}-12-21`;
        } else {
          state.dateStr = toISODate(new Date());
        }
        if (dateInput) dateInput.value = state.dateStr;
        renderAll();
      });
    });

    // Presets de altura de objeto
    document.querySelectorAll("[data-sun-height-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const h = Number(btn.getAttribute("data-sun-height-preset"));
        if (Number.isFinite(h)) {
          state.objectHeight = h;
          if (heightSlider) heightSlider.value = String(h);
          renderAll();
        }
      });
    });

    // Acceso rápido desde #panel-tiempo
    el("btn-goto-sun-shadow")?.addEventListener("click", () => {
      const targetTabBtn =
        document.querySelector('[data-tab="solpolen"]') ||
        el("tab-btn-solpolen");
      if (targetTabBtn) targetTabBtn.click();
      setTimeout(() => {
        el("card-sun-shadow")?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (state.leafletMap) state.leafletMap.invalidateSize();
      }, 220);
    });

    // Reajustar mapa Leaflet al abrir pestaña Sol y Polen
    window.addEventListener("observatorio:tab", (ev) => {
      if (ev.detail === "solpolen") {
        renderAll();
        setTimeout(() => {
          if (state.leafletMap) state.leafletMap.invalidateSize();
        }, 200);
      }
    });

    // Envolver onObservatorioExperiencia para recibir datos del observatorio sin modificar app.js
    const prevHook = window.onObservatorioExperiencia;
    window.onObservatorioExperiencia = function (data) {
      if (typeof prevHook === "function") {
        prevHook(data);
      }
      syncFromWeatherData(data);
    };

    renderAll();
  }

  window.ObservatorioSolSombra = {
    calcularPosicionSolar,
    syncFromWeatherData,
    renderAll,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindEvents);
  } else {
    bindEvents();
  }
})();
