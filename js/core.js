// Escape text/attribute content before placing it in HTML templates.
window.vhEsc = function (value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

// Defense-in-depth for template-generated HTML: remove executable elements,
// event attributes, document overrides, and executable URL schemes.
window.vhSanitizeHtml = function (input) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(input == null ? "" : input), "text/html");
  doc.querySelectorAll("script,iframe,object,embed,applet,base,meta[http-equiv],svg,math,foreignObject").forEach((node) => node.remove());
  // Allow only the Supabase-generated, inline SVG TOTP QR data URL in img[src].
  // Other data URLs remain rejected to avoid broadening the HTML sanitizer.
  for (const img of doc.body.querySelectorAll("img[src^='data:image/svg+xml']")) {
    const src = img.getAttribute("src") || "";
    if (!/^data:image\/svg\+xml(?:;utf-8|;charset=utf-8|;base64)?,[A-Za-z0-9+/=:%#?&._~-]+$/i.test(src)) img.removeAttribute("src");
  }
  for (const el of doc.body.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().replace(/[\u0000-\u0020]+/g, "");
      if (name.startsWith("on")) {
        const handler = attr.value.trim();
        const safeHandler = /^(?:closeModal\(\)|(?:admDone|admFrust|bDone|bFrust)\('[a-zA-Z0-9_-]{1,100}'\)|admNewFor\('[a-zA-Z0-9_-]{0,100}'\))$/.test(handler);
        if (!safeHandler) el.removeAttribute(attr.name);
        continue;
      }
      if (name === "srcdoc" || name === "formaction" || name === "xlink:href") {
        el.removeAttribute(attr.name);
        continue;
      }
      if (["href", "src", "action", "poster"].includes(name) && /^(javascript|vbscript):/i.test(value)) {
        el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
};

// Sanitize every application assignment to innerHTML, including modal and tabs.
(() => {
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  if (!descriptor || !descriptor.set || !descriptor.get) return;
  Object.defineProperty(Element.prototype, "innerHTML", {
    configurable: descriptor.configurable,
    enumerable: descriptor.enumerable,
    get: descriptor.get,
    set(value) {
      descriptor.set.call(this, window.vhSanitizeHtml(value));
    },
  });
})();

// ==================== 1. CONFIGURAÇÃO E AUTH SUPABASE ====================
window.VILAHAIR_SUPABASE_URL = "https://zrxiipcdqyikzyvbrucl.supabase.co";
window.VILAHAIR_SUPABASE_ANON_KEY =
  "sb_publishable_q2-6IdzxKgmjS26ciyNKRg_MOxJV6Nd";

try {
  if (/type=(signup|email)/.test(window.location.hash))
    sessionStorage.setItem("vh_email_confirmed", "1");
} catch {}

window.VH_PRIVACY_NOTICE_VERSION = "2026-12-30-v2";
window.VH_SERVICE_NOTICE_TEXT = "Usamos nome, e-mail, WhatsApp, data de nascimento e informações necessárias para criar sua conta, administrar agendamentos e prestar atendimento. Dados podem ser acessados pela equipe autorizada e por prestadores necessários à operação. Você pode solicitar informações, correção ou exclusão pelos canais oficiais de atendimento da VilaHair; registros que precisem ser mantidos por obrigação legal ou exercício regular de direitos podem ser preservados.";
window.VH_MARKETING_NOTICE_TEXT = "Marketing é opcional. Se você aceitar, a VilaHair poderá enviar mensagens de aniversário e promoções por WhatsApp. Você pode retirar esse consentimento pelos canais oficiais de atendimento da VilaHair.";
window.VH_CONSENT_META_KEY = "vh_consent_choice";
window.vhStoreConsentChoice = function (marketing) {
  try { sessionStorage.setItem(window.VH_CONSENT_META_KEY, marketing ? "marketing" : "service-only"); } catch {}
};
window.vhReadConsentChoice = function () {
  try { return sessionStorage.getItem(window.VH_CONSENT_META_KEY) || "service-only"; } catch { return "service-only"; }
};
window.vhClearConsentChoice = function () {
  try { sessionStorage.removeItem(window.VH_CONSENT_META_KEY); } catch {}
};
window.vhPrivacyPageUrl = function () {
  return /\/(?:admin|barbeiro)\/(?:index\.html)?$/.test(window.location.pathname)
    ? "../privacidade.html"
    : "./privacidade.html";
};

window.isSupabaseConfigured = function () {
  const url = String(window.VILAHAIR_SUPABASE_URL || "").trim();
  const key = String(window.VILAHAIR_SUPABASE_ANON_KEY || "").trim();
  return (
    url.startsWith("https://") &&
    !url.includes("SEU-PROJETO") &&
    key.length > 25 &&
    !key.includes("SUA-ANON-KEY") &&
    Boolean(
      window.supabase && typeof window.supabase.createClient === "function",
    )
  );
};

window.sb = window.isSupabaseConfigured()
  ? window.supabase.createClient(
      window.VILAHAIR_SUPABASE_URL.trim(),
      window.VILAHAIR_SUPABASE_ANON_KEY.trim(),
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      },
    )
  : null;

window.requireAuthRole = async function (allowedRoles, loginCallback) {
  if (!window.sb) {
    const role = allowedRoles[0];
    const auth = {
      mode: "local",
      user: null,
      profile: {
        role,
        roles: [],
        full_name: "Modo Local",
        whatsapp: "+5511999991111",
      },
    };
    window.VH_AUTH = auth;
    return auth;
  }

  window.vhInvalidateStaleDataCaches?.("auth-bootstrap").catch(() => {});
  const {
    data: { session },
    error: sessionError,
  } = await window.sb.auth.getSession();
  if (sessionError) {
    window.VH_AUTH = null;
    window.toast("Erro ao verificar sessão no Supabase.");
    if (typeof loginCallback === "function") loginCallback();
    return null;
  }
  if (!session) {
    window.VH_AUTH = null;
    if (typeof loginCallback === "function") loginCallback();
    return null;
  }

  const { data: profile, error } = await window.sb
    .from("profiles")
    .select("*")
    .eq("id", session.user.id)
    .single();

  if (error || !profile) {
    const authIssue = error && (Number(error.status) === 401 || /jwt|token|session|expired|not authenticated/i.test(String(error.message || "")));
    if (authIssue) {
      try { await window.sb.auth.signOut({ scope: "local" }); } catch {}
      window.VH_AUTH = null;
      if (typeof loginCallback === "function") loginCallback();
      return null;
    }
    window.toast("Não foi possível carregar seu perfil no Supabase.");
    return null;
  }

  const roles = [
    ...new Set(
      [profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].filter(Boolean),
    ),
  ];
  const path = window.location.pathname;
  const desired = path.includes("/admin/")
    ? "admin"
    : path.includes("/barbeiro/")
      ? "barbeiro"
      : "cliente";

  if (!roles.includes(desired)) {
    const base =
      path.includes("/barbeiro/") || path.includes("/admin/") ? "../" : "./";
    const dest = roles.includes("admin")
      ? "admin/"
      : roles.includes("barbeiro")
        ? "barbeiro/"
        : "";
    window.location.href = base + dest;
    return null;
  }

  profile.roles = roles;
  profile.role = desired;

  if (profile.must_change_password === true) {
    await window.forcePasswordChange();
    profile.must_change_password = false;
  }

  const meta = session.user?.user_metadata || {};
  if (desired === "cliente" && !profile.data_consent_at) {
    const metaVersion = window.VH_PRIVACY_NOTICE_VERSION;
    const metaMarketing = window.vhReadConsentChoice?.() === "marketing";
    const box = document.getElementById("authView");
    box.classList.remove("hidden");
    box.innerHTML = `
      <h2>Uso de dados pessoais</h2>
      <p class="muted">${window.vhEsc(window.VH_SERVICE_NOTICE_TEXT)}</p>
      <p class="muted">${window.vhEsc(window.VH_MARKETING_NOTICE_TEXT)}</p>
      <div class="row" style="margin-top:8px;"><a class="ghost" href="${window.vhEsc(window.vhPrivacyPageUrl())}" target="_blank" rel="noopener noreferrer">Aviso de privacidade detalhado</a></div>
      <div style="margin-top:14px;">
        ${window.elasticToggleHTML("vhConsent", false, "Aceito o uso descrito dos dados para cadastro, agendamentos e atendimento.")}
        ${window.elasticToggleHTML("vhMarketing", metaMarketing, "Aceito, opcionalmente, mensagens de aniversário e promoções.")}
      </div>
      <button class="primary" id="vhConsentSave" style="margin-top:12px;">Aceitar e continuar</button>`;
    window.bindElasticToggles(box);
    await new Promise((resolve) => {
      box.querySelector("#vhConsentSave").onclick = async () => {
        if (
          box.querySelector("#vhConsent").getAttribute("aria-pressed") !==
          "true"
        )
          return window.toast("Aceite o uso dos dados para continuar.");
        const marketing =
          box.querySelector("#vhMarketing").getAttribute("aria-pressed") ===
          "true";
        const serviceNoticeText = window.VH_SERVICE_NOTICE_TEXT;
        const marketingNoticeText = window.VH_MARKETING_NOTICE_TEXT;
        const { error: e } = await window.sb.rpc("accept_data_consent", {
          p_version: metaVersion,
          p_marketing: marketing,
          p_service_notice: serviceNoticeText,
          p_marketing_notice: marketingNoticeText,
        });
        if (e) return window.toast(e.message);
        profile.data_consent_at = new Date().toISOString();
        profile.data_consent_version = metaVersion;
        profile.marketing_consent = marketing;
        window.vhClearConsentChoice?.();
        box.classList.add("hidden");
        resolve();
      };
    });
  }

  const auth = { mode: "supabase", user: session.user, profile };
  window.VH_AUTH = auth;
  return auth;
};

// ==================== 2. DOMÍNIO, ESTADO E UTILITÁRIOS ====================
window.TIMEZONE = "America/Sao_Paulo";
window.STORAGE_KEY = "vilahair_state_v17_supabase_sync";

window.FALLBACK_LOGO_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
    <circle cx="80" cy="80" r="76" fill="#09090b" stroke="#d4af37" stroke-width="4"/>
    <circle cx="80" cy="80" r="66" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
    <text x="80" y="64" text-anchor="middle" fill="#d4af37" font-family="Georgia,serif" font-size="18" font-weight="700">VN</text>
    <text x="80" y="92" text-anchor="middle" fill="#f5f5f7" font-family="Arial,sans-serif" font-size="22" font-weight="800">VILAHAIR</text>
    <text x="80" y="114" text-anchor="middle" fill="#cbd5e1" font-family="Arial,sans-serif" font-size="11" letter-spacing="2">BARBEARIA</text>
  </svg>`);

window.WEEKDAY_KEYS = ["0", "1", "2", "3", "4", "5", "6"];
window.WEEKDAY_LABELS = {
  0: "Domingo",
  1: "Segunda",
  2: "Terça",
  3: "Quarta",
  4: "Quinta",
  5: "Sexta",
  6: "Sábado",
};

window.buildDefaultWeekly = function (openHour = "09:00", closeHour = "19:00") {
  const weekly = {};
  for (const k of window.WEEKDAY_KEYS)
    weekly[k] = { closed: false, openHour, closeHour, pauses: [] };
  return weekly;
};

window.normalizeSchedule = function (raw, rules) {
  const baseRules = rules || {};
  const openHour = raw?.openHour || baseRules.openHour || "09:00";
  const closeHour = raw?.closeHour || baseRules.closeHour || "19:00";
  const defaultPauses = Array.isArray(raw?.pauses) ? raw.pauses : [];
  const weekly = window.buildDefaultWeekly(openHour, closeHour);
  if (raw?.weekly && typeof raw.weekly === "object") {
    for (const k of window.WEEKDAY_KEYS) {
      const d = raw.weekly[k];
      if (d && typeof d === "object") {
        weekly[k] = {
          closed: Boolean(d.closed),
          openHour: d.openHour || openHour,
          closeHour: d.closeHour || closeHour,
          pauses: Array.isArray(d.pauses) ? d.pauses : [],
        };
      }
    }
  } else {
    for (const k of window.WEEKDAY_KEYS) {
      weekly[k] = {
        closed: Boolean(raw?.closed),
        openHour,
        closeHour,
        pauses: JSON.parse(JSON.stringify(defaultPauses)),
      };
    }
  }
  return {
    closed: Boolean(raw?.closed),
    openHour,
    closeHour,
    pauses: defaultPauses,
    weekly,
    dayOverrides:
      raw?.dayOverrides && typeof raw.dayOverrides === "object"
        ? raw.dayOverrides
        : {},
  };
};

window.DEFAULT_STATE = {
  rules: {
    openHour: "09:00",
    closeHour: "19:00",
    stepMinutes: 15,
    defaultPauses: [],
    dayOverrides: {},
    cancelMinHours: 6,
    urgentAlertHours: 2,
  },
  pricing: {
    globalAdjustment: {
      active: false,
      mode: "percent",
      value: 0,
      serviceIds: [],
    },
    dateRules: [],
  },
  services: [],
  barbers: [],
  clients: [],
  appointments: [],
  logs: [],
  specialDates: [],
  products: [],
  productSales: [],
  monthlyPlans: [],
  clientMonthlyPlans: [],
  planQuotas: [],
  planPayments: [],
  fixedSlots: [],
  pendingItems: [],
  transferProposals: [],
  productPriceAdjustments: [],
  productPriceHistory: [],
  priceAdjustments: [],
  incompat: [],
  settings: {},
  filters: {
    logType: "todos",
    logActor: "todos",
    showMoreLogs: false,
    finPreset: "custom",
    finStart: "",
    finEnd: "",
    finClientId: "",
    finService: "",
    finBarber: "",
    finPayment: "",
  },
};

window.getNowPartsTZ = function () {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: window.TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const map = Object.fromEntries(
    parts.filter((p) => p.type !== "literal").map((p) => [p.type, p.value]),
  );
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    minutes: (Number(map.hour) % 24) * 60 + Number(map.minute),
  };
};

window.todayISO = () => window.getNowPartsTZ().date;
window.shiftISO = (baseISO, deltaDays) => {
  const d = new Date(baseISO + "T12:00:00");
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};
window.getWeekdayKey = (dateStr) =>
  String(new Date((dateStr || window.todayISO()) + "T12:00:00").getDay());
window.toMin = (hhmm) => {
  const [h, m] = String(hhmm || "00:00")
    .split(":")
    .map(Number);
  return (h || 0) * 60 + (m || 0);
};
window.fromMin = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
window.fmtBRL = (v) =>
  Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
window.isPastSlotForDate = (dateStr, startHHMM) => {
  const now = window.getNowPartsTZ();
  if (dateStr < now.date) return true;
  if (dateStr > now.date) return false;
  return window.toMin(startHHMM) < now.minutes;
};
window.hoursUntilAppointment = (dateStr, startHHMM) =>
  (new Date(`${dateStr}T${startHHMM}:00`).getTime() - Date.now()) / 3600000;
window.whatsappLink = (phone, text) =>
  `https://wa.me/${String(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

window.VH_DATA_CACHE_VERSION = "vh-data-v20261230-1";
window.VH_AUTH_STORAGE_PREFIXES = ["sb-", "supabase.auth"];
window.vhInvalidateStaleDataCaches = async function (reason = "auth-start") {
  const started = performance.now();
  const diag = window.vhBootDiag?.() === true;
  let removedLocal = 0;
  let removedSession = 0;
  let removedIdb = 0;
  let removedCaches = 0;

  const authKey = (key) => window.VH_AUTH_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
  const clearStorage = (storage, isSession) => {
    if (!storage) return;
    const remove = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || authKey(key)) continue;
      if (key === "vh_data_cache_version" || (isSession && key === window.VH_CONSENT_META_KEY)) continue;
      remove.push(key);
    }
    remove.forEach((key) => {
      try { storage.removeItem(key); } catch {}
    });
    if (isSession) removedSession += remove.length;
    else removedLocal += remove.length;
  };

  try { clearStorage(window.localStorage, false); } catch {}
  try { clearStorage(window.sessionStorage, true); } catch {}

  if (window.indexedDB?.databases) {
    try {
      const dbs = await window.indexedDB.databases();
      for (const db of dbs || []) {
        const name = db?.name || "";
        if (!name || authKey(name) || /auth|session|supabase/i.test(name)) continue;
        try {
          await new Promise((resolve) => {
            const req = window.indexedDB.deleteDatabase(name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve(true);
          });
          removedIdb += 1;
        } catch {}
      }
    } catch {}
  }

  if (window.caches?.keys) {
    try {
      const names = await window.caches.keys();
      const stale = names.filter((name) => !/auth|session/i.test(name));
      await Promise.all(stale.map(async (name) => {
        try { if (await window.caches.delete(name)) removedCaches += 1; } catch {}
      }));
    } catch {}
  }

  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const registration of registrations) {
        const scriptURL = registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || "";
        if (/vh|vilahair/i.test(scriptURL)) {
          try { await registration.update(); } catch {}
          try { registration.waiting?.postMessage({ type: "SKIP_WAITING", cacheVersion: window.VH_DATA_CACHE_VERSION }); } catch {}
        }
      }
    }
  } catch {}

  window.VH_AUTH_CACHE_KEY = null;
  try { localStorage.setItem("vh_data_cache_version", window.VH_DATA_CACHE_VERSION); } catch {}
  if (diag) console.info(`[VH cache] invalidated (${reason}) local=${removedLocal} session=${removedSession} idb=${removedIdb} caches=${removedCaches} ${(performance.now() - started).toFixed(1)}ms`);
  return { removedLocal, removedSession, removedIdb, removedCaches };
};

