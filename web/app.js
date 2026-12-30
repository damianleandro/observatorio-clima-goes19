/* ==========================================================================
   Observatorio Meteorológico, Climático y Ambiental (GOES-19 + Open-Meteo)
   Arquitectura híbrida:
     - Modo Servidor (FastAPI local / Docker / Render) via /api/*
     - Modo Público Estático (GitHub Pages) 100% en navegador via APIs abiertas
       CORS de Open-Meteo (CC BY 4.0 NC) y NOAA STAR GOES-19 (Dominio Público)
   ========================================================================== */

const RESOLUTION = "1800x1080";
const ANALYSIS_RESOLUTION = "900x540";
const BASE_NOAA_URL = "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa";
const GLM_NOAA_URL = "https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa";

const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const OPEN_METEO_AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const OPEN_METEO_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";

const LS_HISTORY_KEY = "goes19_historial_predicciones";
const LS_LAST_FRAME_KEY = "goes19_ultimo_frame_b13";
const LS_FAVS_KEY = "goes19_favoritos_v1";
const LS_LAST_PRED_CACHE = "goes19_ultima_prediccion_cache";

const _NOAA_IMG_CACHE = new Map();
const NOAA_IMG_CACHE_TTL_MS = 180000;
const _SAT_PROBE_CANVASES = new WeakMap();

const DEFAULT_QUICK_CITIES = [
  { nombre: "Buenos Aires", lat: -34.6037, lon: -58.3816 },
  { nombre: "Córdoba", lat: -31.4201, lon: -64.1888 },
  { nombre: "Mendoza", lat: -32.8895, lon: -68.8458 },
  { nombre: "Tucumán", lat: -26.8241, lon: -65.2226 },
  { nombre: "Bariloche", lat: -41.1335, lon: -71.3103 },
  { nombre: "Santiago", lat: -33.4489, lon: -70.6693 },
  { nombre: "Montevideo", lat: -34.9011, lon: -56.1645 },
];

const SSA_GEOS_BOUNDS = {
  lon0_deg: -75.2,
  gx_min: -0.0492,
  gx_max: 0.1408,
  gy_top: -0.0410,
  gy_bot: -0.1550,
};

const PRODUCTS_CATALOG = {
  "01_GeoColor": {
    url: `${BASE_NOAA_URL}/GEOCOLOR/${RESOLUTION}.jpg`,
    titulo: "1. GeoColor (True Color / IR)",
    cat: "rgb",
    tag: "RGB",
  },
  "02_GLM_Lightning": {
    url: `${GLM_NOAA_URL}/EXTENT3/${RESOLUTION}.jpg`,
    titulo: "2. GLM Rayos + GeoColor",
    cat: "rgb",
    tag: "GLM",
  },
  "03_AirMass": {
    url: `${BASE_NOAA_URL}/AirMass/${RESOLUTION}.jpg`,
    titulo: "3. AirMass RGB (Masas Aire)",
    cat: "rgb",
    tag: "RGB",
  },
  "04_Sandwich": {
    url: `${BASE_NOAA_URL}/Sandwich/${RESOLUTION}.jpg`,
    titulo: "4. Sandwich RGB (IR + Vis)",
    cat: "rgb",
    tag: "RGB",
  },
  "05_GLM_Energy": {
    url: `${GLM_NOAA_URL}/ENERGY/${RESOLUTION}.jpg`,
    titulo: "5. GLM Energía de Rayos",
    cat: "rgb",
    tag: "GLM",
  },
  "06_DayNightMicro": {
    url: `${BASE_NOAA_URL}/DayNightCloudMicroCombo/${RESOLUTION}.jpg`,
    titulo: "6. Cloud Microphysics Combo",
    cat: "rgb",
    tag: "RGB",
  },
  "07_FireTemp": {
    url: `${BASE_NOAA_URL}/FireTemperature/${RESOLUTION}.jpg`,
    titulo: "7. Fire Temperature RGB",
    cat: "rgb",
    tag: "RGB",
  },
  "08_Dust": {
    url: `${BASE_NOAA_URL}/Dust/${RESOLUTION}.jpg`,
    titulo: "8. Dust RGB (Polvo/Ceniza)",
    cat: "rgb",
    tag: "RGB",
  },
  "09_Band01_Blue": {
    url: `${BASE_NOAA_URL}/01/${RESOLUTION}.jpg`,
    titulo: "9. B01 Visible Azul (0.47 µm)",
    cat: "vis",
    tag: "VIS",
  },
  "10_Band02_Red": {
    url: `${BASE_NOAA_URL}/02/${RESOLUTION}.jpg`,
    titulo: "10. B02 Visible Rojo (0.64 µm)",
    cat: "vis",
    tag: "VIS",
  },
  "11_Band03_Veggie": {
    url: `${BASE_NOAA_URL}/03/${RESOLUTION}.jpg`,
    titulo: "11. B03 Veggie NIR (0.86 µm)",
    cat: "vis",
    tag: "NIR",
  },
  "12_Band04_Cirrus": {
    url: `${BASE_NOAA_URL}/04/${RESOLUTION}.jpg`,
    titulo: "12. B04 Cirrus (1.37 µm)",
    cat: "vis",
    tag: "NIR",
  },
  "13_Band05_SnowIce": {
    url: `${BASE_NOAA_URL}/05/${RESOLUTION}.jpg`,
    titulo: "13. B05 Nieve/Hielo (1.6 µm)",
    cat: "vis",
    tag: "NIR",
  },
  "14_Band06_Particle": {
    url: `${BASE_NOAA_URL}/06/${RESOLUTION}.jpg`,
    titulo: "14. B06 Partícula Nube (2.2 µm)",
    cat: "vis",
    tag: "NIR",
  },
  "15_Band07_ShortwaveIR": {
    url: `${BASE_NOAA_URL}/07/${RESOLUTION}.jpg`,
    titulo: "15. B07 IR Corto (3.9 µm)",
    cat: "ir",
    tag: "IR",
  },
  "16_Band08_UpperWV": {
    url: `${BASE_NOAA_URL}/08/${RESOLUTION}.jpg`,
    titulo: "16. B08 Vapor Agua Alto (6.2 µm)",
    cat: "wv",
    tag: "WV",
  },
  "17_Band09_MidWV": {
    url: `${BASE_NOAA_URL}/09/${RESOLUTION}.jpg`,
    titulo: "17. B09 Vapor Agua Medio (6.9 µm)",
    cat: "wv",
    tag: "WV",
  },
  "18_Band10_LowWV": {
    url: `${BASE_NOAA_URL}/10/${RESOLUTION}.jpg`,
    titulo: "18. B10 Vapor Agua Bajo (7.3 µm)",
    cat: "wv",
    tag: "WV",
  },
  "19_Band11_CloudPhase": {
    url: `${BASE_NOAA_URL}/11/${RESOLUTION}.jpg`,
    titulo: "19. B11 Fase Nubosa (8.4 µm)",
    cat: "ir",
    tag: "IR",
  },
  "20_Band12_Ozone": {
    url: `${BASE_NOAA_URL}/12/${RESOLUTION}.jpg`,
    titulo: "20. B12 Ozono (9.6 µm)",
    cat: "ir",
    tag: "IR",
  },
  "21_Band13_CleanIR": {
    url: `${BASE_NOAA_URL}/13/${RESOLUTION}.jpg`,
    titulo: "21. B13 IR Limpio (10.3 µm)",
    cat: "ir",
    tag: "IR",
  },
  "22_Band14_LongwaveIR": {
    url: `${BASE_NOAA_URL}/14/${RESOLUTION}.jpg`,
    titulo: "22. B14 IR Onda Larga (11.2 µm)",
    cat: "ir",
    tag: "IR",
  },
  "23_Band15_DirtyIR": {
    url: `${BASE_NOAA_URL}/15/${RESOLUTION}.jpg`,
    titulo: "23. B15 IR Sucio (12.3 µm)",
    cat: "ir",
    tag: "IR",
  },
  "24_Band16_CO2": {
    url: `${BASE_NOAA_URL}/16/${RESOLUTION}.jpg`,
    titulo: "24. B16 CO2 Onda Larga (13.3 µm)",
    cat: "ir",
    tag: "IR",
  },
};

const REGIONES_INTERES = {
  "1": {
    nombre: "Cono Sur Completo (Sector SSA)",
    bbox: [0.00, 0.00, 1.00, 1.00],
    lat: -34.60,
    lon: -62.00,
    bioma: "continental",
    descripcion: "Vista panorámica completa de Argentina, Chile, Uruguay, Paraguay y sur de Brasil.",
  },
  "2": {
    nombre: "AMBA y Río de la Plata",
    bbox: [0.41, 0.42, 0.53, 0.55],
    lat: -34.6037,
    lon: -58.3816,
    bioma: "urbano_estuario",
    descripcion: "Buenos Aires, Conurbano, Delta del Paraná, Río de la Plata y suroeste de Uruguay.",
  },
  "3": {
    nombre: "Región Pampeana y Centro",
    bbox: [0.38, 0.28, 0.65, 0.54],
    lat: -32.9468,
    lon: -60.6393,
    bioma: "pampeano",
    descripcion: "Córdoba, Santa Fe, Entre Ríos, La Pampa y Provincia de Buenos Aires.",
  },
  "4": {
    nombre: "Cuyo y Cordillera Central",
    bbox: [0.26, 0.25, 0.45, 0.48],
    lat: -32.8895,
    lon: -68.8458,
    bioma: "cordillera_arido",
    descripcion: "Mendoza, San Juan, San Luis y sector cordillerano central.",
  },
  "5": {
    nombre: "NOA y Litoral Norte",
    bbox: [0.34, 0.04, 0.72, 0.30],
    lat: -26.8083,
    lon: -65.2176,
    bioma: "subtropical_litoral",
    descripcion: "Salta, Jujuy, Tucumán, Chaco, Formosa, Corrientes, Misiones y Paraguay.",
  },
  "6": {
    nombre: "Patagonia Norte y Comahue",
    bbox: [0.24, 0.46, 0.52, 0.72],
    lat: -38.9516,
    lon: -68.0591,
    bioma: "patagonia_estepa",
    descripcion: "Neuquén, Río Negro, Chubut y costa atlántica norpatagónica.",
  },
  "7": {
    nombre: "Yungas Tucumanas y Cinturón Azucarero",
    bbox: [0.37, 0.14, 0.45, 0.23],
    lat: -26.8241,
    lon: -65.2226,
    bioma: "yungas",
    descripcion: "Selva pedemontana de Tucumán/Salta, avance de caña de azúcar y detección de quemas.",
  },
  "8": {
    nombre: "Núcleo Monocultivo Pampeano (Argentina)",
    bbox: [0.45, 0.27, 0.59, 0.41],
    lat: -32.6263,
    lon: -62.6887,
    bioma: "monocultivo_pampeano",
    descripcion: "Núcleo sojero/maicero (Santa Fe, Córdoba, norte Bs.As.): homogeneidad agrícola y sequía.",
  },
  "9": {
    nombre: "Borde Sur Amazónico y Pantanal",
    bbox: [0.42, 0.00, 0.78, 0.12],
    lat: -18.9969,
    lon: -57.6514,
    bioma: "amazonia_pantanal",
    descripcion: "Transición amazónica norte del sector SSA, biomasa forestal y plumas de incendio.",
  },
  "10": {
    nombre: "Desierto de Atacama y Salares",
    bbox: [0.25, 0.06, 0.36, 0.22],
    lat: -23.6509,
    lon: -70.3975,
    bioma: "atacama",
    descripcion: "Norte de Chile / Puna: hiperaridez, tormentas de polvo y anomalías térmicas.",
  },
  "11": {
    nombre: "Glaciares Patagónicos y Campos de Hielo",
    bbox: [0.20, 0.65, 0.38, 0.94],
    lat: -50.3379,
    lon: -72.2648,
    bioma: "glaciares",
    descripcion: "Campo de Hielo Patagónico Norte y Sur, Santa Cruz y Tierra del Fuego (retroceso nival).",
  },
};

const HORIZONTES_TEMPORALES = {
  "1": {
    codigo: "NOWCAST_6H",
    nombre: "Corto Plazo / Nowcasting (1 a 6 horas)",
    horas_proyeccion: [1, 3, 6],
    ventana_busqueda_horas: 3,
    dias_pronostico: 2,
    dias_pasados: 7,
    descripcion: "Cinemática nubosa inmediata (flujo óptico), rayos GLM, ráfagas y precipitación horaria.",
  },
  "2": {
    codigo: "SINOPTICO_72H",
    nombre: "Mediano Plazo / Sinóptico (24 a 72 horas)",
    horas_proyeccion: [6, 12, 24, 48, 72],
    ventana_busqueda_horas: 24,
    dias_pronostico: 4,
    dias_pasados: 14,
    descripcion: "Avance de frentes, presión barométrica, temperaturas, lluvias y calidad de aire a 72h.",
  },
  "3": {
    codigo: "EXTENDIDO_7D",
    nombre: "Pronóstico Extendido Semanal (7 días)",
    horas_proyeccion: [24, 72, 120, 168],
    ventana_busqueda_horas: 48,
    dias_pronostico: 7,
    dias_pasados: 30,
    descripcion: "Pronóstico meteorológico completo a 7 días + anomalía térmica y estado ambiental semanal.",
  },
  "4": {
    codigo: "CLIMATICO_AMBIENTAL_30D",
    nombre: "Diagnóstico Climático y Ambiental Integral (30 días + 7 días)",
    horas_proyeccion: [24, 72, 168],
    ventana_busqueda_horas: 72,
    dias_pronostico: 7,
    dias_pasados: 30,
    descripcion: "Balance hídrico (P - ET0), sequía, humedad de suelo, peligro de incendios, AQI, NDVI y criósfera.",
  },
};

const WMO_CODES = {
  0: "Cielo despejado",
  1: "Mayormente despejado",
  2: "Parcialmente nublado",
  3: "Cubierto / nublado",
  45: "Niebla",
  48: "Niebla con escarcha",
  51: "Llovizna débil",
  53: "Llovizna moderada",
  55: "Llovizna densa",
  56: "Llovizna helada débil",
  57: "Llovizna helada intensa",
  61: "Lluvia débil",
  63: "Lluvia moderada",
  65: "Lluvia fuerte",
  66: "Lluvia helada débil",
  67: "Lluvia helada fuerte",
  71: "Nevada débil",
  73: "Nevada moderada",
  75: "Nevada intensa",
  77: "Granizo fino / nieve granular",
  80: "Chaparrones débiles",
  81: "Chaparrones moderados",
  82: "Chaparrones violentos",
  85: "Chaparrones de nieve débiles",
  86: "Chaparrones de nieve intensos",
  95: "Tormenta eléctrica",
  96: "Tormenta con granizo leve",
  99: "Tormenta severa con granizo fuerte",
};

const DEFAULT_CONFIG = {
  regiones: REGIONES_INTERES,
  horizontes: HORIZONTES_TEMPORALES,
  productos_satelite: Object.keys(PRODUCTS_CATALOG)
    .sort()
    .map((clave) => ({
      clave,
      titulo: PRODUCTS_CATALOG[clave].titulo,
      cat: PRODUCTS_CATALOG[clave].cat,
      tag: PRODUCTS_CATALOG[clave].tag,
      url_proxy: `api/satelite/imagen/${clave}`,
      url_noaa: PRODUCTS_CATALOG[clave].url,
      url_noaa_med: PRODUCTS_CATALOG[clave].url.replace(`/${RESOLUTION}.jpg`, `/${ANALYSIS_RESOLUTION}.jpg`),
    })),
};

const state = {
  backendAvailable: false,
  config: DEFAULT_CONFIG,
  lastData: null,
  locationMode: "region", // "region" | "ciudad" | "coords"
  selectedCity: null,
  customCoords: null,
  isEphemeralGps: false,
  activeBand: "01_GeoColor",
  galleryCategory: "all",
  galleryRendered: false,
  activeTab: "tiempo",
  activeRunToken: 0,
  showGeo: true,
  compareEnabled: false,
  compareBand: "21_Band13_CleanIR",
  comparePct: 50,
  searchTimer: null,
  satAttemptStage: 0,
  heroSatAttemptStage: 0,
  clientObjectUrls: [],
  clientReportsHistory: [],
  timelapse: {
    playing: false,
    frames: [],
    idx: 0,
    timer: null,
    band: "GEOCOLOR",
  },
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmt(val, suffix = "", decimals = null) {
  if (val === null || val === undefined || Number.isNaN(val)) return "N/D";
  const num = decimals !== null && typeof val === "number" ? val.toFixed(decimals) : val;
  return `${num}${suffix}`;
}

function roundTo(val, decimals = 1) {
  const f = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * f) / f;
}

function riskBadgeClass(text = "") {
  const up = String(text).toUpperCase();
  if (up.includes("ALTO") || up.includes("SEVER") || up.includes("EXTREM") || up.includes("CRÍTIC") || up.includes("INSALUB")) {
    return "badge-danger";
  }
  if (up.includes("MODER") || up.includes("PRECAUC") || up.includes("DÉFICIT") || up.includes("ESTRÉS")) {
    return "badge-warn";
  }
  if (up.includes("ESTABLE") || up.includes("BUEN") || up.includes("NORMAL") || up.includes("FAVOR") || up.includes("BAJO")) {
    return "badge-ok";
  }
  return "badge-info";
}

function setStatus(message, isError = false, loading = true) {
  const bar = $("status-bar");
  const spinner = $("status-spinner");
  const text = $("status-text");
  if (!message) {
    bar.classList.remove("visible", "error");
    return;
  }
  text.textContent = message;
  spinner.style.display = loading ? "block" : "none";
  bar.classList.toggle("error", isError);
  bar.classList.add("visible");
}

function revocarObjectUrls() {
  state.clientObjectUrls.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignorar
    }
  });
  state.clientObjectUrls = [];
}

function crearBlobUrl(contenido, mimeType) {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: mimeType });
  const url = URL.createObjectURL(blob);
  state.clientObjectUrls.push(url);
  return { url, sizeKb: roundTo(blob.size / 1024, 1) };
}

/* ==========================================================================
   Inicialización, Detección Híbrida, URL State y Tema Visual
   ========================================================================== */
function initTheme() {
  const saved = localStorage.getItem("goes19_theme") || "light";
  applyTheme(saved);
  $("btn-theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem("goes19_theme", next);
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  $("btn-theme-toggle").textContent = theme === "dark" ? "Modo Día" : "Modo Oscuro";
}

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activarTab(btn.dataset.tab);
    });
  });
}

