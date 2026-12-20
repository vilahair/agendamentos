(function () {
  let state = loadLocalState();
  let activeTab = "agenda";
  let currentDay = todayISO();
  let selectedBarberId = state.barbers[0]?.id || "";
  let currentAuth = null;

  function persist(msg) {
    saveLocalState(state);
    render();
    if (msg) toast(msg);
  }

  async function savePricingToSupabase() {
    if (currentAuth?.mode !== "supabase" || !window.sb) return;
    await window.sb.from("pricing_state").upsert({
      id: "default",
      state: state.pricing,
    });
  }

  async function saveBarberScheduleToSupabase(barber) {
    if (currentAuth?.mode !== "supabase" || !window.sb || !barber) return;
    const schedule = window.normalizeSchedule(barber.schedule, state.rules);
    barber.schedule = schedule;
    const { error } = await window.sb
      .from("barbers")
      .update({ schedule })
      .eq("id", barber.id);
    if (error) toast("Erro ao salvar horário no Supabase: " + error.message);
  }

  function renderTopbar(auth) {
    const ctrl = document.getElementById("topbarControls");
    ctrl.innerHTML = `
      <span class="badge gold">Admin</span>
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => {
      await window.sb.auth.signOut();
      location.reload();
    });
  }

  function renderTabs() {
    const tabs = [
      ["agenda", "Agenda"],
      ["faturamento", "Faturamento"],
      ["servicos", "Serviços e reajustes"],
      ["equipe", "Equipe e horários"],
      ["agendar_admin", "Marcar atendimento"],
      ["usuarios", "Usuários"],
      ["logs", `Registros (${state.logs.length})`],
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

    if (activeTab === "agenda") {
      view.innerHTML = `
        <div class="card">
          <h2>
            <span>Agenda dos barbeiros</span>
            <div class="row">
              <button class="ghost" id="aPrev">Dia anterior</button>
              <input type="date" id="aDay" value="${currentDay}" />
              <button class="ghost" id="aNext">Próximo dia</button>
              <button class="primary" id="aNewAppt">+ Marcar atendimento</button>
            </div>
          </h2>
          ${
            state.barbers.length
              ? `<div class="grid-2 admin-agenda-grid">
            ${state.barbers
              .map((b) => {
                const cfg = getBarberDayConfig(state, b, currentDay);
                const list = state.appointments.filter(
                  (a) =>
                    a.date === currentDay &&
                    a.items.some((i) => i.barberId === b.id),
                );
                return `
                <div class="item-box">
                  <div class="row" style="justify-content:space-between; margin-bottom:8px;">
                    <strong>${b.name}</strong>
                    <span class="badge tabular ${cfg.closed ? "danger" : "ok"}">${cfg.closed ? "Fechado" : `${cfg.openHour}–${cfg.closeHour}`}</span>
                  </div>
                  ${
                    list.length
                      ? list
                          .map(
                            (a) => `
                    <div class="item-box" style="margin-bottom:6px;">
                      <div class="row" style="justify-content:space-between;">
                        <strong class="tabular">${a.start}–${a.end} • ${a.clientName}</strong>
                        <span class="badge ${a.status === "concluido" ? "ok" : a.status === "agendado" ? "gold" : "danger"}">${a.status}</span>
                      </div>
                      <div class='muted tabular'>${fmtBRL(a.total)}</div>${window.vhBookedBy(a)}
                      ${a.status === "agendado" ? `<div class="row" style="margin-top:6px;"><button class="ok" style="min-height:32px; padding:4px 9px; font-size:0.78rem;" onclick="admDone('${a.id}')">Concluir</button><button class="danger" style="min-height:32px; padding:4px 9px; font-size:0.78rem;" onclick="admFrust('${a.id}')">Frustrar</button></div>` : ""}
                    </div>
                  `,
                          )
                          .join("")
                      : `<p class="muted">Sem marcações.</p>`
                  }
                </div>
              `;
              })
              .join("")}
          </div>`
              : `<p class="muted">Nenhum barbeiro cadastrado. Vá em <strong>Equipe e horários</strong> para adicionar.</p>`
          }
        </div>
      `;
      view.querySelector("#aDay").onchange = (e) => {
        currentDay = e.target.value || todayISO();
        render();
      };
      view.querySelector("#aPrev").onclick = () => {
        currentDay = shiftISO(currentDay, -1);
        render();
      };
      view.querySelector("#aNext").onclick = () => {
        currentDay = shiftISO(currentDay, 1);
        render();
      };
      view.querySelector("#aNewAppt").onclick = () =>
        window.admNewFor(state.barbers[0]?.id || "");
      return;
    }

    if (activeTab === "faturamento") {
      renderFinanceSection(view, state, () => persist(), null);
      return;
    }

    if (activeTab === "servicos") {
      const g = state.pricing.globalAdjustment;
      const dateRules = state.pricing.dateRules || [];
      view.innerHTML = `
        <div class="grid-2">
          <div class="card">
            <h2>Reajuste geral de preços</h2>
            ${elasticToggleHTML("globActiveBtn", !!g.active, "Ativar reajuste geral")}
            <div class="grid-2">
              <div class="field">
                <label>Tipo</label>
                <select id="globMode">
                  <option value="percent" ${g.mode === "percent" ? "selected" : ""}>Percentual (%)</option>
                  <option value="fixed" ${g.mode === "fixed" ? "selected" : ""}>Valor fixo (R$)</option>
                </select>
              </div>
              <div class="field">
                <label>Valor</label>
                <input type="number" step="0.5" id="globValue" value="${g.value}" />
              </div>
            </div>
            <div class="field">
              <label>Serviços afetados (vazio = todos)</label>
              <select id="globServices" multiple style="min-height:76px;">
                ${state.services.map((s) => `<option value="${s.id}" ${(g.serviceIds || []).includes(s.id) ? "selected" : ""}>${s.name}</option>`).join("")}
              </select>
            </div>
            <button class="primary" id="saveGlobAdjBtn">Salvar reajuste geral</button>
          </div>

          <div class="card">
            <h2>Reajuste por datas específicas</h2>
            <div class="field"><label>Nome</label><input id="drName" placeholder="Ex.: Natal e Ano Novo" /></div>
            <div class="grid-2">
              <div class="field"><label>Início</label><input type="date" id="drStart" value="${todayISO()}" /></div>
              <div class="field"><label>Fim</label><input type="date" id="drEnd" value="${shiftISO(todayISO(), 7)}" /></div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Tipo</label>
                <select id="drMode">
                  <option value="percent">Percentual (%)</option>
                  <option value="fixed">Valor fixo (R$)</option>
                </select>
              </div>
              <div class="field"><label>Valor</label><input type="number" step="0.5" id="drValue" value="15" /></div>
            </div>
            <div class="field">
              <label>Serviços afetados</label>
              <select id="drServices" multiple style="min-height:70px;">
                ${state.services.map((s) => `<option value="${s.id}">${s.name}</option>`).join("")}
              </select>
            </div>
            <button class="primary" id="addDateRuleBtn">+ Adicionar regra</button>
          </div>
        </div>

        <div class="card">
          <h2>Regras por data</h2>
          ${
            dateRules.length
              ? `<div class="grid-3">${dateRules
                  .map(
                    (r) => `
            <div class="item-box">
              <div class="row" style="justify-content:space-between;">
                <strong>${r.name}</strong>
                <span class="badge ${r.active ? "gold" : ""}">${r.active ? "Ativa" : "Pausada"}</span>
              </div>
              <div class="muted tabular" style="margin:6px 0;">${r.startDate} até ${r.endDate} • ${r.mode === "percent" ? `${r.value}%` : fmtBRL(r.value)}</div>
              <div class="row">
                <button onclick="toggleDateRule('${r.id}')">${r.active ? "Pausar" : "Ativar"}</button>
                <button class="danger" onclick="deleteDateRule('${r.id}')">Excluir</button>
              </div>
            </div>
          `,
                  )
                  .join("")}</div>`
              : `<p class="muted">Nenhuma regra.</p>`
          }
        </div>

        <div class="grid-2">
          <div class="card">
            <h2>Novo serviço</h2>
            <div class="field"><label>Nome</label><input id="srvName" /></div>
            <div class="grid-2">
              <div class="field"><label>Preço base</label><input type="number" id="srvPrice" value="60" /></div>
              <div class="field"><label>Etapa 1 (min)</label><input type="number" id="srvStep1" value="30" /></div>
            </div>
            <div class="grid-2">
              <div class="field"><label>Pausa (min)</label><input type="number" id="srvPause" value="0" /></div>
              <div class="field"><label>Etapa 2 (min)</label><input type="number" id="srvStep2" value="0" /></div>
            </div>
            <button class="primary" id="btnAddSrv">Adicionar serviço</button>
          </div>

          <div class="card">
            <h2>Serviços ativos (prévia em ${currentDay})</h2>
            ${
              state.services.length
                ? state.services
                    .map((s) => {
                      const pr = computeServicePrice(state, s.id, currentDay);
                      return `
                <div class="item-box row" style="justify-content:space-between;">
                  <div>
                    <strong>${s.name}</strong> — Base <span class="tabular">${fmtBRL(s.price)}</span> → <strong class="tabular">${fmtBRL(pr.final)}</strong>
                    <div class="muted tabular">Etapa 1: ${s.step1}m • Pausa: ${s.pause}m • Etapa 2: ${s.step2}m</div>
                  </div>
                  <button class="danger hold-btn" data-hold-ms="650" data-hold-action="delSrv" data-arg1="${s.id}">
                    <div class="hold-fill"></div>
                    <span>Segure p/ excluir</span>
                  </button>
                </div>
              `;
                    })
                    .join("")
                : `<p class="muted">Nenhum serviço cadastrado.</p>`
            }
          </div>
        </div>
      `;

      bindElasticToggles(view);
      bindHoldButtons(view);

      view.querySelector("#saveGlobAdjBtn").onclick = async () => {
        g.active =
          view.querySelector("#globActiveBtn").getAttribute("aria-pressed") ===
          "true";
        g.mode = view.querySelector("#globMode").value;
        g.value = Number(view.querySelector("#globValue").value || 0);
        g.serviceIds = [
          ...view.querySelector("#globServices").selectedOptions,
        ].map((o) => o.value);
        await savePricingToSupabase();
        addLogEntry(state, {
          type: "preco",
          actor: "admin",
          message: `Reajuste geral ${g.active ? "ativado" : "desativado"}: ${g.mode === "percent" ? `${g.value}%` : fmtBRL(g.value)}.`,
        });
        persist("Reajuste geral salvo.");
      };

      view.querySelector("#addDateRuleBtn").onclick = async () => {
        const name = view.querySelector("#drName").value.trim();
        const startDate = view.querySelector("#drStart").value;
        const endDate = view.querySelector("#drEnd").value;
        const mode = view.querySelector("#drMode").value;
        const value = Number(view.querySelector("#drValue").value || 0);
        const serviceIds = [
          ...view.querySelector("#drServices").selectedOptions,
        ].map((o) => o.value);
        if (!name || !startDate || !endDate)
          return toast("Preencha nome e datas.");
        state.pricing.dateRules.push({
          id: "dr-" + Date.now(),
          name,
          startDate,
          endDate,
          mode,
          value,
          serviceIds,
          active: true,
        });
        await savePricingToSupabase();
        addLogEntry(state, {
          type: "preco",
          actor: "admin",
          message: `Regra por data criada: "${name}" (${startDate} a ${endDate}).`,
        });
        persist("Regra adicionada.");
      };

      view.querySelector("#btnAddSrv").onclick = async () => {
        const name = view.querySelector("#srvName").value.trim();
        if (!name) return toast("Informe o nome do serviço.");
        const srv = {
          id: "srv-" + Date.now(),
          name,
          price: Number(view.querySelector("#srvPrice").value || 0),
          step1: Number(view.querySelector("#srvStep1").value || 15),
          pause: Number(view.querySelector("#srvPause").value || 0),
          step2: Number(view.querySelector("#srvStep2").value || 0),
          incompatibleWith: [],
        };
        if (currentAuth?.mode === "supabase" && window.sb) {
          const { error } = await window.sb.from("services").insert({
            id: srv.id,
            name: srv.name,
            price: srv.price,
            step1: srv.step1,
            pause: srv.pause,
            step2: srv.step2,
            incompatible_with: srv.incompatibleWith,
          });
          if (error) return toast("Erro ao salvar serviço: " + error.message);
        }
        state.services.push(srv);
        addLogEntry(state, {
          type: "servico",
          actor: "admin",
          message: `Admin criou ${name} (${fmtBRL(srv.price)}).`,
        });
        persist("Serviço adicionado.");
      };
      return;
    }

    if (activeTab === "equipe") {
      if (!state.barbers.some((b) => b.id === selectedBarberId))
        selectedBarberId = state.barbers[0]?.id || "";
      const targetBarber =
        state.barbers.find((b) => b.id === selectedBarberId) ||
        state.barbers[0];

      view.innerHTML = `
        <div class="card">
          <h2>Equipe</h2>
          <div class="grid-2">
            <div class='row'>
              <input id='newBarbName' placeholder='Nome' style='flex:1;' />
              <input id='newBarbEmail' type='email' placeholder='E-mail' style='flex:1;' />
              <button class='primary' id='btnAddBarb'>Adicionar</button>
            </div>
            ${
              state.barbers.length
                ? `<div class="row">
              <label class="muted">Editar horários de:</label>
              <select id="admBarbPick" style="flex:1;">
                ${state.barbers.map((b) => `<option value="${b.id}" ${b.id === targetBarber?.id ? "selected" : ""}>${b.name}</option>`).join("")}
              </select>
            </div>`
                : `<p class="muted">Cadastre o primeiro barbeiro ao lado.</p>`
            }
          </div>
        </div>
        <div id='admServicesHost'></div>
        <div id='admRulesHost'></div>
        <div id='admScheduleHost'></div>
      `;

      view.querySelector("#btnAddBarb").onclick = async () => {
        const btn = view.querySelector("#btnAddBarb");
        const name = view.querySelector("#newBarbName").value.trim();
        const email = view.querySelector("#newBarbEmail").value.trim();
        if (!name || !email) return toast("Preencha nome e e-mail.");

        const slug =
          name
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "barb";
        const id = `${slug}-${Date.now().toString().slice(-4)}`;
        const newBarber = {
          id,
          name,
          email,
          active: true,
          schedule: window.normalizeSchedule({}, state.rules),
        };

        if (currentAuth?.mode === "supabase" && window.sb) {
          btn.disabled = true;

          // 1) Cria o acesso (usuário com a senha padrão do cofre)
          const { data, error } = await window.sb.functions.invoke(
            "create-barber",
            { body: { email, name } },
          );
          if (error || data?.error) {
            let msg = data?.error;
            if (!msg && error?.context?.json) {
              try {
                msg = (await error.context.json()).error;
              } catch (_) {}
            }
            btn.disabled = false;
            return toast("Erro ao criar acesso: " + (msg || error.message));
          }

          // 2) Cadastra na equipe
          const { error: insErr } = await window.sb
            .from("barbers")
            .insert(newBarber);
          if (insErr) {
            btn.disabled = false;
            return toast(
              "Acesso criado, mas erro ao salvar na equipe: " + insErr.message,
            );
          }
        }

        state.barbers.push(newBarber);
        selectedBarberId = id;
        addLogEntry(state, {
          type: "equipe",
          actor: "admin",
          message: `Admin adicionou ${name}.`,
          barberIds: [id],
        });
        persist(
          "Barbeiro adicionado. Passe a senha padrão a ele; a troca é obrigatória no primeiro acesso.",
        );
      };

      view.querySelector("#admBarbPick")?.addEventListener("change", (e) => {
        selectedBarberId = e.target.value;
        render();
      });

      if (targetBarber) {
        window.vhRenderBarberServices(
          view.querySelector("#admServicesHost"),
          state,
          targetBarber,
        );
        window.vhRenderBookingRules(
          view.querySelector("#admRulesHost"),
          state,
          targetBarber,
        );
      }

      if (targetBarber) {
        renderScheduleEditor(
          view.querySelector("#admScheduleHost"),
          state,
          targetBarber,
          currentDay,
          (nextDay) => {
            currentDay = nextDay;
            render();
          },
          async (msg) => {
            await saveBarberScheduleToSupabase(targetBarber);
            persist(msg);
          },
          "admin",
        );
      }
      return;
    }

    if (activeTab === "agendar_admin") {
      view.innerHTML = `<div class="card"><h2>Marcar atendimento</h2><button class="primary" onclick="admNewFor('${state.barbers[0]?.id || ""}')">Abrir formulário</button></div>`;
      return;
    }

    if (activeTab === "usuarios") {
      window.vhRenderUsersTab(view, state);
      return;
    }

    if (activeTab === "logs") {
      const logs = state.logs.filter((l) => l.type !== "sistema");
      view.innerHTML = `<div class='card'><h2>Registros globais</h2>${logs.length ? `<div class='logs-grid'>${logs.map((l) => `<div class='item-box'><span class='badge gold'>${l.type} • ${window.vhActorLabel(l.actor)}</span><p style='margin-top:6px;'>${l.message}</p></div>`).join("")}</div>` : `<p class='muted'>Sem registros.</p>`}</div>`;
    }
  }

  window.admNewFor = (barberId) => {
    openManualBookingModal(state, {
      defaultBarberId: barberId,
      defaultDate: currentDay,
      actor: "admin",
      onSave: () => persist("Atendimento marcado."),
    });
  };
  window.admDone = async (id) => {
    const a = state.appointments.find((x) => x.id === id);
    if (!a) return;
    a.status = "concluido";
    if (window.sb)
      await window.sb
        .from("appointments")
        .update({ status: "concluido" })
        .eq("id", id);
    persist("Atendimento concluído.");
  };
  window.admFrust = async (id) => {
    const a = state.appointments.find((x) => x.id === id);
    if (!a) return;
    a.status = "frustrado";
    if (window.sb)
      await window.sb
        .from("appointments")
        .update({ status: "frustrado" })
        .eq("id", id);
    persist("Marcado como frustrado.");
  };
  window.toggleDateRule = async (id) => {
    const r = state.pricing.dateRules.find((x) => x.id === id);
    if (!r) return;
    r.active = !r.active;
    await savePricingToSupabase();
    addLogEntry(state, {
      type: "preco",
      actor: "admin",
      message: `Regra "${r.name}" ${r.active ? "ativada" : "pausada"}.`,
    });
    persist();
  };
  window.deleteDateRule = async (id) => {
    const r = state.pricing.dateRules.find((x) => x.id === id);
    state.pricing.dateRules = state.pricing.dateRules.filter(
      (x) => x.id !== id,
    );
    await savePricingToSupabase();
    addLogEntry(state, {
      type: "preco",
      actor: "admin",
      message: `Regra "${r?.name || id}" excluída.`,
    });
    persist("Regra excluída.");
  };
  window.delSrv = async (id) => {
    const s = state.services.find((x) => x.id === id);
    if (window.sb) await window.sb.from("services").delete().eq("id", id);
    state.services = state.services.filter((x) => x.id !== id);
    addLogEntry(state, {
      type: "servico",
      actor: "admin",
      message: `Admin excluiu ${s?.name || id}.`,
    });
    persist("Serviço excluído.");
  };

  async function boot() {
    const auth = await requireAuthRole(["admin"], () =>
      renderLoginCard("Entrar — Admin", boot),
    );
    if (!auth) return;
    currentAuth = auth;
    renderTopbar(auth);
    await window.syncFromSupabase(state, auth);
    selectedBarberId = state.barbers[0]?.id || "";
    render();
  }
  boot();
})();
