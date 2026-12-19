(function () {
  let state = loadLocalState();
  let activeTab = "agenda";
  let currentDay = todayISO();
  let barber = state.barbers[0];

  function persist(msg) { saveLocalState(state); render(); if (msg) toast(msg); }

  function renderTopbar(auth) {
    const ctrl = document.getElementById("topbarControls");
    const dayCfg = getBarberDayConfig(state, barber, currentDay);
    ctrl.innerHTML = `
      <span class="badge ${dayCfg.closed ? "danger" : "ok"}">${dayCfg.closed ? "Fechado" : `${dayCfg.openHour}–${dayCfg.closeHour}`}</span>
      <span class="badge gold">${barber.name}</span>
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => { await window.sb.auth.signOut(); location.reload(); });
  }

  function renderTabs() {
    const bCount = state.logs.filter(l => l.type !== "sistema" && (l.barberIds.includes(barber.id) || l.actor === "admin")).length;
    const tabs = [
      ["agenda", "Agenda"],
      ["encaixe", "Encaixe"],
      ["faturamento", "Faturamento"],
      ["horarios", "Horários e pausas"],
      ["logs", `Registros (${bCount})`]
    ];
    const nav = document.getElementById("tabsNav");
    nav.innerHTML = tabs.map(([k, l]) => `<button class="tab-btn ${k === activeTab ? "active" : ""}" data-tab="${k}">${l}</button>`).join("");
    nav.querySelectorAll("button").forEach(b => b.onclick = () => { activeTab = b.dataset.tab; render(); });
  }

  function render() {
    renderTabs();
    const view = document.getElementById("appView");
    const dayCfg = getBarberDayConfig(state, barber, currentDay);

    if (activeTab === "agenda") {
      const list = state.appointments.filter(a => a.date === currentDay && a.items.some(i => i.barberId === barber.id));
      view.innerHTML = `
        <div class="card">
          <h2>
            <span>Agenda — ${barber.name} <span class="badge ${dayCfg.closed ? "danger" : "ok"}" style="margin-left:6px;">${dayCfg.closed ? "Fechado" : `${dayCfg.openHour}–${dayCfg.closeHour}`}</span></span>
            <div class="row">
              <button class="ghost" id="bPrev">Dia anterior</button>
              <input type="date" id="bDay" value="${currentDay}" />
              <button class="ghost" id="bNext">Próximo dia</button>
              <button class="primary" id="bNewAppt">+ Marcar cliente</button>
            </div>
          </h2>
          <div class="grid-3">
            ${list.length ? list.map(a => `
              <div class="item-box">
                <div class="row" style="justify-content:space-between;">
                  <strong class="tabular">${a.start}–${a.end} • ${a.clientName}</strong>
                  <span class="badge ${a.status === "concluido" ? "ok" : a.status === "agendado" ? "gold" : "danger"}">${a.status}</span>
                </div>
                <div class="muted tabular" style="margin:6px 0;">${fmtBRL(a.total)}</div>
                ${a.status === "agendado" ? `<div class="row"><button class="ok" onclick="bDone('${a.id}')">Concluir</button><button class="danger" onclick="bFrust('${a.id}')">Frustrar</button></div>` : ""}
              </div>
            `).join("") : `<p class="muted">Sem marcações para este dia.</p>`}
          </div>
        </div>
      `;
      view.querySelector("#bDay").onchange = (e) => { currentDay = e.target.value || todayISO(); render(); };
      view.querySelector("#bPrev").onclick = () => { currentDay = shiftISO(currentDay, -1); render(); };
      view.querySelector("#bNext").onclick = () => { currentDay = shiftISO(currentDay, 1); render(); };
      view.querySelector("#bNewAppt").onclick = () => {
        openManualBookingModal(state, {
          defaultBarberId: barber.id,
          defaultDate: currentDay,
          actor: `barbeiro:${barber.name}`,
          onSave: () => persist("Atendimento marcado.")
        });
      };
      return;
    }

    if (activeTab === "encaixe") {
      view.innerHTML = `
        <div class="card">
          <h2>Encaixe rápido</h2>
          <div class="grid-3">
            <div class="field"><label>Data</label><input type="date" id="eDate" value="${currentDay}" min="${todayISO()}" /></div>
            <div class="field"><label>Início</label><input type="time" id="eTime" value="10:00" step="900" /></div>
            <div class="field"><label>Serviço</label><select id="eSrv">${state.services.map(s => `<option value="${s.id}">${s.name}</option>`).join("")}</select></div>
          </div>
          <div class="field"><label>Cliente avulso</label><input id="eName" placeholder="Nome" /></div>
          <button class="primary" id="btnEnc">Registrar encaixe</button>
        </div>
      `;
      view.querySelector("#btnEnc").onclick = () => {
        const d = view.querySelector("#eDate").value, st = view.querySelector("#eTime").value;
        if (isPastSlotForDate(d, st)) return toast("Esse horário já passou.");
        const srv = state.services.find(s => s.id === view.querySelector("#eSrv").value);
        const name = view.querySelector("#eName").value.trim() || "Cliente avulso";
        const price = computeServicePrice(state, srv.id, d).final;
        const end = fromMin(toMin(st) + Number(srv.step1) + (Number(srv.step2) > 0 ? Number(srv.pause) + Number(srv.step2) : 0));
        state.appointments.push({ id: "appt-" + Date.now(), clientId: null, clientName: name, date: d, start: st, end, status: "agendado", total: price, items: [{ personKey: "avulso", personName: name, serviceId: srv.id, barberId: barber.id, start: st, end, price }] });
        addLogEntry(state, { type: "agendamento", actor: "barbeiro", message: `${barber.name} fez encaixe: ${name} (${d} ${st}).`, barberIds: [barber.id] });
        persist("Encaixe registrado.");
      };
      return;
    }

    if (activeTab === "faturamento") {
      renderFinanceSection(view, state, () => persist(), barber.id);
      return;
    }

    if (activeTab === "horarios") {
      renderScheduleEditor(
        view,
        state,
        barber,
        currentDay,
        (nextDay) => { currentDay = nextDay; render(); },
        (msg) => persist(msg),
        "barbeiro"
      );
      return;
    }

    if (activeTab === "logs") {
      const logs = state.logs.filter(l => l.type !== "sistema" && (l.barberIds.includes(barber.id) || l.actor === "admin"));
      view.innerHTML = `<div class="card"><h2>Registros</h2>${logs.length ? `<div class="logs-grid">${logs.map(l => `<div class="item-box"><span class="badge gold">${l.type}</span><p style="margin-top:6px;">${l.message}</p></div>`).join("")}</div>` : `<p class="muted">Sem registros.</p>`}</div>`;
    }
  }

  window.bDone = (id) => { const a = state.appointments.find(x => x.id === id); if (!a) return; a.status = "concluido"; persist("Atendimento concluído."); };
  window.bFrust = (id) => { const a = state.appointments.find(x => x.id === id); if (!a) return; a.status = "frustrado"; persist("Marcado como frustrado."); };

  async function boot() {
    const auth = await requireAuthRole(["barbeiro", "admin"], () => renderLoginCard("Entrar — Barbeiro", boot));
    if (!auth) return;
    renderTopbar(auth);
    render();
  }
  boot();
})();