function activarTab(target) {
  state.activeTab = target;
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");
  buttons.forEach((b) => {
    const active = b.dataset.tab === target;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  panels.forEach((p) => p.classList.toggle("active", p.id === `panel-${target}`));
  if (target === "satelite") {
    if (!state.galleryRendered) {
      renderGaleria24Bandas();
      state.galleryRendered = true;
    }
    actualizarComparadorAB();
    renderGeoOverlay("sat-geo-svg", state.lastData);
  }
  if (target === "reportes") {
    cargarHistorialYReportes();
  }
  window.dispatchEvent(new CustomEvent("observatorio:tab", { detail: target }));
}

async function detectarBackend() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const resp = await fetch("api/config", { signal: ctrl.signal });
    if (!resp.ok) return null;
    const ct = resp.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return null;
    const data = await resp.json();
    if (data && data.regiones && data.horizontes && Array.isArray(data.productos_satelite)) {
      data.productos_satelite = data.productos_satelite.map((p) => ({
        ...p,
        cat: PRODUCTS_CATALOG[p.clave]?.cat || "ir",
        tag: PRODUCTS_CATALOG[p.clave]?.tag || "IR",
      }));
      return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function setLocationMode(mode) {
  state.locationMode = mode;
  document.querySelectorAll("#location-mode-tabs .mode-btn").forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  $("field-region")?.classList.toggle("active-field", mode === "region");
  $("field-ciudad")?.classList.toggle("active-field", mode === "ciudad");
  $("field-coords")?.classList.toggle("active-field", mode === "coords");
}

function actualizarSelectorRegionAuto(lat, lon, nombreLugar, isManual = false, manualRegionId = null) {
  const selReg = $("select-region");
  const badge = $("region-auto-badge");
  const ssaPill = $("ssa-coverage-pill");

  let optAuto = selReg.querySelector('option[value="auto"]');
  if (!optAuto) {
    optAuto = document.createElement("option");
    optAuto.value = "auto";
    selReg.appendChild(optAuto);
  }
  let optOutside = selReg.querySelector('option[value="outside"]');
  if (!optOutside) {
    optOutside = document.createElement("option");
    optOutside.value = "outside";
    selReg.appendChild(optOutside);
  }

  const labelCorto = nombreLugar ? String(nombreLugar).slice(0, 32) : `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  optAuto.textContent = `Auto: ROI centrado en ${labelCorto}`;
  optOutside.textContent = `Fuera de GOES-19 SSA (${labelCorto})`;

  const [, , dentroSsa] = latlonANormSsaRaw(lat, lon);
  if (ssaPill) {
    ssaPill.className = `badge ${dentroSsa ? "badge-info" : "badge-warn"}`;
    ssaPill.textContent = dentroSsa ? "Sector GOES-19 SSA activo" : "Fuera de Sector SSA (Solo Open-Meteo)";
  }

  if (isManual && manualRegionId && state.config.regiones[manualRegionId]) {
    optAuto.hidden = true;
    optOutside.hidden = true;
    selReg.value = manualRegionId;
    badge.className = "region-mode-pill manual";
    badge.textContent = "Selección manual";
    return;
  }

  const detectada = detectarRegionSsa(lat, lon);
  if (detectada === "outside") {
    optAuto.hidden = true;
    optOutside.hidden = false;
    selReg.value = "outside";
    badge.className = "region-mode-pill outside";
    badge.textContent = "Fuera de SSA";
  } else if (detectada === "auto") {
    optOutside.hidden = true;
    optAuto.hidden = false;
    selReg.value = "auto";
    badge.className = "region-mode-pill auto";
    badge.textContent = "Asignada automáticamente";
  } else {
    optAuto.hidden = true;
    optOutside.hidden = true;
    selReg.value = detectada;
    badge.className = "region-mode-pill auto";
    badge.textContent = "Asignada automáticamente";
  }
}

function aplicarParametrosUrl() {
  const params = new URLSearchParams(window.location.search);
  const hor = params.get("horizonte");
  if (hor && state.config.horizontes[hor]) {
    $("select-horizonte").value = hor;
  }
  const band = params.get("band");
  if (band && PRODUCTS_CATALOG[band]) {
    state.activeBand = band;
  }

  const latParam = parseFloat(params.get("lat"));
  const lonParam = parseFloat(params.get("lon"));
  const ciudadParam = params.get("ciudad");
  const regParam = params.get("region");
  const nombreParam = params.get("nombre");

  if (!Number.isNaN(latParam) && !Number.isNaN(lonParam)) {
    setLocationMode("coords");
    const label = nombreParam || `Punto (${latParam.toFixed(2)}, ${lonParam.toFixed(2)})`;
    $("input-lat").value = latParam.toFixed(2);
    $("input-lon").value = lonParam.toFixed(2);
    $("input-ciudad").value = nombreParam || "";
    state.selectedCity = null;
    state.customCoords = { lat: latParam, lon: lonParam, nombre: label };
    actualizarSelectorRegionAuto(latParam, lonParam, label, false);
  } else if (ciudadParam && ciudadParam.trim().length >= 2) {
    setLocationMode("ciudad");
    $("input-ciudad").value = ciudadParam.trim();
    state.selectedCity = ciudadParam.trim();
    state.customCoords = null;
  } else if (regParam && state.config.regiones[regParam]) {
    setLocationMode("region");
    const reg = state.config.regiones[regParam];
    $("input-lat").value = reg.lat.toFixed(2);
    $("input-lon").value = reg.lon.toFixed(2);
    actualizarSelectorRegionAuto(reg.lat, reg.lon, reg.nombre, true, regParam);
  } else {
    const reg = state.config.regiones["2"];
    setLocationMode("region");
    if (reg) {
      $("input-lat").value = reg.lat.toFixed(2);
      $("input-lon").value = reg.lon.toFixed(2);
      actualizarSelectorRegionAuto(reg.lat, reg.lon, reg.nombre, true, "2");
    }
  }
}

function construirUrlCompartible() {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("horizonte", $("select-horizonte").value || "4");
  url.searchParams.set("band", state.activeBand || "01_GeoColor");

  if (state.customCoords) {
    url.searchParams.set("lat", state.customCoords.lat.toFixed(4));
    url.searchParams.set("lon", state.customCoords.lon.toFixed(4));
    url.searchParams.set("nombre", state.customCoords.nombre);
  } else if (state.selectedCity) {
    url.searchParams.set("ciudad", state.selectedCity);
  } else {
    const rid = $("select-region").value;
    if (rid && rid !== "auto" && rid !== "outside") {
      url.searchParams.set("region", rid);
    }
  }
  return url.toString();
}

function actualizarUrlSilenciosa() {
  try {
    window.history.replaceState(null, "", construirUrlCompartible());
  } catch {
    // Ignorar en entornos restringidos
  }
}

async function initApp() {
  initTheme();
  initTabs();
  bindControls();
  bindUpdatesControls();
  registrarServiceWorker();

  const serverConfig = await detectarBackend();
  if (serverConfig) {
    state.backendAvailable = true;
    state.config = serverConfig;
  } else {
    state.backendAvailable = false;
    state.config = DEFAULT_CONFIG;
  }

  poblarSelectores(state.config);
  poblarSelectComparador(state.config);
  aplicarParametrosUrl();
  renderQuickLocations();
  cambiarBandaSatelital(state.activeBand);
  renderGeoOverlay("hero-sat-geo-svg", null);
  await ejecutarPrediccion();
}

function poblarSelectores(cfg) {
  const selReg = $("select-region");
  selReg.innerHTML = "";
  Object.entries(cfg.regiones).forEach(([id, info]) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = `${id}. ${info.nombre}`;
    if (id === "2") opt.selected = true;
    selReg.appendChild(opt);
  });

  const optAuto = document.createElement("option");
  optAuto.value = "auto";
  optAuto.hidden = true;
  optAuto.textContent = "Auto: ROI centrado";
  selReg.appendChild(optAuto);

  const optOut = document.createElement("option");
  optOut.value = "outside";
  optOut.hidden = true;
  optOut.textContent = "Fuera de GOES-19 SSA";
  selReg.appendChild(optOut);

  const selHor = $("select-horizonte");
  selHor.innerHTML = "";
  Object.entries(cfg.horizontes).forEach(([id, info]) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = info.nombre;
    if (id === "4") opt.selected = true;
    selHor.appendChild(opt);
  });

  const selBand = $("select-sat-band");
  selBand.innerHTML = "";
  cfg.productos_satelite.forEach((prod) => {
    const opt = document.createElement("option");
    opt.value = prod.clave;
    opt.textContent = prod.titulo;
    selBand.appendChild(opt);
  });
}

/* ==========================================================================
   Update 6: Ubicaciones Rápidas / Favoritos y Boletín Copiable
   ========================================================================== */
function leerFavoritos() {
  try {
    const raw = localStorage.getItem(LS_FAVS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function guardarFavoritos(favs) {
  try {
    localStorage.setItem(LS_FAVS_KEY, JSON.stringify(favs.slice(0, 8)));
  } catch {
    // Ignorar
  }
}

function renderQuickLocations() {
  const container = $("quick-locations");
  if (!container) return;
  const favs = leerFavoritos();

  const fixedHtml = DEFAULT_QUICK_CITIES.map(
    (c) =>
      `<button class="quick-chip" type="button" data-lat="${c.lat}" data-lon="${c.lon}" data-name="${escapeHtml(c.nombre)}">${escapeHtml(c.nombre)}</button>`
  ).join("");

  const favHtml = favs
    .map(
      (f, idx) =>
        `<span class="quick-chip" data-lat="${f.lat}" data-lon="${f.lon}" data-name="${escapeHtml(f.nombre)}">` +
        `<span>★ ${escapeHtml(f.nombre)}</span>` +
        `<span class="quick-chip-remove" data-fav-idx="${idx}" title="Quitar favorito">×</span>` +
        `</span>`
    )
    .join("");

  container.innerHTML = fixedHtml + favHtml;
}

function generarBoletinTexto(data) {
  if (!data) return "";
  const pt = data.prediccion_tiempo || {};
  const act = pt.actual || {};
  const res72 = pt.resumen_72h || {};
  const cl = data.estado_climatico || {};
  const amb = data.estado_ambiental || {};
  const aq = amb.calidad_aire || {};
  const inc = amb.riesgo_incendios || {};
  const sat = data.satelite_goes19 || {};
  const m = sat.metricas || {};
  const alertas = (pt.alertas || []).map((a) => `- [${a.severidad}] ${a.tipo}: ${a.detalle}`).join("\n");

  return [
    `OBSERVATORIO CLIMÁTICO Y AMBIENTAL GOES-19`,
    `Ubicación: ${data.region} (${data.coordenadas.lat.toFixed(2)}, ${data.coordenadas.lon.toFixed(2)})`,
    `Horizonte: ${data.horizonte?.nombre || "N/D"}`,
    `Tiempo actual: ${act.temp_c ?? "N/D"} °C (${act.condicion || "N/D"}), ST ${act.sensacion_c ?? "N/D"} °C, HR ${act.humedad_pct ?? "N/D"}%, Viento ${act.viento_kmh ?? "N/D"} km/h ${act.viento_dir_txt || ""}, Presión ${act.presion_hpa ?? "N/D"} hPa`,
    `Riesgo meteorológico: ${pt.indice_riesgo_meteorologico ?? "N/D"}/100 (${pt.nivel_riesgo_meteorologico || "N/D"}) · Lluvia 72h: ${res72.precipitacion_total_mm ?? "N/D"} mm (Prob. máx ${res72.prob_lluvia_max_pct ?? "N/D"}%)`,
    `Clima (30d): ${cl.estado_hidrico || "N/D"} · Saldo hídrico: ${cl.balance_hist_mm ?? "N/D"} mm · Anomalía térmica 7d: ${cl.anomalia_termica_fut_c ?? "N/D"} °C`,
    `Ambiente y Aire: ${amb.estado_ambiental || "N/D"} · US AQI ${aq.us_aqi_actual ?? "N/D"} (${aq.categoria_actual || "N/D"}) · Peligro incendios ${inc.indice ?? "N/D"}/100 (${inc.nivel || "N/D"})`,
    `Satélite GOES-19: Nubosidad ${m.cobertura_nubosa_pct ?? "N/D"}% · Topes fríos B13 ${m.topes_frios_b13_pct ?? "N/D"}% · Rayos GLM ${m.celdas_electricas ?? "N/D"} · Pseudo-NDVI ${m.pseudo_ndvi_medio ?? "N/D"}`,
    alertas ? `Alertas:\n${alertas}` : `Sin alertas severas activas en 72h.`,
    `Enlace: ${construirUrlCompartible()}`,
  ].join("\n");
}

/* ==========================================================================
   Eventos de Controles, Búsqueda, Click-to-Predict y Time-Lapse
   ========================================================================== */
function instalarClickEnMapa(stageEl, imgEl) {
  if (!stageEl || !imgEl) return;
  stageEl.addEventListener("click", (evt) => {
    if (evt.target.closest("button")) return;
    const rect = imgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const natW = imgEl.naturalWidth || 1800;
    const natH = imgEl.naturalHeight || 1080;
    const scale = Math.min(rect.width / natW, rect.height / natH);
    const drawnW = natW * scale;
    const drawnH = natH * scale;
    const offX = (rect.width - drawnW) / 2;
    const offY = (rect.height - drawnH) / 2;

    const relX = (evt.clientX - rect.left - offX) / drawnW;
    const relYFull = (evt.clientY - rect.top - offY) / drawnH;

    if (relX < 0 || relX > 1 || relYFull < 0 || relYFull > 0.962) {
      return;
    }

    const nx = relX;
    const ny = Math.min(1.0, relYFull / 0.962);
    const coords = normSsaALatlon(nx, ny);
    if (!coords) return;

    const [lat, lon] = coords;
    const label = `Mapa GOES-19 (${lat.toFixed(2)}, ${lon.toFixed(2)})`;
    setLocationMode("coords");
    $("input-ciudad").value = "";
    $("input-lat").value = lat.toFixed(2);
    $("input-lon").value = lon.toFixed(2);
    state.selectedCity = null;
    state.customCoords = { lat, lon, nombre: label };
    actualizarSelectorRegionAuto(lat, lon, label, false);
    ejecutarPrediccion();
  });
}

function bindControls() {
  $("btn-predecir").addEventListener("click", () => ejecutarPrediccion());

  // Selector de modo de ubicación (Update 1)
  document.querySelectorAll("#location-mode-tabs .mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode;
      setLocationMode(mode);
      if (mode === "ciudad") $("input-ciudad").focus();
      if (mode === "coords") $("input-lat").focus();
      if (mode === "region") $("select-region").focus();
    });
  });

  $("select-region").addEventListener("change", () => {
    const val = $("select-region").value;
    if (val === "auto" || val === "outside") return;
    setLocationMode("region");
    state.selectedCity = null;
    state.customCoords = null;
    $("input-ciudad").value = "";
    const reg = state.config?.regiones[val];
    if (reg) {
      $("input-lat").value = reg.lat.toFixed(2);
      $("input-lon").value = reg.lon.toFixed(2);
      actualizarSelectorRegionAuto(reg.lat, reg.lon, reg.nombre, true, val);
      actualizarRoiOverlay(reg.bbox, reg.nombre, latlonANormSsa(reg.lat, reg.lon), true);
    }
    ejecutarPrediccion();
  });

  $("select-horizonte").addEventListener("change", () => ejecutarPrediccion());

  $("btn-usar-coords").addEventListener("click", () => {
    const lat = parseFloat($("input-lat").value);
    const lon = parseFloat($("input-lon").value);
    if (Number.isNaN(lat) || Number.isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      setStatus("Ingresa una latitud (-90 a 90) y longitud (-180 a 180) válidas.", true, false);
      return;
    }
    setLocationMode("coords");
    state.selectedCity = null;
    state.isEphemeralGps = false;
    const label = `Punto (${lat.toFixed(2)}, ${lon.toFixed(2)})`;
    state.customCoords = { lat, lon, nombre: label };
    actualizarSelectorRegionAuto(lat, lon, label, false);
    ejecutarPrediccion();
  });

  // Geolocalización GPS privada del navegador (efímera: no se guarda ni almacena)
  $("btn-geo").addEventListener("click", () => {
    if (!navigator.geolocation) {
      setStatus("Tu navegador no admite geolocalización GPS.", true, false);
      return;
    }
    setStatus("Buscando tu ubicación actual (privada, no se guarda)...", false, true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = roundTo(pos.coords.latitude, 4);
        const lon = roundTo(pos.coords.longitude, 4);
        const label = "Tu ubicación actual (GPS privado)";
        setLocationMode("coords");
        $("input-ciudad").value = "";
        $("input-lat").value = lat.toFixed(2);
        $("input-lon").value = lon.toFixed(2);
        state.selectedCity = null;
        state.isEphemeralGps = true;
        state.customCoords = { lat, lon, nombre: label };
        actualizarSelectorRegionAuto(lat, lon, label, false);
        ejecutarPrediccion();
      },
      (err) => {
        setStatus(`No se pudo obtener el GPS: ${err.message}`, true, false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  });

  // Accesos rápidos y favoritos (Update 6)
  $("quick-locations").addEventListener("click", (e) => {
    const removeBtn = e.target.closest(".quick-chip-remove");
    if (removeBtn) {
      e.stopPropagation();
      const idx = Number(removeBtn.dataset.favIdx);
      const favs = leerFavoritos();
      favs.splice(idx, 1);
      guardarFavoritos(favs);
      renderQuickLocations();
      return;
    }
    const chip = e.target.closest(".quick-chip");
    if (!chip) return;
    const lat = parseFloat(chip.dataset.lat);
    const lon = parseFloat(chip.dataset.lon);
    const nombre = chip.dataset.name;
    setLocationMode("ciudad");
    $("input-ciudad").value = nombre;
    $("input-lat").value = lat.toFixed(2);
    $("input-lon").value = lon.toFixed(2);
    state.selectedCity = null;
    state.isEphemeralGps = false;
    state.customCoords = { lat, lon, nombre };
    actualizarSelectorRegionAuto(lat, lon, nombre, false);
    ejecutarPrediccion();
  });

  $("btn-save-fav").addEventListener("click", () => {
    const data = state.lastData;
    if (!data?.coordenadas) return;
    const nombre = data.region.split(",")[0].slice(0, 26);
    const favs = leerFavoritos().filter((f) => f.nombre !== nombre);
    favs.unshift({
      nombre,
      lat: data.coordenadas.lat,
      lon: data.coordenadas.lon,
    });
    guardarFavoritos(favs);
    renderQuickLocations();
    setStatus(`Ubicación "${nombre}" guardada en accesos rápidos.`, false, false);
    setTimeout(() => setStatus(null), 2600);
  });

  $("btn-share-url").addEventListener("click", async () => {
    const url = construirUrlCompartible();
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Enlace compartible copiado al portapapeles.", false, false);
    } catch {
      setStatus(`Enlace listo: ${url}`, false, false);
    }
    setTimeout(() => setStatus(null), 3000);
  });

  $("btn-copy-bulletin").addEventListener("click", async () => {
    const txt = generarBoletinTexto(state.lastData);
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      setStatus("Boletín meteorológico y ambiental copiado al portapapeles.", false, false);
    } catch {
      setStatus("No se pudo acceder al portapapeles del navegador.", true, false);
    }
    setTimeout(() => setStatus(null), 3000);
  });

  // Búsqueda de ciudades con debounce (backend o Open-Meteo Geocoding directo)
  const inputCiudad = $("input-ciudad");
  const resultsBox = $("search-results");

  inputCiudad.addEventListener("focus", () => setLocationMode("ciudad"));

  inputCiudad.addEventListener("input", () => {
    clearTimeout(state.searchTimer);
    const q = inputCiudad.value.trim();
    if (q.length < 2) {
      resultsBox.classList.remove("open");
      return;
    }
    state.searchTimer = setTimeout(async () => {
      try {
        let items = [];
        if (state.backendAvailable) {
          try {
            const res = await fetch(`api/buscar-ciudad?q=${encodeURIComponent(q)}`);
            if (res.ok) {
              const data = await res.json();
              items = data.resultados || [];
            } else {
              items = await buscarCiudadOpenMeteo(q, 6);
            }
          } catch {
            items = await buscarCiudadOpenMeteo(q, 6);
          }
        } else {
          items = await buscarCiudadOpenMeteo(q, 6);
        }
        renderSearchResults(items);
      } catch {
        resultsBox.classList.remove("open");
      }
    }, 260);
  });

  inputCiudad.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      resultsBox.classList.remove("open");
      const q = inputCiudad.value.trim();
      if (q.length >= 2) {
        setLocationMode("ciudad");
        state.selectedCity = q;
        state.customCoords = null;
        ejecutarPrediccion();
      }
    }
  });

  document.addEventListener("click", (e) => {
    if (!resultsBox.contains(e.target) && e.target !== inputCiudad) {
      resultsBox.classList.remove("open");
    }
  });

  // Controles del visor satelital GOES-19 (Portada + Tab Satélite)
  $("hero-sat-presets").addEventListener("click", (e) => {
    const chip = e.target.closest(".sat-chip");
    if (!chip) return;
    detenerTimeLapse();
    cambiarBandaSatelital(chip.dataset.band);
  });

  $("btn-goto-sat-tab").addEventListener("click", () => {
    activarTab("satelite");
    $("panel-satelite").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  $("sat-presets").addEventListener("click", (e) => {
    const chip = e.target.closest(".sat-chip");
    if (!chip) return;
    detenerTimeLapse();
    cambiarBandaSatelital(chip.dataset.band);
  });

  $("select-sat-band").addEventListener("change", (e) => {
    detenerTimeLapse();
    cambiarBandaSatelital(e.target.value);
  });

  $("chk-show-roi").addEventListener("change", (e) => {
    const visible = e.target.checked ? "block" : "none";
    $("sat-roi-box").style.display = visible;
    $("hero-sat-roi-box").style.display = visible;
    if (state.lastData?.coordenadas?.punto_ssa && state.lastData?.coordenadas?.dentro_ssa !== false) {
      $("sat-point-dot").style.display = visible;
      $("hero-sat-point-dot").style.display = visible;
    }
  });

  $("btn-sat-retry").addEventListener("click", () => {
    cambiarBandaSatelital(state.activeBand, true);
  });

  const satImg = $("sat-live-img");
  satImg.addEventListener("load", () => {
    const stage = $("sat-stage");
    stage.classList.remove("loading", "error");
  });
  satImg.addEventListener("error", () => {
    const prod = state.config?.productos_satelite?.find((p) => p.clave === state.activeBand);
    const cacheBust = Math.floor(Date.now() / 120000);
    if (state.satAttemptStage === 0 && prod?.url_noaa) {
      state.satAttemptStage = 1;
      satImg.crossOrigin = "anonymous";
      satImg.src = `${prod.url_noaa}?t=${cacheBust}`;
      return;
    }
    if (state.satAttemptStage <= 1 && prod?.url_noaa_med) {
      state.satAttemptStage = 2;
      satImg.crossOrigin = "anonymous";
      satImg.src = `${prod.url_noaa_med}?t=${cacheBust}`;
      return;
    }
    if (state.satAttemptStage <= 2 && prod?.url_noaa) {
      state.satAttemptStage = 3;
      satImg.removeAttribute("crossorigin");
      satImg.src = `${prod.url_noaa}?t=${cacheBust}`;
      return;
    }
    const stage = $("sat-stage");
    stage.classList.remove("loading");
    stage.classList.add("error");
    $("sat-loading-spinner").style.display = "none";
    $("sat-loading-text").textContent = `No se pudo cargar la banda ${state.activeBand} desde NOAA STAR.`;
    $("btn-sat-retry").style.display = "inline-flex";
  });

  const heroSatImg = $("hero-sat-img");
  heroSatImg.addEventListener("load", () => {
    const stage = $("hero-sat-stage");
    stage.classList.remove("loading", "error");
  });
  heroSatImg.addEventListener("error", () => {
    const prod = state.config?.productos_satelite?.find((p) => p.clave === state.activeBand);
    const cacheBust = Math.floor(Date.now() / 120000);
    if (state.heroSatAttemptStage === 0 && prod?.url_noaa) {
      state.heroSatAttemptStage = 1;
      heroSatImg.src = `${prod.url_noaa}?t=${cacheBust}`;
      return;
    }
    if (state.heroSatAttemptStage <= 1 && prod?.url_noaa_med) {
      state.heroSatAttemptStage = 2;
      heroSatImg.src = `${prod.url_noaa_med}?t=${cacheBust}`;
      return;
    }
    if (state.heroSatAttemptStage <= 2 && prod?.url_noaa) {
      state.heroSatAttemptStage = 3;
      heroSatImg.removeAttribute("crossorigin");
      heroSatImg.src = `${prod.url_noaa}?t=${cacheBust}`;
      return;
    }
    $("hero-sat-stage").classList.remove("loading");
  });

  instalarClickEnMapa($("hero-sat-stage"), heroSatImg);
  instalarClickEnMapa($("sat-stage"), satImg);

  // Galería 24 Bandas (Update 3)
  $("sat-gallery-filters").addEventListener("click", (e) => {
    const chip = e.target.closest(".sat-chip");
    if (!chip) return;
    state.galleryCategory = chip.dataset.cat;
    document.querySelectorAll("#sat-gallery-filters .sat-chip").forEach((c) => c.classList.toggle("active", c.dataset.cat === state.galleryCategory));
    renderGaleria24Bandas();
  });

  $("chk-gallery-crop-roi").addEventListener("change", () => {
    renderGaleria24Bandas();
  });

  $("sat-live-gallery").addEventListener("click", (e) => {
    const card = e.target.closest(".sat-gallery-card");
    if (!card) return;
    detenerTimeLapse();
    cambiarBandaSatelital(card.dataset.band);
    $("sat-stage").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // Time-Lapse (Update 4)
  $("btn-timelapse-toggle").addEventListener("click", () => {
    if (state.timelapse.playing) {
      pausarTimeLapse();
    } else {
      iniciarTimeLapse();
    }
  });

  $("btn-timelapse-live").addEventListener("click", () => {
    detenerTimeLapse();
    cambiarBandaSatelital(state.activeBand, true);
  });

  $("select-timelapse-band").addEventListener("change", () => {
    if (state.timelapse.frames.length || state.timelapse.playing) {
      detenerTimeLapse();
      iniciarTimeLapse();
    }
  });

  $("timelapse-slider").addEventListener("input", (e) => {
    const idx = Number(e.target.value);
    if (state.timelapse.frames[idx]) {
      pausarTimeLapse();
      state.timelapse.idx = idx;
      mostrarFrameTimeLapse(idx);
    }
  });

  $("btn-run-full-sat").addEventListener("click", () => {
    $("chk-satelite").checked = true;
    ejecutarPrediccion();
  });

  $("btn-refresh-history").addEventListener("click", () => cargarHistorialYReportes());
}

function renderSearchResults(items) {
  const box = $("search-results");
  if (!items.length) {
    box.classList.remove("open");
    return;
  }
  box.innerHTML = items
    .map((c, idx) => {
      const admin = c.admin1 ? `, ${escapeHtml(c.admin1)}` : "";
      const pais = c.pais ? ` (${escapeHtml(c.pais)})` : "";
      return `
        <button class="search-item" type="button" data-idx="${idx}">
          <span>${escapeHtml(c.nombre)}${admin}${pais}</span>
          <span class="search-coords mono">${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}</span>
        </button>`;
    })
    .join("");
  box.classList.add("open");

  box.querySelectorAll(".search-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = items[Number(btn.dataset.idx)];
      const label = c.pais ? `${c.nombre} (${c.pais})` : c.nombre;
      setLocationMode("ciudad");
      $("input-ciudad").value = label;
      $("input-lat").value = c.lat.toFixed(2);
      $("input-lon").value = c.lon.toFixed(2);
      state.selectedCity = null;
      state.customCoords = { lat: c.lat, lon: c.lon, nombre: label };
      actualizarSelectorRegionAuto(c.lat, c.lon, label, false);
      box.classList.remove("open");
      ejecutarPrediccion();
    });
  });
}

/* ==========================================================================
   Orquestación de Predicción (Servidor FastAPI o Motor Híbrido en Navegador)
   ========================================================================== */
async function ejecutarPrediccion() {
  const incluirSat = $("chk-satelite").checked;
  const modoDemo = $("chk-demo").checked;
  const horizonteId = $("select-horizonte").value || "4";

  const payload = {
    horizonte_id: horizonteId,
    incluir_satelite: incluirSat,
    modo_demo: modoDemo,
    generar_archivos: true,
  };

  if (state.customCoords) {
    payload.lat = state.customCoords.lat;
    payload.lon = state.customCoords.lon;
    payload.nombre = state.customCoords.nombre;
  } else if (state.selectedCity) {
    payload.ciudad = state.selectedCity;
  } else {
    const rid = $("select-region").value;
    payload.region_id = rid && rid !== "auto" && rid !== "outside" ? rid : "2";
  }

  $("btn-predecir").disabled = true;
  $("btn-run-full-sat").disabled = true;
  setStatus("Iniciando motor de predicción...", false, true);

  const runToken = ++state.activeRunToken;
  try {
    let resultado;
    if (state.backendAvailable) {
      resultado = await ejecutarPrediccionServidor(payload, (pct, msg) => {
        if (runToken === state.activeRunToken) {
          setStatus(`[${pct}%] ${msg}`, false, true);
        }
      });
    } else {
      resultado = await ejecutarPrediccionCliente(
        payload,
        (pct, msg) => {
          if (runToken === state.activeRunToken) {
            setStatus(`[${pct}%] ${msg}`, false, true);
          }
        },
        {
          twoPhase: true,
          runToken,
          onPhase2Complete: (resultadoCompleto) => {
            if (runToken !== state.activeRunToken || !resultadoCompleto) return;
            state.lastData = resultadoCompleto;
            guardarCacheOffline(resultadoCompleto);
            renderAll(resultadoCompleto);
            renderUpdatesVisuales(resultadoCompleto);
            if (!state.galleryRendered && state.activeTab === "satelite") {
              renderGaleria24Bandas();
              state.galleryRendered = true;
            }
            setStatus(null);
          },
          onPhase2Error: () => {
            if (runToken !== state.activeRunToken) return;
            setStatus(
              "Telemetría NWP activa. NOAA GOES-19 en vivo visible; análisis multiespectral completo omitido por latencia.",
              false,
              false
            );
          },
        }
      );
    }

    if (runToken !== state.activeRunToken) return;

    state.lastData = resultado;
    const isManual = !state.customCoords && !state.selectedCity;
    actualizarSelectorRegionAuto(
      resultado.coordenadas.lat,
      resultado.coordenadas.lon,
      resultado.region,
      isManual,
      isManual ? $("select-region").value : null
    );
    if (!state.isEphemeralGps) {
      actualizarUrlSilenciosa();
      guardarCacheOffline(resultado);
    }
    renderAll(resultado);
    renderUpdatesVisuales(resultado);

    if (resultado && resultado._fase2Pendiente) {
      setStatus("Datos principales listos. Sincronizando imágenes satelitales GOES-19 en segundo plano...", false, true);
    } else {
      setStatus(null);
    }
  } catch (err) {
    if (runToken !== state.activeRunToken) return;
    const cachedOffline = cargarCacheOffline();
    if (cachedOffline) {
      state.lastData = cachedOffline;
      renderAll(cachedOffline);
      renderUpdatesVisuales(cachedOffline);
      setStatus(
        `Sin conexión (${err.message}). Mostrando última predicción guardada (${cachedOffline.region || "caché local"}).`,
        true,
        false
      );
    } else {
      setStatus(`Error al ejecutar la predicción: ${err.message}`, true, false);
    }
  } finally {
    if (runToken === state.activeRunToken) {
      $("btn-predecir").disabled = false;
      $("btn-run-full-sat").disabled = false;
    }
  }
}

async function ejecutarPrediccionServidor(payload, onProgress) {
  const startResp = await fetch("api/predecir-async", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!startResp.ok) {
    const errText = await startResp.text();
    let msg = `Error HTTP ${startResp.status}`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed.detail) msg = parsed.detail;
    } catch {
      if (errText) msg = errText.slice(0, 140);
    }
    throw new Error(msg);
  }

  const { job_id: jobId } = await startResp.json();
  let intentos = 0;

  while (intentos < 180) {
    intentos += 1;
    await new Promise((resolve) => setTimeout(resolve, 550));
    const pollResp = await fetch(`api/trabajo/${encodeURIComponent(jobId)}`);
    if (!pollResp.ok) {
      if (pollResp.status === 502 || pollResp.status === 503 || pollResp.status === 504) {
        continue;
      }
      throw new Error(`Error al consultar el estado del trabajo (HTTP ${pollResp.status})`);
    }

    const job = await pollResp.json();
    if (job.estado === "running") {
      onProgress(job.progreso, job.mensaje);
    } else if (job.estado === "done" && job.resultado) {
      return job.resultado;
    } else if (job.estado === "error") {
      throw new Error(job.error || "Error interno en el motor de predicción.");
    }
  }

  throw new Error("Tiempo de espera agotado al esperar el análisis.");
}

/* ==========================================================================
   Proyección Geoestacionaria Directa / Inversa y Detección de Región GOES-19
   ========================================================================== */
function describirCodigoWmo(codigo) {
  if (codigo === null || codigo === undefined) return "Sin dato";
  return WMO_CODES[Number(codigo)] || `Condición WMO ${codigo}`;
}

function latlonANormSsaRaw(lat, lon) {
  const rEq = 6378137.0;
  const rPol = 6356752.31414;
  const hSat = 42164160.0;
  const e2 = (rEq ** 2 - rPol ** 2) / (rEq ** 2);

  const phi = (lat * Math.PI) / 180.0;
  const lam = (lon * Math.PI) / 180.0;
  const lam0 = (SSA_GEOS_BOUNDS.lon0_deg * Math.PI) / 180.0;

  const phiC = Math.atan((rPol ** 2 / rEq ** 2) * Math.tan(phi));
  const rC = rPol / Math.sqrt(1.0 - e2 * Math.cos(phiC) ** 2);
  const sx = hSat - rC * Math.cos(phiC) * Math.cos(lam - lam0);
  const sy = -rC * Math.cos(phiC) * Math.sin(lam - lam0);
  const sz = rC * Math.sin(phiC);

  const visibleDisco = hSat * (hSat - sx) - sy ** 2 - ((rEq ** 2) / (rPol ** 2)) * sz ** 2 > 0 && sx > 0;
  const gx = Math.asin(-sy / Math.sqrt(sx ** 2 + sy ** 2 + sz ** 2));
  const gy = Math.atan2(sz, sx);

  const nx = (gx - SSA_GEOS_BOUNDS.gx_min) / (SSA_GEOS_BOUNDS.gx_max - SSA_GEOS_BOUNDS.gx_min);
  const nyFull = (SSA_GEOS_BOUNDS.gy_top - gy) / (SSA_GEOS_BOUNDS.gy_top - SSA_GEOS_BOUNDS.gy_bot);
  const ny = nyFull / 0.962;

  const dentroSsa = visibleDisco && nx >= 0.0 && nx <= 1.0 && ny >= 0.0 && ny <= 1.0;
  return [roundTo(nx, 4), roundTo(ny, 4), dentroSsa];
}

function latlonANormSsa(lat, lon) {
  const [nx, ny] = latlonANormSsaRaw(lat, lon);
  return [roundTo(Math.max(0.0, Math.min(1.0, nx)), 4), roundTo(Math.max(0.0, Math.min(1.0, ny)), 4)];
}

function normSsaALatlon(nx, ny) {
  const rEq = 6378137.0;
  const rPol = 6356752.31414;
  const hSat = 42164160.0;

  const nxC = Math.max(0.0, Math.min(1.0, Number(nx)));
  const nyC = Math.max(0.0, Math.min(1.0, Number(ny)));
  const nyFull = nyC * 0.962;

  const gx = SSA_GEOS_BOUNDS.gx_min + nxC * (SSA_GEOS_BOUNDS.gx_max - SSA_GEOS_BOUNDS.gx_min);
  const gy = SSA_GEOS_BOUNDS.gy_top - nyFull * (SSA_GEOS_BOUNDS.gy_top - SSA_GEOS_BOUNDS.gy_bot);

  const ux = Math.cos(gx) * Math.cos(gy);
  const uy = -Math.sin(gx);
  const uz = Math.cos(gx) * Math.sin(gy);

  const a = ux ** 2 + uy ** 2 + ((rEq ** 2) / (rPol ** 2)) * (uz ** 2);
  const b = -2.0 * hSat * ux;
  const c = hSat ** 2 - rEq ** 2;
  const disc = b ** 2 - 4.0 * a * c;
  if (disc < 0) return null;

  const rDist = (-b - Math.sqrt(disc)) / (2.0 * a);
  const x = hSat - rDist * ux;
  const y = -rDist * uy;
  const z = rDist * uz;

  const lam0 = (SSA_GEOS_BOUNDS.lon0_deg * Math.PI) / 180.0;
  const lonRad = lam0 + Math.atan2(y, x);
  const latRad = Math.atan(((rEq ** 2) / (rPol ** 2)) * (z / Math.sqrt(x ** 2 + y ** 2)));
  return [roundTo((latRad * 180.0) / Math.PI, 4), roundTo((lonRad * 180.0) / Math.PI, 4)];
}

function detectarRegionSsa(lat, lon, maxDistDeg = 6.2) {
  const [, , dentroSsa] = latlonANormSsaRaw(lat, lon);
  if (!dentroSsa) return "outside";

  const candidatas = [];
  Object.entries(state.config?.regiones || REGIONES_INTERES).forEach(([rid, info]) => {
    if (rid === "1") return;
    const dist = Math.hypot(lat - info.lat, lon - info.lon);
    if (dist <= maxDistDeg) {
      candidatas.push({ dist, rid });
    }
  });

  if (candidatas.length) {
    candidatas.sort((a, b) => a.dist - b.dist);
    return candidatas[0].rid;
  }
  return "auto";
}

function latlonABboxSsa(lat, lon, radioNorm = 0.065) {
  let [cx, cy] = latlonANormSsa(lat, lon);
  cx = Math.max(radioNorm, Math.min(1.0 - radioNorm, cx));
  cy = Math.max(radioNorm, Math.min(1.0 - radioNorm, cy));
  const x1 = roundTo(Math.max(0.0, cx - radioNorm), 3);
  const y1 = roundTo(Math.max(0.0, cy - radioNorm), 3);
  const x2 = roundTo(Math.min(1.0, cx + radioNorm), 3);
  const y2 = roundTo(Math.min(1.0, cy + radioNorm), 3);
  return [x1, y1, x2, y2];
}

function calcularElevacionSolar(lat, lon, dtUtc = new Date()) {
  const startOfYear = Date.UTC(dtUtc.getUTCFullYear(), 0, 0);
  const diaAnio = Math.floor((dtUtc.getTime() - startOfYear) / 86400000);
  const horaUtc = dtUtc.getUTCHours() + dtUtc.getUTCMinutes() / 60.0 + dtUtc.getUTCSeconds() / 3600.0;

  const decl = ((23.44 * Math.PI) / 180.0) * Math.sin((((360.0 / 365.0) * (diaAnio - 81)) * Math.PI) / 180.0);
  const horaSolar = horaUtc + lon / 15.0;
  const anguloHorario = ((15.0 * (horaSolar - 12.0)) * Math.PI) / 180.0;
  const latRad = (lat * Math.PI) / 180.0;

  const sinElev = Math.max(
    -1.0,
    Math.min(1.0, Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(anguloHorario))
  );
  return roundTo((Math.asin(sinElev) * 180.0) / Math.PI, 2);
}

/* ==========================================================================
   Motor Científico en Navegador (Open-Meteo + GOES-19)
   ========================================================================== */
async function fetchJsonWithTimeout(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function buscarCiudadOpenMeteo(nombre, limite = 6) {
  const params = new URLSearchParams({
    name: nombre,
    count: String(limite),
    language: "es",
    format: "json",
  });
  const data = await fetchJsonWithTimeout(`${OPEN_METEO_GEOCODING_URL}?${params.toString()}`, 12000);
  if (!data || !Array.isArray(data.results)) return [];
  return data.results.map((item) => ({
    nombre: item.name || nombre,
    admin1: item.admin1 || "",
    pais: item.country || "",
    lat: Number(item.latitude),
    lon: Number(item.longitude),
    elevacion: item.elevation ?? null,
    zona_horaria: item.timezone || "auto",
  }));
}

async function obtenerPronosticoMeteorologicoCliente(lat, lon, diasFuturo = 7, diasPasados = 30) {
  const params = new URLSearchParams({
    latitude: String(roundTo(lat, 4)),
    longitude: String(roundTo(lon, 4)),
    timezone: "auto",
    forecast_days: String(Math.max(1, Math.min(16, Math.trunc(diasFuturo)))),
    past_days: String(Math.max(1, Math.min(92, Math.trunc(diasPasados)))),
    current: [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "is_day",
      "precipitation",
      "rain",
      "weather_code",
      "cloud_cover",
      "pressure_msl",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m",
    ].join(","),
    hourly: [
      "temperature_2m",
      "relative_humidity_2m",
      "dew_point_2m",
      "apparent_temperature",
      "precipitation_probability",
      "precipitation",
      "weather_code",
      "pressure_msl",
      "cloud_cover",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m",
      "cape",
      "uv_index",
      "vapour_pressure_deficit",
      "soil_moisture_0_to_7cm",
      "et0_fao_evapotranspiration",
    ].join(","),
    daily: [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "apparent_temperature_max",
      "apparent_temperature_min",
      "precipitation_sum",
      "precipitation_probability_max",
      "wind_speed_10m_max",
      "wind_gusts_10m_max",
      "uv_index_max",
      "et0_fao_evapotranspiration",
      "sunshine_duration",
    ].join(","),
  });
  const data = await fetchJsonWithTimeout(`${OPEN_METEO_FORECAST_URL}?${params.toString()}`, 18000);
  if (!data) return null;
  data._fuente = "OPEN_METEO_NWP";
  return data;
}

async function obtenerCalidadAireCliente(lat, lon, diasFuturo = 5) {
  const params = new URLSearchParams({
    latitude: String(roundTo(lat, 4)),
    longitude: String(roundTo(lon, 4)),
    timezone: "auto",
    forecast_days: String(Math.max(1, Math.min(5, Math.trunc(diasFuturo)))),
    current: [
      "european_aqi",
      "us_aqi",
      "pm10",
      "pm2_5",
      "carbon_monoxide",
      "nitrogen_dioxide",
      "sulphur_dioxide",
      "ozone",
      "dust",
      "aerosol_optical_depth",
      "uv_index",
    ].join(","),
    hourly: [
      "european_aqi",
      "us_aqi",
      "pm10",
      "pm2_5",
      "ozone",
      "nitrogen_dioxide",
      "sulphur_dioxide",
      "carbon_monoxide",
      "dust",
      "aerosol_optical_depth",
    ].join(","),
  });
  const data = await fetchJsonWithTimeout(`${OPEN_METEO_AIR_QUALITY_URL}?${params.toString()}`, 15000);
  if (!data) return null;
  data._fuente = "OPEN_METEO_CAMS";
  return data;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatUtcHourly(d) {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:00`;
}

function formatUtcDate(d) {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function generarDatosDemoCliente(lat = -34.6037, lon = -58.3816, diasFuturo = 7, diasPasados = 30) {
  const ahoraMs = Date.now();
  const ahora = new Date(Math.floor(ahoraMs / 3600000) * 3600000);
  const inicioHist = new Date(ahora.getTime() - diasPasados * 86400000);
  const totalDias = diasPasados + diasFuturo;
  const totalHoras = totalDias * 24;

  const hourlyTime = [];
  const tempH = [], rhH = [], dewH = [], appH = [];
  const pprobH = [], precH = [], wcodeH = [], presH = [];
  const cloudH = [], wspdH = [], wdirH = [], wgustH = [];
  const capeH = [], uvH = [], vpdH = [], soilH = [], et0H = [];

  for (let i = 0; i < totalHoras; i++) {
    const t = new Date(inicioHist.getTime() + i * 3600000);
    hourlyTime.push(formatUtcHourly(t));
    const cicloDiurno = Math.sin(((t.getUTCHours() - 9) * Math.PI) / 12.0);
    const ondaSinoptica = Math.sin(i / 48.0);
    const horasDesdeAhora = (t.getTime() - ahora.getTime()) / 3600000.0;
    const frente = Math.exp(-((horasDesdeAhora - 24.0) ** 2) / 140.0);

    const temp = roundTo(21.5 + 5.2 * cicloDiurno + 2.5 * ondaSinoptica - 4.5 * Math.max(0.0, (horasDesdeAhora - 28) / 48.0), 1);
    const rh = Math.trunc(Math.max(25, Math.min(98, 58 - 18 * cicloDiurno + 30 * frente)));
    const dew = roundTo(temp - (100 - rh) / 5.0, 1);
    const app = roundTo(temp + (temp > 20 ? 0.04 * (rh - 50) : -0.8), 1);
    const pres = roundTo(1015.5 - 7.5 * frente + 3.0 * ondaSinoptica, 1);
    const cloud = Math.trunc(Math.max(5, Math.min(100, 28 + 68 * frente + 15 * ondaSinoptica)));
    const pprob = Math.trunc(Math.max(0, Math.min(95, Math.round(85 * frente + 10 * Math.max(0.0, ondaSinoptica)))));
    const prec = frente > 0.35 ? roundTo(5.8 * frente, 2) : i % 97 === 0 ? 0.4 : 0.0;
    const wspd = roundTo(14.0 + 26.0 * frente + 4.0 * Math.abs(cicloDiurno), 1);
    const wgust = roundTo(wspd * 1.48, 1);
    const wdir = Math.trunc((45 + 165 * frente + i * 3) % 360);
    const cape = roundTo(Math.max(0.0, 1450.0 * frente + 120.0 * Math.max(0.0, cicloDiurno)), 1);
    const uv = roundTo(Math.max(0.0, 8.2 * Math.max(0.0, cicloDiurno) * (1.0 - 0.65 * (cloud / 100.0))), 1);
    const vpd = roundTo(Math.max(0.15, (1.0 - rh / 100.0) * 2.4), 2);
    const soil = roundTo(Math.max(0.12, Math.min(0.42, 0.24 + 0.05 * frente)), 3);
    const et0 = roundTo(Math.max(0.0, 0.42 * Math.max(0.0, cicloDiurno)), 2);

    let wc = 0;
    if (prec >= 3.0 && cape >= 700) wc = 95;
    else if (prec >= 2.0) wc = 63;
    else if (prec > 0.2) wc = 61;
    else if (cloud >= 80) wc = 3;
    else if (cloud >= 45) wc = 2;
    else wc = cloud >= 20 ? 1 : 0;

    tempH.push(temp);
    rhH.push(rh);
    dewH.push(dew);
    appH.push(app);
    pprobH.push(pprob);
    precH.push(prec);
    wcodeH.push(wc);
    presH.push(pres);
    cloudH.push(cloud);
    wspdH.push(wspd);
    wdirH.push(wdir);
    wgustH.push(wgust);
    capeH.push(cape);
    uvH.push(uv);
    vpdH.push(vpd);
    soilH.push(soil);
    et0H.push(et0);
  }

  const dailyTime = [], dWc = [], dTmax = [], dTmin = [], dAmax = [], dAmin = [];
  const dPsum = [], dPprob = [], dWmax = [], dGmax = [], dUv = [], dEt0 = [], dSun = [];

  for (let d = 0; d < totalDias; d++) {
    const s = d * 24;
    const e = (d + 1) * 24;
    dailyTime.push(formatUtcDate(new Date(inicioHist.getTime() + d * 86400000)));
    dTmax.push(Math.max(...tempH.slice(s, e)));
    dTmin.push(Math.min(...tempH.slice(s, e)));
    dAmax.push(Math.max(...appH.slice(s, e)));
    dAmin.push(Math.min(...appH.slice(s, e)));
    dPsum.push(roundTo(precH.slice(s, e).reduce((a, b) => a + b, 0), 1));
    dPprob.push(Math.max(...pprobH.slice(s, e)));
    dWmax.push(Math.max(...wspdH.slice(s, e)));
    dGmax.push(Math.max(...wgustH.slice(s, e)));
    dUv.push(Math.max(...uvH.slice(s, e)));
    dEt0.push(roundTo(et0H.slice(s, e).reduce((a, b) => a + b, 0), 2));
    const avgCloud = cloudH.slice(s, e).reduce((a, b) => a + b, 0) / 24.0;
    dSun.push(Math.round(Math.max(2.0, 11.5 * (1.0 - avgCloud / 140.0)) * 3600.0));
    dWc.push(Math.max(...wcodeH.slice(s, e)));
  }

  const idxNow = diasPasados * 24;
  const meteoDemo = {
    _fuente: "MODO_DEMO_OFFLINE",
    latitude: lat,
    longitude: lon,
    timezone: "UTC",
    current: {
      time: hourlyTime[idxNow],
      temperature_2m: tempH[idxNow],
      relative_humidity_2m: rhH[idxNow],
      apparent_temperature: appH[idxNow],
      is_day: 1,
      precipitation: precH[idxNow],
      rain: precH[idxNow],
      weather_code: wcodeH[idxNow],
      cloud_cover: cloudH[idxNow],
      pressure_msl: presH[idxNow],
      wind_speed_10m: wspdH[idxNow],
      wind_direction_10m: wdirH[idxNow],
      wind_gusts_10m: wgustH[idxNow],
    },
    hourly: {
      time: hourlyTime,
      temperature_2m: tempH,
      relative_humidity_2m: rhH,
      dew_point_2m: dewH,
      apparent_temperature: appH,
      precipitation_probability: pprobH,
      precipitation: precH,
      weather_code: wcodeH,
      pressure_msl: presH,
      cloud_cover: cloudH,
      wind_speed_10m: wspdH,
      wind_direction_10m: wdirH,
      wind_gusts_10m: wgustH,
      cape: capeH,
      uv_index: uvH,
      vapour_pressure_deficit: vpdH,
      soil_moisture_0_to_7cm: soilH,
      et0_fao_evapotranspiration: et0H,
    },
    daily: {
      time: dailyTime,
      weather_code: dWc,
      temperature_2m_max: dTmax,
      temperature_2m_min: dTmin,
      apparent_temperature_max: dAmax,
      apparent_temperature_min: dAmin,
      precipitation_sum: dPsum,
      precipitation_probability_max: dPprob,
      wind_speed_10m_max: dWmax,
      wind_gusts_10m_max: dGmax,
      uv_index_max: dUv,
      et0_fao_evapotranspiration: dEt0,
      sunshine_duration: dSun,
    },
  };

  const aqHoras = 120;
  const aqTime = [], aqiUs = [], aqiEu = [], pm25 = [], pm10 = [], o3 = [], no2 = [], so2 = [], co = [], dust = [], aod = [];
  for (let i = 0; i < aqHoras; i++) {
    const t = new Date(ahora.getTime() + i * 3600000);
    aqTime.push(formatUtcHourly(t));
    const pico = Math.exp(-((i - 14.0) ** 2) / 180.0);
    pm25.push(roundTo(9.5 + 14.0 * pico, 1));
    pm10.push(roundTo(18.0 + 24.0 * pico, 1));
    aqiUs.push(Math.min(180, Math.round(32 + 46 * pico)));
    aqiEu.push(Math.min(100, Math.round(24 + 34 * pico)));
    o3.push(roundTo(52.0 + 28.0 * Math.sin(i / 6.0), 1));
    no2.push(roundTo(12.0 + 10.0 * pico, 1));
    so2.push(roundTo(3.2 + 2.5 * pico, 1));
    co.push(roundTo(210.0 + 85.0 * pico, 1));
    dust.push(roundTo(8.0 + 18.0 * pico, 1));
    aod.push(roundTo(0.14 + 0.19 * pico, 2));
  }

  const aireDemo = {
    _fuente: "MODO_DEMO_OFFLINE",
    current: {
      time: aqTime[0],
      us_aqi: aqiUs[0],
      european_aqi: aqiEu[0],
      pm2_5: pm25[0],
      pm10: pm10[0],
      ozone: o3[0],
      nitrogen_dioxide: no2[0],
      sulphur_dioxide: so2[0],
      carbon_monoxide: co[0],
      dust: dust[0],
      aerosol_optical_depth: aod[0],
      uv_index: uvH[idxNow],
    },
    hourly: {
      time: aqTime,
      us_aqi: aqiUs,
      european_aqi: aqiEu,
      pm2_5: pm25,
      pm10: pm10,
      ozone: o3,
      nitrogen_dioxide: no2,
      sulphur_dioxide: so2,
      carbon_monoxide: co,
      dust: dust,
      aerosol_optical_depth: aod,
    },
  };

  const satDemo = {
    elevacion_solar_deg: 42.5,
    iluminacion_diurna: true,
    productos_disponibles: 0,
    cobertura_nubosa_pct: 46.2,
    area_rayos_pct: 0.08,
    celdas_electricas: 2,
    aire_seco_pct: 14.5,
    aire_humedo_pct: 31.8,
    conveccion_sandwich_pct: 3.4,
    densidad_vientos_altura_pct: 1.2,
    focos_calor_pct: 0.01,
    nucleos_calor: 1,
    polvo_ceniza_pct: 1.4,
    humedad_altura_b08_pct: 28.0,
    topes_frios_b13_pct: 7.6,
    topes_extremos_b13_pct: 1.4,
    pseudo_ndvi_medio: 0.214,
    vegetacion_vigorosa_pct: 52.3,
    suelo_arido_estres_pct: 18.4,
    indice_monocultivo_pct: 38.5,
    pluma_humo_aerosol_pct: 1.8,
    nube_toxica_pirocumulo_pct: 0.0,
    nieve_hielo_pct: 0.0,
    intrusion_ozono_pct: 6.2,
    nubes_precipitantes_b11_pct: 12.5,
    saturacion_columna_wv_pct: 38.4,
  };

  return { meteoRaw: meteoDemo, aireRaw: aireDemo, metricasSat: satDemo };
}

/* ==========================================================================
   Descarga y Análisis Multiespectral GOES-19 en Cliente (HTML5 Canvas)
   ========================================================================== */
function cargarImagenCors(url, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(img);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = url;
  });
}

function extraerRoiDesdeImagen(img, bboxNorm) {
  const fullW = img.naturalWidth || img.width;
  const fullHNoBanner = Math.max(1, Math.floor((img.naturalHeight || img.height) * 0.962));

  const x1 = Math.max(0, Math.min(fullW - 1, Math.floor(bboxNorm[0] * fullW)));
  const y1 = Math.max(0, Math.min(fullHNoBanner - 1, Math.floor(bboxNorm[1] * fullHNoBanner)));
  const x2 = Math.max(x1 + 1, Math.min(fullW, Math.floor(bboxNorm[2] * fullW)));
  const y2 = Math.max(y1 + 1, Math.min(fullHNoBanner, Math.floor(bboxNorm[3] * fullHNoBanner)));

  const w = x2 - x1;
  const h = y2 - y1;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, x1, y1, w, h, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return {
    data: imageData.data,
    width: w,
    height: h,
    coords: [x1, y1, x2, y2],
    fullWidth: fullW,
    fullHeight: fullHNoBanner,
  };
}

async function descargarTodosLosProductosCliente(bboxNorm, onProgress) {
  const claves = Object.keys(PRODUCTS_CATALOG).sort();
  const fullImages = {};
  const roiImages = {};
  let bboxPixeles = [0, 0, 100, 100];
  let completados = 0;

  const concurrencia = 6;
  const cola = [...claves];

  async function worker() {
    while (cola.length > 0) {
      const clave = cola.shift();
      const urlHd = PRODUCTS_CATALOG[clave].url;
      const urlMed = urlHd.replace(`/${RESOLUTION}.jpg`, `/${ANALYSIS_RESOLUTION}.jpg`);
      let img = await cargarImagenCors(urlMed, 10000);
      if (!img) {
        img = await cargarImagenCors(urlHd, 10000);
      }
      if (img) {
        fullImages[clave] = img;
        const roi = extraerRoiDesdeImagen(img, bboxNorm);
        roiImages[clave] = roi;
        if (clave === "01_GeoColor") {
          bboxPixeles = roi.coords;
        }
      }
      completados += 1;
      if (onProgress) {
        onProgress(42 + Math.round((completados / claves.length) * 20), `Descargando bandas GOES-19 (${completados}/${claves.length})...`);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrencia }, () => worker()));
  return { fullImages, roiImages, bboxPixeles };
}

function rgbPxAHsvCv(r, g, b) {
  const rf = r / 255.0;
  const gf = g / 255.0;
  const bf = b / 255.0;
  const cmax = Math.max(rf, gf, bf);
  const cmin = Math.min(rf, gf, bf);
  const delta = cmax - cmin;

  let hDeg = 0.0;
  if (delta > 1e-5) {
    if (cmax === rf) hDeg = 60.0 * ((((gf - bf) / delta) % 6 + 6) % 6);
    else if (cmax === gf) hDeg = 60.0 * ((bf - rf) / delta + 2.0);
    else hDeg = 60.0 * ((rf - gf) / delta + 4.0);
  }
  const hCv = Math.floor(hDeg / 2.0);
  const sCv = cmax > 1e-5 ? Math.floor((delta / cmax) * 255.0) : 0;
  const vCv = Math.floor(cmax * 255.0);
  return [hCv, sCv, vCv];
}

function contarNucleosConectados(mask, width, height, minPixeles = 12) {
  const filas = Math.ceil(height / 2);
  const cols = Math.ceil(width / 2);
  const binSub = new Uint8Array(filas * cols);
  const visitado = new Uint8Array(filas * cols);

  for (let y = 0, sy = 0; y < height; y += 2, sy++) {
    for (let x = 0, sx = 0; x < width; x += 2, sx++) {
      if (mask[y * width + x]) {
        binSub[sy * cols + sx] = 1;
      }
    }
  }

  let nucleos = 0;
  const minSub = Math.max(2, Math.floor(minPixeles / 4));
  for (let sy = 0; sy < filas; sy++) {
    for (let sx = 0; sx < cols; sx++) {
      const idx = sy * cols + sx;
      if (!binSub[idx] || visitado[idx]) continue;
      const cola = [idx];
      visitado[idx] = 1;
      let tamano = 0;
      while (cola.length > 0) {
        const cur = cola.pop();
        tamano += 1;
        const cy = Math.floor(cur / cols);
        const cx = cur % cols;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ny = cy + dy;
            const nx = cx + dx;
            if (ny >= 0 && ny < filas && nx >= 0 && nx < cols) {
              const nIdx = ny * cols + nx;
              if (binSub[nIdx] && !visitado[nIdx]) {
                visitado[nIdx] = 1;
                cola.push(nIdx);
              }
            }
          }
        }
      }
      if (tamano >= minSub) nucleos += 1;
    }
  }
  return nucleos;
}

