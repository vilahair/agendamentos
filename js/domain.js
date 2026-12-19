window.TIMEZONE = "America/Sao_Paulo";
window.STORAGE_KEY = "vilahair_state_v16_split_supabase";

window.FALLBACK_LOGO_SVG = "data:image/svg+xml;utf8," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
    <circle cx="80" cy="80" r="76" fill="#09090b" stroke="#d4af37" stroke-width="4"/>
    <circle cx="80" cy="80" r="66" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
    <text x="80" y="64" text-anchor="middle" fill="#d4af37" font-family="Georgia,serif" font-size="18" font-weight="700">VN</text>
    <text x="80" y="92" text-anchor="middle" fill="#f5f5f7" font-family="Arial,sans-serif" font-size="22" font-weight="800">VILAHAIR</text>
    <text x="80" y="114" text-anchor="middle" fill="#cbd5e1" font-family="Arial,sans-serif" font-size="11" letter-spacing="2">BARBEARIA</text>
  </svg>
`);

window.DEFAULT_STATE = {
  rules: {
    openHour: "09:00", closeHour: "19:00", stepMinutes: 15,
    defaultPauses: [{ start: "13:00", end: "14:00" }],
    dayOverrides: {}, cancelMinHours: 6, urgentAlertHours: 2
  },
  pricing: {
    globalAdjustment: { active: false, mode: "percent", value: 0, serviceIds: [] },
    dateRules: [
      { id: "adj-fim-ano", name: "Fim de ano", startDate: "2026-12-20", endDate: "2026-12-31", mode: "percent", value: 15, serviceIds: [], active: true }
    ]
  },
  services: [
    { id: "srv-corte", name: "Corte", price: 45, step1: 30, pause: 0, step2: 0, incompatibleWith: [] },
    { id: "srv-barba", name: "Barba", price: 35, step1: 30, pause: 0, step2: 0, incompatibleWith: [] },
    { id: "srv-prog", name: "Progressiva", price: 160, step1: 30, pause: 60, step2: 30, incompatibleWith: ["srv-botox"] },
    { id: "srv-botox", name: "Botox Capilar", price: 130, step1: 30, pause: 45, step2: 15, incompatibleWith: ["srv-prog"] }
  ],
  barbers: [
    { id: "barb-1", name: "Rafael", email: "rafael@vilahair.local", active: true, schedule: { closed: false, openHour: "09:00", closeHour: "19:00", pauses: [{ start: "13:00", end: "14:00" }], dayOverrides: {} } },
    { id: "barb-2", name: "Bruno", email: "bruno@vilahair.local", active: true, schedule: { closed: false, openHour: "09:00", closeHour: "19:00", pauses: [{ start: "13:00", end: "14:00" }], dayOverrides: {} } }
  ],
  clients: [
    { id: "cli-1", name: "Tiago Mendes", email: "tiago@gmail.com", whatsapp: "+5511999991111", dependents: [{ id: "dep-1", name: "Lucas (filho)" }] },
    { id: "cli-2", name: "André Rocha", email: "andre@gmail.com", whatsapp: "+5511999992222", dependents: [] }
  ],
  appointments: [],
  logs: [],
  filters: { logType: "todos", logActor: "todos", showMoreLogs: false, finPreset: "custom", finStart: "", finEnd: "", finClientId: "", finService: "", finBarber: "" }
};

window.getNowPartsTZ = function () {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: window.TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.filter(p => p.type !== "literal").map(p => [p.type, p.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, minutes: (Number(map.hour) % 24) * 60 + Number(map.minute) };
};
window.todayISO = () => window.getNowPartsTZ().date;
window.shiftISO = (baseISO, deltaDays) => {
  const d = new Date(baseISO + "T12:00:00");
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};
window.toMin = (hhmm) => { const [h, m] = String(hhmm || "00:00").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
window.fromMin = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
window.fmtBRL = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
window.isPastSlotForDate = (dateStr, startHHMM) => {
  const now = window.getNowPartsTZ();
  if (dateStr < now.date) return true;
  if (dateStr > now.date) return false;
  return window.toMin(startHHMM) < now.minutes;
};
window.hoursUntilAppointment = (dateStr, startHHMM) => (new Date(`${dateStr}T${startHHMM}:00`).getTime() - Date.now()) / 3600000;
window.whatsappLink = (phone, text) => `https://wa.me/${String(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

