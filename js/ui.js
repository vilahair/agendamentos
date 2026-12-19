window.toast = function (msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg; el.style.display = "block";
  clearTimeout(window.toast._t);
  window.toast._t = setTimeout(() => { el.style.display = "none"; }, 3400);
};

window.openModal = function (html) {
  document.getElementById("modalBox").innerHTML = `<div class="sheet-handle"></div>${html}`;
  document.getElementById("modalBackdrop").style.display = "flex";
};
window.closeModal = function () {
  document.getElementById("modalBackdrop").style.display = "none";
};
document.getElementById("modalBackdrop")?.addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop") window.closeModal();
});

const logoImg = document.getElementById("logoImg");
if (logoImg) {
  logoImg.addEventListener("error", () => {
    if (logoImg.src !== window.FALLBACK_LOGO_SVG) logoImg.src = window.FALLBACK_LOGO_SVG;
  });
}

window.elasticToggleHTML = (id, checked, labelText) =>
  `<div class="elastic-field"><button type="button" class="elastic-btn ${checked ? "is-on" : ""}" id="${id}" aria-pressed="${checked ? "true" : "false"}"><span class="elastic-core"></span></button><span class="elastic-label" data-target="${id}">${labelText}</span></div>`;

window.bindElasticToggles = function (root) {
  const trigger = (btn) => {
    const next = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(next));
    btn.classList.toggle("is-on", next);
  };
  root.querySelectorAll(".elastic-btn").forEach(btn => { btn.onclick = () => trigger(btn); });
  root.querySelectorAll(".elastic-label").forEach(lbl => {
    lbl.onclick = () => { const btn = root.querySelector("#" + lbl.dataset.target); if (btn) trigger(btn); };
  });
};

window.bindHoldButtons = function (root = document) {
  root.querySelectorAll(".hold-btn").forEach(btn => {
    const ms = Number(btn.dataset.holdMs || 700), fill = btn.querySelector(".hold-fill");
    let timer = null, start = 0;
    const stop = () => { clearInterval(timer); timer = null; if (fill) fill.style.width = "0%"; };
    const startHold = (e) => {
      if (btn.disabled) return;
      if (e.cancelable) e.preventDefault();
      stop(); start = performance.now();
      timer = setInterval(() => {
        const pct = Math.min(100, ((performance.now() - start) / ms) * 100);
        if (fill) fill.style.width = pct + "%";
        if (pct >= 100) {
          stop();
          const fn = window[btn.dataset.holdAction];
          if (typeof fn === "function") fn(btn.dataset.arg1, btn.dataset.arg2);
        }
      }, 25);
    };
    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    btn.addEventListener("selectstart", (e) => e.preventDefault());
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, stop));
  });
};

window.syncSegmentedThumb = function (seg) {
  const active = seg?.querySelector(".seg-btn.active"), thumb = seg?.querySelector(".seg-thumb");
  if (!active || !thumb) return;
  thumb.style.width = active.offsetWidth + "px";
  thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
};

window.renderLoginCard = function (title, onSuccess) {
  const box = document.getElementById("authView");
  box.classList.remove("hidden");
  box.innerHTML = `
    <h2>${title}</h2>
    <p class="muted" style="margin-bottom:12px;">Entre com sua conta cadastrada no Supabase.</p>
    <div class="grid-2">
      <div class="field"><label>E-mail</label><input type="email" id="loginEmail" placeholder="voce@email.com" /></div>
      <div class="field"><label>Senha</label><input type="password" id="loginPass" placeholder="••••••••" /></div>
    </div>
    <div class="row">
      <button class="primary" id="btnLogin">Entrar</button>
      <button class="ghost" id="btnSignup">Criar conta</button>
    </div>
  `;
  box.querySelector("#btnLogin").onclick = async () => {
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    const { error } = await window.sb.auth.signInWithPassword({ email, password });
    if (error) return window.toast(error.message);
    box.classList.add("hidden");
    onSuccess();
  };
  box.querySelector("#btnSignup").onclick = async () => {
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    const { error } = await window.sb.auth.signUp({ email, password });
    if (error) return window.toast(error.message);
    window.toast("Conta criada! Verifique seu e-mail se a confirmação estiver ativa.");
  };
};

// ==================== FATURAMENTO COMPARTILHADO ====================
window.applyFinancePreset = function (st, preset) {
  const today = window.todayISO();
  st.filters = st.filters || {};
  st.filters.finPreset = preset;
  if (preset === "dia") { st.filters.finStart = today; st.filters.finEnd = today; }
  else if (preset === "semana") { st.filters.finStart = window.shiftISO(today, -6); st.filters.finEnd = today; }
  else if (preset === "mes") { st.filters.finStart = today.slice(0, 8) + "01"; st.filters.finEnd = today; }
  else if (preset === "ano") { st.filters.finStart = today.slice(0, 5) + "01-01"; st.filters.finEnd = today; }
  else { st.filters.finStart = ""; st.filters.finEnd = ""; }
};