function ptpPx(data, o) {
  const r = data[o];
  const g = data[o + 1];
  const b = data[o + 2];
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function meanPx(data, o) {
  return (data[o] + data[o + 1] + data[o + 2]) / 3.0;
}

function analizarMultiespectralCliente(roiImages, lat = -34.6, lon = -58.4, dtUtc = new Date()) {
  const elevSolar = calcularElevacionSolar(lat, lon, dtUtc);
  const esDia = elevSolar >= 8.0;
  const claves = Object.keys(roiImages);

  const metricas = {
    elevacion_solar_deg: elevSolar,
    iluminacion_diurna: esDia,
    productos_disponibles: claves.length,
  };

  if (!claves.length) return metricas;

  if (roiImages["01_GeoColor"]) {
    const { data, width, height } = roiImages["01_GeoColor"];
    const total = width * height;
    const umbralNube = esDia ? 155.0 : 115.0;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      if (lum > umbralNube) cnt++;
    }
    metricas.cobertura_nubosa_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["02_GLM_Lightning"]) {
    const { data, width, height } = roiImages["02_GLM_Lightning"];
    const total = width * height;
    const mask = new Uint8Array(total);
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 165 && v > 175 && (h <= 32 || h >= 138)) {
        mask[i] = 1;
        cnt++;
      }
    }
    metricas.area_rayos_pct = roundTo((cnt / total) * 100, 3);
    metricas.celdas_electricas = contarNucleosConectados(mask, width, height, 10);
  }

  if (roiImages["03_AirMass"]) {
    const { data, width, height } = roiImages["03_AirMass"];
    const total = width * height;
    let seco = 0;
    let humedo = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 125 && v > 95 && (h <= 14 || h >= 165)) seco++;
      if (s > 95 && v > 95 && h >= 38 && h <= 85) humedo++;
    }
    metricas.aire_seco_pct = roundTo((seco / total) * 100, 2);
    metricas.aire_humedo_pct = roundTo((humedo / total) * 100, 2);
  }

  if (roiImages["04_Sandwich"]) {
    const { data, width, height } = roiImages["04_Sandwich"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 140 && v > 140 && (h <= 25 || h >= 135)) cnt++;
    }
    metricas.conveccion_sandwich_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["05_GLM_Energy"]) {
    const { data, width, height } = roiImages["05_GLM_Energy"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 155 && v > 165 && (h <= 38 || h >= 135)) cnt++;
    }
    metricas.energia_rayos_glm_pct = roundTo((cnt / total) * 100, 3);
  }

  if (roiImages["07_FireTemp"]) {
    const { data, width, height } = roiImages["07_FireTemp"];
    const total = width * height;
    const mask = new Uint8Array(total);
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      if (data[o] > 210 && data[o + 1] > 110 && data[o + 2] < 90) {
        mask[i] = 1;
        cnt++;
      }
    }
    metricas.focos_calor_pct = roundTo((cnt / total) * 100, 3);
    metricas.nucleos_calor = contarNucleosConectados(mask, width, height, 6);
  }

  if (roiImages["08_Dust"]) {
    const { data, width, height } = roiImages["08_Dust"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 140 && v > 130 && h >= 135 && h <= 168) cnt++;
    }
    metricas.polvo_ceniza_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["16_Band08_UpperWV"]) {
    const { data, width, height } = roiImages["16_Band08_UpperWV"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 100 && v > 110 && h >= 75 && h <= 145) cnt++;
    }
    metricas.humedad_altura_b08_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["21_Band13_CleanIR"]) {
    const { data, width, height } = roiImages["21_Band13_CleanIR"];
    const total = width * height;
    let frios = 0;
    let ext = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 110 && v > 90 && h >= 85 && h <= 165) frios++;
      if (s > 130 && v > 120 && (h >= 125 || h <= 15)) ext++;
    }
    metricas.topes_frios_b13_pct = roundTo((frios / total) * 100, 2);
    metricas.topes_extremos_b13_pct = roundTo((ext / total) * 100, 2);
  }

  if (roiImages["11_Band03_Veggie"] && roiImages["10_Band02_Red"]) {
    if (esDia) {
      const b03 = roiImages["11_Band03_Veggie"];
      const b02 = roiImages["10_Band02_Red"];
      const total = Math.min(b03.width * b03.height, b02.width * b02.height);
      const ndviVals = [];
      let vig = 0;
      let estres = 0;
      for (let i = 0; i < total; i++) {
        const o = i * 4;
        if (ptpPx(b02.data, o) < 25 && ptpPx(b03.data, o) < 25) {
          const red = meanPx(b02.data, o);
          const nir = meanPx(b03.data, o);
          if (red < 155 && nir > 35) {
            const val = (nir - red) / (nir + red + 1e-5);
            ndviVals.push(val);
            if (val > 0.22) vig++;
            if (val < 0.05) estres++;
          }
        }
      }
      if (ndviVals.length > 0) {
        const sum = ndviVals.reduce((a, b) => a + b, 0);
        const mean = Math.max(-1.0, Math.min(1.0, sum / ndviVals.length));
        const variance = ndviVals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / ndviVals.length;
        const stdNdvi = Math.sqrt(variance);
        metricas.pseudo_ndvi_medio = roundTo(mean, 3);
        metricas.vegetacion_vigorosa_pct = roundTo((vig / ndviVals.length) * 100, 2);
        metricas.suelo_arido_estres_pct = roundTo((estres / ndviVals.length) * 100, 2);
        metricas.indice_monocultivo_pct =
          mean > 0.14 && stdNdvi < 0.095
            ? roundTo(Math.min(100.0, (0.12 - stdNdvi) * 900.0), 1)
            : roundTo(Math.max(0.0, (0.14 - stdNdvi) * 350.0), 1);
      } else {
        metricas.pseudo_ndvi_medio = null;
        metricas.vegetacion_vigorosa_pct = 0.0;
        metricas.suelo_arido_estres_pct = 0.0;
        metricas.indice_monocultivo_pct = null;
      }
    } else {
      metricas.pseudo_ndvi_medio = null;
      metricas.vegetacion_vigorosa_pct = null;
      metricas.suelo_arido_estres_pct = null;
      metricas.indice_monocultivo_pct = null;
    }
  }

  if (roiImages["09_Band01_Blue"] && roiImages["10_Band02_Red"]) {
    if (esDia) {
      const b01 = roiImages["09_Band01_Blue"];
      const b02 = roiImages["10_Band02_Red"];
      const b07 = roiImages["15_Band07_ShortwaveIR"];
      const total = Math.min(b01.width * b01.height, b02.width * b02.height);
      let humoCnt = 0;
      let toxCnt = 0;
      for (let i = 0; i < total; i++) {
        const o = i * 4;
        if (ptpPx(b01.data, o) < 25 && ptpPx(b02.data, o) < 25) {
          const blue = meanPx(b01.data, o);
          const red = meanPx(b02.data, o);
          if (blue > red + 14.0 && blue > 65.0 && blue < 195.0) {
            humoCnt++;
            if (b07 && i < b07.width * b07.height) {
              if (meanPx(b07.data, o) > 135.0) toxCnt++;
            } else {
              toxCnt++;
            }
          }
        }
      }
      metricas.pluma_humo_aerosol_pct = roundTo((humoCnt / total) * 100, 2);
      metricas.nube_toxica_pirocumulo_pct = roundTo((toxCnt / total) * 100, 2);
    } else {
      metricas.pluma_humo_aerosol_pct = 0.0;
      metricas.nube_toxica_pirocumulo_pct = 0.0;
    }
  }

  if (roiImages["13_Band05_SnowIce"] && roiImages["10_Band02_Red"]) {
    if (esDia) {
      const b05 = roiImages["13_Band05_SnowIce"];
      const b02 = roiImages["10_Band02_Red"];
      const total = Math.min(b05.width * b05.height, b02.width * b02.height);
      let cnt = 0;
      for (let i = 0; i < total; i++) {
        const o = i * 4;
        if (ptpPx(b05.data, o) < 25 && ptpPx(b02.data, o) < 25) {
          if (meanPx(b02.data, o) > 140.0 && meanPx(b05.data, o) < 75.0) cnt++;
        }
      }
      metricas.nieve_hielo_pct = roundTo((cnt / total) * 100, 2);
    } else {
      metricas.nieve_hielo_pct = null;
    }
  }

  if (roiImages["20_Band12_Ozone"]) {
    const { data, width, height } = roiImages["20_Band12_Ozone"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 100 && h >= 95 && h <= 155) cnt++;
    }
    metricas.intrusion_ozono_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["19_Band11_CloudPhase"]) {
    const { data, width, height } = roiImages["19_Band11_CloudPhase"];
    const total = width * height;
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [h, s, v] = rgbPxAHsvCv(data[o], data[o + 1], data[o + 2]);
      if (s > 105 && v > 100 && h >= 80 && h <= 165) cnt++;
    }
    metricas.nubes_precipitantes_b11_pct = roundTo((cnt / total) * 100, 2);
  }

  if (roiImages["17_Band09_MidWV"] && roiImages["18_Band10_LowWV"]) {
    const b09 = roiImages["17_Band09_MidWV"];
    const b10 = roiImages["18_Band10_LowWV"];
    const total = Math.min(b09.width * b09.height, b10.width * b10.height);
    let cnt = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const [, s9, v9] = rgbPxAHsvCv(b09.data[o], b09.data[o + 1], b09.data[o + 2]);
      const [, s10, v10] = rgbPxAHsvCv(b10.data[o], b10.data[o + 1], b10.data[o + 2]);
      if (s9 > 95 && v9 > 105 && s10 > 95 && v10 > 105) cnt++;
    }
    metricas.saturacion_columna_wv_pct = roundTo((cnt / total) * 100, 2);
  }

  return metricas;
}

function parseNoaaTimestamp(tsStr) {
  const year = Number(tsStr.slice(0, 4));
  const doy = Number(tsStr.slice(4, 7));
  const hour = Number(tsStr.slice(7, 9));
  const min = Number(tsStr.slice(9, 11));
  if ([year, doy, hour, min].some(Number.isNaN)) return null;
  const ms = Date.UTC(year, 0, 1, hour, min, 0) + (doy - 1) * 86400000;
  return new Date(ms);
}

async function listarTimestampsNoaa(bandCode = "13") {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const resp = await fetch(`${BASE_NOAA_URL}/${bandCode}/`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const html = await resp.text();
    const regex = new RegExp(`(\\d{11})_GOES19-ABI-ssa-${bandCode}-${ANALYSIS_RESOLUTION}\\.jpg`, "g");
    const found = new Set();
    let m;
    while ((m = regex.exec(html)) !== null) {
      found.add(m[1]);
    }
    return [...found].sort();
  } catch {
    return [];
  }
}

async function rastrearArchivoHistoricoNoaaCliente(ventanaHoras, bboxNorm, lat = -34.6, lon = -58.4) {
  try {
    const timestamps = await listarTimestampsNoaa("13");
    if (!timestamps.length) return [];

    const limiteMs = Date.now() - ventanaHoras * 3600000;
    const candidatos = [];
    timestamps.forEach((ts) => {
      const dt = parseNoaaTimestamp(ts);
      if (dt && dt.getTime() >= limiteMs) {
        candidatos.push({ ts, dt });
      }
    });
    if (candidatos.length < 2) return [];

    const numMuestras = Math.min(4, candidatos.length);
    const seleccionadosIdx = new Set();
    for (let k = 0; k < numMuestras; k++) {
      const idx = numMuestras === 1 ? 0 : Math.floor((k * (candidatos.length - 2)) / Math.max(1, numMuestras - 1));
      seleccionadosIdx.add(idx);
    }
    const seleccionados = [...seleccionadosIdx].sort((a, b) => a - b).map((i) => candidatos[i]);

    const muestras = await Promise.all(
      seleccionados.map(async ({ ts, dt }) => {
        const esDia = calcularElevacionSolar(lat, lon, dt) >= 8.0;
        const urls = {
          b13: `${BASE_NOAA_URL}/13/${ts}_GOES19-ABI-ssa-13-${ANALYSIS_RESOLUTION}.jpg`,
          geo: `${BASE_NOAA_URL}/GEOCOLOR/${ts}_GOES19-ABI-ssa-GEOCOLOR-${ANALYSIS_RESOLUTION}.jpg`,
        };
        if (esDia) {
          urls.b02 = `${BASE_NOAA_URL}/02/${ts}_GOES19-ABI-ssa-02-${ANALYSIS_RESOLUTION}.jpg`;
          urls.b03 = `${BASE_NOAA_URL}/03/${ts}_GOES19-ABI-ssa-03-${ANALYSIS_RESOLUTION}.jpg`;
          urls.b05 = `${BASE_NOAA_URL}/05/${ts}_GOES19-ABI-ssa-05-${ANALYSIS_RESOLUTION}.jpg`;
        }

        const imgs = {};
        await Promise.all(
          Object.entries(urls).map(async ([k, u]) => {
            imgs[k] = await cargarImagenCors(u, 6000);
          })
        );

        if (!imgs.b13) return null;
        const roiB13 = extraerRoiDesdeImagen(imgs.b13, bboxNorm);
        let topesFrios = 0.0;
        let topesExtremos = 0.0;
        const totB13 = roiB13.width * roiB13.height;
        for (let i = 0; i < totB13; i++) {
          const o = i * 4;
          const [h, s, v] = rgbPxAHsvCv(roiB13.data[o], roiB13.data[o + 1], roiB13.data[o + 2]);
          if (s > 110 && v > 90 && h >= 85 && h <= 165) topesFrios++;
          if (s > 130 && v > 120 && (h >= 125 || h <= 15)) topesExtremos++;
        }
        topesFrios = (topesFrios / totB13) * 100;
        topesExtremos = (topesExtremos / totB13) * 100;

        let nubosidad = 0.0;
        if (imgs.geo) {
          const roiGeo = extraerRoiDesdeImagen(imgs.geo, bboxNorm);
          const totG = roiGeo.width * roiGeo.height;
          const umb = esDia ? 155.0 : 115.0;
          let cntG = 0;
          for (let i = 0; i < totG; i++) {
            const o = i * 4;
            const lum = 0.299 * roiGeo.data[o] + 0.587 * roiGeo.data[o + 1] + 0.114 * roiGeo.data[o + 2];
            if (lum > umb) cntG++;
          }
          nubosidad = (cntG / totG) * 100;
        }

        let ndviHist = null;
        if (esDia && imgs.b02 && imgs.b03) {
          const rB02 = extraerRoiDesdeImagen(imgs.b02, bboxNorm);
          const rB03 = extraerRoiDesdeImagen(imgs.b03, bboxNorm);
          const tot = Math.min(rB02.width * rB02.height, rB03.width * rB03.height);
          let sumNdvi = 0;
          let cntNdvi = 0;
          for (let i = 0; i < tot; i++) {
            const o = i * 4;
            if (ptpPx(rB02.data, o) < 25 && ptpPx(rB03.data, o) < 25) {
              const red = meanPx(rB02.data, o);
              const nir = meanPx(rB03.data, o);
              if (red < 155 && nir > 35) {
                sumNdvi += (nir - red) / (nir + red + 1e-5);
                cntNdvi++;
              }
            }
          }
          if (cntNdvi > 0) {
            ndviHist = roundTo(Math.max(-1.0, Math.min(1.0, sumNdvi / cntNdvi)), 3);
          }
        }

        let nieveHist = null;
        if (esDia && imgs.b02 && imgs.b05) {
          const rB02 = extraerRoiDesdeImagen(imgs.b02, bboxNorm);
          const rB05 = extraerRoiDesdeImagen(imgs.b05, bboxNorm);
          const tot = Math.min(rB02.width * rB02.height, rB05.width * rB05.height);
          let cntN = 0;
          for (let i = 0; i < tot; i++) {
            const o = i * 4;
            if (ptpPx(rB02.data, o) < 25 && ptpPx(rB05.data, o) < 25) {
              if (meanPx(rB02.data, o) > 140.0 && meanPx(rB05.data, o) < 75.0) cntN++;
            }
          }
          nieveHist = roundTo((cntN / tot) * 100, 2);
        }

        const indiceEst = Math.min(100.0, roundTo(topesExtremos * 3.2 + topesFrios * 0.8 + nubosidad * 0.25, 1));
        return {
          timestamp: dt.toISOString(),
          origen: "NOAA_ARCHIVE",
          indice_severidad: indiceEst,
          metricas: {
            cobertura_nubosa_pct: roundTo(nubosidad, 2),
            topes_frios_b13_pct: roundTo(topesFrios, 2),
            topes_extremos_b13_pct: roundTo(topesExtremos, 2),
            pseudo_ndvi_medio: ndviHist,
            nieve_hielo_pct: nieveHist,
            celdas_electricas: 0,
          },
        };
      })
    );

    return muestras.filter(Boolean).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  } catch {
    return [];
  }
}

/* ==========================================================================
   Update 4: Reproductor Time-Lapse Histórico NOAA STAR
   ========================================================================== */
async function iniciarTimeLapse() {
  const bandCode = $("select-timelapse-band").value || "GEOCOLOR";
  const btn = $("btn-timelapse-toggle");
  const liveBtn = $("btn-timelapse-live");
  const slider = $("timelapse-slider");
  const label = $("timelapse-frame-label");

  btn.disabled = true;
  label.textContent = "Cargando archivo histórico NOAA...";

  const timestamps = await listarTimestampsNoaa(bandCode);
  btn.disabled = false;

  if (!timestamps.length) {
    label.textContent = "Archivo NOAA no disponible temporalmente";
    return;
  }

  const ultimos = timestamps.slice(-10);
  const frames = ultimos.map((ts) => {
    const dt = parseNoaaTimestamp(ts);
    return {
      ts,
      label: dt ? dt.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ts,
      url: `${BASE_NOAA_URL}/${bandCode}/${ts}_GOES19-ABI-ssa-${bandCode}-${ANALYSIS_RESOLUTION}.jpg`,
    };
  });

  // Precargar en paralelo para reproducción fluida
  frames.forEach((f) => {
    const im = new Image();
    im.src = f.url;
  });

  state.timelapse.band = bandCode;
  state.timelapse.frames = frames;
  state.timelapse.idx = 0;
  state.timelapse.playing = true;

  slider.disabled = false;
  slider.max = String(frames.length - 1);
  slider.value = "0";
  liveBtn.style.display = "inline-flex";
  btn.textContent = "⏸ Pausar Time-Lapse";

  mostrarFrameTimeLapse(0);
  clearInterval(state.timelapse.timer);
  state.timelapse.timer = setInterval(() => {
    if (!state.timelapse.playing || !state.timelapse.frames.length) return;
    state.timelapse.idx = (state.timelapse.idx + 1) % state.timelapse.frames.length;
    mostrarFrameTimeLapse(state.timelapse.idx);
  }, 650);
}

function mostrarFrameTimeLapse(idx) {
  const f = state.timelapse.frames[idx];
  if (!f) return;
  const img = $("sat-live-img");
  img.removeAttribute("crossorigin");
  img.src = f.url;
  $("timelapse-slider").value = String(idx);
  $("timelapse-frame-label").textContent = `Time-Lapse ${state.timelapse.band} · ${idx + 1}/${state.timelapse.frames.length} · ${f.label}`;
}

function pausarTimeLapse() {
  state.timelapse.playing = false;
  clearInterval(state.timelapse.timer);
  state.timelapse.timer = null;
  if ($("btn-timelapse-toggle")) {
    $("btn-timelapse-toggle").textContent = "▶ Reanudar Time-Lapse";
  }
}

function detenerTimeLapse() {
  state.timelapse.playing = false;
  clearInterval(state.timelapse.timer);
  state.timelapse.timer = null;
  state.timelapse.frames = [];
  if ($("btn-timelapse-toggle")) $("btn-timelapse-toggle").textContent = "▶ Reproducir Time-Lapse NOAA";
  if ($("btn-timelapse-live")) $("btn-timelapse-live").style.display = "none";
  if ($("timelapse-slider")) {
    $("timelapse-slider").disabled = true;
    $("timelapse-slider").value = "0";
  }
  if ($("timelapse-frame-label")) $("timelapse-frame-label").textContent = "Modo en vivo";
}

function reducirGrayFrame(roiB13) {
  const w = Math.floor(roiB13.width / 4);
  const h = Math.floor(roiB13.height / 4);
  const arr = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * 4 * roiB13.width + x * 4) * 4;
      arr.push(Math.round((roiB13.data[o] + roiB13.data[o + 1] + roiB13.data[o + 2]) / 3));
    }
  }
  return { w, h, arr };
}

function estimarVectorDesplazamientoCliente(prevFrame, currFrame) {
  if (!prevFrame || !currFrame || prevFrame.w !== currFrame.w || prevFrame.h !== currFrame.h) {
    return [0.0, 0.0, "Sin referencia espacial compatible"];
  }
  const { w, h } = prevFrame;
  if (h < 20 || w < 20) return [0.0, 0.0, "Recorte demasiado pequeño"];

  const margen = 6;
  let mejorError = Infinity;
  let mejorDx = 0;
  let mejorDy = 0;
  const tplH = h - 2 * margen;
  const tplW = w - 2 * margen;
  const count = tplH * tplW;

  for (let dy = -margen; dy <= margen; dy++) {
    for (let dx = -margen; dx <= margen; dx++) {
      let sumAbs = 0;
      for (let py = 0; py < tplH; py++) {
        const row1 = (margen + py) * w + margen;
        const row2 = (margen + py + dy) * w + (margen + dx);
        for (let px = 0; px < tplW; px++) {
          sumAbs += Math.abs(prevFrame.arr[row1 + px] - currFrame.arr[row2 + px]);
        }
      }
      const err = sumAbs / count;
      if (err < mejorError) {
        mejorError = err;
        mejorDx = dx * 4;
        mejorDy = dy * 4;
      }
    }
  }

  if (Math.abs(mejorDx) < 2 && Math.abs(mejorDy) < 2) {
    return [mejorDx, mejorDy, "Cuasi-estacionario"];
  }
  const ang = (((Math.atan2(-mejorDy, mejorDx) * 180.0) / Math.PI) % 360 + 360) % 360;
  const sectores = ["Este (E)", "Noreste (NE)", "Norte (N)", "Noroeste (NO)", "Oeste (O)", "Suroeste (SO)", "Sur (S)", "Sureste (SE)"];
  const direccion = `Avance hacia el ${sectores[Math.floor((ang + 22.5) / 45) % 8]}`;
  return [mejorDx, mejorDy, direccion];
}

/* ==========================================================================
   Motor Integrado de Predicción en Cliente (Tiempo, Clima, Ambiente y Auditoría)
   ========================================================================== */
function valorSeguro(seq, idx, def = null) {
  if (!Array.isArray(seq) || idx < 0 || idx >= seq.length) return def;
  const val = seq[idx];
  return val === null || val === undefined ? def : val;
}

function mediaSegura(vals) {
  const limpios = vals.filter((v) => v !== null && v !== undefined).map(Number);
  if (!limpios.length) return null;
  return roundTo(limpios.reduce((a, b) => a + b, 0) / limpios.length, 2);
}

function sumaSegura(vals) {
  const limpios = vals.filter((v) => v !== null && v !== undefined).map(Number);
  return roundTo(limpios.reduce((a, b) => a + b, 0), 2);
}

function direccionVientoTexto(grados) {
  if (grados === null || grados === undefined) return "N/D";
  const sectores = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  return sectores[Math.floor((Number(grados) + 22.5) / 45) % 8];
}

function encontrarIndiceActualHorario(tiemposHorarios, tiempoActual) {
  if (!Array.isArray(tiemposHorarios) || !tiemposHorarios.length) return 0;
  if (tiempoActual) {
    const pref = String(tiempoActual).slice(0, 13);
    const idx = tiemposHorarios.findIndex((t) => String(t).startsWith(pref));
    if (idx >= 0) return idx;
  }
  const ahoraIso = new Date().toISOString().slice(0, 13);
  const idxUtc = tiemposHorarios.findIndex((t) => String(t).startsWith(ahoraIso));
  if (idxUtc >= 0) return idxUtc;
  return Math.max(0, tiemposHorarios.length - 24);
}

