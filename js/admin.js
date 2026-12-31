(function () {
  let state = loadLocalState();
  let activeTab = "agenda";
  let currentDay = todayISO();
  let selectedBarberId = state.barbers[0]?.id || "";
  let currentAuth = null;
  const esc = (value) => window.vhEsc(value);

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
    const roles = [
      ...new Set(
        [auth?.profile?.role, ...(auth?.profile?.roles || [])].filter(Boolean),
      ),
    ];
    const roleLabels = {
      admin: "Admin",
      barbeiro: "Barbeiro",
      cliente: "Cliente",
    };
    const roleSwitcher =
      roles.length > 1
        ? `<select id="roleSwitch" aria-label="Alternar perfil">${roles
            .map(
              (r) =>
                `<option value="${r}" ${r === "admin" ? "selected" : ""}>${roleLabels[r] || r}</option>`,
            )
            .join("")}</select>`
        : "";
    ctrl.innerHTML = `
      <span class="badge gold">Admin</span>
      ${roleSwitcher}
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#roleSwitch")?.addEventListener("change", (e) => {
      const target = e.target.value;
      if (target === "barbeiro") window.location.href = "../barbeiro/";
      if (target === "cliente") window.location.href = "../";
    });
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => {
      await window.sb.auth.signOut();
      location.reload();
    });
  }

  function renderTabs() {
    const tabs = [
      ["agenda", "Agenda"],
      ["faturamento", "Faturamento"],
      ["servicos", "Serviços"],
      ["reajustes", "Reajustes"],
      ["datas_especiais", "Datas especiais"],
      ["planos", "Mensalistas"],
      ["produtos", "Produtos e vendas"],
      ["equipe", "Equipe e horários"],
      ["pessoas", "Pessoas"],
      ["pendencias", "Pendências"],
      ["logs", `Registros (${state.logs.length})`],
    ];
    window.vhRenderPortalNavigation({
      tabs,
      activeTab,
      mobilePrimary: ["agenda", "pendencias", "pessoas"],
      onSelect: (key) => {
        activeTab = key;
        render();
      },
    });
  }

  function render() {
    renderTabs();
    const view = document.getElementById("appView");

    if (activeTab === "agenda") {
      view.innerHTML = `
        <div class="card admin-agenda-card">
          <div class="admin-agenda-head">
            <div class="admin-agenda-title">
              <h2>Agenda dos barbeiros</h2>
              <span class="muted">Acompanhe a disponibilidade e os atendimentos do dia.</span>
            </div>
            <button class="primary admin-agenda-primary" id="aNewAppt">+ Marcar atendimento</button>
          </div>
          <div class="admin-agenda-controls" aria-label="Controles de data da agenda">
            <button class="ghost" id="aPrev">Dia anterior</button>
            <input type="date" id="aDay" value="${currentDay}" aria-label="Data da agenda" />
            <button class="ghost" id="aNext">Próximo dia</button>
          </div>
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
      window.vhRenderServicesTab(view, state, { persist, currentDay });
      return;
    }

    if (activeTab === "reajustes") {
      window.vhRenderPricingTab(view, state, { persist, currentDay });
      return;
    }

    if (activeTab === "datas_especiais") {
      window.vhRenderSpecialDatesAdmin(view, state, { persist });
      return;
    }

    if (activeTab === "planos") {
      window.vhRenderPlansAdmin(view, state, { persist });
      return;
    }

    if (activeTab === "produtos") {
      if (typeof window.vhRenderProductsAdmin !== "function") {
        view.innerHTML = `<section class="card"><h2>Produtos e vendas indisponível</h2><p class="muted">O módulo de produtos não foi inicializado. Recarregue a página; se persistir, abra o console para verificar o erro de carregamento de rules-pricing.js.</p></section>`;
        return;
      }
      window.vhRenderProductsAdmin(view, state, { persist });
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
        <div class='item-box' style='margin-bottom:12px;'>
          <div class='row' style='justify-content:space-between; margin-bottom:6px;'>
            <strong>Controle de agendamento: ${esc(targetBarber.name)}</strong>
            ${targetBarber.booking_blocked ? `<span class='badge danger'>Bloqueado</span>` : `<span class='badge ok'>Ativo</span>`}
          </div>
          <div class='client-control-toggles'>
            ${window.elasticToggleHTML(`barber_block_${esc(targetBarber.id)}`, Boolean(targetBarber.booking_blocked), "Bloquear novos agendamentos")}
          </div>
          <div class='row client-control-save-row'>
            <input type='text' class='ctrl-reason' placeholder='Motivo do bloqueio (opcional)' value='${esc(targetBarber.bookingBlockReason || "")}' />
            <button class='primary ctrl-save'>Salvar controle</button>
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
        window.bindElasticToggles(view);
        const barberControlBtn = view.querySelector(".ctrl-save");
        barberControlBtn.onclick = async () => {
          const blocked =
            view
              .querySelector(
                `[data-target="barber_block_${CSS.escape(targetBarber.id)}"]`,
              )
              ?.getAttribute("aria-pressed") === "true";
          const reason =
            view.querySelector(".ctrl-reason").value.trim() || null;
          barberControlBtn.disabled = true;
          if (currentAuth?.mode === "supabase" && window.sb) {
            const { error } = await window.sb
              .from("barbers")
              .update({
                booking_blocked: blocked,
                booking_block_reason: blocked ? reason : null,
              })
              .eq("id", targetBarber.id);
            if (error) {
              barberControlBtn.disabled = false;
              return window.toast(
                "Erro ao salvar controle: " + error.message,
              );
            }
          }
          targetBarber.booking_blocked = blocked;
          targetBarber.bookingBlockReason = blocked ? reason || "" : "";
          window.addLogEntry(state, {
            type: "seguranca",
            actor: "admin",
            message: `Admin ${blocked ? "bloqueou" : "desbloqueou"} novos agendamentos de ${targetBarber.name}.`,
            barberIds: [targetBarber.id],
          });
          persist("Controle do barbeiro atualizado.");
        };
      }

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

    if (activeTab === "pessoas") {
      view.innerHTML = `
        <div class="grid-2 admin-people-grid">
          <div id="adminClientsHost"></div>
          <div id="adminUsersHost"></div>
        </div>`;
      window.vhRenderClientsTab(view.querySelector("#adminClientsHost"), state, {
        persist,
        actor: "admin",
        staffName: "Admin",
      });
      window.vhRenderUsersTab(view.querySelector("#adminUsersHost"), state);
      return;
    }

    if (activeTab === "pendencias") {
      window.vhRenderPendingTab(view, state, { persist, barber: null });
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
    const pay = await window.vhAskPayment(a);
    if (!pay) return;
    if (window.sb) {
      const { error } = await window.sb
        .from("appointments")
        .update({ status: "concluido", payment_method: pay })
        .eq("id", id);
      if (error) return toast("Erro ao concluir: " + error.message);
      if (Number(a.total || 0) > Number(a.advancePaid || 0)) {
        const { error: remErr } = await window.sb.rpc("staff_record_remaining_payment", { p_appointment_id: id, p_payment_method: pay });
        if (remErr) return toast("Atendimento concluído, mas erro ao registrar saldo: " + remErr.message);
      }
    }
    a.status = "concluido";
    a.paymentMethod = pay;
    persist("Atendimento concluído.");
    if (a.monthlyPlanId && a.quotaReserved && window.sb) await window.sb.rpc("refund_monthly_quota", { p_appointment_id: id, p_refund: false });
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
    if (!s) return window.toast("Serviço não encontrado.");
    if (window.sb) {
      const { error } = await window.sb.from("services").delete().eq("id", id);
      if (error) return window.toast("Erro ao excluir serviço: " + error.message);
    }
    state.services = state.services.filter((x) => x.id !== id);
    addLogEntry(state, {
      type: "servico",
      actor: "admin",
      message: `Admin excluiu ${s.name}.`,
    });
    persist("Serviço excluído.");
    return { success: true, message: "Serviço excluído." };
  };

  async function boot() {
    const started = performance.now();
    const diag = !!window.vhBootDiag?.();
    const step = (name, action) => window.vhBootStep ? window.vhBootStep(`boot admin ${name}`, action) : action();
    const auth = await step("auth/profile", () => requireAuthRole(["admin"], () => renderLoginCard("Entrar — Admin", boot)));
    if (!auth) return;
    currentAuth = auth;
    try {
      if (auth.mode === "supabase") {
        const mfaReady = await step("MFA AAL2", () => window.vhRequireAdminAal2(auth));
        if (!mfaReady) return;
      }
      window.vhSetBootLoading?.(true, "Preparando painel administrativo...");
      await step("dados essenciais", () => window.syncFromSupabase(state, auth));
      selectedBarberId = state.barbers[0]?.id || "";
      renderTopbar(auth);
      render();
      window.vhSetBootLoading?.(false);
      if (diag) console.info(`[VH timing] boot admin total: ${(performance.now() - started).toFixed(1)}ms`);
    } catch (error) {
      window.vhSetBootLoading?.(false);
      throw error;
    }
  }

  boot();
})();