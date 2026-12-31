/**
 * Observatorio del Tiempo y del Planeta — Módulo Opcional de Marca Blanca (Demo Comercial)
 * No invasivo: por defecto mantiene intacta la experiencia pública abierta.
 * Permite probar presets o parámetros URL (?wl=municipio | ?wl_name=...&wl_sub=...&wl_color=...&wl_badge=...)
 */
(function () {
  "use strict";

  const FALLBACK_PRESETS = {
    observatorio: {
      id: "observatorio",
      label: "Observatorio Público (Por defecto)",
      name: "Observatorio del Tiempo y del Planeta",
      subtitle:
        "Espacio abierto de difusión, experimentación y concientización climática y ambiental · Actualizado y redactado de forma autónoma",
      color: "#0b6e99",
      badge: "Acceso Público Abierto",
      footer: "Observatorio abierto de difusión científica y conciencia ambiental",
      isDefault: true,
    },
    municipio: {
      id: "municipio",
      label: "Municipio / Gobierno Local",
      name: "Portal Climático Municipal · Demo Marca Blanca",
      subtitle:
        "Red de información meteorológica, alertas tempranas, balance hídrico y calidad del aire para la comunidad",
      color: "#15803d",
      badge: "Servicio Municipal · Demo",
      footer:
        "Portal Climático Municipal · Plataforma de información ambiental y prevención ciudadana (Demo Marca Blanca)",
    },
    agro: {
      id: "agro",
      label: "Cooperativa AgroClimática",
      name: "Cooperativa AgroClimática · Demo Marca Blanca",
      subtitle:
        "Monitoreo satelital GOES-19, horas de sol, evapotranspiración y ventanas operativas para productores",
      color: "#b45309",
      badge: "AgroClima Pro · Demo",
      footer:
        "Cooperativa AgroClimática · Inteligencia climática aplicada a la producción rural (Demo Marca Blanca)",
    },
    medio: {
      id: "medio",
      label: "Diario / Medio Regional",
      name: "Diario Regional del Tiempo · Demo Marca Blanca",
      subtitle:
        "Cobertura meteorológica en vivo, satélite, radar y pronóstico extendido para lectores y audiencias locales",
      color: "#1d4ed8",
      badge: "Edición Clima · Demo",
      footer:
        "Diario Regional del Tiempo · Sección interactiva de meteorología y ciencia (Demo Marca Blanca)",
    },
  };

  const wlState = {
    presets: { ...FALLBACK_PRESETS },
    active: { ...FALLBACK_PRESETS.observatorio },
    originalTitle: document.title,
    originalFooterLead: null,
  };

  function el(id) {
    return document.getElementById(id);
  }

  function sanitizeHexColor(val) {
    if (typeof val !== "string") return null;
    const clean = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
    return null;
  }

  function hexToRgba(hex, alpha) {
    const c = sanitizeHexColor(hex) || "#0b6e99";
    const r = parseInt(c.slice(1, 3), 16);
    const g = parseInt(c.slice(3, 5), 16);
    const b = parseInt(c.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function darkenHex(hex, factor) {
    const c = sanitizeHexColor(hex) || "#0b6e99";
    const r = Math.max(0, Math.round(parseInt(c.slice(1, 3), 16) * factor));
    const g = Math.max(0, Math.round(parseInt(c.slice(3, 5), 16) * factor));
    const b = Math.max(0, Math.round(parseInt(c.slice(5, 7), 16) * factor));
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }

  function applyWhiteLabel(cfg) {
    const merged = {
      ...wlState.presets.observatorio,
      ...cfg,
    };
    const color = sanitizeHexColor(merged.color) || "#0b6e99";
    merged.color = color;
    wlState.active = merged;

    // 1. Título y subtítulo en header
    const h1 = document.querySelector(".topbar .brand h1");
    const sub = document.querySelector(".topbar .brand .brand-sub");
    const badge = el("public-license-badge");
    const metaTheme = document.querySelector('meta[name="theme-color"]');

    if (h1 && merged.name) h1.textContent = merged.name;
    if (sub && merged.subtitle) sub.textContent = merged.subtitle;
    if (badge && merged.badge) badge.textContent = merged.badge;
    if (merged.name) {
      document.title = merged.isDefault
        ? wlState.originalTitle
        : `${merged.name} — Plataforma Climática`;
    }
    if (metaTheme) metaTheme.setAttribute("content", color);

    // 2. Variables CSS de acento
    const root = document.documentElement;
    if (merged.isDefault) {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-hover");
      root.style.removeProperty("--accent-soft");
    } else {
      root.style.setProperty("--accent", color);
      root.style.setProperty("--accent-hover", darkenHex(color, 0.82));
      root.style.setProperty("--accent-soft", hexToRgba(color, 0.14));
    }

    // 3. Pie de página
    const footerLead = el("wl-footer-lead");
    if (footerLead && merged.footer) {
      footerLead.textContent = merged.footer;
    }

    updateStudioOutputs();
  }

  function buildShareUrl() {
    const url = new URL(window.location.href);
    ["wl", "wl_name", "wl_sub", "wl_color", "wl_badge", "wl_footer"].forEach((k) =>
      url.searchParams.delete(k)
    );

    const a = wlState.active;
    if (!a.isDefault) {
      if (a.id && wlState.presets[a.id] && a.name === wlState.presets[a.id].name && a.color === wlState.presets[a.id].color) {
        url.searchParams.set("wl", a.id);
      } else {
        if (a.name) url.searchParams.set("wl_name", a.name);
        if (a.subtitle) url.searchParams.set("wl_sub", a.subtitle);
        if (a.color) url.searchParams.set("wl_color", a.color);
        if (a.badge) url.searchParams.set("wl_badge", a.badge);
      }
    }
    return url.toString();
  }

  function buildIframeCode(shareUrl) {
    const safeTitle = (wlState.active.name || "Portal Climático").replace(/"/g, "&quot;");
    return `<iframe src="${shareUrl}" title="${safeTitle}" width="100%" height="780" style="border:0;border-radius:12px;overflow:hidden;" loading="lazy" allowfullscreen></iframe>`;
  }

  function updateStudioOutputs() {
    const urlOut = el("wl-share-url");
    const iframeOut = el("wl-iframe-code");
    if (!urlOut && !iframeOut) return;
    const shareUrl = buildShareUrl();
    if (urlOut) urlOut.value = shareUrl;
    if (iframeOut) iframeOut.value = buildIframeCode(shareUrl);
  }

  function syncFormFromActive() {
    const a = wlState.active;
    if (el("wl-input-name")) el("wl-input-name").value = a.name || "";
    if (el("wl-input-sub")) el("wl-input-sub").value = a.subtitle || "";
    if (el("wl-input-badge")) el("wl-input-badge").value = a.badge || "";
    if (el("wl-input-color")) el("wl-input-color").value = sanitizeHexColor(a.color) || "#0b6e99";
    if (el("wl-input-color-hex")) el("wl-input-color-hex").value = sanitizeHexColor(a.color) || "#0b6e99";
    updateStudioOutputs();
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = "✓ Copiado";
        setTimeout(() => {
          btn.textContent = orig;
        }, 1600);
      }
    } catch {
      // Fallback silencioso
    }
  }

  function openModal() {
    const modal = el("modal-whitelabel-studio");
    if (!modal) return;
    syncFormFromActive();
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    const modal = el("modal-whitelabel-studio");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function ensureFooterAndModal() {
    // Asegurar span identificable en el pie de página para el texto de marca
    const footer = document.querySelector(".app-footer");
    if (footer && !el("btn-whitelabel-studio")) {
      const firstSpan = footer.querySelector("span");
      if (firstSpan && !el("wl-footer-lead")) {
        const lead = document.createElement("strong");
        lead.id = "wl-footer-lead";
        lead.textContent = wlState.presets.observatorio.footer;
        firstSpan.prepend(document.createTextNode(" · "));
        firstSpan.prepend(lead);
      }

      const btn = document.createElement("button");
      btn.id = "btn-whitelabel-studio";
      btn.type = "button";
      btn.className = "btn btn-ghost btn-sm wl-footer-btn";
      btn.textContent = "🏷️ Modo Marca Blanca (Demo Comercial)";
      btn.title = "Probar personalización de marca blanca para municipios, cooperativas y medios";
      btn.addEventListener("click", openModal);
      footer.appendChild(btn);
    }

    if (el("modal-whitelabel-studio")) return;

    const modal = document.createElement("div");
    modal.id = "modal-whitelabel-studio";
    modal.className = "glos-modal";
    modal.setAttribute("aria-hidden", "true");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "wl-modal-title");

    modal.innerHTML = `
      <div class="glos-modal-card wl-modal-card">
        <div class="glos-modal-head">
          <div>
            <h3 id="wl-modal-title">🏷️ Estudio Marca Blanca (Demo Comercial)</h3>
            <div class="card-subtitle">Probá en vivo cómo se ve esta plataforma con tu propia identidad institucional o editorial</div>
          </div>
          <button id="wl-modal-close" class="btn btn-ghost btn-sm" type="button" aria-label="Cerrar estudio marca blanca">✕</button>
        </div>

        <div class="wl-section">
          <div class="telemetry-label" style="margin-bottom:8px;">Presets de demostración (1 clic)</div>
          <div id="wl-preset-buttons" class="wl-preset-grid"></div>
        </div>

        <div class="wl-section wl-form-grid">
          <label class="wl-field">
            <span class="telemetry-label">Nombre de la marca</span>
            <input id="wl-input-name" class="input" type="text" maxlength="90" placeholder="Ej. Portal Climático Municipal" />
          </label>
          <label class="wl-field">
            <span class="telemetry-label">Insignia superior</span>
            <input id="wl-input-badge" class="input" type="text" maxlength="40" placeholder="Ej. Servicio Municipal" />
          </label>
          <label class="wl-field wl-field-full">
            <span class="telemetry-label">Subtítulo descriptivo</span>
            <input id="wl-input-sub" class="input" type="text" maxlength="180" placeholder="Descripción breve de tu portal climático" />
          </label>
          <label class="wl-field">
            <span class="telemetry-label">Color principal (--accent)</span>
            <div class="wl-color-row">
              <input id="wl-input-color" type="color" value="#0b6e99" aria-label="Selector de color principal" />
              <input id="wl-input-color-hex" class="input mono" type="text" value="#0b6e99" maxlength="7" />
            </div>
          </label>
        </div>

        <div class="wl-section">
          <div class="telemetry-label" style="margin-bottom:6px;">Enlace directo con tu marca blanca</div>
          <div class="wl-copy-row">
            <input id="wl-share-url" class="input mono" type="text" readonly />
            <button id="wl-btn-copy-url" class="btn btn-primary btn-sm" type="button">Copiar enlace</button>
          </div>
        </div>

        <div class="wl-section">
          <div class="telemetry-label" style="margin-bottom:6px;">Código embebible (&lt;iframe&gt;) para tu sitio web</div>
          <div class="wl-copy-row">
            <textarea id="wl-iframe-code" class="input mono wl-textarea" rows="3" readonly></textarea>
            <button id="wl-btn-copy-iframe" class="btn btn-ghost btn-sm" type="button">Copiar iframe</button>
          </div>
        </div>

        <div class="wl-actions-row">
          <button id="wl-btn-reset" class="btn btn-ghost btn-sm" type="button">↺ Restablecer modo público original</button>
          <button id="wl-btn-done" class="btn btn-primary btn-sm" type="button">Listo</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Poblar botones de presets
    const presetContainer = el("wl-preset-buttons");
    Object.values(wlState.presets).forEach((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-ghost btn-sm wl-preset-btn";
      b.innerHTML = `<span class="wl-swatch" style="background:${p.color};"></span>${p.label}`;
      b.addEventListener("click", () => {
        applyWhiteLabel(p);
        syncFormFromActive();
      });
      presetContainer.appendChild(b);
    });

    // Eventos de formulario en vivo
    const onFormChange = () => {
      const hex = sanitizeHexColor(el("wl-input-color-hex")?.value) || el("wl-input-color")?.value || "#0b6e99";
      applyWhiteLabel({
        id: "custom",
        isDefault: false,
        name: el("wl-input-name")?.value?.trim() || wlState.presets.observatorio.name,
        subtitle: el("wl-input-sub")?.value?.trim() || wlState.presets.observatorio.subtitle,
        badge: el("wl-input-badge")?.value?.trim() || "Marca Blanca",
        color: hex,
        footer: `${el("wl-input-name")?.value?.trim() || "Portal Climático"} · Demo Marca Blanca`,
      });
    };

    el("wl-input-name")?.addEventListener("input", onFormChange);
    el("wl-input-sub")?.addEventListener("input", onFormChange);
    el("wl-input-badge")?.addEventListener("input", onFormChange);
    el("wl-input-color")?.addEventListener("input", (e) => {
      if (el("wl-input-color-hex")) el("wl-input-color-hex").value = e.target.value;
      onFormChange();
    });
    el("wl-input-color-hex")?.addEventListener("input", (e) => {
      const valid = sanitizeHexColor(e.target.value);
      if (valid && el("wl-input-color")) {
        el("wl-input-color").value = valid;
        onFormChange();
      }
    });

    el("wl-btn-copy-url")?.addEventListener("click", (e) => {
      copyText(el("wl-share-url")?.value || "", e.currentTarget);
    });
    el("wl-btn-copy-iframe")?.addEventListener("click", (e) => {
      copyText(el("wl-iframe-code")?.value || "", e.currentTarget);
    });
    el("wl-btn-reset")?.addEventListener("click", () => {
      applyWhiteLabel(wlState.presets.observatorio);
      syncFormFromActive();
      const url = new URL(window.location.href);
      ["wl", "wl_name", "wl_sub", "wl_color", "wl_badge", "wl_footer"].forEach((k) =>
        url.searchParams.delete(k)
      );
      window.history.replaceState({}, "", url.toString());
    });
    el("wl-modal-close")?.addEventListener("click", closeModal);
    el("wl-btn-done")?.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("open")) closeModal();
    });
  }

  function applyFromUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const presetKey = (params.get("wl") || "").trim().toLowerCase();
    const wlName = params.get("wl_name");
    const wlSub = params.get("wl_sub");
    const wlColor = params.get("wl_color");
    const wlBadge = params.get("wl_badge");
    const wlFooter = params.get("wl_footer");

    if (!presetKey && !wlName && !wlSub && !wlColor && !wlBadge && !wlFooter) {
      return; // Experiencia pública por defecto intacta
    }

    const base = wlState.presets[presetKey] || wlState.presets.observatorio;
    const customCfg = {
      ...base,
      isDefault: presetKey === "observatorio" && !wlName && !wlSub && !wlColor && !wlBadge,
    };
    if (wlName) customCfg.name = wlName.trim();
    if (wlSub) customCfg.subtitle = wlSub.trim();
    if (wlColor && sanitizeHexColor(wlColor)) customCfg.color = sanitizeHexColor(wlColor);
    if (wlBadge) customCfg.badge = wlBadge.trim();
    if (wlFooter) customCfg.footer = wlFooter.trim();

    applyWhiteLabel(customCfg);
  }

  async function init() {
    try {
      const resp = await fetch("whitelabel.json", { cache: "no-store" });
      if (resp.ok) {
        const json = await resp.json();
        if (json && json.presets) {
          wlState.presets = { ...FALLBACK_PRESETS, ...json.presets };
        }
      }
    } catch {
      // Usa FALLBACK_PRESETS silenciosamente
    }

    ensureFooterAndModal();
    applyFromUrlParams();
  }

  window.ObservatorioWhiteLabel = {
    applyWhiteLabel,
    openStudio: openModal,
    getPresets: () => ({ ...wlState.presets }),
    getActive: () => ({ ...wlState.active }),
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