function clasificarAqiUs(aqi) {
  if (aqi === null || aqi === undefined) return ["SIN DATO", "Sin datos numéricos de calidad de aire."];
  const v = Number(aqi);
  if (v <= 50) return ["BUENA", "Aire limpio; apto para toda actividad al aire libre."];
  if (v <= 100) return ["MODERADA", "Calidad aceptable; personas muy sensibles pueden notar leve molestia."];
  if (v <= 150) return ["DAÑINA PARA GRUPOS SENSIBLES", "Reducir esfuerzo prolongado al aire libre en niños, mayores y asmáticos."];
  if (v <= 200) return ["INSALUBRE", "Evitar ejercicio intenso al aire libre; posible humo, polvo o smog elevado."];
  if (v <= 300) return ["MUY INSALUBRE", "Alerta sanitaria ambiental: permanecer en interiores y ventilar con filtrado."];
  return ["PELIGROSA", "Emergencia de calidad del aire: exposición peligrosa para toda la población."];
}

function valorarSituacionSatelitalCliente(m) {
  let score = 0.0;
  const factores = [];

  const celdas = m.celdas_electricas || 0;
  const areaRayos = m.area_rayos_pct || 0.0;
  if (celdas > 0 || areaRayos > 0.01) {
    score += Math.min(35.0, celdas * 3.0 + areaRayos * 15.0);
    factores.push(`Actividad eléctrica GLM: ${celdas} celda(s) (${areaRayos}% del área).`);
  }

  const topesExt = m.topes_extremos_b13_pct || 0.0;
  const topesFrios = m.topes_frios_b13_pct || 0.0;
  if (topesExt > 0.2 || topesFrios > 2.0) {
    score += Math.min(25.0, topesExt * 2.5 + topesFrios * 0.4);
    factores.push(`Desarrollo vertical profundo (B13): ${topesExt}% muy fríos / ${topesFrios}% fríos.`);
  }

  const convSand = m.conveccion_sandwich_pct || 0.0;
  if (convSand > 0.5) {
    score += Math.min(15.0, convSand * 1.5);
    factores.push(`Textura convectiva severa en Sandwich RGB (${convSand}%).`);
  }

  const seco = m.aire_seco_pct || 0.0;
  const humedo = m.aire_humedo_pct || 0.0;
  if (seco > 5.0 && humedo > 5.0) {
    score += Math.min(15.0, Math.min(seco, humedo) * 0.6);
    factores.push(`Gradiente baroclínico: aire seco (${seco}%) frente a aire húmedo (${humedo}%).`);
  }

  const nubes = m.cobertura_nubosa_pct || 0.0;
  if (nubes > 10.0) {
    score += Math.min(10.0, nubes * 0.12);
  }

  score = roundTo(Math.min(100.0, score), 1);
  let nivel = "ESTABLE / DESPEJADO";
  let resumen = "Condiciones satelitales estables sin convección profunda.";
  if (score >= 65) {
    nivel = "ALTO / SEVERO";
    resumen = "Tormentas severas organizadas con convección profunda y actividad eléctrica.";
  } else if (score >= 35) {
    nivel = "MODERADO / PRECAUCIÓN";
    resumen = "Inestabilidad significativa con núcleos convectivos y contraste de masas.";
  } else if (score >= 15) {
    nivel = "BAJO / INESTABLE";
    resumen = "Nubosidad variable con focos aislados de inestabilidad.";
  }

  if (!factores.length) {
    factores.push("Sin señales satelitales de convección severa, rayos ni choque frontal intenso.");
  }

  return {
    indice_severidad: score,
    nivel_alerta: nivel,
    resumen_ejecutivo: resumen,
    factores,
  };
}

function predecirTiempoCliente(meteoRaw, metricasSat, valoracionSat) {
  const alertas = [];
  if (!meteoRaw) {
    const probLluviaSat = Math.min(
      95,
      Math.round(
        (metricasSat.topes_extremos_b13_pct || 0.0) * 3.0 +
          (metricasSat.topes_frios_b13_pct || 0.0) * 1.1 +
          (metricasSat.nubes_precipitantes_b11_pct || 0.0) * 0.9 +
          (metricasSat.cobertura_nubosa_pct || 0.0) * 0.25 +
          ((metricasSat.celdas_electricas || 0) > 0 ? 15.0 : 0.0)
      )
    );
    return {
      disponible_nwp: false,
      fuente: "SOLO_SATELITE_GOES19",
      actual: {
        condicion: valoracionSat.resumen_ejecutivo,
        nubosidad_pct: metricasSat.cobertura_nubosa_pct ?? null,
        prob_lluvia_estimada_pct: probLluviaSat,
      },
      tendencia_barometrica: {
        delta_3h_hpa: null,
        delta_12h_hpa: null,
        interpretacion: "Sin telemetría de presión en superficie (solo satélite).",
      },
      nowcasting_6h: [],
      pronostico_diario: [],
      resumen_72h: {
        precipitacion_total_mm: null,
        prob_lluvia_max_pct: probLluviaSat,
        cape_max: null,
        rafaga_max_kmh: null,
      },
      indice_riesgo_meteorologico: valoracionSat.indice_severidad,
      nivel_riesgo_meteorologico: valoracionSat.nivel_alerta,
      alertas,
      sintesis: `Pronóstico satelital activo (sin datos NWP). Probabilidad de lluvia estimada: ${probLluviaSat}%.`,
    };
  }

  const curr = meteoRaw.current || {};
  const hourly = meteoRaw.hourly || {};
  const daily = meteoRaw.daily || {};
  const hTimes = hourly.time || [];
  const idxNow = encontrarIndiceActualHorario(hTimes, curr.time);

  const presArr = hourly.pressure_msl || [];
  const pNow = valorSeguro(presArr, idxNow, curr.pressure_msl ?? null);
  const pPrev3 = valorSeguro(presArr, idxNow - 3, pNow);
  const pFut12 = valorSeguro(presArr, idxNow + 12, pNow);

  const delta3h = pNow !== null && pPrev3 !== null ? roundTo(pNow - pPrev3, 1) : null;
  const delta12h = pNow !== null && pFut12 !== null ? roundTo(pFut12 - pNow, 1) : null;

  let interpPres = "PRESIÓN ESTABLE: Sin cambios frontales abruptos inmediatos.";
  if (delta12h !== null && delta12h <= -6.0) {
    interpPres = "DESCENSO BAROMÉTRICO RÁPIDO: Acercamiento de frente activo o ciclogénesis.";
    alertas.push({
      tipo: "SISTEMA FRONTAL / BAJA PRESIÓN",
      severidad: "ALTA",
      detalle: `Caída barométrica prevista de ${delta12h >= 0 ? "+" : ""}${delta12h.toFixed(1)} hPa en las próximas 12h.`,
    });
  } else if (delta12h !== null && delta12h <= -3.0) {
    interpPres = "PRESIÓN EN DESCENSO: Inestabilización gradual / aproximación de vaguada.";
  } else if (delta12h !== null && delta12h >= 4.0) {
    interpPres = "ASCENSO BAROMÉTRICO MARCADO: Ingreso de alta presión / aire más seco y estable.";
  }

  const nowcast6h = [];
  for (let offset = 1; offset <= 6; offset++) {
    const j = idxNow + offset;
    if (j >= hTimes.length) break;
    nowcast6h.push({
      hora: hTimes[j],
      offset_h: offset,
      temp_c: valorSeguro(hourly.temperature_2m, j),
      sensacion_c: valorSeguro(hourly.apparent_temperature, j),
      humedad_pct: valorSeguro(hourly.relative_humidity_2m, j),
      prob_lluvia_pct: valorSeguro(hourly.precipitation_probability, j, 0),
      lluvia_mm: valorSeguro(hourly.precipitation, j, 0.0),
      viento_kmh: valorSeguro(hourly.wind_speed_10m, j),
      rafagas_kmh: valorSeguro(hourly.wind_gusts_10m, j),
      presion_hpa: valorSeguro(hourly.pressure_msl, j),
      cape: valorSeguro(hourly.cape, j, 0.0),
      nubosidad_pct: valorSeguro(hourly.cloud_cover, j),
      condicion: describirCodigoWmo(valorSeguro(hourly.weather_code, j)),
    });
  }

  const end72 = Math.min(hTimes.length, idxNow + 72);
  const sliceNonNull = (arr, fallback) => {
    const vals = (arr || []).slice(idxNow, end72).filter((v) => v !== null && v !== undefined);
    return vals.length ? vals : fallback;
  };
  const prec72h = sumaSegura((hourly.precipitation || []).slice(idxNow, end72));
  const probMax72h = Math.max(...sliceNonNull(hourly.precipitation_probability, [0]));
  const capeMax72h = Math.max(...sliceNonNull(hourly.cape, [0.0]));
  const rafagaMax72h = Math.max(...sliceNonNull(hourly.wind_gusts_10m, [0.0]));
  const tempMax72h = Math.max(...sliceNonNull(hourly.temperature_2m, [0.0]));
  const tempMin72h = Math.min(...sliceNonNull(hourly.temperature_2m, [0.0]));
  const uvMax72h = Math.max(...sliceNonNull(hourly.uv_index, [0.0]));

  const dTimes = daily.time || [];
  const fechaHoy = String(curr.time || new Date().toISOString()).slice(0, 10);
  let idxHoy = 0;
  for (let i = 0; i < dTimes.length; i++) {
    if (dTimes[i] >= fechaHoy) {
      idxHoy = i;
      break;
    }
  }

  const pronosticoDiario = [];
  for (let i = idxHoy; i < dTimes.length; i++) {
    const sunSec = valorSeguro(daily.sunshine_duration, i, 0.0) || 0.0;
    pronosticoDiario.push({
      fecha: dTimes[i],
      condicion: describirCodigoWmo(valorSeguro(daily.weather_code, i)),
      weather_code: valorSeguro(daily.weather_code, i),
      temp_min_c: valorSeguro(daily.temperature_2m_min, i),
      temp_max_c: valorSeguro(daily.temperature_2m_max, i),
      sensacion_min_c: valorSeguro(daily.apparent_temperature_min, i),
      sensacion_max_c: valorSeguro(daily.apparent_temperature_max, i),
      lluvia_mm: valorSeguro(daily.precipitation_sum, i, 0.0),
      prob_lluvia_pct: valorSeguro(daily.precipitation_probability_max, i, 0),
      viento_max_kmh: valorSeguro(daily.wind_speed_10m_max, i),
      rafagas_max_kmh: valorSeguro(daily.wind_gusts_10m_max, i),
      uv_max: valorSeguro(daily.uv_index_max, i),
      et0_mm: valorSeguro(daily.et0_fao_evapotranspiration, i, 0.0),
      horas_sol: roundTo(sunSec / 3600.0, 1),
    });
  }

  const celdasGlm = metricasSat.celdas_electricas || 0;
  if (capeMax72h >= 1200 || celdasGlm >= 3 || pronosticoDiario.slice(0, 3).some((d) => (d.weather_code || 0) >= 95)) {
    alertas.push({
      tipo: "TORMENTAS ELÉCTRICAS / CONVECCIÓN",
      severidad: capeMax72h >= 1800 || celdasGlm >= 5 ? "ALTA" : "MODERADA",
      detalle: `CAPE pico ${capeMax72h.toFixed(0)} J/kg en 72h y ${celdasGlm} celda(s) GLM activas.`,
    });
  }

  const lluvia24hMax = Math.max(0.0, ...pronosticoDiario.slice(0, 3).map((d) => d.lluvia_mm || 0));
  if (lluvia24hMax >= 30.0 || prec72h >= 60.0) {
    alertas.push({
      tipo: "LLUVIAS INTENSAS / ANEGAMIENTO",
      severidad: lluvia24hMax >= 50.0 ? "ALTA" : "MODERADA",
      detalle: `Acumulado previsto de ${prec72h.toFixed(1)} mm en 72h (pico diario ${lluvia24hMax.toFixed(1)} mm).`,
    });
  }

  if (rafagaMax72h >= 60.0) {
    alertas.push({
      tipo: "VIENTOS FUERTES / RÁFAGAS",
      severidad: rafagaMax72h >= 85.0 ? "ALTA" : "MODERADA",
      detalle: `Ráfagas estimadas de hasta ${rafagaMax72h.toFixed(0)} km/h en las próximas 72h.`,
    });
  }

  if (tempMax72h >= 35.0) {
    alertas.push({
      tipo: "CALOR EXTREMO / ESTRÉS TÉRMICO",
      severidad: tempMax72h >= 38.0 ? "ALTA" : "MODERADA",
      detalle: `Temperatura máxima prevista de ${tempMax72h.toFixed(1)} °C en 72h.`,
    });
  }

  if (tempMin72h <= 2.0) {
    alertas.push({
      tipo: "HELADAS / FRÍO INTENSO",
      severidad: tempMin72h <= -2.0 ? "ALTA" : "MODERADA",
      detalle: `Temperatura mínima prevista de ${tempMin72h.toFixed(1)} °C (riesgo de helada agrometeorológica).`,
    });
  }

  if (uvMax72h >= 8.0) {
    alertas.push({
      tipo: "RADIACIÓN UV MUY ALTA / EXTREMA",
      severidad: uvMax72h < 11.0 ? "MODERADA" : "ALTA",
      detalle: `Índice UV máximo de ${uvMax72h.toFixed(1)}. Usar protección solar entre 10:00 y 16:00.`,
    });
  }

  let scoreNwp = 0.0;
  scoreNwp += Math.min(30.0, capeMax72h / 60.0);
  scoreNwp += Math.min(25.0, prec72h * 0.45);
  scoreNwp += Math.min(20.0, Math.max(0.0, rafagaMax72h - 25.0) * 0.35);
  scoreNwp += Math.min(15.0, Math.abs(Math.min(0.0, delta12h || 0.0)) * 2.2);
  scoreNwp += tempMax72h >= 36.0 || tempMin72h <= 0.0 ? 10.0 : 0.0;
  scoreNwp = Math.min(100.0, scoreNwp);

  const indiceFusion =
    (metricasSat.productos_disponibles || 0) > 0
      ? roundTo(0.45 * valoracionSat.indice_severidad + 0.55 * scoreNwp, 1)
      : roundTo(scoreNwp, 1);

  let nivelRiesgo = "ESTABLE / FAVORABLE";
  if (indiceFusion >= 65) nivelRiesgo = "ALTO / SEVERO";
  else if (indiceFusion >= 38) nivelRiesgo = "MODERADO / PRECAUCIÓN";
  else if (indiceFusion >= 18) nivelRiesgo = "BAJO / VARIABLE";

  const actual = {
    hora_local: curr.time,
    condicion: describirCodigoWmo(curr.weather_code),
    temp_c: curr.temperature_2m,
    sensacion_c: curr.apparent_temperature,
    humedad_pct: curr.relative_humidity_2m,
    punto_rocio_c: valorSeguro(hourly.dew_point_2m, idxNow),
    presion_hpa: curr.pressure_msl,
    viento_kmh: curr.wind_speed_10m,
    rafagas_kmh: curr.wind_gusts_10m,
    viento_dir_deg: curr.wind_direction_10m,
    viento_dir_txt: direccionVientoTexto(curr.wind_direction_10m),
    nubosidad_pct: curr.cloud_cover,
    lluvia_actual_mm: curr.precipitation ?? 0.0,
    cape_actual: valorSeguro(hourly.cape, idxNow, 0.0),
    vpd_kpa: valorSeguro(hourly.vapour_pressure_deficit, idxNow),
    humedad_suelo_m3: valorSeguro(hourly.soil_moisture_0_to_7cm, idxNow),
  };

  const sintesis =
    `Actual: ${actual.temp_c} °C (${actual.condicion}), HR ${actual.humedad_pct}%, ` +
    `viento ${actual.viento_kmh} km/h (${actual.viento_dir_txt}), presión ${actual.presion_hpa} hPa. ` +
    `En 72h: mín ${tempMin72h.toFixed(1)} °C / máx ${tempMax72h.toFixed(1)} °C, lluvia acumulada ${prec72h.toFixed(1)} mm ` +
    `(prob. máx ${Math.trunc(probMax72h)}%), ráfagas hasta ${rafagaMax72h.toFixed(0)} km/h.`;

  return {
    disponible_nwp: true,
    fuente: meteoRaw._fuente || "OPEN_METEO_NWP",
    idx_actual_horario: idxNow,
    idx_hoy_diario: idxHoy,
    actual,
    tendencia_barometrica: {
      delta_3h_hpa: delta3h,
      delta_12h_hpa: delta12h,
      interpretacion: interpPres,
    },
    nowcasting_6h: nowcast6h,
    pronostico_diario: pronosticoDiario,
    resumen_72h: {
      precipitacion_total_mm: prec72h,
      prob_lluvia_max_pct: Math.trunc(probMax72h),
      cape_max: roundTo(capeMax72h, 1),
      rafaga_max_kmh: roundTo(rafagaMax72h, 1),
      temp_min_c: roundTo(tempMin72h, 1),
      temp_max_c: roundTo(tempMax72h, 1),
      uv_max: roundTo(uvMax72h, 1),
    },
    indice_riesgo_meteorologico: indiceFusion,
    nivel_riesgo_meteorologico: nivelRiesgo,
    alertas,
    sintesis,
  };
}

function analizarEstadoClimaticoCliente(meteoRaw, prediccionTiempo, metricasSat) {
  if (!meteoRaw || !prediccionTiempo.disponible_nwp) {
    const ndvi = metricasSat.pseudo_ndvi_medio;
    let estado = "SIN TELEMETRÍA CLIMÁTICA NWP";
    if (ndvi !== null && ndvi !== undefined && ndvi < 0.08) {
      estado = "ESTRÉS HÍDRICO SATELITAL (PSEUDO-NDVI BAJO)";
    }
    return {
      disponible: false,
      estado_hidrico: estado,
      tendencia_termica: "N/D",
      hallazgos: ["No se pudieron descargar datos climáticos de 30 días; análisis basado solo en satélite."],
    };
  }

  const daily = meteoRaw.daily || {};
  const idxHoy = prediccionTiempo.idx_hoy_diario || 0;
  const dTimes = daily.time || [];
  const dPrec = daily.precipitation_sum || [];
  const dEt0 = daily.et0_fao_evapotranspiration || [];
  const dTmax = daily.temperature_2m_max || [];
  const dTmin = daily.temperature_2m_min || [];

  const pPasado = dPrec.slice(0, idxHoy);
  const et0Pasado = dEt0.slice(0, idxHoy);
  const diasHist = pPasado.length;

  const lluviaHistMm = sumaSegura(pPasado);
  const et0HistMm = sumaSegura(et0Pasado);
  const balanceHistMm = roundTo(lluviaHistMm - et0HistMm, 1);
  const indiceAridez = roundTo(lluviaHistMm / Math.max(1.0, et0HistMm), 2);

  const pFut = dPrec.slice(idxHoy, idxHoy + 7);
  const et0Fut = dEt0.slice(idxHoy, idxHoy + 7);
  const lluviaFutMm = sumaSegura(pFut);
  const et0FutMm = sumaSegura(et0Fut);
  const balanceFutMm = roundTo(lluviaFutMm - et0FutMm, 1);

  const tMediasHist = [];
  for (let i = 0; i < idxHoy; i++) {
    if (dTmax[i] !== null && dTmax[i] !== undefined && dTmin[i] !== null && dTmin[i] !== undefined) {
      tMediasHist.push((dTmax[i] + dTmin[i]) / 2.0);
    }
  }
  const tMediasFut = [];
  for (let i = idxHoy; i < Math.min(dTmax.length, idxHoy + 7); i++) {
    if (dTmax[i] !== null && dTmax[i] !== undefined && dTmin[i] !== null && dTmin[i] !== undefined) {
      tMediasFut.push((dTmax[i] + dTmin[i]) / 2.0);
    }
  }

  const tMedia30d = mediaSegura(tMediasHist);
  const tMedia7dRec = tMediasHist.length >= 7 ? mediaSegura(tMediasHist.slice(-7)) : tMedia30d;
  const tMedia7dFut = mediaSegura(tMediasFut);

  const anomaliaRec = tMedia7dRec !== null && tMedia30d !== null ? roundTo(tMedia7dRec - tMedia30d, 1) : 0.0;
  const anomaliaFut = tMedia7dFut !== null && tMedia30d !== null ? roundTo(tMedia7dFut - tMedia30d, 1) : 0.0;

  let tendenciaTermica = `RÉGIMEN TÉRMICO ESTABLE (${anomaliaFut >= 0 ? "+" : ""}${anomaliaFut.toFixed(1)} °C vs media de ${diasHist}d)`;
  if (anomaliaFut >= 2.0) {
    tendenciaTermica = `CALENTAMIENTO PROYECTADO (${anomaliaFut >= 0 ? "+" : ""}${anomaliaFut.toFixed(1)} °C sobre la media de ${diasHist}d)`;
  } else if (anomaliaFut <= -2.0) {
    tendenciaTermica = `ENFRIAMIENTO PROYECTADO (${anomaliaFut.toFixed(1)} °C bajo la media de ${diasHist}d)`;
  }

  const humedadSuelo = prediccionTiempo.actual.humedad_suelo_m3;
  let estadoHidrico = "EQUILIBRIO HÍDRICO NORMAL";
  if (indiceAridez < 0.25 && balanceHistMm < -50) {
    estadoHidrico = "SEQUÍA SEVERA / DÉFICIT HÍDRICO CRÍTICO";
  } else if (indiceAridez < 0.55 && balanceHistMm < -20) {
    estadoHidrico = "DÉFICIT HÍDRICO / ESTRÉS MODERADO";
  } else if (indiceAridez > 1.35 && lluviaHistMm > 90) {
    estadoHidrico = "SUPERÁVIT HÍDRICO / RIESGO DE SATURACIÓN";
  }

  let proyeccionHidrica = `BALANCE HÍDRICO SEMANAL ESTABLE (${balanceFutMm >= 0 ? "+" : ""}${balanceFutMm.toFixed(1)} mm netos en 7 días).`;
  if (balanceFutMm > 15.0) {
    proyeccionHidrica = `RECUPERACIÓN / RECARGA HÍDRICA PREVISTA (+${balanceFutMm.toFixed(1)} mm netos en 7 días).`;
  } else if (balanceFutMm < -20.0) {
    proyeccionHidrica = `AGRAVAMIENTO DEL DÉFICIT HÍDRICO (${balanceFutMm.toFixed(1)} mm netos en 7 días).`;
  }

  const hallazgos = [
    `Balance hídrico últimos ${diasHist} días: Lluvia ${lluviaHistMm.toFixed(1)} mm vs ET0 ${et0HistMm.toFixed(1)} mm ` +
      `(Saldo: ${balanceHistMm >= 0 ? "+" : ""}${balanceHistMm.toFixed(1)} mm | Relación P/ET0: ${indiceAridez.toFixed(2)}).`,
    `Proyección hídrica próximos 7 días: Lluvia ${lluviaFutMm.toFixed(1)} mm vs ET0 ${et0FutMm.toFixed(1)} mm. ${proyeccionHidrica}`,
    `Temperatura media ${diasHist}d: ${tMedia30d} °C | Últimos 7d: ${tMedia7dRec} °C (${anomaliaRec >= 0 ? "+" : ""}${anomaliaRec.toFixed(1)} °C) | ` +
      `Próximos 7d: ${tMedia7dFut} °C (${anomaliaFut >= 0 ? "+" : ""}${anomaliaFut.toFixed(1)} °C).`,
  ];

  if (humedadSuelo !== null && humedadSuelo !== undefined) {
    const nivelSuelo = humedadSuelo < 0.16 ? "SECO" : humedadSuelo < 0.34 ? "ÓPTIMO" : "SATURADO";
    hallazgos.push(`Humedad superficial del suelo (0-7 cm): ${humedadSuelo.toFixed(3)} m³/m³ (${nivelSuelo}).`);
  }

  const ndvi = metricasSat.pseudo_ndvi_medio;
  if (ndvi !== null && ndvi !== undefined) {
    hallazgos.push(
      `Validación satelital GOES-19: Pseudo-NDVI = ${ndvi.toFixed(3)} ` +
        `(vegetación activa ${metricasSat.vegetacion_vigorosa_pct ?? 0}%, estrés superficial ${metricasSat.suelo_arido_estres_pct ?? 0}%).`
    );
  }

  return {
    disponible: true,
    dias_historicos: diasHist,
    fechas_historicas: dTimes.slice(0, idxHoy),
    lluvia_diaria_hist: pPasado,
    et0_diaria_hist: et0Pasado,
    lluvia_hist_mm: lluviaHistMm,
    et0_hist_mm: et0HistMm,
    balance_hist_mm: balanceHistMm,
    indice_aridez_p_et0: indiceAridez,
    lluvia_fut_7d_mm: lluviaFutMm,
    et0_fut_7d_mm: et0FutMm,
    balance_fut_7d_mm: balanceFutMm,
    humedad_suelo_m3: humedadSuelo,
    temp_media_hist_c: tMedia30d,
    temp_media_7d_fut_c: tMedia7dFut,
    anomalia_termica_fut_c: anomaliaFut,
    estado_hidrico: estadoHidrico,
    proyeccion_hidrica: proyeccionHidrica,
    tendencia_termica: tendenciaTermica,
    hallazgos,
  };
}

function predecirEstadoAmbientalCliente(aireRaw, prediccionTiempo, estadoClimatico, metricasSat) {
  const hallazgos = [];
  const recomendaciones = [];

  let aqiActual = null, aqiEuActual = null, aqiPico72h = null, horaPicoAqi = null;
  let pm25Actual = null, pm10Actual = null, o3Actual = null, no2Actual = null;
  let polvoCams = null, aodActual = null, contaminanteDominante = "N/D";
  let serieAq72h = { time: [], us_aqi: [], pm2_5: [], pm10: [], dust: [] };

  if (aireRaw) {
    const cAq = aireRaw.current || {};
    const hAq = aireRaw.hourly || {};
    aqiActual = cAq.us_aqi ?? null;
    aqiEuActual = cAq.european_aqi ?? null;
    pm25Actual = cAq.pm2_5 ?? null;
    pm10Actual = cAq.pm10 ?? null;
    o3Actual = cAq.ozone ?? null;
    no2Actual = cAq.nitrogen_dioxide ?? null;
    polvoCams = cAq.dust ?? null;
    aodActual = cAq.aerosol_optical_depth ?? null;

    const hTimes = hAq.time || [];
    const idxAq = encontrarIndiceActualHorario(hTimes, cAq.time);
    const endAq = Math.min(hTimes.length, idxAq + 72);
    const aqUs72 = (hAq.us_aqi || []).slice(idxAq, endAq);
    const t72 = hTimes.slice(idxAq, endAq);

    serieAq72h = {
      time: t72,
      us_aqi: aqUs72,
      pm2_5: (hAq.pm2_5 || []).slice(idxAq, endAq),
      pm10: (hAq.pm10 || []).slice(idxAq, endAq),
      dust: (hAq.dust || []).slice(idxAq, endAq),
    };

    let maxVal = -Infinity;
    aqUs72.forEach((val, i) => {
      if (val !== null && val !== undefined && val > maxVal) {
        maxVal = val;
        aqiPico72h = val;
        horaPicoAqi = t72[i];
      }
    });

    const razones = {
      "PM2.5": (pm25Actual || 0.0) / 15.0,
      "PM10": (pm10Actual || 0.0) / 45.0,
      "Ozono (O3)": (o3Actual || 0.0) / 100.0,
      "NO2": (no2Actual || 0.0) / 25.0,
      "Polvo Mineral": (polvoCams || 0.0) / 50.0,
    };
    contaminanteDominante = Object.keys(razones).reduce((best, k) => (razones[k] > razones[best] ? k : best));
  }

  const [catAqiActual, recAqi] = clasificarAqiUs(aqiActual);
  const [catAqiPico] = clasificarAqiUs(aqiPico72h);
  if (aqiActual !== null && aqiActual !== undefined) {
    hallazgos.push(
      `Calidad del aire actual: US AQI ${aqiActual} (${catAqiActual}) | EU AQI ${aqiEuActual} | ` +
        `PM2.5: ${pm25Actual} µg/m³ | PM10: ${pm10Actual} µg/m³ | O3: ${o3Actual} µg/m³.`
    );
    if (aqiPico72h !== null) {
      hallazgos.push(
        `Pronóstico calidad del aire 72h: pico previsto de US AQI ${aqiPico72h} (${catAqiPico}) ` +
          `alrededor de ${horaPicoAqi} (dominante: ${contaminanteDominante}).`
      );
    }
    recomendaciones.push(recAqi);
  }

  const actualMet = prediccionTiempo.actual || {};
  const res72 = prediccionTiempo.resumen_72h || {};
  const tempRef = res72.temp_max_c !== null && res72.temp_max_c !== undefined ? res72.temp_max_c : actualMet.temp_c;
  const rhRef = actualMet.humedad_pct;
  const vientoRef = res72.rafaga_max_kmh || actualMet.viento_kmh || 0.0;
  const vpdRef = actualMet.vpd_kpa || 0.0;
  const aridez = estadoClimatico.disponible ? estadoClimatico.indice_aridez_p_et0 : 0.8;
  const focosSat = metricasSat.nucleos_calor || 0;
  const humoSat = metricasSat.pluma_humo_aerosol_pct || 0.0;

  let fireScore = 0.0;
  if (tempRef !== null && tempRef !== undefined) fireScore += Math.min(25.0, Math.max(0.0, (Number(tempRef) - 15.0) * 1.1));
  if (rhRef !== null && rhRef !== undefined) fireScore += Math.min(25.0, Math.max(0.0, (70.0 - Number(rhRef)) * 0.55));
  fireScore += Math.min(18.0, Math.max(0.0, Number(vientoRef) - 15.0) * 0.35);
  fireScore += Math.min(12.0, Number(vpdRef) * 4.5);
  if (aridez < 0.6) fireScore += Math.min(15.0, (0.6 - aridez) * 30.0);
  if (focosSat > 0) fireScore += Math.min(25.0, 10.0 + focosSat * 4.0);
  if (humoSat > 2.0) fireScore += Math.min(10.0, humoSat * 1.5);
  if ((res72.precipitacion_total_mm || 0.0) >= 15.0) fireScore *= 0.65;

  const indiceIncendio = roundTo(Math.min(100.0, fireScore), 1);
  let nivelIncendio = "BAJO";
  if (indiceIncendio >= 75) {
    nivelIncendio = "EXTREMO";
    recomendaciones.push("Riesgo EXTREMO de incendios: prohibición absoluta de quemas y máxima alerta forestal.");
  } else if (indiceIncendio >= 50) {
    nivelIncendio = "ALTO";
    recomendaciones.push("Riesgo ALTO de incendios: evitar quemas rurales y vigilar focos de calor.");
  } else if (indiceIncendio >= 28) {
    nivelIncendio = "MODERADO";
  }

  hallazgos.push(
    `Índice de peligro de incendios: ${indiceIncendio}/100 (${nivelIncendio}) | ` +
      `Focos GOES-19: ${focosSat} | Humo B01: ${humoSat}% | VPD: ${vpdRef} kPa.`
  );

  const polvoSat = metricasSat.polvo_ceniza_pct || 0.0;
  const nieveSat = metricasSat.nieve_hielo_pct;
  const ozonoSat = metricasSat.intrusion_ozono_pct || 0.0;
  const ndvi = metricasSat.pseudo_ndvi_medio;

  if (polvoSat > 3.5 || (polvoCams || 0.0) > 60.0) {
    hallazgos.push(`Polvo mineral / aerosoles elevados: Dust RGB GOES-19 = ${polvoSat}% | CAMS Dust = ${polvoCams} µg/m³.`);
  }
  if (nieveSat !== null && nieveSat !== undefined && nieveSat > 1.0) {
    hallazgos.push(`Criósfera superficial activa: ${nieveSat}% de cobertura nival/glaciar (Banda 05).`);
  }
  if (ozonoSat > 15.0) {
    hallazgos.push(`Intrusión estratosférica de ozono detectada en ${ozonoSat}% del área (Banda 12).`);
  }
  if (ndvi !== null && ndvi !== undefined) {
    hallazgos.push(
      `Estado vegetal GOES-19: Pseudo-NDVI = ${ndvi.toFixed(3)} ` +
        `(vigorosa: ${metricasSat.vegetacion_vigorosa_pct ?? 0}% | estrés: ${metricasSat.suelo_arido_estres_pct ?? 0}%).`
    );
  }

  let estadoAmbiental = "NORMAL / FAVORABLE";
  if ((aqiActual || 0) > 150 || indiceIncendio >= 75 || (focosSat > 0 && humoSat > 2.5)) {
    estadoAmbiental = "ALERTA AMBIENTAL CRÍTICA";
  } else if ((aqiActual || 0) > 100 || indiceIncendio >= 50 || polvoSat > 4.0) {
    estadoAmbiental = "PRECAUCIÓN AMBIENTAL";
  } else if (estadoClimatico.disponible && String(estadoClimatico.estado_hidrico || "").includes("SEQUÍA")) {
    estadoAmbiental = "ESTRÉS HÍDRICO / VULNERABILIDAD ECOLÓGICA";
  }

  if (!recomendaciones.length) {
    recomendaciones.push("Condiciones ambientales estables; sin restricciones sanitarias o ecológicas relevantes.");
  }

  return {
    disponible_cams: aireRaw !== null,
    estado_ambiental: estadoAmbiental,
    calidad_aire: {
      us_aqi_actual: aqiActual,
      eu_aqi_actual: aqiEuActual,
      categoria_actual: catAqiActual,
      us_aqi_pico_72h: aqiPico72h,
      categoria_pico_72h: catAqiPico,
      hora_pico_72h: horaPicoAqi,
      contaminante_dominante: contaminanteDominante,
      pm2_5: pm25Actual,
      pm10: pm10Actual,
      ozone: o3Actual,
      no2: no2Actual,
      dust: polvoCams,
      aod: aodActual,
      serie_72h: serieAq72h,
    },
    riesgo_incendios: {
      indice: indiceIncendio,
      nivel: nivelIncendio,
      focos_satelitales: focosSat,
      humo_pct: humoSat,
    },
    hallazgos,
    recomendaciones,
  };
}