window.buildFinanceRows = function (st, fixedBarberId = null) {
  const f = st.filters || {}, rows = [];
  for (const a of st.appointments) {
    if (f.finStart && a.date < f.finStart) continue;
    if (f.finEnd && a.date > f.finEnd) continue;
    if (f.finClientId && a.clientId !== f.finClientId) continue;
    for (const it of (a.items || [])) {
      if (fixedBarberId && it.barberId !== fixedBarberId) continue;
      if (!fixedBarberId && f.finBarber && it.barberId !== f.finBarber) continue;
      if (f.finService && it.serviceId !== f.finService) continue;
      const srv = st.services.find(s => s.id === it.serviceId);
      const barb = st.barbers.find(b => b.id === it.barberId);
      const price = Number(it.price != null ? it.price : window.computeServicePrice(st, it.serviceId, a.date).final);
      rows.push({
        date: a.date,
        start: it.start || a.start,
        end: it.end || a.end,
        barberName: barb ? barb.name : "—",
        clientName: a.clientName || "Avulso",
        personName: it.personName || a.clientName || "—",
        serviceName: srv ? srv.name : "Serviço",
        status: a.status,
        price
      });
    }
  }
  return rows.sort((x, y) => `${y.date}T${y.start}`.localeCompare(`${x.date}T${x.start}`));
};

