(function () {
  let state = loadLocalState();
  let activeTab = "agendar";
  let client = null;
  let currentAuth = null;
  let draft = { date: todayISO(), items: [] };

  function normalizeDependents(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((d) => d && (d.id || d.name))
      .map((d, idx) => ({
        id: String(d.id || `dep-${idx + 1}`),
        name: String(d.name || "").trim(),
      }))
      .filter((d) => d.name.length > 0);
  }

  function resolveClient(auth) {
    const id = auth?.user?.id || "cli-local";
    const name =
      (auth?.profile?.full_name || "").trim() ||
      auth?.user?.email ||
      "Cliente";
    const whatsapp = (auth?.profile?.whatsapp || "").trim();
    const dependents = normalizeDependents(auth?.profile?.dependents);

    client = {
      id,
      name,
      email: auth?.user?.email || "",
      whatsapp,
      dependents,
    };

    if (state.services.length && state.barbers.length) {
      draft.items = [
        {
          personKey: "owner",
          personName: client.name,
          serviceId: state.services[0].id,
          barberId: state.barbers[0].id,
          start: "",
        },
      ];
    }
  }

  async function saveProfileToSupabase(msg) {
    if (currentAuth?.mode === "supabase" && window.sb && client) {
      const payload = {
        full_name: client.name,
        whatsapp: client.whatsapp || "",
        dependents: normalizeDependents(client.dependents),
      };

      const { data, error } = await window.sb
        .from("profiles")
        .update(payload)
        .eq("id", client.id)
        .select("full_name, whatsapp, dependents")
        .single();

      if (error) {
        toast("Erro ao salvar cadastro no Supabase: " + error.message);
        return;
      }

      if (data) {
        client.name = (data.full_name || "").trim() || client.name;
        client.whatsapp = (data.whatsapp || "").trim();
        client.dependents = normalizeDependents(data.dependents);
        currentAuth.profile = {
          ...(currentAuth.profile || {}),
          ...data,
        };
      }
    }

    persist(msg);
  }

  function persist(msg) {
    saveLocalState(state);
    render();
    if (msg) toast(msg);
  }

  function renderTopbar(auth) {
    const ctrl = document.getElementById("topbarControls");
    ctrl.innerHTML = `
      <span class="badge gold">${client?.name || "Cliente"}</span>
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => {
      await window.sb.auth.signOut();
      location.reload();
    });
  }

  function renderTabs() {
    const cCount = client
      ? state.logs.filter(
          (l) => l.clientId === client.id && l.type !== "sistema",
        ).length
      : 0;
    const tabs = [
      ["agendar", "Agendar"],
      ["meus", "Meus horários"],
      ["perfil", "Meu cadastro"],
      ["logs", `Avisos (${cCount})`],
    ];
    const nav = document.getElementById("tabsNav");
    nav.innerHTML = tabs
      .map(
        ([k, l]) =>
          `<button class="tab-btn ${k === activeTab ? "active" : ""}" data-tab="${k}">${l}</button>`,
      )
      .join("");
    nav.querySelectorAll("button").forEach(
      (b) =>
        (b.onclick = () => {
          activeTab = b.dataset.tab;
          render();
        }),
    );
  }

  function render() {
    renderTabs();
    const view = document.getElementById("appView");
    const minDate = todayISO();

    if (activeTab === "agendar") {
      if (!state.barbers.length || !state.services.length) {
        view.innerHTML = `<div class="card"><h2>Agendamento indisponível</h2><p class="muted">Ainda não há barbeiros ou serviços cadastrados.</p></div>`;
        return;
      }

      const activeFuture = state.appointments.find(
        (a) => a.clientId === client.id && a.status === "agendado",
      );
      draft.items.forEach((it, idx) => {
        if (it.personKey === "owner") it.personName = client.name;
        const free = getFree15MinStarts(
          state,
          it.barberId,
          draft.date,
          it.serviceId,
          draft.items,
          idx,
        );
        if (!free.includes(it.start)) it.start = free[0] || "";
      });
      const placed = draft.items.map((it) => {
        const srv = state.services.find((s) => s.id === it.serviceId);
        const dur = srv
          ? Number(srv.step1) + Number(srv.pause) + Number(srv.step2)
          : 0;
        const end = it.start ? fromMin(toMin(it.start) + dur) : "";
        const price = computeServicePrice(state, it.serviceId, draft.date).final;
        return { ...it, end, price };
      });
      const total = placed.reduce((s, p) => s + p.price, 0);
      const minStart = placed.map((p) => p.start).filter(Boolean).sort()[0] || "--:--";
      const maxEnd = placed.map((p) => p.end).filter(Boolean).sort().slice(-1)[0] || "--:--";

      view.innerHTML = `
        ${activeFuture ? `<div class="card" style="border-color:var(--accent);"><h2>Você já tem um horário ativo</h2><p class="muted">${activeFuture.date} • ${activeFuture.start}–${activeFuture.end}</p></div>` : ""}
        <div class="booking-grid">
          <div class="card">
            <h2>
              <span>1. Pessoas, serviços e horários</span>
              <div class="row">
                <button type="button" class="ghost" id="btnPrevDraftDate" ${draft.date <= minDate ? "disabled" : ""}>Dia anterior</button>
                <input type="date" id="draftDate" value="${draft.date}" min="${minDate}" />
                <button type="button" class="ghost" id="btnNextDraftDate">Próximo dia</button>
              </div>
            </h2>
            <div class="row" style="margin-bottom:10px;">
              <button id="btnAddService">+ Adicionar serviço</button>
              <button id="btnAddDep">+ Adicionar dependente</button>
            </div>
            ${draft.items
              .map((it, idx) => {
                const free = getFree15MinStarts(
                  state,
                  it.barberId,
                  draft.date,
                  it.serviceId,
                  draft.items,
                  idx,
                );
                const price = computeServicePrice(
                  state,
                  it.serviceId,
                  draft.date,
                ).final;
                const personOpts = [
                  `<option value="owner|${client.name}" ${it.personKey === "owner" ? "selected" : ""}>${client.name} (Titular)</option>`,
                  ...(client.dependents || []).map(
                    (d) =>
                      `<option value="${d.id}|${d.name}" ${it.personKey === d.id ? "selected" : ""}>${d.name}</option>`,
                  ),
                ].join("");
                return `
                <div class="item-box">
                  <div class="row" style="justify-content:space-between; margin-bottom:6px;">
                    <select class="d-person" data-idx="${idx}">${personOpts}</select>
                    ${draft.items.length > 1 ? `<button class="danger d-rem" data-idx="${idx}">Remover</button>` : ""}
                  </div>
                  <div class="row" style="margin-bottom:8px;">
                    <select class="d-srv" data-idx="${idx}" style="flex:1;">${state.services.map((s) => `<option value="${s.id}" ${it.serviceId === s.id ? "selected" : ""}>${s.name} — ${fmtBRL(computeServicePrice(state, s.id, draft.date).final)}</option>`).join("")}</select>
                    <select class="d-barb" data-idx="${idx}">${state.barbers.map((b) => `<option value="${b.id}" ${it.barberId === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select>
                  </div>
                  <div class="muted tabular" style="margin-bottom:6px;">Valor: <strong>${fmtBRL(price)}</strong></div>
                  <div class="slots">${free.length ? free.map((t) => `<button class="slot tabular ${it.start === t ? "selected" : ""}" data-idx="${idx}" data-time="${t}">${t}</button>`).join("") : `<span class="muted">Sem horários livres.</span>`}</div>
                </div>
              `;
              })
              .join("")}
          </div>
          <div class="card sticky-col">
            <h2>2. Resumo</h2>
            <div class="kpi" style="margin-bottom:12px;">
              <div class="label">Total previsto</div>
              <div class="value tabular">${fmtBRL(total)}</div>
              <div class="muted tabular">${minStart} até ${maxEnd} em ${draft.date}</div>
            </div>
            <button class="primary" style="width:100%;" id="btnConfirm" ${activeFuture || placed.some((p) => !p.start) ? "disabled" : ""}>Confirmar agendamento</button>
          </div>
        </div>
      `;

      view.querySelector("#draftDate").onchange = (e) => {
        draft.date =
          e.target.value < minDate ? minDate : e.target.value || minDate;
        render();
      };
      view.querySelector("#btnPrevDraftDate").onclick = () => {
        const p = shiftISO(draft.date, -1);
        draft.date = p < minDate ? minDate : p;
        render();
      };
      view.querySelector("#btnNextDraftDate").onclick = () => {
        draft.date = shiftISO(draft.date, 1);
        render();
      };
      view.querySelector("#btnAddService").onclick = () => {
        draft.items.push({
          personKey: "owner",
          personName: client.name,
          serviceId: state.services[0].id,
          barberId: state.barbers[0].id,
          start: "",
        });
        render();
      };
      view.querySelector("#btnAddDep").onclick = () => {
        const dep = (client.dependents || [])[0];
        if (!dep) {
          activeTab = "perfil";
          render();
          return toast("Cadastre um dependente em Meu cadastro.");
        }
        draft.items.push({
          personKey: dep.id,
          personName: dep.name,
          serviceId: state.services[0].id,
          barberId: state.barbers[0].id,
          start: "",
        });
        render();
      };
      view.querySelectorAll(".d-rem").forEach((b) => {
        b.onclick = () => {
          draft.items.splice(Number(b.dataset.idx), 1);
          render();
        };
      });
      view.querySelectorAll(".d-person").forEach((s) => {
        s.onchange = () => {
          const [k, n] = s.value.split("|");
          draft.items[s.dataset.idx].personKey = k;
          draft.items[s.dataset.idx].personName = n;
          render();
        };
      });
      view.querySelectorAll(".d-srv").forEach((s) => {
        s.onchange = () => {
          draft.items[s.dataset.idx].serviceId = s.value;
          render();
        };
      });
      view.querySelectorAll(".d-barb").forEach((s) => {
        s.onchange = () => {
          draft.items[s.dataset.idx].barberId = s.value;
          render();
        };
      });
      view.querySelectorAll(".slot").forEach((b) => {
        b.onclick = () => {
          draft.items[b.dataset.idx].start = b.dataset.time;
          render();
        };
      });
      view.querySelector("#btnConfirm")?.addEventListener("click", async () => {
        const appt = {
          id: "appt-" + Date.now(),
          clientId: client.id,
          clientName: client.name,
          whatsapp: client.whatsapp || "",
          date: draft.date,
          start: minStart,
          end: maxEnd,
          status: "agendado",
          total,
          items: placed,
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
          });
          if (error) return toast("Erro ao salvar no Supabase: " + error.message);
        }
        state.appointments.push(appt);
        addLogEntry(state, {
          type: "agendamento",
          actor: "cliente",
          message: `${client.name} marcou ${appt.date} ${minStart}–${maxEnd} (${fmtBRL(total)}).`,
          barberIds: [...new Set(placed.map((i) => i.barberId))],
          clientId: client.id,
          appointmentId: appt.id,
        });
        activeTab = "meus";
        persist("Agendamento confirmado.");
      });
    }

    if (activeTab === "meus") {
      const mine = state.appointments.filter((a) => a.clientId === client.id);
      const box = (list, empty, canDel) =>
        list.length
          ? list
              .map((a) => {
                const okCancel =
                  canDel &&
                  hoursUntilAppointment(a.date, a.start) >=
                    state.rules.cancelMinHours;
                return `<div class="item-box"><div class="row" style="justify-content:space-between;"><strong class="tabular">${a.date} • ${a.start}–${a.end} • ${fmtBRL(a.total)}</strong><span class="badge ${a.status === "concluido" ? "ok" : a.status === "agendado" ? "gold" : "danger"}">${a.status}</span></div>${canDel ? `<div class="row" style="margin-top:8px;"><button class="danger hold-btn" data-hold-ms="700" data-hold-action="cancelAppt" data-arg1="${a.id}" ${okCancel ? "" : "disabled"}><div class="hold-fill"></div><span>${okCancel ? "Segure para cancelar" : `Até ${state.rules.cancelMinHours}h antes`}</span></button></div>` : ""}</div>`;
              })
              .join("")
          : `<p class="muted">${empty}</p>`;
      view.innerHTML = `<div class="grid-3"><div class="card"><h2>Futuros</h2>${box(mine.filter((a) => a.status === "agendado"), "Sem agendamentos.", true)}</div><div class="card"><h2>Concluídos</h2>${box(mine.filter((a) => a.status === "concluido"), "Sem concluídos.", false)}</div><div class="card"><h2>Cancelados / Frustrados</h2>${box(mine.filter((a) => ["cancelado", "frustrado"].includes(a.status)), "Sem registros.", false)}</div></div>`;
      bindHoldButtons(view);
    }

    if (activeTab === "perfil") {
      client.dependents = normalizeDependents(client.dependents);
      view.innerHTML = `
        <div class="grid-2">
          <div class="card">
            <h2>Meu cadastro</h2>
            <div class="field"><label>Nome</label><input id="pfName" value="${client.name}" /></div>
            <div class="field"><label>WhatsApp</label><input id="pfWhats" value="${client.whatsapp || ""}" /></div>
            <button class="primary" id="savePf">Salvar</button>
          </div>
          <div class="card">
            <h2>Dependentes</h2>
            <div class="row" style="margin-bottom:10px;"><input id="newDep" placeholder="Nome" style="flex:1;" /><button class="primary" id="addDep">+ Adicionar</button></div>
            ${client.dependents.map((d) => `<div class="item-box row" style="justify-content:space-between;"><span>${d.name}</span><button class="danger hold-btn" data-hold-ms="650" data-hold-action="remDep" data-arg1="${d.id}"><div class="hold-fill"></div><span>Segure p/ remover</span></button></div>`).join("") || `<p class="muted">Nenhum dependente.</p>`}
          </div>
        </div>
      `;
      bindHoldButtons(view);
      view.querySelector("#savePf").onclick = async () => {
        client.name = view.querySelector("#pfName").value.trim() || client.name;
        client.whatsapp = view.querySelector("#pfWhats").value.trim();
        renderTopbar(currentAuth);
        await saveProfileToSupabase("Cadastro atualizado.");
      };
      view.querySelector("#addDep").onclick = async () => {
        const n = view.querySelector("#newDep").value.trim();
        if (!n) return;
        client.dependents.push({ id: "dep-" + Date.now(), name: n });
        await saveProfileToSupabase("Dependente adicionado.");
      };
    }

    if (activeTab === "logs") {
      const logs = state.logs.filter(
        (l) => l.clientId === client.id && l.type !== "sistema",
      );
      view.innerHTML = `<div class="card"><h2>Avisos</h2>${logs.length ? `<div class="logs-grid">${logs.map((l) => `<div class="item-box"><span class="badge gold">${l.type}</span><p style="margin-top:6px;">${l.message}</p></div>`).join("")}</div>` : `<p class="muted">Sem avisos.</p>`}</div>`;
    }
  }

  window.cancelAppt = async (id) => {
    const a = state.appointments.find((x) => x.id === id);
    if (!a) return;
    a.status = "cancelado";
    if (window.sb)
      await window.sb
        .from("appointments")
        .update({ status: "cancelado" })
        .eq("id", id);
    addLogEntry(state, {
      type: "cancelamento",
      actor: "cliente",
      message: `${client.name} cancelou ${a.date} ${a.start}.`,
      clientId: client.id,
      appointmentId: a.id,
    });
    persist("Horário cancelado.");
  };

  window.remDep = async (id) => {
    client.dependents = (client.dependents || []).filter((d) => d.id !== id);
    draft.items = draft.items.filter((it) => it.personKey !== id);
    await saveProfileToSupabase("Dependente removido.");
  };

  async function boot() {
    const auth = await requireAuthRole(
      ["cliente", "barbeiro", "admin"],
      () => renderLoginCard("Entrar — VilaHair", boot),
    );
    if (!auth) return;

    // Redirecionamento automático conforme o cargo (role) em public.profiles
    if (auth.profile?.role === "barbeiro") {
      window.location.href = "../barbeiro/";
      return;
    }
    if (auth.profile?.role === "admin") {
      window.location.href = "../admin/";
      return;
    }

    currentAuth = auth;
    await window.syncFromSupabase(state, auth);
    resolveClient(auth);
    renderTopbar(auth);
    render();
  }
  boot();
})();