function leerHistorialLocal() {
  try {
    const raw = localStorage.getItem(LS_HISTORY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function guardarHistorialLocal(data) {
  try {
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(data));
  } catch {
    // Si la cuota está llena, ignorar silenciosamente
  }
}

function evaluarPronosticoAnteriorCliente(registrosLocales, ahoraMs, indiceActual, tempActual, metricasSat, dx, dy, direccionFlujo) {
  const nubosidad = metricasSat.cobertura_nubosa_pct || 0.0;
  const topesFrios = metricasSat.topes_frios_b13_pct || 0.0;
  const topesExt = metricasSat.topes_extremos_b13_pct || 0.0;
  const celdasRayos = metricasSat.celdas_electricas || 0;

  const velocidadPx = Math.hypot(dx, dy);
  const alertasMovimiento = [];
  if (velocidadPx >= 12.0 && (nubosidad > 25.0 || topesFrios > 3.0)) {
    alertasMovimiento.push(`DESPLAZAMIENTO RÁPIDO (${velocidadPx.toFixed(1)} px/captura): ${direccionFlujo} con masa nubosa densa (${nubosidad}%).`);
  } else if (velocidadPx >= 6.0 && (topesFrios > 2.0 || celdasRayos > 0)) {
    alertasMovimiento.push(`ADVECCIÓN CONVECTIVA ACTIVA: Núcleos desplazándose (${direccionFlujo}, ${velocidadPx.toFixed(1)} px/captura).`);
  } else if (topesExt > 1.0 && velocidadPx < 4.0) {
    alertasMovimiento.push("ANCLAJE / ESTACIONARIEDAD CONVECTIVA: Topes muy fríos con bajo desplazamiento (riesgo de lluvias acumuladas).");
  } else {
    alertasMovimiento.push(`Movimiento nuboso regular (${direccionFlujo}).`);
  }

  if (!registrosLocales.length) {
    return {
      tiene_previo: false,
      veredicto_pronostico: "Primera ejecución en esta región: se establece la línea base histórica.",
      alertas_movimiento: alertasMovimiento,
    };
  }

  const ultimo = registrosLocales[registrosLocales.length - 1];
  const prevMs = Date.parse(ultimo.timestamp);
  const horasTranscurridas = Number.isNaN(prevMs) ? 1.0 : Math.max(0.05, (ahoraMs - prevMs) / 3600000.0);

  const indicePrev = ultimo.indice_riesgo ?? ultimo.indice_severidad ?? indiceActual;
  const proysPrev = ultimo.proyecciones_emitidas || {};
  let objetivoEsperado = indicePrev;
  let etiquetaPlazo = "base";

  let mejorDiff = Infinity;
  Object.entries(proysPrev).forEach(([kPlazo, valP]) => {
    const hP = parseFloat(kPlazo.replace("+", "").replace("h", ""));
    if (!Number.isNaN(hP) && Math.abs(hP - horasTranscurridas) < mejorDiff) {
      mejorDiff = Math.abs(hP - horasTranscurridas);
      objetivoEsperado = Number(valP);
      etiquetaPlazo = kPlazo;
    }
  });

  const errorIdx = indiceActual - objetivoEsperado;
  let precisionTxt;
  if (Math.abs(errorIdx) <= 6.0) {
    precisionTxt = `PRONÓSTICO PREVIO CUMPLIDO (desvío ${errorIdx >= 0 ? "+" : ""}${errorIdx.toFixed(1)} pts vs ${etiquetaPlazo}).`;
  } else if (errorIdx > 6.0) {
    precisionTxt = `INTENSIFICACIÓN MAYOR A LO PREVISTO (${errorIdx >= 0 ? "+" : ""}${errorIdx.toFixed(1)} pts sobre ${objetivoEsperado}/100).`;
  } else {
    precisionTxt = `EVOLUCIÓN MÁS BENIGNA (${errorIdx.toFixed(1)} pts bajo ${objetivoEsperado}/100).`;
  }

  let notaTemp = "";
  const tempPrevPred = ultimo.temp_prevista_6h;
  if (tempActual !== null && tempActual !== undefined && tempPrevPred !== null && tempPrevPred !== undefined && horasTranscurridas >= 2.0 && horasTranscurridas <= 10.0) {
    const errT = tempActual - tempPrevPred;
    notaTemp = ` | Error térmico vs pronóstico previo: ${errT >= 0 ? "+" : ""}${errT.toFixed(1)} °C.`;
  }

  return {
    tiene_previo: true,
    veredicto_pronostico: `Hace ${horasTranscurridas.toFixed(1)}h el riesgo era ${indicePrev}/100 (ahora ${indiceActual}/100). ${precisionTxt}${notaTemp}`,
    alertas_movimiento: alertasMovimiento,
  };
}

function regresionLinealPonderada(xs, ys, pesos) {
  let sumW = 0, sumWX = 0, sumWY = 0, sumWXX = 0, sumWXY = 0;
  for (let i = 0; i < xs.length; i++) {
    const w = pesos[i];
    sumW += w;
    sumWX += w * xs[i];
    sumWY += w * ys[i];
    sumWXX += w * xs[i] * xs[i];
    sumWXY += w * xs[i] * ys[i];
  }
  const denom = sumW * sumWXX - sumWX * sumWX;
  if (Math.abs(denom) < 1e-9) return 0.0;
  return (sumW * sumWXY - sumWX * sumWY) / denom;
}

async function ejecutarPrediccionTemporalYAuditoriaCliente({
  nombreRegion,
  bboxNorm,
  lat,
  lon,
  horizonte,
  metricasSat,
  prediccionTiempo,
  roiB13,
  usarArchivoNoaa,
  guardarHistorial,
}) {
  const historialLocal = guardarHistorial ? leerHistorialLocal() : {};
  const registrosLocales = historialLocal[nombreRegion] || [];
  const ahoraMs = Date.now();
  const ahoraIso = new Date(ahoraMs).toISOString();
  const ventanaHrs = horizonte.ventana_busqueda_horas;
  const indiceActual = prediccionTiempo.indice_riesgo_meteorologico;

  let dx = 0.0, dy = 0.0, direccionFlujo = "Sin frame satelital previo";
  if (roiB13) {
    const currReduced = reducirGrayFrame(roiB13);
    try {
      const prevRaw = localStorage.getItem(LS_LAST_FRAME_KEY);
      if (prevRaw) {
        const prevObj = JSON.parse(prevRaw);
        if (prevObj.region === nombreRegion) {
          [dx, dy, direccionFlujo] = estimarVectorDesplazamientoCliente(prevObj.frame, currReduced);
        }
      }
      if (guardarHistorial) {
        localStorage.setItem(LS_LAST_FRAME_KEY, JSON.stringify({ region: nombreRegion, frame: currReduced }));
      }
    } catch {
      // Ignorar errores de almacenamiento del frame
    }
  }

  const serieCombinada = [];
  registrosLocales.forEach((reg) => {
    const tMs = Date.parse(reg.timestamp);
    if (Number.isNaN(tMs)) return;
    const diffH = (ahoraMs - tMs) / 3600000.0;
    if (diffH >= 0.25 && diffH <= ventanaHrs) {
      serieCombinada.push({
        horas_atras: -diffH,
        indice: reg.indice_riesgo ?? reg.indice_severidad ?? 0.0,
        topes_extremos: reg.metricas_sat?.topes_extremos_b13_pct ?? 0.0,
        nubosidad: reg.metricas_sat?.cobertura_nubosa_pct ?? 0.0,
        ndvi: reg.metricas_sat?.pseudo_ndvi_medio ?? null,
        nieve: reg.metricas_sat?.nieve_hielo_pct ?? null,
        focos: reg.metricas_sat?.nucleos_calor ?? 0,
        origen: "BASE_LOCAL",
      });
    }
  });

  if (usarArchivoNoaa && serieCombinada.length < 3) {
    const muestrasNoaa = await rastrearArchivoHistoricoNoaaCliente(ventanaHrs, bboxNorm, lat, lon);
    muestrasNoaa.forEach((mNoaa) => {
      const tMs = Date.parse(mNoaa.timestamp);
      const diffH = (ahoraMs - tMs) / 3600000.0;
      if (diffH >= 0.25) {
        serieCombinada.push({
          horas_atras: -diffH,
          indice: mNoaa.indice_severidad,
          topes_extremos: mNoaa.metricas.topes_extremos_b13_pct ?? 0.0,
          nubosidad: mNoaa.metricas.cobertura_nubosa_pct ?? 0.0,
          ndvi: mNoaa.metricas.pseudo_ndvi_medio ?? null,
          nieve: mNoaa.metricas.nieve_hielo_pct ?? null,
          focos: 0,
          origen: "NOAA_ARCHIVE",
        });
      }
    });
  }

  serieCombinada.push({
    horas_atras: 0.0,
    indice: indiceActual,
    topes_extremos: metricasSat.topes_extremos_b13_pct ?? 0.0,
    nubosidad: metricasSat.cobertura_nubosa_pct ?? 0.0,
    ndvi: metricasSat.pseudo_ndvi_medio ?? null,
    nieve: metricasSat.nieve_hielo_pct ?? null,
    focos: metricasSat.nucleos_calor ?? 0,
    origen: "ACTUAL",
  });
  serieCombinada.sort((a, b) => a.horas_atras - b.horas_atras);

  const xs = serieCombinada.map((p) => p.horas_atras);
  const ys = serieCombinada.map((p) => p.indice);
  let pendienteHr = 0.0;
  if (xs.length >= 2 && Math.max(...xs) - Math.min(...xs) >= 0.25) {
    const denomW = Math.max(6.0, Number(ventanaHrs));
    const pesos = xs.map((x) => Math.exp(x / denomW));
    pendienteHr = regresionLinealPonderada(xs, ys, pesos);
  }

  const delta12h = prediccionTiempo.tendencia_barometrica?.delta_12h_hpa;
  if (delta12h !== null && delta12h !== undefined && Math.abs(pendienteHr) < 0.2) {
    pendienteHr += -delta12h * 0.25;
  }
  pendienteHr = Math.max(-15.0, Math.min(15.0, pendienteHr));

  const proyecciones = {};
  horizonte.horas_proyeccion.forEach((hFut) => {
    const factor = 1.0 / (1.0 + 0.05 * hFut);
    const valProj = indiceActual + pendienteHr * hFut * factor;
    proyecciones[`+${hFut}h`] = roundTo(Math.max(0.0, Math.min(100.0, valProj)), 1);
  });

  let estadoEvolutivo = "RÉGIMEN ESTACIONARIO / PERSISTENCIA";
  if (pendienteHr >= 1.5) estadoEvolutivo = "INTENSIFICACIÓN ACTIVA / INESTABILIZACIÓN RÁPIDA";
  else if (pendienteHr >= 0.35) estadoEvolutivo = "DETERIORO PROGRESIVO";
  else if (pendienteHr <= -1.5) estadoEvolutivo = "MEJORAMIENTO ACELERADO / DISIPACIÓN";
  else if (pendienteHr <= -0.35) estadoEvolutivo = "ESTABILIZACIÓN GRADUAL";

  const tempActual = prediccionTiempo.actual?.temp_c ?? null;
  const auditoria = evaluarPronosticoAnteriorCliente(
    registrosLocales,
    ahoraMs,
    indiceActual,
    tempActual,
    metricasSat,
    dx,
    dy,
    direccionFlujo
  );

  const now6 = prediccionTiempo.nowcasting_6h || [];
  const tempPrevista6h = now6.length ? now6[now6.length - 1].temp_c : null;

  if (guardarHistorial) {
    registrosLocales.push({
      timestamp: ahoraIso,
      indice_riesgo: indiceActual,
      temp_actual_c: tempActual,
      temp_prevista_6h: tempPrevista6h,
      proyecciones_emitidas: proyecciones,
      metricas_sat: metricasSat,
    });
    historialLocal[nombreRegion] = registrosLocales.slice(-60);
    guardarHistorialLocal(historialLocal);
  }

  return {
    horizonte_nombre: horizonte.nombre,
    estado_evolutivo: estadoEvolutivo,
    pendiente_hr: roundTo(pendienteHr, 2),
    direccion_flujo: direccionFlujo,
    dx,
    dy,
    proyecciones,
    puntos_analizados: serieCombinada.length,
    serie_temporal: serieCombinada,
    auditoria_anterior: auditoria,
  };
}

function analizarArqueologiaAmbientalCliente(nombreRegion, metricas, serieTemporal) {
  const eventosConfirmados = [];
  const comparativaPasado = [];

  const esDia = metricas.iluminacion_diurna ?? true;
  const ndviActual = metricas.pseudo_ndvi_medio;
  const vegActual = metricas.vegetacion_vigorosa_pct;
  const estresActual = metricas.suelo_arido_estres_pct;
  const monoPct = metricas.indice_monocultivo_pct;
  const nubeTox = metricas.nube_toxica_pirocumulo_pct || 0.0;
  const humo = metricas.pluma_humo_aerosol_pct || 0.0;
  const polvo = metricas.polvo_ceniza_pct || 0.0;
  const focos = metricas.nucleos_calor || 0;
  const nieveActual = metricas.nieve_hielo_pct;

  const ndvisPasados = serieTemporal.slice(0, -1).map((p) => p.ndvi).filter((v) => v !== null && v !== undefined);
  if (!esDia) {
    comparativaPasado.push(
      `Captura nocturna (elevación solar ${(metricas.elevacion_solar_deg || 0).toFixed(1)}°): ` +
        "bandas visibles/NDVI en pausa hasta el amanecer; se mantienen activas bandas IR (fuego, polvo, topes nubosos)."
    );
  } else if (ndviActual !== null && ndviActual !== undefined && ndvisPasados.length) {
    const ndviInicial = ndvisPasados[0];
    const ndviPromPasado = ndvisPasados.reduce((a, b) => a + b, 0) / ndvisPasados.length;
    const delta = ndviActual - ndviInicial;
    const horasSpan = serieTemporal.length ? Math.abs(serieTemporal[0].horas_atras) : 0.0;
    if (delta >= 0.02) {
      comparativaPasado.push(
        `MEJORA DE COBERTURA VERDE (+${delta.toFixed(3)} NDVI en ${horasSpan.toFixed(1)}h): ` +
          `Pasó de ${ndviInicial.toFixed(3)} (media ${ndviPromPasado.toFixed(3)}) a ${ndviActual.toFixed(3)} (${vegActual}% vigorosa).`
      );
    } else if (delta <= -0.02) {
      comparativaPasado.push(
        `DETERIORO / PÉRDIDA DE VIGOR VERDE (${delta.toFixed(3)} NDVI en ${horasSpan.toFixed(1)}h): ` +
          `Cayó desde ${ndviInicial.toFixed(3)} hacia ${ndviActual.toFixed(3)} (estrés hídrico en ${estresActual}% del área).`
      );
    } else {
      comparativaPasado.push(
        `ESTABILIDAD DE MASA VEGETAL (Δ ${delta >= 0 ? "+" : ""}${delta.toFixed(3)} NDVI en ${horasSpan.toFixed(1)}h): ` +
          `Se mantiene en torno a ${ndviActual.toFixed(3)} (${vegActual}% vegetación activa).`
      );
    }
  } else if (ndviActual !== null && ndviActual !== undefined) {
    comparativaPasado.push(`Línea base verde actual: Pseudo-NDVI = ${ndviActual.toFixed(3)} (${vegActual}% vigorosa | ${estresActual}% árida/estrés).`);
  } else {
    comparativaPasado.push("Nubosidad densa o falta de cobertura satelital impide medir evolución superficial del suelo hoy.");
  }

  const nievesPasadas = serieTemporal.slice(0, -1).map((p) => p.nieve).filter((v) => v !== null && v !== undefined);
  if (nievesPasadas.length && nieveActual !== null && nieveActual !== undefined) {
    const nieveIni = nievesPasadas[0];
    const deltaNieve = nieveActual - nieveIni;
    comparativaPasado.push(
      `Balance nival/glaciar (B05 vs B02): ${nieveIni.toFixed(1)}% -> ${nieveActual.toFixed(1)}% (${deltaNieve >= 0 ? "+" : ""}${deltaNieve.toFixed(1)}% en la ventana).`
    );
  }

  if (nubeTox > 0.8 || (focos > 0 && humo > 3.0)) {
    eventosConfirmados.push(
      `[FÍSICA ESPECTRAL] NUBE TÓXICA / PIROCÚMULO ACTIVO: Dispersión fina azul (B01: ${humo}%), anomalía térmica (FireTemp: ${focos} focos) y aerosoles densos (${nubeTox}%).`
    );
  }
  if (polvo > 4.0) {
    eventosConfirmados.push(
      `[FÍSICA ESPECTRAL] TORMENTA DE POLVO / CENIZA MINERAL (Dust RGB: ${polvo}%): Aerosoles gruesos en suspensión degradando la calidad del aire.`
    );
  }
  if (esDia && ndviActual !== null && ndviActual !== undefined && (estresActual || 0.0) > 65.0 && (metricas.cobertura_nubosa_pct || 0.0) < 20.0) {
    eventosConfirmados.push(
      `[FÍSICA ESPECTRAL] SEQUÍA SUPERFICIAL / HIPERARIDEZ (${estresActual}% suelo desnudo o estresado): Baja absorción clorofílica combinada con cielo despejado persistente.`
    );
  }
  if (esDia && monoPct !== null && monoPct !== undefined && monoPct >= 55.0) {
    eventosConfirmados.push(
      `[PATRÓN DE MONOCULTIVO / EXPANSIÓN AGRÍCOLA - ${monoPct}%]: Alta reflectancia NIR uniforme con baja varianza espacial.`
    );
  }

  const regLow = nombreRegion.toLowerCase();
  const vegTxt = vegActual !== null && vegActual !== undefined ? `${vegActual}%` : "N/D (noche/nubes)";
  const estTxt = estresActual !== null && estresActual !== undefined ? `${estresActual}%` : "N/D";
  const nieveTxt = nieveActual !== null && nieveActual !== undefined ? `${nieveActual}%` : "N/D";

  let diagnosticoBioma;
  if (regLow.includes("yungas") || regLow.includes("azucar")) {
    diagnosticoBioma = `BIOMA YUNGAS TUCUMANAS / CAÑA DE AZÚCAR: Vigor verde=${vegTxt}, Monocultivo=${monoPct ?? "N/D"}%, Focos=${focos}, Humo=${humo}%.`;
  } else if (regLow.includes("monocultivo") || regLow.includes("pampeana")) {
    diagnosticoBioma = `NÚCLEO AGRÍCOLA PAMPEANO: Homogeneidad=${monoPct ?? "N/D"}%, Estrés/Barbecho=${estTxt}, NDVI=${ndviActual ?? "N/D"}.`;
  } else if (regLow.includes("amaz") || regLow.includes("pantanal")) {
    diagnosticoBioma = `BORDE SUR AMAZÓNICO Y PANTANAL: Biomasa verde=${vegTxt}, Focos ígneos=${focos}, Humo=${humo}%.`;
  } else if (regLow.includes("atacama")) {
    diagnosticoBioma = `DESIERTO DE ATACAMA Y SALARES: Hiperaridez=${estTxt}, Polvo=${polvo}%, Nubosidad=${metricas.cobertura_nubosa_pct ?? "N/D"}%.`;
  } else if (regLow.includes("glaciar") || regLow.includes("patagonia")) {
    diagnosticoBioma = `GLACIARES PATAGÓNICOS / PATAGONIA: Cobertura nival/glaciar=${nieveTxt}, Nubosidad=${metricas.cobertura_nubosa_pct ?? "N/D"}%.`;
  } else {
    diagnosticoBioma = `DIAGNÓSTICO REGIONAL (${nombreRegion}): Vegetación vigorosa=${vegTxt}, Estrés/Aridez=${estTxt}, Focos=${focos}, Nieve/Hielo=${nieveTxt}.`;
  }

  if (!eventosConfirmados.length) {
    eventosConfirmados.push("Sin eventos satelitales ambientales extremos (nubes tóxicas, tormentas de polvo o quemas masivas) confirmados.");
  }

  return {
    diagnostico_bioma: diagnosticoBioma,
    comparativa_pasado: comparativaPasado,
    eventos_confirmados: eventosConfirmados,
  };
}

function construirSeriesHorarias72h(meteoRaw, idxNow) {
  if (!meteoRaw || !meteoRaw.hourly) return {};
  const hourly = meteoRaw.hourly;
  const times = hourly.time || [];
  const end = Math.min(times.length, idxNow + 72);
  return {
    time: times.slice(idxNow, end),
    temperature_2m: (hourly.temperature_2m || []).slice(idxNow, end),
    apparent_temperature: (hourly.apparent_temperature || []).slice(idxNow, end),
    precipitation: (hourly.precipitation || []).slice(idxNow, end),
    precipitation_probability: (hourly.precipitation_probability || []).slice(idxNow, end),
    pressure_msl: (hourly.pressure_msl || []).slice(idxNow, end),
    wind_speed_10m: (hourly.wind_speed_10m || []).slice(idxNow, end),
    wind_gusts_10m: (hourly.wind_gusts_10m || []).slice(idxNow, end),
    wind_direction_10m: (hourly.wind_direction_10m || []).slice(idxNow, end),
    cape: (hourly.cape || []).slice(idxNow, end),
    relative_humidity_2m: (hourly.relative_humidity_2m || []).slice(idxNow, end),
    uv_index: (hourly.uv_index || []).slice(idxNow, end),
  };
}

/* ==========================================================================
   Generación en Cliente de Dashboard PNG, Mosaico 24 Bandas y Reporte HTML
   ========================================================================== */
function canvasToBlobAndDataUrl(canvas) {
  return new Promise((resolve) => {
    const dataUrl = canvas.toDataURL("image/png");
    canvas.toBlob((blob) => resolve({ blob, dataUrl }), "image/png");
  });
}

function drawPanelAxes(ctx, x, y, w, h, title, labels, yLeft, yRight = null) {
  ctx.fillStyle = "#161b22";
  ctx.strokeStyle = "#30363d";
  ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = "#e6edf3";
  ctx.font = "bold 13px sans-serif";
  ctx.fillText(title, x + 12, y + 20);

  const padL = 44;
  const padR = yRight ? 42 : 16;
  const padT = 34;
  const padB = 34;
  const px = x + padL;
  const py = y + padT;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  ctx.strokeStyle = "rgba(139,148,158,0.24)";
  ctx.setLineDash([3, 3]);
  ctx.font = "10px monospace";
  for (let s = 0; s <= 4; s++) {
    const frac = s / 4;
    const gy = py + ph * (1 - frac);
    ctx.beginPath();
    ctx.moveTo(px, gy);
    ctx.lineTo(px + pw, gy);
    ctx.stroke();

    const valL = yLeft.min + (yLeft.max - yLeft.min) * frac;
    ctx.fillStyle = "#c9d1d9";
    ctx.textAlign = "right";
    ctx.fillText(valL.toFixed(0), px - 6, gy + 3);
    if (yRight) {
      const valR = yRight.min + (yRight.max - yRight.min) * frac;
      ctx.textAlign = "left";
      ctx.fillText(valR.toFixed(0), px + pw + 6, gy + 3);
    }
  }
  ctx.setLineDash([]);

  if (labels && labels.length) {
    const step = Math.max(1, Math.floor(labels.length / 5));
    ctx.fillStyle = "#8b949e";
    ctx.textAlign = "center";
    for (let i = 0; i < labels.length; i += step) {
      const lx = px + (labels.length > 1 ? (i / (labels.length - 1)) * pw : pw / 2);
      ctx.fillText(labels[i], lx, py + ph + 16);
    }
  }
  ctx.textAlign = "left";
  return { px, py, pw, ph };
}

function drawSeriesLine(ctx, box, data, range, color, dashed = false) {
  const n = data.length;
  if (n < 2) return;
  const denom = Math.max(1e-5, range.max - range.min);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    if (v === null || v === undefined || Number.isNaN(v)) continue;
    const cx = box.px + (i / (n - 1)) * box.pw;
    const cy = box.py + box.ph - ((v - range.min) / denom) * box.ph;
    if (!started) {
      ctx.moveTo(cx, cy);
      started = true;
    } else {
      ctx.lineTo(cx, cy);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawSeriesBars(ctx, box, data, range, color) {
  const n = data.length;
  if (!n) return;
  const denom = Math.max(1e-5, range.max - range.min);
  const bw = Math.max(2, (box.pw / n) * 0.65);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.78;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    if (v === null || v === undefined || v <= 0) continue;
    const cx = box.px + (n > 1 ? (i / (n - 1)) * box.pw : box.pw / 2);
    const topY = box.py + box.ph - ((v - range.min) / denom) * box.ph;
    const baseY = box.py + box.ph;
    ctx.fillRect(cx - bw / 2, topY, bw, Math.max(1.5, baseY - topY));
  }
  ctx.globalAlpha = 1.0;
}

async function generarDashboardCanvas(nombreRegion, lat, lon, series72h, predTiempo, clima, amb, tsStr) {
  if (!predTiempo.disponible_nwp || !series72h?.time?.length) return null;

  const W = 1560;
  const H = 840;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0d1117";
  ctx.fillRect(0, 0, W, H);

  const act = predTiempo.actual || {};
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 17px sans-serif";
  ctx.fillText(
    `PREDICTOR METEOROLÓGICO, CLIMÁTICO Y AMBIENTAL — ${nombreRegion} (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
    22,
    30
  );
  ctx.fillStyle = "#8b949e";
  ctx.font = "13px sans-serif";
  ctx.fillText(
    `Actual: ${act.temp_c} °C (${act.condicion}) | Riesgo: ${predTiempo.nivel_riesgo_meteorologico} | ` +
      `Clima: ${clima.estado_hidrico} | Ambiente: ${amb.estado_ambiental} | ${tsStr}`,
    22,
    52
  );

  const pw = 492;
  const ph = 355;
  const gap = 20;
  const topY = 72;
  const labels72 = series72h.time.map((t) => t.slice(5, 16).replace("T", " "));

  const temps = series72h.temperature_2m || [];
  const feels = series72h.apparent_temperature || [];
  const vT = [...temps, ...feels].filter((v) => v !== null && v !== undefined);
  const rT = { min: vT.length ? Math.floor(Math.min(...vT) - 2) : 0, max: vT.length ? Math.ceil(Math.max(...vT) + 2) : 35 };
  const b1 = drawPanelAxes(ctx, 22, topY, pw, ph, "1. Temperatura y Sensación Térmica (72h)", labels72, rT);
  drawSeriesLine(ctx, b1, temps, rT, "#ff7b72", false);
  drawSeriesLine(ctx, b1, feels, rT, "#ffa657", true);

  const rain = series72h.precipitation || [];
  const prob = series72h.precipitation_probability || [];
  const rR = { min: 0, max: Math.max(5, ...rain.map((v) => v || 0)) * 1.2 };
  const rP = { min: 0, max: 100 };
  const b2 = drawPanelAxes(ctx, 22 + pw + gap, topY, pw, ph, "2. Precipitación (mm) y Probabilidad (%)", labels72, rR, rP);
  drawSeriesBars(ctx, b2, rain, rR, "#58a6ff");
  drawSeriesLine(ctx, b2, prob, rP, "#3fb950", false);

  const pres = series72h.pressure_msl || [];
  const gusts = series72h.wind_gusts_10m || [];
  const vP = pres.filter((v) => v !== null && v !== undefined);
  const rPres = { min: vP.length ? Math.floor(Math.min(...vP) - 2) : 995, max: vP.length ? Math.ceil(Math.max(...vP) + 2) : 1030 };
  const rGust = { min: 0, max: Math.max(40, ...gusts.map((v) => v || 0)) * 1.15 };
  const b3 = drawPanelAxes(ctx, 22 + (pw + gap) * 2, topY, pw, ph, "3. Presión Barométrica y Ráfagas (72h)", labels72, rPres, rGust);
  drawSeriesLine(ctx, b3, pres, rPres, "#79c0ff", false);
  drawSeriesLine(ctx, b3, gusts, rGust, "#f0883e", true);

  const row2Y = topY + ph + gap;
  const serieAq = amb.calidad_aire?.serie_72h || {};
  const aqT = (serieAq.time || []).map((t) => t.slice(5, 16).replace("T", " "));
  const aqUs = serieAq.us_aqi || [];
  const aqPm = serieAq.pm2_5 || [];
  const rAqi = { min: 0, max: Math.max(100, ...aqUs.map((v) => v || 0)) * 1.15 };
  const rPm = { min: 0, max: Math.max(25, ...aqPm.map((v) => v || 0)) * 1.2 };
  const b4 = drawPanelAxes(ctx, 22, row2Y, pw, ph, "4. Calidad del Aire (US AQI y PM2.5)", aqT, rAqi, rPm);
  drawSeriesLine(ctx, b4, aqUs, rAqi, "#56d364", false);
  drawSeriesLine(ctx, b4, aqPm, rPm, "#ffa657", true);

  const fH = (clima.fechas_historicas || []).map((f) => f.slice(5));
  const llH = clima.lluvia_diaria_hist || [];
  const etH = clima.et0_diaria_hist || [];
  const rH = { min: 0, max: Math.max(10, ...llH.map((v) => v || 0), ...etH.map((v) => v || 0)) * 1.15 };
  const b5 = drawPanelAxes(ctx, 22 + pw + gap, row2Y, pw, ph, "5. Balance Hídrico Climático (Lluvia vs ET0)", fH, rH);
  drawSeriesBars(ctx, b5, llH, rH, "#388bfd");
  drawSeriesLine(ctx, b5, etH, rH, "#f85149", false);

  const b6X = 22 + (pw + gap) * 2;
  ctx.fillStyle = "#161b22";
  ctx.strokeStyle = "#30363d";
  ctx.fillRect(b6X, row2Y, pw, ph);
  ctx.strokeRect(b6X, row2Y, pw, ph);
  ctx.fillStyle = "#e6edf3";
  ctx.font = "bold 13px sans-serif";
  ctx.fillText("6. Semáforo Integrado (Tiempo, Clima y Ambiente)", b6X + 12, row2Y + 20);

  const riesgoMet = Number(predTiempo.indice_riesgo_meteorologico || 0);
  const riesgoInc = Number(amb.riesgo_incendios?.indice || 0);
  const aqiNorm = Math.min(100, Number(amb.calidad_aire?.us_aqi_actual || 0) * 0.5);
  const estresHid = Math.min(100, Math.max(0, (1.0 - Number(clima.indice_aridez_p_et0 ?? 0.8)) * 100));
  const items = [
    ["Riesgo Meteorológico", riesgoMet],
    ["Peligro de Incendios", riesgoInc],
    ["Estrés Hídrico", estresHid],
    ["Carga Aire (AQI)", aqiNorm],
  ];
  items.forEach(([label, val], idx) => {
    const by = row2Y + 68 + idx * 66;
    ctx.fillStyle = "#c9d1d9";
    ctx.font = "12px sans-serif";
    ctx.fillText(label, b6X + 20, by);
    ctx.fillStyle = "#21262d";
    ctx.fillRect(b6X + 20, by + 8, pw - 95, 22);
    ctx.fillStyle = val >= 65 ? "#f85149" : val >= 35 ? "#d29922" : "#3fb950";
    ctx.fillRect(b6X + 20, by + 8, Math.max(4, ((pw - 95) * Math.min(100, val)) / 100), 22);
    ctx.fillStyle = "#e6edf3";
    ctx.font = "bold 12px monospace";
    ctx.fillText(val.toFixed(1), b6X + pw - 65, by + 23);
  });

  return canvasToBlobAndDataUrl(canvas);
}

async function generarMosaico24Canvas(fullImages, roiImages, bboxPixeles, nombreRegion, valoracionSat, predSat, amb, tsStr) {
  const claves = Object.keys(PRODUCTS_CATALOG).sort();
  if (!Object.keys(roiImages).length) return null;

  const cols = 6;
  const rows = 4;
  const tileW = 280;
  const tileH = 175;
  const headerH = 62;
  const W = cols * tileW + 24;
  const H = rows * tileH + headerH + 16;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0d1117";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText(`GOES-19 (Sector SSA) — Mosaico Multiespectral de 24 Mapas | Región: ${nombreRegion}`, 16, 26);

  const proyStr = Object.entries(predSat.proyecciones || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(" | ");
  ctx.fillStyle = "#8b949e";
  ctx.font = "12px sans-serif";
  ctx.fillText(
    `SEVERIDAD SAT: ${valoracionSat.nivel_alerta} (${valoracionSat.indice_severidad}/100) | ` +
      `PROYECCIÓN [${proyStr}] (${predSat.estado_evolutivo}) | AMBIENTE: ${amb.estado_ambiental} | ${tsStr}`,
    16,
    46
  );

  claves.forEach((clave, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = 12 + c * tileW;
    const y = headerH + r * tileH;
    const boxW = tileW - 10;
    const boxH = tileH - 28;

    ctx.fillStyle = "#161b22";
    ctx.fillRect(x, y + 20, boxW, boxH);
    const titulo = PRODUCTS_CATALOG[clave].titulo;
    ctx.fillStyle = clave === "21_Band13_CleanIR" ? "#00e5ff" : "#e6edf3";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(titulo.slice(0, 34), x + 2, y + 14);

    const img = fullImages[clave];
    const roi = roiImages[clave];
    if (img && roi) {
      if (clave === "21_Band13_CleanIR" && nombreRegion !== REGIONES_INTERES["1"].nombre) {
        ctx.drawImage(img, 0, 0, roi.fullWidth, roi.fullHeight, x, y + 20, boxW, boxH);
        const [bx1, by1, bx2, by2] = bboxPixeles;
        const sx = boxW / roi.fullWidth;
        const sy = boxH / roi.fullHeight;
        ctx.strokeStyle = "#00e5ff";
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x + bx1 * sx, y + 20 + by1 * sy, (bx2 - bx1) * sx, (by2 - by1) * sy);
        ctx.setLineDash([]);
      } else {
        ctx.drawImage(
          img,
          roi.coords[0],
          roi.coords[1],
          roi.width,
          roi.height,
          x,
          y + 20,
          boxW,
          boxH
        );
      }
    } else {
      ctx.fillStyle = "#8b949e";
      ctx.font = "11px sans-serif";
      ctx.fillText("No disponible en NOAA STAR", x + 36, y + 20 + boxH / 2);
    }
  });

  return canvasToBlobAndDataUrl(canvas);
}

function generarReporteHtmlCliente({
  nombreRegion,
  lat,
  lon,
  horizonte,
  predTiempo,
  clima,
  amb,
  metricasSat,
  predSat,
  arqueologia,
  dashDataUrl,
  mosaicDataUrl,
  timestampStr,
}) {
  const act = predTiempo.actual || {};
  const aq = amb.calidad_aire || {};
  const inc = amb.riesgo_incendios || {};
  const baro = predTiempo.tendencia_barometrica || {};

  const alertas = predTiempo.alertas || [];
  const alertasHtml = alertas.length
    ? alertas
        .map(
          (a) =>
            `<div class="alert alert-${a.severidad.toLowerCase()}"><strong>[${escapeHtml(a.severidad)}] ${escapeHtml(a.tipo)}:</strong> ${escapeHtml(a.detalle)}</div>`
        )
        .join("")
    : `<div class="alert alert-ok"><strong>[SIN ALERTAS]</strong> Sin alertas meteorológicas severas activas para las próximas 72h.</div>`;

  const filasNowcast = (predTiempo.nowcasting_6h || [])
    .map(
      (h) =>
        `<tr><td>+${h.offset_h}h (${escapeHtml(String(h.hora).slice(11, 16))})</td>` +
        `<td>${escapeHtml(h.condicion)}</td><td>${h.temp_c} °C (ST ${h.sensacion_c} °C)</td>` +
        `<td>${h.prob_lluvia_pct}% / ${h.lluvia_mm} mm</td><td>${h.viento_kmh} / ráf. ${h.rafagas_kmh} km/h</td>` +
        `<td>${h.presion_hpa} hPa</td><td>${h.cape} J/kg</td></tr>`
    )
    .join("");

  const filasDiario = (predTiempo.pronostico_diario || [])
    .map(
      (d) =>
        `<tr><td><strong>${escapeHtml(d.fecha)}</strong></td><td>${escapeHtml(d.condicion)}</td>` +
        `<td>${d.temp_min_c} °C / ${d.temp_max_c} °C</td><td>${d.lluvia_mm} mm (${d.prob_lluvia_pct}%)</td>` +
        `<td>${d.rafagas_max_kmh} km/h</td><td>UV ${d.uv_max}</td><td>${d.et0_mm} mm</td></tr>`
    )
    .join("");

  const listItems = (arr) => (arr || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");

  const dashHtml = dashDataUrl
    ? `<div class="card"><h2>Dashboard de Predicción (Tiempo, Clima y Ambiente)</h2><img class="chart" src="${dashDataUrl}" alt="Dashboard Predicción"/></div>`
    : "";
  const mosHtml = mosaicDataUrl
    ? `<div class="card"><h2>Mosaico Satelital GOES-19 (24 Productos Multiespectrales)</h2><img class="chart" src="${mosaicDataUrl}" alt="Mosaico GOES-19"/></div>`
    : "";

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pronóstico Meteorológico, Climático y Ambiental — ${escapeHtml(nombreRegion)}</title>
  <style>
    :root { --bg:#0d1117; --card:#161b22; --border:#30363d; --text:#e6edf3; --muted:#8b949e; --accent:#58a6ff; --ok:#3fb950; --warn:#d29922; --danger:#f85149; }
    * { box-sizing: border-box; }
    body { margin:0; padding:24px; background:var(--bg); color:var(--text); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; line-height:1.5; }
    .container { max-width:1280px; margin:0 auto; }
    header { background:linear-gradient(135deg,#161b22,#1c2536); border:1px solid var(--border); border-radius:14px; padding:22px 26px; margin-bottom:18px; }
    h1 { margin:0 0 6px 0; font-size:1.55rem; }
    h2 { margin:0 0 12px 0; font-size:1.15rem; color:var(--accent); }
    .sub { color:var(--muted); font-size:0.92rem; }
    .grid-kpi { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:14px; margin-bottom:18px; }
    .kpi { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }
    .kpi-label { color:var(--muted); font-size:0.82rem; text-transform:uppercase; }
    .kpi-val { font-size:1.55rem; font-weight:700; margin:4px 0; }
    .kpi-sub { font-size:0.85rem; color:var(--muted); }
    .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:18px 20px; margin-bottom:18px; }
    .grid-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(380px,1fr)); gap:16px; }
    .alert { padding:10px 14px; border-radius:8px; margin-bottom:8px; font-size:0.92rem; border-left:4px solid var(--accent); background:#1c2330; }
    .alert-alta { border-left-color:var(--danger); background:rgba(248,81,73,0.12); }
    .alert-moderada { border-left-color:var(--warn); background:rgba(210,153,34,0.12); }
    .alert-ok { border-left-color:var(--ok); background:rgba(63,185,80,0.12); }
    table { width:100%; border-collapse:collapse; font-size:0.9rem; }
    th, td { padding:9px 10px; border-bottom:1px solid var(--border); text-align:left; }
    th { color:var(--muted); font-weight:600; }
    ul { margin:6px 0 0 18px; padding:0; }
    li { margin-bottom:6px; }
    img.chart { width:100%; border-radius:8px; border:1px solid var(--border); }
    footer { color:var(--muted); font-size:0.82rem; text-align:center; margin-top:16px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>Observatorio Meteorológico, Climático y Ambiental — ${escapeHtml(nombreRegion)}</h1>
      <div class="sub">Coordenadas: ${lat.toFixed(4)}, ${lon.toFixed(4)} | Horizonte: ${escapeHtml(horizonte.nombre)} | Generado: ${escapeHtml(timestampStr)} | Fuentes: ${escapeHtml(predTiempo.fuente)} + GOES-19 (${metricasSat.productos_disponibles || 0}/24 mapas)</div>
    </header>
    <div class="card"><h2>Alertas Activas y Síntesis</h2>${alertasHtml}<p style="margin:10px 0 0 0;">${escapeHtml(predTiempo.sintesis || "")}</p></div>
    <div class="grid-kpi">
      <div class="kpi"><div class="kpi-label">Temperatura Actual</div><div class="kpi-val">${act.temp_c ?? "N/D"} °C</div><div class="kpi-sub">Sensación: ${act.sensacion_c ?? "N/D"} °C | ${escapeHtml(act.condicion || "N/D")}</div></div>
      <div class="kpi"><div class="kpi-label">Riesgo Meteorológico</div><div class="kpi-val">${predTiempo.indice_riesgo_meteorologico ?? "N/D"} / 100</div><div class="kpi-sub">${escapeHtml(predTiempo.nivel_riesgo_meteorologico || "N/D")} | ΔP 12h: ${baro.delta_12h_hpa ?? "N/D"} hPa</div></div>
      <div class="kpi"><div class="kpi-label">Calidad del Aire (US AQI)</div><div class="kpi-val">${aq.us_aqi_actual ?? "N/D"}</div><div class="kpi-sub">${escapeHtml(aq.categoria_actual || "N/D")} | PM2.5: ${aq.pm2_5 ?? "N/D"} µg/m³</div></div>
      <div class="kpi"><div class="kpi-label">Peligro de Incendios</div><div class="kpi-val">${inc.indice ?? "N/D"} / 100</div><div class="kpi-sub">Nivel: ${escapeHtml(inc.nivel || "N/D")} | Focos GOES-19: ${inc.focos_satelitales ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Estado Hídrico / Clima</div><div class="kpi-val" style="font-size:1.05rem;">${escapeHtml(clima.estado_hidrico || "N/D")}</div><div class="kpi-sub">Saldo ${clima.dias_historicos || 0}d: ${clima.balance_hist_mm ?? "N/D"} mm | P/ET0: ${clima.indice_aridez_p_et0 ?? "N/D"}</div></div>
    </div>
    ${dashHtml}
    <div class="card"><h2>Nowcasting Horario (Próximas 6 Horas)</h2><table><thead><tr><th>Hora</th><th>Condición</th><th>Temperatura</th><th>Lluvia</th><th>Viento</th><th>Presión</th><th>CAPE</th></tr></thead><tbody>${filasNowcast || '<tr><td colspan="7">Sin datos horarios NWP.</td></tr>'}</tbody></table></div>
    <div class="card"><h2>Pronóstico Meteorológico Extendido (Diario)</h2><table><thead><tr><th>Fecha</th><th>Condición</th><th>Mín / Máx</th><th>Lluvia (Prob.)</th><th>Ráfagas Máx</th><th>UV Máx</th><th>ET0</th></tr></thead><tbody>${filasDiario || '<tr><td colspan="7">Sin datos diarios NWP.</td></tr>'}</tbody></table></div>
    <div class="grid-2">
      <div class="card"><h2>Diagnóstico y Tendencia Climática</h2><p><strong>Tendencia térmica:</strong> ${escapeHtml(clima.tendencia_termica || "N/D")}</p><ul>${listItems(clima.hallazgos)}</ul></div>
      <div class="card"><h2>Estado Ambiental, Aire y Recomendaciones</h2><p><strong>Estado ambiental:</strong> ${escapeHtml(amb.estado_ambiental || "N/D")}</p><ul>${listItems(amb.hallazgos)}</ul><h2 style="margin-top:14px;">Recomendaciones</h2><ul>${listItems(amb.recomendaciones)}</ul></div>
    </div>
    <div class="card"><h2>Teledetección Satelital GOES-19, Bioma y Auditoría</h2><p><strong>Tendencia satelital:</strong> ${escapeHtml(predSat.estado_evolutivo)} | <strong>Cinemática:</strong> ${escapeHtml(predSat.direccion_flujo)} | <strong>Auditoría previa:</strong> ${escapeHtml(predSat.auditoria_anterior?.veredicto_pronostico || "")}</p><p><strong>Bioma:</strong> ${escapeHtml(arqueologia.diagnostico_bioma || "")}</p><ul>${listItems(arqueologia.comparativa_pasado)}${listItems(arqueologia.eventos_confirmados)}</ul></div>
    ${mosHtml}
    <footer>Uso público abierto no comercial — GOES-19 NOAA STAR + Open-Meteo (ECMWF / GFS / CAMS, CC BY 4.0 NC)</footer>
  </div>
</body>
</html>`;
}

async function _construirRespuestaCliente({
  req,
  nombreRegion,
  bboxNorm,
  puntoSsa,
  dentroSsa,
  regionDetectadaId,
  lat,
  lon,
  horizonte,
  meteoRaw,
  aireRaw,
  metricasSat,
  fullImages,
  roiImages,
  bboxPixeles,
  usarArchivoNoaa,
  guardarHistorial,
  generarArchivos,
  isPhase2Pending,
  onProgress,
}) {
  onProgress(74, "Fusionando pronóstico meteorológico, balance hídrico, AQI e histórico NOAA...");
  const valoracionSat = valorarSituacionSatelitalCliente(metricasSat);
  const prediccionTiempo = predecirTiempoCliente(meteoRaw, metricasSat, valoracionSat);
  const estadoClimatico = analizarEstadoClimaticoCliente(meteoRaw, prediccionTiempo, metricasSat);
  const estadoAmbiental = predecirEstadoAmbientalCliente(aireRaw, prediccionTiempo, estadoClimatico, metricasSat);
  const prediccionSat = await ejecutarPrediccionTemporalYAuditoriaCliente({
    nombreRegion,
    bboxNorm,
    lat,
    lon,
    horizonte,
    metricasSat,
    prediccionTiempo,
    roiB13: roiImages["21_Band13_CleanIR"],
    usarArchivoNoaa,
    guardarHistorial,
  });
  const arqueologia = analizarArqueologiaAmbientalCliente(nombreRegion, metricasSat, prediccionSat.serie_temporal);
  const series72h = construirSeriesHorarias72h(meteoRaw, prediccionTiempo.idx_actual_horario || 0);

  const ahora = new Date();
  const timestampStr = `${ahora.getFullYear()}${pad2(ahora.getMonth() + 1)}${pad2(ahora.getDate())}_${pad2(ahora.getHours())}${pad2(ahora.getMinutes())}${pad2(ahora.getSeconds())}`;

  revocarObjectUrls();
  const archivosUrls = {
    dashboard_png: null,
    mosaico_goes19_png: null,
    reporte_html: null,
    prediccion_json: null,
    nombres: {},
  };

  let dashDataUrl = null;
  let mosaicDataUrl = null;
  const reportesSesion = [];

  if (generarArchivos) {
    onProgress(88, "Generando dashboard gráfico, mosaico GOES-19 y reporte HTML en navegador...");
    const dashOut = await generarDashboardCanvas(
      nombreRegion,
      lat,
      lon,
      series72h,
      prediccionTiempo,
      estadoClimatico,
      estadoAmbiental,
      timestampStr
    );
    if (dashOut?.blob) {
      const { url, sizeKb } = crearBlobUrl(dashOut.blob, "image/png");
      const fname = `dashboard_prediccion_${timestampStr}.png`;
      archivosUrls.dashboard_png = url;
      archivosUrls.nombres.dashboard_png = fname;
      dashDataUrl = dashOut.dataUrl;
      reportesSesion.push({ nombre: fname, tipo: "png", tamano_kb: sizeKb, modificado: ahora.toLocaleString("es-AR"), url });
    }

    if (Object.keys(roiImages).length) {
      const mosOut = await generarMosaico24Canvas(
        fullImages,
        roiImages,
        bboxPixeles,
        nombreRegion,
        valoracionSat,
        prediccionSat,
        estadoAmbiental,
        timestampStr
      );
      if (mosOut?.blob) {
        const { url, sizeKb } = crearBlobUrl(mosOut.blob, "image/png");
        const fname = `goes19_ssa_24mapas_${timestampStr}.png`;
        archivosUrls.mosaico_goes19_png = url;
        archivosUrls.nombres.mosaico_goes19_png = fname;
        mosaicDataUrl = mosOut.dataUrl;
        reportesSesion.push({ nombre: fname, tipo: "png", tamano_kb: sizeKb, modificado: ahora.toLocaleString("es-AR"), url });
      }
    }

    const htmlTxt = generarReporteHtmlCliente({
      nombreRegion,
      lat,
      lon,
      horizonte,
      predTiempo: prediccionTiempo,
      clima: estadoClimatico,
      amb: estadoAmbiental,
      metricasSat,
      predSat: prediccionSat,
      arqueologia,
      dashDataUrl,
      mosaicDataUrl,
      timestampStr,
    });
    const htmlInfo = crearBlobUrl(htmlTxt, "text/html;charset=utf-8");
    const htmlFname = `reporte_climatico_${timestampStr}.html`;
    archivosUrls.reporte_html = htmlInfo.url;
    archivosUrls.nombres.reporte_html = htmlFname;
    reportesSesion.push({ nombre: htmlFname, tipo: "html", tamano_kb: htmlInfo.sizeKb, modificado: ahora.toLocaleString("es-AR"), url: htmlInfo.url });
  }

  const { serie_temporal: _omit, ...tendenciaSinSerie } = prediccionSat;
  const respuesta = {
    generado_en: ahora.toISOString(),
    region: nombreRegion,
    coordenadas: {
      lat,
      lon,
      bbox_ssa: bboxNorm,
      punto_ssa: puntoSsa,
      dentro_ssa: dentroSsa,
      region_detectada_id: regionDetectadaId,
    },
    horizonte,
    prediccion_tiempo: prediccionTiempo,
    series_horarias_72h: series72h,
    estado_climatico: estadoClimatico,
    estado_ambiental: estadoAmbiental,
    satelite_goes19: {
      incluido: Boolean(req.incluir_satelite || req.modo_demo),
      metricas: metricasSat,
      valoracion: valoracionSat,
      tendencia: tendenciaSinSerie,
      arqueologia,
    },
    archivos: archivosUrls,
    _fase2Pendiente: Boolean(isPhase2Pending),
  };

  if (generarArchivos) {
    const jsonTxt = JSON.stringify(respuesta, null, 2);
    const jsonInfo = crearBlobUrl(jsonTxt, "application/json;charset=utf-8");
    const jsonFname = `prediccion_integral_${timestampStr}.json`;
    archivosUrls.prediccion_json = jsonInfo.url;
    archivosUrls.nombres.prediccion_json = jsonFname;
    reportesSesion.push({ nombre: jsonFname, tipo: "json", tamano_kb: jsonInfo.sizeKb, modificado: ahora.toLocaleString("es-AR"), url: jsonInfo.url });
    state.clientReportsHistory = reportesSesion;
  }

  onProgress(100, "Predicción completada.");
  return respuesta;
}

async function ejecutarPrediccionCliente(req, onProgress = () => {}, opts = {}) {
  let lat, lon, nombreRegion, bboxNorm;
  if (req.lat !== undefined && req.lat !== null && req.lon !== undefined && req.lon !== null) {
    lat = Number(req.lat);
    lon = Number(req.lon);
    nombreRegion = req.nombre || `Punto (${lat.toFixed(2)}, ${lon.toFixed(2)})`;
    bboxNorm = latlonABboxSsa(lat, lon);
  } else if (req.ciudad) {
    const resC = await buscarCiudadOpenMeteo(req.ciudad, 1);
    if (!resC.length) {
      throw new Error(`No se encontró la ciudad '${req.ciudad}'.`);
    }
    const c = resC[0];
    lat = c.lat;
    lon = c.lon;
    const admin = c.admin1 ? `, ${c.admin1}` : "";
    nombreRegion = c.pais ? `${c.nombre}${admin} (${c.pais})` : c.nombre;
    bboxNorm = latlonABboxSsa(lat, lon);
  } else {
    const reg = REGIONES_INTERES[String(req.region_id || "2")] || REGIONES_INTERES["2"];
    nombreRegion = reg.nombre;
    bboxNorm = reg.bbox;
    lat = reg.lat;
    lon = reg.lon;
  }

  const [, , dentroSsa] = latlonANormSsaRaw(lat, lon);
  const puntoSsa = latlonANormSsa(lat, lon);
  const regionDetectadaId = detectarRegionSsa(lat, lon);
  const horizonte = HORIZONTES_TEMPORALES[String(req.horizonte_id)] || HORIZONTES_TEMPORALES["4"];
  const runToken = opts.runToken || state.activeRunToken;
  const twoPhase = Boolean(opts.twoPhase);

  if (req.modo_demo) {
    onProgress(35, `Generando escenario demo offline para ${nombreRegion}...`);
    const demo = generarDatosDemoCliente(lat, lon, horizonte.dias_pronostico, horizonte.dias_pasados);
    return _construirRespuestaCliente({
      req,
      nombreRegion,
      bboxNorm,
      puntoSsa,
      dentroSsa,
      regionDetectadaId,
      lat,
      lon,
      horizonte,
      meteoRaw: demo.meteoRaw,
      aireRaw: demo.aireRaw,
      metricasSat: demo.metricasSat,
      fullImages: {},
      roiImages: {},
      bboxPixeles: [0, 0, 100, 100],
      usarArchivoNoaa: false,
      guardarHistorial: false,
      generarArchivos: Boolean(req.generar_archivos),
      isPhase2Pending: false,
      onProgress,
    });
  }

  onProgress(18, `Consultando Open-Meteo (ECMWF/GFS + 30d clima + CAMS aire) para ${nombreRegion}...`);
  const [meteoRaw, aireRaw] = await Promise.all([
    obtenerPronosticoMeteorologicoCliente(lat, lon, horizonte.dias_pronostico, horizonte.dias_pasados),
    obtenerCalidadAireCliente(lat, lon, Math.min(5, horizonte.dias_pronostico)),
  ]);

  if (runToken && runToken !== state.activeRunToken) {
    throw new Error("Consulta reemplazada por una más reciente.");
  }

  // Modo rápido de Fase 1: entregar telemetría/gráficos NWP al instante y descargar GOES-19 en segundo plano
  if (req.incluir_satelite && twoPhase && meteoRaw) {
    const metricasBase = analizarMultiespectralCliente({}, lat, lon);
    const respuestaFase1 = await _construirRespuestaCliente({
      req,
      nombreRegion,
      bboxNorm,
      puntoSsa,
      dentroSsa,
      regionDetectadaId,
      lat,
      lon,
      horizonte,
      meteoRaw,
      aireRaw,
      metricasSat: metricasBase,
      fullImages: {},
      roiImages: {},
      bboxPixeles: [0, 0, 100, 100],
      usarArchivoNoaa: false,
      guardarHistorial: false,
      generarArchivos: false,
      isPhase2Pending: true,
      onProgress,
    });

    // Lanzar Fase 2 en segundo plano sin bloquear la UI
    (async () => {
      try {
        const satRes = await descargarProductosNoaaConCacheCliente(bboxNorm, () => {}, runToken);
        if (runToken && runToken !== state.activeRunToken) return;
        const fullImages = satRes.fullImages || {};
        const roiImages = satRes.roiImages || {};
        const bboxPixeles = satRes.bboxPixeles || [0, 0, 100, 100];
        const nProds = Object.keys(fullImages).length;
        const metricasSat = analizarMultiespectralCliente(roiImages, lat, lon);
        const usarArchivoNoaa = nProds > 0;

        const respuestaFase2 = await _construirRespuestaCliente({
          req,
          nombreRegion,
          bboxNorm,
          puntoSsa,
          dentroSsa,
          regionDetectadaId,
          lat,
          lon,
          horizonte,
          meteoRaw,
          aireRaw,
          metricasSat,
          fullImages,
          roiImages,
          bboxPixeles,
          usarArchivoNoaa,
          guardarHistorial: true,
          generarArchivos: Boolean(req.generar_archivos),
          isPhase2Pending: false,
          onProgress: () => {},
        });
        if (runToken && runToken !== state.activeRunToken) return;
        opts.onPhase2Complete?.(respuestaFase2);
      } catch (err2) {
        if (!runToken || runToken === state.activeRunToken) {
          opts.onPhase2Error?.(err2);
        }
      }
    })();

    return respuestaFase1;
  }

  // Camino de 1 sola pasada (sin satélite, modo síncrono, o cuando Open-Meteo falló)
  let metricasSat = analizarMultiespectralCliente({}, lat, lon);
  let fullImages = {};
  let roiImages = {};
  let bboxPixeles = [0, 0, 100, 100];
  let usarArchivoNoaa = false;

  if (req.incluir_satelite) {
    onProgress(42, "Descargando los 24 productos satelitales GOES-19 (NOAA STAR)...");
    const satRes = await descargarProductosNoaaConCacheCliente(bboxNorm, onProgress, runToken);
    if (runToken && runToken !== state.activeRunToken) {
      throw new Error("Consulta reemplazada por una más reciente.");
    }
    fullImages = satRes.fullImages;
    roiImages = satRes.roiImages;
    bboxPixeles = satRes.bboxPixeles;
    const nProds = Object.keys(fullImages).length;
    onProgress(64, `Analizando ${nProds}/24 bandas multiespectrales GOES-19...`);
    metricasSat = analizarMultiespectralCliente(roiImages, lat, lon);
    usarArchivoNoaa = nProds > 0;
  }

  if (!meteoRaw && !Object.keys(fullImages).length) {
    throw new Error("No se pudo conectar con Open-Meteo ni con NOAA STAR. Activa el Modo Demo para probar offline.");
  }

  return _construirRespuestaCliente({
    req,
    nombreRegion,
    bboxNorm,
    puntoSsa,
    dentroSsa,
    regionDetectadaId,
    lat,
    lon,
    horizonte,
    meteoRaw,
    aireRaw,
    metricasSat,
    fullImages,
    roiImages,
    bboxPixeles,
    usarArchivoNoaa,
    guardarHistorial: !req.modo_demo,
    generarArchivos: Boolean(req.generar_archivos),
    isPhase2Pending: false,
    onProgress,
  });
}

/* ==========================================================================
   Renderizado de Todas las Secciones + Nuevos Updates
   ========================================================================== */
function renderAll(data) {
  $("input-lat").value = data.coordenadas.lat.toFixed(2);
  $("input-lon").value = data.coordenadas.lon.toFixed(2);
  $("footer-timestamp").textContent = `Actualizado: ${new Date(data.generado_en).toLocaleString("es-AR")}`;

  renderTiempo(data);
  renderAgroSolar(data);
  renderClima(data);
  renderAmbiente(data);
  renderSatelite(data);
  renderGaleria24Bandas();
  renderDescargasActuales(data);
  if (typeof window.onObservatorioRendered === "function") {
    window.onObservatorioRendered(data);
  }
  if (typeof window.onObservatorioExperiencia === "function") {
    window.onObservatorioExperiencia(data);
  }
}

function renderTiempo(data) {
  const pt = data.prediccion_tiempo;
  const act = pt.actual || {};
  const baro = pt.tendencia_barometrica || {};
  const res72 = pt.resumen_72h || {};
  const aq = data.estado_ambiental?.calidad_aire || {};
  const inc = data.estado_ambiental?.riesgo_incendios || {};

  const alertsEl = $("alerts-container");
  const alertas = pt.alertas || [];
  if (alertas.length) {
    alertsEl.innerHTML = alertas
      .map(
        (a) => `
        <div class="alert-row ${a.severidad.toLowerCase()}">
          <span class="badge ${a.severidad === "ALTA" ? "badge-danger" : "badge-warn"}">${escapeHtml(a.severidad)}</span>
          <div><strong>${escapeHtml(a.tipo)}:</strong> ${escapeHtml(a.detalle)}</div>
        </div>`
      )
      .join("");
  } else {
    alertsEl.innerHTML = `
      <div class="alert-row ok">
        <span class="badge badge-ok">SIN ALERTAS</span>
        <div>Sin alertas meteorológicas severas previstas para las próximas 72 horas.</div>
      </div>`;
  }

  $("hero-location").textContent = `${data.region} · ${data.coordenadas.lat.toFixed(2)}, ${data.coordenadas.lon.toFixed(2)} · Fuente: ${pt.fuente}`;
  $("hero-temp").textContent = act.temp_c !== undefined && act.temp_c !== null ? `${act.temp_c}°` : "--°";
  $("hero-cond").textContent = act.condicion || "Sin lectura";
  $("hero-meta").textContent = `Sensación térmica ${fmt(act.sensacion_c, " °C")} · Nubosidad ${fmt(act.nubosidad_pct, "%")} · CAPE ${fmt(act.cape_actual, " J/kg")}`;

  const riskBadge = $("hero-risk-badge");
  riskBadge.className = `badge ${riskBadgeClass(pt.nivel_riesgo_meteorologico)}`;
  riskBadge.textContent = `${pt.nivel_riesgo_meteorologico} (${pt.indice_riesgo_meteorologico}/100)`;

  $("tel-humedad").textContent = fmt(act.humedad_pct, "%");
  $("tel-rocio").textContent = `Rocío ${fmt(act.punto_rocio_c, " °C")}`;
  $("tel-viento").textContent = `${fmt(act.viento_kmh, " km/h")} ${act.viento_dir_txt || ""}`;
  $("tel-rafagas").textContent = `Ráfagas ${fmt(act.rafagas_kmh, " km/h")}`;
  $("tel-presion").textContent = fmt(act.presion_hpa, " hPa");
  $("tel-baro-delta").textContent = `Δ12h ${baro.delta_12h_hpa !== null && baro.delta_12h_hpa !== undefined ? (baro.delta_12h_hpa >= 0 ? "+" : "") + baro.delta_12h_hpa : "N/D"} hPa`;
  $("tel-lluvia72").textContent = fmt(res72.precipitacion_total_mm, " mm");
  $("tel-prob72").textContent = `Prob. máx ${fmt(res72.prob_lluvia_max_pct, "%")}`;
  $("tel-aqi").textContent = fmt(aq.us_aqi_actual);
  $("tel-aqi-cat").textContent = aq.categoria_actual || "US AQI";
  $("tel-fire").textContent = `${fmt(inc.indice)}/100`;
  $("tel-fire-lvl").textContent = `Nivel ${inc.nivel || "N/D"}`;

  $("baro-interp").textContent = baro.interpretacion || "";

  const nowGrid = $("nowcast-grid");
  const now6 = pt.nowcasting_6h || [];
  if (now6.length) {
    nowGrid.innerHTML = now6
      .map(
        (h) => `
        <div class="nowcast-item">
          <div class="nowcast-hour mono">+${h.offset_h}h · ${escapeHtml(String(h.hora).slice(11, 16))}</div>
          <div class="nowcast-temp mono">${fmt(h.temp_c, "°")}</div>
          <div class="nowcast-cond">${escapeHtml(h.condicion)}</div>
          <div class="nowcast-rain mono">💧 ${fmt(h.prob_lluvia_pct, "%")} · ${fmt(h.lluvia_mm, " mm")}</div>
          <div class="nowcast-wind mono">💨 ${fmt(h.viento_kmh)}/${fmt(h.rafagas_kmh)} km/h</div>
        </div>`
      )
      .join("");
  } else {
    nowGrid.innerHTML = `<div style="color:var(--ink-muted)">Sin datos horarios disponibles.</div>`;
  }

  const daily = pt.pronostico_diario || [];
  $("daily-summary-meta").textContent = `Resumen 72h: Lluvia ${fmt(res72.precipitacion_total_mm, " mm")} · Ráfagas máx ${fmt(res72.rafaga_max_kmh, " km/h")} · UV máx ${fmt(res72.uv_max)}`;

  const tbody = $("daily-table-body");
  if (daily.length) {
    const minAll = Math.min(...daily.map((d) => d.temp_min_c ?? 0));
    const maxAll = Math.max(...daily.map((d) => d.temp_max_c ?? 30));
    const span = Math.max(1, maxAll - minAll);

    tbody.innerHTML = daily
      .map((d) => {
        const leftPct = Math.max(0, ((d.temp_min_c - minAll) / span) * 100);
        const widthPct = Math.max(8, ((d.temp_max_c - d.temp_min_c) / span) * 100);
        const uvCls = d.uv_max >= 8 ? "badge-danger" : d.uv_max >= 6 ? "badge-warn" : "badge-ok";
        return `
          <tr>
            <td class="mono"><strong>${escapeHtml(d.fecha)}</strong></td>
            <td>${escapeHtml(d.condicion)}</td>
            <td>
              <div class="temp-bar-wrap mono">
                <span style="min-width:42px;color:var(--ink-muted)">${fmt(d.temp_min_c, "°")}</span>
                <div class="temp-bar-track"><div class="temp-bar-fill" style="left:${leftPct}%;width:${widthPct}%"></div></div>
                <span style="min-width:42px;font-weight:700">${fmt(d.temp_max_c, "°")}</span>
              </div>
            </td>
            <td class="mono">${fmt(d.lluvia_mm, " mm")} <span style="color:var(--ink-muted)">(${fmt(d.prob_lluvia_pct, "%")})</span></td>
            <td class="mono">${fmt(d.rafagas_max_kmh, " km/h")}</td>
            <td><span class="badge ${uvCls} mono">UV ${fmt(d.uv_max)}</span></td>
            <td class="mono">${fmt(d.et0_mm, " mm")}</td>
          </tr>`;
      })
      .join("");
  } else {
    tbody.innerHTML = `<tr><td colspan="7">Sin datos diarios disponibles.</td></tr>`;
  }

  renderTempRainChart("chart-temp-rain", data.series_horarias_72h);
  renderPresWindChart("chart-pres-wind", data.series_horarias_72h);
  renderWindRoseChart("chart-wind-rose", data.series_horarias_72h);
}

/* ==========================================================================
   Update 5: Rosa de Vientos Polar SVG y Ventana Agro-Ambiental / Solar
   ========================================================================== */
function renderWindRoseChart(containerId, h72) {
  const container = $(containerId);
  const meta = $("wind-rose-meta");
  if (!container) return;

  const dirs = h72?.wind_direction_10m || [];
  const spds = h72?.wind_speed_10m || [];
  const gusts = h72?.wind_gusts_10m || [];
  const validPairs = [];
  for (let i = 0; i < dirs.length; i++) {
    if (dirs[i] !== null && dirs[i] !== undefined) {
      validPairs.push({
        deg: Number(dirs[i]),
        spd: Number(spds[i] ?? 0),
        gust: Number(gusts[i] ?? 0),
      });
    }
  }

  if (!validPairs.length) {
    if (meta) meta.textContent = "Dirección dominante: N/D";
    container.innerHTML = `<div style="color:var(--ink-muted);font-size:0.86rem;">Sin serie direccional de viento disponible.</div>`;
    return;
  }

  const nombres = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const bins = Array.from({ length: 8 }, (_, idx) => ({
    label: nombres[idx],
    count: 0,
    sumSpd: 0,
    maxGust: 0,
  }));

  validPairs.forEach((p) => {
    const bIdx = Math.floor(((p.deg + 22.5) % 360) / 45);
    bins[bIdx].count += 1;
    bins[bIdx].sumSpd += p.spd;
    if (p.gust > bins[bIdx].maxGust) bins[bIdx].maxGust = p.gust;
  });

  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const domBin = bins.reduce((best, cur) => (cur.count > best.count ? cur : best), bins[0]);
  const domPct = Math.round((domBin.count / validPairs.length) * 100);
  const maxGustAll = Math.max(...validPairs.map((p) => p.gust));
  if (meta) {
    meta.textContent = `Dominante: ${domBin.label} (${domPct}%) · Ráfaga pico ${maxGustAll.toFixed(0)} km/h`;
  }

  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 82;

  let rings = "";
  [0.33, 0.66, 1.0].forEach((f) => {
    rings += `<circle cx="${cx}" cy="${cy}" r="${(maxR * f).toFixed(1)}" fill="none" stroke="var(--chart-grid)" stroke-dasharray="3,3" />`;
  });
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(ang) * maxR;
    const y1 = cy + Math.sin(ang) * maxR;
    const x2 = cx - Math.cos(ang) * maxR;
    const y2 = cy - Math.sin(ang) * maxR;
    rings += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--chart-grid)" />`;
  }

  let wedges = "";
  let labelsSvg = "";
  bins.forEach((b, idx) => {
    const centerAng = (-90 + idx * 45) * (Math.PI / 180);
    const lx = cx + Math.cos(centerAng) * (maxR + 16);
    const ly = cy + Math.sin(centerAng) * (maxR + 16) + 4;
    labelsSvg += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--chart-text)" class="mono">${b.label}</text>`;

    if (b.count === 0) return;
    const r = Math.max(12, (b.count / maxCount) * maxR);
    const avgSpd = b.sumSpd / b.count;
    const halfSpread = (16 * Math.PI) / 180;
    const a1 = centerAng - halfSpread;
    const a2 = centerAng + halfSpread;
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy + Math.sin(a1) * r;
    const x2 = cx + Math.cos(a2) * r;
    const y2 = cy + Math.sin(a2) * r;

    const color = avgSpd >= 30 ? "var(--danger)" : avgSpd >= 18 ? "var(--warn)" : "var(--accent)";
    const pct = Math.round((b.count / validPairs.length) * 100);
    wedges += `<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" fill-opacity="0.72" stroke="${color}" stroke-width="1.3"><title>${b.label}: ${pct}% · Vel. media ${avgSpd.toFixed(1)} km/h · Ráfaga máx ${b.maxGust.toFixed(0)} km/h</title></path>`;
  });

  container.innerHTML = `
    <svg width="240" height="240" viewBox="0 0 ${size} ${size}" role="img" aria-label="Rosa de vientos 72h">
      ${rings}
      ${wedges}
      <circle cx="${cx}" cy="${cy}" r="3.5" fill="var(--ink)" />
      ${labelsSvg}
    </svg>`;
}

function renderAgroSolar(data) {
  const act = data.prediccion_tiempo?.actual || {};
  const hoy = data.prediccion_tiempo?.pronostico_diario?.[0] || {};
  const satM = data.satelite_goes19?.metricas || {};
  const vpd = act.vpd_kpa;
  const soil = act.humedad_suelo_m3;
  const elev = satM.elevacion_solar_deg ?? calcularElevacionSolar(data.coordenadas.lat, data.coordenadas.lon);

  $("agro-vpd").textContent = vpd !== null && vpd !== undefined ? `${vpd} kPa` : "N/D";
  $("agro-soil").textContent = soil !== null && soil !== undefined ? `${soil} m³/m³` : "N/D";
  $("agro-sun-uv").textContent = `${fmt(hoy.horas_sol, "h")} / UV ${fmt(hoy.uv_max)}`;
  $("agro-solar-elev").textContent = `Elevación ${fmt(elev, "°")} (${elev >= 8 ? "Diurno" : "Nocturno"})`;

  const badge = $("agro-status-badge");
  let advice = "Condiciones atmosféricas equilibradas para tareas rurales, riego y actividad solar.";
  if (vpd !== null && vpd !== undefined && vpd >= 2.0) {
    badge.className = "badge badge-warn";
    badge.textContent = "DEMANDA EVAPORATIVA ALTA";
    advice = `VPD elevado (${vpd} kPa): alta evapotranspiración y estrés hídrico foliar; evitar pulverizaciones en horas pico de calor.`;
  } else if (soil !== null && soil !== undefined && soil < 0.16) {
    badge.className = "badge badge-warn";
    badge.textContent = "SUELO SECO";
    advice = `Humedad superficial baja (${soil} m³/m³): déficit en la capa radicular superior (0–7 cm).`;
  } else if ((act.viento_kmh || 0) <= 18 && (vpd ?? 0.8) <= 1.5 && (act.lluvia_actual_mm || 0) === 0) {
    badge.className = "badge badge-ok";
    badge.textContent = "VENTANA OPERATIVA ÓPTIMA";
    advice = `Viento calmo/moderado (${fmt(act.viento_kmh, " km/h")}) y VPD favorable (${fmt(vpd, " kPa")}): ventana apta para labores agrícolas de precisión.`;
  } else {
    badge.className = "badge badge-info";
    badge.textContent = "CONDICIÓN VARIABLE";
  }
  $("agro-advice").textContent = advice;
}

function renderClima(data) {
  const cl = data.estado_climatico || {};
  $("clima-estado").textContent = cl.estado_hidrico || "N/D";
  $("clima-proyeccion").textContent = cl.proyeccion_hidrica || "";
  const saldo = cl.balance_hist_mm;
  $("clima-saldo").textContent = saldo !== undefined && saldo !== null ? `${saldo >= 0 ? "+" : ""}${saldo} mm` : "N/D";
  $("clima-aridez").textContent = `Relación P/ET0: ${fmt(cl.indice_aridez_p_et0)} (${cl.dias_historicos || 0}d)`;
  $("clima-suelo").textContent = cl.humedad_suelo_m3 !== null && cl.humedad_suelo_m3 !== undefined ? `${cl.humedad_suelo_m3} m³/m³` : "N/D";
  $("clima-lluvia-fut").textContent = `Lluvia 7d prev.: ${fmt(cl.lluvia_fut_7d_mm, " mm")}`;
  const anom = cl.anomalia_termica_fut_c;
  $("clima-anomalia").textContent = anom !== undefined && anom !== null ? `${anom >= 0 ? "+" : ""}${anom} °C` : "N/D";
  $("clima-tendencia").textContent = cl.tendencia_termica || "";

  $("clima-hallazgos").innerHTML = (cl.hallazgos || []).map((h) => `<li>${escapeHtml(h)}</li>`).join("");
  renderHidricoChart("chart-hidrico", cl);
}

function renderAmbiente(data) {
  const amb = data.estado_ambiental || {};
  const aq = amb.calidad_aire || {};
  const inc = amb.riesgo_incendios || {};

  $("amb-estado").textContent = amb.estado_ambiental || "Sin lectura";
  $("amb-dominante").textContent = `Factor principal: ${aq.contaminante_dominante || "Sin dato"}`;
  $("amb-aqi").textContent = `${fmt(aq.us_aqi_actual)} · ${aq.categoria_actual || "Sin dato"}`;
  $("amb-aqi-pico").textContent = `Máximo próximo: ${fmt(aq.us_aqi_pico_72h)} · ${aq.categoria_pico_72h || "Sin dato"}`;
  $("amb-pm").textContent = `${fmt(aq.pm2_5)} / ${fmt(aq.pm10)}`;

  const fireScore = Number(inc.indice || 0);
  $("amb-fire-score").textContent = `${fireScore} de 100 · ${inc.nivel || "Sin dato"}`;
  const fireBar = $("amb-fire-bar");
  fireBar.style.width = `${Math.min(100, Math.max(0, fireScore))}%`;
  fireBar.style.background = fireScore >= 70 ? "var(--danger)" : fireScore >= 40 ? "var(--warn)" : "var(--ok)";

  const o3 = aq.ozone;
  const no2 = aq.no2;
  const dust = aq.dust;
  $("amb-o3").textContent = fmt(o3);
  $("amb-no2").textContent = fmt(no2);
  $("amb-dust").textContent = fmt(dust, " µg/m³");
  $("amb-aod").textContent = `Turbidez solar ${fmt(aq.aod)}`;

  const setPollutantBadge = (id, val, okMax, warnMax) => {
    const b = $(id);
    if (!b) return;
    if (val === null || val === undefined) {
      b.className = "badge badge-info";
      b.textContent = "Sin lectura";
      return;
    }
    const n = Number(val);
    if (n <= okMax) {
      b.className = "badge badge-ok";
      b.textContent = "Nivel bajo · seguro";
    } else if (n <= warnMax) {
      b.className = "badge badge-warn";
      b.textContent = "Nivel moderado";
    } else {
      b.className = "badge badge-danger";
      b.textContent = "Nivel elevado";
    }
  };
  setPollutantBadge("amb-o3-badge", o3, 100, 160);
  setPollutantBadge("amb-no2-badge", no2, 40, 100);
  setPollutantBadge("amb-dust-badge", dust, 25, 60);

  $("amb-recomendaciones").innerHTML = (amb.recomendaciones || []).map((r) => `<li>${escapeHtml(r)}</li>`).join("");

  // Lectura clara y humana del aire y entorno
  const aqiVal = aq.us_aqi_actual;
  const euVal = aq.eu_aqi_actual;
  const lecturaHumana = [
    `El aire de hoy marca ${fmt(aqiVal)} en la escala internacional estadounidense y ${fmt(euVal)} en la escala europea: esto equivale a una calidad ${(aq.categoria_actual || "aceptable").toLowerCase()}.`,
    `Las partículas finas PM2.5 están en ${fmt(aq.pm2_5, " µg/m³")} y el polvo más grueso PM10 en ${fmt(aq.pm10, " µg/m³")}. Por debajo de 15 µg/m³ de PM2.5 el aire se considera muy limpio.`,
    `El peligro de incendios en la zona se ubica en ${fireScore} sobre 100 (${(inc.nivel || "bajo").toLowerCase()}), con ${inc.focos_satelitales ?? 0} focos de calor detectados desde el espacio.`,
  ];
  if (aq.us_aqi_pico_72h !== null && aq.us_aqi_pico_72h !== undefined) {
    lecturaHumana.push(
      `En los próximos tres días el momento de aire más cargado llegaría a ${aq.us_aqi_pico_72h} (${(aq.categoria_pico_72h || "moderado").toLowerCase()}), impulsado principalmente por ${aq.contaminante_dominante || "partículas urbanas"}.`
    );
  }
  $("amb-hallazgos").innerHTML = lecturaHumana.map((h) => `<li>${escapeHtml(h)}</li>`).join("");

  renderAqiChart("chart-aqi", aq.serie_72h);
}

function renderSatelite(data) {
  const sat = data.satelite_goes19 || {};
  const m = sat.metricas || {};
  const v = sat.valoracion || {};
  const t = sat.tendencia || {};
  const arq = sat.arqueologia || {};
  const dentroSsa = data.coordenadas?.dentro_ssa !== false;

  actualizarRoiOverlay(data.coordenadas.bbox_ssa, data.region, data.coordenadas.punto_ssa, dentroSsa);
  $("sat-solar-info").textContent = `Elevación solar: ${fmt(m.elevacion_solar_deg, "°")} (${m.iluminacion_diurna ? "Diurno" : "Nocturno"}) · Productos: ${m.productos_disponibles || 0}/24`;

  const badge = $("sat-severity-badge");
  badge.className = `badge ${riskBadgeClass(v.nivel_alerta)}`;
  badge.textContent = `${v.nivel_alerta || "N/D"} (${fmt(v.indice_severidad)}/100)`;

  const heroBadge = $("hero-sat-badge");
  if (heroBadge) {
    heroBadge.className = badge.className;
    heroBadge.textContent = badge.textContent;
  }

  $("sat-nubes").textContent = fmt(m.cobertura_nubosa_pct, "%");
  $("sat-rayos").textContent = fmt(m.celdas_electricas);
  $("sat-ndvi").textContent = fmt(m.pseudo_ndvi_medio);
  $("sat-b13").textContent = fmt(m.topes_frios_b13_pct, "%");
  $("sat-focos").textContent = fmt(m.nucleos_calor);
  $("sat-nieve-polvo").textContent = `${fmt(m.nieve_hielo_pct)} / ${fmt(m.polvo_ceniza_pct)}`;

  // Panel satélite en portada (Update 2)
  if ($("hero-sat-nubes")) {
    $("hero-sat-nubes").textContent = fmt(m.cobertura_nubosa_pct, "%");
    $("hero-sat-b13").textContent = fmt(m.topes_frios_b13_pct, "%");
    $("hero-sat-rayos").textContent = fmt(m.celdas_electricas);
    $("hero-sat-ndvi").textContent = fmt(m.pseudo_ndvi_medio);
    $("hero-sat-focos").textContent = fmt(m.nucleos_calor);
    $("hero-sat-solar").textContent = fmt(m.elevacion_solar_deg, "°");
    $("hero-sat-ssa-status").textContent = dentroSsa
      ? `Sector SSA activo · ${m.productos_disponibles || 0}/24 bandas analizadas`
      : "Ubicación fuera de Sector GOES-19 SSA (vista panorámica Cono Sur)";
  }

  const proyTxt = Object.entries(t.proyecciones || {})
    .map(([k, val]) => `${k}: ${val}/100`)
    .join(" · ");
  $("sat-cinematica").textContent = `Evolución: ${t.estado_evolutivo || "N/D"} (${t.pendiente_hr >= 0 ? "+" : ""}${fmt(t.pendiente_hr)} pts/h) · Cinemática: ${t.direccion_flujo || "N/D"} · Proyecciones: ${proyTxt || "N/D"}`;

  $("sat-bioma").textContent = arq.diagnostico_bioma || "";
  $("sat-auditoria").textContent = `Auditoría previa: ${t.auditoria_anterior?.veredicto_pronostico || "N/D"}`;

  const listaEv = [...(arq.comparativa_pasado || []), ...(arq.eventos_confirmados || [])];
  $("sat-eventos").innerHTML = listaEv.map((ev) => `<li>${escapeHtml(ev)}</li>`).join("");

  const mosaicUrl = data.archivos?.mosaico_goes19_png;
  if (mosaicUrl) {
    $("card-mosaic").style.display = "block";
    $("img-mosaic").src = mosaicUrl;
    $("link-mosaic-dl").href = mosaicUrl;
    if (data.archivos?.nombres?.mosaico_goes19_png) {
      $("link-mosaic-dl").setAttribute("download", data.archivos.nombres.mosaico_goes19_png);
    } else {
      $("link-mosaic-dl").removeAttribute("download");
    }
  } else {
    $("card-mosaic").style.display = "none";
  }
}

function cambiarBandaSatelital(clave, forzar = false) {
  state.activeBand = clave;
  state.satAttemptStage = 0;
  state.heroSatAttemptStage = 0;

  const prod = state.config?.productos_satelite?.find((p) => p.clave === clave);
  const titulo = prod ? prod.titulo : clave;

  $("select-sat-band").value = clave;
  document.querySelectorAll("#sat-presets .sat-chip, #hero-sat-presets .sat-chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.band === clave);
  });
  document.querySelectorAll("#sat-live-gallery .sat-gallery-card").forEach((card) => {
    card.classList.toggle("active", card.dataset.band === clave);
  });

  $("sat-band-label").textContent = titulo;
  if ($("hero-sat-band-label")) $("hero-sat-band-label").textContent = titulo;

  const stage = $("sat-stage");
  stage.classList.remove("error");
  stage.classList.add("loading");
  $("sat-loading-spinner").style.display = "block";
  $("btn-sat-retry").style.display = "none";
  $("sat-loading-text").textContent = `Descargando ${titulo}...`;

  const heroStage = $("hero-sat-stage");
  if (heroStage) heroStage.classList.add("loading");

  const img = $("sat-live-img");
  const heroImg = $("hero-sat-img");
  const zoomImg = $("hero-roi-zoom-img");
  const cacheBust = forzar ? Date.now() : Math.floor(Date.now() / 120000);

  let targetUrl;
  if (state.backendAvailable && prod?.url_proxy) {
    const base = prod.url_proxy.startsWith("/") ? prod.url_proxy : `/${prod.url_proxy}`;
    targetUrl = `${base}?t=${cacheBust}`;
  } else if (prod?.url_noaa) {
    state.satAttemptStage = 1;
    state.heroSatAttemptStage = 1;
    targetUrl = `${prod.url_noaa}?t=${cacheBust}`;
  } else {
    targetUrl = `${PRODUCTS_CATALOG[clave].url}?t=${cacheBust}`;
  }

  img.crossOrigin = "anonymous";
  img.src = targetUrl;
  if (heroImg) {
    heroImg.crossOrigin = "anonymous";
    heroImg.src = targetUrl;
  }
  if (zoomImg) {
    zoomImg.src = prod?.url_noaa_med ? `${prod.url_noaa_med}?t=${cacheBust}` : targetUrl;
  }
}

