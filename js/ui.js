window.toast = function (msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(window.toast._t);
  window.toast._t = setTimeout(() => {
    el.style.display = "none";
  }, 3400);
};

window.openModal = function (html) {
  document.getElementById("modalBox").innerHTML =
    `<div class="sheet-handle"></div>${html}`;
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
    if (logoImg.src !== window.FALLBACK_LOGO_SVG)
      logoImg.src = window.FALLBACK_LOGO_SVG;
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
    const ms = Number(btn.dataset.holdMs || 700),
      fill = btn.querySelector(".hold-fill");
    let timer = null,
      start = 0;
    const stop = () => {
      clearInterval(timer);
      timer = null;
      if (fill) fill.style.width = "0%";
    };
    const startHold = (e) => {
      if (btn.disabled) return;
      if (e.cancelable) e.preventDefault();
      stop();
      start = performance.now();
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
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
      btn.addEventListener(ev, stop),
    );
  });
};

window.syncSegmentedThumb = function (seg) {
  const active = seg?.querySelector(".seg-btn.active"),
    thumb = seg?.querySelector(".seg-thumb");
  if (!active || !thumb) return;
  thumb.style.width = active.offsetWidth + "px";
  thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
};

window.renderLoginCard = function (title, onSuccess) {
  const box = document.getElementById("authView");
  box.classList.remove("hidden");
  box.innerHTML = `
    <h2>${title}</h2>
    <p class="muted" id="loginHint" style="margin-bottom:12px;">Entre com seu e-mail e senha.</p>
    <div class="grid-2">
      <div class="field signup-only hidden"><label>Nome completo</label><input type="text" id="signName" placeholder="Seu nome" autocomplete="name" /></div>
      <div class="field signup-only hidden"><label>WhatsApp (com DDD)</label><input type="tel" id="signWhats" placeholder="(11) 99999-9999" autocomplete="tel" /></div>
      <div class='field signup-only hidden'><label>Data de nascimento</label><input type='date' id='signBirth' /></div>
      <div class="field"><label>E-mail</label><input type="email" id="loginEmail" placeholder="voce@email.com" autocomplete="email" /></div>
      <div class="field"><label>Senha</label><input type="password" id="loginPass" placeholder="••••••••" /></div>
    </div>
    <div class="row">
      <button class="primary" id="btnLogin">Entrar</button>
      <button class="ghost" id="btnSignup">Criar conta</button>
    </div>
  `;

  let mode = "login";
  const btnLogin = box.querySelector("#btnLogin");
  const btnSignup = box.querySelector("#btnSignup");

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
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    if (!email || !password) return window.toast("Informe e-mail e senha.");
    const { error } = await window.sb.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      const msg = /email not confirmed/i.test(error.message)
        ? "Confirme seu e-mail antes de entrar. Veja a caixa de entrada e o spam."
        : error.message;
      return window.toast(msg);
    }
    box.classList.add("hidden");
    onSuccess();
  };

  btnSignup.onclick = async () => {
    if (mode === "login") return setMode("signup");

    const name = box.querySelector("#signName").value.trim();
    const digits = box.querySelector("#signWhats").value.replace(/\D/g, "");
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;

    if (name.length < 3) return window.toast("Informe seu nome completo.");
    if (digits.length < 10 || digits.length > 13)
      return window.toast("Informe um WhatsApp válido, com DDD.");
    const birth = box.querySelector("#signBirth").value;
    if (!birth || birth > window.todayISO() || birth < "1900-01-01")
      return window.toast("Informe sua data de nascimento.");
    if (!email) return window.toast("Informe seu e-mail.");
    if (password.length < 6)
      return window.toast("A senha precisa ter no mínimo 6 caracteres.");

    const whatsapp = "+" + (digits.length <= 11 ? "55" + digits : digits);

    // Raiz do site (sem /admin/ ou /barbeiro/), para o link do e-mail abrir certo
    const root =
      window.location.origin +
      window.location.pathname
        .replace(/(admin|barbeiro)\/(index\.html)?$/, "")
        .replace(/index\.html$/, "");

    const { data, error } = await window.sb.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name, whatsapp, birth_date: birth },
        emailRedirectTo: root,
      },
    });
    if (error) return window.toast(error.message);

    // E-mail já cadastrado (o Supabase devolve usuário sem identidades)
    if (
      data?.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    )
      return window.toast("Este e-mail já tem cadastro. Use o botão Entrar.");

    // Se veio sessão, a confirmação de e-mail está desligada no Supabase
    if (data?.session) {
      await window.sb.auth.signOut();
      return window.toast(
        "Confirmação de e-mail DESATIVADA no Supabase. Ative em Authentication > Sign In / Providers > Email.",
      );
    }

    window.toast(
      "Conta criada! Enviamos um link de confirmação para o seu e-mail.",
    );
    setMode("login");
  };
};