window.loadLocalState = function () {
  try {
    try {
      const cachedVersion = localStorage.getItem("vh_data_cache_version");
      if (cachedVersion && cachedVersion !== window.VH_DATA_CACHE_VERSION) localStorage.removeItem(window.STORAGE_KEY);
    } catch {}
    const raw = window.sb ? null : localStorage.getItem(window.STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const base = JSON.parse(JSON.stringify(window.DEFAULT_STATE));
    const logs = Array.isArray(parsed.logs)
      ? parsed.logs.filter((l) => l.type !== "sistema")
      : [];
    return {
      ...base,
      ...parsed,
      pricing: {
        ...base.pricing,
        ...(parsed.pricing || {}),
        globalAdjustment: {
          ...base.pricing.globalAdjustment,
          ...(parsed.pricing?.globalAdjustment || {}),
        },
        dateRules: Array.isArray(parsed.pricing?.dateRules)
          ? parsed.pricing.dateRules
          : [],
      },
      services: Array.isArray(parsed.services) ? parsed.services : [],
      barbers: Array.isArray(parsed.barbers) ? parsed.barbers : [],
      clients: Array.isArray(parsed.clients) ? parsed.clients : [],
      appointments: Array.isArray(parsed.appointments)
        ? parsed.appointments
        : [],
      logs,
      filters: { ...base.filters, ...(parsed.filters || {}) },
      rules: { ...base.rules, ...(parsed.rules || {}) },
    };
  } catch {
    return JSON.parse(JSON.stringify(window.DEFAULT_STATE));
  }
};

window.saveLocalState = function (st) {
  try {
    if (typeof window.vhSortLists === "function") window.vhSortLists(st);
    if (window.sb) {
      localStorage.removeItem(window.STORAGE_KEY);
      return true;
    }
    localStorage.setItem(window.STORAGE_KEY, JSON.stringify(st));
    return true;
  } catch {
    return false;
  }
};

window.vhBootDiag = function () {
  return new URLSearchParams(window.location.search).get("vhdiag") === "1";
};
window.vhBootStep = async function (label, task) {
  if (!window.vhBootDiag()) return task();
  const t0 = performance.now();
  try {
    return await task();
  } finally {
    console.info(`[VH timing] ${label}: ${(performance.now() - t0).toFixed(1)}ms`);
  }
};
window.vhSetBootLoading = function (active, message) {
  document.body.classList.toggle("vh-booting", Boolean(active));
  const app = document.getElementById("appView");
  if (!app) return;
  if (!active) {
    if (app.children.length) document.getElementById("tabsNav")?.classList.remove("hidden");
    let overlay = app.querySelector(".vh-boot-overlay");
    if (!(overlay instanceof HTMLElement)) {
      if (!app.children.length) return;
      overlay = document.createElement("div");
      overlay.className = "vh-boot-overlay";
      overlay.setAttribute("aria-hidden", "true");
      app.appendChild(overlay);
      requestAnimationFrame(() => overlay?.classList.add("is-leaving"));
    } else {
      overlay.classList.add("is-leaving");
    }
    const remove = () => overlay.remove();
    overlay.addEventListener("transitionend", remove, { once: true });
    window.setTimeout(remove, 220);
    return;
  }

  const text = window.vhEsc(message || "Carregando seu painel...");
  const overlayMarkup = `
    <div class="vh-boot-overlay" aria-busy="true" aria-live="polite">
      <div class="vh-boot-overlay-card">
        <div class="vh-boot-spinner" aria-hidden="true"></div>
        <div>
          <strong>Carregando painel</strong>
          <p class="muted" id="vhBootOverlayText" style="margin:6px 0 0;">${text}</p>
        </div>
      </div>
      <div class="vh-skeleton vh-skeleton-tabs"></div>
      <div class="vh-skeleton vh-skeleton-card"></div>
      <div class="vh-skeleton vh-skeleton-card short"></div>
    </div>`;
  let overlay = app.querySelector(".vh-boot-overlay");
  if (overlay instanceof HTMLElement) {
    overlay.classList.remove("is-leaving");
    const label = overlay.querySelector("#vhBootOverlayText");
    if (label) label.textContent = message || "Carregando seu painel...";
    return;
  }
  app.insertAdjacentHTML("beforeend", overlayMarkup);
};

window.syncFromSupabase = async function (st, auth) {
  if (!window.sb || auth?.mode !== "supabase") return st;
  const startedAt = performance.now();
  // A Supabase session must never hydrate user-facing records from local persistence.
  // Empty the in-memory collections before the first fresh backend response, so
  // failed/unauthorized queries cannot leave deleted rows visible from stale state.
  for (const key of Object.keys(window.DEFAULT_STATE)) {
    if (Array.isArray(window.DEFAULT_STATE[key])) st[key] = [];
  }
  st.pricing = JSON.parse(JSON.stringify(window.DEFAULT_STATE.pricing));
  try { localStorage.removeItem(window.STORAGE_KEY); } catch {}
  const diagnostics = window.vhBootDiag();
  const timed = (name, promise) => {
    const t0 = performance.now();
    return Promise.resolve(promise).then((result) => {
      if (diagnostics) console.info(`[VH timing] ${name}: ${(performance.now() - t0).toFixed(1)}ms`);
      return result;
    });
  };

  // requireAuthRole already fetched/validated this profile for routing and role.
  // Re-querying it here created an avoidable serial network round trip.
  if (!auth.profile?.id && auth.user?.id) {
    const { data: profile, error } = await timed("fallback profile", window.sb
      .from("profiles").select("*").eq("id", auth.user.id).single());
    if (error || !profile) {
      window.toast("Não foi possível atualizar seu perfil no Supabase.");
      return st;
    }
    auth.profile = profile;
  }

  // Only fetch the data the current portal actually renders. Secondary datasets are
  // loaded on demand by the screen that needs them (avoids heavy post-login waterfall).
  const path = window.location.pathname;
  const isAdmin = path.includes("/admin/");
  const isBarber = path.includes("/barbeiro/");
  const role = auth?.profile?.role || (isAdmin ? "admin" : isBarber ? "barbeiro" : "cliente");
  const includeProducts = isAdmin || isBarber;
  const includeMonthly = isAdmin || role === "cliente";
  const includePending = isAdmin || isBarber;
  const includeHistory = isAdmin;

  const queryDefs = [
    ["barbers", window.sb.from("barbers").select("id,name,email,active,booking_blocked,booking_block_reason,schedule").eq("active", true).order("name", { ascending: true })],
    ["services", window.sb.from("services").select("id,name,price,price_from,step1,pause,step2,incompatible_with,active").order("name", { ascending: true })],
    ["pricing", window.sb.from("pricing_state").select("state,data,updated_at").order("updated_at", { ascending: false }).limit(1)],
    ["appointments", window.sb.from("appointments").select("id,client_user_id,client_id,client_name,whatsapp,appt_date,date,start_time,start,end_time,end,status,total,advance_required,advance_percent,special_date_id,advance_paid,monthly_plan_id,quota_period,quota_reserved,quota_refunded,remaining_paid,remaining_payment_method,price_confirmed_by,price_confirmed_at,price_rejection_reason,price_rejected_by,price_rejected_at,items").order("appt_date", { ascending: false }).limit(isAdmin ? 600 : 250)],
    ["logs", window.sb.from("activity_logs").select("id,created_at,at,log_type,type,actor,message,barber_ids,client_id,appointment_id").order("created_at", { ascending: false }).limit(80)],
    ["specialDates", window.sb.from("special_dates").select("*")],
  ];
  if (includeProducts) {
    queryDefs.push(["products", window.sb.from("products").select("id,name,price,cost,active,stock,category,image_url,created_at").order("name", { ascending: true })]);
    queryDefs.push(["productSales", window.sb.from("product_sales").select("*").order("created_at", { ascending: false }).limit(isAdmin ? 300 : 120)]);
  }
  if (includeMonthly) {
    queryDefs.push(["monthlyPlans", window.sb.from("monthly_plans").select("*")]);
    queryDefs.push(["clientMonthlyPlans", window.sb.from("client_monthly_plans").select("*")]);
    queryDefs.push(["planQuotas", window.sb.from("plan_quotas").select("*")]);
    queryDefs.push(["planPayments", window.sb.from("plan_payments").select("*")]);
    queryDefs.push(["fixedSlots", window.sb.from("fixed_slots").select("*")]);
  }
  if (includePending) {
    queryDefs.push(["pendingItems", window.sb.from("pending_items").select("*").order("created_at", { ascending: false }).limit(200)]);
    queryDefs.push(["transfers", window.sb.from("transfer_proposals").select("*").order("created_at", { ascending: false }).limit(200)]);
  }
  if (includeHistory) {
    queryDefs.push(["productAdjustments", window.sb.from("product_price_adjustments").select("*").order("created_at", { ascending: false }).limit(200)]);
    queryDefs.push(["productHistory", window.sb.from("product_price_history").select("*").order("created_at", { ascending: false }).limit(200)]);
  }

  const results = await Promise.all(queryDefs.map(([name, query]) => timed(name, query)));
  const byName = Object.fromEntries(queryDefs.map(([name], i) => [name, results[i]]));
  const barbersRes = byName.barbers || { data: null, error: null };
  const servicesRes = byName.services || { data: null, error: null };
  const pricingRes = byName.pricing || { data: null, error: null };
  const apptsRes = byName.appointments || { data: null, error: null };
  const logsRes = byName.logs || { data: null, error: null };
  const spRes = byName.specialDates || { data: null, error: null };
  const prodRes = byName.products || { data: null, error: null };
  const salesRes = byName.productSales || { data: null, error: null };
  const plansRes = byName.monthlyPlans || { data: null, error: null };
  const cmpRes = byName.clientMonthlyPlans || { data: null, error: null };
  const quotasRes = byName.planQuotas || { data: null, error: null };
  const paysRes = byName.planPayments || { data: null, error: null };
  const slotsRes = byName.fixedSlots || { data: null, error: null };
  const pendRes = byName.pendingItems || { data: null, error: null };
  const transRes = byName.transfers || { data: null, error: null };
  const productAdjustRes = byName.productAdjustments || { data: null, error: null };
  const productHistoryRes = byName.productHistory || { data: null, error: null };

  if (!barbersRes.error && Array.isArray(barbersRes.data)) {
    st.barbers = barbersRes.data.filter((b) => b.active !== false).map((b) => ({
      id: b.id, name: b.name, email: b.email || "", active: b.active !== false,
      booking_blocked: Boolean(b.booking_blocked),
      bookingBlockReason: b.booking_block_reason || "",
      schedule: window.normalizeSchedule(b.schedule, st.rules),
    }));
  }
  if (!servicesRes.error && Array.isArray(servicesRes.data)) {
    st.services = servicesRes.data.map((s) => ({
      id: s.id, name: s.name, price: Number(s.price || 0),
      priceFrom: Boolean(s.price_from ?? s.priceFrom), step1: Number(s.step1 || 0),
      pause: Number(s.pause || 0), step2: Number(s.step2 || 0),
      incompatibleWith: Array.isArray(s.incompatible_with) ? s.incompatible_with
        : Array.isArray(s.incompatibleWith) ? s.incompatibleWith : [],
    }));
  }
  if (!pricingRes.error && Array.isArray(pricingRes.data) && pricingRes.data[0]) {
    const p = pricingRes.data[0];
    const data = p.state || p.data || p;
    st.pricing = {
      globalAdjustment: { active: false, mode: "percent", value: 0, serviceIds: [],
        ...(data.globalAdjustment || data.global_adjustment || {}) },
      dateRules: Array.isArray(data.dateRules || data.date_rules) ? data.dateRules || data.date_rules : [],
    };
  }
  if (!apptsRes.error && Array.isArray(apptsRes.data)) {
    st.appointments = apptsRes.data.map((a) => ({
      id: a.id, clientId: a.client_user_id ?? a.client_id ?? a.clientId ?? null,
      clientName: a.client_name ?? a.clientName ?? "Cliente", whatsapp: a.whatsapp || "",
      date: a.appt_date ?? a.date, start: a.start_time ?? a.start ?? "",
      end: a.end_time ?? a.end ?? "", status: a.status || "agendado", total: Number(a.total || 0),
      advanceRequired: Number(a.advance_required || 0), advancePercent: Number(a.advance_percent || 0),
      specialDateId: a.special_date_id || null, priceNeedsConfirmation: a.status === "aguardando_preco",
      advancePaid: Number(a.advance_paid || 0), monthlyPlanId: a.monthly_plan_id || null,
      quotaPeriod: a.quota_period || null, quotaReserved: Boolean(a.quota_reserved),
      quotaRefunded: Boolean(a.quota_refunded), remainingPaid: Number(a.remaining_paid || 0),
      remainingPaymentMethod: a.remaining_payment_method || "", priceConfirmedBy: a.price_confirmed_by || "",
      priceConfirmedAt: a.price_confirmed_at || null, priceRejectionReason: a.price_rejection_reason || "",
      priceRejectedBy: a.price_rejected_by || "", priceRejectedAt: a.price_rejected_at || null,
      items: Array.isArray(a.items) ? a.items : [],
    }));
  }
  if (!logsRes.error && Array.isArray(logsRes.data)) {
    st.logs = logsRes.data.map((l) => ({
      id: l.id, at: l.created_at || l.at || new Date().toISOString(),
      type: l.log_type || l.type || "info", actor: l.actor || "sistema", message: l.message || "",
      barberIds: Array.isArray(l.barber_ids || l.barberIds) ? l.barber_ids || l.barberIds : [],
      clientId: l.client_id ?? l.clientId ?? null, appointmentId: l.appointment_id ?? l.appointmentId ?? null,
    }));
  }
  if (!spRes.error && Array.isArray(spRes.data)) st.specialDates = spRes.data;
  if (!prodRes.error && Array.isArray(prodRes.data)) st.products = prodRes.data;
  if (!salesRes.error && Array.isArray(salesRes.data)) st.productSales = salesRes.data;
  if (!plansRes.error && Array.isArray(plansRes.data)) st.monthlyPlans = plansRes.data;
  if (!cmpRes.error && Array.isArray(cmpRes.data)) st.clientMonthlyPlans = cmpRes.data;
  if (!quotasRes.error && Array.isArray(quotasRes.data)) st.planQuotas = quotasRes.data;
  if (!paysRes.error && Array.isArray(paysRes.data)) st.planPayments = paysRes.data;
  if (!slotsRes.error && Array.isArray(slotsRes.data)) st.fixedSlots = slotsRes.data;
  if (!pendRes.error && Array.isArray(pendRes.data)) st.pendingItems = pendRes.data;
  if (!transRes.error && Array.isArray(transRes.data)) st.transferProposals = transRes.data;
  if (!productAdjustRes.error && Array.isArray(productAdjustRes.data)) st.productPriceAdjustments = productAdjustRes.data;
  if (!productHistoryRes.error && Array.isArray(productHistoryRes.data)) st.productPriceHistory = productHistoryRes.data;

  window.saveLocalState(st);
  if (diagnostics) console.info(`[VH timing] syncFromSupabase total: ${(performance.now() - startedAt).toFixed(1)}ms`);
  return st;
};
window.addLogEntry = function (st, entry) {
  if (!entry || entry.type === "sistema") return null;
  const item = {
    id: "log-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    at: new Date().toISOString(),
    barberIds: [],
    clientId: null,
    appointmentId: null,
    ...entry,
  };
  st.logs.unshift(item);
  if (window.sb) {
    window.sb
      .from("activity_logs")
      .insert({
        id: item.id,
        log_type: item.type,
        actor: item.actor,
        message: item.message,
        barber_ids: item.barberIds,
        client_id: item.clientId,
        appointment_id: item.appointmentId,
      })
      .then(({ error }) => {
        if (error) console.error("Erro ao gravar log:", error.message);
      });
  }
  return item;
};

window.vhSpecialDateFor = function (st, dateStr) {
  return (st.specialDates || []).find((d) => d.active !== false && String(dateStr) >= String(d.start_date) && String(dateStr) <= String(d.end_date)) || null;
};
window.vhClientPlanFor = function (st, clientId, dateStr) {
  const assigned = (st.clientMonthlyPlans || []).find((p) => p.client_id === clientId && p.active && (!p.end_date || dateStr <= p.end_date) && dateStr >= p.start_date);
  if (!assigned) return null;
  const plan = (st.monthlyPlans || []).find((p) => p.id === assigned.plan_id && p.active !== false);
  return plan ? { ...assigned, plan } : null;
};
window.vhServiceIncludedForPlan = function (st, clientId, serviceId, dateStr) {
  const cp = window.vhClientPlanFor(st, clientId, dateStr);
  return Boolean(cp && (cp.plan.included_services || []).map(String).includes(String(serviceId)));
};
window.vhAdvanceRequired = function (st, appt) {
  const special = window.vhSpecialDateFor(st, appt.date);
  if (!special) return 0;
  const allIncluded = appt.items?.length && appt.items.every(it => window.vhServiceIncludedForPlan(st, appt.clientId, it.serviceId, appt.date));
  if (allIncluded && !special.applies_to_monthly) return 0;
  return Math.round(Number(appt.total || 0) * Number(special.advance_percent || 0) / 100 * 100) / 100;
};
window.computeServicePrice = function (st, sid, dateStr) {
  const srv = st.services.find((s) => s.id === sid);
  if (!srv) return { base: 0, final: 0, delta: 0, applied: [] };
  const base = Number(srv.price || 0);
  let delta = 0;
  const applied = [];
  const applies = (rule) =>
    rule &&
    rule.active !== false &&
    (!rule.serviceIds?.length || rule.serviceIds.includes(sid));
  const amount = (rule) =>
    rule.mode === "fixed"
      ? Number(rule.value || 0)
      : base * (Number(rule.value || 0) / 100);
  const g = st.pricing?.globalAdjustment;
  if (g?.active && applies(g)) {
    const d = amount(g);
    delta += d;
    applied.push({ name: "Reajuste geral", delta: d });
  }
  for (const r of st.pricing?.dateRules || []) {
    if (
      !r.active ||
      (r.startDate && dateStr < r.startDate) ||
      (r.endDate && dateStr > r.endDate) ||
      !applies(r)
    )
      continue;
    const d = amount(r);
    delta += d;
    applied.push({ name: r.name || "Data especial", delta: d });
  }
  const final = Math.max(0, Math.round((base + delta) * 100) / 100);
  return { base, final, delta: final - base, applied };
};

window.getBarberDayConfig = function (st, barber, dateStr) {
  const sch = window.normalizeSchedule(barber?.schedule, st.rules);
  const ov = sch.dayOverrides?.[dateStr];
  if (ov)
    return {
      closed: !!ov.closed,
      openHour: ov.openHour || sch.openHour || "09:00",
      closeHour: ov.closeHour || sch.closeHour || "19:00",
      pauses: Array.isArray(ov.pauses) ? ov.pauses : [],
      source: "override",
    };
  const wk = sch.weekly?.[window.getWeekdayKey(dateStr)];
  if (wk)
    return {
      closed: !!sch.closed || !!wk.closed,
      openHour: wk.openHour || sch.openHour || "09:00",
      closeHour: wk.closeHour || sch.closeHour || "19:00",
      pauses: Array.isArray(wk.pauses) ? wk.pauses : [],
      source: "weekly",
    };
  return {
    closed: !!sch.closed,
    openHour: sch.openHour || "09:00",
    closeHour: sch.closeHour || "19:00",
    pauses: Array.isArray(sch.pauses) ? sch.pauses : [],
    source: "default",
  };
};

window.getServiceIntervals = function (startMin, srv) {
  const s1End = startMin + Number(srv.step1 || 0);
  const out = [[startMin, s1End]];
  if (Number(srv.step2 || 0) > 0) {
    const s2 = s1End + Number(srv.pause || 0);
    out.push([s2, s2 + Number(srv.step2)]);
  }
  return out;
};
window.intervalsOverlap = (a, b) =>
  a.some(([s1, e1]) => b.some(([s2, e2]) => s1 < e2 && e1 > s2));

window.getFree15MinStarts = function (
  st,
  barberId,
  dateStr,
  serviceId,
  extra = [],
  skipIdx = -1,
) {
  const barber = st.barbers.find((b) => b.id === barberId);
  const srv = st.services.find((s) => s.id === serviceId);
  if (!barber || !srv || barber.booking_blocked) return [];
  const now = window.getNowPartsTZ();
  if (dateStr < now.date) return [];
  const cfg = window.getBarberDayConfig(st, barber, dateStr);
  if (cfg.closed) return [];
  const openM = window.toMin(cfg.openHour),
    closeM = window.toMin(cfg.closeHour);
  const busy = (cfg.pauses || []).map((p) => [
    window.toMin(p.start),
    window.toMin(p.end),
  ]);
  for (const a of st.appointments) {
    if (a.date !== dateStr || ["cancelado", "frustrado"].includes(a.status))
      continue;
    for (const it of a.items || []) {
      if (it.barberId === barberId) {
        const s0 = st.services.find((x) => x.id === it.serviceId);
        const s = s0 && it.steps ? { ...s0, ...it.steps } : s0;
        if (s)
          busy.push(...window.getServiceIntervals(window.toMin(it.start), s));
      }
    }
  }
  extra.forEach((it, i) => {
    if (i !== skipIdx && it.barberId === barberId && it.start) {
      const s = st.services.find((x) => x.id === it.serviceId);
      if (s)
        busy.push(...window.getServiceIntervals(window.toMin(it.start), s));
    }
  });
  const out = [];
  for (let t = openM; t < closeM; t += 15) {
    if (dateStr === now.date && t < now.minutes) continue;
    const segs = window.getServiceIntervals(t, srv);
    if (
      segs[segs.length - 1][1] <= closeM &&
      !window.intervalsOverlap(segs, busy)
    )
      out.push(window.fromMin(t));
  }
  return out;
};

// ==================== 3. UI COMPARTILHADA ====================
window.toast = function (msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
  el.classList.remove("is-visible");
  requestAnimationFrame(() => el.classList.add("is-visible"));
  clearTimeout(window.toast._t);
  window.toast._t = setTimeout(() => {
    el.classList.remove("is-visible");
    setTimeout(() => {
      if (!el.classList.contains("is-visible")) el.style.display = "none";
    }, 260);
  }, 3400);
};
window.openModal = function (html) {
  const backdrop = document.getElementById("modalBackdrop");
  const box = document.getElementById("modalBox");
  if (!backdrop || !box) return false;
  box.innerHTML = `<div class="sheet-handle"></div>${html}`;
  backdrop.style.display = "flex";
  requestAnimationFrame(() => backdrop.classList.add("is-open"));
  return true;
};
window.closeModal = function () {
  const backdrop = document.getElementById("modalBackdrop");
  if (!backdrop) return;
  backdrop.classList.remove("is-open");
  backdrop.style.display = "none";
};
document.getElementById("modalBackdrop")?.addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop") window.closeModal();
});

