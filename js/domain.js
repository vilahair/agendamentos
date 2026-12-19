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
  </svg>
`);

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
  for (const k of window.WEEKDAY_KEYS) {
    weekly[k] = {
      closed: false,
      openHour,
      closeHour,
      pauses: [],
    };
  }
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

window.loadLocalState = function () {
  try {
    const raw = localStorage.getItem(window.STORAGE_KEY);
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
          ...((parsed.pricing && parsed.pricing.globalAdjustment) || {}),
        },
        dateRules: Array.isArray(parsed.pricing && parsed.pricing.dateRules)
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
    localStorage.setItem(window.STORAGE_KEY, JSON.stringify(st));
    return true;
  } catch {
    return false;
  }
};

// ==================== SINCRONIZAÇÃO CENTRAL COM SUPABASE ====================
window.syncFromSupabase = async function (st, auth) {
  if (!window.sb || auth?.mode !== "supabase") return st;

  const [barbersRes, servicesRes, pricingRes, apptsRes, logsRes, profilesRes] =
    await Promise.all([
      window.sb.from("barbers").select("*").order("name", { ascending: true }),
      window.sb.from("services").select("*"),
      window.sb.from("pricing_state").select("*").limit(1),
      window.sb.from("appointments").select("*"),
      window.sb
        .from("activity_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      window.sb
        .from("profiles")
        .select("id, role, full_name, whatsapp, dependents, created_at")
        .order("created_at", { ascending: false }),
    ]);

  if (!barbersRes.error && Array.isArray(barbersRes.data)) {
    st.barbers = barbersRes.data
      .filter((b) => b.active !== false)
      .map((b) => ({
        id: b.id,
        name: b.name,
        email: b.email || "",
        active: b.active !== false,
        schedule: window.normalizeSchedule(b.schedule, st.rules),
      }));
  }

  if (!servicesRes.error && Array.isArray(servicesRes.data)) {
    st.services = servicesRes.data.map((s) => ({
      id: s.id,
      name: s.name,
      price: Number(s.price || 0),
      step1: Number(s.step1 || 0),
      pause: Number(s.pause || 0),
      step2: Number(s.step2 || 0),
      incompatibleWith: Array.isArray(s.incompatible_with)
        ? s.incompatible_with
        : Array.isArray(s.incompatibleWith)
          ? s.incompatibleWith
          : [],
    }));
  }

  if (
    !pricingRes.error &&
    Array.isArray(pricingRes.data) &&
    pricingRes.data[0]
  ) {
    const p = pricingRes.data[0];
    const data = p.state || p.data || p;
    st.pricing = {
      globalAdjustment: {
        active: false,
        mode: "percent",
        value: 0,
        serviceIds: [],
        ...(data.globalAdjustment || data.global_adjustment || {}),
      },
      dateRules: Array.isArray(data.dateRules || data.date_rules)
        ? data.dateRules || data.date_rules
        : [],
    };
  }

  if (!apptsRes.error && Array.isArray(apptsRes.data)) {
    st.appointments = apptsRes.data.map((a) => ({
      id: a.id,
      clientId: a.client_id ?? a.clientId ?? null,
      clientName: a.client_name ?? a.clientName ?? "Cliente",
      whatsapp: a.whatsapp || "",
      date: a.date,
      start: a.start_time ?? a.start ?? "",
      end: a.end_time ?? a.end ?? "",
      status: a.status || "agendado",
      total: Number(a.total || 0),
      items: Array.isArray(a.items) ? a.items : [],
    }));
  }

  if (!logsRes.error && Array.isArray(logsRes.data)) {
    st.logs = logsRes.data.map((l) => ({
      id: l.id,
      at: l.created_at || l.at || new Date().toISOString(),
      type: l.log_type || l.type || "info",
      actor: l.actor || "sistema",
      message: l.message || "",
      barberIds: Array.isArray(l.barber_ids || l.barberIds)
        ? l.barber_ids || l.barberIds
        : [],
      clientId: l.client_id ?? l.clientId ?? null,
      appointmentId: l.appointment_id ?? l.appointmentId ?? null,
    }));
  }

  if (!profilesRes.error && Array.isArray(profilesRes.data)) {
    st.clients = profilesRes.data
      .filter((p) => (p.role || "cliente") === "cliente")
      .map((p) => ({
        id: p.id,
        name: (p.full_name || "").trim() || "Cliente",
        whatsapp: p.whatsapp || "",
        dependents: Array.isArray(p.dependents) ? p.dependents : [],
        createdAt: p.created_at,
      }));
  }

  window.saveLocalState(st);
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
      .then(() => {});
  }
  return item;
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

// Prioridade: Ajuste pontual por data -> Dia da semana (weekly) -> Padrão
window.getBarberDayConfig = function (st, barber, dateStr) {
  const sch = window.normalizeSchedule(barber?.schedule, st.rules);
  const ov = sch.dayOverrides?.[dateStr];
  if (ov) {
    return {
      closed: !!ov.closed,
      openHour: ov.openHour || sch.openHour || "09:00",
      closeHour: ov.closeHour || sch.closeHour || "19:00",
      pauses: Array.isArray(ov.pauses) ? ov.pauses : [],
      source: "override",
    };
  }
  const wkKey = window.getWeekdayKey(dateStr);
  const wk = sch.weekly?.[wkKey];
  if (wk) {
    return {
      closed: !!sch.closed || !!wk.closed,
      openHour: wk.openHour || sch.openHour || "09:00",
      closeHour: wk.closeHour || sch.closeHour || "19:00",
      pauses: Array.isArray(wk.pauses) ? wk.pauses : [],
      source: "weekly",
    };
  }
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
  if (!barber || !srv) return [];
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
        const s = st.services.find((x) => x.id === it.serviceId);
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
```[cite: 6]