function aplicarRecorteZoomRoi(imgEl, bbox) {
  if (!imgEl || !bbox || bbox.length !== 4) return;
  const [x1, y1, x2, y2] = bbox;
  const wFrac = Math.max(0.05, x2 - x1);
  const hFrac = Math.max(0.05, y2 - y1) * 0.962;
  imgEl.style.width = `${(100 / wFrac).toFixed(2)}%`;
  imgEl.style.height = `${(100 / hFrac).toFixed(2)}%`;
  imgEl.style.left = `${(-x1 * 100 / wFrac).toFixed(2)}%`;
  imgEl.style.top = `${(-(y1 * 0.962) * 100 / hFrac).toFixed(2)}%`;
}

function actualizarRoiOverlay(bbox, nombre, puntoSsa = null, dentroSsa = true) {
  if (!bbox || bbox.length !== 4) return;
  const [x1, y1, x2, y2] = bbox;
  const yScale = 0.962;
  const mostrar = $("chk-show-roi").checked && dentroSsa;

  const boxPairs = [
    [$("sat-roi-box"), $("sat-roi-tag"), $("sat-point-dot")],
    [$("hero-sat-roi-box"), $("hero-sat-roi-tag"), $("hero-sat-point-dot")],
  ];

  boxPairs.forEach(([box, tag, dot]) => {
    if (!box) return;
    box.style.display = mostrar ? "block" : "none";
    box.style.left = `${(x1 * 100).toFixed(2)}%`;
    box.style.top = `${(y1 * yScale * 100).toFixed(2)}%`;
    box.style.width = `${((x2 - x1) * 100).toFixed(2)}%`;
    box.style.height = `${((y2 - y1) * yScale * 100).toFixed(2)}%`;
    if (tag) tag.textContent = `ROI · ${nombre}`;

    if (dot) {
      if (puntoSsa && puntoSsa.length === 2 && dentroSsa && mostrar) {
        dot.style.display = "block";
        dot.style.left = `${(puntoSsa[0] * 100).toFixed(2)}%`;
        dot.style.top = `${(puntoSsa[1] * yScale * 100).toFixed(2)}%`;
      } else {
        dot.style.display = "none";
      }
    }
  });

  // Zoom en vivo del recorte ROI en Portada (Update 2)
  const zoomImg = $("hero-roi-zoom-img");
  const zoomDot = $("hero-roi-zoom-dot");
  if (zoomImg) {
    const zoomBox = dentroSsa ? bbox : [0.0, 0.0, 1.0, 1.0];
    aplicarRecorteZoomRoi(zoomImg, zoomBox);
    if (zoomDot) {
      if (puntoSsa && puntoSsa.length === 2 && dentroSsa) {
        const relX = (puntoSsa[0] - zoomBox[0]) / Math.max(0.05, zoomBox[2] - zoomBox[0]);
        const relY = (puntoSsa[1] - zoomBox[1]) / Math.max(0.05, zoomBox[3] - zoomBox[1]);
        zoomDot.style.display = "block";
        zoomDot.style.left = `${Math.max(0, Math.min(100, relX * 100)).toFixed(2)}%`;
        zoomDot.style.top = `${Math.max(0, Math.min(100, relY * 100)).toFixed(2)}%`;
      } else {
        zoomDot.style.display = "none";
      }
    }
  }
}