const logoImg = document.getElementById("logoImg");
if (logoImg)
  logoImg.addEventListener("error", () => {
    if (logoImg.src !== window.FALLBACK_LOGO_SVG)
      logoImg.src = window.FALLBACK_LOGO_SVG;
  });

window.elasticToggleHTML = (id, checked, labelText) =>
  `<div class="elastic-field"><button type="button" class="elastic-btn ${checked ? "is-on" : ""}" id="${id}" aria-pressed="${checked ? "true" : "false"}"><span class="elastic-core"></span></button><span class="elastic-label" data-target="${id}">${labelText}</span></div>`;

window.bindElasticToggles = function (root) {
  const trigger = (btn) => {
    const next = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(next));
    btn.classList.toggle("is-on", next);
  };
  root.querySelectorAll(".elastic-btn").forEach((btn) => {
    btn.onclick = () => trigger(btn);
  });
  root.querySelectorAll(".elastic-label").forEach((lbl) => {
    lbl.onclick = () => {
      const btn = root.querySelector("#" + lbl.dataset.target);
      if (btn) trigger(btn);
    };
  });
};

window.bindHoldButtons = function (root = document) {
  root.querySelectorAll(".hold-btn").forEach((btn) => {
    if (btn.dataset.swipeBound === "true") return;
    const fill = btn.querySelector(".hold-fill");
    const thumb = btn.querySelector(".hold-thumb");
    const label = btn.querySelector(".hold-label");
    if (!fill || !thumb || !label) return;
    btn.dataset.swipeBound = "true";
    let pointerId = null;
    let startPointerX = 0;
    let startThumbX = 4;
    let progress = 0;
    let busy = false;
    let completed = false;

    const limits = () => ({ min: 4, max: Math.max(4, btn.clientWidth - thumb.offsetWidth - 4) });
    const paint = (x, returning = false) => {
      const { min, max } = limits();
      const clamped = Math.max(min, Math.min(max, x));
      progress = max <= min ? 100 : ((clamped - min) / (max - min)) * 100;
      thumb.style.transform = `translate3d(${clamped - min}px, 0, 0)`;
      fill.style.width = `${clamped + thumb.offsetWidth}px`;
      btn.setAttribute("aria-valuenow", String(Math.round(progress)));
      btn.classList.toggle("is-returning", returning);
    };
    const status = document.createElement("span");
    status.className = "hold-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.hidden = true;
    btn.insertAdjacentElement("afterend", status);
    const showStatus = (message, state) => {
      status.textContent = message;
      status.dataset.state = state;
      status.hidden = !message;
    };
    const restore = (message, state = "error") => {
      pointerId = null;
      busy = false;
      completed = false;
      btn.disabled = false;
      btn.classList.remove("is-dragging", "is-confirming", "is-confirmed");
      label.textContent = btn.dataset.originalLabel || "Deslize para confirmar";
      paint(4, true);
      showStatus(message, state);
      if (message) window.toast(message);
    };
    const execute = async () => {
      if (busy || completed || btn.disabled) return;
      busy = true;
      completed = true;
      pointerId = null;
      btn.disabled = true;
      btn.classList.remove("is-dragging");
      btn.classList.add("is-confirming");
      label.textContent = "Enviando…";
      showStatus("Enviando…", "loading");
      paint(limits().max);
      try {
        const actionName = btn.dataset.holdAction;
        const action = window[actionName];
        if (typeof action !== "function") throw new Error(`Handler ausente: ${actionName || "vazio"}`);
        const result = await action(btn.dataset.arg1, btn.dataset.arg2);
        if (!result || result.success !== true) {
          restore(result?.message || "O servidor não confirmou a ação. Nenhuma confirmação foi registrada.");
          return;
        }
        const message = result.message || "Ação concluída com sucesso.";
        busy = false;
        btn.disabled = true;
        btn.classList.remove("is-confirming");
        btn.classList.add("is-confirmed");
        label.textContent = "Concluído";
        btn.setAttribute("aria-label", message);
        showStatus(message, "success");
        window.toast(message);
        btn.dataset.confirmedAt = String(Date.now());
        const card = btn.closest(".item-box");
        if (card) card.dataset.resetCompleted = "true";
      } catch (error) {
        restore("Não foi possível concluir: " + (error?.message || "tente novamente."));
      }
    };
    const onPointerDown = (event) => {
      if (event.target !== thumb || busy || completed || btn.disabled || event.button !== 0) return;
      event.preventDefault();
      const rect = btn.getBoundingClientRect();
      pointerId = event.pointerId;
      startPointerX = event.clientX;
      startThumbX = thumb.getBoundingClientRect().left - rect.left;
      btn.classList.remove("is-returning");
      btn.classList.add("is-dragging");
      try {
        thumb.setPointerCapture(event.pointerId);
      } catch (error) {
        restore("O navegador não iniciou o gesto. Tente novamente.");
      }
    };
    const onPointerMove = (event) => {
      if (pointerId !== event.pointerId || busy || completed) return;
      const { max } = limits();
      const next = Math.max(4, Math.min(max, startThumbX + event.clientX - startPointerX));
      paint(next);
      if (progress >= 99) execute();
    };
    const onPointerUp = (event) => {
      if (pointerId !== event.pointerId) return;
      try {
        if (thumb.hasPointerCapture(event.pointerId)) thumb.releasePointerCapture(event.pointerId);
      } catch (error) {
        restore("O navegador encerrou o gesto; tente novamente.");
        return;
      }
      if (progress < 99) restore("Deslize até o final do trilho para confirmar.");
    };
    const onPointerCancel = (event) => {
      if (pointerId === event.pointerId) restore("Deslize cancelado. Tente novamente.");
    };
    thumb.addEventListener("pointerdown", onPointerDown);
    thumb.addEventListener("pointermove", onPointerMove);
    thumb.addEventListener("pointerup", onPointerUp);
    thumb.addEventListener("pointercancel", onPointerCancel);
    btn.addEventListener("keydown", (event) => {
      if (busy || completed || btn.disabled) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        execute();
      }
    });
    btn.setAttribute("role", "slider");
    btn.setAttribute("aria-valuemin", "0");
    btn.setAttribute("aria-valuemax", "100");
    btn.setAttribute("aria-valuenow", "0");
    btn.setAttribute("aria-label", label.textContent || "Deslize para confirmar");
    btn.dataset.originalLabel = label.textContent || "Deslize para confirmar";
    paint(4);
  });
};

