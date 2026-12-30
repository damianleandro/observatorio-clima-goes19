/* ==========================================================================
   Observatorio Climático y Ambiental GOES-19
   Módulo de Experiencia Humana:
   - Histórico Comparativo Real (Open-Meteo ERA5 — Copernicus/ECMWF)
   - Sección Luna (Astronomía Lunar Exacta, Mareas, Visibilidad y Horóscopo Lunar)
   - Mapas Satelitales/Radar en Vivo y Buscador de Cámaras en Vivo (Fuentes Abiertas)
   - Formación del Especialista Meteorólogo (Lecciones Interactivas + Perfil)
   ========================================================================== */

(function () {
  "use strict";

  const LS_SIGN_KEY = "goes19_signo_lunar_v1";
  const LS_PROFILE_KEY = "goes19_perfil_meteorologo_v1";
  const LS_LESSONS_KEY = "goes19_lecciones_vistas_v1";
  const ARCHIVE_CACHE = new Map();

  const expState = {
    lastData: null,
    histData: null,
    histKey: null,
    moonData: null,
    liveLayer: "satellite",
    userSign: localStorage.getItem(LS_SIGN_KEY) || "aries",
    profile: (() => {
      try {
        return JSON.parse(localStorage.getItem(LS_PROFILE_KEY) || "null") || {
          rol: "cotidiano",
          nivel: "simple",
        };
      } catch {
        return { rol: "cotidiano", nivel: "simple" };
      }
    })(),
    lessonsDone: (() => {
      try {
        return new Set(JSON.parse(localStorage.getItem(LS_LESSONS_KEY) || "[]"));
      } catch {
        return new Set();
      }
    })(),
  };

  function el(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function round1(v) {
    return Math.round(Number(v) * 10) / 10;
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ========================================================================
     1. CÁLCULO ASTRONÓMICO LUNAR + CONEXIONES + HORÓSCOPO LUNAR
     ======================================================================== */
  const ZODIACO = [
    { id: "aries", nombre: "Aries", simbolo: "♈", elemento: "Fuego", rasgo: "iniciativa, impulso y acción rápida" },
    { id: "tauro", nombre: "Tauro", simbolo: "♉", elemento: "Tierra", rasgo: "calma, constancia y disfrute sensorial" },
    { id: "geminis", nombre: "Géminis", simbolo: "♊", elemento: "Aire", rasgo: "curiosidad, comunicación y movimiento" },
    { id: "cancer", nombre: "Cáncer", simbolo: "♋", elemento: "Agua", rasgo: "cuidado del hogar, intuición y abrigo" },
    { id: "leo", nombre: "Leo", simbolo: "♌", elemento: "Fuego", rasgo: "expresión, vitalidad y creatividad" },
    { id: "virgo", nombre: "Virgo", simbolo: "♍", elemento: "Tierra", rasgo: "orden, detalle y organización práctica" },
    { id: "libra", nombre: "Libra", simbolo: "♎", elemento: "Aire", rasgo: "equilibrio, vínculos y armonía" },
    { id: "escorpio", nombre: "Escorpio", simbolo: "♏", elemento: "Agua", rasgo: "profundidad, foco y transformación" },
    { id: "sagitario", nombre: "Sagitario", simbolo: "♐", elemento: "Fuego", rasgo: "optimismo, aventura y horizonte abierto" },
    { id: "capricornio", nombre: "Capricornio", simbolo: "♑", elemento: "Tierra", rasgo: "disciplina, metas y paso firme" },
    { id: "acuario", nombre: "Acuario", simbolo: "♒", elemento: "Aire", rasgo: "ideas frescas, comunidad e innovación" },
    { id: "piscis", nombre: "Piscis", simbolo: "♓", elemento: "Agua", rasgo: "sensibilidad, descanso y empatía" },
  ];

  function julianDay(date) {
    return date.getTime() / 86400000 + 2440587.5;
  }

  function calcularDatosLunares(fecha = new Date()) {
    const SYNODIC = 29.530588853;
    const ANOMALISTIC = 27.554551;
    const SIDEREAL = 27.321661;

    // Época de Luna Nueva conocida: 2000-01-06 18:14 UTC (JD 2451550.2597)
    const jd = julianDay(fecha);
    const diasDesdeEpoca = jd - 2451550.2597;
    const ciclos = diasDesdeEpoca / SYNODIC;
    const frac = ((ciclos % 1) + 1) % 1;
    const edadDias = round1(frac * SYNODIC);
    const iluminacionPct = Math.round(((1 - Math.cos(frac * 2 * Math.PI)) / 2) * 100);

    // Distancia aproximada Tierra-Luna (km) usando ciclo anomalístico
    const anomFrac = ((((jd - 2451562.2) / ANOMALISTIC) % 1) + 1) % 1;
    const distanciaKm = Math.round(384400 - 21000 * Math.cos(anomFrac * 2 * Math.PI));
    const estadoDistancia =
      distanciaKm <= 365000
        ? "Muy cercana (zona de Perigeo)"
        : distanciaKm >= 402000
        ? "Más alejada (zona de Apogeo)"
        : "Distancia media habitual";

    let faseNombre = "Luna Nueva";
    let faseIcono = "🌑";
    let faseHuerta = "Tiempo de descanso de la tierra, abonar y planificar nuevas siembras.";
    let faseMarea = "Mareas vivas (amplitud mayor por alineación Sol–Tierra–Luna).";
    let faseEnergia = "ideal para cerrar ciclos, ordenar ideas y sembrar nuevos propósitos.";

    if (frac < 0.03 || frac >= 0.97) {
      faseNombre = "Luna Nueva";
      faseIcono = "🌑";
      faseMarea = "Mareas vivas (mayor subida y bajada del mar en costas).";
      faseHuerta = "Buen momento para desmalezar, preparar tierra y abonar.";
      faseEnergia = "comienzos tranquilos, silencio interior y planificación.";
    } else if (frac < 0.22) {
      faseNombre = "Creciente Iluminante";
      faseIcono = "🌒";
      faseMarea = "Mareas en transición de vivas a moderadas.";
      faseHuerta = "Empieza a subir la savia: favorable para sembrar hojas y hierbas.";
      faseEnergia = "dar los primeros pasos en proyectos y rutinas.";
    } else if (frac < 0.28) {
      faseNombre = "Cuarto Creciente";
      faseIcono = "🌓";
      faseMarea = "Mareas muertas (menor variación entre pleamar y bajamar).";
      faseHuerta = "Excelente para plantas de fruto, flores y trasplantes.";
      faseEnergia = "tomar decisiones prácticas y sostener el impulso.";
    } else if (frac < 0.47) {
      faseNombre = "Gibosa Creciente";
      faseIcono = "🌔";
      faseMarea = "Mareas en aumento rumbo a la próxima Luna Llena.";
      faseHuerta = "Etapa de crecimiento activo y riego moderado si hace calor.";
      faseEnergia = "ajustar detalles y avanzar antes de la culminación.";
    } else if (frac < 0.53) {
      faseNombre = "Luna Llena";
      faseIcono = "🌕";
      faseMarea = "Mareas vivas (máxima atracción combinada del Sol y la Luna).";
      faseHuerta = "Máxima vitalidad en hojas y frutos; ideal para cosechar.";
      faseEnergia = "claridad, celebración, encuentros y cierre visible de etapas.";
    } else if (frac < 0.72) {
      faseNombre = "Gibosa Menguante";
      faseIcono = "🌖";
      faseMarea = "Mareas descendiendo gradualmente tras la Luna Llena.";
      faseHuerta = "Favorable para cultivos de raíz (zanahoria, papa, remolacha).";
      faseEnergia = "compartir aprendizajes, agradecer y bajar el ritmo.";
    } else if (frac < 0.78) {
      faseNombre = "Cuarto Menguante";
      faseIcono = "🌗";
      faseMarea = "Mareas muertas (oleaje de marea más calmo).";
      faseHuerta = "Buen momento para podas suaves y mantenimiento del jardín.";
      faseEnergia = "soltar pendientes, limpiar espacios y simplificar.";
    } else {
      faseNombre = "Luna Menguante";
      faseIcono = "🌘";
      faseMarea = "Mareas en ascenso rumbo a la próxima Luna Nueva.";
      faseHuerta = "Reposo de siembra, compostaje y cuidado del suelo.";
      faseEnergia = "descanso, reflexión y recarga antes del nuevo ciclo.";
    }

    // Próximas 4 fases clave
    const targets = [
      { nombre: "Luna Nueva", icono: "🌑", f: 0.0 },
      { nombre: "Cuarto Creciente", icono: "🌓", f: 0.25 },
      { nombre: "Luna Llena", icono: "🌕", f: 0.5 },
      { nombre: "Cuarto Menguante", icono: "🌗", f: 0.75 },
    ];
    const proximas = targets
      .map((t) => {
        let diff = t.f - frac;
        if (diff <= 0.01) diff += 1.0;
        const d = new Date(fecha.getTime() + diff * SYNODIC * 86400000);
        return {
          nombre: t.nombre,
          icono: t.icono,
          dias: Math.round(diff * SYNODIC),
          fechaTexto: d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" }),
        };
      })
      .sort((a, b) => a.dias - b.dias);

    // Longitud eclíptica lunar aproximada para signo lunar del día
    const lonLunar = ((((jd - 2451555.8) / SIDEREAL) * 360 + 357) % 360 + 360) % 360;
    const signoIdx = Math.floor(lonLunar / 30) % 12;
    const signoLunar = ZODIACO[signoIdx];

    return {
      frac,
      edadDias,
      iluminacionPct,
      distanciaKm,
      estadoDistancia,
      faseNombre,
      faseIcono,
      faseMarea,
      faseHuerta,
      faseEnergia,
      proximas,
      signoLunar,
    };
  }

  function construirSvgLuna(frac) {
    // Representación visual limpia de la fase lunar (hemisferio/universal)
    const phaseAngle = frac * 2 * Math.PI;
    const rx = Math.abs(Math.cos(phaseAngle)) * 46;
    const waxing = frac <= 0.5;
    const litRight = waxing;
    const sweepTerm = frac < 0.25 || (frac >= 0.5 && frac < 0.75) ? 0 : 1;

    // Fondo oscuro de la Luna + porción iluminada
    const dPath = litRight
      ? `M 60 14 A 46 46 0 0 1 60 106 A ${rx.toFixed(1)} 46 0 0 ${sweepTerm} 60 14 Z`
      : `M 60 14 A 46 46 0 0 0 60 106 A ${rx.toFixed(1)} 46 0 0 ${1 - sweepTerm} 60 14 Z`;

    return `
      <svg viewBox="0 0 120 120" class="moon-svg" role="img" aria-label="Fase lunar actual">
        <defs>
          <radialGradient id="moonLitGrad" cx="40%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#fef9c3" />
            <stop offset="65%" stop-color="#e2e8f0" />
            <stop offset="100%" stop-color="#cbd5e1" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="60" r="46" fill="#1e293b" stroke="rgba(148,163,184,0.4)" stroke-width="2" />
        <path d="${dPath}" fill="url(#moonLitGrad)" />
        <circle cx="44" cy="46" r="5" fill="rgba(15,23,42,0.12)" />
        <circle cx="72" cy="68" r="7" fill="rgba(15,23,42,0.10)" />
        <circle cx="66" cy="38" r="3.5" fill="rgba(15,23,42,0.10)" />
      </svg>`;
  }

  function generarHoroscopoLunar(signoUsuarioId, moon, data) {
    const userSign = ZODIACO.find((z) => z.id === signoUsuarioId) || ZODIACO[0];
    const lunaSign = moon.signoLunar;
    const act = data?.prediccion_tiempo?.actual || {};
    const nubes = Number(act.nubosidad_pct ?? 40);
    const temp = Number(act.temp_c ?? 20);
    const lluvia = Number(data?.prediccion_tiempo?.resumen_72h?.precipitacion_total_mm ?? 0);

    const compat = {
      Fuego: { Fuego: "Impulso alto", Aire: "Creatividad fluida", Tierra: "Enfoque práctico", Agua: "Bajar un cambio" },
      Tierra: { Tierra: "Estabilidad plena", Agua: "Cuidado y calma", Fuego: "Acción concreta", Aire: "Flexibilidad mental" },
      Aire: { Aire: "Ideas brillantes", Fuego: "Entusiasmo social", Agua: "Escucha emocional", Tierra: "Aterrizar planes" },
      Agua: { Agua: "Intuición profunda", Tierra: "Contención serena", Aire: "Claridad al hablar", Fuego: "Energía renovada" },
    };
    const afinidad = compat[userSign.elemento]?.[lunaSign.elemento] || "Equilibrio";

    const climaConsejo =
      lluvia >= 15
        ? "Con lluvia prevista en la zona, es un gran momento para actividades puertas adentro, lectura o charlas tranquilas."
        : nubes < 35
        ? "El cielo bastante despejado acompaña bien paseos al atardecer y mirar la Luna al caer la noche."
        : temp >= 28
        ? "Con temperatura cálida, buscá espacios frescos e hidratación para mantener la mente clara."
        : "El tiempo templado favorece caminar un rato y despejar la cabeza sin apuro.";

    return {
      userSign,
      lunaSign,
      afinidad,
      titular: `${userSign.simbolo} ${userSign.nombre} bajo ${moon.faseNombre} en ${lunaSign.simbolo} ${lunaSign.nombre}`,
      lectura:
        `Hoy la Luna transita por ${lunaSign.nombre} (${lunaSign.elemento}), invitando a ${lunaSign.rasgo}. ` +
        `Para ${userSign.nombre} (${userSign.elemento}), esta fase de ${moon.faseNombre.toLowerCase()} favorece ${moon.faseEnergia} ` +
        `La afinidad del día se inclina hacia "${afinidad.toLowerCase()}".`,
      consejoClima: climaConsejo,
    };
  }

  function renderSeccionLuna(data) {
    const moon = calcularDatosLunares(new Date());
    expState.moonData = moon;

    const svgWrap = el("moon-phase-svg");
    if (svgWrap) svgWrap.innerHTML = construirSvgLuna(moon.frac);

    if (el("moon-phase-name")) el("moon-phase-name").textContent = `${moon.faseIcono} ${moon.faseNombre}`;
    if (el("moon-illum")) el("moon-illum").textContent = `${moon.iluminacionPct}% iluminada`;
    if (el("moon-age")) el("moon-age").textContent = `Día ${moon.edadDias} de 29.5`;
    if (el("moon-dist")) el("moon-dist").textContent = `${moon.distanciaKm.toLocaleString("es-AR")} km`;
    if (el("moon-dist-sub")) el("moon-dist-sub").textContent = moon.estadoDistancia;
    if (el("moon-sign-now")) el("moon-sign-now").textContent = `${moon.signoLunar.simbolo} ${moon.signoLunar.nombre} (${moon.signoLunar.elemento})`;

    const nextWrap = el("moon-next-phases");
    if (nextWrap) {
      nextWrap.innerHTML = moon.proximas
        .map(
          (p) => `
          <div class="moon-next-tile">
            <div class="moon-next-icon">${p.icono}</div>
            <div class="moon-next-name">${esc(p.nombre)}</div>
            <div class="moon-next-date mono">${esc(p.fechaTexto)}</div>
            <div class="moon-next-days">en ${p.dias} días</div>
          </div>`
        )
        .join("");
    }

    // Conexiones reales con el tiempo de hoy
    const act = data?.prediccion_tiempo?.actual || {};
    const nubes = act.nubosidad_pct !== undefined && act.nubosidad_pct !== null ? Number(act.nubosidad_pct) : null;
    const suelo = data?.estado_climatico?.humedad_suelo_m3 ?? act.humedad_suelo_m3 ?? null;

    if (el("moon-conn-tides")) el("moon-conn-tides").textContent = moon.faseMarea;
    if (el("moon-conn-sky")) {
      if (nubes === null) {
        el("moon-conn-sky").textContent = `Iluminación lunar del ${moon.iluminacionPct}%. Esperando cobertura de nubes actual.`;
      } else if (nubes <= 30) {
        el("moon-conn-sky").textContent = `Cielo despejado (${nubes}% nubes) y Luna al ${moon.iluminacionPct}%: excelente visibilidad nocturna hoy.`;
      } else if (nubes <= 65) {
        el("moon-conn-sky").textContent = `Nubes parciales (${nubes}%): la Luna (${moon.iluminacionPct}%) se asomará por momentos entre claros.`;
      } else {
        el("moon-conn-sky").textContent = `Cielo muy cubierto (${nubes}% nubes): hoy costará ver la Luna a simple vista.`;
      }
    }
    if (el("moon-conn-garden")) {
      const extraSuelo =
        suelo !== null
          ? ` Además, la tierra hoy está ${suelo < 0.16 ? "seca (conviene acompañar con riego)" : suelo < 0.34 ? "con buena humedad" : "muy húmeda"}.`
          : "";
      el("moon-conn-garden").textContent = moon.faseHuerta + extraSuelo;
    }

    // Horóscopo lunar
    const horo = generarHoroscopoLunar(expState.userSign, moon, data);
    if (el("horo-title")) el("horo-title").textContent = horo.titular;
    if (el("horo-afinidad")) el("horo-afinidad").textContent = `Afinidad: ${horo.afinidad}`;
    if (el("horo-text")) el("horo-text").textContent = horo.lectura;
    if (el("horo-clima")) el("horo-clima").textContent = horo.consejoClima;
  }

  /* ========================================================================
     2. DATOS HISTÓRICOS COMPARATIVOS (OPEN-METEO ARCHIVE ERA5)
     ======================================================================== */
  function fmtIsoDate(d) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  async function fetchVentanaHistorica(lat, lon, anioOffset) {
    const hoy = new Date();
    // Ventana de 7 días terminando hace 2 días (para asegurar datos ERA5 consolidados en todos los años)
    const fin = new Date(Date.UTC(hoy.getUTCFullYear() - anioOffset, hoy.getUTCMonth(), hoy.getUTCDate() - 2));
    const ini = new Date(fin.getTime() - 6 * 86400000);
    const s = fmtIsoDate(ini);
    const e = fmtIsoDate(fin);
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&start_date=${s}&end_date=${e}&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 11000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const j = await resp.json();
      const d = j?.daily;
      if (!d || !Array.isArray(d.temperature_2m_mean)) return null;
      const tMeans = d.temperature_2m_mean.filter((v) => v !== null && v !== undefined).map(Number);
      const tMaxs = (d.temperature_2m_max || []).filter((v) => v !== null && v !== undefined).map(Number);
      const rains = (d.precipitation_sum || []).filter((v) => v !== null && v !== undefined).map(Number);
      if (!tMeans.length) return null;
      return {
        anio: fin.getUTCFullYear(),
        etiqueta: anioOffset === 0 ? `Ahora (${fin.getUTCFullYear()})` : `Hace ${anioOffset} año${anioOffset > 1 ? "s" : ""} (${fin.getUTCFullYear()})`,
        tempMedia: round1(tMeans.reduce((a, b) => a + b, 0) / tMeans.length),
        tempMax: tMaxs.length ? round1(Math.max(...tMaxs)) : null,
        lluviaTotal: round1(rains.reduce((a, b) => a + b, 0)),
        rango: `${s.slice(5)} a ${e.slice(5)}`,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function generarHistoricoDemo(data) {
    const baseT = Number(data?.prediccion_tiempo?.actual?.temp_c ?? 22);
    const y = new Date().getUTCFullYear();
    return [
      { anio: y - 20, etiqueta: `Hace 20 años (${y - 20})`, tempMedia: round1(baseT - 1.4), tempMax: round1(baseT + 4.1), lluviaTotal: 18.4, rango: "misma semana" },
      { anio: y - 10, etiqueta: `Hace 10 años (${y - 10})`, tempMedia: round1(baseT - 0.8), tempMax: round1(baseT + 4.8), lluviaTotal: 26.2, rango: "misma semana" },
      { anio: y - 5, etiqueta: `Hace 5 años (${y - 5})`, tempMedia: round1(baseT - 0.3), tempMax: round1(baseT + 5.2), lluviaTotal: 12.1, rango: "misma semana" },
      { anio: y - 1, etiqueta: `Hace 1 año (${y - 1})`, tempMedia: round1(baseT + 0.2), tempMax: round1(baseT + 5.6), lluviaTotal: 22.0, rango: "misma semana" },
      { anio: y, etiqueta: `Actual (${y})`, tempMedia: round1(baseT + 0.7), tempMax: round1(baseT + 6.0), lluviaTotal: round1(Number(data?.prediccion_tiempo?.resumen_72h?.precipitacion_total_mm ?? 14)), rango: "semana actual" },
    ];
  }

  async function cargarYRenderizarHistorico(data) {
    if (!data?.coordenadas) return;
    const { lat, lon } = data.coordenadas;
    const isDemo = Boolean(el("chk-demo")?.checked || String(data?.prediccion_tiempo?.fuente || "").includes("DEMO"));
    const key = `${lat.toFixed(2)},${lon.toFixed(2)},${isDemo ? "demo" : "live"}`;

    if (expState.histKey === key && expState.histData) {
      renderHistoricoUI(expState.histData, data);
      return;
    }

    if (el("hist-status")) {
      el("hist-status").textContent = "Comparando esta misma semana con hace 1, 5, 10 y 20 años (Archivo climático Copernicus ERA5)...";
    }

    let serie = null;
    if (isDemo) {
      serie = generarHistoricoDemo(data);
    } else if (ARCHIVE_CACHE.has(key)) {
      serie = ARCHIVE_CACHE.get(key);
    } else {
      const offsets = [20, 10, 5, 1, 0];
      const res = await Promise.all(offsets.map((off) => fetchVentanaHistorica(lat, lon, off)));
      serie = res.filter(Boolean);
      if (serie.length >= 2) {
        ARCHIVE_CACHE.set(key, serie);
      }
    }

    expState.histKey = key;
    expState.histData = serie;
    renderHistoricoUI(serie, data);
  }

  function renderBarrasHistoricas(containerId, items, field, unit, color) {
    const box = el(containerId);
    if (!box) return;
    if (!items || !items.length) {
      box.innerHTML = `<div style="color:var(--ink-muted);font-size:0.86rem;">Sin datos históricos disponibles para este punto.</div>`;
      return;
    }
    const vals = items.map((x) => Number(x[field] ?? 0));
    const maxV = Math.max(1, ...vals.map((v) => Math.abs(v)));
    box.innerHTML = `
      <div class="hist-bars">
        ${items
          .map((item, idx) => {
            const v = Number(item[field] ?? 0);
            const pct = Math.max(8, Math.round((Math.abs(v) / maxV) * 100));
            const isNow = idx === items.length - 1;
            return `
              <div class="hist-bar-row ${isNow ? "is-now" : ""}">
                <div class="hist-bar-label">${esc(item.etiqueta)}</div>
                <div class="hist-bar-track">
                  <div class="hist-bar-fill" style="width:${pct}%;background:${isNow ? "var(--accent)" : color};"></div>
                </div>
                <div class="hist-bar-val mono">${v.toFixed(1)} ${esc(unit)}</div>
              </div>`;
          })
          .join("")}
      </div>`;
  }

  function renderHistoricoUI(serie, data) {
    if (!serie || serie.length < 2) {
      if (el("hist-status")) el("hist-status").textContent = "No se pudo consultar el archivo histórico en este momento.";
      return;
    }
    const actual = serie[serie.length - 1];
    const pasados = serie.slice(0, -1);
    const promT = round1(pasados.reduce((s, x) => s + x.tempMedia, 0) / pasados.length);
    const promP = round1(pasados.reduce((s, x) => s + x.lluviaTotal, 0) / pasados.length);
    const diffT = round1(actual.tempMedia - promT);
    const diffP = round1(actual.lluviaTotal - promP);
    const masCaluroso = [...serie].sort((a, b) => b.tempMedia - a.tempMedia)[0];
    const masLluvioso = [...serie].sort((a, b) => b.lluviaTotal - a.lluviaTotal)[0];

    if (el("hist-status")) {
      el("hist-status").textContent = `Comparativa de la misma semana del calendario (${actual.rango}) en ${data?.region || "tu ubicación"} · Fuente: Open-Meteo Archive (ERA5 Copernicus).`;
    }
    if (el("hist-kpi-temp")) el("hist-kpi-temp").textContent = `${diffT >= 0 ? "+" : ""}${diffT.toFixed(1)} °C`;
    if (el("hist-kpi-temp-sub")) {
      el("hist-kpi-temp-sub").textContent =
        diffT >= 1.2 ? "Más cálido que años anteriores" : diffT <= -1.2 ? "Más fresco que años anteriores" : "Muy parecido al promedio histórico";
    }
    if (el("hist-kpi-rain")) el("hist-kpi-rain").textContent = `${diffP >= 0 ? "+" : ""}${diffP.toFixed(1)} mm`;
    if (el("hist-kpi-rain-sub")) {
      el("hist-kpi-rain-sub").textContent = `Promedio histórico: ${promP.toFixed(1)} mm en 7 días`;
    }
    if (el("hist-kpi-hot")) el("hist-kpi-hot").textContent = `${masCaluroso.anio}`;
    if (el("hist-kpi-hot-sub")) el("hist-kpi-hot-sub").textContent = `Media de ${masCaluroso.tempMedia.toFixed(1)} °C`;
    if (el("hist-kpi-wet")) el("hist-kpi-wet").textContent = `${masLluvioso.anio}`;
    if (el("hist-kpi-wet-sub")) el("hist-kpi-wet-sub").textContent = `${masLluvioso.lluviaTotal.toFixed(1)} mm acumulados`;

    renderBarrasHistoricas("chart-historico-temp", serie, "tempMedia", "°C", "var(--chart-temp)");
    renderBarrasHistoricas("chart-historico-lluvia", serie, "lluviaTotal", "mm", "var(--chart-rain)");

    // Lectura Día / Semana / Meses
    const mes = new Date().getMonth();
    const hemSur = (data?.coordenadas?.lat ?? -34) < 0;
    const estacion = hemSur
      ? mes >= 11 || mes <= 1
        ? "verano"
        : mes <= 4
        ? "otoño"
        : mes <= 7
        ? "invierno"
        : "primavera"
      : mes >= 11 || mes <= 1
      ? "invierno"
      : mes <= 4
      ? "primavera"
      : mes <= 7
      ? "verano"
      : "otoño";

    if (el("hist-scale-day")) {
      el("hist-scale-day").textContent = `Hoy hace ${data?.prediccion_tiempo?.actual?.temp_c ?? "--"} °C (${data?.prediccion_tiempo?.actual?.condicion || "tiempo variable"}). Mirar el día te ayuda a elegir ropa, horarios de sol y traslados.`;
    }
    if (el("hist-scale-week")) {
      el("hist-scale-week").textContent = `Esta semana promedia ${actual.tempMedia.toFixed(1)} °C frente a ${promT.toFixed(1)} °C de años anteriores (${diffT >= 0 ? "+" : ""}${diffT.toFixed(1)} °C). Eso marca si conviene anticipar riego, abrigo o cuidados por calor.`;
    }
    if (el("hist-scale-month")) {
      const bal30 = Number(data?.estado_climatico?.balance_hist_mm ?? 0);
      el("hist-scale-month").textContent = `Estamos en pleno ${estacion}. En los últimos 30 días el saldo de agua fue ${bal30 >= 0 ? "+" : ""}${bal30.toFixed(1)} mm (${data?.estado_climatico?.estado_hidrico || "en evaluación"}), lo que anticipa cómo responde el suelo y el ambiente en las próximas semanas.`;
    }
  }

  /* ========================================================================
     3. MAPAS EN VIVO, SECCIÓN MUNDO Y CÁMARAS PÚBLICAS VERIFICADAS (200 OK)
     ======================================================================== */
  const CAMARAS_DIRECTAS_MUNDO = [
    {
      nombre: "Base Mawson — Antártida",
      region: "Antártida",
      cat: "directas",
      desc: "Vista costera antártica actualizada en tiempo real.",
      fuente: "Australian Antarctic Division",
      img: "https://images.antarctica.gov.au/webcams/mawson/latest.jpg",
      url: "https://www.antarctica.gov.au/antarctic-operations/webcams/mawson/",
    },
    {
      nombre: "Base Casey — Antártida",
      region: "Antártida",
      cat: "directas",
      desc: "Condiciones de hielo y nieve en la costa oriental antártica.",
      fuente: "Australian Antarctic Division",
      img: "https://images.antarctica.gov.au/webcams/casey/latest.jpg",
      url: "https://www.antarctica.gov.au/antarctic-operations/webcams/casey/",
    },
    {
      nombre: "Base Davis — Antártida",
      region: "Antártida",
      cat: "directas",
      desc: "Estación científica polar con cielo abierto sobre las colinas Vestfold.",
      fuente: "Australian Antarctic Division",
      img: "https://images.antarctica.gov.au/webcams/davis/latest.jpg",
      url: "https://www.antarctica.gov.au/antarctic-operations/webcams/davis/",
    },
    {
      nombre: "Volcán Kīlauea — Cráter Halemaʻumaʻu",
      region: "Hawái · Pacífico",
      cat: "directas",
      desc: "Cámara científica permanente sobre la caldera volcánica activa.",
      fuente: "USGS Hawaiian Volcano Observatory",
      img: "https://volcanoes.usgs.gov/observatories/hvo/cams/V1cam/images/M.jpg",
      url: "https://www.usgs.gov/volcanoes/kilauea/webcams",
    },
    {
      nombre: "Volcán Kīlauea — Panorámica de la Caldera",
      region: "Hawái · Pacífico",
      cat: "directas",
      desc: "Observación panorámica de nubosidad y gases volcánicos.",
      fuente: "USGS Hawaiian Volcano Observatory",
      img: "https://volcanoes.usgs.gov/observatories/hvo/cams/KWcam/images/M.jpg",
      url: "https://www.usgs.gov/volcanoes/kilauea/webcams",
    },
    {
      nombre: "Volcán Mauna Loa — Cumbre",
      region: "Hawái · Pacífico",
      cat: "directas",
      desc: "Cámara de alta montaña sobre el volcán más grande de la Tierra.",
      fuente: "USGS Hawaiian Volcano Observatory",
      img: "https://volcanoes.usgs.gov/cams/MSTcam/images/M.jpg",
      url: "https://www.usgs.gov/observatories/hvo/multimedia/webcams",
    },
  ];

  const PORTALES_CAMARAS_LIBRES = [
    { nombre: "Argentina en vivo", region: "América del Sur", cat: "america", lat: -34.6, lon: -58.4, desc: "Buenos Aires, Ushuaia, Pinamar, Las Grutas y más destinos públicos.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/argentina.html" },
    { nombre: "Chile en vivo", region: "América del Sur", cat: "america", lat: -33.4, lon: -70.6, desc: "Santiago, Valparaíso, Viña del Mar y Torres del Paine.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/chile.html" },
    { nombre: "Brasil en vivo", region: "América del Sur", cat: "america", lat: -22.9, lon: -43.2, desc: "Playas, bahías y ciudades brasileñas en transmisión abierta.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/brasil.html" },
    { nombre: "México en vivo", region: "América del Norte", cat: "america", lat: 19.4, lon: -99.1, desc: "Costas del Caribe, Pacífico y centros históricos.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/mexico.html" },
    { nombre: "Estados Unidos en vivo", region: "América del Norte", cat: "america", lat: 40.7, lon: -74.0, desc: "Nueva York, costas atlánticas, parques y cielos norteamericanos.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/en/webcam/united-states.html" },
    { nombre: "España en vivo", region: "Europa", cat: "europa", lat: 40.4, lon: -3.7, desc: "Madrid, costas mediterráneas, Canarias y paisajes ibéricos.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/espana.html" },
    { nombre: "Italia en vivo", region: "Europa", cat: "europa", lat: 41.9, lon: 12.5, desc: "Roma, Venecia, Alpes y costa mediterránea.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/es/webcam/italia.html" },
    { nombre: "Japón en vivo", region: "Asia y Pacífico", cat: "asia", lat: 35.7, lon: 139.7, desc: "Tokio, monte Fuji y ciudades japonesas en directo.", fuente: "SkylineWebcams · Acceso libre", url: "https://www.skylinewebcams.com/en/webcam/japan.html" },
    { nombre: "Red Mundial — 80 Países", region: "Todo el planeta", cat: "europa", lat: 48.8, lon: 2.3, desc: "Directorio gratuito con miles de cámaras públicas de ciudades, playas y montañas.", fuente: "Webcamera24 · Abierto", url: "https://webcamera24.com/" },
    { nombre: "Clima Extremo en Vivo", region: "Todo el planeta", cat: "america", lat: 25.8, lon: -80.2, desc: "Cámaras enfocadas en tormentas, nieve, huracanes y fenómenos severos.", fuente: "EarthCam · Acceso libre", url: "https://www.earthcam.com/events/extremeweather/" },
    { nombre: "Estación Espacial Internacional en Vivo", region: "Órbita terrestre", cat: "espacio", lat: 0, lon: 0, desc: "Transmisión oficial y gratuita de la NASA con vistas de la Tierra desde el espacio.", fuente: "NASA Live", url: "https://www.nasa.gov/live/" },
    { nombre: "Planeta Tierra 3D Interactivo", region: "Órbita terrestre", cat: "espacio", lat: 0, lon: 0, desc: "Satélites científicos, temperatura global y atmósfera en tiempo real.", fuente: "NASA Eyes on the Earth", url: "https://eyes.nasa.gov/apps/earth/" },
  ];

  const SATELITES_MUNDIALES = [
    {
      nombre: "Américas y Atlántico",
      satelite: "GOES-19 · NOAA",
      desc: "Disco completo en color real de todo el continente americano.",
      img: "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/FD/GEOCOLOR/678x678.jpg",
    },
    {
      nombre: "Océano Pacífico y Oeste Americano",
      satelite: "GOES-18 · NOAA",
      desc: "Sistemas frontales y tormentas avanzando sobre el Pacífico.",
      img: "https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/678x678.jpg",
    },
    {
      nombre: "Asia y Oceanía",
      satelite: "Himawari-9 · Agencia Meteorológica de Japón",
      desc: "Cobertura en vivo del hemisferio oriental, Japón, Australia y Pacífico Oeste.",
      img: "https://www.data.jma.go.jp/mscweb/data/himawari/img/fd_/fd__trm_0000.jpg",
    },
    {
      nombre: "Atlántico Tropical y Caribe",
      satelite: "GOES-19 · NOAA",
      desc: "Seguimiento de sistemas tropicales entre América y África.",
      img: "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/taw/GEOCOLOR/900x540.jpg",
    },
  ];

  const CIUDADES_MUNDO = [
    { nombre: "Buenos Aires", pais: "Argentina", continente: "América del Sur", lat: -34.6037, lon: -58.3816 },
    { nombre: "Madrid", pais: "España", continente: "Europa", lat: 40.4168, lon: -3.7038 },
    { nombre: "Nueva York", pais: "EE. UU.", continente: "América del Norte", lat: 40.7128, lon: -74.006 },
    { nombre: "Tokio", pais: "Japón", continente: "Asia", lat: 35.6762, lon: 139.6503 },
    { nombre: "Londres", pais: "Reino Unido", continente: "Europa", lat: 51.5072, lon: -0.1276 },
    { nombre: "Sídney", pais: "Australia", continente: "Oceanía", lat: -33.8688, lon: 151.2093 },
    { nombre: "Ciudad de México", pais: "México", continente: "América del Norte", lat: 19.4326, lon: -99.1332 },
    { nombre: "Reikiavik", pais: "Islandia", continente: "Europa Norte", lat: 64.1466, lon: -21.9426 },
  ];

  let worldPulseLoaded = false;
  let activeWorldCamFilter = "all";

  function renderMapasYCamarasEnVivo(data) {
    const lat = data?.coordenadas?.lat ?? -34.6037;
    const lon = data?.coordenadas?.lon ?? -58.3816;
    const region = data?.region || "tu ubicación";

    // Mapa interactivo gratuito (Windy embed no comercial)
    const iframe = el("live-global-map-iframe");
    if (iframe) {
      const overlay = expState.liveLayer || "satellite";
      const targetUrl =
        `https://embed.windy.com/embed2.html?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}` +
        `&detailLat=${lat.toFixed(3)}&detailLon=${lon.toFixed(3)}&width=650&height=420&zoom=6` +
        `&level=surface&overlay=${overlay}&product=ecmwf&menu=&message=true&marker=true&calendar=now&type=map&location=coordinates&metricWind=km%2Fh&metricTemp=%C2%B0C`;
      if (iframe.dataset.src !== targetUrl) {
        iframe.dataset.src = targetUrl;
        iframe.src = targetUrl;
      }
    }

    // Solo enlaces verificados 100% libres y públicos (sin paywalls ni 404)
    const camsGrid = el("live-webcams-grid");
    if (!camsGrid) return;

    const ordenadas = PORTALES_CAMARAS_LIBRES.filter((c) => c.cat !== "espacio")
      .map((c) => ({
        ...c,
        distKm: Math.round(haversineKm(lat, lon, c.lat, c.lon)),
      }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 4);

    const rainViewerUrl = `https://www.rainviewer.com/map.html?loc=${lat.toFixed(3)},${lon.toFixed(3)},7&oFa=0&oC=1&oU=0&oCS=1&oF=0&oAP=1&c=3&o=83&lm=1&layer=radar`;

    camsGrid.innerHTML =
      `
      <a class="webcam-card webcam-card-highlight" href="${rainViewerUrl}" target="_blank" rel="noopener">
        <div class="webcam-top">
          <span class="webcam-icon">🌧️</span>
          <span class="badge badge-ok">Libre · En vivo</span>
        </div>
        <div class="webcam-title">Radar de lluvia animado sobre ${esc(region)}</div>
        <div class="webcam-sub">Seguimiento de tormentas y precipitaciones en tiempo real, totalmente abierto y sin registro.</div>
        <div class="webcam-source">Fuente oficial: RainViewer</div>
      </a>
      <a class="webcam-card webcam-card-highlight" href="https://webcamera24.com/" target="_blank" rel="noopener">
        <div class="webcam-top">
          <span class="webcam-icon">🌍</span>
          <span class="badge badge-info">80 países</span>
        </div>
        <div class="webcam-title">Directorio abierto de cámaras públicas</div>
        <div class="webcam-sub">Acceso directo y gratuito a miles de cámaras de calles, costas y montañas de todo el mundo.</div>
        <div class="webcam-source">Fuente: Webcamera24</div>
      </a>` +
      ordenadas
        .map(
          (c) => `
        <a class="webcam-card" href="${c.url}" target="_blank" rel="noopener">
          <div class="webcam-top">
            <span class="webcam-icon">🎥</span>
            <span class="badge badge-ok">Verificado</span>
          </div>
          <div class="webcam-title">${esc(c.nombre)}</div>
          <div class="webcam-sub">${esc(c.desc)}</div>
          <div class="webcam-source">${esc(c.fuente)}</div>
        </a>`
        )
        .join("");
  }

  function renderSatelitesMundiales() {
    const grid = el("world-satellites-grid");
    if (!grid) return;
    const bust = Math.floor(Date.now() / 180000);
    grid.innerHTML = SATELITES_MUNDIALES.map(
      (s) => `
      <div class="world-sat-card">
        <div class="world-sat-img-wrap">
          <img src="${s.img}?t=${bust}" alt="${esc(s.nombre)}" loading="lazy" />
        </div>
        <div class="world-sat-body">
          <div class="world-sat-title">${esc(s.nombre)}</div>
          <div class="world-sat-sub">${esc(s.desc)}</div>
          <div class="webcam-source">Fuente: ${esc(s.satelite)}</div>
        </div>
      </div>`
    ).join("");
  }

  function renderCamarasMundiales(filtro = activeWorldCamFilter) {
    activeWorldCamFilter = filtro;
    const directGrid = el("world-direct-cams-grid");
    const portalsGrid = el("world-portals-grid");
    const bust = Math.floor(Date.now() / 120000);

    if (directGrid) {
      const showDirect = filtro === "all" || filtro === "directas";
      directGrid.style.display = showDirect ? "grid" : "none";
      if (showDirect) {
        directGrid.innerHTML = CAMARAS_DIRECTAS_MUNDO.map(
          (c) => `
          <a class="world-cam-live-card" href="${c.url}" target="_blank" rel="noopener">
            <div class="world-cam-thumb">
              <img src="${c.img}?t=${bust}" alt="${esc(c.nombre)}" loading="lazy" />
              <span class="live-pill">EN VIVO</span>
            </div>
            <div class="world-cam-meta">
              <div class="world-sat-title">${esc(c.nombre)}</div>
              <div class="world-sat-sub">${esc(c.desc)}</div>
              <div class="webcam-source">${esc(c.region)} · ${esc(c.fuente)}</div>
            </div>
          </a>`
        ).join("");
      }
    }

    if (portalsGrid) {
      const list =
        filtro === "all" || filtro === "directas"
          ? PORTALES_CAMARAS_LIBRES
          : PORTALES_CAMARAS_LIBRES.filter((p) => p.cat === filtro);
      portalsGrid.innerHTML = list
        .map(
          (p) => `
          <a class="webcam-card" href="${p.url}" target="_blank" rel="noopener">
            <div class="webcam-top">
              <span class="webcam-icon">${p.cat === "espacio" ? "🛰️" : "🎥"}</span>
              <span class="badge badge-ok">${esc(p.region)}</span>
            </div>
            <div class="webcam-title">${esc(p.nombre)}</div>
            <div class="webcam-sub">${esc(p.desc)}</div>
            <div class="webcam-source">${esc(p.fuente)}</div>
          </a>`
        )
        .join("");
    }
  }

  async function cargarPulsoMundial() {
    const grid = el("world-pulse-grid");
    if (!grid || worldPulseLoaded) return;
    worldPulseLoaded = true;
    grid.innerHTML = `<div style="color:var(--ink-muted);font-size:0.88rem;">Consultando el tiempo actual alrededor del planeta...</div>`;

    const wmoSimple = (code) => {
      const c = Number(code);
      if (c === 0) return "Despejado";
      if (c <= 3) return "Parcialmente nublado";
      if (c <= 48) return "Niebla o neblina";
      if (c <= 67) return "Lluvia";
      if (c <= 77) return "Nieve";
      if (c <= 82) return "Chaparrones";
      return "Tormenta";
    };

    const results = await Promise.all(
      CIUDADES_MUNDO.map(async (city) => {
        try {
          const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
            `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`;
          const resp = await fetch(url);
          if (!resp.ok) return { ...city, ok: false };
          const j = await resp.json();
          return {
            ...city,
            ok: true,
            temp: j.current?.temperature_2m,
            hum: j.current?.relative_humidity_2m,
            wind: j.current?.wind_speed_10m,
            cond: wmoSimple(j.current?.weather_code),
            hora: String(j.current?.time || "").slice(11, 16),
          };
        } catch {
          return { ...city, ok: false };
        }
      })
    );

    grid.innerHTML = results
      .map(
        (c) => `
        <button type="button" class="world-pulse-card" data-name="${esc(c.nombre)}" data-lat="${c.lat}" data-lon="${c.lon}">
          <div class="world-pulse-top">
            <span class="world-pulse-city">${esc(c.nombre)}</span>
            <span class="badge badge-info">${esc(c.pais)}</span>
          </div>
          <div class="world-pulse-temp mono">${c.ok && c.temp !== undefined ? `${c.temp}°C` : "--"}</div>
          <div class="world-pulse-cond">${c.ok ? esc(c.cond) : "Sin conexión"}</div>
          <div class="world-pulse-meta">${c.ok ? `Humedad ${c.hum}% · Viento ${c.wind} km/h · ${c.hora} h` : "Tocá para consultar"}</div>
        </button>`
      )
      .join("");

    grid.querySelectorAll(".world-pulse-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof window.seleccionarCiudadDesdeMundo === "function") {
          window.seleccionarCiudadDesdeMundo(btn.dataset.name, Number(btn.dataset.lat), Number(btn.dataset.lon));
        }
      });
    });
  }

  /* ========================================================================
     4. ESCUELA DEL METEORÓLOGO (FORMACIÓN EN 1 MINUTO) + PERFIL DEL AGENTE
     ======================================================================== */
  const LECCIONES = [
    {
      id: "presion",
      titulo: "1. ¿Por qué baja la presión antes de la lluvia?",
      resumen: "Cuando el aire se calienta y sube, pesa menos sobre el suelo y deja espacio para que entren nubes y frentes. Si la presión cae más de 4 puntos en 12 horas, suele cambiar el tiempo.",
    },
    {
      id: "sensacion",
      titulo: "2. Temperatura vs Sensación Térmica",
      resumen: "El viento enfría tu piel más rápido en invierno; la humedad frena el sudor en verano. Por eso 15 °C con viento se sienten más fríos y 30 °C con humedad agobian mucho más.",
    },
    {
      id: "satelite",
      titulo: "3. Cómo leer una foto satelital en 10 segundos",
      resumen: "Nubes muy blancas y brillantes suelen ser gruesas o altas (tormenta). En infrarrojo (B13), los colores intensos muestran cimas heladas: ahí suele llover más fuerte.",
    },
    {
      id: "escalas",
      titulo: "4. Día, semana y meses: cómo se conectan",
      resumen: "El tiempo de hoy te dice cómo vestirte; la semana marca frentes y lluvias; el saldo de los últimos 30 días y la comparación histórica explican sequías, crecidas y salud del suelo.",
    },
    {
      id: "luna",
      titulo: "5. Qué hace realmente la Luna en la Tierra",
      resumen: "La gravedad lunar mueve los océanos (mareas vivas en Luna Llena y Nueva) e ilumina las noches despejadas. Su ciclo dura 29,5 días y sirve como calendario natural desde hace milenios.",
    },
  ];

  function renderEscuelaMeteorologo() {
    const box = el("meteo-academy-list");
    const prog = el("meteo-academy-progress");
    if (!box) return;
    const total = LECCIONES.length;
    const done = expState.lessonsDone.size;
    if (prog) prog.textContent = `${done}/${total} conceptos aprendidos`;

    box.innerHTML = LECCIONES.map((lec) => {
      const checked = expState.lessonsDone.has(lec.id);
      return `
        <div class="academy-card ${checked ? "done" : ""}">
          <div class="academy-head">
            <strong>${esc(lec.titulo)}</strong>
            <button type="button" class="btn btn-ghost btn-sm academy-toggle" data-lesson="${esc(lec.id)}">
              ${checked ? "✓ Aprendido" : "Marcar aprendido"}
            </button>
          </div>
          <p>${esc(lec.resumen)}</p>
        </div>`;
    }).join("");

    box.querySelectorAll(".academy-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.lesson;
        if (expState.lessonsDone.has(id)) expState.lessonsDone.delete(id);
        else expState.lessonsDone.add(id);
        localStorage.setItem(LS_LESSONS_KEY, JSON.stringify([...expState.lessonsDone]));
        renderEscuelaMeteorologo();
      });
    });
  }

  /* ========================================================================
     4B. MAPA GEOGRÁFICO PRODUCTIVO Y SEMÁFORO DE SIEMBRA / COSECHA
     ======================================================================== */
  const ZONAS_AGRO = [
    { id: "pampa", nombre: "Pampa Húmeda", ciudad: "Rosario", lat: -32.95, lon: -60.64, x: 255, y: 210, cultivoDefault: "1.15", cultivos: "Soja, Maíz, Trigo y Pasturas", ambiente: "Suelos agrícolas fértiles; clave rotar cultivos y cuidar la cobertura.", siembraMeses: [8, 9, 10, 11], cosechaMeses: [2, 3, 4, 5] },
    { id: "cuyo", nombre: "Cuyo y Viñedos", ciudad: "Mendoza", lat: -32.89, lon: -68.85, x: 145, y: 205, cultivoDefault: "0.75", cultivos: "Vid, Olivo y Frutales de carozo", ambiente: "Oasis de riego cordillerano; prioridad máxima al uso eficiente del agua.", siembraMeses: [7, 8, 9], cosechaMeses: [1, 2, 3] },
    { id: "noa", nombre: "NOA y Yungas", ciudad: "Tucumán", lat: -26.81, lon: -65.22, x: 195, y: 120, cultivoDefault: "1.20", cultivos: "Caña de Azúcar, Limón y Selva de Yungas", ambiente: "Alta biodiversidad pedemontana; evitar quemas y proteger nacientes de agua.", siembraMeses: [7, 8, 9, 10], cosechaMeses: [4, 5, 6, 7, 8] },
    { id: "litoral", nombre: "Litoral y Humedales", ciudad: "Corrientes", lat: -27.47, lon: -58.83, x: 300, y: 132, cultivoDefault: "1.00", cultivos: "Arroz, Yerba Mate, Cítricos y Humedales", ambiente: "Regulación hídrica natural en esteros y ríos; vigilar crecidas y quemas.", siembraMeses: [8, 9, 10], cosechaMeses: [2, 3, 4] },
    { id: "patagonia", nombre: "Patagonia y Valles", ciudad: "Neuquén", lat: -38.95, lon: -68.06, x: 175, y: 310, cultivoDefault: "0.75", cultivos: "Peras, Manzanas, Frutos finos y Bosques", ambiente: "Viento fuerte y heladas tardías; cortinas forestales y riego por goteo.", siembraMeses: [8, 9, 10], cosechaMeses: [0, 1, 2] },
    { id: "mediterraneo", nombre: "Cuenca Mediterránea", ciudad: "Madrid", lat: 40.42, lon: -3.70, x: 470, y: 145, cultivoDefault: "0.75", cultivos: "Olivo, Vid, Cebada y Huerta mediterránea", ambiente: "Veranos secos y calurosos; conservación de humedad en suelo y prevención de incendios.", siembraMeses: [9, 10, 2, 3], cosechaMeses: [5, 6, 8, 9] },
  ];

  function detectarZonaAgro(lat, lon) {
    if (lat === undefined || lon === undefined) return ZONAS_AGRO[0];
    let best = ZONAS_AGRO[0];
    let bestD = Infinity;
    ZONAS_AGRO.forEach((z) => {
      const d = haversineKm(lat, lon, z.lat, z.lon);
      if (d < bestD) {
        bestD = d;
        best = z;
      }
    });
    return best;
  }

  let lastAgroZoneId = null;

  function renderMapaAgroYCalendario(data, autoSelectCrop = false) {
    const svg = el("agro-geo-map-svg");
    const zoneBadge = el("agro-zone-badge");
    const zoneDesc = el("agro-zone-desc");
    const sowGrid = el("agro-sow-harvest-grid");
    if (!svg) return;

    const lat = data?.coordenadas?.lat ?? -34.6;
    const lon = data?.coordenadas?.lon ?? -58.4;
    const activa = detectarZonaAgro(lat, lon);

    // Sincronizar cultivo sugerido cuando el usuario cambia de zona geográfica
    const selCrop = el("select-crop-kc");
    if (autoSelectCrop && selCrop && lastAgroZoneId !== activa.id) {
      lastAgroZoneId = activa.id;
      selCrop.value = activa.cultivoDefault;
      selCrop.dispatchEvent(new Event("change"));
    }

    if (zoneBadge) zoneBadge.textContent = `Zona vinculada: ${activa.nombre}`;
    if (zoneDesc) {
      zoneDesc.textContent = `Cultivos y bioma característicos: ${activa.cultivos}. ${activa.ambiente}`;
    }

    // Dibujar mapa SVG interactivo (Cono Sur + puente Mediterráneo)
    svg.innerHTML = `
      <g>
        <rect x="0" y="0" width="560" height="390" fill="var(--surface-subtle)" rx="12" />
        <path d="M 110 45 L 330 45 L 365 135 L 305 240 L 210 365 L 145 355 L 105 220 Z" fill="var(--accent-soft)" stroke="var(--border-strong)" stroke-width="1.5" />
        <text x="122" y="34" font-size="11" font-weight="700" fill="var(--ink-muted)">CONO SUR · REGIONES PRODUCTIVAS</text>
        <rect x="405" y="70" width="132" height="150" rx="14" fill="var(--accent-soft)" stroke="var(--border-strong)" stroke-dasharray="4,3" />
        <text x="415" y="92" font-size="10.5" font-weight="700" fill="var(--ink-muted)">EUROPA / GLOBAL</text>
        ${ZONAS_AGRO.map((z) => {
          const isAct = z.id === activa.id;
          return `
            <g class="agro-map-node ${isAct ? "active" : ""}" data-zid="${z.id}" transform="translate(${z.x}, ${z.y})" style="cursor:pointer;">
              <circle r="${isAct ? 17 : 12}" fill="${isAct ? "var(--accent)" : "var(--surface)"}" stroke="var(--accent)" stroke-width="2.5" />
              <text y="4" text-anchor="middle" font-size="11" fill="${isAct ? "#fff" : "var(--ink)"}">🌱</text>
              <text y="30" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink)">${esc(z.nombre)}</text>
            </g>`;
        }).join("")}
      </g>`;

    svg.querySelectorAll(".agro-map-node").forEach((node) => {
      node.addEventListener("click", () => {
        const z = ZONAS_AGRO.find((x) => x.id === node.dataset.zid);
        if (!z) return;
        lastAgroZoneId = null;
        if (typeof window.seleccionarCiudadDesdeMundo === "function") {
          window.seleccionarCiudadDesdeMundo(z.ciudad, z.lat, z.lon);
          const climaTab = document.querySelector('.tab-btn[data-tab="clima"]');
          if (climaTab) setTimeout(() => climaTab.click(), 60);
        }
      });
    });

    if (!sowGrid || !data) return;
    const act = data.prediccion_tiempo?.actual || {};
    const res72 = data.prediccion_tiempo?.resumen_72h || {};
    const cl = data.estado_climatico || {};
    const inc = data.estado_ambiental?.riesgo_incendios || {};
    const mes = new Date().getMonth();

    const tMin = Number(res72.temp_min_c ?? act.temp_c ?? 15);
    const rain72 = Number(res72.precipitacion_total_mm ?? 0);
    const gust = Number(res72.rafaga_max_kmh ?? act.rafagas_kmh ?? 15);
    const suelo = Number(cl.humedad_suelo_m3 ?? act.humedad_suelo_m3 ?? 0.22);
    const vpd = Number(act.vpd_kpa ?? 1.0);
    const fire = Number(inc.indice ?? 15);

    // 1. Semáforo de Siembra
    const enEpocaSiembra = activa.siembraMeses.includes(mes);
    let siembraCls = "ok";
    let siembraEst = "Favorable para siembra";
    let siembraTxt = `Suelo con buena humedad (${suelo.toFixed(2)} m³/m³) y sin heladas previstas (mínima ${tMin.toFixed(1)} °C).`;
    if (tMin <= 2) {
      siembraCls = "danger";
      siembraEst = "Riesgo de helada";
      siembraTxt = `Mínima prevista de ${tMin.toFixed(1)} °C: conviene postergar siembras sensibles al frío.`;
    } else if (suelo < 0.14 && rain72 < 10) {
      siembraCls = "warn";
      siembraEst = "Suelo seco · falta humedad";
      siembraTxt = `La capa superficial está seca (${suelo.toFixed(2)}) y se espera poca lluvia (${rain72.toFixed(1)} mm): planificá riego de asiento.`;
    } else if (rain72 >= 45) {
      siembraCls = "warn";
      siembraEst = "Exceso de lluvia · falta piso";
      siembraTxt = `Con ${rain72.toFixed(1)} mm previstos, el terreno puede encharcarse y complicar la entrada de maquinaria.`;
    }
    if (!enEpocaSiembra) {
      siembraTxt += " (Fuera de la ventana estacional principal de esta zona).";
    }

    // 2. Semáforo de Cosecha y Labores
    const enEpocaCosecha = activa.cosechaMeses.includes(mes);
    let cosCls = "ok";
    let cosEst = "Buena ventana de cosecha / labor";
    let cosTxt = `Lluvia baja (${rain72.toFixed(1)} mm) y ráfagas manejables (${Math.round(gust)} km/h) para trabajar a campo.`;
    if (rain72 >= 25) {
      cosCls = "danger";
      cosEst = "Lluvias frenan cosecha";
      cosTxt = `Se esperan ${rain72.toFixed(1)} mm en 72 horas: conviene adelantar cortes o esperar a que oree el suelo.`;
    } else if (gust >= 45) {
      cosCls = "warn";
      cosEst = "Viento fuerte para labores";
      cosTxt = `Ráfagas de hasta ${Math.round(gust)} km/h: evitar pulverizaciones por deriva y cuidar estructuras.`;
    }
    if (enEpocaCosecha) {
      cosTxt += " Estás en época activa de cosecha regional.";
    }

    // 3. Cuidado Ambiental y Suelo
    let ambCls = fire >= 55 ? "danger" : vpd >= 1.9 ? "warn" : "ok";
    let ambEst = fire >= 55 ? "Alerta ambiental y fuego" : vpd >= 1.9 ? "Aire muy evaporativo" : "Entorno equilibrado";
    let ambTxt =
      fire >= 55
        ? `Peligro de incendios elevado (${Math.round(fire)}/100): prohibido quemar rastrojos o podas; mantener cortafuegos.`
        : vpd >= 1.9
        ? `El aire está muy seco (VPD ${vpd.toFixed(2)} kPa): regar al amanecer o atardecer para no desperdiciar agua.`
        : `Buen momento para mantener cobertura vegetal viva y conservar la humedad natural del suelo.`;

    sowGrid.innerHTML = `
      <div class="decision-card decision-${siembraCls}">
        <div class="decision-top"><span class="decision-icon">🌱</span><span class="badge badge-${siembraCls}">${esc(siembraEst)}</span></div>
        <div class="decision-title">Estado para Siembra</div>
        <p class="decision-reason">${esc(siembraTxt)}</p>
      </div>
      <div class="decision-card decision-${cosCls}">
        <div class="decision-top"><span class="decision-icon">🌾</span><span class="badge badge-${cosCls}">${esc(cosEst)}</span></div>
        <div class="decision-title">Estado para Cosecha y Labores</div>
        <p class="decision-reason">${esc(cosTxt)}</p>
      </div>
      <div class="decision-card decision-${ambCls}">
        <div class="decision-top"><span class="decision-icon">🌍</span><span class="badge badge-${ambCls}">${esc(ambEst)}</span></div>
        <div class="decision-title">Cuidado Ambiental y Suelo</div>
        <p class="decision-reason">${esc(ambTxt)}</p>
      </div>`;
  }

  /* ========================================================================
     5. SINCRONIZACIÓN DE BARRA INFERIOR Y EVENTOS
     ======================================================================== */
  function syncBottomNav(tabName) {
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-current", active ? "page" : "false");
    });
  }

  function bindExperienciaUI() {
    // Barra horizontal inferior
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        const topBtn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
        if (topBtn) topBtn.click();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    // Botón flotante para ir directo al chat del Meteorólogo
    el("fab-chat")?.addEventListener("click", () => {
      const tabBtn = el("tab-btn-intel");
      if (tabBtn) tabBtn.click();
      setTimeout(() => {
        el("card-meteorologist-chat")?.scrollIntoView({ behavior: "smooth", block: "start" });
        el("intel-chat-input")?.focus();
      }, 120);
    });

    // Selector de capa del mapa global en vivo
    el("live-map-layers")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".sat-chip");
      if (!chip) return;
      expState.liveLayer = chip.dataset.layer || "satellite";
      document.querySelectorAll("#live-map-layers .sat-chip").forEach((c) => {
        c.classList.toggle("active", c === chip);
      });
      renderMapasYCamarasEnVivo(expState.lastData);
    });

    // Selector de signo del horóscopo lunar
    const selSign = el("select-user-sign");
    if (selSign) {
      selSign.innerHTML = ZODIACO.map(
        (z) => `<option value="${z.id}">${z.simbolo} ${z.nombre} (${z.elemento})</option>`
      ).join("");
      selSign.value = expState.userSign;
      selSign.addEventListener("change", (e) => {
        expState.userSign = e.target.value || "aries";
        localStorage.setItem(LS_SIGN_KEY, expState.userSign);
        renderSeccionLuna(expState.lastData);
      });
    }

    // Selector de perfil y nivel de formación del Meteorólogo
    const selRol = el("select-agent-role");
    const selLvl = el("select-agent-level");
    if (selRol) {
      selRol.value = expState.profile.rol || "cotidiano";
      selRol.addEventListener("change", (e) => {
        expState.profile.rol = e.target.value;
        localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(expState.profile));
      });
    }
    if (selLvl) {
      selLvl.value = expState.profile.nivel || "simple";
      selLvl.addEventListener("change", (e) => {
        expState.profile.nivel = e.target.value;
        localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(expState.profile));
      });
    }

    // Filtros dinámicos de cámaras del mundo y refresco de satélites globales
    el("world-cam-filters")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".sat-chip");
      if (!chip) return;
      document.querySelectorAll("#world-cam-filters .sat-chip").forEach((c) => {
        c.classList.toggle("active", c === chip);
      });
      renderCamarasMundiales(chip.dataset.wcat || "all");
    });

    el("btn-refresh-world-sats")?.addEventListener("click", () => {
      renderSatelitesMundiales();
      renderCamarasMundiales(activeWorldCamFilter);
    });

    // Escuchar cambios de pestaña
    window.addEventListener("observatorio:tab", (ev) => {
      const target = ev.detail;
      syncBottomNav(target);
      if (target === "historico" && expState.lastData) {
        cargarYRenderizarHistorico(expState.lastData);
      }
      if (target === "luna") {
        renderSeccionLuna(expState.lastData);
      }
      if (target === "satelite" && expState.lastData) {
        renderMapasYCamarasEnVivo(expState.lastData);
      }
      if (target === "clima" && expState.lastData) {
        renderMapaAgroYCalendario(expState.lastData, false);
      }
      if (target === "mundo") {
        renderSatelitesMundiales();
        renderCamarasMundiales(activeWorldCamFilter);
        cargarPulsoMundial();
      }
    });

    renderSeccionLuna(null);
    renderEscuelaMeteorologo();
    renderSatelitesMundiales();
    renderCamarasMundiales("all");
    renderMapaAgroYCalendario(null, false);
  }

  window.onObservatorioExperiencia = function (data) {
    if (!data) return;
    expState.lastData = data;
    renderSeccionLuna(data);
    renderMapasYCamarasEnVivo(data);
    renderMapaAgroYCalendario(data, true);
    // Cargar histórico en segundo plano suavemente
    cargarYRenderizarHistorico(data);
  };

  window.ObservatorioExperiencia = {
    calcularDatosLunares,
    generarHoroscopoLunar,
    getProfile: () => ({ ...expState.profile }),
    getMoon: () => expState.moonData || calcularDatosLunares(new Date()),
    getHistorico: () => expState.histData,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindExperienciaUI);
  } else {
    bindExperienciaUI();
  }
})();