/* ==========================================================================
   Update 3: Galería Interactiva en Vivo de las 24 Bandas GOES-19
   ========================================================================== */
function renderGaleria24Bandas() {
  const grid = $("sat-live-gallery");
  if (!grid) return;

  const productos = state.config?.productos_satelite || DEFAULT_CONFIG.productos_satelite;
  const cat = state.galleryCategory || "all";
  const filtrados = cat === "all" ? productos : productos.filter((p) => p.cat === cat);

  const cropRoi = Boolean($("chk-gallery-crop-roi")?.checked);
  const dentroSsa = state.lastData?.coordenadas?.dentro_ssa !== false;
  const bbox = state.lastData?.coordenadas?.bbox_ssa || REGIONES_INTERES["2"].bbox;
  const cacheBust = Math.floor(Date.now() / 180000);

  grid.innerHTML = filtrados
    .map((prod) => {
      const thumbUrl = prod.url_noaa_med ? `${prod.url_noaa_med}?t=${cacheBust}` : `${prod.url_noaa}?t=${cacheBust}`;
      const isActive = prod.clave === state.activeBand;
      let imgStyle = "";
      let roiBoxHtml = "";

      if (cropRoi && dentroSsa) {
        const [x1, y1, x2, y2] = bbox;
        const wFrac = Math.max(0.05, x2 - x1);
        const hFrac = Math.max(0.05, y2 - y1) * 0.962;
        imgStyle = `style="width:${(100 / wFrac).toFixed(2)}%;height:${(100 / hFrac).toFixed(2)}%;left:${(-x1 * 100 / wFrac).toFixed(2)}%;top:${(-(y1 * 0.962) * 100 / hFrac).toFixed(2)}%;"`;
      } else if (dentroSsa) {
        const [x1, y1, x2, y2] = bbox;
        roiBoxHtml = `<span class="sat-gallery-roi" style="left:${(x1 * 100).toFixed(1)}%;top:${(y1 * 96.2).toFixed(1)}%;width:${((x2 - x1) * 100).toFixed(1)}%;height:${((y2 - y1) * 96.2).toFixed(1)}%;"></span>`;
      }

      return `
        <button class="sat-gallery-card ${isActive ? "active" : ""}" type="button" data-band="${escapeHtml(prod.clave)}" title="Ampliar ${escapeHtml(prod.titulo)}">
          <div class="sat-gallery-thumb ${cropRoi && dentroSsa ? "cropped" : ""}">
            <img src="${escapeHtml(thumbUrl)}" data-fallback="${escapeHtml(prod.url_noaa)}?t=${cacheBust}" alt="${escapeHtml(prod.titulo)}" loading="lazy" ${imgStyle} />
            ${roiBoxHtml}
          </div>
          <div class="sat-gallery-info">
            <span class="sat-gallery-title">${escapeHtml(prod.titulo)}</span>
            <span class="badge badge-info mono">${escapeHtml(prod.tag || "GOES")}</span>
          </div>
        </button>`;
    })
    .join("");

  grid.querySelectorAll("img").forEach((im) => {
    im.addEventListener("error", () => {
      if (!im.dataset.retried && im.dataset.fallback) {
        im.dataset.retried = "1";
        im.src = im.dataset.fallback;
      }
    });
  });
}

function renderDescargasActuales(data) {
  const wrap = $("current-downloads");
  const arch = data.archivos || {};
  const nombres = arch.nombres || {};

  // 1. Tablero Visual de Telemetría (estilo Grafana integrado)
  const board = $("report-grafana-board");
  if (board) {
    const riesgoMet = Number(data.prediccion_tiempo?.indice_riesgo_meteorologico ?? 0);
    const aqi = Number(data.estado_ambiental?.calidad_aire?.us_aqi_actual ?? 0);
    const fire = Number(data.estado_ambiental?.riesgo_incendios?.indice ?? 0);
    const bal7 = Number(data.estado_climatico?.balance_fut_7d_mm ?? 0);
    const satProds = Number(data.satelite_goes19?.metricas?.productos_disponibles ?? 0);
    const cards = [
      {
        titulo: "Riesgo Atmosférico",
        val: `${riesgoMet.toFixed(0)} / 100`,
        pct: Math.min(100, Math.max(4, riesgoMet)),
        cls: riesgoMet >= 65 ? "danger" : riesgoMet >= 38 ? "warn" : "ok",
        nota: data.prediccion_tiempo?.nivel_riesgo_meteorologico || "Estable",
      },
      {
        titulo: "Calidad del Aire · US AQI",
        val: `${aqi || "--"}`,
        pct: Math.min(100, Math.max(6, (aqi / 200) * 100)),
        cls: aqi > 150 ? "danger" : aqi > 100 ? "warn" : aqi > 50 ? "info" : "ok",
        nota: data.estado_ambiental?.calidad_aire?.categoria_actual || "Aceptable",
      },
      {
        titulo: "Peligro de Incendios",
        val: `${fire.toFixed(0)} / 100`,
        pct: Math.min(100, Math.max(4, fire)),
        cls: fire >= 65 ? "danger" : fire >= 38 ? "warn" : "ok",
        nota: data.estado_ambiental?.riesgo_incendios?.nivel || "Bajo",
      },
      {
        titulo: "Balance de Agua · 7 días",
        val: `${bal7 >= 0 ? "+" : ""}${bal7.toFixed(1)} mm`,
        pct: Math.min(100, Math.max(8, 50 + bal7)),
        cls: bal7 < -18 ? "danger" : bal7 < -5 ? "warn" : "ok",
        nota: bal7 >= 0 ? "Lluvia cubre la demanda" : "Déficit hídrico previsto",
      },
    ];

    board.innerHTML = cards
      .map(
        (c) => `
      <div class="grafana-tile">
        <div class="grafana-tile-head">
          <span>${escapeHtml(c.titulo)}</span>
          <span class="badge badge-${c.cls}">${escapeHtml(c.nota)}</span>
        </div>
        <div class="grafana-tile-val mono">${escapeHtml(c.val)}</div>
        <div class="grafana-bar-track">
          <div class="grafana-bar-fill meter-${c.cls}" style="width:${c.pct.toFixed(0)}%"></div>
        </div>
      </div>`
      )
      .join("");

    const meta = $("report-grafana-meta");
    if (meta) {
      meta.textContent = `${data.region || "Ubicación actual"} · ${new Date(data.generado_en || Date.now()).toLocaleString("es-AR")} · Satélite GOES-19: ${satProds} vistas analizadas`;
    }
  }

  // 2. Vista previa integrada del Dashboard Gráfico de 6 paneles (sin descargar)
  const dashWrap = $("report-dash-preview-wrap");
  const dashImg = $("report-dash-img");
  const dashEmpty = $("report-dash-empty");
  if (dashWrap && dashImg && dashEmpty) {
    if (arch.dashboard_png) {
      dashImg.src = arch.dashboard_png;
      dashImg.style.display = "block";
      dashEmpty.style.display = "none";
    } else {
      dashImg.style.display = "none";
      dashEmpty.style.display = "block";
      dashEmpty.textContent = data._fase2Pendiente
        ? "Generando el tablero visual de 6 gráficos en segundo plano..."
        : "El tablero visual se genera al completar el análisis con satélite.";
    }
  }

  // 3. Visor integrado del Informe HTML completo (sin forzar descarga)
  const htmlFrame = $("report-html-iframe");
  const htmlWrap = $("report-html-preview-wrap");
  const btnHtmlPreview = $("btn-toggle-html-preview");
  if (htmlFrame && htmlWrap && btnHtmlPreview) {
    if (arch.reporte_html) {
      btnHtmlPreview.style.display = "inline-flex";
      if (htmlFrame.dataset.url !== arch.reporte_html) {
        htmlFrame.dataset.url = arch.reporte_html;
        if (htmlWrap.style.display !== "none") {
          htmlFrame.src = arch.reporte_html;
        }
      }
      if (!btnHtmlPreview.dataset.bound) {
        btnHtmlPreview.dataset.bound = "1";
        btnHtmlPreview.addEventListener("click", () => {
          const visible = htmlWrap.style.display !== "none";
          if (visible) {
            htmlWrap.style.display = "none";
            btnHtmlPreview.textContent = "👁️ Leer Informe Completo aquí";
          } else {
            htmlFrame.src = htmlFrame.dataset.url || "";
            htmlWrap.style.display = "block";
            btnHtmlPreview.textContent = "Ocultar Informe Completo";
          }
        });
      }
    } else {
      btnHtmlPreview.style.display = "none";
      htmlWrap.style.display = "none";
    }
  }

  // 4. Botones honestos: Ver en pestaña nueva (SIN download) vs Descargar archivo (CON download)
  const subtitle = $("downloads-subtitle");
  if (subtitle) {
    subtitle.textContent =
      "Podés leer los gráficos e informes directamente arriba, abrirlos en una pestaña nueva o descargarlos para guardarlos.";
  }

  const actions = [];
  if (arch.reporte_html) {
    actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(arch.reporte_html)}" target="_blank" rel="noopener">↗ Abrir Informe en pestaña nueva</a>`);
    actions.push(`<a class="btn btn-ghost btn-sm" href="${escapeHtml(arch.reporte_html)}" download="${escapeHtml(nombres.reporte_html || "informe_climatico.html")}">⬇️ Descargar HTML</a>`);
  }
  if (arch.dashboard_png) {
    actions.push(`<a class="btn btn-ghost btn-sm" href="${escapeHtml(arch.dashboard_png)}" download="${escapeHtml(nombres.dashboard_png || "dashboard_climatico.png")}">⬇️ Descargar Dashboard PNG</a>`);
  }
  if (arch.mosaico_goes19_png) {
    actions.push(`<a class="btn btn-ghost btn-sm" href="${escapeHtml(arch.mosaico_goes19_png)}" target="_blank" rel="noopener">↗ Ver Mosaico Satelital</a>`);
    actions.push(`<a class="btn btn-ghost btn-sm" href="${escapeHtml(arch.mosaico_goes19_png)}" download="${escapeHtml(nombres.mosaico_goes19_png || "mosaico_goes19.png")}">⬇️ Descargar Mosaico PNG</a>`);
  }
  if (arch.prediccion_json) {
    actions.push(`<a class="btn btn-ghost btn-sm" href="${escapeHtml(arch.prediccion_json)}" download="${escapeHtml(nombres.prediccion_json || "datos_prediccion.json")}">⬇️ Descargar Datos JSON</a>`);
  }

  if (wrap) {
    wrap.innerHTML = actions.length
      ? actions.join("")
      : `<span style="color:var(--ink-muted);font-size:0.86rem;">Los archivos descargables se habilitarán apenas termine la sincronización.</span>`;
  }
}

async function cargarHistorialYReportes() {
  try {
    let hData = { regiones: {} };
    let files = [];

    if (state.backendAvailable) {
      const [hResp, rResp] = await Promise.all([fetch("api/historial"), fetch("api/reportes-lista")]);
      hData = await hResp.json();
      const rData = await rResp.json();
      files = rData.archivos || [];
    } else {
      hData = { regiones: leerHistorialLocal() };
      files = state.clientReportsHistory || [];
    }

    const filas = [];
    Object.entries(hData.regiones || {}).forEach(([region, regs]) => {
      regs.slice(-6).reverse().forEach((reg) => {
        const proys = Object.entries(reg.proyecciones_emitidas || {})
          .map(([k, v]) => `${k}: ${v}`)
          .join(" · ");
        filas.push(`
          <tr>
            <td><strong>${escapeHtml(region)}</strong></td>
            <td class="mono">${escapeHtml(String(reg.timestamp).slice(0, 16).replace("T", " "))}</td>
            <td class="mono">${fmt(reg.indice_riesgo ?? reg.indice_severidad)}/100</td>
            <td class="mono">${fmt(reg.temp_actual_c, " °C")}</td>
            <td class="mono" style="color:var(--ink-muted)">${escapeHtml(proys || "N/D")}</td>
          </tr>`);
      });
    });

    $("history-table-body").innerHTML = filas.length
      ? filas.slice(0, 20).join("")
      : `<tr><td colspan="5">Sin registros históricos todavía.</td></tr>`;

    $("files-grid").innerHTML = files.length
      ? files
          .map(
            (f) => `
            <a class="file-card" href="${escapeHtml(f.url)}" target="_blank" rel="noopener"${state.backendAvailable ? "" : ` download="${escapeHtml(f.nombre)}"`}>
              <div class="file-name mono">${escapeHtml(f.nombre)}</div>
              <div class="file-meta mono">
                <span class="badge badge-info">${escapeHtml(f.tipo)}</span>
                <span>${f.tamano_kb} KB · ${escapeHtml(f.modificado)}</span>
              </div>
            </a>`
          )
          .join("")
      : `<div style="color:var(--ink-muted)">Sin reportes generados todavía.</div>`;
  } catch {
    // Silencioso si no se pudo refrescar
  }
}

/* ==========================================================================
   Gráficos SVG Interactivos (sin dependencias externas)
   ========================================================================== */