window.syncSegmentedThumb = function (seg) {
  const active = seg?.querySelector(".seg-btn.active"),
    thumb = seg?.querySelector(".seg-thumb");
  if (!active || !thumb) return;
  thumb.style.width = active.offsetWidth + "px";
  thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
};

window.vhResetAuthLoading = function () {
  document.body.classList.remove("vh-booting");
  document.querySelectorAll(".vh-boot-overlay, .vh-boot-shell").forEach((el) => el.remove());
  const appView = document.getElementById("appView");
  if (appView) appView.innerHTML = "";
  const tabsNav = document.getElementById("tabsNav");
  if (tabsNav) {
    tabsNav.innerHTML = "";
    tabsNav.classList.add("hidden");
  }
  const topbarControls = document.getElementById("topbarControls");
  if (topbarControls) topbarControls.innerHTML = "";
  const onboarding = document.getElementById("clientOnboarding");
  if (onboarding) {
    onboarding.innerHTML = "";
    onboarding.classList.add("hidden");
  }
};

window.renderLoginCard = function (title, onSuccess) {
  window.vhResetAuthLoading?.();
  const box = document.getElementById("authView");
  box.classList.remove("hidden");
  box.innerHTML = `
    <h2>${window.vhEsc(title)}</h2>
    <p class="muted" id="loginHint" role="status" aria-live="polite" style="margin-bottom:12px;">Entre com seu e-mail e senha.</p>
    <div class="grid-2">
      <div class="field signup-only hidden"><label>Nome completo</label><input type="text" id="signName" placeholder="Seu nome" autocomplete="name" /></div>
      <div class="field signup-only hidden"><label>WhatsApp (com DDD)</label><input type="tel" id="signWhats" placeholder="(11) 99999-9999" autocomplete="tel" /></div>
      <div class='field signup-only hidden'><label>Data de nascimento</label><input type='date' id='signBirth' /></div>
      <div class="field"><label>E-mail</label><input type="email" id="loginEmail" placeholder="voce@email.com" autocomplete="email" /></div>
      <div class="field"><label>Senha</label><input type="password" id="loginPass" placeholder="••••••••" /></div>
      <div class="field signup-only hidden" style="grid-column: 1 / -1; margin-top: 4px;">
        <p class="muted" style="margin-bottom: 12px; line-height: 1.5;">${window.vhEsc(window.VH_SERVICE_NOTICE_TEXT)}</p>
        <p class="muted" style="margin-bottom: 12px; line-height: 1.5;">${window.vhEsc(window.VH_MARKETING_NOTICE_TEXT)}</p>
        <div class="row" style="margin-bottom:10px;"><a class="ghost" href="${window.vhEsc(window.vhPrivacyPageUrl())}" target="_blank" rel="noopener noreferrer">Ler aviso de privacidade detalhado</a></div>
        ${window.elasticToggleHTML("signConsent", false, "Aceito o uso descrito dos dados para cadastro, agendamentos e atendimento.")}
        ${window.elasticToggleHTML("signMarketing", false, "Aceito, opcionalmente, mensagens de aniversário e promoções.")}
      </div>
    </div>
    <div class="row">
      <button type="button" class="primary" id="btnLogin">Entrar</button>
      <button class="ghost" id="btnSignup">Criar conta</button>
    </div>`;

  window.bindElasticToggles(box);
  let mode = "login";
  const btnLogin = box.querySelector("#btnLogin"),
    btnSignup = box.querySelector("#btnSignup");
  const setMode = (m) => {
    mode = m;
    const signup = m === "signup";
    box
      .querySelectorAll(".signup-only")
      .forEach((el) => el.classList.toggle("hidden", !signup));
    box.querySelector("#loginHint").textContent = signup
      ? "Preencha seus dados para criar a conta."
      : "Entre com seu e-mail e senha.";
    btnLogin.textContent = signup ? "Já tenho conta" : "Entrar";
    btnLogin.className = signup ? "ghost" : "primary";
    btnSignup.className = signup ? "primary" : "ghost";
  };

  btnLogin.onclick = async () => {
    if (mode === "signup") return setMode("login");
    const email = box.querySelector("#loginEmail").value.trim(),
      password = box.querySelector("#loginPass").value;
    if (!email || !password) return window.toast("Informe e-mail e senha.");
    const originalLabel = btnLogin.textContent;
    btnLogin.disabled = true;
    btnLogin.textContent = "Entrando…";
    box.querySelector("#loginHint").textContent = "Validando acesso...";
    try {
      await window.vhInvalidateStaleDataCaches?.("before-login");
      if (!window.sb) {
        const message = "A autenticação está indisponível. Recarregue a página e tente novamente.";
        window.toast(message);
        box.querySelector("#loginHint").textContent = message;
        return;
      }
      const { error } = await window.sb.auth.signInWithPassword({ email, password });
      if (error) {
        const raw = String(error.message || "");
        const message = /email not confirmed/i.test(raw)
          ? "Confirme seu e-mail antes de entrar. Veja a caixa de entrada e o spam."
          : /invalid login credentials|invalid credentials/i.test(raw)
            ? "E-mail ou senha incorretos. Confira os dados e tente novamente."
            : /too many requests|rate limit/i.test(raw)
              ? "Muitas tentativas. Aguarde um pouco e tente novamente."
              : "Não foi possível entrar agora. Confira sua conexão e tente novamente.";
        window.toast(message);
        box.querySelector("#loginHint").textContent = message;
        return;
      }
      box.querySelector("#loginHint").textContent = "Login confirmado.";
      box.classList.add("hidden");
      await Promise.resolve(onSuccess());
      const app = document.getElementById("appView");
      const stillLoading = document.querySelector(".vh-boot-overlay") || (app && app.children.length);
      if (box.classList.contains("hidden") && !stillLoading) {
        box.classList.remove("hidden");
        box.querySelector("#loginHint").textContent = "Não foi possível abrir sua área agora. Tente novamente.";
      }
    } catch (error) {
      window.vhResetAuthLoading?.();
      box.classList.remove("hidden");
      const detail = error?.message ? ` (${error.message})` : "";
      const message = "Não foi possível concluir o login. Tente novamente." + detail;
      window.toast(message);
      box.querySelector("#loginHint").textContent = message;
    } finally {
      btnLogin.disabled = false;
      btnLogin.textContent = originalLabel;
    }
  };

  btnSignup.onclick = async () => {
    if (mode === "login") return setMode("signup");
    const name = box.querySelector("#signName").value.trim();
    const digits = box.querySelector("#signWhats").value.replace(/\D/g, "");
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    const consent =
      box.querySelector("#signConsent").getAttribute("aria-pressed") === "true";
    const marketing =
      box.querySelector("#signMarketing").getAttribute("aria-pressed") ===
      "true";
    if (name.length < 3) return window.toast("Informe seu nome completo.");
    if (digits.length < 10 || digits.length > 13)
      return window.toast("Informe um WhatsApp válido, com DDD.");
    const birth = box.querySelector("#signBirth").value;
    if (!birth || birth > window.todayISO() || birth < "1900-01-01")
      return window.toast("Informe sua data de nascimento.");
    if (!email) return window.toast("Informe seu e-mail.");
    if (password.length < 6)
      return window.toast("A senha precisa ter no mínimo 6 caracteres.");
    if (!consent)
      return window.toast("Aceite o uso dos dados para continuar.");

    const whatsapp = "+" + (digits.length <= 11 ? "55" + digits : digits);
    const root =
      window.location.origin +
      window.location.pathname
        .replace(/(admin|barbeiro)\/(index\.html)?$/, "")
        .replace(/index\.html$/, "");
    const { data, error } = await window.sb.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: name,
          whatsapp,
          birth_date: birth,
          data_consent_version: window.VH_PRIVACY_NOTICE_VERSION,
          marketing_consent: marketing,
        },
        emailRedirectTo: root,
      },
    });
    if (error) return window.toast(error.message);
    if (
      data?.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    )
      return window.toast("Este e-mail já tem cadastro. Use o botão Entrar.");
    window.vhStoreConsentChoice?.(marketing);
    if (data?.session) {
      const { error: consentError } = await window.sb.rpc("accept_data_consent", {
        p_version: window.VH_PRIVACY_NOTICE_VERSION,
        p_marketing: marketing,
        p_service_notice: window.VH_SERVICE_NOTICE_TEXT,
        p_marketing_notice: window.VH_MARKETING_NOTICE_TEXT,
      });
      if (consentError) return window.toast("Conta criada, mas não foi possível registrar o consentimento. Entre novamente para revisar e registrar sua escolha.");
      window.vhClearConsentChoice?.();
      await window.sb.auth.signOut();
    } else {
      window.vhStoreConsentChoice?.(marketing);
    }
    if (data?.session) {
      box.classList.add("hidden");
      window.toast("Conta criada com sucesso! Faça login para continuar.");
      setMode("login");
      return;
    }
    window.toast(
      "Conta criada! Enviamos um link de confirmação para o seu e-mail.",
    );
    setMode("login");
  };
};