window.renderFinanceSection = function (container, st, onChange, fixedBarberId = null) {
  st.filters = st.filters || { finPreset: "custom", finStart: "", finEnd: "", finClientId: "", finService: "", finBarber: "" };
  const f = st.filters;
  const rows = window.buildFinanceRows(st, fixedBarberId);
  const doneRows = rows.filter(r => r.status === "concluido");
  const projRows = rows.filter(r => r.status === "agendado");
  const doneSum = doneRows.reduce((s, r) => s + r.price, 0);
  const projSum = projRows.reduce((s, r) => s + r.price, 0);
  const avgTicket = doneRows.length ? doneSum / doneRows.length : 0;
  const presets = [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"], ["ano", "Ano"], ["custom", "Tudo"]];
  const fixedBarber = fixedBarberId ? st.barbers.find(b => b.id === fixedBarberId) : null;

  container.innerHTML = `
    <div class="card">
      <h2>
        <span>${fixedBarber ? `Faturamento — ${fixedBarber.name}` : "Faturamento geral da barbearia"}</span>
        <div class="seg-control" id="finSeg">
          <div class="seg-thumb"></div>
          ${presets.map(([k, l]) => `<button type="button" class="seg-btn ${f.finPreset === k ? "active" : ""}" data-preset="${k}">${l}</button>`).join("")}
        </div>
      </h2>
      <div class="grid-3">
        <div class="field"><label>Data inicial</label><input type="date" id="finStart" value="${f.finStart || ""}" /></div>
        <div class="field"><label>Data final</label><input type="date" id="finEnd" value="${f.finEnd || ""}" /></div>
        ${!fixedBarberId ? `<div class="field"><label>Barbeiro</label><select id="finBarber"><option value="">Todos</option>${st.barbers.map(b => `<option value="${b.id}" ${f.finBarber === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select></div>` : ""}
        <div class="field"><label>Serviço</label><select id="finService"><option value="">Todos</option>${st.services.map(s => `<option value="${s.id}" ${f.finService === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select></div>
        <div class="field" style="${fixedBarberId ? "grid-column: span 2;" : ""}"><label>Cliente</label><select id="finClientId"><option value="">Todos</option>${st.clients.map(c => `<option value="${c.id}" ${f.finClientId === c.id ? "selected" : ""}>${c.name}</option>`).join("")}</select></div>
      </div>
      <div class="grid-3" style="margin-top:6px;">
        <div class="kpi"><div class="label">Faturado (concluído)</div><div class="value tabular">${window.fmtBRL(doneSum)}</div><div class="muted tabular">${doneRows.length} serviço(s)</div></div>
        <div class="kpi"><div class="label">Projeção (agendado)</div><div class="value tabular">${window.fmtBRL(projSum)}</div><div class="muted tabular">${projRows.length} serviço(s)</div></div>
        <div class="kpi"><div class="label">Média por serviço concluído</div><div class="value tabular">${window.fmtBRL(avgTicket)}</div></div>
      </div>
      <div class="table-wrap">
        ${rows.length ? `<table><thead><tr><th>Data / Horário</th><th>Barbeiro</th><th>Cliente / Pessoa</th><th>Serviço</th><th>Status</th><th class="num">Valor</th></tr></thead><tbody>${rows.map(r => `<tr><td class="tabular"><strong>${r.date}</strong><div class="muted">${r.start}–${r.end}</div></td><td>${r.barberName}</td><td>${r.clientName}${r.personName !== r.clientName ? `<div class="muted">Para: ${r.personName}</div>` : ""}</td><td>${r.serviceName}</td><td><span class="badge ${r.status === "concluido" ? "ok" : r.status === "frustrado" || r.status === "cancelado" ? "danger" : "gold"}">${r.status}</span></td><td class="num tabular"><strong>${window.fmtBRL(r.price)}</strong></td></tr>`).join("")}</tbody></table>` : `<p class="muted" style="margin-top:12px;">Nenhum atendimento encontrado para o filtro selecionado.</p>`}
      </div>
    </div>
  `;

  const seg = container.querySelector("#finSeg");
  requestAnimationFrame(() => window.syncSegmentedThumb(seg));
  seg.querySelectorAll(".seg-btn").forEach(btn => {
    btn.onclick = () => { window.applyFinancePreset(st, btn.dataset.preset); onChange(); };
  });
  ["finStart", "finEnd", "finService", "finClientId", "finBarber"].forEach(id => {
    const el = container.querySelector("#" + id);
    if (el) el.onchange = (e) => {
      if (id === "finStart" || id === "finEnd") st.filters.finPreset = "custom";
      st.filters[id] = e.target.value;
      onChange();
    };
  });
};

// ==================== AGENDAMENTO MANUAL (BARBEIRO / ADMIN) ====================
window.openManualBookingModal = function (st, { defaultBarberId = "", defaultDate = "", actor = "admin", onSave }) {
  const minDate = window.todayISO();
  const safeDate = defaultDate && defaultDate >= minDate ? defaultDate : minDate;

  window.openModal(`
    <h2>Marcar atendimento</h2>
    <div class="field">
      <label>Cliente</label>
      <select id="manClient">
        ${st.clients.map(c => `<option value="${c.id}">${c.name}</option>`).join("")}
        <option value="__avulso__">Cliente avulso (não cadastrado)</option>
      </select>
    </div>
    <div class="field hidden" id="manAvulsoWrap">
      <label>Nome do cliente avulso</label>
      <input id="manAvulsoName" placeholder="Ex.: João Silva" />
    </div>
    <div class="field">
      <label>Barbeiro</label>
      <select id="manBarber">
        ${st.barbers.map(b => `<option value="${b.id}" ${b.id === defaultBarberId ? "selected" : ""}>${b.name}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label>Serviço</label>
      <select id="manService">
        ${st.services.map(s => `<option value="${s.id}">${s.name} — ${window.fmtBRL(window.computeServicePrice(st, s.id, safeDate).final)}</option>`).join("")}
      </select>
    </div>
    <div class="grid-2">
      <div class="field"><label>Data</label><input type="date" id="manDate" value="${safeDate}" min="${minDate}" /></div>
      <div class="field"><label>Início</label><input type="time" id="manStart" value="11:00" step="900" /></div>
    </div>
    <div class="row">
      <button class="primary" id="saveManualBtn">Salvar agendamento</button>
      <button class="ghost" onclick="closeModal()">Cancelar</button>
    </div>
  `);

  const cliSel = document.getElementById("manClient");
  const avulsoWrap = document.getElementById("manAvulsoWrap");
  cliSel.onchange = () => avulsoWrap.classList.toggle("hidden", cliSel.value !== "__avulso__");

  document.getElementById("saveManualBtn").onclick = () => {
    const cliVal = cliSel.value;
    const isAvulso = cliVal === "__avulso__";
    const cli = isAvulso ? null : st.clients.find(c => c.id === cliVal);
    const clientName = isAvulso ? (document.getElementById("manAvulsoName").value.trim() || "Cliente avulso") : cli.name;
    const barb = st.barbers.find(b => b.id === document.getElementById("manBarber").value);
    const srv = st.services.find(s => s.id === document.getElementById("manService").value);
    const d = document.getElementById("manDate").value;
    const time = document.getElementById("manStart").value;

    if (!d || !time) return window.toast("Informe data e horário.");
    if (window.isPastSlotForDate(d, time)) return window.toast("Esse horário já passou.");

    const price = window.computeServicePrice(st, srv.id, d).final;
    const end = window.fromMin(window.toMin(time) + Number(srv.step1 || 0) + (Number(srv.step2 || 0) > 0 ? Number(srv.pause || 0) + Number(srv.step2) : 0));

    const appt = {
      id: "appt-" + Date.now(),
      clientId: cli ? cli.id : null,
      clientName,
      whatsapp: cli ? (cli.whatsapp || "") : "",
      date: d,
      start: time,
      end,
      status: "agendado",
      total: price,
      createdBy: actor,
      items: [{ personKey: cli ? "owner" : "avulso", personName: clientName, serviceId: srv.id, barberId: barb.id, start: time, end, price }]
    };

    st.appointments.push(appt);
    window.addLogEntry(st, {
      type: "agendamento",
      actor: actor === "admin" ? "admin" : "barbeiro",
      message: `${actor === "admin" ? "Admin" : barb.name} marcou ${clientName} (${srv.name} ${window.fmtBRL(price)}) em ${d} ${time}–${end} com ${barb.name}.`,
      barberIds: [barb.id],
      clientId: cli ? cli.id : null,
      appointmentId: appt.id
    });

    window.closeModal();
    if (typeof onSave === "function") onSave();
  };
};
