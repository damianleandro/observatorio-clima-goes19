/* ==========================================================================
   Observatorio Climático y Ambiental GOES-19
   Módulo de Inteligencia, Lenguaje Común, Nuevas Fuentes Abiertas y Síntesis
   --------------------------------------------------------------------------
   100 % abierto, sin API Keys obligatorias (CORS directo en navegador):
   - Open-Meteo Elevation API        (Altitud real m s.n.m.)
   - Open-Meteo Flood API (GloFAS)   (Caudal de ríos y riesgo de crecida)
   - Open-Meteo Marine API           (Oleaje y temperatura del mar)
   - Open-Meteo Ensemble API (ECMWF) (Confianza real entre múltiples modelos)
   - USGS Earthquake GeoJSON API     (Sismos recientes cercanos)
   - NASA EONET v3 API               (Incendios, tormentas, volcanes activos)
   - NOAA SWPC Space Weather API     (Índice Kp geomagnético y auroras)
   ========================================================================== */

(function () {
  "use strict";

  const LS_PLAIN_LANG_KEY = "goes19_modo_lenguaje_claro";
  const LS_LLM_CFG_KEY = "goes19_llm_opcional_v1";
  const EXTRA_CACHE = new Map();
  const EXTRA_CACHE_TTL_MS = 300000; // 5 min

  const intelState = {
    plainMode: localStorage.getItem(LS_PLAIN_LANG_KEY) !== "0",
    lastData: null,
    extras: null,
    extrasKey: null,
    analisis: null,
    loadingExtras: false,
    speaking: false,
    selectedNode: "atmosfera",
    chatHistory: [],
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

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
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

  async function fetchJsonCached(url, cacheKey, timeoutMs = 10000) {
    const now = Date.now();
    const hit = EXTRA_CACHE.get(cacheKey);
    if (hit && now - hit.ts < EXTRA_CACHE_TTL_MS) {
      return hit.data;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const json = await resp.json();
      EXTRA_CACHE.set(cacheKey, { ts: now, data: json });
      return json;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /* ========================================================================
     1. DICCIONARIO VIVO EN LENGUAJE COMÚN (GLOSARIO_HUMANO)
     ======================================================================== */
  const GLOSARIO_HUMANO = {
    temperatura: {
      titulo: "Temperatura y Sensación Térmica",
      nombreSimple: "Qué tanto calor o frío se siente",
      analogia: "Es como la diferencia entre mirar el termómetro y salir a la calle: el viento y la humedad cambian lo que siente tu piel.",
      queHacer: "Si la sensación difiere mucho de la temperatura real, vestite según la sensación térmica.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (v >= 35) return { nivel: "Calor extremo", cls: "danger", pct: 95, frase: "Muy exigente para el cuerpo; evitá el sol fuerte." };
        if (v >= 28) return { nivel: "Caluroso", cls: "warn", pct: 76, frase: "Ropa liviana y mucha agua." };
        if (v >= 18) return { nivel: "Templado agradable", cls: "ok", pct: 54, frase: "Muy cómodo para estar al aire libre." };
        if (v >= 10) return { nivel: "Fresco", cls: "info", pct: 34, frase: "Conviene llevar un abrigo liviano." };
        if (v >= 2) return { nivel: "Frío", cls: "info", pct: 18, frase: "Abrigate bien, especialmente a la mañana y noche." };
        return { nivel: "Muy frío / Helada", cls: "danger", pct: 6, frase: "Riesgo de escarcha o heladas." };
      },
    },
    humedad: {
      titulo: "Humedad y Punto de Rocío",
      nombreSimple: "Qué tan húmedo o pesado está el aire",
      analogia: "El punto de rocío es la temperatura a la que se formaría agua en el pasto o en el vidrio del auto. Si pasa de 18 °C se siente bochornoso.",
      queHacer: "Con humedad baja (< 35%) se secan la garganta y las plantas; con humedad muy alta (> 80%) cuesta secar la ropa y se siente más calor o frío.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (v >= 85) return { nivel: "Muy húmedo / Bochorno", cls: "warn", pct: 90, frase: "Aire cargado, puede haber neblina o rocío." };
        if (v >= 65) return { nivel: "Húmedo", cls: "info", pct: 70, frase: "Se nota algo de humedad; la ropa tarda en secar." };
        if (v >= 35) return { nivel: "Cómodo", cls: "ok", pct: 48, frase: "Equilibrio ideal para respirar y descansar." };
        return { nivel: "Seco", cls: "warn", pct: 20, frase: "Aire seco: hidratate y cuidá plantas sensibles." };
      },
    },
    presion: {
      titulo: "Presión Atmosférica (hPa) y cambio en 12h",
      nombreSimple: "Si el tiempo tiende a calmarse o a cambiar",
      analogia: "Imaginá el aire como una manta invisible sobre vos. Cuando esa presión sube, el cielo suele despejarse; cuando baja rápido, suele acercarse viento o lluvia.",
      queHacer: "Una caída de más de 4 hPa en 12 horas es señal clásica de frente o tormenta en camino.",
      evaluar: (v, extra) => {
        const d12 = extra?.delta12h;
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (d12 !== null && d12 !== undefined && d12 <= -4) {
          return { nivel: "Bajando rápido", cls: "danger", pct: 20, frase: "Señal fuerte de cambio de tiempo, frente o tormenta." };
        }
        if (d12 !== null && d12 !== undefined && d12 >= 3) {
          return { nivel: "Subiendo", cls: "ok", pct: 82, frase: "El tiempo tiende a estabilizarse y despejar." };
        }
        if (v < 1006) return { nivel: "Baja", cls: "warn", pct: 32, frase: "Aire más inestable: posible nubosidad o lluvia." };
        if (v > 1020) return { nivel: "Alta", cls: "ok", pct: 80, frase: "Aire calmo, típico de días más estables." };
        return { nivel: "Normal", cls: "info", pct: 55, frase: "Sin cambios bruscos de presión por ahora." };
      },
    },
    viento: {
      titulo: "Viento y Ráfagas",
      nombreSimple: "Qué tan fuerte sopla el aire",
      analogia: "El viento es el promedio constante; las ráfagas son los golpes repentinos que sacuden árboles, carteles o paraguas.",
      queHacer: "Desde 40 km/h cuesta caminar cómodo o andar en bici; sobre 60 km/h asegurá objetos sueltos en balcones y patios.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (v >= 65) return { nivel: "Viento fuerte", cls: "danger", pct: 92, frase: "Precaución al circular y con ramas o techos." };
        if (v >= 40) return { nivel: "Ventoso", cls: "warn", pct: 68, frase: "Ráfagas molestas; asegurá cosas livianas afuera." };
        if (v >= 18) return { nivel: "Brisa moderada", cls: "info", pct: 40, frase: "Ventila bien y seca rápido la ropa." };
        return { nivel: "Calmo / Brisa suave", cls: "ok", pct: 18, frase: "Aire tranquilo y agradable." };
      },
    },
    cape: {
      titulo: "CAPE (Energía Convectiva)",
      nombreSimple: "Gasolina disponible para tormentas",
      analogia: "Si la atmósfera fuera una olla, el CAPE mide cuánto vapor caliente quiere subir de golpe para formar nubes altas de tormenta.",
      queHacer: "Debajo de 300 casi no hay riesgo de tormenta fuerte; arriba de 1000–1500 puede haber rayos, chaparrones intensos o granizo aislado.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (v >= 1800) return { nivel: "Tormenta muy probable", cls: "danger", pct: 94, frase: "Mucha energía en el aire: posibles rayos o granizo." };
        if (v >= 900) return { nivel: "Inestable", cls: "warn", pct: 68, frase: "Energía suficiente para tormentas locales." };
        if (v >= 300) return { nivel: "Inestabilidad leve", cls: "info", pct: 38, frase: "Podrían crecer algunas nubes cargadas." };
        return { nivel: "Aire estable", cls: "ok", pct: 12, frase: "Casi sin energía para tormentas fuertes." };
      },
    },
    aqi: {
      titulo: "Calidad del Aire (US AQI)",
      nombreSimple: "Qué tan limpio es el aire que respirás",
      analogia: "Es un semáforo de 0 a 500 que junta polvo fino (PM2.5/PM10), humo y gases urbanos en un solo número fácil.",
      queHacer: "0–50: perfecto para hacer ejercicio afuera. 51–100: normal. >100: personas sensibles o con asma mejor evitar esfuerzo prolongado afuera.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún no hay lectura." };
        if (v <= 50) return { nivel: "Aire limpio", cls: "ok", pct: clamp(v, 5, 25), frase: "Ideal para respirar y entrenar al aire libre." };
        if (v <= 100) return { nivel: "Aceptable", cls: "info", pct: 45, frase: "Bueno para la mayoría; muy sensibles atentos." };
        if (v <= 150) return { nivel: "Regular / Algo cargado", cls: "warn", pct: 68, frase: "Limitá ejercicio fuerte si tenés asma o alergia." };
        return { nivel: "Aire contaminado", cls: "danger", pct: 92, frase: "Ventilá menos y evitá esfuerzo al aire libre." };
      },
    },
    pm25: {
      titulo: "PM2.5 y PM10 (Partículas en el aire)",
      nombreSimple: "Polvo y humo invisible que entra al pulmón",
      analogia: "Las PM2.5 son unas 30 veces más finas que un cabello humano: salen del humo de incendios, escape de autos y polvo en suspensión.",
      queHacer: "Lo más sano es menos de 15 µg/m³. Si sube de 35 µg/m³, cerrá ventanas si hay humo visible.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin medición." };
        if (v <= 12) return { nivel: "Muy bajo", cls: "ok", pct: 18, frase: "Muy poco humo o polvo fino." };
        if (v <= 35) return { nivel: "Moderado", cls: "info", pct: 50, frase: "Presencia leve de partículas." };
        return { nivel: "Alto", cls: "danger", pct: 86, frase: "Aire turbio por humo o polvo fino." };
      },
    },
    vpd: {
      titulo: "VPD (Déficit de Presión de Vapor)",
      nombreSimple: "Qué tan 'sediento' está el aire para las plantas",
      analogia: "Es como la sed del ambiente: cuando el aire es cálido y seco, 'chupa' el agua de las hojas y del suelo mucho más rápido.",
      queHacer: "Entre 0.8 y 1.5 kPa las plantas trabajan cómodas. Si supera 2.0 kPa necesitan más agua y conviene regar al amanecer o atardecer.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin medición." };
        if (v >= 2.2) return { nivel: "Aire muy sediento", cls: "danger", pct: 90, frase: "Las plantas y el suelo pierden agua rápido." };
        if (v >= 1.5) return { nivel: "Seca moderada", cls: "warn", pct: 66, frase: "Buena evaporación; la ropa se seca rápido." };
        if (v >= 0.6) return { nivel: "Ideal", cls: "ok", pct: 42, frase: "Ambiente equilibrado para cultivos y jardín." };
        return { nivel: "Aire muy saturado", cls: "info", pct: 16, frase: "Cuesta que se evapore el agua (riesgo de hongos)." };
      },
    },
    suelo: {
      titulo: "Humedad del Suelo (0–7 cm)",
      nombreSimple: "Cuánta agua tiene la tierra en la superficie",
      analogia: "Imaginá una esponja: 0.10 es tierra casi seca, 0.25 es esponja húmeda ideal y 0.40+ es tierra encharcada.",
      queHacer: "Sirve para saber si hace falta regar o si el terreno absorbe bien una lluvia fuerte.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin medición." };
        if (v >= 0.36) return { nivel: "Tierra saturada", cls: "info", pct: 92, frase: "Mucha agua: una lluvia fuerte puede encharcar." };
        if (v >= 0.20) return { nivel: "Humedad óptima", cls: "ok", pct: 58, frase: "Buena reserva superficial para las plantas." };
        if (v >= 0.14) return { nivel: "Algo seca", cls: "warn", pct: 32, frase: "Empezá a considerar riego si no llueve." };
        return { nivel: "Tierra seca", cls: "danger", pct: 12, frase: "Déficit de agua en la capa superficial." };
      },
    },
    et0: {
      titulo: "ET0 y ETc (Evapotranspiración)",
      nombreSimple: "Cuánta agua pierde el suelo y las plantas al día",
      analogia: "Es como medir cuántos vasos de agua 'toma' el sol y el viento cada día. Si llueve menos de lo que se evapora, la zona se seca.",
      queHacer: "Compará los mm de lluvia contra los mm de ET0: si el saldo es negativo varios días seguidos, conviene regar.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin medición." };
        if (v >= 6) return { nivel: "Pérdida muy alta", cls: "danger", pct: 88, frase: "El sol y el viento consumen mucha agua diaria." };
        if (v >= 3.5) return { nivel: "Consumo medio", cls: "warn", pct: 58, frase: "Demanda hídrica normal de días templados/cálidos." };
        return { nivel: "Consumo bajo", cls: "ok", pct: 25, frase: "La tierra conserva bien su humedad." };
      },
    },
    ndvi: {
      titulo: "Pseudo-NDVI (Salud Vegetal por Satélite)",
      nombreSimple: "Qué tan verde y sana se ve la vegetación",
      analogia: "Las hojas sanas reflejan luz invisible distinta a la tierra seca. Mientras más alto el número, más frondoso está el lugar.",
      queHacer: "En campos y sierras, caídas rápidas suelen avisar estrés por sequía o pérdida de cobertura verde.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Requiere vista satelital diurna despejada." };
        if (v >= 0.35) return { nivel: "Vegetación muy verde", cls: "ok", pct: 84, frase: "Plantas y cultivos con buen vigor." };
        if (v >= 0.15) return { nivel: "Vegetación media", cls: "info", pct: 52, frase: "Mezcla de verde con suelo o zonas urbanas." };
        return { nivel: "Poca vegetación / seco", cls: "warn", pct: 20, frase: "Suelo desnudo, aridez, agua o nubes." };
      },
    },
    incendios: {
      titulo: "Peligro de Incendios (0–100)",
      nombreSimple: "Facilidad con la que puede propagarse el fuego",
      analogia: "Combina la clásica regla del 30-30-30: calor alto, poca humedad, viento y suelo seco, sumado a focos vistos desde el espacio.",
      queHacer: "Desde 45 evitá quemar restos y extremá cuidado con brasas. Desde 70 el riesgo es alto o extremo.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin cálculo." };
        if (v >= 70) return { nivel: "Muy alto / Extremo", cls: "danger", pct: 92, frase: "Cualquier chispa puede propagarse muy rápido." };
        if (v >= 45) return { nivel: "Moderado / Alto", cls: "warn", pct: 64, frase: "Mucha precaución con fuego o asados al viento." };
        if (v >= 22) return { nivel: "Bajo a moderado", cls: "info", pct: 35, frase: "Vigilancia normal." };
        return { nivel: "Bajo", cls: "ok", pct: 14, frase: "Condiciones poco favorables para incendios." };
      },
    },
    b13: {
      titulo: "Topes Fríos (Banda 13 Infrarroja)",
      nombreSimple: "Nubes muy altas y cargadas vistas desde el espacio",
      analogia: "Cuanto más alta es una nube de tormenta, más helada está su cima. El satélite detecta ese frío extremo aunque sea de noche.",
      queHacer: "Un porcentaje en aumento suele adelantar lluvias fuertes o actividad eléctrica en la región.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Aún sin imagen satelital analizada." };
        if (v >= 25) return { nivel: "Nubes muy desarrolladas", cls: "danger", pct: 90, frase: "Fuerte cobertura de nubes altas/tormenta." };
        if (v >= 8) return { nivel: "Convección presente", cls: "warn", pct: 56, frase: "Hay nubes altas activas en el área." };
        return { nivel: "Sin topes intensos", cls: "ok", pct: 14, frase: "No se ven nubes tormentosas muy altas." };
      },
    },
    glm: {
      titulo: "Rayos GLM (Detector Espacial de Descargas)",
      nombreSimple: "Tormentas eléctricas activas ahora mismo",
      analogia: "El satélite GOES-19 mira los relámpagos desde 36.000 km de altura, incluso dentro de la nube antes de que escuches el trueno.",
      queHacer: "Si hay celdas activas cerca, evitá árboles aislados, piletas y espacios abiertos.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Pendiente de descarga satelital." };
        if (v >= 5) return { nivel: "Tormenta eléctrica activa", cls: "danger", pct: 92, frase: "Múltiples núcleos con rayos detectados." };
        if (v >= 1) return { nivel: "Descargas aisladas", cls: "warn", pct: 55, frase: "Actividad eléctrica en la región cercana." };
        return { nivel: "Sin rayos detectados", cls: "ok", pct: 8, frase: "Cielo sin actividad eléctrica visible." };
      },
    },
    uv: {
      titulo: "Índice UV (Radiación Solar)",
      nombreSimple: "Qué tan fuerte quema el sol en tu piel",
      analogia: "Aunque esté algo nublado o fresco, la radiación ultravioleta atraviesa parte de las nubes y daña la piel sin que sientas calor.",
      queHacer: "UV ≥ 6: protector solar y gorra. UV ≥ 8: buscá sombra entre las 10 y las 16 h.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin medición." };
        if (v >= 11) return { nivel: "Extremo", cls: "danger", pct: 98, frase: "Protección máxima: evitá sol directo." };
        if (v >= 8) return { nivel: "Muy alto", cls: "danger", pct: 80, frase: "Usá protector SPF 50+, gafas y sombra." };
        if (v >= 6) return { nivel: "Alto", cls: "warn", pct: 60, frase: "Protección solar recomendada." };
        if (v >= 3) return { nivel: "Moderado", cls: "info", pct: 35, frase: "Cuidado básico si estás mucho tiempo afuera." };
        return { nivel: "Bajo", cls: "ok", pct: 12, frase: "Sol suave o de noche." };
      },
    },
    rio: {
      titulo: "Caudal Fluvial (GloFAS)",
      nombreSimple: "Cuánta agua corre por el río más cercano",
      analogia: "Se mide en metros cúbicos por segundo (m³/s): como contar cuántas piletas medianas pasan por segundo.",
      queHacer: "Lo importante es si el caudal de los próximos 7 días supera mucho el promedio normal de la zona.",
      evaluar: (ratio) => {
        if (ratio === null || ratio === undefined) return { nivel: "Sin río cercano", cls: "info", pct: 0, frase: "No hay cuenca principal en este punto." };
        if (ratio >= 1.8) return { nivel: "Crecida importante", cls: "danger", pct: 92, frase: "El caudal supera ampliamente lo habitual." };
        if (ratio >= 1.3) return { nivel: "Caudal en ascenso", cls: "warn", pct: 68, frase: "Conviene vigilar riberas y zonas bajas." };
        if (ratio >= 0.7) return { nivel: "Caudal normal", cls: "ok", pct: 45, frase: "Dentro del comportamiento esperado." };
        return { nivel: "Caudal bajo", cls: "warn", pct: 20, frase: "Posible estiaje o menos aporte de agua." };
      },
    },
    confianza: {
      titulo: "Confianza del Pronóstico (Ensemble ECMWF)",
      nombreSimple: "Qué tanto coinciden distintos escenarios del tiempo",
      analogia: "En vez de confiar en una sola computadora, corremos decenas de simulaciones parecidas. Si todas coinciden, el pronóstico es muy seguro.",
      queHacer: "Con confianza baja (< 60%), conviene chequear el pronóstico de nuevo antes de planear algo al aire libre.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin conjunto de modelos." };
        if (v >= 80) return { nivel: "Muy confiable", cls: "ok", pct: 90, frase: "La mayoría de los modelos coinciden." };
        if (v >= 60) return { nivel: "Confianza media", cls: "info", pct: 65, frase: "Tendencia clara, con pequeños ajustes posibles." };
        return { nivel: "Incertidumbre alta", cls: "warn", pct: 35, frase: "Hay escenarios distintos: revisá en unas horas." };
      },
    },
    kp: {
      titulo: "Clima Espacial (Índice Kp)",
      nombreSimple: "Tormentas solares que llegan a la Tierra",
      analogia: "El Sol sopla partículas hacia la Tierra. Cuando el índice Kp (0 a 9) sube, el campo magnético vibra y puede crear auroras o afectar señales GPS/radio.",
      queHacer: "En latitudes muy al sur (Patagonia / Ushuaia), un Kp ≥ 5 abre chances de ver Auroras Australes en noches despejadas.",
      evaluar: (v) => {
        if (v === null || v === undefined) return { nivel: "Sin dato", cls: "info", pct: 0, frase: "Sin reporte NOAA SWPC." };
        if (v >= 6) return { nivel: "Tormenta geomagnética", cls: "danger", pct: 86, frase: "Posibles auroras australes y ajustes en GPS/radio." };
        if (v >= 4) return { nivel: "Actividad elevada", cls: "warn", pct: 58, frase: "Viento solar activo; auroras posibles muy al sur." };
        return { nivel: "Sol calmo", cls: "ok", pct: 20, frase: "Sin interferencias solares importantes." };
      },
    },
    sismos: {
      titulo: "Actividad Sísmica Cercana (USGS)",
      nombreSimple: "Temblores recientes en la región",
      analogia: "Mide los movimientos de la tierra registrados en un radio de 800 km en los últimos 7 días.",
      queHacer: "Los sismos menores a 4.0 suelen sentirse leve o nada. En zonas cordilleranas es parte habitual de la dinámica terrestre.",
      evaluar: (mag) => {
        if (mag === null || mag === undefined) return { nivel: "Tranquilo", cls: "ok", pct: 8, frase: "Sin sismos relevantes registrados cerca." };
        if (mag >= 6.0) return { nivel: "Fuerte", cls: "danger", pct: 95, frase: "Sismo importante: seguí canales oficiales." };
        if (mag >= 4.8) return { nivel: "Moderado", cls: "warn", pct: 66, frase: "Puede sentirse en varias localidades." };
        return { nivel: "Leve", cls: "info", pct: 32, frase: "Movimiento menor habitual en zonas activas." };
      },
    },
  };

  /* ========================================================================
     2. NUEVAS FUENTES ABIERTAS (7 APIs CORS SIN API KEY)
     ======================================================================== */
  function generarFuentesExtraDemo(lat, lon) {
    const absLat = Math.abs(lat);
    const elev = absLat > 38 ? 420 : lon < -67 ? 760 : 28;
    return {
      _demo: true,
      elevacion_m: elev,
      rio: {
        disponible: true,
        caudal_actual_m3s: 14.2,
        caudal_max_7d_m3s: 19.8,
        caudal_prom_m3s: 13.5,
        ratio_crecida: 1.47,
        serie: [12.1, 13.0, 14.2, 16.5, 19.8, 17.4, 14.9],
      },
      mar: {
        disponible: true,
        oleaje_m: 0.9,
        periodo_s: 6.4,
        temp_mar_c: 21.8,
      },
      ensemble: {
        disponible: true,
        miembros: 50,
        spread_temp_c: 2.1,
        spread_lluvia_mm: 5.4,
        confianza_pct: 79,
      },
      sismos: {
        disponible: true,
        total_7d: 2,
        ultimo: {
          mag: 4.1,
          lugar: "Zona cordillerana (demo)",
          distancia_km: 340,
          prof_km: 95,
          hace_horas: 18,
        },
        lista: [
          { mag: 4.1, lugar: "Zona cordillerana (demo)", distancia_km: 340, prof_km: 95, hace_horas: 18 },
        ],
      },
      eonet: {
        disponible: true,
        total_global: 18,
        cercanos: [
          {
            titulo: "Foco de incendio estacional (demo)",
            categoria: "Incendios forestales",
            distancia_km: 410,
            fecha: new Date().toISOString().slice(0, 10),
          },
        ],
      },
      espacio: {
        disponible: true,
        kp_actual: 3.3,
        kp_max_24h: 4.0,
        g_scale: "0",
        r_scale: "0",
        s_scale: "0",
        chance_aurora: absLat >= 48 ? "Moderada (noche despejada)" : "Muy baja en esta latitud",
      },
    };
  }

  async function fetchElevacion(lat, lon) {
    const key = `elev:${lat.toFixed(2)},${lon.toFixed(2)}`;
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}`;
    const j = await fetchJsonCached(url, key, 8000);
    if (!j || !Array.isArray(j.elevation) || j.elevation[0] === undefined) return null;
    return Math.round(Number(j.elevation[0]));
  }

  async function fetchCaudalRio(lat, lon) {
    const key = `flood:${lat.toFixed(2)},${lon.toFixed(2)}`;
    const url =
      `https://flood-api.open-meteo.com/v1/flood?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&daily=river_discharge,river_discharge_mean,river_discharge_max&past_days=2&forecast_days=7`;
    const j = await fetchJsonCached(url, key, 9000);
    const d = j?.daily;
    if (!d || !Array.isArray(d.river_discharge)) return { disponible: false };
    const vals = d.river_discharge.filter((v) => v !== null && v !== undefined).map(Number);
    const means = (d.river_discharge_mean || []).filter((v) => v !== null && v !== undefined).map(Number);
    const maxs = (d.river_discharge_max || []).filter((v) => v !== null && v !== undefined).map(Number);
    if (!vals.length) return { disponible: false };
    const actual = vals[Math.min(2, vals.length - 1)];
    const max7 = maxs.length ? Math.max(...maxs) : Math.max(...vals);
    const prom = means.length ? means.reduce((a, b) => a + b, 0) / means.length : actual;
    const ratio = prom > 0.05 ? max7 / prom : 1.0;
    return {
      disponible: true,
      caudal_actual_m3s: round1(actual),
      caudal_max_7d_m3s: round1(max7),
      caudal_prom_m3s: round1(prom),
      ratio_crecida: round1(ratio),
      serie: d.river_discharge.slice(2, 9),
    };
  }

  async function fetchMarino(lat, lon) {
    const key = `marine:${lat.toFixed(2)},${lon.toFixed(2)}`;
    const url =
      `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&current=wave_height,wave_period,sea_surface_temperature`;
    const j = await fetchJsonCached(url, key, 8000);
    const c = j?.current;
    if (!c || (c.wave_height === null && c.sea_surface_temperature === null)) {
      return { disponible: false };
    }
    return {
      disponible: true,
      oleaje_m: c.wave_height !== null && c.wave_height !== undefined ? round1(c.wave_height) : null,
      periodo_s: c.wave_period !== null && c.wave_period !== undefined ? round1(c.wave_period) : null,
      temp_mar_c:
        c.sea_surface_temperature !== null && c.sea_surface_temperature !== undefined
          ? round1(c.sea_surface_temperature)
          : null,
    };
  }

  async function fetchEnsembleConfianza(lat, lon) {
    const key = `ens:${lat.toFixed(2)},${lon.toFixed(2)}`;
    const url =
      `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&daily=temperature_2m_max,precipitation_sum&models=ecmwf_ifs025&forecast_days=5`;
    const j = await fetchJsonCached(url, key, 10000);
    const d = j?.daily;
    if (!d) return { disponible: false };
    const tKeys = Object.keys(d).filter((k) => k.startsWith("temperature_2m_max_member"));
    const pKeys = Object.keys(d).filter((k) => k.startsWith("precipitation_sum_member"));
    if (!tKeys.length) return { disponible: false };

    // Spread promedio en los primeros 3 días
    let sumStdT = 0;
    let cntT = 0;
    for (let day = 0; day < 3; day++) {
      const arr = tKeys.map((k) => d[k]?.[day]).filter((v) => v !== null && v !== undefined).map(Number);
      if (arr.length >= 4) {
        const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
        const std = Math.sqrt(arr.reduce((s, x) => s + (x - mean) ** 2, 0) / arr.length);
        sumStdT += std;
        cntT += 1;
      }
    }
    const stdT = cntT ? sumStdT / cntT : 1.5;

    let sumStdP = 0;
    let cntP = 0;
    for (let day = 0; day < 3; day++) {
      const arr = pKeys.map((k) => d[k]?.[day]).filter((v) => v !== null && v !== undefined).map(Number);
      if (arr.length >= 4) {
        const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
        const std = Math.sqrt(arr.reduce((s, x) => s + (x - mean) ** 2, 0) / arr.length);
        sumStdP += std;
        cntP += 1;
      }
    }
    const stdP = cntP ? sumStdP / cntP : 2.0;
    const confianza = Math.round(clamp(100 - stdT * 10 - stdP * 3.2, 30, 96));

    return {
      disponible: true,
      miembros: tKeys.length,
      spread_temp_c: round1(stdT),
      spread_lluvia_mm: round1(stdP),
      confianza_pct: confianza,
    };
  }

  async function fetchSismosUSGS(lat, lon) {
    const start = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const key = `usgs:${lat.toFixed(1)},${lon.toFixed(1)}`;
    const url =
      `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=8&minmagnitude=3.5` +
      `&starttime=${start}&latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&maxradiuskm=800&orderby=time`;
    const j = await fetchJsonCached(url, key, 10000);
    if (!j || !Array.isArray(j.features)) return { disponible: false };
    const lista = j.features.map((f) => {
      const [elon, elat, depth] = f.geometry?.coordinates || [lon, lat, 0];
      const hrs = Math.max(0, Math.round((Date.now() - (f.properties?.time || Date.now())) / 3600000));
      return {
        mag: round1(f.properties?.mag ?? 0),
        lugar: f.properties?.place || "Ubicación sin detalle",
        distancia_km: Math.round(haversineKm(lat, lon, elat, elon)),
        prof_km: Math.round(depth || 0),
        hace_horas: hrs,
      };
    });
    return {
      disponible: true,
      total_7d: lista.length,
      ultimo: lista[0] || null,
      lista,
    };
  }

  const EONET_CAT_ES = {
    wildfires: "Incendios forestales",
    severeStorms: "Tormenta severa / ciclón",
    volcanoes: "Actividad volcánica",
    floods: "Inundación",
    dustHaze: "Polvo / calima",
    drought: "Sequía",
    landslides: "Deslizamiento",
    snow: "Nieve extrema",
    tempExtremes: "Temperatura extrema",
    seaLakeIce: "Hielo marino",
  };

  async function fetchEventosNasaEONET(lat, lon) {
    const j = await fetchJsonCached("https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=60", "eonet_open", 10000);
    if (!j || !Array.isArray(j.events)) return { disponible: false };
    const cercanos = [];
    j.events.forEach((ev) => {
      const geom = ev.geometry || [];
      if (!geom.length) return;
      const last = geom[geom.length - 1];
      const coords = last?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2 || typeof coords[0] !== "number") return;
      const dist = Math.round(haversineKm(lat, lon, coords[1], coords[0]));
      if (dist <= 1800) {
        const catId = ev.categories?.[0]?.id || "";
        cercanos.push({
          titulo: ev.title || "Evento natural",
          categoria: EONET_CAT_ES[catId] || ev.categories?.[0]?.title || "Evento",
          distancia_km: dist,
          fecha: String(last.date || "").slice(0, 10),
        });
      }
    });
    cercanos.sort((a, b) => a.distancia_km - b.distancia_km);
    return {
      disponible: true,
      total_global: j.events.length,
      cercanos: cercanos.slice(0, 5),
    };
  }

  async function fetchClimaEspacialSWPC(lat) {
    const [kpData, scalesData] = await Promise.all([
      fetchJsonCached("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", "swpc_kp", 9000),
      fetchJsonCached("https://services.swpc.noaa.gov/products/noaa-scales.json", "swpc_scales", 9000),
    ]);
    if (!Array.isArray(kpData) || !kpData.length) return { disponible: false };
    const rec = kpData.slice(-8).map((x) => Number(x.Kp ?? 0)).filter((x) => !Number.isNaN(x));
    const kpAct = rec.length ? round1(rec[rec.length - 1]) : 0;
    const kpMax = rec.length ? round1(Math.max(...rec)) : kpAct;
    const nowScale = scalesData?.["0"] || {};
    const absLat = Math.abs(lat);
    let chanceAurora = "No visible en esta latitud";
    if (absLat >= 52 && kpMax >= 4) chanceAurora = "Posible en cielo despejado muy oscuro";
    else if (absLat >= 46 && kpMax >= 5.5) chanceAurora = "Chance moderada hacia el sur";
    else if (absLat >= 46) chanceAurora = "Baja por ahora (subiría si Kp ≥ 5.5)";

    return {
      disponible: true,
      kp_actual: kpAct,
      kp_max_24h: kpMax,
      g_scale: nowScale?.G?.Scale ?? "0",
      r_scale: nowScale?.R?.Scale ?? "0",
      s_scale: nowScale?.S?.Scale ?? "0",
      chance_aurora: chanceAurora,
    };
  }

  async function cargarTodasLasFuentesExtra(data) {
    const lat = data?.coordenadas?.lat;
    const lon = data?.coordenadas?.lon;
    if (lat === undefined || lon === undefined) return null;

    const isDemo = Boolean(el("chk-demo")?.checked || String(data?.prediccion_tiempo?.fuente || "").includes("DEMO"));
    const key = `${lat.toFixed(2)},${lon.toFixed(2)},${isDemo ? "demo" : "live"}`;
    if (intelState.extrasKey === key && intelState.extras) {
      return intelState.extras;
    }

    if (isDemo) {
      intelState.extras = generarFuentesExtraDemo(lat, lon);
      intelState.extrasKey = key;
      return intelState.extras;
    }

    intelState.loadingExtras = true;
    renderFuentesStatus("Consultando 7 fuentes abiertas adicionales (relieve, ríos, mar, modelos múltiples, sismos, NASA EONET y Sol)...");

    const [elev, rio, mar, ens, sismos, eonet, espacio] = await Promise.all([
      fetchElevacion(lat, lon),
      fetchCaudalRio(lat, lon),
      fetchMarino(lat, lon),
      fetchEnsembleConfianza(lat, lon),
      fetchSismosUSGS(lat, lon),
      fetchEventosNasaEONET(lat, lon),
      fetchClimaEspacialSWPC(lat),
    ]);

    intelState.loadingExtras = false;
    intelState.extras = {
      _demo: false,
      elevacion_m: elev,
      rio: rio || { disponible: false },
      mar: mar || { disponible: false },
      ensemble: ens || { disponible: false },
      sismos: sismos || { disponible: false },
      eonet: eonet || { disponible: false },
      espacio: espacio || { disponible: false },
    };
    intelState.extrasKey = key;
    return intelState.extras;
  }

  /* ========================================================================
     3. MOTOR DE ANÁLISIS INTERRELACIONADO + "¿PUEDO... HOY?" + BIENESTAR
     ======================================================================== */
  function analizarInterrelaciones(data, extras) {
    const pt = data?.prediccion_tiempo || {};
    const act = pt.actual || {};
    const res72 = pt.resumen_72h || {};
    const baro = pt.tendencia_barometrica || {};
    const cl = data?.estado_climatico || {};
    const amb = data?.estado_ambiental || {};
    const aq = amb.calidad_aire || {};
    const inc = amb.riesgo_incendios || {};
    const sat = data?.satelite_goes19 || {};
    const met = sat.metricas || {};
    const ex = extras || {};

    const temp = Number(act.temp_c ?? 20);
    const sens = Number(act.sensacion_c ?? temp);
    const hum = Number(act.humedad_pct ?? 55);
    const wind = Number(act.viento_kmh ?? 10);
    const gust = Number(act.rafagas_kmh ?? wind);
    const clouds = Number(act.nubosidad_pct ?? 30);
    const cape = Number(res72.cape_max ?? act.cape_actual ?? 0);
    const rain72 = Number(res72.precipitacion_total_mm ?? 0);
    const prob72 = Number(res72.prob_lluvia_max_pct ?? 0);
    const uvMax = Number(res72.uv_max ?? 5);
    const d12 = Number(baro.delta_12h_hpa ?? 0);
    const aqi = Number(aq.us_aqi_actual ?? 30);
    const pm25 = Number(aq.pm2_5 ?? 8);
    const fire = Number(inc.indice ?? 15);
    const vpd = Number(act.vpd_kpa ?? 1.0);
    const suelo = Number(cl.humedad_suelo_m3 ?? act.humedad_suelo_m3 ?? 0.24);
    const bal7 = Number(cl.balance_fut_7d_mm ?? 0);
    const balHist = Number(cl.balance_hist_mm ?? 0);
    const b13 = Number(met.topes_extremos_b13_pct ?? 0);
    const glm = Number(met.nucleos_rayos_glm ?? 0);
    const focos = Number(met.nucleos_calor ?? 0);
    const kp = Number(ex.espacio?.kp_actual ?? 2);
    const ratioRio = Number(ex.rio?.ratio_crecida ?? 1.0);
    const conf = Number(ex.ensemble?.confianza_pct ?? 78);
    const elev = ex.elevacion_m;
    const sismoMag = ex.sismos?.ultimo?.mag ?? null;
    const nEventos = ex.eonet?.cercanos?.length ?? 0;

    // 1. Nodos del Grafo Vivo (nivel: ok / info / warn / danger)
    const estadoColor = (scoreRiesgo) =>
      scoreRiesgo >= 70 ? "danger" : scoreRiesgo >= 45 ? "warn" : scoreRiesgo >= 25 ? "info" : "ok";

    const rAtm = clamp(Number(pt.indice_riesgo_meteorologico ?? 20), 0, 100);
    const rSat = clamp(Number(sat.valoracion?.indice_severidad ?? (b13 * 2 + glm * 12)), 0, 100);
    const rAgua = clamp((ratioRio >= 1.5 ? 70 : ratioRio >= 1.25 ? 45 : 15) + (balHist < -40 ? 35 : balHist < -15 ? 20 : 0), 0, 100);
    const rAire = clamp(aqi * 0.7 + (pm25 > 35 ? 25 : 0), 0, 100);
    const rSuelo = clamp(fire * 0.7 + (suelo < 0.14 ? 30 : 0) + (vpd > 2.2 ? 20 : 0), 0, 100);
    const rMar = clamp((ex.mar?.oleaje_m ?? 0) * 28 + ((elev ?? 0) > 2000 ? 25 : 0), 0, 100);
    const rEv = clamp((sismoMag ? (sismoMag >= 5.5 ? 75 : sismoMag >= 4.2 ? 42 : 20) : 5) + nEventos * 18, 0, 100);
    const rEsp = clamp(kp * 12, 0, 100);

    const nodos = [
      {
        id: "atmosfera",
        label: "Atmósfera",
        icon: "🌤️",
        x: 300,
        y: 80,
        riesgo: rAtm,
        nivel: estadoColor(rAtm),
        resumen: `${act.temp_c ?? "--"}°C · ${act.condicion || "Variable"} · Presión Δ12h ${d12 >= 0 ? "+" : ""}${d12.toFixed(1)} hPa`,
        detalle: `Energía para tormentas (CAPE) máx ${Math.round(cape)} J/kg, lluvia 72h ${rain72.toFixed(1)} mm y ráfagas hasta ${Math.round(res72.rafaga_max_kmh ?? gust)} km/h.`,
      },
      {
        id: "satelite",
        label: "Satélite GOES-19",
        icon: "🛰️",
        x: 470,
        y: 135,
        riesgo: rSat,
        nivel: estadoColor(rSat),
        resumen: met.productos_disponibles ? `${met.productos_disponibles}/24 bandas · Topes ${b13.toFixed(1)}% · ${glm} rayos` : "Vista en vivo activa",
        detalle: met.productos_disponibles
          ? `GOES-19 confirma nubosidad ${met.cobertura_nubosa_pct ?? "--"}%, ${focos} focos de calor y vegetación Pseudo-NDVI ${met.pseudo_ndvi_medio ?? "N/D"}.`
          : "La imagen GOES-19 en vivo está disponible en portada y en la pestaña Satélite.",
      },
      {
        id: "agua",
        label: "Agua y Ríos",
        icon: "💧",
        x: 505,
        y: 285,
        riesgo: rAgua,
        nivel: estadoColor(rAgua),
        resumen: ex.rio?.disponible ? `Caudal ${ex.rio.caudal_actual_m3s} m³/s (máx ${ex.rio.caudal_max_7d_m3s})` : `Saldo 7d: ${bal7 >= 0 ? "+" : ""}${bal7.toFixed(1)} mm`,
        detalle: ex.rio?.disponible
          ? `Relación pico/promedio de río: ${ratioRio.toFixed(2)}×. Balance hídrico reciente (${cl.dias_historicos || 30}d): ${balHist >= 0 ? "+" : ""}${balHist.toFixed(1)} mm.`
          : `Sin río principal medido justo aquí; seguimos el balance de lluvia vs evaporación (${bal7 >= 0 ? "+" : ""}${bal7.toFixed(1)} mm en 7d).`,
      },
      {
        id: "suelo",
        label: "Suelo y Fuego",
        icon: "🌱",
        x: 375,
        y: 380,
        riesgo: rSuelo,
        nivel: estadoColor(rSuelo),
        resumen: `Humedad ${suelo.toFixed(2)} · Fuego ${Math.round(fire)}/100`,
        detalle: `La tierra retiene ${suelo < 0.16 ? "poca agua" : suelo < 0.34 ? "buena humedad" : "mucha agua"}. El aire ${vpd > 1.8 ? "está sediento y seca rápido" : "mantiene evaporación moderada"} (VPD ${vpd.toFixed(2)} kPa).`,
      },
      {
        id: "aire",
        label: "Aire y Salud",
        icon: "🌬️",
        x: 195,
        y: 380,
        riesgo: rAire,
        nivel: estadoColor(rAire),
        resumen: `Calidad ${Math.round(aqi)} (${aq.categoria_actual || "Buena"}) · UV ${uvMax.toFixed(1)}`,
        detalle: `Partículas finas PM2.5: ${pm25.toFixed(1)} µg/m³. ${aqi <= 50 ? "Aire muy limpio para actividades físicas." : "Conviene vigilar la ventilación si hay humo o polvo."}`,
      },
      {
        id: "mar_relieve",
        label: ex.mar?.disponible ? "Mar y Relieve" : "Relieve y Altura",
        icon: ex.mar?.disponible ? "🌊" : "⛰️",
        x: 85,
        y: 285,
        riesgo: rMar,
        nivel: estadoColor(rMar),
        resumen: elev !== null && elev !== undefined ? `${elev} m s.n.m.${ex.mar?.disponible ? ` · Ola ${ex.mar.oleaje_m ?? "--"} m` : ""}` : "Sin dato de altitud",
        detalle:
          (elev !== null && elev !== undefined
            ? `Estás a ${elev} metros sobre el nivel del mar (el agua hierve aprox. a ${(100 - elev / 300).toFixed(1)} °C). `
            : "") +
          (ex.mar?.disponible
            ? `Mar/estuario cercano: olas de ${ex.mar.oleaje_m ?? "--"} m (período ${ex.mar.periodo_s ?? "--"} s) y agua a ${ex.mar.temp_mar_c ?? "--"} °C.`
            : "Zona continental alejada de costa abierta."),
      },
      {
        id: "eventos",
        label: "Sismos y NASA",
        icon: "🌍",
        x: 120,
        y: 135,
        riesgo: rEv,
        nivel: estadoColor(rEv),
        resumen: `${ex.sismos?.total_7d ?? 0} sismos · ${nEventos} eventos NASA`,
        detalle: ex.sismos?.ultimo
          ? `Último sismo cercano: M${ex.sismos.ultimo.mag} a ${ex.sismos.ultimo.distancia_km} km (${ex.sismos.ultimo.lugar}). Eventos NASA EONET cercanos: ${nEventos}.`
          : `Sin sismos importantes (M≥3.5) en 800 km la última semana. Eventos NASA EONET en 1800 km: ${nEventos}.`,
      },
      {
        id: "espacio",
        label: "Sol y Espacio",
        icon: "☀️",
        x: 300,
        y: 230,
        riesgo: rEsp,
        nivel: estadoColor(rEsp),
        resumen: `Kp ${kp.toFixed(1)} · Confianza ${conf}%`,
        detalle: ex.espacio?.disponible
          ? `Tormenta geomagnética NOAA G${ex.espacio.g_scale}. ${ex.espacio.chance_aurora}. Los modelos meteorológicos coinciden en un ${conf}%.`
          : `El ensemble de modelos meteorológicos muestra una confianza estimada del ${conf}%.`,
      },
    ];

    // 2. Conexiones causales reales (detectadas dinámicamente)
    const enlaces = [];
    const addLink = (from, to, fuerza, titulo, explicacion, tipo = "info") => {
      enlaces.push({ from, to, fuerza, titulo, explicacion, tipo });
    };

    if (cape >= 700 || d12 <= -3 || b13 >= 8 || glm >= 1) {
      addLink(
        "atmosfera",
        "satelite",
        "fuerte",
        "Tormentas en desarrollo",
        `La energía del aire (CAPE ${Math.round(cape)} J/kg) y la presión en caída (${d12.toFixed(1)} hPa) se conectan con nubes altas (topes fríos ${b13.toFixed(1)}%) y ${glm} celdas de rayos vistas por GOES-19.`,
        "warn"
      );
    } else {
      addLink(
        "atmosfera",
        "satelite",
        "normal",
        "Validación cruzada cielo-satélite",
        "Tanto la atmósfera modelada como la imagen satelital coinciden en un escenario mayormente tranquilo sin tormentas profundas activas.",
        "ok"
      );
    }

    if (rain72 >= 20 || ratioRio >= 1.25) {
      addLink(
        "satelite",
        "agua",
        "fuerte",
        "Lluvias alimentando ríos",
        `Se esperan ${rain72.toFixed(1)} mm de lluvia en 72 horas y ${ex.rio?.disponible ? `el río cercano proyecta un pico de ${ex.rio.caudal_max_7d_m3s} m³/s (${ratioRio.toFixed(1)}× su promedio)` : "el suelo recibirá recarga directa"}.`,
        ratioRio >= 1.6 ? "danger" : "info"
      );
    } else {
      addLink(
        "agua",
        "suelo",
        "normal",
        "Humedad del terreno",
        `Con poca lluvia prevista (${rain72.toFixed(1)} mm), la tierra dependerá de su reserva actual (${suelo.toFixed(2)}) y de cuánto evapore el sol.`,
        bal7 < -10 ? "warn" : "ok"
      );
    }

    if (fire >= 40 || (suelo < 0.16 && vpd >= 1.6) || focos > 0) {
      addLink(
        "suelo",
        "aire",
        "fuerte",
        "Calor seco, fuego y humo",
        `La combinación de suelo seco (${suelo.toFixed(2)}), aire sediento (VPD ${vpd.toFixed(2)}) y peligro de incendio (${Math.round(fire)}/100) favorece la suspensión de polvo y humo${focos > 0 ? `, sumado a ${focos} focos detectados por GOES-19` : ""}.`,
        "danger"
      );
    } else {
      addLink(
        "suelo",
        "aire",
        "normal",
        "Aire y vegetación en equilibrio",
        "La humedad superficial ayuda a retener el polvo del suelo y mantener el aire respirable.",
        "ok"
      );
    }

    if (wind >= 25 && aqi > 60) {
      addLink(
        "atmosfera",
        "aire",
        "fuerte",
        "El viento renueva el aire",
        `Aunque hoy hay algo de carga en el aire (AQI ${Math.round(aqi)}), las ráfagas de ${Math.round(gust)} km/h ayudan a dispersar el humo y los contaminantes.`,
        "info"
      );
    } else if (wind < 12 && aqi > 60) {
      addLink(
        "atmosfera",
        "aire",
        "fuerte",
        "Calma que estanca el aire",
        `El viento muy suave (${Math.round(wind)} km/h) hace que las partículas (PM2.5 ${pm25.toFixed(1)}) queden acumuladas cerca del suelo.`,
        "warn"
      );
    }

    if (elev !== null && elev !== undefined && (elev >= 700 || uvMax >= 7)) {
      addLink(
        "mar_relieve",
        "aire",
        "normal",
        "Altura y radiación solar",
        `Estar a ${elev} m de altura ${elev >= 700 ? "hace que el sol pegue con más fuerza y el aire sea más fino" : "mantiene condiciones típicas de llanura/costa"} (UV máx ${uvMax.toFixed(1)}).`,
        uvMax >= 8 ? "warn" : "info"
      );
    }

    if (nEventos > 0 || sismoMag) {
      addLink(
        "eventos",
        "satelite",
        "normal",
        "Contexto geofísico y NASA",
        `Se detectan ${nEventos} eventos naturales activos (NASA EONET) y ${ex.sismos?.total_7d ?? 0} sismos recientes en la región amplia para contextualizar posibles plumas o tormentas.`,
        nEventos > 0 ? "warn" : "info"
      );
    }

    addLink(
      "espacio",
      "atmosfera",
      "normal",
      "Confianza y clima espacial",
      `El ensemble de ${ex.ensemble?.miembros ?? "múltiples"} escenarios indica ${conf}% de acuerdo. El índice solar Kp está en ${kp.toFixed(1)} (${kp >= 5 ? "tormenta solar activa" : "condiciones tranquilas"}).`,
      kp >= 5 ? "warn" : "ok"
    );

    // 3. Índice de Bienestar del Día (0–100)
    let bienestar = 92;
    if (temp > 30) bienestar -= (temp - 30) * 3.5;
    if (temp < 10) bienestar -= (10 - temp) * 2.5;
    if (rain72 > 10) bienestar -= Math.min(20, rain72 * 0.45);
    if (gust > 35) bienestar -= Math.min(18, (gust - 35) * 0.5);
    if (aqi > 50) bienestar -= Math.min(25, (aqi - 50) * 0.35);
    if (uvMax >= 8) bienestar -= 8;
    if (fire >= 60) bienestar -= 10;
    if (cape >= 1200) bienestar -= 8;
    bienestar = Math.round(clamp(bienestar, 12, 98));

    const bienestarTexto =
      bienestar >= 80
        ? "Día excelente y equilibrado"
        : bienestar >= 62
        ? "Buen día con recaudos simples"
        : bienestar >= 42
        ? "Día variable: planificá con atención"
        : "Día exigente: priorizá resguardo";

    // 4. Tarjetas "¿Puedo... hoy?" (6 decisiones cotidianas)
    const decisiones = [
      (() => {
        let s = 92;
        if (sens > 32 || sens < 4) s -= 28;
        else if (sens > 27 || sens < 9) s -= 12;
        if (aqi > 100) s -= 32;
        else if (aqi > 65) s -= 14;
        if (prob72 > 65) s -= 25;
        if (uvMax >= 8) s -= 10;
        if (gust > 45) s -= 15;
        s = Math.round(clamp(s, 10, 98));
        return {
          icono: "🏃",
          titulo: "Salir a caminar o correr",
          score: s,
          veredicto: s >= 75 ? "Sí, ideal" : s >= 50 ? "Con recaudos" : "Mejor bajo techo",
          razon:
            aqi > 100
              ? "El aire está cargado; evitá esfuerzo intenso afuera."
              : uvMax >= 8
              ? "Elegí antes de las 10 h o después de las 17 h por sol fuerte."
              : prob72 > 65
              ? "Hay chance alta de lluvia; llevá impermeable o plan B."
              : `Sensación agradable (${sens.toFixed(1)} °C) y aire ${aqi <= 50 ? "limpio" : "aceptable"}.`,
        };
      })(),
      (() => {
        let s = 90;
        if (prob72 > 60 || rain72 > 8) s -= 45;
        if (hum > 80) s -= 25;
        else if (hum > 68) s -= 10;
        if (wind > 12 && wind < 38) s += 6;
        if (vpd > 1.3) s += 5;
        s = Math.round(clamp(s, 8, 98));
        return {
          icono: "👕",
          titulo: "Colgar la ropa afuera",
          score: s,
          veredicto: s >= 72 ? "Sí, se seca bien" : s >= 45 ? "Atento al cielo" : "Mejor adentro",
          razon:
            prob72 > 60
              ? `Probabilidad de lluvia ${prob72}%. Riesgo de que se moje.`
              : hum > 80
              ? `Humedad alta (${hum}%): va a tardar bastante en secar.`
              : `Buen viento (${Math.round(wind)} km/h) y humedad controlada (${hum}%).`,
        };
      })(),
      (() => {
        let s = 50;
        let ver = "Depende del cultivo";
        let raz = "";
        if (rain72 >= 15 || bal7 > 4) {
          s = 25;
          ver = "No hace falta regar";
          raz = `Se esperan ${rain72.toFixed(1)} mm en 72h: aprovechá la lluvia natural.`;
        } else if (suelo < 0.16 || bal7 < -10) {
          s = 94;
          ver = "Sí, conviene regar";
          raz = `Tierra seca (${suelo.toFixed(2)}) y poca lluvia: regá al amanecer o atardecer.`;
        } else {
          s = 60;
          ver = "Riego liviano opcional";
          raz = "La tierra todavía tiene reserva útil, vigilá macetas y plantas jóvenes.";
        }
        return { icono: "🌱", titulo: "Regar el jardín o cultivo", score: s, veredicto: ver, razon: raz };
      })(),
      (() => {
        let s = 92;
        if (gust > 55) s -= 32;
        else if (gust > 40) s -= 15;
        if (rain72 > 25) s -= 26;
        else if (rain72 > 10) s -= 12;
        if (cape >= 1200 || glm >= 3) s -= 20;
        if (clouds > 85 && hum > 88) s -= 12;
        s = Math.round(clamp(s, 12, 98));
        return {
          icono: "🚗",
          titulo: "Manejar en ruta",
          score: s,
          veredicto: s >= 75 ? "Buen panorama" : s >= 50 ? "Precaución" : "Cuidado extremo",
          razon:
            gust > 55
              ? `Ráfagas intensas (${Math.round(gust)} km/h): sujetá firme el volante.`
              : rain72 > 20
              ? "Posible calzada mojada y menor visibilidad por lluvias."
              : "Sin viento peligroso ni tormentas fuertes inmediatas.",
        };
      })(),
      (() => {
        let s = 92 - clouds * 0.72;
        if (aqi > 90) s -= 15;
        const auroraBonus = Math.abs(data?.coordenadas?.lat ?? 0) >= 46 && kp >= 4.5;
        if (auroraBonus) s += 14;
        s = Math.round(clamp(s, 10, 98));
        return {
          icono: auroraBonus ? "🌌" : "⭐",
          titulo: auroraBonus ? "Estrellas / Auroras Australes" : "Mirar el cielo nocturno",
          score: s,
          veredicto: s >= 70 ? "Cielo despejado" : s >= 45 ? "A ratos nublado" : "Muy cubierto",
          razon: auroraBonus
            ? `¡Atención! Kp ${kp.toFixed(1)} en latitud alta: chance de aurora si despeja.`
            : clouds < 35
            ? `Pocas nubes (${clouds}%) para observar estrellas o la Luna.`
            : `Nubosidad actual de ${clouds}% dificulta la visibilidad.`,
        };
      })(),
      (() => {
        let s = 90 - fire * 0.85;
        if (gust > 40) s -= 20;
        s = Math.round(clamp(s, 8, 96));
        return {
          icono: "🔥",
          titulo: "Hacer asado / fogón seguro",
          score: s,
          veredicto: s >= 70 ? "Seguro con cuidado" : s >= 42 ? "Extremar recaudos" : "Evitar fuego abierto",
          razon:
            fire >= 60
              ? `Riesgo de incendio alto (${Math.round(fire)}/100): evitá chispas y brasas sueltas.`
              : gust > 35
              ? `Las ráfagas (${Math.round(gust)} km/h) pueden volar chispas.`
              : "Condiciones de fuego manejables en un lugar habilitado.",
        };
      })(),
    ];

    // 5. Relato narrativo en lenguaje natural (4 bloques)
    const relato = {
      ahora:
        `En **${data?.region || "tu ubicación"}** hace **${temp.toFixed(1)} °C** (sensación de **${sens.toFixed(1)} °C**) con **${(act.condicion || "tiempo variable").toLowerCase()}**. ` +
        `La humedad está en **${hum}%** (${hum > 75 ? "se siente húmedo" : hum < 35 ? "aire seco" : "ambiente cómodo"}) y el aire para respirar está **${(aq.categoria_actual || "bueno").toLowerCase()}** (AQI ${Math.round(aqi)}).` +
        (elev !== null && elev !== undefined ? ` Estás a **${elev} m** sobre el nivel del mar.` : ""),
      conexiones: enlaces.slice(0, 3).map((l) => `• **${l.titulo}:** ${l.explicacion}`),
      proximos:
        `En las próximas 72 horas se esperan **${rain72.toFixed(1)} mm** de lluvia (probabilidad máxima **${prob72}%**), ` +
        `temperaturas entre **${res72.temp_min_c ?? "--"}°** y **${res72.temp_max_c ?? "--"}°**, y ráfagas de hasta **${Math.round(res72.rafaga_max_kmh ?? gust)} km/h**. ` +
        `Según múltiples simulaciones meteorológicas, la **confianza del pronóstico es del ${conf}%** (${conf >= 80 ? "alta: coinciden casi todos los modelos" : conf >= 60 ? "media: puede ajustarse un poco" : "baja: conviene rechequear más tarde"}).`,
      queHacer:
        bienestar >= 75
          ? "Aprovechá el buen momento para actividades al aire libre. Igual llevá protección solar si el UV supera 6."
          : fire >= 65
          ? "Priorizá evitar cualquier fuente de fuego y mantené hidratación si estás bajo el sol."
          : cape >= 1000 || prob72 >= 70
          ? "Tené a mano ropa impermeable y evitá lugares expuestos si se escuchan truenos o sube el viento."
          : "Planificá tus salidas mirando las tarjetas '¿Puedo... hoy?' aquí abajo para elegir la mejor opción.",
    };

    const textoVoz =
      `Parte del tiempo para ${data?.region || "tu ubicación"}. ` +
      `Ahora hacen ${Math.round(temp)} grados con ${act.condicion || "tiempo variable"} y sensación de ${Math.round(sens)}. ` +
      `El índice de bienestar del día es ${bienestar} sobre 100: ${bienestarTexto}. ` +
      `En las próximas 72 horas se esperan ${rain72.toFixed(0)} milímetros de lluvia, con una confianza de pronóstico del ${conf} por ciento. ` +
      `La calidad del aire es ${aq.categoria_actual || "buena"}. ` +
      (enlaces[0] ? `Relación principal detectada: ${enlaces[0].titulo}. ${enlaces[0].explicacion}` : "");

    return {
      bienestar,
      bienestarTexto,
      nodos,
      enlaces,
      decisiones,
      relato,
      textoVoz,
    };
  }

  /* ========================================================================
     4. ASISTENTE CONVERSACIONAL (LOCAL INSTANTÁNEO + LLM OPCIONAL)
     ======================================================================== */
  function responderPreguntaLocal(pregunta, data, extras, analisis) {
    const q = pregunta.toLowerCase();
    const pt = data?.prediccion_tiempo || {};
    const act = pt.actual || {};
    const res72 = pt.resumen_72h || {};
    const cl = data?.estado_climatico || {};
    const amb = data?.estado_ambiental || {};
    const aq = amb.calidad_aire || {};
    const inc = amb.riesgo_incendios || {};
    const met = data?.satelite_goes19?.metricas || {};

    if (q.includes("lluev") || q.includes("lluvi") || q.includes("paragua")) {
      const p = Number(res72.precipitacion_total_mm ?? 0);
      const pr = Number(res72.prob_lluvia_max_pct ?? 0);
      return `En las próximas 72 horas se prevén ${p.toFixed(1)} mm de lluvia (probabilidad máxima del ${pr}%). ${pr >= 60 ? "Sí, conviene llevar paraguas o piloto." : pr >= 30 ? "Hay una chance moderada, mejor estar atento." : "No se esperan lluvias importantes por ahora."}`;
    }
    if (q.includes("torment") || q.includes("rayo") || q.includes("graniz")) {
      const cape = Math.round(res72.cape_max ?? act.cape_actual ?? 0);
      const glm = met.nucleos_rayos_glm ?? 0;
      const b13 = met.topes_extremos_b13_pct ?? 0;
      return `El aire tiene energía (CAPE) máxima de ${cape} J/kg. Desde el espacio, GOES-19 detecta ${glm} celdas de rayos y ${b13}% de nubes muy altas. ${cape >= 1000 || glm >= 2 ? "Hay riesgo real de tormentas eléctricas: evitá espacios abiertos si oscurece." : "Por ahora no se ven condiciones severas de tormenta."}`;
    }
    if (q.includes("regar") || q.includes("planta") || q.includes("cultiv") || q.includes("huert")) {
      const dec = analisis?.decisiones?.find((d) => d.titulo.includes("Regar"));
      return `${dec ? `${dec.veredicto}: ${dec.razon}` : ""} El balance proyectado de 7 días (lluvia menos evaporación) es ${(cl.balance_fut_7d_mm ?? 0) >= 0 ? "+" : ""}${cl.balance_fut_7d_mm ?? 0} mm.`;
    }
    if (q.includes("aire") || q.includes("respir") || q.includes("humo") || q.includes("polvo")) {
      return `La calidad del aire está en ${aq.us_aqi_actual ?? "--"} (${aq.categoria_actual || "Sin dato"}), con partículas finas PM2.5 de ${aq.pm2_5 ?? "--"} µg/m³. ${(aq.us_aqi_actual ?? 0) <= 50 ? "Es un aire excelente para salir y ventilar la casa." : "Si sos sensible, mejor evitar esfuerzo intenso afuera."}`;
    }
    if (q.includes("sol") || q.includes("uv") || q.includes("protector") || q.includes("playa")) {
      const uv = Number(res72.uv_max ?? 0);
      return `El índice UV máximo previsto es ${uv.toFixed(1)}. ${uv >= 8 ? "Muy fuerte: usá protector SPF 50+, gorra y evitá el sol entre las 10 y las 16 h." : uv >= 6 ? "Alto: conviene ponerse protector solar." : "Sol moderado a bajo."} El viento solar (Kp) está en ${extras?.espacio?.kp_actual ?? "N/D"}.`;
    }
    if (q.includes("sism") || q.includes("terremot") || q.includes("tembl") || q.includes("nasa") || q.includes("volc")) {
      const s = extras?.sismos;
      const e = extras?.eonet;
      const sTxt = s?.ultimo
        ? `El último sismo cercano (radio 800 km) fue de magnitud ${s.ultimo.mag} a ${s.ultimo.distancia_km} km (${s.ultimo.lugar}).`
        : "No hubo sismos relevantes (M≥3.5) en los últimos 7 días en un radio de 800 km.";
      const eTxt = e?.cercanos?.length
        ? ` NASA EONET registra ${e.cercanos.length} evento(s) cercano(s), como "${e.cercanos[0].titulo}" (${e.cercanos[0].distancia_km} km).`
        : " NASA EONET no marca eventos activos cercanos en 1800 km.";
      return sTxt + eTxt;
    }
    if (q.includes("rio") || q.includes("río") || q.includes("inund") || q.includes("crecid") || q.includes("caudal")) {
      if (extras?.rio?.disponible) {
        return `El río más cercano tiene un caudal actual de ${extras.rio.caudal_actual_m3s} m³/s y podría llegar a ${extras.rio.caudal_max_7d_m3s} m³/s en los próximos 7 días (${extras.rio.ratio_crecida}× su promedio habitual).`;
      }
      return `No hay un río principal medido en este punto exacto. Como referencia, el balance de lluvia de 7 días es ${(cl.balance_fut_7d_mm ?? 0) >= 0 ? "+" : ""}${cl.balance_fut_7d_mm ?? 0} mm.`;
    }
    if (q.includes("mar") || q.includes("ola") || q.includes("playa") || q.includes("costa")) {
      if (extras?.mar?.disponible) {
        return `El mar/estuario cercano registra olas de ${extras.mar.oleaje_m ?? "--"} m (cada ${extras.mar.periodo_s ?? "--"} s) y agua a ${extras.mar.temp_mar_c ?? "--"} °C.`;
      }
      return "Esta ubicación está lejos de costa marina abierta; podés elegir una ciudad costera como Mar del Plata, Montevideo o Valparaíso para ver el oleaje.";
    }
    if (q.includes("aurora") || q.includes("espacio") || q.includes("geomagn") || q.includes("kp")) {
      if (extras?.espacio?.disponible) {
        return `El índice geomagnético Kp actual es ${extras.espacio.kp_actual} (máx 24h: ${extras.espacio.kp_max_24h}). ${extras.espacio.chance_aurora}.`;
      }
      return "Aún no se pudo consultar el reporte solar de NOAA SWPC.";
    }
    if (q.includes("confi") || q.includes("segur") || q.includes("incertid") || q.includes("modelo")) {
      if (extras?.ensemble?.disponible) {
        return `Consultando ${extras.ensemble.miembros} simulaciones distintas del modelo ECMWF, la confianza es del ${extras.ensemble.confianza_pct}% (variación media de ±${extras.ensemble.spread_temp_c} °C).`;
      }
      return "La confianza se calcula comparando distintos escenarios del modelo ECMWF cuando está disponible la conexión.";
    }
    if (q.includes("fuego") || q.includes("incend") || q.includes("asado") || q.includes("fog")) {
      return `El peligro de incendios es ${inc.indice ?? "--"}/100 (${inc.nivel || "N/D"}). ${(inc.indice ?? 0) >= 60 ? "Alto: evitá fuego abierto." : "Moderado o bajo, siempre con cuidado del viento."}`;
    }
    if (q.includes("satel") || q.includes("satél") || q.includes("goes") || q.includes("banda")) {
      return `GOES-19 está monitoreando el sector con ${met.productos_disponibles ?? 0}/24 bandas analizadas. Nubosidad estimada: ${met.cobertura_nubosa_pct ?? "--"}%, topes fríos (tormenta): ${met.topes_extremos_b13_pct ?? "--"}%, focos de calor: ${met.nucleos_calor ?? 0}.`;
    }
    if (q.includes("luna") || q.includes("fase") || q.includes("marea") || q.includes("horosc") || q.includes("horósc") || q.includes("signo")) {
      const m = window.ObservatorioExperiencia?.getMoon?.();
      if (m) {
        return `Hoy estamos en ${m.faseIcono} ${m.faseNombre} (${m.iluminacionPct}% iluminada, día ${m.edadDias} del ciclo), con la Luna transitando por ${m.signoLunar.simbolo} ${m.signoLunar.nombre}. Mareas: ${m.faseMarea} Huerta: ${m.faseHuerta} Podés ver tu Horóscopo Lunar completo en la sección 🌙 Luna.`;
      }
      return "Podés consultar la fase lunar actual, las próximas fechas clave y el Horóscopo Lunar en la sección 🌙 Luna de la barra inferior.";
    }
    if (q.includes("hist") || q.includes("pasad") || q.includes("antes") || q.includes("años") || q.includes("normal") || q.includes("mes")) {
      const hist = window.ObservatorioExperiencia?.getHistorico?.();
      if (Array.isArray(hist) && hist.length >= 2) {
        const hoyH = hist[hist.length - 1];
        const ant = hist.slice(0, -1);
        const prom = round1(ant.reduce((s, x) => s + x.tempMedia, 0) / ant.length);
        const diff = round1(hoyH.tempMedia - prom);
        return `Comparando esta misma semana con hace 1, 5, 10 y 20 años: hoy promediamos ${hoyH.tempMedia} °C frente a un histórico de ${prom} °C (${diff >= 0 ? "+" : ""}${diff} °C). En 30 días el balance de agua fue ${(cl.balance_hist_mm ?? 0) >= 0 ? "+" : ""}${cl.balance_hist_mm ?? 0} mm. Abrí la sección 📊 Histórico para ver el gráfico completo.`;
      }
      return `En los últimos ${cl.dias_historicos || 30} días el saldo hídrico fue ${(cl.balance_hist_mm ?? 0) >= 0 ? "+" : ""}${cl.balance_hist_mm ?? 0} mm. Abrí la sección 📊 Histórico para comparar esta semana con hace 1, 5, 10 y 20 años.`;
    }
    if (q.includes("camar") || q.includes("cámar") || q.includes("mapa") || q.includes("vivo")) {
      return `En la sección 🛰️ En Vivo tenés las imágenes satelitales GOES-19, un mapa global interactivo de satélite y radar, y acceso directo a cámaras públicas en vivo cercanas a ${data?.region || "tu ubicación"} con sus fuentes oficiales.`;
    }
    if (q.includes("ropa") || q.includes("abrigo") || q.includes("salir") || q.includes("vestir")) {
      const t = Number(act.sensacion_c ?? act.temp_c ?? 20);
      const abrigo = t < 10 ? "abrigo fuerte" : t < 17 ? "buzo o campera liviana" : t < 26 ? "ropa cómoda y fresca" : "ropa muy liviana, gorra y agua";
      return `Con sensación de ${t.toFixed(1)} °C, viento de ${Math.round(act.viento_kmh ?? 0)} km/h y lluvia prevista de ${res72.precipitacion_total_mm ?? 0} mm en 72h, te conviene ${abrigo}.`;
    }
    const prof = window.ObservatorioExperiencia?.getProfile?.() || { rol: "cotidiano", nivel: "simple" };
    const notaPerfil =
      prof.rol === "huerta"
        ? ` Para tu huerta/jardín: humedad del suelo ${cl.humedad_suelo_m3 ?? "N/D"} y balance 7 días ${(cl.balance_fut_7d_mm ?? 0) >= 0 ? "+" : ""}${cl.balance_fut_7d_mm ?? 0} mm.`
        : prof.rol === "deporte"
        ? ` Para entrenar afuera: aire AQI ${aq.us_aqi_actual ?? "--"}, UV máx ${res72.uv_max ?? "--"} y ráfagas de ${Math.round(act.rafagas_kmh ?? 0)} km/h.`
        : prof.rol === "viajes"
        ? ` Para rutas y viajes: ráfagas máx 72h ${Math.round(res72.rafaga_max_kmh ?? 0)} km/h y lluvia acumulada ${res72.precipitacion_total_mm ?? 0} mm.`
        : "";
    return (
      `Como tu meteorólogo personal en ${data?.region || "tu ubicación"}: hoy hace ${act.temp_c ?? "--"} °C (${act.condicion || "Variable"}), ` +
      `bienestar del día ${analisis?.bienestar ?? "--"}/100, lluvia prevista en 72h de ${res72.precipitacion_total_mm ?? 0} mm y aire ${aq.categoria_actual || "bueno"}.` +
      notaPerfil +
      ` Preguntame por el día, la semana, el histórico, la Luna, las cámaras en vivo, tormentas, riego o qué ropa llevar.`
    );
  }

  function loadLlmCfg() {
    try {
      return JSON.parse(localStorage.getItem(LS_LLM_CFG_KEY) || "null") || { endpoint: "", model: "", apiKey: "" };
    } catch {
      return { endpoint: "", model: "", apiKey: "" };
    }
  }

  async function consultarLlmOpcional(pregunta, data, extras, analisis) {
    const cfg = loadLlmCfg();
    if (!cfg.endpoint || !cfg.model) return null;
    const profile = window.ObservatorioExperiencia?.getProfile?.() || { rol: "cotidiano", nivel: "simple" };
    const moon = window.ObservatorioExperiencia?.getMoon?.() || null;
    const historico = window.ObservatorioExperiencia?.getHistorico?.() || null;
    const context = JSON.stringify({
      region: data?.region,
      coordenadas: data?.coordenadas,
      perfil_usuario: profile,
      actual: data?.prediccion_tiempo?.actual,
      resumen_72h: data?.prediccion_tiempo?.resumen_72h,
      clima: {
        estado: data?.estado_climatico?.estado_hidrico,
        balance_hist_mm: data?.estado_climatico?.balance_hist_mm,
        balance_fut_7d_mm: data?.estado_climatico?.balance_fut_7d_mm,
      },
      aire: {
        aqi: data?.estado_ambiental?.calidad_aire?.us_aqi_actual,
        categoria: data?.estado_ambiental?.calidad_aire?.categoria_actual,
        pm2_5: data?.estado_ambiental?.calidad_aire?.pm2_5,
      },
      incendios: data?.estado_ambiental?.riesgo_incendios?.indice,
      satelite: data?.satelite_goes19?.metricas,
      luna: moon ? { fase: moon.faseNombre, iluminacion_pct: moon.iluminacionPct, signo_lunar: moon.signoLunar?.nombre } : null,
      historico_comparativo: historico,
      fuentes_extra: extras,
      relaciones: analisis?.enlaces?.map((l) => `${l.titulo}: ${l.explicacion}`),
    });

    const headers = { "Content-Type": "application/json" };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    try {
      const resp = await fetch(cfg.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            {
              role: "system",
              content:
                `Sos un meteorólogo especialista y divulgador cercano en español para personas sin conocimientos técnicos. Perfil del usuario: ${profile.rol}, nivel: ${profile.nivel}. Explicá con claridad cómo influye el tiempo del día, la semana y los meses, conectando todas las fuentes abiertas (satélite, aire, agua, histórico y fase lunar). Nunca inventes datos fuera del JSON.`,
            },
            {
              role: "user",
              content: `Datos actuales:\n${context}\n\nPregunta: ${pregunta}`,
            },
          ],
          temperature: 0.4,
          max_tokens: 450,
        }),
      });
      if (!resp.ok) return null;
      const json = await resp.json();
      return json?.choices?.[0]?.message?.content?.trim() || null;
    } catch {
      return null;
    }
  }

  /* ========================================================================
     5. RENDERIZADO VISUAL (MODO LENGUAJE CLARO, FUENTES, GRAFO, VOZ, CHAT)
     ======================================================================== */
  function mdBold(txt) {
    return esc(txt).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  function renderFuentesStatus(msg) {
    const badge = el("extra-sources-status");
    if (badge) badge.textContent = msg;
  }

  function renderGaugeBienestar(containerId, score, label) {
    const box = el(containerId);
    if (!box) return;
    const r = 46;
    const circ = 2 * Math.PI * r;
    const dash = (clamp(score, 0, 100) / 100) * circ;
    const color = score >= 78 ? "var(--ok)" : score >= 58 ? "var(--info)" : score >= 38 ? "var(--warn)" : "var(--danger)";
    box.innerHTML = `
      <svg class="wellness-gauge-svg" viewBox="0 0 120 120" role="img" aria-label="Índice de bienestar ${score} de 100">
        <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--border-strong)" stroke-width="10" />
        <circle cx="60" cy="60" r="${r}" fill="none" stroke="${color}" stroke-width="10"
          stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}"
          transform="rotate(-90 60 60)" />
        <text x="60" y="57" text-anchor="middle" font-size="26" font-weight="700" fill="var(--ink)" font-family="var(--font-mono)">${score}</text>
        <text x="60" y="75" text-anchor="middle" font-size="10" fill="var(--ink-muted)" font-family="var(--font-sans)">DE 100</text>
      </svg>
      <div class="wellness-caption">
        <div class="wellness-title">Bienestar del Día</div>
        <div class="wellness-sub">${esc(label)}</div>
      </div>`;
  }

  function renderGrafoInterrelaciones(analisis) {
    const svg = el("causal-graph-svg");
    const detail = el("causal-node-detail");
    if (!svg || !analisis) return;

    const nodoMap = Object.fromEntries(analisis.nodos.map((n) => [n.id, n]));
    const colorVar = (nivel) =>
      nivel === "danger" ? "#ef4444" : nivel === "warn" ? "#f59e0b" : nivel === "info" ? "#0ea5e9" : "#22c55e";

    let linksHtml = "";
    analisis.enlaces.forEach((lk, idx) => {
      const a = nodoMap[lk.from];
      const b = nodoMap[lk.to];
      if (!a || !b) return;
      const stroke = colorVar(lk.tipo);
      const sw = lk.fuerza === "fuerte" ? 3.2 : 1.8;
      const dash = lk.fuerza === "fuerte" ? "" : `stroke-dasharray="5,5"`;
      linksHtml += `<line class="causal-link" data-link="${idx}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${stroke}" stroke-width="${sw}" stroke-opacity="0.72" ${dash} />`;
    });

    let nodesHtml = "";
    analisis.nodos.forEach((n) => {
      const c = colorVar(n.nivel);
      const active = intelState.selectedNode === n.id;
      nodesHtml += `
        <g class="causal-node ${active ? "active" : ""}" data-node="${n.id}" transform="translate(${n.x}, ${n.y})" style="cursor:pointer;">
          <circle r="${active ? 34 : 29}" fill="var(--surface)" stroke="${c}" stroke-width="${active ? 4 : 2.5}" />
          <circle r="22" fill="${c}" fill-opacity="0.13" />
          <text y="6" text-anchor="middle" font-size="18">${n.icon}</text>
          <text y="48" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ink)">${esc(n.label)}</text>
        </g>`;
    });

    svg.innerHTML = `<g>${linksHtml}${nodesHtml}</g>`;

    svg.querySelectorAll(".causal-node").forEach((g) => {
      g.addEventListener("click", () => {
        intelState.selectedNode = g.dataset.node;
        renderGrafoInterrelaciones(analisis);
      });
    });

    if (detail) {
      const sel = nodoMap[intelState.selectedNode] || analisis.nodos[0];
      const related = analisis.enlaces.filter((l) => l.from === sel.id || l.to === sel.id);
      detail.innerHTML = `
        <div class="causal-detail-head">
          <span class="causal-detail-icon">${sel.icon}</span>
          <div>
            <strong>${esc(sel.label)}</strong>
            <div class="causal-detail-sub">${esc(sel.resumen)}</div>
          </div>
          <span class="badge badge-${sel.nivel === "danger" ? "danger" : sel.nivel === "warn" ? "warn" : sel.nivel === "info" ? "info" : "ok"}">${sel.nivel === "danger" ? "Atención" : sel.nivel === "warn" ? "Vigilar" : sel.nivel === "info" ? "Activo" : "Normal"}</span>
        </div>
        <p style="margin:8px 0 10px 0;font-size:0.9rem;color:var(--ink-secondary);">${esc(sel.detalle)}</p>
        ${
          related.length
            ? `<div class="causal-rel-list">${related
                .map(
                  (r) =>
                    `<div class="causal-rel-item"><strong>${esc(r.titulo)}:</strong> ${esc(r.explicacion)}</div>`
                )
                .join("")}</div>`
            : ""
        }`;
    }
  }

  function renderDecisionesGrid(containerId, decisiones) {
    const grid = el(containerId);
    if (!grid || !decisiones) return;
    grid.innerHTML = decisiones
      .map((d) => {
        const cls = d.score >= 72 ? "ok" : d.score >= 45 ? "warn" : "danger";
        return `
          <div class="decision-card decision-${cls}">
            <div class="decision-top">
              <span class="decision-icon">${d.icono}</span>
              <span class="badge badge-${cls} mono">${d.score}/100</span>
            </div>
            <div class="decision-title">${esc(d.titulo)}</div>
            <div class="decision-verdict">${esc(d.veredicto)}</div>
            <p class="decision-reason">${esc(d.razon)}</p>
          </div>`;
      })
      .join("");
  }

  function renderNuevasFuentes(extras) {
    const grid = el("extra-sources-grid");
    if (!grid) return;
    const ex = extras || {};
    const cards = [
      {
        icono: "⛰️",
        fuente: "Open-Meteo Elevation",
        titulo: "Altitud del Terreno",
        valor: ex.elevacion_m !== null && ex.elevacion_m !== undefined ? `${ex.elevacion_m} m` : "No disponible",
        desc:
          ex.elevacion_m !== null && ex.elevacion_m !== undefined
            ? `Sobre el nivel del mar · El agua hierve aprox. a ${(100 - ex.elevacion_m / 300).toFixed(1)} °C.`
            : "Esperando lectura de relieve.",
        badge: ex.elevacion_m !== null && ex.elevacion_m !== undefined ? "ok" : "info",
      },
      {
        icono: "🌊",
        fuente: "Open-Meteo Flood (GloFAS)",
        titulo: "Caudal de Ríos (7 días)",
        valor: ex.rio?.disponible ? `${ex.rio.caudal_actual_m3s} m³/s` : "Sin río principal",
        desc: ex.rio?.disponible
          ? `Máx previsto: ${ex.rio.caudal_max_7d_m3s} m³/s (${ex.rio.ratio_crecida}× su media).`
          : "No hay cuenca grande modelada justo en esta coordenada.",
        badge: ex.rio?.disponible ? (ex.rio.ratio_crecida >= 1.6 ? "danger" : ex.rio.ratio_crecida >= 1.25 ? "warn" : "ok") : "info",
      },
      {
        icono: "🚢",
        fuente: "Open-Meteo Marine",
        titulo: "Estado del Mar / Estuario",
        valor: ex.mar?.disponible ? `${ex.mar.oleaje_m ?? "--"} m` : "Zona interior",
        desc: ex.mar?.disponible
          ? `Olas cada ${ex.mar.periodo_s ?? "--"} s · Agua a ${ex.mar.temp_mar_c ?? "--"} °C.`
          : "Alejado de la costa marina abierta.",
        badge: ex.mar?.disponible ? "info" : "info",
      },
      {
        icono: "🎯",
        fuente: "ECMWF Ensemble (Multi-modelo)",
        titulo: "Confianza del Pronóstico",
        valor: ex.ensemble?.disponible ? `${ex.ensemble.confianza_pct}%` : "Calculando...",
        desc: ex.ensemble?.disponible
          ? `${ex.ensemble.miembros} simulaciones · Desvío ±${ex.ensemble.spread_temp_c} °C.`
          : "Comparando múltiples escenarios atmosféricos.",
        badge: ex.ensemble?.disponible ? (ex.ensemble.confianza_pct >= 75 ? "ok" : ex.ensemble.confianza_pct >= 55 ? "info" : "warn") : "info",
      },
      {
        icono: "🌋",
        fuente: "USGS Earthquake Catalog",
        titulo: "Sismos Cercanos (7 días)",
        valor: ex.sismos?.disponible ? `${ex.sismos.total_7d} eventos` : "Sin reporte",
        desc: ex.sismos?.ultimo
          ? `Último: M${ex.sismos.ultimo.mag} a ${ex.sismos.ultimo.distancia_km} km (${ex.sismos.ultimo.lugar}).`
          : "Sin sismos ≥ 3.5 en 800 km esta semana.",
        badge: ex.sismos?.ultimo?.mag >= 5.0 ? "warn" : "ok",
      },
      {
        icono: "🛰️",
        fuente: "NASA EONET v3",
        titulo: "Eventos Naturales Activos",
        valor: ex.eonet?.disponible ? `${ex.eonet.cercanos.length} cerca` : "Sin reporte",
        desc: ex.eonet?.cercanos?.length
          ? `${ex.eonet.cercanos[0].categoria}: ${ex.eonet.cercanos[0].titulo} (${ex.eonet.cercanos[0].distancia_km} km).`
          : `Monitoreando ${ex.eonet?.total_global ?? "--"} eventos globales; ninguno a <1800 km.`,
        badge: ex.eonet?.cercanos?.length ? "warn" : "ok",
      },
      {
        icono: "☀️",
        fuente: "NOAA SWPC Space Weather",
        titulo: "Clima Espacial (Índice Kp)",
        valor: ex.espacio?.disponible ? `Kp ${ex.espacio.kp_actual}` : "Sin reporte",
        desc: ex.espacio?.disponible
          ? `Escala G${ex.espacio.g_scale} · ${ex.espacio.chance_aurora}.`
          : "Consultando actividad geomagnética.",
        badge: ex.espacio?.kp_actual >= 5 ? "warn" : "ok",
      },
    ];

    grid.innerHTML = cards
      .map(
        (c) => `
      <div class="source-card">
        <div class="source-card-top">
          <span class="source-icon">${c.icono}</span>
          <span class="badge badge-${c.badge}">${esc(c.fuente)}</span>
        </div>
        <div class="source-title">${esc(c.titulo)}</div>
        <div class="source-val mono">${esc(c.valor)}</div>
        <div class="source-desc">${esc(c.desc)}</div>
      </div>`
      )
      .join("");

    renderFuentesStatus(
      ex._demo
        ? "Modo demostrativo: datos ilustrativos de las 7 fuentes científicas abiertas."
        : "7 fuentes científicas públicas conectadas en tiempo real."
    );
  }

  function renderGlosarioGrid() {
    const grid = el("glossary-grid");
    if (!grid) return;
    grid.innerHTML = Object.entries(GLOSARIO_HUMANO)
      .map(
        ([k, g]) => `
        <button class="glossary-item" type="button" data-glos="${esc(k)}">
          <div class="glossary-item-title">${esc(g.nombreSimple)}</div>
          <div class="glossary-item-tech">${esc(g.titulo)}</div>
        </button>`
      )
      .join("");

    grid.querySelectorAll(".glossary-item").forEach((btn) => {
      btn.addEventListener("click", () => abrirGlosarioModal(btn.dataset.glos));
    });
  }

  function obtenerValorActualParaGlosario(clave) {
    const d = intelState.lastData;
    const ex = intelState.extras;
    if (!d) return { val: null, texto: "Sin datos", extra: null };
    const act = d.prediccion_tiempo?.actual || {};
    const res72 = d.prediccion_tiempo?.resumen_72h || {};
    const baro = d.prediccion_tiempo?.tendencia_barometrica || {};
    const aq = d.estado_ambiental?.calidad_aire || {};
    const inc = d.estado_ambiental?.riesgo_incendios || {};
    const met = d.satelite_goes19?.metricas || {};
    const cl = d.estado_climatico || {};

    switch (clave) {
      case "temperatura": return { val: act.temp_c, texto: `${act.temp_c ?? "--"} °C` };
      case "humedad": return { val: act.humedad_pct, texto: `${act.humedad_pct ?? "--"}%` };
      case "presion": return { val: act.presion_hpa, texto: `${act.presion_hpa ?? "--"} hPa (Δ12h ${baro.delta_12h_hpa ?? "--"})`, extra: { delta12h: baro.delta_12h_hpa } };
      case "viento": return { val: act.rafagas_kmh ?? act.viento_kmh, texto: `${act.viento_kmh ?? "--"} / ráf. ${act.rafagas_kmh ?? "--"} km/h` };
      case "cape": return { val: res72.cape_max ?? act.cape_actual, texto: `${res72.cape_max ?? act.cape_actual ?? "--"} J/kg` };
      case "aqi": return { val: aq.us_aqi_actual, texto: `${aq.us_aqi_actual ?? "--"} (${aq.categoria_actual || ""})` };
      case "pm25": return { val: aq.pm2_5, texto: `${aq.pm2_5 ?? "--"} µg/m³` };
      case "vpd": return { val: act.vpd_kpa, texto: `${act.vpd_kpa ?? "--"} kPa` };
      case "suelo": return { val: cl.humedad_suelo_m3 ?? act.humedad_suelo_m3, texto: `${cl.humedad_suelo_m3 ?? act.humedad_suelo_m3 ?? "--"} m³/m³` };
      case "et0": return { val: cl.et0_fut_7d_mm !== undefined ? cl.et0_fut_7d_mm / 7 : null, texto: `${cl.et0_fut_7d_mm ?? "--"} mm en 7 días` };
      case "ndvi": return { val: met.pseudo_ndvi_medio, texto: `${met.pseudo_ndvi_medio ?? "N/D"}` };
      case "incendios": return { val: inc.indice, texto: `${inc.indice ?? "--"}/100` };
      case "b13": return { val: met.topes_extremos_b13_pct, texto: `${met.topes_extremos_b13_pct ?? "--"}%` };
      case "glm": return { val: met.nucleos_rayos_glm, texto: `${met.nucleos_rayos_glm ?? "--"} celdas` };
      case "uv": return { val: res72.uv_max, texto: `UV ${res72.uv_max ?? "--"}` };
      case "rio": return { val: ex?.rio?.ratio_crecida ?? null, texto: ex?.rio?.disponible ? `${ex.rio.caudal_actual_m3s} m³/s (${ex.rio.ratio_crecida}×)` : "Sin río cercano" };
      case "confianza": return { val: ex?.ensemble?.confianza_pct ?? null, texto: ex?.ensemble?.disponible ? `${ex.ensemble.confianza_pct}%` : "Calculando..." };
      case "kp": return { val: ex?.espacio?.kp_actual ?? null, texto: ex?.espacio?.disponible ? `Kp ${ex.espacio.kp_actual}` : "Sin dato" };
      case "sismos": return { val: ex?.sismos?.ultimo?.mag ?? null, texto: ex?.sismos?.ultimo ? `M${ex.sismos.ultimo.mag} (${ex.sismos.ultimo.distancia_km} km)` : "Sin sismos recientes" };
      default: return { val: null, texto: "N/D" };
    }
  }

  function abrirGlosarioModal(clave) {
    const g = GLOSARIO_HUMANO[clave];
    const modal = el("modal-glosario");
    if (!g || !modal) return;
    const { val, texto, extra } = obtenerValorActualParaGlosario(clave);
    const ev = g.evaluar(val, extra);

    el("modal-glos-title").textContent = g.nombreSimple;
    el("modal-glos-tech").textContent = `Término técnico: ${g.titulo}`;
    el("modal-glos-val").textContent = texto;
    el("modal-glos-badge").className = `badge badge-${ev.cls}`;
    el("modal-glos-badge").textContent = ev.nivel;
    el("modal-glos-bar").style.width = `${ev.pct}%`;
    el("modal-glos-bar").className = `meter-fill meter-${ev.cls}`;
    el("modal-glos-frase").textContent = ev.frase;
    el("modal-glos-analogia").textContent = g.analogia;
    el("modal-glos-accion").textContent = g.queHacer;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  function cerrarGlosarioModal() {
    const modal = el("modal-glosario");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function inyectarBotonesGlosario() {
    const mapa = [
      ["tel-humedad", "humedad"],
      ["tel-viento", "viento"],
      ["tel-presion", "presion"],
      ["tel-aqi", "aqi"],
      ["tel-fire", "incendios"],
      ["agro-vpd", "vpd"],
      ["agro-soil", "suelo"],
      ["agro-sun-uv", "uv"],
      ["sat-ndvi", "ndvi"],
      ["sat-b13", "b13"],
      ["sat-rayos", "glm"],
      ["amb-pm", "pm25"],
    ];
    mapa.forEach(([targetId, clave]) => {
      const valEl = el(targetId);
      const cell = valEl?.closest(".telemetry-cell, .kpi-tile");
      const labelEl = cell?.querySelector(".telemetry-label");
      if (!labelEl || labelEl.dataset.glosAdded) return;
      labelEl.dataset.glosAdded = "1";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "glos-help-btn";
      btn.title = "¿Qué significa esto en palabras simples?";
      btn.textContent = "?";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        abrirGlosarioModal(clave);
      });
      labelEl.appendChild(btn);
    });
  }

  function aplicarLenguajeClaro(data) {
    document.body.classList.toggle("plain-lang", intelState.plainMode);
    const btn = el("btn-plain-lang");
    if (btn) {
      btn.textContent = intelState.plainMode ? "Lenguaje Claro: ON" : "Modo Técnico";
      btn.classList.toggle("btn-plain-active", intelState.plainMode);
    }
    if (!data || !intelState.plainMode) return;

    const act = data.prediccion_tiempo?.actual || {};
    const baro = data.prediccion_tiempo?.tendencia_barometrica || {};
    const aq = data.estado_ambiental?.calidad_aire || {};
    const inc = data.estado_ambiental?.riesgo_incendios || {};
    const evH = GLOSARIO_HUMANO.humedad.evaluar(act.humedad_pct);
    const evP = GLOSARIO_HUMANO.presion.evaluar(act.presion_hpa, { delta12h: baro.delta_12h_hpa });
    const evV = GLOSARIO_HUMANO.viento.evaluar(act.rafagas_kmh ?? act.viento_kmh);
    const evA = GLOSARIO_HUMANO.aqi.evaluar(aq.us_aqi_actual);
    const evF = GLOSARIO_HUMANO.incendios.evaluar(inc.indice);

    if (el("tel-rocio")) el("tel-rocio").textContent = `${evH.nivel} · rocío ${act.punto_rocio_c ?? "--"}°`;
    if (el("tel-baro-delta")) el("tel-baro-delta").textContent = evP.nivel;
    if (el("tel-rafagas")) el("tel-rafagas").textContent = `${evV.nivel} (ráf. ${act.rafagas_kmh ?? "--"})`;
    if (el("tel-aqi-cat")) el("tel-aqi-cat").textContent = evA.nivel;
    if (el("tel-fire-lvl")) el("tel-fire-lvl").textContent = evF.nivel;
  }

  function renderNarrativaYChat(analisis) {
    const storyEl = el("intel-narrative");
    if (storyEl && analisis) {
      storyEl.innerHTML = `
        <div class="narrative-block">
          <h4>📍 ¿Qué está pasando ahora?</h4>
          <p>${mdBold(analisis.relato.ahora)}</p>
        </div>
        <div class="narrative-block">
          <h4>🔗 ¿Cómo se conectan las señales?</h4>
          ${analisis.relato.conexiones.map((c) => `<p>${mdBold(c)}</p>`).join("")}
        </div>
        <div class="narrative-block">
          <h4>🔮 ¿Qué viene y qué tan seguro es?</h4>
          <p>${mdBold(analisis.relato.proximos)}</p>
        </div>
        <div class="narrative-block highlight">
          <h4>✅ ¿Qué conviene hacer hoy?</h4>
          <p>${mdBold(analisis.relato.queHacer)}</p>
        </div>`;
    }

    const spotlight = el("hero-plain-summary");
    if (spotlight && analisis) {
      spotlight.innerHTML = mdBold(analisis.relato.ahora) + " " + mdBold(analisis.relato.queHacer);
    }

    renderGaugeBienestar("hero-wellness-gauge", analisis.bienestar, analisis.bienestarTexto);
    renderGaugeBienestar("intel-wellness-gauge", analisis.bienestar, analisis.bienestarTexto);
  }

  function appendChatMsg(role, text) {
    const box = el("intel-chat-messages");
    if (!box) return;
    const div = document.createElement("div");
    div.className = `chat-msg chat-${role}`;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async function enviarPreguntaChat(pregunta) {
    const q = String(pregunta || "").trim();
    if (!q || !intelState.lastData) return;
    appendChatMsg("user", q);
    const inp = el("intel-chat-input");
    if (inp) inp.value = "";

    const cfg = loadLlmCfg();
    let respuesta = null;
    if (cfg.endpoint && cfg.model) {
      appendChatMsg("bot", "Consultando tu modelo de lenguaje conectado...");
      respuesta = await consultarLlmOpcional(q, intelState.lastData, intelState.extras, intelState.analisis);
      const box = el("intel-chat-messages");
      if (box?.lastChild?.textContent?.startsWith("Consultando tu modelo")) {
        box.removeChild(box.lastChild);
      }
    }
    if (!respuesta) {
      respuesta = responderPreguntaLocal(q, intelState.lastData, intelState.extras, intelState.analisis);
    }
    appendChatMsg("bot", respuesta);
  }

  function leerParteEnVozAlta() {
    if (!("speechSynthesis" in window)) {
      alert("Tu navegador no soporta lectura en voz alta.");
      return;
    }
    const btn = el("btn-voice-brief");
    if (intelState.speaking) {
      window.speechSynthesis.cancel();
      intelState.speaking = false;
      if (btn) btn.textContent = "🔊 Escuchar parte";
      return;
    }
    const txt = intelState.analisis?.textoVoz;
    if (!txt) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(txt);
    utt.lang = "es-AR";
    utt.rate = 1.0;
    utt.onend = () => {
      intelState.speaking = false;
      if (btn) btn.textContent = "🔊 Escuchar parte";
    };
    utt.onerror = () => {
      intelState.speaking = false;
      if (btn) btn.textContent = "🔊 Escuchar parte";
    };
    intelState.speaking = true;
    if (btn) btn.textContent = "⏹ Detener voz";
    window.speechSynthesis.speak(utt);
  }

  function actualizarTodoElAnalisis() {
    if (!intelState.lastData) return;
    const analisis = analizarInterrelaciones(intelState.lastData, intelState.extras);
    intelState.analisis = analisis;
    aplicarLenguajeClaro(intelState.lastData);
    renderNarrativaYChat(analisis);
    renderGrafoInterrelaciones(analisis);
    renderDecisionesGrid("hero-decisions-mini", analisis.decisiones.slice(0, 3));
    renderDecisionesGrid("intel-decisions-grid", analisis.decisiones);
    renderNuevasFuentes(intelState.extras);
  }

  function bindIntelUI() {
    el("btn-plain-lang")?.addEventListener("click", () => {
      intelState.plainMode = !intelState.plainMode;
      localStorage.setItem(LS_PLAIN_LANG_KEY, intelState.plainMode ? "1" : "0");
      aplicarLenguajeClaro(intelState.lastData);
    });

    el("btn-voice-brief")?.addEventListener("click", leerParteEnVozAlta);
    el("btn-voice-brief-2")?.addEventListener("click", leerParteEnVozAlta);

    el("btn-goto-intel-tab")?.addEventListener("click", () => {
      const tabBtn = el("tab-btn-intel");
      tabBtn?.click();
    });

    el("modal-glos-close")?.addEventListener("click", cerrarGlosarioModal);
    el("modal-glosario")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-glosario") cerrarGlosarioModal();
    });

    el("intel-chat-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      enviarPreguntaChat(el("intel-chat-input")?.value || "");
    });

    document.querySelectorAll(".chat-chip").forEach((chip) => {
      chip.addEventListener("click", () => enviarPreguntaChat(chip.dataset.q || chip.textContent));
    });

    el("btn-llm-save")?.addEventListener("click", () => {
      const endpoint = (el("input-llm-endpoint")?.value || "").trim();
      const model = (el("input-llm-model")?.value || "").trim();
      const apiKey = (el("input-llm-key")?.value || "").trim();
      localStorage.setItem(LS_LLM_CFG_KEY, JSON.stringify({ endpoint, model, apiKey }));
      const st = el("llm-status");
      if (st) {
        st.textContent = endpoint && model
          ? `IA externa configurada (${model}). Las preguntas usarán ese modelo con respaldo local.`
          : "Usando el explicador local gratuito integrado (sin clave).";
      }
    });

    const cfg = loadLlmCfg();
    if (el("input-llm-endpoint")) el("input-llm-endpoint").value = cfg.endpoint || "";
    if (el("input-llm-model")) el("input-llm-model").value = cfg.model || "";
    if (el("input-llm-key")) el("input-llm-key").value = cfg.apiKey || "";

    inyectarBotonesGlosario();
    renderGlosarioGrid();
  }

  // Hook llamado por app.js cada vez que renderAll(data) termina
  window.onObservatorioRendered = async function (data) {
    if (!data) return;
    intelState.lastData = data;
    inyectarBotonesGlosario();
    actualizarTodoElAnalisis();

    const extras = await cargarTodasLasFuentesExtra(data);
    if (intelState.lastData === data && extras) {
      actualizarTodoElAnalisis();
    }
  };

  window.ObservatorioIntel = {
    GLOSARIO_HUMANO,
    analizarInterrelaciones,
    responderPreguntaLocal,
    abrirGlosarioModal,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindIntelUI);
  } else {
    bindIntelUI();
  }
})();