window.loadLocalState = function () {
  try {
    const raw = localStorage.getItem(window.STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const base = JSON.parse(JSON.stringify(window.DEFAULT_STATE));
    const logs = Array.isArray(parsed.logs) ? parsed.logs.filter(l => l.type !== "sistema") : [];
    return {
      ...base, ...parsed,
      pricing: {
        ...base.pricing,
        ...(parsed.pricing || {}),
        globalAdjustment: { ...base.pricing.globalAdjustment, ...((parsed.pricing && parsed.pricing.globalAdjustment) || {}) },
        dateRules: Array.isArray(parsed.pricing && parsed.pricing.dateRules) ? parsed.pricing.dateRules : base.pricing.dateRules
      },
      logs,
      filters: { ...base.filters, ...(parsed.filters || {}) },
      rules: { ...base.rules, ...(parsed.rules || {}) }
    };
  } catch {
    return JSON.parse(JSON.stringify(window.DEFAULT_STATE));
  }
};
window.saveLocalState = function (st) {
  try { localStorage.setItem(window.STORAGE_KEY, JSON.stringify(st)); return true; } catch { return false; }
};

window.addLogEntry = function (st, entry) {
  if (!entry || entry.type === "sistema") return null;
  const item = {
    id: "log-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    at: new Date().toISOString(),
    barberIds: [], clientId: null, appointmentId: null,
    ...entry
  };
  st.logs.unshift(item);
  return item;
};

window.computeServicePrice = function (st, sid, dateStr) {
  const srv = st.services.find(s => s.id === sid);
  if (!srv) return { base: 0, final: 0, delta: 0, applied: [] };
  const base = Number(srv.price || 0); let delta = 0; const applied = [];
  const applies = (rule) => rule && rule.active !== false && (!rule.serviceIds?.length || rule.serviceIds.includes(sid));
  const amount = (rule) => rule.mode === "fixed" ? Number(rule.value || 0) : base * (Number(rule.value || 0) / 100);
  const g = st.pricing?.globalAdjustment;
  if (g?.active && applies(g)) { const d = amount(g); delta += d; applied.push({ name: "Reajuste geral", delta: d }); }
  for (const r of (st.pricing?.dateRules || [])) {
    if (!r.active || (r.startDate && dateStr < r.startDate) || (r.endDate && dateStr > r.endDate) || !applies(r)) continue;
    const d = amount(r); delta += d; applied.push({ name: r.name || "Data especial", delta: d });
  }
  const final = Math.max(0, Math.round((base + delta) * 100) / 100);
  return { base, final, delta: final - base, applied };
};

window.getBarberDayConfig = function (st, barber, dateStr) {
  const base = barber.schedule || st.rules;
  const ov = base.dayOverrides?.[dateStr];
  const src = ov || base;
  return { closed: !!src.closed, openHour: src.openHour || "09:00", closeHour: src.closeHour || "19:00", pauses: Array.isArray(src.pauses) ? src.pauses : [] };
};
window.getServiceIntervals = function (startMin, srv) {
  const s1End = startMin + Number(srv.step1 || 0);
  const out = [[startMin, s1End]];
  if (Number(srv.step2 || 0) > 0) { const s2 = s1End + Number(srv.pause || 0); out.push([s2, s2 + Number(srv.step2)]); }
  return out;
};
window.intervalsOverlap = (a, b) => a.some(([s1, e1]) => b.some(([s2, e2]) => s1 < e2 && e1 > s2));

window.getFree15MinStarts = function (st, barberId, dateStr, serviceId, extra = [], skipIdx = -1) {
  const barber = st.barbers.find(b => b.id === barberId);
  const srv = st.services.find(s => s.id === serviceId);
  if (!barber || !srv) return [];
  const now = window.getNowPartsTZ(); if (dateStr < now.date) return [];
  const cfg = window.getBarberDayConfig(st, barber, dateStr); if (cfg.closed) return [];
  const openM = window.toMin(cfg.openHour), closeM = window.toMin(cfg.closeHour);
  const busy = (cfg.pauses || []).map(p => [window.toMin(p.start), window.toMin(p.end)]);
  for (const a of st.appointments) {
    if (a.date !== dateStr || ["cancelado", "frustrado"].includes(a.status)) continue;
    for (const it of a.items) {
      if (it.barberId === barberId) {
        const s = st.services.find(x => x.id === it.serviceId);
        if (s) busy.push(...window.getServiceIntervals(window.toMin(it.start), s));
      }
    }
  }
  extra.forEach((it, i) => {
    if (i !== skipIdx && it.barberId === barberId && it.start) {
      const s = st.services.find(x => x.id === it.serviceId);
      if (s) busy.push(...window.getServiceIntervals(window.toMin(it.start), s));
    }
  });
  const out = [];
  for (let t = openM; t < closeM; t += 15) {
    if (dateStr === now.date && t < now.minutes) continue;
    const segs = window.getServiceIntervals(t, srv);
    if (segs[segs.length - 1][1] <= closeM && !window.intervalsOverlap(segs, busy)) out.push(window.fromMin(t));
  }
  return out;
};