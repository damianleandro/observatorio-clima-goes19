# Ficha Comercial — Prueba Piloto "Marca Blanca" (Observatorio Climático GOES-19)

> **Principio rector:** La experiencia pública del *Observatorio del Tiempo y del Planeta* permanece abierta y sin cambios por defecto. El modo **Marca Blanca** es una capa opcional, no invasiva, pensada para validar demanda comercial con municipios, cooperativas agropecuarias y medios regionales.

---

## 1. ¿Qué incluye la solución Marca Blanca?

- **Identidad visual instantánea:** nombre de marca, subtítulo descriptivo, insignia superior, color principal (`--accent`, `--accent-hover`, `--accent-soft`), `theme-color` móvil y pie de página personalizado.
- **Suite climática y satelital completa:**
  - Pronóstico meteorológico local y global con explicaciones en lenguaje cotidiano.
  - Monitoreo satelital GOES-19 / Himawari-9 y radar de lluvias.
  - **Horas de Sol y Mapa Interactivo de Sol y Sombra** (ideal para energía solar, arquitectura, urbanismo y agro).
  - Balance hídrico, calidad del aire (AQI), riesgo de incendios e histórico climático.
  - Modo offline / PWA lista para escritorio y móvil.
- **Integración sin fricción:**
  - Enlace directo con parámetros URL (`?wl=municipio` o `?wl_name=...&wl_color=...`).
  - Código `<iframe>` embebible en 1 clic desde el **Estudio Marca Blanca** (`🏷️ Modo Marca Blanca (Demo Comercial)` en el pie de página).
  - Posibilidad de despliegue en subdominio propio (ej. `clima.municipio.gob.ar` o `tiempo.diario.com`).

---

## 2. Planes Comerciales Sugeridos (Piloto)

| Característica | Plan Medio / Editorial | Plan Municipio / Institución | Plan Agro / Cooperativa & Enterprise |
| :--- | :--- | :--- | :--- |
| **Perfil objetivo** | Diarios digitales, radios, portales locales | Municipios, defensa civil, universidades | Cooperativas, aseguradoras, energía solar |
| **Precio sugerido (ref.)** | USD 49 – 99 / mes | USD 149 – 299 / mes | USD 349 – 690 / mes |
| **Personalización** | Nombre, color, insignia y `<iframe>` | Preset dedicado + subdominio propio | Identidad completa + módulos a medida |
| **Ubicaciones por defecto** | 1 ciudad / región principal | Hasta 10 localidades del distrito | Múltiples campos / coordenadas ilimitadas |
| **Módulos destacados** | Clima, satélite, radar y Sol/Sombra | Alertas tempranas, aire, balance hídrico | AgroClima, Sol/Sombra, histórico y API |
| **Licencia de datos** | Open-Meteo Commercial Starter | Open-Meteo Commercial Standard | Open-Meteo Commercial + SLA dedicado |
| **Soporte** | Email (48 h hábiles) | Prioritario (24 h) + onboarding | Dedicado + reportes automáticos |

*(Los valores son orientativos para etapa piloto y pueden ajustarse por moneda local o convenio anual.)*

---

## 3. Checklist de Licencias de Datos para Uso Comercial

Antes de facturar o activar tráfico comercial en producción, verificar cada fuente de datos:

- [ ] **Open-Meteo (Pronóstico, Histórico, AQI, Radiación):**
  - El tier gratuito es **solo para uso no comercial** (CC BY 4.0 con restricción comercial en API pública).
  - **Acción requerida:** contratar un plan [Open-Meteo Commercial API](https://open-meteo.com/en/pricing) y configurar la API key en el backend/proxy antes de activar clientes pagos.
- [ ] **NOAA GOES-19 / GOES-18 y NOAA SWPC:**
  - Datos de dominio público del gobierno de EE. UU. (uso comercial permitido con atribución a NOAA/NESDIS).
- [ ] **USGS (Sismos) y NASA EONET (Eventos naturales):**
  - Dominio público / uso abierto con atribución.
- [ ] **RainViewer (Radar de precipitación):**
  - Revisar límites de la API gratuita y términos comerciales vigentes si se supera el volumen permitido o se embebe en portales de alto tráfico.
- [ ] **OpenStreetMap / Leaflet Tiles:**
  - Los tiles públicos de `tile.openstreetmap.org` tienen política de uso justo (*Tile Usage Policy*) y no deben usarse en producción comercial de alto tráfico.
  - **Acción requerida para planes pagos:** migrar la URL de tiles a un proveedor comercial (MapTiler, Stadia Maps, Mapbox o servidor propio).
- [ ] **Cámaras en vivo de terceros (SkylineWebcams / Webcamera24):**
  - Mantener como enlaces externos o desactivar en despliegues marca blanca si el cliente requiere contenido 100% licenciado.

---

## 4. Cómo activar un cliente nuevo en 5 minutos

### Opción A — Demo comercial inmediata (sin tocar código)
1. Abrir el Observatorio y hacer clic en **`🏷️ Modo Marca Blanca (Demo Comercial)`** en el pie de página.
2. Elegir uno de los presets (`municipio`, `agro`, `medio`) o escribir el nombre, subtítulo, insignia y color del prospecto.
3. Copiar el **Enlace directo** o el código **`<iframe>`** y enviarlo al cliente para validación visual.

### Opción B — Preset permanente en `web/whitelabel.json`
1. Agregar una nueva clave dentro de `presets` en `web/whitelabel.json`:
   ```json
   "mi_cliente": {
     "id": "mi_cliente",
     "label": "Nombre del Cliente",
     "name": "Portal Climático Mi Cliente",
     "subtitle": "Información meteorológica y satelital en vivo",
     "color": "#0f766e",
     "badge": "Portal Oficial",
     "footer": "Portal Climático Mi Cliente"
   }
   ```
2. Compartir la URL con `?wl=mi_cliente` (o fijar `defaultPreset` en su instancia dedicada).

### Opción C — Subdominio propio / Instancia dedicada
1. Desplegar el repositorio en Render/Docker con variables de entorno de API comercial (Open-Meteo key + proveedor de tiles).
2. Apuntar el registro CNAME del cliente (ej. `clima.cliente.com`) a la instancia.
3. Verificar HTTPS, PWA (`manifest.webmanifest`) y caché de Service Worker.
