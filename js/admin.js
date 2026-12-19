(function () {
  let state = loadLocalState();
  let activeTab = "agenda";
  let currentDay = todayISO();

  function persist(msg) { saveLocalState(state); render(); if (msg) toast(msg); }

  function renderTopbar(auth) {
    const ctrl = document.getElementById("topbarControls");
    ctrl.innerHTML = `
      <span class="badge gold">Admin</span>
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => { await window.sb.auth.signOut(); location.reload(); });
  }

  function renderTabs() {
    const tabs = [["agenda", "Agenda"], ["faturamento", "Faturamento"], ["servicos", "Serviços"], ["logs", `Registros (${state.logs.length})`]];
    const nav = document.getElementById("tabsNav");
    nav.innerHTML = tabs.map(([k, l]) => `<button class="tab-btn ${k === activeTab ? "active" : ""}" data-tab="${k}">${l}</button>`).join("");
    nav.querySelectorAll("button").forEach(b => b.onclick = () => { activeTab = b.dataset.tab; render(); });
  }

  function render() {
    renderTabs();
    const view = document.getElementById("appView");

    if (activeTab === "agenda") {
      view.innerHTML = `
        <div class="card">
          <h2>
            <span>Agenda geral</span>
            <div class="row">
              <button class="ghost" id="aPrev">Dia anterior</button>
              <input type="date" id="aDay" value="${currentDay}" />
              <button class="ghost" id="aNext">Próximo dia</button>
            </div>
          </h2>
          <div class="grid-2 admin-agenda-grid">
            ${state.barbers.map(b => {
              const list = state.appointments.filter(a => a.date === currentDay && a.items.some(i => i.barberId === b.id));
              return `<div class="item-box"><strong>${b.name}</strong><div style="margin-top:8px;">${list.length ? list.map(a => `<div class="muted tabular">${a.start}–${a.end} • ${a.clientName} (${a.status})</div>`).join("") : `<p class="muted">Sem marcações.</p>`}</div></div>`;
            }).join("")}
          </div>
        </div>
      `;
      view.querySelector("#aDay").onchange = (e) => { currentDay = e.target.value || todayISO(); render(); };
      view.querySelector("#aPrev").onclick = () => { currentDay = shiftISO(currentDay, -1); render(); };
      view.querySelector("#aNext").onclick = () => { currentDay = shiftISO(currentDay, 1); render(); };
    }

    if (activeTab === "faturamento") {
      const done = state.appointments.filter(a => a.status === "concluido");
      const proj = state.appointments.filter(a => a.status === "agendado");
      view.innerHTML = `
        <div class="card">
          <h2>Faturamento geral</h2>
          <div class="grid-3">
            <div class="kpi"><div class="label">Concluído</div><div class="value tabular">${fmtBRL(done.reduce((s, a) => s + Number(a.total || 0), 0))}</div></div>
            <div class="kpi"><div class="label">Projeção</div><div class="value tabular">${fmtBRL(proj.reduce((s, a) => s + Number(a.total || 0), 0))}</div></div>
            <div class="kpi"><div class="label">Total de serviços</div><div class="value tabular">${state.services.length}</div></div>
          </div>
        </div>
      `;
    }

    if (activeTab === "servicos") {
      view.innerHTML = `
        <div class="card">
          <h2>Serviços</h2>
          <div class="row" style="margin-bottom:12px;">
            <input id="sName" placeholder="Nome" style="flex:1;" />
            <input id="sPrice" type="number" value="50" style="width:120px;" />
            <button class="primary" id="btnAddSrv">+ Adicionar</button>
          </div>
          ${state.services.map(s => `<div class="item-box row" style="justify-content:space-between;"><span><strong>${s.name}</strong> — ${fmtBRL(s.price)}</span><button class="danger hold-btn" data-hold-ms="650" data-hold-action="delSrv" data-arg1="${s.id}"><div class="hold-fill"></div><span>Segure p/ excluir</span></button></div>`).join("")}
        </div>
      `;
      bindHoldButtons(view);
      view.querySelector("#btnAddSrv").onclick = () => {
        const name = view.querySelector("#sName").value.trim(), price = Number(view.querySelector("#sPrice").value || 0);
        if (!name) return;
        state.services.push({ id: "srv-" + Date.now(), name, price, step1: 30, pause: 0, step2: 0, incompatibleWith: [] });
        addLogEntry(state, { type: "servico", actor: "admin", message: `Admin criou serviço: ${name} (${fmtBRL(price)}).` });
        persist("Serviço adicionado.");
      };
    }

    if (activeTab === "logs") {
      const logs = state.logs.filter(l => l.type !== "sistema");
      view.innerHTML = `<div class="card"><h2>Registros globais</h2>${logs.length ? `<div class="logs-grid">${logs.map(l => `<div class="item-box"><span class="badge gold">${l.type} • ${l.actor}</span><p style="margin-top:6px;">${l.message}</p></div>`).join("")}</div>` : `<p class="muted">Sem registros.</p>`}</div>`;
    }
  }

  window.delSrv = (id) => { state.services = state.services.filter(s => s.id !== id); persist("Serviço excluído."); };

  async function boot() {
    const auth = await requireAuthRole(["admin"], () => renderLoginCard("Entrar — Admin", boot));
    if (!auth) return;
    renderTopbar(auth);
    render();
  }
  boot();
})();