window.forcePasswordChange = function () {
  return new Promise((resolve) => {
    window.vhResetAuthLoading?.();
    const box = document.getElementById("authView");
    box.classList.remove("hidden");
    box.innerHTML = `
      <h2>Crie sua nova senha</h2>
      <p class='muted' style='margin-bottom:12px;'>Este é o seu primeiro acesso. Por segurança, escolha uma senha nova para continuar.</p>
      <div class='grid-2'>
        <div class='field'><label>Nova senha</label><input type='password' id='newPass1' placeholder='Mínimo 8 caracteres' autocomplete='new-password' /></div>
        <div class='field'><label>Repita a nova senha</label><input type='password' id='newPass2' autocomplete='new-password' /></div>
      </div>
      <div class='row'><button class='primary' id='btnNewPass'>Salvar nova senha</button><button class='ghost' id='btnNewPassOut'>Sair</button></div>`;
    box.querySelector("#btnNewPassOut").onclick = async () => {
      await window.sb.auth.signOut();
      location.reload();
    };
    box.querySelector("#btnNewPass").onclick = async () => {
      const p1 = box.querySelector("#newPass1").value,
        p2 = box.querySelector("#newPass2").value;
      if (p1.length < 8)
        return window.toast("A senha precisa ter no mínimo 8 caracteres.");
      if (p1 !== p2) return window.toast("As senhas não são iguais.");
      const { error } = await window.sb.auth.updateUser({ password: p1 });
      if (error)
        return window.toast(
          /different from the old/i.test(error.message)
            ? "A nova senha precisa ser diferente da senha padrão."
            : error.message,
        );
      const { error: e2 } = await window.sb.rpc("clear_must_change_password");
      if (e2)
        return window.toast("Senha alterada, mas houve um erro: " + e2.message);
      box.classList.add("hidden");
      box.innerHTML = "";
      window.toast("Senha alterada com sucesso!");
      resolve();
    };
  });
};

