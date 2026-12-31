(function () {
  let state = loadLocalState();
  let activeTab = "agenda";
  let currentDay = todayISO();
  let barber = null;
  let currentAuth = null;

  function resolveBarber(auth) {
    const email = (auth?.user?.email || "").toLowerCase();
    barber =
      state.barbers.find((b) => (b.email || "").toLowerCase() === email) ||
      state.barbers[0] ||
      null;
  }

  async function saveBarberScheduleToSupabase(target) {
    if (currentAuth?.mode !== "supabase" || !window.sb || !target) return;
    const schedule = window.normalizeSchedule(target.schedule, state.rules);
    target.schedule = schedule;
    const { error } = await window.sb
      .from("barbers")
      .update({ schedule })
      .eq("id", target.id);
    if (error) toast("Erro ao salvar horário no Supabase: " + error.message);
  }

  function persist(msg) {
    saveLocalState(state);
    render();
    if (msg) toast(msg);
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
                `<option value="${r}" ${r === "barbeiro" ? "selected" : ""}>${roleLabels[r] || r}</option>`,
            )
            .join("")}</select>`
        : "";
    if (!barber) {
      ctrl.innerHTML = `<span class="badge danger">Sem barbeiro</span>${roleSwitcher}${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : ""}`;
      ctrl.querySelector("#roleSwitch")?.addEventListener("change", (e) => {
        const target = e.target.value;
        if (target === "admin") window.location.href = "../admin/";
        if (target === "cliente") window.location.href = "../";
      });
      ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => {
        await window.sb.auth.signOut();
        location.reload();
      });
      return;
    }
    const dayCfg = getBarberDayConfig(state, barber, currentDay);
    ctrl.innerHTML = `
      <span class="badge ${dayCfg.closed ? "danger" : "ok"}">${dayCfg.closed ? "Fechado" : `${dayCfg.openHour}–${dayCfg.closeHour}`}</span>
      <span class="badge gold">${barber.name}</span>
      ${roleSwitcher}
      ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
    `;
    ctrl.querySelector("#roleSwitch")?.addEventListener("change", (e) => {
      const target = e.target.value;
      if (target === "admin") window.location.href = "../admin/";
      if (target === "cliente") window.location.href = "../";
    });
    ctrl.querySelector("#btnLogout")?.addEventListener("click", async () => {
      await window.sb.auth.signOut();
      location.reload();
    });
  }

  function renderTabs() {
    const bCount = barber
      ? state.logs.filter(
          (l) =>
            l.type !== "sistema" &&
            l.type !== "seguranca" &&
            (l.barberIds.includes(barber.id) ||
              l.type === "cadastro" ||
              window.vhIsAdminActor(l.actor)),
        ).length
      : 0;
    const tabs = [
      ["agenda", "Agenda"],
      ["encaixe", "Encaixe"],
      ["faturamento", "Faturamento"],
      ["horarios", "Horários e pausas"],
      ["vendas", "Minhas vendas"],
      ["clientes", "Clientes"],
      [
        "pendencias",
        `Pendências (${barber ? window.vhPendingCount(state, barber.id) : 0})`,
      ],
      ["logs", `Registros (${bCount})`],
    ];
    window.vhRenderPortalNavigation({
      tabs,
      activeTab,
      mobilePrimary: ["agenda", "encaixe", "pendencias"],
      onSelect: (key) => {
        activeTab = key;
        render();
      },
    });
  }

  function render() {
    renderTabs();
    const view = document.getElementById("appView");
    if (!barber) {
      view.innerHTML = `<div class="card"><h2>Nenhum barbeiro vinculado</h2><p class="muted">Peça ao administrador para cadastrar seu e-mail na equipe.</p></div>`;
      return;
    }

    const dayCfg = getBarberDayConfig(state, barber, currentDay);

    if (activeTab === "agenda") {
      const list = state.appointments.filter(
        (a) =>
          a.date === currentDay &&
          a.items.some((i) => i.barberId === barber.id),
      );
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
            ${
              list.length
                ? list
                    .map(
                      (a) => `
              <div class="item-box">
                <div class="row" style="justify-content:space-between;">
                  <strong class="tabular">${a.start}–${a.end} • ${a.clientName}</strong>
                  <span class="badge ${a.status === "concluido" ? "ok" : a.status === "agendado" ? "gold" : "danger"}">${a.status}</span>
                </div>
                <div class='muted tabular' style='margin:6px 0;'>${fmtBRL(a.total)}</div>${window.vhBookedBy(a)}
                ${a.status === "agendado" ? `<div class="row"><button class="ok" onclick="bDone('${a.id}')">Concluir</button><button class="danger" onclick="bFrust('${a.id}')">Frustrar</button></div>` : ""}
              </div>
            `,
                    )
                    .join("")
                : `<p class="muted">Sem marcações para este dia.</p>`
            }
          </div>
        </div>
      `;
      view.querySelector("#bDay").onchange = (e) => {
        currentDay = e.target.value || todayISO();
        render();
      };
      view.querySelector("#bPrev").onclick = () => {
        currentDay = shiftISO(currentDay, -1);
        render();
      };
      view.querySelector("#bNext").onclick = () => {
        currentDay = shiftISO(currentDay, 1);
        render();
      };
      view.querySelector("#bNewAppt").onclick = () => {
        openManualBookingModal(state, {
          defaultBarberId: barber.id,
          defaultDate: currentDay,
          actor: `barbeiro:${barber.name}`,
          onSave: () => persist("Atendimento marcado."),
        });
      };
      return;
    }

    if (activeTab === "encaixe") {
      if (!state.services.length) {
        view.innerHTML = `<div class="card"><h2>Encaixe rápido</h2><p class="muted">Nenhum serviço cadastrado ainda.</p></div>`;
        return;
      }
      view.innerHTML = `
        <div class="card">
          <h2>Encaixe rápido</h2>
          <div class="grid-3">
            <div class="field"><label>Data</label><input type="date" id="eDate" value="${currentDay}" min="${todayISO()}" /></div>
            <div class="field"><label>Início</label><input type="time" id="eTime" value="10:00" step="900" /></div>
            <div class='field'><label>Serviço</label><select id='eSrv'>${window
              .vhServicesFor(state, barber.id)
              .map((s) => `<option value='${s.id}'>${s.name}</option>`)
              .join("")}</select></div>
          </div>
          <div class="field"><label>Cliente avulso</label><input id="eName" placeholder="Nome" /></div>
          <button class="primary" id="btnEnc">Registrar encaixe</button>
        </div>
      `;
      view.querySelector("#btnEnc").onclick = async () => {
        const d = view.querySelector("#eDate").value,
          st = view.querySelector("#eTime").value;
        if (isPastSlotForDate(d, st)) return toast("Esse horário já passou.");
        const srv = state.services.find(
          (s) => s.id === view.querySelector("#eSrv").value,
        );
        const name =
          view.querySelector("#eName").value.trim() || "Cliente avulso";
        const price = computeServicePrice(state, srv.id, d).final;
        const end = fromMin(
          toMin(st) +
            Number(srv.step1) +
            (Number(srv.step2) > 0 ? Number(srv.pause) + Number(srv.step2) : 0),
        );
        const appt = {
          id: "appt-" + Date.now(),
          clientId: null,
          clientName: name,
          date: d,
          start: st,
          end,
          status: "agendado",
          total: price,
          items: [
            {
              personKey: "avulso",
              personName: name,
              serviceId: srv.id,
              barberId: barber.id,
              start: st,
              end,
              price,
            },
          ],
        };
        if (window.sb) {
          const { error } = await window.sb.from("appointments").insert({
            id: appt.id,
            client_user_id: null,
            client_id: null,
            client_name: appt.clientName,
            appt_date: appt.date,
            start_time: appt.start,
            end_time: appt.end,
            status: appt.status,
            total: appt.total,
            items: appt.items,
          });
          if (error)
            return toast("Erro ao salvar no Supabase: " + error.message);
        }
        state.appointments.push(appt);
        addLogEntry(state, {
          type: "agendamento",
          actor: "barbeiro",
          message: `${barber.name} fez encaixe: ${name} (${d} ${st}).`,
          barberIds: [barber.id],
        });
        persist("Encaixe registrado.");
      };
      return;
    }

    if (activeTab === "faturamento") {
      renderFinanceSection(view, state, () => persist(), barber.id);
      return;
    }

    if (activeTab === "horarios") {
      view.innerHTML = `<div id="bRulesHost"></div><div id="bSchedHost"></div>`;
      window.vhRenderBookingRules(
        view.querySelector("#bRulesHost"),
        state,
        barber,
      );
      renderScheduleEditor(
        view.querySelector("#bSchedHost"),
        state,
        barber,
        currentDay,
        (nextDay) => {
          currentDay = nextDay;
          render();
        },
        async (msg) => {
          await saveBarberScheduleToSupabase(barber);
          persist(msg);
        },
        "barbeiro",
      );
      return;
    }

    if (activeTab === "vendas") {
      const products = state.products || [];
      const sales = (state.productSales || []).filter((s) => s.barber_id === barber.id && !s.cancelled);
      view.innerHTML = `<div class='grid-2'><section class='card'><h2>Registrar venda</h2><div class='field'><label>Produto</label><select id='mySaleProduct'>${products.filter(p=>p.active!==false).map(p=>`<option value='${window.vhEsc(p.id)}'>${window.vhEsc(p.name)} — ${fmtBRL(p.price)}</option>`).join('')}</select></div><div class='field'><label>Quantidade</label><input id='mySaleQty' type='number' min='1' value='1'></div><button class='primary' id='mySaleSave'>Salvar venda</button></section><section class='card'><h2>Resumo de vendas</h2><div class='kpi'><div class='label'>Vendido</div><div class='value'>${fmtBRL(sales.reduce((n,s)=>n+Number(s.total||0),0))}</div></div><div class='kpi'><div class='label'>Comissões</div><div class='value'>${fmtBRL(sales.reduce((n,s)=>n+Number(s.commission_value||0),0))}</div></div></section></div><section class='card'><h2>Histórico</h2>${sales.map(s=>`<div class='item-box'>${window.vhEsc(products.find(p=>p.id===s.product_id)?.name||s.product_id)} • ${Number(s.quantity)} un. • ${fmtBRL(s.total)} • comissão ${fmtBRL(s.commission_value)}</div>`).join('')||`<p class='muted'>Sem vendas registradas.</p>`}</section>`;
      view.querySelector('#mySaleSave').onclick=async()=>{const p=products.find(x=>x.id===view.querySelector('#mySaleProduct').value),quantity=Math.floor(Number(view.querySelector('#mySaleQty').value));if(!p||quantity<1)return toast('Selecione um produto e quantidade válida.');const commission_value=(p.commission_type==='fixed'?Number(p.commission_value):Number(p.price)*Number(p.commission_value)/100)*quantity;const row={id:'sale-'+crypto.randomUUID(),product_id:p.id,barber_id:barber.id,quantity,unit_price:Number(p.price),commission_value,total:Number(p.price)*quantity};if(window.sb){const {error}=await window.sb.rpc('staff_record_product_sale',{p_product_id:p.id,p_quantity:quantity,p_barber_id:barber.id});if(error)return toast('Erro ao registrar venda: '+error.message);}state.productSales=[...(state.productSales||[]),row];persist('Venda registrada.');};
      return;
    }

    if (activeTab === "clientes") {
      window.vhRenderClientsTab(view, state, {
        persist,
        actor: "barbeiro",
        staffName: barber.name,
      });
      return;
    }

    if (activeTab === "pendencias") {
      window.vhRenderPendingTab(view, state, { persist, barber });
      return;
    }

    if (activeTab === "logs") {
      const logs = state.logs.filter(
        (l) =>
          l.type !== "sistema" &&
          l.type !== "seguranca" &&
          (l.barberIds.includes(barber.id) ||
            l.type === "cadastro" ||
            window.vhIsAdminActor(l.actor)),
      );
      view.innerHTML = `<div class="card"><h2>Registros</h2>${logs.length ? `<div class="logs-grid">${logs.map((l) => `<div class="item-box"><span class="badge gold">${l.type}</span><p style="margin-top:6px;">${l.message}</p></div>`).join("")}</div>` : `<p class="muted">Sem registros.</p>`}</div>`;
    }
  }

  window.bDone = async (id) => {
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
  window.bFrust = async (id) => {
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

  async function boot() {
    const startedAt = performance.now();
    const diag = !!window.vhBootDiag?.();
    const step = (label, task) => window.vhBootStep ? window.vhBootStep(`boot barbeiro ${label}`, task) : task();
    const auth = await step("auth/profile", () => requireAuthRole(["barbeiro", "admin"], () =>
      renderLoginCard("Entrar — Barbeiro", boot),
    ));
    if (!auth) return;
    currentAuth = auth;
    try {
      if (auth.mode === "supabase" && auth.profile.roles?.includes("admin")) {
        const mfaReady = await step("MFA AAL2", () => window.vhRequireStaffTotp(auth));
        if (!mfaReady) return;
      }
      window.vhSetBootLoading?.(true, "Preparando seu painel...");
      await step("dados essenciais", () => window.syncFromSupabase(state, auth));
      resolveBarber(auth);
      renderTopbar(auth);
      render();
      window.vhSetBootLoading?.(false);
      if (diag) console.info(`[VH timing] boot barbeiro total: ${(performance.now() - startedAt).toFixed(1)}ms`);
    } catch (error) {
      window.vhSetBootLoading?.(false);
      throw error;
    }
  }
  boot();
})();