window.forcePasswordChange = function () {
  return new Promise((resolve) => {
    const box = document.getElementById("authView");
    box.classList.remove("hidden");
    box.innerHTML = `
      <h2>Crie sua nova senha</h2>
      <p class='muted' style='margin-bottom:12px;'>Este é o seu primeiro acesso. Por segurança, escolha uma senha nova para continuar.</p>
      <div class='grid-2'>
        <div class='field'><label>Nova senha</label><input type='password' id='newPass1' placeholder='Mínimo 8 caracteres' autocomplete='new-password' /></div>
        <div class='field'><label>Repita a nova senha</label><input type='password' id='newPass2' autocomplete='new-password' /></div>
      </div>
      <div class='row'>
        <button class='primary' id='btnNewPass'>Salvar nova senha</button>
        <button class='ghost' id='btnNewPassOut'>Sair</button>
      </div>
    `;

    box.querySelector("#btnNewPassOut").onclick = async () => {
      await window.sb.auth.signOut();
      location.reload();
    };

    box.querySelector("#btnNewPass").onclick = async () => {
      const p1 = box.querySelector("#newPass1").value;
      const p2 = box.querySelector("#newPass2").value;
      if (p1.length < 8)
        return window.toast("A senha precisa ter no mínimo 8 caracteres.");
      if (p1 !== p2) return window.toast("As senhas não são iguais.");

      const { error } = await window.sb.auth.updateUser({ password: p1 });
      if (error) {
        const msg = /different from the old/i.test(error.message)
          ? "A nova senha precisa ser diferente da senha padrão."
          : error.message;
        return window.toast(msg);
      }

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

// ==================== FATURAMENTO COMPARTILHADO ====================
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
      const srv = st.services.find((s) => s.id === it.serviceId);
      const barb = st.barbers.find((b) => b.id === it.barberId);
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
  st.filters = st.filters || {
    finPreset: "custom",
    finStart: "",
    finEnd: "",
    finClientId: "",
    finService: "",
    finBarber: "",
  };
  const f = st.filters;
  const rows = window.buildFinanceRows(st, fixedBarberId);
  const doneRows = rows.filter((r) => r.status === "concluido");
  const projRows = rows.filter((r) => r.status === "agendado");
  const doneSum = doneRows.reduce((s, r) => s + r.price, 0);
  const projSum = projRows.reduce((s, r) => s + r.price, 0);
  const avgTicket = doneRows.length ? doneSum / doneRows.length : 0;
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
        <div class="seg-control" id="finSeg">
          <div class="seg-thumb"></div>
          ${presets.map(([k, l]) => `<button type="button" class="seg-btn ${f.finPreset === k ? "active" : ""}" data-preset="${k}">${l}</button>`).join("")}
        </div>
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
      <div class="table-wrap">
        ${rows.length ? `<table><thead><tr><th>Data / Horário</th><th>Barbeiro</th><th>Cliente / Pessoa</th><th>Serviço</th><th>Status</th><th>Pagamento</th><th class='num'>Valor</th></tr></thead><tbody>${rows.map((r) => `<tr><td class='tabular'><strong>${r.date}</strong><div class='muted'>${r.start}–${r.end}</div></td><td>${r.barberName}</td><td>${r.clientName}${r.personName !== r.clientName ? `<div class='muted'>Para: ${r.personName}${window.vhDeletedTag(st, r.personKey)}</div>` : ""}</td><td>${r.serviceName}</td><td><span class='badge ${r.status === "concluido" ? "ok" : r.status === "frustrado" || r.status === "cancelado" ? "danger" : "gold"}'>${r.status}</span></td><td>${r.status === "concluido" ? window.vhPayLabel(r.payment) : "—"}</td><td class='num tabular'><strong>${window.fmtBRL(r.price)}</strong></td></tr>`).join("")}</tbody></table>` : `<p class='muted' style='margin-top:12px;'>Nenhum atendimento encontrado para o filtro selecionado.</p>`}
      </div>
    </div>
  `;

  const seg = container.querySelector("#finSeg");
  requestAnimationFrame(() => window.syncSegmentedThumb(seg));
  seg.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.onclick = () => {
      window.applyFinancePreset(st, btn.dataset.preset);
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

// ==================== AGENDAMENTO MANUAL ====================
window.openManualBookingModal = function (
  st,
  { defaultBarberId = "", defaultDate = "", actor = "admin", onSave },
) {
  if (!st.barbers.length) return window.toast("Cadastre ao menos um barbeiro.");
  if (!st.services.length) return window.toast("Cadastre ao menos um serviço.");

  const minDate = window.todayISO();
  const safeDate =
    defaultDate && defaultDate >= minDate ? defaultDate : minDate;

  window.openModal(`
    <h2>Marcar atendimento</h2>
    <div class="field">
      <label>Cliente</label>
      <select id="manClient">
        ${st.clients.map((c) => `<option value="${c.id}">${c.name}</option>`).join("")}
        <option value="__avulso__">Cliente avulso (não cadastrado)</option>
      </select>
    </div>
    <div class="field ${st.clients.length ? "hidden" : ""}" id="manAvulsoWrap">
      <label>Nome do cliente avulso</label>
      <input id="manAvulsoName" placeholder="Ex.: João Silva" />
    </div>
    <div class="field">
      <label>Barbeiro</label>
      <select id="manBarber">
        ${st.barbers.map((b) => `<option value="${b.id}" ${b.id === defaultBarberId ? "selected" : ""}>${b.name}</option>`).join("")}
      </select>
    </div>
    <div class='field'>
      <label>Serviço</label>
      <select id='manService'></select>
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
  cliSel.onchange = () =>
    avulsoWrap.classList.toggle("hidden", cliSel.value !== "__avulso__");
  const barbSel = document.getElementById("manBarber");
  const srvSel = document.getElementById("manService");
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
    const cliVal = cliSel.value;
    const isAvulso = cliVal === "__avulso__";
    const cli = isAvulso ? null : st.clients.find((c) => c.id === cliVal);
    const clientName = isAvulso
      ? document.getElementById("manAvulsoName").value.trim() ||
        "Cliente avulso"
      : cli?.name || "Cliente";
    const barb = st.barbers.find(
      (b) => b.id === document.getElementById("manBarber").value,
    );
    const srv = st.services.find(
      (s) => s.id === document.getElementById("manService").value,
    );
    if (!srv) return window.toast("Este barbeiro não tem serviços ativos.");
    const d = document.getElementById("manDate").value;
    const time = document.getElementById("manStart").value;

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
        client_id: appt.clientId,
        client_name: appt.clientName,
        whatsapp: appt.whatsapp,
        date: appt.date,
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

// ==================== EDITOR DE HORÁRIOS (POR DIA DA SEMANA + PONTUAL) ====================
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
  const sch = window.ensureBarberSchedule(st, barber);
  const safeDate = ovDate || window.todayISO();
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
        <div class="row" style="margin-bottom:12px; flex-wrap:wrap;">
          ${window.WEEKDAY_KEYS.map(
            (k) => `
            <button type="button" class="tab-btn ${k === activeWeekdayKey ? "active" : ""}" data-wk-pick="${k}">
              ${window.WEEKDAY_LABELS[k].slice(0, 3)}${sch.weekly[k]?.closed ? " (Folga)" : ""}
            </button>
          `,
          ).join("")}
        </div>
        ${window.elasticToggleHTML("wkClosedBtn", !!wk.closed, `Folga / fechado toda ${window.WEEKDAY_LABELS[activeWeekdayKey]}`)}
        <div class="field"><label>Início (${window.WEEKDAY_LABELS[activeWeekdayKey]})</label><input type="time" id="wkOpen" value="${wk.openHour}" step="900" /></div>
        <div class="field"><label>Fim (${window.WEEKDAY_LABELS[activeWeekdayKey]})</label><input type="time" id="wkClose" value="${wk.closeHour}" step="900" /></div>
        <h3>Pausas desta ${window.WEEKDAY_LABELS[activeWeekdayKey]}</h3>
        ${(wk.pauses || [])
          .map(
            (p, i) => `
          <div class="row" style="margin-bottom:8px;">
            <span class="badge tabular">${p.start}–${p.end}</span>
            <button type="button" class="danger" data-rem-wk="${i}">Remover</button>
          </div>
        `,
          )
          .join("")}
        <div class="row" style="margin-bottom:12px;">
          <input type="time" id="wkPStart" value="13:00" step="900" />
          <input type="time" id="wkPEnd" value="14:00" step="900" />
          <button type="button" id="addWkPauseBtn">+ Pausa</button>
        </div>
        <button type="button" class="primary" id="saveWkBtn">Salvar ${window.WEEKDAY_LABELS[activeWeekdayKey]}</button>
      </div>

      <div class="card">
        <h2>Ajuste pontual por data</h2>
        <div class="field"><label>Dia</label><input type="date" id="ovDateInput" value="${safeDate}" /></div>
        ${window.elasticToggleHTML("ovClosedBtn", !!ov.closed, "Fechar este dia específico")}
        <div class="field"><label>Início</label><input type="time" id="ovOpen" value="${ov.openHour}" step="900" /></div>
        <div class="field"><label>Fim</label><input type="time" id="ovClose" value="${ov.closeHour}" step="900" /></div>
        <h3>Pausas deste dia</h3>
        ${(ov.pauses || [])
          .map(
            (p, i) => `
          <div class="row" style="margin-bottom:8px;">
            <span class="badge tabular">${p.start}–${p.end}</span>
            <button type="button" class="danger" data-rem-ov="${i}">Remover</button>
          </div>
        `,
          )
          .join("")}
        <div class="row" style="margin-bottom:12px;">
          <input type="time" id="ovPStart" value="15:00" step="900" />
          <input type="time" id="ovPEnd" value="15:30" step="900" />
          <button type="button" id="addOvPauseBtn">+ Pausa</button>
        </div>
        <button type="button" class="primary" id="saveOvBtn">Salvar dia</button>
      </div>
    </div>
  `;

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
    if (!sch.dayOverrides[safeDate]) {
      sch.dayOverrides[safeDate] = {
        closed: false,
        openHour: wk.openHour || sch.openHour,
        closeHour: wk.closeHour || sch.closeHour,
        pauses: [],
      };
    }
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