// ==================== 4. FATURAMENTO, AGENDAMENTO MANUAL E HORÁRIOS ====================
window.applyFinancePreset = function (st, preset) {
  const today = window.todayISO();
  st.filters = st.filters || {};
  st.filters.finPreset = preset;
  if (preset === "dia") {
    st.filters.finStart = today;
    st.filters.finEnd = today;
  } else if (preset === "semana") {
    st.filters.finStart = window.shiftISO(today, -6);
    st.filters.finEnd = today;
  } else if (preset === "mes") {
    st.filters.finStart = today.slice(0, 8) + "01";
    st.filters.finEnd = today;
  } else if (preset === "ano") {
    st.filters.finStart = today.slice(0, 5) + "01-01";
    st.filters.finEnd = today;
  } else {
    st.filters.finStart = "";
    st.filters.finEnd = "";
  }
};

window.buildFinanceRows = function (st, fixedBarberId = null) {
  const f = st.filters || {},
    rows = [];
  for (const a of st.appointments) {
    if (f.finStart && a.date < f.finStart) continue;
    if (f.finEnd && a.date > f.finEnd) continue;
    if (f.finClientId && a.clientId !== f.finClientId) continue;
    if (f.finPayment && (a.paymentMethod || "nao_informado") !== f.finPayment)
      continue;
    for (const it of a.items || []) {
      if (fixedBarberId && it.barberId !== fixedBarberId) continue;
      if (!fixedBarberId && f.finBarber && it.barberId !== f.finBarber)
        continue;
      if (f.finService && it.serviceId !== f.finService) continue;
      const srv = st.services.find((s) => s.id === it.serviceId),
        barb = st.barbers.find((b) => b.id === it.barberId);
      const price = Number(
        it.price != null
          ? it.price
          : window.computeServicePrice(st, it.serviceId, a.date).final,
      );
      rows.push({
        date: a.date,
        start: it.start || a.start,
        end: it.end || a.end,
        barberName: barb ? barb.name : "—",
        clientName: a.clientName || "Avulso",
        personName: it.personName || a.clientName || "—",
        personKey: it.personKey || "",
        serviceName: srv ? srv.name : "Serviço",
        status: a.status,
        payment: a.paymentMethod || "",
        price,
      });
    }
  }
  return rows.sort((x, y) =>
    `${y.date}T${y.start}`.localeCompare(`${x.date}T${x.start}`),
  );
};