function buildSvgChart(containerId, config) {
  const container = $(containerId);
  if (!container) return;
  const { labels, series, yLeft, yRight, tooltipFormatter, bands } = config;
  if (!labels || !labels.length) {
    container.innerHTML = `<div style="padding:48px 0;text-align:center;color:var(--ink-muted);font-size:0.86rem;">Sin serie temporal disponible.</div>`;
    return;
  }

  const W = 640;
  const H = 245;
  const pad = { top: 18, right: yRight ? 46 : 16, bottom: 34, left: 46 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const n = labels.length;

  const xPos = (i) => pad.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const yScale = (val, range) => {
    const denom = Math.max(1e-5, range.max - range.min);
    return pad.top + plotH - ((val - range.min) / denom) * plotH;
  };

  let bandsHtml = "";
  if (Array.isArray(bands) && bands.length) {
    bands.forEach((b) => {
      const lo = Math.max(yLeft.min, b.from);
      const hi = Math.min(yLeft.max, b.to);
      if (hi <= lo) return;
      const yTop = yScale(hi, yLeft);
      const yBot = yScale(lo, yLeft);
      const bh = Math.max(0, yBot - yTop);
      bandsHtml += `<rect x="${pad.left}" y="${yTop.toFixed(1)}" width="${plotW}" height="${bh.toFixed(1)}" fill="${b.color}" opacity="${b.opacity ?? 0.14}" />`;
      if (b.label && bh >= 16) {
        bandsHtml += `<text x="${pad.left + 6}" y="${(yTop + 12).toFixed(1)}" font-size="9.5" font-weight="600" fill="${b.textColor || b.color}" opacity="0.92">${escapeHtml(b.label)}</text>`;
      }
    });
  }

  let gridHtml = "";
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const frac = s / steps;
    const y = pad.top + plotH * (1 - frac);
    const valL = yLeft.min + (yLeft.max - yLeft.min) * frac;
    gridHtml += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--chart-grid)" stroke-dasharray="3,3" />`;
    gridHtml += `<text x="${pad.left - 7}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--chart-text)" class="mono">${valL.toFixed(yLeft.decimals ?? 0)}</text>`;
    if (yRight) {
      const valR = yRight.min + (yRight.max - yRight.min) * frac;
      gridHtml += `<text x="${W - pad.right + 7}" y="${y + 4}" text-anchor="start" font-size="10.5" fill="var(--chart-text)" class="mono">${valR.toFixed(yRight.decimals ?? 0)}</text>`;
    }
  }

  const xStep = Math.max(1, Math.floor(n / 6));
  let xTicksHtml = "";
  for (let i = 0; i < n; i += xStep) {
    xTicksHtml += `<text x="${xPos(i)}" y="${H - 10}" text-anchor="middle" font-size="10" fill="var(--chart-text)" class="mono">${escapeHtml(labels[i])}</text>`;
  }

  let shapesHtml = "";
  series.forEach((s) => {
    const range = s.axis === "right" && yRight ? yRight : yLeft;
    if (s.type === "bar") {
      const barW = Math.max(2.5, (plotW / n) * 0.65);
      s.data.forEach((v, i) => {
        if (v === null || v === undefined || v <= 0) return;
        const yTop = yScale(v, range);
        const yBase = yScale(range.min, range);
        shapesHtml += `<rect x="${xPos(i) - barW / 2}" y="${yTop}" width="${barW}" height="${Math.max(1.5, yBase - yTop)}" fill="${s.color}" opacity="0.72" rx="1.5" />`;
      });
    } else {
      const pts = s.data
        .map((v, i) => (v !== null && v !== undefined ? `${xPos(i).toFixed(1)},${yScale(v, range).toFixed(1)}` : null))
        .filter(Boolean);
      if (pts.length > 1) {
        shapesHtml += `<polyline fill="none" stroke="${s.color}" stroke-width="${s.width || 2.1}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} points="${pts.join(" ")}" stroke-linejoin="round" stroke-linecap="round" />`;
      }
    }
  });

  container.innerHTML = `
    <div class="chart-tooltip mono"></div>
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      ${bandsHtml}
      ${gridHtml}
      ${xTicksHtml}
      ${shapesHtml}
      <line class="crosshair" x1="0" y1="${pad.top}" x2="0" y2="${H - pad.bottom}" stroke="var(--accent)" stroke-width="1" stroke-dasharray="3,2" opacity="0" />
      <rect class="hit-area" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
    </svg>`;

  const svg = container.querySelector("svg");
  const hit = container.querySelector(".hit-area");
  const crosshair = container.querySelector(".crosshair");
  const tooltip = container.querySelector(".chart-tooltip");

  hit.addEventListener("mousemove", (evt) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((evt.clientX - rect.left) / rect.width) * W;
    const idx = Math.max(0, Math.min(n - 1, Math.round(((relX - pad.left) / plotW) * (n - 1))));
    const cx = xPos(idx);
    crosshair.setAttribute("x1", cx);
    crosshair.setAttribute("x2", cx);
    crosshair.setAttribute("opacity", "0.85");
    tooltip.innerHTML = tooltipFormatter(idx);
    tooltip.classList.add("visible");
  });

  hit.addEventListener("mouseleave", () => {
    crosshair.setAttribute("opacity", "0");
    tooltip.classList.remove("visible");
  });
}

function renderTempRainChart(id, h72) {
  if (!h72 || !h72.time || !h72.time.length) {
    buildSvgChart(id, { labels: [] });
    return;
  }
  const temps = h72.temperature_2m || [];
  const feels = h72.apparent_temperature || [];
  const rain = h72.precipitation || [];
  const prob = h72.precipitation_probability || [];
  const validT = [...temps, ...feels].filter((v) => v !== null && v !== undefined);
  const minT = validT.length ? Math.floor(Math.min(...validT) - 2) : 0;
  const maxT = validT.length ? Math.ceil(Math.max(...validT) + 2) : 35;

  buildSvgChart(id, {
    labels: h72.time.map((t) => t.slice(5, 16).replace("T", " ")),
    yLeft: { min: minT, max: maxT, decimals: 0 },
    yRight: { min: 0, max: 100, decimals: 0 },
    series: [
      { type: "bar", axis: "right", color: "var(--chart-rain)", data: rain.map((r) => Math.min(100, (r || 0) * 10)) },
      { type: "line", axis: "right", color: "var(--chart-prob)", data: prob, width: 1.6, dash: "4,3" },
      { type: "line", axis: "left", color: "var(--chart-feels)", data: feels, width: 1.4, dash: "3,3" },
      { type: "line", axis: "left", color: "var(--chart-temp)", data: temps, width: 2.3 },
    ],
    tooltipFormatter: (i) =>
      `<strong>${escapeHtml(h72.time[i].slice(5, 16).replace("T", " "))}</strong><br>` +
      `Temp: ${fmt(temps[i], " °C")} (ST ${fmt(feels[i], " °C")})<br>` +
      `Lluvia: ${fmt(rain[i], " mm")} · Prob: ${fmt(prob[i], "%")}`,
  });
}

function renderPresWindChart(id, h72) {
  if (!h72 || !h72.time || !h72.time.length) {
    buildSvgChart(id, { labels: [] });
    return;
  }
  const pres = h72.pressure_msl || [];
  const gusts = h72.wind_gusts_10m || [];
  const validP = pres.filter((v) => v !== null && v !== undefined);
  const validG = gusts.filter((v) => v !== null && v !== undefined);
  const minP = validP.length ? Math.floor(Math.min(...validP) - 2) : 995;
  const maxP = validP.length ? Math.ceil(Math.max(...validP) + 2) : 1030;
  const maxG = Math.max(40, Math.ceil((validG.length ? Math.max(...validG) : 40) * 1.15));

  buildSvgChart(id, {
    labels: h72.time.map((t) => t.slice(5, 16).replace("T", " ")),
    yLeft: { min: minP, max: maxP, decimals: 0 },
    yRight: { min: 0, max: maxG, decimals: 0 },
    series: [
      { type: "line", axis: "left", color: "var(--chart-pres)", data: pres, width: 2.2 },
      { type: "line", axis: "right", color: "var(--chart-wind)", data: gusts, width: 1.8, dash: "5,3" },
    ],
    tooltipFormatter: (i) =>
      `<strong>${escapeHtml(h72.time[i].slice(5, 16).replace("T", " "))}</strong><br>` +
      `Presión: ${fmt(pres[i], " hPa")}<br>` +
      `Ráfagas: ${fmt(gusts[i], " km/h")}`,
  });
}

function renderHidricoChart(id, cl) {
  if (!cl || !cl.disponible || !cl.fechas_historicas?.length) {
    buildSvgChart(id, { labels: [] });
    return;
  }
  const rain = cl.lluvia_diaria_hist || [];
  const et0 = cl.et0_diaria_hist || [];
  const maxVal = Math.max(10, ...rain.map((v) => v || 0), ...et0.map((v) => v || 0));

  buildSvgChart(id, {
    labels: cl.fechas_historicas.map((f) => f.slice(5)),
    yLeft: { min: 0, max: Math.ceil(maxVal * 1.15), decimals: 0 },
    series: [
      { type: "bar", axis: "left", color: "var(--chart-rain)", data: rain },
      { type: "line", axis: "left", color: "var(--chart-et0)", data: et0, width: 2.2 },
    ],
    tooltipFormatter: (i) =>
      `<strong>${escapeHtml(cl.fechas_historicas[i])}</strong><br>` +
      `Lluvia: ${fmt(rain[i], " mm")}<br>` +
      `ET0: ${fmt(et0[i], " mm")}`,
  });
}

function renderAqiChart(id, serie) {
  if (!serie || !serie.time || !serie.time.length) {
    buildSvgChart(id, { labels: [] });
    return;
  }
  const aqi = serie.us_aqi || [];
  const pm25 = serie.pm2_5 || [];
  const maxAqiVal = Math.max(0, ...aqi.filter((v) => v !== null && v !== undefined));
  const maxAqi = Math.max(160, Math.ceil((maxAqiVal * 1.15) / 20) * 20);
  const maxPm = Math.max(35, ...pm25.filter((v) => v !== null && v !== undefined));
  const nivelAqi = (v) => {
    if (v === null || v === undefined) return "Sin dato";
    if (v <= 50) return "Bueno — aire limpio";
    if (v <= 100) return "Moderado — aceptable";
    if (v <= 150) return "Regular — cuidar sensibles";
    return "Malo — limitar esfuerzo afuera";
  };

  buildSvgChart(id, {
    labels: serie.time.map((t) => t.slice(5, 16).replace("T", " ")),
    yLeft: { min: 0, max: maxAqi, decimals: 0 },
    yRight: { min: 0, max: Math.ceil(maxPm * 1.2), decimals: 0 },
    bands: [
      { from: 0, to: 50, color: "#22c55e", opacity: 0.14, label: "0–50 Bueno · aire limpio" },
      { from: 50, to: 100, color: "#eab308", opacity: 0.13, label: "51–100 Moderado · aceptable" },
      { from: 100, to: 150, color: "#f97316", opacity: 0.14, label: "101–150 Precaución sensibles" },
      { from: 150, to: 500, color: "#ef4444", opacity: 0.15, label: "151+ Malo · aire cargado" },
    ],
    series: [
      { type: "line", axis: "left", color: "var(--chart-aqi)", data: aqi, width: 2.5 },
      { type: "line", axis: "right", color: "var(--chart-pm25)", data: pm25, width: 1.8, dash: "4,3" },
    ],
    tooltipFormatter: (i) =>
      `<strong>${escapeHtml(serie.time[i].slice(5, 16).replace("T", " "))}</strong><br>` +
      `Índice de aire: ${fmt(aqi[i])} (${nivelAqi(aqi[i])})<br>` +
      `Partículas finas PM2.5: ${fmt(pm25[i], " µg/m³")}`,
  });
}

/* ==========================================================================
   Caché Unificada NOAA HTTP/1.1 + Updates 7–12
   ========================================================================== */
function cargarImagenCorsCached(url, timeoutMs = 11000) {
  const now = Date.now();
  const entry = _NOAA_IMG_CACHE.get(url);
  if (entry && now - entry.ts < NOAA_IMG_CACHE_TTL_MS) {
    return entry.promise;
  }

  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      _NOAA_IMG_CACHE.delete(url);
      resolve(null);
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      _NOAA_IMG_CACHE.delete(url);
      resolve(null);
    };
    img.src = url;
  });

  _NOAA_IMG_CACHE.set(url, { ts: now, promise });
  return promise;
}

function _extraerRoiConRespaldo(img, bboxNorm) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  if (typeof extraerRoiDesdeImagen === "function") {
    try {
      const res = extraerRoiDesdeImagen(img, bboxNorm);
      if (res && res.roi && res.bboxPixeles) return res;
      if (res && res.data && res.width && res.height) {
        return {
          roi: res,
          bboxPixeles: res.coords || [0, 0, res.width, res.height],
        };
      }
    } catch {
      // Continuar con recorte directo de respaldo
    }
  }

  const fullW = img.naturalWidth;
  const fullH = img.naturalHeight;
  const utilH = Math.floor(fullH * 0.962);
  const [x1N, y1N, x2N, y2N] = bboxNorm || [0.3, 0.3, 0.6, 0.6];
  const px1 = Math.max(0, Math.min(fullW - 2, Math.floor(x1N * fullW)));
  const py1 = Math.max(0, Math.min(utilH - 2, Math.floor(y1N * utilH)));
  const px2 = Math.max(px1 + 2, Math.min(fullW, Math.ceil(x2N * fullW)));
  const py2 = Math.max(py1 + 2, Math.min(utilH, Math.ceil(y2N * utilH)));
  const w = px2 - px1;
  const h = py2 - py1;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, px1, py1, w, h, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return {
    roi: {
      data: imgData.data,
      width: w,
      height: h,
      fullWidth: fullW,
      fullHeight: utilH,
      coords: [px1, py1, px2, py2],
    },
    bboxPixeles: [px1, py1, px2, py2],
  };
}

async function descargarProductosNoaaConCacheCliente(bboxNorm, onProgress = () => {}, runToken = 0) {
  const priorityOrder = [
    "01_GeoColor",
    "21_Band13_CleanIR",
    "02_GLM_Lightning",
    "07_FireTemp",
    "11_Band03_Veggie",
    "13_Band05_SnowIce",
  ];
  const allKeys = Object.keys(PRODUCTS_CATALOG).sort();
  const orderedKeys = [
    ...priorityOrder.filter((k) => PRODUCTS_CATALOG[k]),
    ...allKeys.filter((k) => !priorityOrder.includes(k)),
  ];

  const fullImages = {};
  const roiImages = {};
  let bboxPixeles = [0, 0, 100, 100];
  const batchSize = 6;

  for (let i = 0; i < orderedKeys.length; i += batchSize) {
    if (runToken && runToken !== state.activeRunToken) break;
    const chunk = orderedKeys.slice(i, i + batchSize);
    await Promise.all(
      chunk.map(async (clave) => {
        const meta = PRODUCTS_CATALOG[clave];
        if (!meta?.url) return;
        const url900 = meta.url.replace(/(?:900x540|1800x1080)\.jpg$/, "900x540.jpg");
        const url1800 = meta.url.replace(/(?:900x540|1800x1080)\.jpg$/, "1800x1080.jpg");
        let img = await cargarImagenCorsCached(url900, 11000);
        if (!img && (!runToken || runToken === state.activeRunToken) && url1800 !== url900) {
          img = await cargarImagenCorsCached(url1800, 11000);
        }
        if (runToken && runToken !== state.activeRunToken) return;
        if (img) {
          const extracted = _extraerRoiConRespaldo(img, bboxNorm);
          if (extracted?.roi) {
            fullImages[clave] = img;
            roiImages[clave] = extracted.roi;
            bboxPixeles = extracted.bboxPixeles;
          }
        }
      })
    );
    const doneCount = Math.min(orderedKeys.length, i + chunk.length);
    const pct = 42 + Math.round((doneCount / orderedKeys.length) * 20);
    onProgress(pct, `Sincronizando bandas GOES-19 (${doneCount}/${orderedKeys.length})...`);
  }

  return { fullImages, roiImages, bboxPixeles };
}

function registrarServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const doRegister = () => navigator.serviceWorker.register("./sw.js").catch(() => {});
  if (document.readyState === "complete") {
    doRegister();
  } else {
    window.addEventListener("load", doRegister, { once: true });
  }
}

function guardarCacheOffline(data) {
  if (!data) return;
  try {
    const copia = {
      ...data,
      archivos: {
        dashboard_png: null,
        mosaico_goes19_png: null,
        reporte_html: null,
        prediccion_json: null,
        nombres: {},
      },
      _fase2Pendiente: false,
      _cached_at: Date.now(),
    };
    localStorage.setItem(LS_LAST_PRED_CACHE, JSON.stringify(copia));
  } catch {
    // Ignorar errores de cuota de almacenamiento
  }
}

function cargarCacheOffline() {
  try {
    const raw = localStorage.getItem(LS_LAST_PRED_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function poblarSelectComparador(config) {
  const sel = $("select-sat-compare-band");
  if (!sel) return;
  const catalog = config?.productos && Object.keys(config.productos).length ? config.productos : PRODUCTS_CATALOG;
  const entries = Object.entries(catalog).sort(([a], [b]) => a.localeCompare(b));
  sel.innerHTML = entries
    .map(([k, v]) => `<option value="${escapeHtml(k)}">${escapeHtml(v.titulo || k)}</option>`)
    .join("");
  if (catalog[state.compareBand]) {
    sel.value = state.compareBand;
  } else if (entries.length) {
    state.compareBand = entries[0][0];
    sel.value = state.compareBand;
  }
}

function bindUpdatesControls() {
  const chkGeo = $("chk-show-geo");
  if (chkGeo) {
    state.showGeo = Boolean(chkGeo.checked);
    chkGeo.addEventListener("change", (e) => {
      state.showGeo = Boolean(e.target.checked);
      renderGeoOverlay("hero-sat-geo-svg", state.lastData);
      renderGeoOverlay("sat-geo-svg", state.lastData);
    });
  }

  const chkCompare = $("chk-sat-compare");
  if (chkCompare) {
    state.compareEnabled = Boolean(chkCompare.checked);
    chkCompare.addEventListener("change", (e) => {
      state.compareEnabled = Boolean(e.target.checked);
      actualizarComparadorAB();
    });
  }

  const selCompare = $("select-sat-compare-band");
  if (selCompare) {
    selCompare.addEventListener("change", (e) => {
      state.compareBand = e.target.value || "21_Band13_CleanIR";
      actualizarComparadorAB();
    });
  }

  const sliderCompare = $("sat-compare-slider");
  if (sliderCompare) {
    state.comparePct = Number(sliderCompare.value) || 50;
    sliderCompare.addEventListener("input", (e) => {
      state.comparePct = Number(e.target.value) || 50;
      actualizarComparadorAB();
    });
  }

  const selCrop = $("select-crop-kc");
  if (selCrop) {
    selCrop.addEventListener("change", () => renderSimuladorCultivo(state.lastData));
  }

  const inpIrrig = $("input-sim-irrigation");
  if (inpIrrig) {
    inpIrrig.addEventListener("input", () => renderSimuladorCultivo(state.lastData));
    inpIrrig.addEventListener("change", () => renderSimuladorCultivo(state.lastData));
  }

  ["hero-sat-img", "sat-live-img", "sat-compare-img"].forEach((imgId) => {
    const el = $(imgId);
    if (el) {
      el.addEventListener("load", () => _SAT_PROBE_CANVASES.delete(el));
    }
  });

  instalarSondaCursor($("hero-sat-stage"), $("hero-sat-img"), $("hero-sat-cursor-probe"));
  instalarSondaCursor($("sat-stage"), $("sat-live-img"), $("sat-cursor-probe"));
}

function renderUpdatesVisuales(data) {
  renderGeoOverlay("hero-sat-geo-svg", data);
  renderGeoOverlay("sat-geo-svg", data);
  actualizarComparadorAB();
  renderCapeUvChart("chart-cape-uv", data?.series_horarias_72h);
  renderSimuladorCultivo(data);
}

function renderGeoOverlay(svgId, data) {
  const svg = $(svgId);
  if (!svg) return;
  if (!state.showGeo) {
    svg.classList.add("hidden");
    svg.style.display = "none";
    svg.innerHTML = "";
    return;
  }
  svg.classList.remove("hidden");
  svg.style.display = "block";

  const paralelos = [-15, -25, -35, -45, -55];
  const meridianos = [-80, -70, -60, -50, -40];
  let linesSvg = "";
  let labelsSvg = "";

  paralelos.forEach((lat) => {
    const pts = [];
    let firstPt = null;
    for (let lon = -85; lon <= -35; lon += 2.5) {
      const [nx, ny, dentro] = latlonANormSsaRaw(lat, lon);
      if (dentro && ny * 0.962 <= 0.96) {
        const x = roundTo(nx * 1000, 1);
        const y = roundTo(ny * 0.962 * 1000, 1);
        pts.push(`${x},${y}`);
        if (!firstPt) firstPt = [x, y];
      }
    }
    if (pts.length > 1) {
      linesSvg += `<polyline fill="none" stroke="rgba(148,163,184,0.34)" stroke-width="1" stroke-dasharray="4,4" points="${pts.join(" ")}" />`;
      if (firstPt) {
        labelsSvg += `<text x="${Math.max(12, firstPt[0] + 6)}" y="${Math.max(18, firstPt[1] - 4)}" fill="rgba(226,232,240,0.72)" font-size="11" font-family="monospace">${Math.abs(lat)}°S</text>`;
      }
    }
  });

  meridianos.forEach((lon) => {
    const pts = [];
    let topPt = null;
    for (let lat = -58; lat <= -12; lat += 2.5) {
      const [nx, ny, dentro] = latlonANormSsaRaw(lat, lon);
      if (dentro && ny * 0.962 <= 0.96) {
        const x = roundTo(nx * 1000, 1);
        const y = roundTo(ny * 0.962 * 1000, 1);
        pts.push(`${x},${y}`);
        topPt = [x, y];
      }
    }
    if (pts.length > 1) {
      linesSvg += `<polyline fill="none" stroke="rgba(148,163,184,0.34)" stroke-width="1" stroke-dasharray="4,4" points="${pts.join(" ")}" />`;
      if (topPt) {
        labelsSvg += `<text x="${Math.min(955, topPt[0] + 4)}" y="${Math.max(22, topPt[1] + 12)}" fill="rgba(226,232,240,0.72)" font-size="11" font-family="monospace">${Math.abs(lon)}°W</text>`;
      }
    }
  });

  const ciudades = [
    { nombre: "Buenos Aires", lat: -34.6037, lon: -58.3816 },
    { nombre: "Córdoba", lat: -31.4201, lon: -64.1888 },
    { nombre: "Mendoza", lat: -32.8895, lon: -68.8458 },
    { nombre: "Tucumán", lat: -26.8083, lon: -65.2176 },
    { nombre: "Neuquén", lat: -38.9516, lon: -68.0591 },
    { nombre: "Bariloche", lat: -41.1335, lon: -71.3103 },
    { nombre: "Ushuaia", lat: -54.8019, lon: -68.303 },
    { nombre: "Santiago", lat: -33.4489, lon: -70.6693 },
    { nombre: "Montevideo", lat: -34.9011, lon: -56.1645 },
    { nombre: "Asunción", lat: -25.2637, lon: -57.5759 },
    { nombre: "São Paulo", lat: -23.5505, lon: -46.6333 },
    { nombre: "La Paz", lat: -16.4897, lon: -68.1193 },
  ];

  let citiesSvg = "";
  ciudades.forEach((c) => {
    const [nx, ny, dentro] = latlonANormSsaRaw(c.lat, c.lon);
    if (!dentro) return;
    const x = roundTo(nx * 1000, 1);
    const y = roundTo(ny * 0.962 * 1000, 1);
    if (y > 955) return;
    citiesSvg +=
      `<circle cx="${x}" cy="${y}" r="3.2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.4" />` +
      `<text x="${Math.min(930, x + 6)}" y="${Math.max(16, y - 4)}" fill="#f8fafc" stroke="rgba(15,23,42,0.88)" stroke-width="3" paint-order="stroke" font-size="12" font-weight="600">${escapeHtml(c.nombre)}</text>`;
  });

  if (data?.coordenadas?.dentro_ssa) {
    const [nxA, nyA] = latlonANormSsaRaw(data.coordenadas.lat, data.coordenadas.lon);
    const ax = roundTo(nxA * 1000, 1);
    const ay = roundTo(nyA * 0.962 * 1000, 1);
    if (ay <= 955) {
      citiesSvg += `<circle cx="${ax}" cy="${ay}" r="7" fill="none" stroke="#38bdf8" stroke-width="2" />`;
    }
  }

  svg.innerHTML = `<g>${linesSvg}${labelsSvg}${citiesSvg}</g>`;
}

function actualizarComparadorAB() {
  const compareImg = $("sat-compare-img");
  const divider = $("sat-compare-divider");
  const controls = $("sat-compare-controls");
  const selBand = $("select-sat-compare-band");
  const pctEl = $("sat-compare-pct");
  const tagEl = $("sat-compare-tag");
  if (!compareImg || !divider || !controls || !selBand) return;

  const active = Boolean(state.compareEnabled);
  selBand.style.display = active ? "block" : "none";
  controls.style.display = active ? "flex" : "none";
  compareImg.style.display = active ? "block" : "none";
  divider.style.display = active ? "block" : "none";

  if (!active) return;

  const bandKey = selBand.value || state.compareBand || "21_Band13_CleanIR";
  state.compareBand = bandKey;
  const meta = PRODUCTS_CATALOG[bandKey] || PRODUCTS_CATALOG["21_Band13_CleanIR"];
  const urlHi = meta.url.replace(/(?:900x540|1800x1080)\.jpg$/, "1800x1080.jpg");
  const urlLo = meta.url.replace(/(?:900x540|1800x1080)\.jpg$/, "900x540.jpg");

  if (compareImg.dataset.band !== bandKey) {
    compareImg.dataset.band = bandKey;
    compareImg.onerror = () => {
      if (compareImg.src !== urlLo) {
        compareImg.onerror = null;
        compareImg.src = urlLo;
      }
    };
    compareImg.src = urlHi;
  }

  const pct = Math.max(5, Math.min(95, Number(state.comparePct) || 50));
  compareImg.style.clipPath = `inset(0 0 0 ${pct}%)`;
  divider.style.left = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (tagEl) {
    const shortName = (meta.titulo || bandKey).replace(/^\d+\.\s*/, "").slice(0, 22);
    tagEl.textContent = `B: ${shortName}`;
  }
}

function _leerPixelSondaImagen(imgEl, relX, relYFull) {
  if (!imgEl || !imgEl.complete || !imgEl.naturalWidth || !imgEl.naturalHeight) return null;
  const srcActual = imgEl.currentSrc || imgEl.src;
  let entry = _SAT_PROBE_CANVASES.get(imgEl);
  if (!entry || entry.src !== srcActual) {
    try {
      const maxW = 900;
      const scale = Math.min(1, maxW / imgEl.naturalWidth);
      const cw = Math.max(1, Math.round(imgEl.naturalWidth * scale));
      const ch = Math.max(1, Math.round(imgEl.naturalHeight * scale));
      const c = document.createElement("canvas");
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(imgEl, 0, 0, cw, ch);
      ctx.getImageData(0, 0, 1, 1);
      entry = { src: srcActual, ctx, cw, ch };
      _SAT_PROBE_CANVASES.set(imgEl, entry);
    } catch {
      _SAT_PROBE_CANVASES.delete(imgEl);
      return null;
    }
  }
  const px = Math.max(0, Math.min(entry.cw - 1, Math.floor(relX * entry.cw)));
  const py = Math.max(0, Math.min(entry.ch - 1, Math.floor(relYFull * entry.ch)));
  const d = entry.ctx.getImageData(px, py, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function _interpretarPixelSatelital(rgb) {
  if (!rgb) return "Píxel CORS pendiente";
  const [r, g, b] = rgb;
  const lum = (r + g + b) / 3.0;
  if (r - Math.max(g, b) > 55 && r > 150) return "Anomalía cálida / foco o realce convectivo";
  if (b > 145 && g > 125 && r < 115) return "Actividad eléctrica / nube fría intensa";
  if (lum >= 185) return "Tope nuboso frío / convección espesa";
  if (lum >= 115) return "Nubosidad media / bruma";
  if (b > r + 15 && lum < 115) return "Superficie despejada / océano";
  return "Superficie despejada / baja reflectancia";
}

function instalarSondaCursor(stageEl, imgEl, probeEl) {
  if (!stageEl || !imgEl || !probeEl || stageEl.dataset.sondaBound) return;
  stageEl.dataset.sondaBound = "1";
  const defaultTxt = probeEl.textContent;

  stageEl.addEventListener("mousemove", (evt) => {
    const rect = imgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const relX = (evt.clientX - rect.left) / rect.width;
    const relYFull = (evt.clientY - rect.top) / rect.height;
    if (relX < 0 || relX > 1 || relYFull < 0 || relYFull > 1) return;
    if (relYFull > 0.962) {
      probeEl.textContent = "Barra informativa GOES-19 NOAA STAR (Sector SSA)";
      return;
    }

    const nySsa = relYFull / 0.962;
    const latlon = normSsaALatlon(relX, nySsa);
    if (!latlon) {
      probeEl.textContent = "Fuera del limbo terrestre GOES-19";
      return;
    }

    const [lat, lon] = latlon;
    const elev = calcularElevacionSolar(lat, lon, new Date());
    const usarB = stageEl.id === "sat-stage" && state.compareEnabled && relX * 100 >= state.comparePct;
    const targetImg = usarB ? $("sat-compare-img") : imgEl;
    const tagBanda = usarB ? `B:${state.compareBand}` : state.activeBand;
    const rgb = _leerPixelSondaImagen(targetImg, relX, relYFull);
    const clase = _interpretarPixelSatelital(rgb);
    const rgbTxt = rgb ? `RGB(${rgb[0]},${rgb[1]},${rgb[2]})` : "RGB(--)";

    probeEl.textContent =
      `[${tagBanda}] Lat ${lat.toFixed(2)}° · Lon ${lon.toFixed(2)}° · Sol ${elev.toFixed(1)}° · ${rgbTxt} — ${clase}`;
  });

  stageEl.addEventListener("mouseleave", () => {
    probeEl.textContent = defaultTxt;
  });
}

function renderCapeUvChart(id, h72) {
  if (!h72 || !h72.time || !h72.time.length) {
    buildSvgChart(id, { labels: [] });
    return;
  }
  const cape = (h72.cape || []).map((v) => (v === null || v === undefined ? 0 : Number(v)));
  const rh = (h72.relative_humidity_2m || []).map((v) => (v === null || v === undefined ? null : Number(v)));
  const uv = (h72.uv_index || []).map((v) => (v === null || v === undefined ? null : Number(v)));
  const maxCape = Math.max(600, Math.ceil((Math.max(0, ...cape) * 1.15) / 100) * 100);

  buildSvgChart(id, {
    labels: h72.time.map((t) => t.slice(5, 16).replace("T", " ")),
    yLeft: { min: 0, max: maxCape, decimals: 0 },
    yRight: { min: 0, max: 120, decimals: 0 },
    series: [
      { type: "bar", axis: "left", color: "var(--chart-prob)", data: cape },
      { type: "line", axis: "right", color: "var(--chart-pres)", data: rh, width: 2.0 },
      {
        type: "line",
        axis: "right",
        color: "var(--chart-wind)",
        data: uv.map((v) => (v === null ? null : Math.min(120, v * 10))),
        width: 1.8,
        dash: "4,3",
      },
    ],
    tooltipFormatter: (i) =>
      `<strong>${escapeHtml(h72.time[i].slice(5, 16).replace("T", " "))}</strong><br>` +
      `CAPE: ${fmt(cape[i], " J/kg")}<br>` +
      `Humedad Relativa: ${fmt(rh[i], "%")}<br>` +
      `Índice UV: ${uv[i] !== null && uv[i] !== undefined ? uv[i].toFixed(1) : "--"}`,
  });
}

function renderSimuladorCultivo(data) {
  const etcEl = $("sim-etc-7d");
  const balEl = $("sim-balance-adj");
  const regEl = $("sim-irrigation-needed");
  const autEl = $("sim-soil-autonomy");
  const badgeEl = $("sim-status-badge");
  const advEl = $("sim-advice");
  if (!etcEl || !balEl || !regEl || !autEl || !badgeEl || !advEl) return;

  const cl = data?.estado_climatico;
  if (!cl || !cl.disponible) {
    etcEl.textContent = "-- mm";
    balEl.textContent = "-- mm";
    regEl.textContent = "-- mm";
    autEl.textContent = "-- días";
    badgeEl.className = "badge badge-info";
    badgeEl.textContent = "SIN DATOS NWP";
    advEl.textContent = "Ejecuta una predicción con telemetría NWP disponible para simular la demanda del cultivo.";
    return;
  }

  const kc = parseFloat($("select-crop-kc")?.value || "1.15") || 1.15;
  const riego = Math.max(0, parseFloat($("input-sim-irrigation")?.value || "0") || 0);
  const et07d = Number(cl.et0_fut_7d_mm ?? 0);
  const lluvia7d = Number(cl.lluvia_fut_7d_mm ?? 0);
  const humedadSuelo = Number(cl.humedad_suelo_m3 ?? data?.prediccion_tiempo?.actual?.humedad_suelo_m3 ?? 0.22);

  const etc7d = roundTo(et07d * kc, 1);
  const balanceAdj = roundTo(lluvia7d + riego - etc7d, 1);
  const riegoSugerido = roundTo(Math.max(0, etc7d - lluvia7d - riego), 1);
  const autonomiaDias = roundTo(Math.max(0, (humedadSuelo - 0.11) * 280) / Math.max(1.2, etc7d / 7), 1);

  etcEl.textContent = `${etc7d.toFixed(1)} mm`;
  balEl.textContent = `${balanceAdj >= 0 ? "+" : ""}${balanceAdj.toFixed(1)} mm`;
  regEl.textContent = `${riegoSugerido.toFixed(1)} mm`;
  autEl.textContent = `${autonomiaDias.toFixed(1)} días`;

  if (balanceAdj >= 5) {
    badgeEl.className = "badge badge-ok";
    badgeEl.textContent = "SUPERÁVIT";
    advEl.textContent = `Balance positivo (+${balanceAdj.toFixed(1)} mm) con Kc=${kc.toFixed(2)}. No se requiere riego suplementario esta semana.`;
  } else if (balanceAdj >= -8) {
    badgeEl.className = "badge badge-info";
    badgeEl.textContent = "EQUILIBRIO";
    advEl.textContent = `Demanda ajustada (ETc=${etc7d.toFixed(1)} mm) prácticamente cubierta por lluvias y aporte simulado (${riego} mm).`;
  } else if (balanceAdj >= -20) {
    badgeEl.className = "badge badge-warn";
    badgeEl.textContent = "DÉFICIT MODERADO";
    advEl.textContent = `Se sugiere planificar ${riegoSugerido.toFixed(1)} mm de riego en los próximos días (autonomía actual ~${autonomiaDias.toFixed(1)} días).`;
  } else {
    badgeEl.className = "badge badge-danger";
    badgeEl.textContent = "ESTRÉS HÍDRICO";
    advEl.textContent = `Déficit severo (${balanceAdj.toFixed(1)} mm). Se recomienda aplicar lámina de ${riegoSugerido.toFixed(1)} mm para evitar merma hídrica.`;
  }
}

window.seleccionarCiudadDesdeMundo = function (nombre, lat, lon) {
  setLocationMode("ciudad");
  $("input-ciudad").value = nombre;
  $("input-lat").value = Number(lat).toFixed(2);
  $("input-lon").value = Number(lon).toFixed(2);
  state.selectedCity = null;
  state.isEphemeralGps = false;
  state.customCoords = { lat: Number(lat), lon: Number(lon), nombre };
  actualizarSelectorRegionAuto(Number(lat), Number(lon), nombre, false);
  activarTab("tiempo");
  window.scrollTo({ top: 0, behavior: "smooth" });
  ejecutarPrediccion();
};

document.addEventListener("DOMContentLoaded", initApp);