window.renderFinanceSection = function (
  container,
  st,
  onChange,
  fixedBarberId = null,
) {
  const priorActivePreset = st.filters?.finPreset || "custom";
  st.filters = st.filters || {
    finPreset: "custom",
    finStart: "",
    finEnd: "",
    finClientId: "",
    finService: "",
    finBarber: "",
  };
  const f = st.filters,
    rows = window.buildFinanceRows(st, fixedBarberId);
  const doneRows = rows.filter((r) => r.status === "concluido"),
    projRows = rows.filter((r) => r.status === "agendado");
  const doneSum = doneRows.reduce((s, r) => s + r.price, 0),
    projSum = projRows.reduce((s, r) => s + r.price, 0);
  const avgTicket = doneRows.length ? doneSum / doneRows.length : 0;
  const salesRows = (st.productSales || []).filter((sale) => {
    if (sale.cancelled) return false;
    const date = String(sale.created_at || sale.createdAt || "").slice(0, 10);
    if (f.finStart && date && date < f.finStart) return false;
    if (f.finEnd && date && date > f.finEnd) return false;
    if (fixedBarberId && sale.barber_id !== fixedBarberId) return false;
    if (!fixedBarberId && f.finBarber && sale.barber_id !== f.finBarber) return false;
    return true;
  });
  const salesTotal = salesRows.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const salesCommission = salesRows.reduce((sum, sale) => sum + Number(sale.commission_value || 0), 0);
  const presets = [
    ["dia", "Dia"],
    ["semana", "Semana"],
    ["mes", "Mês"],
    ["ano", "Ano"],
    ["custom", "Tudo"],
  ];
  const fixedBarber = fixedBarberId
    ? st.barbers.find((b) => b.id === fixedBarberId)
    : null;

  container.innerHTML = `
    <div class="card">
      <h2>
        <span>${fixedBarber ? `Faturamento — ${fixedBarber.name}` : "Faturamento geral da barbearia"}</span>
        <div class="seg-control" id="finSeg"><div class="seg-thumb"></div>${presets.map(([k, l]) => `<button type="button" class="seg-btn ${f.finPreset === k ? "active" : ""}" data-preset="${k}">${l}</button>`).join("")}</div>
      </h2>
      <div class="grid-3">
        <div class="field"><label>Data inicial</label><input type="date" id="finStart" value="${f.finStart || ""}" /></div>
        <div class="field"><label>Data final</label><input type="date" id="finEnd" value="${f.finEnd || ""}" /></div>
        ${!fixedBarberId ? `<div class="field"><label>Barbeiro</label><select id="finBarber"><option value="">Todos</option>${st.barbers.map((b) => `<option value="${b.id}" ${f.finBarber === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select></div>` : ""}
        <div class="field"><label>Serviço</label><select id="finService"><option value="">Todos</option>${st.services.map((s) => `<option value="${s.id}" ${f.finService === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select></div>
        <div class="field" style="${fixedBarberId ? "grid-column: span 2;" : ""}"><label>Cliente</label><select id="finClientId"><option value="">Todos</option>${st.clients.map((c) => `<option value="${c.id}" ${f.finClientId === c.id ? "selected" : ""}>${c.name}</option>`).join("")}</select></div>
        <div class='field'><label>Forma de pagamento</label><select id='finPayment'><option value=''>Todas</option>${["pix", "credito", "debito", "dinheiro", "nao_informado"].map((p) => `<option value='${p}' ${f.finPayment === p ? "selected" : ""}>${p === "nao_informado" ? "Não informado" : window.vhPayLabel(p)}</option>`).join("")}</select></div>
      </div>
      <div class="grid-3" style="margin-top:6px;">
        <div class="kpi"><div class="label">Faturado (concluído)</div><div class="value tabular">${window.fmtBRL(doneSum)}</div><div class="muted tabular">${doneRows.length} serviço(s)</div></div>
        <div class="kpi"><div class="label">Projeção (agendado)</div><div class="value tabular">${window.fmtBRL(projSum)}</div><div class="muted tabular">${projRows.length} serviço(s)</div></div>
        <div class="kpi"><div class="label">Média por serviço concluído</div><div class="value tabular">${window.fmtBRL(avgTicket)}</div></div>
      </div>
      <div class="grid-2" style="margin-top:10px;">
        <div class="kpi"><div class="label">Produtos vendidos</div><div class="value tabular">${window.fmtBRL(salesTotal)}</div><div class="muted tabular">${salesRows.length} venda(s)</div></div>
        <div class="kpi"><div class="label">Comissão de produtos</div><div class="value tabular">${window.fmtBRL(salesCommission)}</div><div class="muted">Snapshots da comissão na data da venda</div></div>
      </div>
      <div class="table-wrap">
        ${rows.length ? `<table><thead><tr><th>Data / Horário</th><th>Barbeiro</th><th>Cliente / Pessoa</th><th>Serviço</th><th>Status</th><th>Pagamento</th><th class='num'>Valor</th></tr></thead><tbody>${rows.map((r) => `<tr><td class='tabular'><strong>${r.date}</strong><div class='muted'>${r.start}–${r.end}</div></td><td>${r.barberName}</td><td>${r.clientName}${r.personName !== r.clientName ? `<div class='muted'>Para: ${r.personName}${window.vhDeletedTag(st, r.personKey)}</div>` : ""}</td><td>${r.serviceName}</td><td><span class='badge ${r.status === "concluido" ? "ok" : r.status === "frustrado" || r.status === "cancelado" ? "danger" : "gold"}'>${r.status}</span></td><td>${r.status === "concluido" ? window.vhPayLabel(r.payment) : "—"}</td><td class='num tabular'><strong>${window.fmtBRL(r.price)}</strong></td></tr>`).join("")}</tbody></table>` : `<p class='muted' style='margin-top:12px;'>Nenhum atendimento encontrado para o filtro selecionado.</p>`}
      </div>
    </div>`;

  const seg = container.querySelector("#finSeg");
  requestAnimationFrame(() => {
    const buttons = [...seg.querySelectorAll(".seg-btn")];
    buttons.forEach((button) => button.classList.toggle("active", button.dataset.preset === st.filters.finPreset));
    const active = buttons.find((button) => button.dataset.preset === st.filters.finPreset);
    const thumb = seg.querySelector(".seg-thumb");
    if (active && thumb) {
      thumb.style.transition = "none";
      window.syncSegmentedThumb(seg);
      requestAnimationFrame(() => { thumb.style.transition = ""; });
    }
  });
  seg.querySelectorAll(".seg-btn").forEach((button) => {
    button.onclick = () => {
      if (button.dataset.preset === st.filters.finPreset) return;
      seg.querySelectorAll(".seg-btn").forEach((item) => item.classList.toggle("active", item === button));
      requestAnimationFrame(() => window.syncSegmentedThumb(seg));
      window.applyFinancePreset(st, button.dataset.preset);
      onChange();
    };
  });
  [
    "finStart",
    "finEnd",
    "finService",
    "finClientId",
    "finBarber",
    "finPayment",
  ].forEach((id) => {
    const el = container.querySelector("#" + id);
    if (el)
      el.onchange = (e) => {
        if (id === "finStart" || id === "finEnd")
          st.filters.finPreset = "custom";
        st.filters[id] = e.target.value;
        onChange();
      };
  });
};

window.openManualBookingModal = function (
  st,
  { defaultBarberId = "", defaultDate = "", actor = "admin", onSave },
) {
  if (!st.barbers.length) return window.toast("Cadastre ao menos um barbeiro.");
  if (!st.services.length) return window.toast("Cadastre ao menos um serviço.");
  const minDate = window.todayISO(),
    safeDate = defaultDate && defaultDate >= minDate ? defaultDate : minDate;

  window.openModal(`
    <h2>Marcar atendimento</h2>
    <div class="field"><label>Cliente</label><select id="manClient">${st.clients.map((c) => `<option value="${c.id}">${c.name}</option>`).join("")}<option value="__avulso__">Cliente avulso (não cadastrado)</option></select></div>
    <div class="field ${st.clients.length ? "hidden" : ""}" id="manAvulsoWrap"><label>Nome do cliente avulso</label><input id="manAvulsoName" placeholder="Ex.: João Silva" /></div>
    <div class="field"><label>Barbeiro</label><select id="manBarber">${st.barbers.filter((b) => !b.booking_blocked).map((b) => `<option value="${b.id}" ${b.id === defaultBarberId ? "selected" : ""}>${b.name}</option>`).join("")}</select></div>
    <div class='field'><label>Serviço</label><select id='manService'></select></div>
    <div class="grid-2"><div class="field"><label>Data</label><input type="date" id="manDate" value="${safeDate}" min="${minDate}" /></div><div class="field"><label>Início</label><input type="time" id="manStart" value="11:00" step="900" /></div></div>
    <div class="row"><button class="primary" id="saveManualBtn">Salvar agendamento</button><button class="ghost" onclick="closeModal()">Cancelar</button></div>`);

  const cliSel = document.getElementById("manClient"),
    avulsoWrap = document.getElementById("manAvulsoWrap");
  cliSel.onchange = () =>
    avulsoWrap.classList.toggle("hidden", cliSel.value !== "__avulso__");
  const barbSel = document.getElementById("manBarber"),
    srvSel = document.getElementById("manService");
  const fillServices = () => {
    const list = window.vhServicesFor(st, barbSel.value, { includeOff: true });
    srvSel.innerHTML = list
      .map(
        (s) =>
          `<option value='${s.id}'>${s.name}${s._off ? " (desativado para este barbeiro)" : ""} — ${window.fmtBRL(window.computeServicePrice(st, s.id, safeDate).final)}</option>`,
      )
      .join("");
  };
  barbSel.onchange = fillServices;
  fillServices();

  document.getElementById("saveManualBtn").onclick = async () => {
    const isAvulso = cliSel.value === "__avulso__";
    const cli = isAvulso ? null : st.clients.find((c) => c.id === cliSel.value);
    const clientName = isAvulso
      ? document.getElementById("manAvulsoName").value.trim() ||
        "Cliente avulso"
      : cli?.name || "Cliente";
    const barb = st.barbers.find((b) => b.id === barbSel.value),
      srv = st.services.find((s) => s.id === srvSel.value);
    if (!srv) return window.toast("Este barbeiro não tem serviços ativos.");
    const d = document.getElementById("manDate").value,
      time = document.getElementById("manStart").value;
    if (!d || !time) return window.toast("Informe data e horário.");
    if (window.isPastSlotForDate(d, time))
      return window.toast("Esse horário já passou.");
    const clash = window.vhFindIncompat(
      st,
      [{ personKey: cli ? "owner" : "avulso", serviceId: srv.id }],
      d,
      cli ? cli.id : null,
      null,
    );
    if (clash.length && !window.confirm(window.vhIncompatConfirmText(clash)))
      return;
    const price = window.computeServicePrice(st, srv.id, d).final;
    const end = window.fromMin(
      window.toMin(time) +
        Number(srv.step1 || 0) +
        (Number(srv.step2 || 0) > 0
          ? Number(srv.pause || 0) + Number(srv.step2)
          : 0),
    );
    const appt = {
      id: "appt-" + Date.now(),
      clientId: cli ? cli.id : null,
      clientName,
      whatsapp: cli ? cli.whatsapp || "" : "",
      date: d,
      start: time,
      end,
      status: "agendado",
      total: price,
      createdBy: actor === "admin" ? window.vhAdminLabel() : actor,
      items: [
        {
          personKey: cli ? "owner" : "avulso",
          personName: clientName,
          serviceId: srv.id,
          barberId: barb.id,
          start: time,
          end,
          price,
        },
      ],
    };
    if (window.sb) {
      const { error } = await window.sb.from("appointments").insert({
        id: appt.id,
        client_user_id: appt.clientId,
        client_id: appt.clientId ? String(appt.clientId) : null,
        client_name: appt.clientName,
        whatsapp: appt.whatsapp,
        appt_date: appt.date,
        start_time: appt.start,
        end_time: appt.end,
        status: appt.status,
        total: appt.total,
        items: appt.items,
        created_by: appt.createdBy || null,
      });
      if (error)
        return window.toast("Erro ao salvar no Supabase: " + error.message);
    }
    st.appointments.push(appt);
    window.addLogEntry(st, {
      type: "agendamento",
      actor: actor === "admin" ? "admin" : "barbeiro",
      message:
        actor === "admin"
          ? `Agendado por ${window.vhAdminLabel()}: ${clientName} (${srv.name} ${window.fmtBRL(price)}) em ${d} ${time}–${end} com ${barb.name}.`
          : `${barb.name} marcou ${clientName} (${srv.name} ${window.fmtBRL(price)}) em ${d} ${time}–${end} com ${barb.name}.`,
      barberIds: [barb.id],
      clientId: cli ? cli.id : null,
      appointmentId: appt.id,
    });
    window.closeModal();
    if (typeof onSave === "function") onSave();
  };
};

window.ensureBarberSchedule = function (st, barber) {
  barber.schedule = window.normalizeSchedule(barber.schedule, st.rules);
  return barber.schedule;
};
window.renderScheduleEditor = function (
  container,
  st,
  barber,
  ovDate,
  onChangeDay,
  onSave,
  actor = "barbeiro",
) {
  const sch = window.ensureBarberSchedule(st, barber),
    safeDate = ovDate || window.todayISO();
  const activeWeekdayKey =
    container.dataset.weekday || window.getWeekdayKey(safeDate);
  const wk = sch.weekly[activeWeekdayKey] || {
    closed: false,
    openHour: sch.openHour,
    closeHour: sch.closeHour,
    pauses: [],
  };
  const ov = sch.dayOverrides[safeDate] || {
    closed: false,
    openHour: wk.openHour || sch.openHour,
    closeHour: wk.closeHour || sch.closeHour,
    pauses: [],
  };

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h2>Horário por dia da semana — ${barber.name}</h2>
        <div class="row" style="margin-bottom:12px; flex-wrap:wrap;">${window.WEEKDAY_KEYS.map((k) => `<button type="button" class="tab-btn ${k === activeWeekdayKey ? "active" : ""}" data-wk-pick="${k}">${window.WEEKDAY_LABELS[k].slice(0, 3)}${sch.weekly[k]?.closed ? " (Folga)" : ""}</button>`).join("")}</div>
        ${window.elasticToggleHTML("wkClosedBtn", !!wk.closed, `Folga / fechado toda ${window.WEEKDAY_LABELS[activeWeekdayKey]}`)}
        <div class="field"><label>Início (${window.WEEKDAY_LABELS[activeWeekdayKey]})</label><input type="time" id="wkOpen" value="${wk.openHour}" step="900" /></div>
        <div class="field"><label>Fim (${window.WEEKDAY_LABELS[activeWeekdayKey]})</label><input type="time" id="wkClose" value="${wk.closeHour}" step="900" /></div>
        <h3>Pausas desta ${window.WEEKDAY_LABELS[activeWeekdayKey]}</h3>
        ${(wk.pauses || []).map((p, i) => `<div class="row" style="margin-bottom:8px;"><span class="badge tabular">${p.start}–${p.end}</span><button type="button" class="danger" data-rem-wk="${i}">Remover</button></div>`).join("")}
        <div class="row" style="margin-bottom:12px;"><input type="time" id="wkPStart" value="13:00" step="900" /><input type="time" id="wkPEnd" value="14:00" step="900" /><button type="button" id="addWkPauseBtn">+ Pausa</button></div>
        <button type="button" class="primary" id="saveWkBtn">Salvar ${window.WEEKDAY_LABELS[activeWeekdayKey]}</button>
      </div>
      <div class="card">
        <h2>Ajuste pontual por data</h2>
        <div class="field"><label>Dia</label><input type="date" id="ovDateInput" value="${safeDate}" /></div>
        ${window.elasticToggleHTML("ovClosedBtn", !!ov.closed, "Fechar este dia específico")}
        <div class="field"><label>Início</label><input type="time" id="ovOpen" value="${ov.openHour}" step="900" /></div>
        <div class="field"><label>Fim</label><input type="time" id="ovClose" value="${ov.closeHour}" step="900" /></div>
        <h3>Pausas deste dia</h3>
        ${(ov.pauses || []).map((p, i) => `<div class="row" style="margin-bottom:8px;"><span class="badge tabular">${p.start}–${p.end}</span><button type="button" class="danger" data-rem-ov="${i}">Remover</button></div>`).join("")}
        <div class="row" style="margin-bottom:12px;"><input type="time" id="ovPStart" value="15:00" step="900" /><input type="time" id="ovPEnd" value="15:30" step="900" /><button type="button" id="addOvPauseBtn">+ Pausa</button></div>
        <button type="button" class="primary" id="saveOvBtn">Salvar dia</button>
      </div>
    </div>`;

  window.bindElasticToggles(container);
  container.querySelectorAll("[data-wk-pick]").forEach((btn) => {
    btn.onclick = () => {
      container.dataset.weekday = btn.dataset.wkPick;
      window.renderScheduleEditor(
        container,
        st,
        barber,
        safeDate,
        onChangeDay,
        onSave,
        actor,
      );
    };
  });
  container.querySelector("#addWkPauseBtn").onclick = () => {
    const p = {
      start: container.querySelector("#wkPStart").value,
      end: container.querySelector("#wkPEnd").value,
    };
    if (!p.start || !p.end || window.toMin(p.end) <= window.toMin(p.start))
      return window.toast("Informe uma pausa válida.");
    sch.weekly[activeWeekdayKey].pauses.push(p);
    window.addLogEntry(st, {
      type: "horario",
      actor,
      message: `Pausa ${p.start}–${p.end} adicionada (${window.WEEKDAY_LABELS[activeWeekdayKey]}) para ${barber.name}.`,
      barberIds: [barber.id],
    });
    onSave("Pausa adicionada.");
  };
  container.querySelectorAll("[data-rem-wk]").forEach((btn) => {
    btn.onclick = () => {
      sch.weekly[activeWeekdayKey].pauses.splice(Number(btn.dataset.remWk), 1);
      window.addLogEntry(st, {
        type: "horario",
        actor,
        message: `Pausa removida (${window.WEEKDAY_LABELS[activeWeekdayKey]}) de ${barber.name}.`,
        barberIds: [barber.id],
      });
      onSave("Pausa removida.");
    };
  });
  container.querySelector("#saveWkBtn").onclick = () => {
    sch.weekly[activeWeekdayKey] = {
      closed:
        container.querySelector("#wkClosedBtn").getAttribute("aria-pressed") ===
        "true",
      openHour: container.querySelector("#wkOpen").value || "09:00",
      closeHour: container.querySelector("#wkClose").value || "19:00",
      pauses: sch.weekly[activeWeekdayKey]?.pauses || [],
    };
    window.addLogEntry(st, {
      type: "horario",
      actor,
      message: `${window.WEEKDAY_LABELS[activeWeekdayKey]} de ${barber.name} atualizada.`,
      barberIds: [barber.id],
    });
    onSave(`${window.WEEKDAY_LABELS[activeWeekdayKey]} salva.`);
  };
  container.querySelector("#ovDateInput").onchange = (e) => {
    if (typeof onChangeDay === "function")
      onChangeDay(e.target.value || window.todayISO());
  };
  container.querySelector("#addOvPauseBtn").onclick = () => {
    if (!sch.dayOverrides[safeDate])
      sch.dayOverrides[safeDate] = {
        closed: false,
        openHour: wk.openHour || sch.openHour,
        closeHour: wk.closeHour || sch.closeHour,
        pauses: [],
      };
    const p = {
      start: container.querySelector("#ovPStart").value,
      end: container.querySelector("#ovPEnd").value,
    };
    if (!p.start || !p.end || window.toMin(p.end) <= window.toMin(p.start))
      return window.toast("Informe uma pausa válida.");
    sch.dayOverrides[safeDate].pauses.push(p);
    window.addLogEntry(st, {
      type: "horario",
      actor,
      message: `Pausa em ${safeDate} (${p.start}–${p.end}) adicionada para ${barber.name}.`,
      barberIds: [barber.id],
    });
    onSave("Pausa do dia adicionada.");
  };
  container.querySelectorAll("[data-rem-ov]").forEach((btn) => {
    btn.onclick = () => {
      sch.dayOverrides[safeDate]?.pauses.splice(Number(btn.dataset.remOv), 1);
      window.addLogEntry(st, {
        type: "horario",
        actor,
        message: `Pausa removida de ${barber.name} em ${safeDate}.`,
        barberIds: [barber.id],
      });
      onSave("Pausa do dia removida.");
    };
  });
  container.querySelector("#saveOvBtn").onclick = () => {
    const prev = sch.dayOverrides[safeDate] || { pauses: [] };
    sch.dayOverrides[safeDate] = {
      closed:
        container.querySelector("#ovClosedBtn").getAttribute("aria-pressed") ===
        "true",
      openHour: container.querySelector("#ovOpen").value || sch.openHour,
      closeHour: container.querySelector("#ovClose").value || sch.closeHour,
      pauses: prev.pauses || [],
    };
    window.addLogEntry(st, {
      type: "horario",
      actor,
      message: `Dia ${safeDate} atualizado para ${barber.name}.`,
      barberIds: [barber.id],
    });
    onSave("Ajuste do dia salvo.");
  };
};

// ==================== TOTP MFA (admin/staff) — Etapa B ====================
window.vhEnrollTotp = async function () {
  if (!window.sb) return { error: new Error("Supabase não configurado.") };
  return window.sb.auth.mfa.enroll({ factorType: "totp" });
};
window.vhCreateTotpChallenge = async function (factorId) {
  if (!window.sb) return { error: new Error("Supabase não configurado.") };
  return window.sb.auth.mfa.challenge({ factorId });
};
window.vhVerifyTotp = async function (factorId, challengeId, code) {
  if (!window.sb) return { error: new Error("Supabase não configurado.") };
  const result = await window.sb.auth.mfa.verify({ factorId, challengeId, code });
  if (result.error) return result;
  const refreshed = await window.sb.auth.refreshSession();
  if (refreshed.error) return { data: result.data, error: refreshed.error };
  const assurance = await window.sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.error) return { data: result.data, error: assurance.error };
  if (assurance.data?.currentLevel !== "aal2") {
    return { data: result.data, error: new Error("A sessão não foi elevada para aal2 após a verificação TOTP.") };
  }
  return { ...result, session: refreshed.data?.session || result.data?.session || null, assurance: assurance.data };
};

window.vhRequireAdminAal2 = async function (auth) {
  const roles = [...new Set([auth?.profile?.role, ...(Array.isArray(auth?.profile?.roles) ? auth.profile.roles : [])])];
  if (auth?.mode !== "supabase" || !roles.includes("admin")) return true;
  const level = await window.vhAuthenticatorAssuranceLevel();
  if (level.error) {
    window.toast("Não foi possível verificar a autenticação multifator.");
    return false;
  }
  if (level.data?.currentLevel === "aal2") return true;
  window.toast("Confirme o código TOTP para continuar no painel administrativo.");
  return await window.vhRequireStaffTotp(auth);
};
window.vhAuthenticatorAssuranceLevel = async function () {
  if (!window.sb) return { data: null, error: new Error("Supabase não configurado.") };
  return window.sb.auth.mfa.getAuthenticatorAssuranceLevel();
};

window.vhRequireStaffTotp = async function (auth) {
  const box = document.getElementById("authView");
  const profile = auth?.profile || {};
  const roles = [...new Set([profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])])];
  const staff = roles.includes("admin") || roles.includes("barbeiro");
  if (!staff || !window.sb || auth?.mode !== "supabase") return true;
  const aal = await window.vhAuthenticatorAssuranceLevel();
  if (aal.error) {
    window.toast("Não foi possível verificar o estado de autenticação multifator.");
    return false;
  }
  const { data: factors, error: factorsError } = await window.sb.auth.mfa.listFactors();
  if (factorsError) {
    window.toast("Não foi possível consultar os fatores cadastrados.");
    return false;
  }
  const verified = (factors?.totp || []).find((f) => f.status === "verified");
  const pendingFactor = (factors?.totp || []).find((f) => f.status === "unverified");
  if (aal.data?.currentLevel === "aal2") return true;
  if (verified && aal.data?.nextLevel !== "aal2") {
    window.toast("O Supabase não está oferecendo elevação para aal2. Confira a configuração TOTP do projeto antes de continuar.");
    return false;
  }
  window.vhResetAuthLoading?.();
  box.classList.remove("hidden");
  const renderVerify = () => {
    box.innerHTML = `<h2>Verificação do Microsoft Authenticator</h2><p class="muted">Digite o código atual do fator TOTP cadastrado para sua conta da equipe. O código é verificado pelo Supabase Auth.</p><div class="field"><label for="staffTotpCode">Código de 6 dígitos</label><input id="staffTotpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" /></div><div class="row"><button class="primary" id="staffTotpVerify">Verificar e continuar</button><button class="ghost" id="staffTotpSignOut">Sair</button></div>`;
    box.querySelector("#staffTotpVerify").onclick = async () => {
      const code = box.querySelector("#staffTotpCode").value.replace(/\D/g, "");
      if (!/^\d{6}$/.test(code) ) return window.toast("Digite os 6 números do código TOTP.");
      const { data: challenge, error: challengeError } = await window.vhCreateTotpChallenge(verified.id);
      if (challengeError) return window.toast("Não foi possível iniciar a verificação TOTP.");
      const verifiedTotp = await window.vhVerifyTotp(verified.id, challenge.id, code);
      if (verifiedTotp.error) return window.toast("Código incorreto ou expirado. Tente o código atual do aplicativo.");
      const assurance = await window.vhAuthenticatorAssuranceLevel();
      if (assurance.error || assurance.data?.currentLevel !== "aal2") return window.toast("Código validado, mas a sessão não chegou a aal2. Tente novamente após renovar o login.");
      window.location.reload();
    };
    box.querySelector("#staffTotpSignOut").onclick = async () => {
      await window.sb.auth.signOut();
      window.location.reload();
    };
  };
  if (verified) {
    renderVerify();
    return false;
  }
  box.innerHTML = `<h2>Cadastre o Microsoft Authenticator</h2><p class="muted">Esta conta da equipe ainda não tem TOTP verificado. Instale/abra o Microsoft Authenticator e cadastre o QR/código abaixo. Guarde o segredo de recuperação fora do celular e do navegador antes de continuar.</p><div id="totpSetup" class="item-box">Preparando cadastro TOTP…</div><div class="field"><label for="staffTotpSetupCode">Código de 6 dígitos do app</label><input id="staffTotpSetupCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" /></div><div class="row"><button class="primary" id="staffTotpSetupVerify">Verificar cadastro</button><button class="ghost" id="staffTotpSignOut">Sair</button></div>`;
  box.querySelector("#staffTotpSignOut").onclick = async () => { await window.sb.auth.signOut(); window.location.reload(); };
  const { data: enrolled, error: enrollError } = pendingFactor
    ? { data: { id: pendingFactor.id, totp: null }, error: null }
    : await window.vhEnrollTotp();
  if (pendingFactor) {
    box.querySelector("#totpSetup").textContent = "Há um cadastro TOTP incompleto. Se você já salvou a chave exibida anteriormente no Microsoft Authenticator, digite o código atual para concluir. Se não salvou a chave, não tente adivinhar: será necessário remover o fator pendente pela administração segura do Supabase Auth e reiniciar o cadastro.";
    box.querySelector("#staffTotpSetupVerify").onclick = async () => {
      const code = box.querySelector("#staffTotpSetupCode").value.replace(/\\D/g, "");
      if (!/^\\d{6}$/.test(code)) return window.toast("Digite os 6 números do código TOTP.");
      const { data: challenge, error: challengeError } = await window.vhCreateTotpChallenge(pendingFactor.id);
      if (challengeError) return window.toast("Não foi possível iniciar a verificação do fator pendente.");
      const verifiedTotp = await window.vhVerifyTotp(pendingFactor.id, challenge.id, code);
      if (verifiedTotp.error) return window.toast("Código incorreto. Se a chave anterior não foi salva, pare e solicite a remoção segura do fator pendente.");
      const level = await window.vhAuthenticatorAssuranceLevel();
      if (level.error || level.data?.currentLevel !== "aal2") return window.toast("Fator validado, mas a sessão não chegou a aal2. Atualize o login e tente novamente.");
      window.location.reload();
    };
    return false;
  }
  if (enrollError || !enrolled?.id || !enrolled?.totp) {
    box.querySelector("#totpSetup").textContent = "Não foi possível iniciar o cadastro. Recarregue e tente novamente; se persistir, confira se TOTP está habilitado no Supabase Auth.";
    box.querySelector("#staffTotpSetupVerify").disabled = true;
    return false;
  }
  const qr = String(enrolled.totp.qr_code || "");
  const secret = String(enrolled.totp.secret || "");
  const setup = box.querySelector("#totpSetup");
  setup.replaceChildren();
  const qrImage = document.createElement("img");
  qrImage.className = "totp-qr";
  qrImage.alt = "QR code de configuração TOTP";
  qrImage.width = 200;
  qrImage.height = 200;
  qrImage.style.cssText = "display:block;width:min(200px,100%);height:auto;margin:12px auto;background:#fff;padding:8px;border-radius:8px;";
  const allowedQr = /^data:image\/svg\+xml;(?:utf-8|charset=utf-8|base64),/i.test(qr);
  if (allowedQr) {
    qrImage.src = qr;
    setup.append(qrImage);
  }
  const qrStatus = document.createElement("p");
  qrStatus.textContent = allowedQr
    ? "Escaneie o QR no Microsoft Authenticator. Se não puder escanear, use a chave manual abaixo."
    : "O Supabase não retornou um QR reconhecido. Use a chave manual abaixo ou reinicie o cadastro.";
  const secretLabel = document.createElement("p");
  secretLabel.className = "totp-secret";
  const secretCode = document.createElement("code");
  secretCode.textContent = secret;
  secretLabel.append(secretCode);
  const safety = document.createElement("p");
  safety.className = "muted";
  safety.textContent = "Faça backup offline do segredo antes de validar. Não envie o QR/segredo por mensagem nem salve em armazenamento sincronizado.";
  setup.append(qrStatus, secretLabel, safety);
  box.querySelector("#staffTotpSetupVerify").onclick = async () => {
    const code = box.querySelector("#staffTotpSetupCode").value.replace(/\D/g, "");
    if (!/^\d{6}$/.test(code) ) return window.toast("Digite os 6 números do código TOTP.");
    const { data: challenge, error: challengeError } = await window.vhCreateTotpChallenge(enrolled.id);
    if (challengeError) return window.toast("Não foi possível iniciar a verificação do cadastro.");
    const verifiedTotp = await window.vhVerifyTotp(enrolled.id, challenge.id, code);
    if (verifiedTotp.error) return window.toast("Código incorreto ou expirado. Confira o relógio do aparelho e tente novamente.");
    const level = await window.vhAuthenticatorAssuranceLevel();
    if (level.error || level.data?.currentLevel !== "aal2") return window.toast("O fator foi cadastrado, mas a sessão ainda não confirmou aal2. Saia e entre novamente para verificar.");
    window.toast("Microsoft Authenticator cadastrado e verificado.");
    window.location.reload();
  };
  return false;
};
