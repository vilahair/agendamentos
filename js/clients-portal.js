// VilaHair - Portal do Cliente e Fase 2A consolidado
// Ordem interna garantida: fase2.js -> fase2-telas.js -> cliente.js (guardado por #clientOnboarding)

// ==================== 1. FASE 2A (NÚCLEO) ====================
// VilaHair - Fase 2A (núcleo)
// Dados de clientes e dependentes, aniversários, cadastro obrigatório
// (telefone e nascimento) e chamadas às funções do Supabase.
(function () {
  const esc = (v) => window.vhEsc(v);
  const myRole = () => window.VH_AUTH?.profile?.role || "";
  const pad = (n) => String(n).padStart(2, "0");

  // ---------- Utilidades ----------
  window.vhNormPhone = (raw) => {
    const d = String(raw || "")
      .split("")
      .filter((c) => c >= "0" && c <= "9")
      .join("");
    if (d.length < 10 || d.length > 13) return "";
    return "+" + (d.length <= 11 ? "55" + d : d);
  };

  window.vhInvoke = async (name, body) => {
    const { data, error } = await window.sb.functions.invoke(name, { body });
    if (error || (data && data.error)) {
      let msg = data && data.error;
      if (!msg && error && error.context && error.context.json) {
        try {
          msg = (await error.context.json()).error;
        } catch (_) {}
      }
      return {
        ok: false,
        message: msg || (error && error.message) || "Erro inesperado.",
      };
    }
    return { ok: true, data };
  };

  const daysBetween = (d1, d2) =>
    Math.round(
      (new Date(d1 + "T12:00:00") - new Date(d2 + "T12:00:00")) / 86400000,
    );

  // ---------- Dependentes ----------
  window.vhMyDependents = (st) =>
    (st.myDependents || [])
      .filter((d) => !d.deleted_at)
      .map((d) => ({ id: d.id, name: d.full_name, birthDate: d.birth_date }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  // Etiqueta para perfil de dependente excluído (histórico e faturamento)
  window.vhDeletedTag = (st, personKey) => {
    if (!personKey || personKey === "owner" || personKey === "avulso")
      return "";
    const all = [...(st.dependentsAll || []), ...(st.myDependents || [])];
    const d = all.find((x) => String(x.id) === String(personKey));
    return d && d.deleted_at
      ? ` <span class='badge danger'>Perfil excluído</span>`
      : "";
  };

  // ---------- Aniversários ----------
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

  window.vhOccurrence = (birthISO, year) => {
    const p = String(birthISO).split("-").map(Number);
    const m = p[1];
    const d = m === 2 && p[2] === 29 && !isLeap(year) ? 28 : p[2];
    return `${year}-${pad(m)}-${pad(d)}`;
  };

  // Aniversários de hoje até (days - 1) dias à frente
  window.vhBirthdays = (st, startISO, days) => {
    const out = [];
    const endISO = window.shiftISO(startISO, days - 1);
    const years = [
      ...new Set([Number(startISO.slice(0, 4)), Number(endISO.slice(0, 4))]),
    ];
    const add = (kind, id, name, ownerName, whatsapp, birth) => {
      if (!birth) return;
      for (const y of years) {
        const occ = window.vhOccurrence(birth, y);
        if (occ >= startISO && occ <= endISO) {
          out.push({
            kind,
            id,
            subject: `${kind}:${id}`,
            name,
            ownerName,
            whatsapp,
            birth,
            occurrence: occ,
            turning: y - Number(birth.slice(0, 4)),
            daysAhead: daysBetween(occ, startISO),
          });
        }
      }
    };
    const owners = new Map();
    for (const c of st.clients || []) {
      owners.set(c.id, c);
      add("c", c.id, c.name, c.name, c.whatsapp, c.birthDate);
    }
    for (const d of st.dependentsAll || []) {
      if (d.deleted_at) continue;
      const o = owners.get(d.owner_id);
      if (!o) continue;
      add("d", d.id, d.full_name, o.name, o.whatsapp, d.birth_date);
    }
    out.sort(
      (a, b) =>
        a.occurrence.localeCompare(b.occurrence) ||
        a.name.localeCompare(b.name, "pt-BR"),
    );
    return out;
  };

  const isDone = (st, item, barberId) =>
    (st.birthdayDone || []).some(
      (r) =>
        r.barber_id === barberId &&
        r.subject === item.subject &&
        String(r.occurrence) === item.occurrence,
    );

  window.vhBirthdayDone = isDone;

  window.vhPendingFor = (st, barberId) =>
    window
      .vhBirthdays(st, window.todayISO(), 7)
      .filter((i) => !isDone(st, i, barberId));

  window.vhPendingCount = (st, barberId) => {
    const birthdays = window.vhPendingFor(st, barberId).length;
    const operational = (st.pendingItems || []).filter((p) =>
      p.status === "pendente" && (!barberId || !p.barber_id || p.barber_id === barberId),
    ).length;
    const priceOrPay = (st.appointments || []).filter((a) =>
      ["aguardando_preco", "aguardando_pagamento"].includes(a.status) &&
      (!barberId || (a.items || []).some((i) => i.barberId === barberId)),
    ).length;
    return birthdays + operational + priceOrPay;
  };

  const DEFAULT_MSG = {
    client:
      "Olá, {nome}! A equipe da VilaHair deseja a você um feliz aniversário! 🎉",
    dependent:
      "Olá, {nome}! A equipe da VilaHair deseja ao(à) {dependente} um feliz aniversário! 🎉",
  };
  window.vhDefaultBirthdayMsg = DEFAULT_MSG;

  window.vhBirthdayMessage = (st, item) => {
    const cfg = (st.settings && st.settings.birthday_message) || {};
    const tpl =
      item.kind === "d"
        ? cfg.dependent || DEFAULT_MSG.dependent
        : cfg.client || DEFAULT_MSG.client;
    const first = (s) => String(s || "").split(" ")[0];
    return tpl
      .split("{nome}")
      .join(item.kind === "d" ? first(item.ownerName) : first(item.name))
      .split("{dependente}")
      .join(first(item.name));
  };

  // ---------- Carrega os dados novos junto com a sincronização ----------
  const prevSync = window.syncFromSupabase;
  window.syncFromSupabase = async function (st, auth) {
    await prevSync.apply(this, arguments);
    if (!window.sb || auth?.mode !== "supabase") return st;
    const role = auth.profile?.role;
    const staff = role === "admin" || role === "barbeiro";

    if (staff) {
      let cl;
      try {
        cl = await window.sb.rpc("staff_list_clients");
      } catch (err) {
        window.toast("Falha de rede ao carregar a lista de clientes.");
        cl = { error: err || new Error("Falha de rede"), data: null };
      }
      const [dp, bd, cfg] = await Promise.allSettled([
        window.sb.rpc("staff_list_dependents"),
        window.sb.from("birthday_resolutions").select("*"),
        window.sb
          .from("app_settings")
          .select("*")
          .eq("key", "birthday_message"),
      ]);
      if (dp.status === "fulfilled" && !dp.value.error && Array.isArray(dp.value.data)) {
        st.dependentsAll = dp.value.data;
      } else if (dp.status === "rejected" || dp.value?.error) {
        window.toast("Não foi possível carregar dependentes da equipe.");
      }
      if (bd.status === "fulfilled" && !bd.value.error && Array.isArray(bd.value.data)) {
        st.birthdayDone = bd.value.data;
      } else if (bd.status === "rejected" || bd.value?.error) {
        window.toast("Não foi possível carregar as pendências de aniversário.");
      }
      if (cfg.status === "fulfilled" && !cfg.value.error && Array.isArray(cfg.value.data) && cfg.value.data[0]) {
        st.settings = { ...(st.settings || {}), birthday_message: cfg.value.data[0].value };
      }
      if (cl?.error) {
        window.toast("Não foi possível carregar clientes: " + (cl.error.message || "erro de conexão"));
      } else if (!Array.isArray(cl?.data) || cl.data.some((c) => !c || typeof c.id !== "string")) {
        window.toast("A resposta da lista de clientes veio em formato inválido; a lista anterior foi mantida.");
      } else {
        st.clients = cl.data.map((c) => ({
          id: c.id,
          name: c.full_name || c.email || "Cliente",
          email: c.email || "",
          whatsapp: c.whatsapp || "",
          birthDate: c.birth_date || "",
          createdAt: c.created_at || null,
          booking_blocked: Boolean(c.booking_blocked),
          allow_repeat_service: Boolean(c.allow_repeat_service),
          bookingBlocked: Boolean(c.booking_blocked),
          allowRepeatService: Boolean(c.allow_repeat_service),
        }));
      }
    } else {
      st.clients = [];
      st.dependentsAll = [];
      st.birthdayDone = [];
      const mine = await window.sb
        .from("dependents")
        .select("*")
        .eq("owner_id", auth.user.id)
        .order("full_name", { ascending: true });
      if (!mine.error && Array.isArray(mine.data)) st.myDependents = mine.data;
    }

    window.saveLocalState(st);
    return st;
  };

  // ---------- Cadastro obrigatório (telefone e nascimento) ----------
  window.vhCompleteProfileScreen = (auth) =>
    new Promise((resolve) => {
      const box = document.getElementById("authView");
      const p = auth.profile || {};
      box.classList.remove("hidden");
      box.innerHTML = `
        <h2>Complete seu cadastro</h2>
        <p class='muted' style='margin-bottom:12px;'>Para continuar, informe seu WhatsApp e sua data de nascimento.</p>
        <div class='grid-2'>
          <div class='field'><label>Nome completo</label><input id='cpName' value='${esc(p.full_name || "")}' autocomplete='name' /></div>
          <div class='field'><label>WhatsApp (com DDD)</label><input type='tel' id='cpWhats' value='${esc(p.whatsapp || "")}' placeholder='(11) 99999-9999' autocomplete='tel' /></div>
          <div class='field'><label>Data de nascimento</label><input type='date' id='cpBirth' max='${window.todayISO()}' value='${esc(p.birth_date || "")}' /></div>
        </div>
        <div class='row'>
          <button class='primary' id='cpGo'>Salvar e continuar</button>
          <button class='ghost' id='cpOut'>Sair</button>
        </div>
      `;
      box.querySelector("#cpOut").onclick = async () => {
        await window.sb.auth.signOut();
        location.reload();
      };
      box.querySelector("#cpGo").onclick = async () => {
        const name = box.querySelector("#cpName").value.trim();
        const whats = box.querySelector("#cpWhats").value;
        const birth = box.querySelector("#cpBirth").value;
        if (name.length < 3) return window.toast("Informe seu nome completo.");
        if (!window.vhNormPhone(whats))
          return window.toast("Informe um WhatsApp válido, com DDD.");
        if (!birth) return window.toast("Informe sua data de nascimento.");
        const { error } = await window.sb.rpc("update_my_profile", {
          p_name: name,
          p_whatsapp: whats,
          p_birth: birth,
        });
        if (error) return window.toast(error.message);
        p.full_name = name;
        p.whatsapp = window.vhNormPhone(whats);
        p.birth_date = birth;
        box.classList.add("hidden");
        box.innerHTML = "";
        window.toast("Cadastro completo!");
        resolve();
      };
    });

  const prevReq = window.requireAuthRole;
  window.requireAuthRole = async function () {
    const r = await prevReq.apply(this, arguments);
    if (
      r &&
      r.mode === "supabase" &&
      r.profile &&
      r.profile.role === "cliente" &&
      (!r.profile.whatsapp || !r.profile.birth_date)
    ) {
      await window.vhCompleteProfileScreen(r);
    }
    return r;
  };
})();

// ==================== 2. FASE 2A (TELAS) ====================
// VilaHair - Fase 2A (telas)
// Meu cadastro e dependentes (cliente), aba Clientes e aba Pendências (equipe).
// Precisa ser carregado depois do fase2.js.
(function () {
  const esc = window.vhEsc;
  const BR = window.vhBR;
  const money = (v) => window.fmtBRL(v);

  async function resync(st) {
    if (window.sb && window.VH_AUTH?.mode === "supabase") {
      await window.syncFromSupabase(st, window.VH_AUTH);
    }
  }

  function bootstrapTimingEnabled() {
    return !!window.vhBootDiag?.();
  }

  async function resetPasswordRequest(userId) {
    if (!window.sb || !userId) return { success: false, message: "Sessão/usuário inválido; o reset não foi enviado." };
    const { data, error } = await window.sb.functions.invoke("reset-password", { body: { userId } });
    if (error) return { success: false, message: "Falha na Edge Function: " + (error.message || "resposta inválida") };
    if (!data || data.ok !== true) return { success: false, message: data?.error || "A Edge Function não confirmou o reset." };
    return { success: true, message: "Reset de senha concluído. A pessoa deve entrar com a senha padrão e criar uma nova." };
  }
  window.vhResetPasswordRequest = resetPasswordRequest;

  // ---------- Troca de e-mail (cliente: própria conta; equipe: qualquer cliente) ----------
  function openEmailModal(st, target, ctx) {
    const self = !target;
    window.openModal(`
      <h2>Trocar e-mail</h2>
      <p class='muted' style='margin-bottom:10px;'>${self ? "Digite o novo e-mail e a sua senha atual." : `Novo e-mail de ${esc(target.name)}. Atual: ${esc(target.email)}.`} A troca vale na hora, sem e-mail de confirmação, e fica registrada.</p>
      <div class='field'><label>Novo e-mail</label><input type='email' id='emNew' /></div>
      ${self ? `<div class='field'><label>Senha atual</label><input type='password' id='emPass' autocomplete='current-password' /></div>` : ""}
      <div class='row'>
        <button class='primary' id='emSave'>Trocar e-mail</button>
        <button class='ghost' onclick='closeModal()'>Cancelar</button>
      </div>
    `);
    document.getElementById("emSave").onclick = async () => {
      const newEmail = document.getElementById("emNew").value.trim();
      const password = self
        ? document.getElementById("emPass").value
        : undefined;
      if (!newEmail) return window.toast("Informe o novo e-mail.");
      if (self && !password) return window.toast("Informe a sua senha atual.");
      const btn = document.getElementById("emSave");
      btn.disabled = true;
      const body = self
        ? { newEmail, password }
        : { userId: target.id, newEmail };
      const r = await window.vhInvoke("change-email", body);
      btn.disabled = false;
      if (!r.ok) return window.toast(r.message);
      window.closeModal();
      if (self) {
        await window.sb.auth.refreshSession();
        ctx.onEmailChanged && ctx.onEmailChanged(newEmail);
        window.toast(
          "E-mail alterado. Use o novo e-mail para entrar da próxima vez.",
        );
      } else {
        window.toast("E-mail alterado.");
      }
      await resync(st);
      ctx.persist();
    };
  }

  // ---------- Cliente: Meu cadastro e dependentes ----------
  window.vhRenderProfileTab = (view, st, client, ctx) => {
    const p = window.VH_AUTH.profile;
    const deps = (st.myDependents || []).filter((d) => !d.deleted_at);
    const today = window.todayISO();

    view.innerHTML = `
      <div class='grid-2'>
        <div class='card'>
          <h2>Meu cadastro</h2>
          <div class='field'><label>Nome completo</label><input id='pfName' value='${esc(client.name)}' /></div>
          <div class='field'><label>WhatsApp (com DDD)</label><input id='pfWhats' value='${esc(client.whatsapp)}' /></div>
          <div class='field'><label>Data de nascimento</label><input type='date' id='pfBirth' max='${today}' value='${esc(p.birth_date || "")}' /></div>
          <div class='row'>
            <button class='primary' id='pfSave'>Salvar</button>
            <button id='pfEmail'>Trocar e-mail</button>
          </div>
          <p class='muted' style='margin-top:8px;'>E-mail atual: ${esc(client.email)}</p>
          <h3>Privacidade e solicitações</h3>
          <p class='muted'>Você pode solicitar acesso, correção, informação sobre uso/compartilhamento, retirada do consentimento de marketing ou análise de exclusão pelos canais oficiais de atendimento VilaHair. A retenção de registros legais pode limitar a eliminação imediata.</p>
          <div class='row'><a class='ghost' href='${esc(window.vhPrivacyPageUrl())}' target='_blank' rel='noopener noreferrer'>Ver aviso de privacidade</a><button type='button' id='privacyRequestBtn'>Copiar modelo de solicitação</button></div>
        </div>
        <div class='card'>
          <h2>Dependentes</h2>
          <div class='field'><label>Nome completo</label><input id='depName' /></div>
          <div class='field'><label>Data de nascimento</label><input type='date' id='depBirth' max='${today}' /></div>
          <button class='primary' id='depAdd'>+ Adicionar dependente</button>
          <h3>Cadastrados</h3>
          ${
            deps
              .map(
                (
                  d,
                ) => `<div class='item-box row' style='justify-content:space-between;'>
                  <div><strong>${esc(d.full_name)}</strong><div class='muted'>Nascimento: ${BR(d.birth_date)}</div></div>
                  <button type='button' class='danger hold-btn' data-hold-action='vhRemDep' data-arg1='${esc(d.id)}'><span class='hold-fill'></span><span class='hold-label'>Deslize para excluir</span><span class='hold-thumb' aria-hidden='true'>›</span></button>
                </div>`,
              )
              .join("") || `<p class='muted'>Nenhum dependente.</p>`
          }
        </div>
      </div>`;

    window.bindHoldButtons(view);

    view.querySelector("#privacyRequestBtn")?.addEventListener("click", async () => {
      const body = `Solicitação de privacidade VilaHair\nTipo: [acesso/correção/informação/revogação de marketing/exclusão/outro]\nNome de cadastro: ${client.name}\nE-mail: ${client.email}\n\nDescreva o pedido. Não inclua senha ou códigos de autenticação.`;
      try {
        await navigator.clipboard.writeText(body);
        window.toast("Modelo copiado. Envie pelo canal oficial de atendimento da barbearia.");
      } catch {
        window.open(`mailto:?subject=${encodeURIComponent("Solicitação de privacidade VilaHair")}&body=${encodeURIComponent(body)}`, "_blank", "noopener,noreferrer");
        window.toast("Use o canal oficial de atendimento da barbearia. Não envie senha ou código TOTP.");
      }
    });

    view.querySelector("#pfSave").onclick = async (event) => {
      event.preventDefault();
      const btn = view.querySelector("#pfSave");
      if (btn.disabled) return;
      const name = view.querySelector("#pfName").value.trim();
      const whats = view.querySelector("#pfWhats").value;
      const birth = view.querySelector("#pfBirth").value;
      if (name.length < 3) return window.toast("Informe seu nome completo.");
      if (!window.vhNormPhone(whats))
        return window.toast("Informe um WhatsApp válido, com DDD.");
      if (!birth) return window.toast("Informe sua data de nascimento.");
      if (!window.sb || window.VH_AUTH?.mode !== "supabase")
        return window.toast("Não foi possível salvar: sessão do Supabase indisponível.");

      const originalLabel = btn.textContent;
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      btn.textContent = "Salvando…";
      try {
        const { error } = await window.sb.rpc("update_my_profile", {
          p_name: name,
          p_whatsapp: whats,
          p_birth: birth,
        });
        if (error) {
          window.toast("Não foi possível salvar o cadastro: " + error.message);
          return;
        }
        p.full_name = name;
        p.whatsapp = window.vhNormPhone(whats);
        p.birth_date = birth;
        ctx.onProfileSaved({ name, whatsapp: p.whatsapp });
        window.toast("Cadastro atualizado com sucesso.");
        ctx.persist();
      } catch (error) {
        window.toast("Falha de conexão ao salvar o cadastro. Tente novamente.");
      } finally {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = originalLabel;
      }
    };

    view.querySelector("#pfEmail").onclick = () =>
      openEmailModal(st, null, {
        persist: ctx.persist,
        onEmailChanged: (e) => {
          client.email = e;
        },
      });

    view.querySelector("#depAdd").onclick = async () => {
      const name = view.querySelector("#depName").value.trim();
      const birth = view.querySelector("#depBirth").value;
      if (name.length < 3)
        return window.toast("Informe o nome completo do dependente.");
      if (!birth || birth > today)
        return window.toast("Informe a data de nascimento do dependente.");
      const { data, error } = await window.sb
        .from("dependents")
        .insert({
          owner_id: window.VH_AUTH.user.id,
          full_name: name,
          birth_date: birth,
        })
        .select()
        .single();
      if (error)
        return window.toast("Erro ao salvar dependente: " + error.message);
      st.myDependents = [...(st.myDependents || []), data];
      ctx.onDependentsChanged();
      ctx.persist("Dependente adicionado.");
    };

    window.vhRemDep = async (id) => {
      const d = deps.find((x) => String(x.id) === String(id));
      if (!d) return;
      const ok = window.confirm(
        `Excluir ${d.full_name}? Os agendamentos futuros dele serão cancelados. O histórico de atendimentos fica guardado.`,
      );
      if (!ok) return;
      const r = await window.vhInvoke("delete-dependent", { dependentId: id });
      if (!r.ok) return window.toast(r.message);
      await resync(st);
      ctx.onDependentsChanged();
      const message = r.data && r.data.cancelled
        ? `Dependente excluído. ${r.data.cancelled} agendamento(s) futuro(s) ajustado(s).`
        : "Dependente excluído.";
      ctx.persist(message);
      return { success: true, message };
    };
  };

  // ---------- Equipe: aba Clientes ----------
  function openClientCard(st, c, ctx) {
    const deps = (st.dependentsAll || []).filter((d) => d.owner_id === c.id);
    const nameOf = (id) =>
      (st.services.find((s) => String(s.id) === String(id)) || {}).name ||
      "Serviço";
    const hist = st.appointments
      .filter((a) => a.clientId === c.id)
      .sort((a, b) =>
        `${b.date}${b.start}`.localeCompare(`${a.date}${a.start}`),
      )
      .slice(0, 30);

    const controlBox = (personId, isDependent, blocked, allowRepeat, label) => `
      <div class='item-box' data-ctrl-person='${esc(personId)}' data-is-dep='${isDependent ? "1" : "0"}' style='margin-top:8px;'>
        <div class='row' style='justify-content:space-between; margin-bottom:6px;'>
          <strong>Controles: ${esc(label)}</strong>
          <div>
            ${blocked ? `<span class='badge danger'>Bloqueado</span>` : `<span class='badge ok'>Ativo</span>`}
            ${allowRepeat ? `<span class='badge gold'>Repetição liberada</span>` : ""}
          </div>
        </div>
        <div class='client-control-toggles'>
          ${window.elasticToggleHTML(`ctrl_block_${esc(personId)}`, blocked, "Bloquear novos agendamentos")}
          ${window.elasticToggleHTML(`ctrl_repeat_${esc(personId)}`, allowRepeat, "Permitir repetir serviço")}
          ${window.elasticToggleHTML(`ctrl_cancel_${esc(personId)}`, false, "Cancelar futuros ao bloquear")}
        </div>
        <div class='row client-control-save-row'>
          <input type='text' class='ctrl-reason' placeholder='Motivo do bloqueio (opcional)' />
          <button class='primary ctrl-save'>Salvar controle</button>
        </div>
      </div>`;

    window.openModal(`
      <h2>${esc(c.name)}</h2>
      <div class='muted' style='margin-bottom:10px;'>
        E-mail: ${esc(c.email)}<br/>
        WhatsApp: ${esc(c.whatsapp || "não informado")}<br/>
        Nascimento: ${c.birthDate ? BR(c.birthDate) : "não informado"}
      </div>
      ${controlBox(c.id, false, Boolean(c.booking_blocked ?? c.bookingBlocked), Boolean(c.allow_repeat_service ?? c.allowRepeatService), "Titular")}
      <h3>Dependentes</h3>
      ${
        deps
          .map(
            (d) => `<div class='item-box'>
              <strong>${esc(d.full_name)}</strong>${d.deleted_at ? ` <span class='badge danger'>Perfil excluído</span>` : ""}
              <div class='muted'>Nascimento: ${BR(d.birth_date)}</div>
              ${d.deleted_at ? "" : controlBox(d.id, true, !!d.booking_blocked, !!d.allow_repeat_service, d.full_name)}
            </div>`,
          )
          .join("") || `<p class='muted'>Sem dependentes.</p>`
      }
      <h3>Últimos atendimentos</h3>
      <div style='max-height:34vh;overflow:auto;'>
        ${
          hist
            .map(
              (a) => `<div class='item-box'>
                <strong class='tabular'>${BR(a.date)} ${esc(a.start)}</strong> • ${esc(a.status)} • ${money(a.total)}${a.status === "concluido" ? ` • ${window.vhPayLabel(a.paymentMethod)}` : ""}
                <div class='muted'>${(a.items || [])
                  .map(
                    (it) =>
                      `${esc(it.personName || c.name)}${window.vhDeletedTag(st, it.personKey)}: ${esc(nameOf(it.serviceId))}`,
                  )
                  .join(" • ")}</div>
              </div>`,
            )
            .join("") || `<p class='muted'>Sem atendimentos.</p>`
        }
      </div>
      <div class='row' style='margin-top:12px;'>
        <button id='ccEmail'>Trocar e-mail</button>
        <button class='ghost' onclick='closeModal()'>Fechar</button>
      </div>
    `);
    document.getElementById("ccEmail").onclick = () =>
      openEmailModal(st, c, ctx);

    window.bindElasticToggles(document.getElementById("modalBox"));
    document.querySelectorAll("#modalBox [data-ctrl-person]").forEach((box) => {
      box.querySelector(".ctrl-save").onclick = async () => {
        if (!window.sb || window.VH_AUTH?.mode !== "supabase")
          return window.toast("Disponível apenas no modo Supabase.");
        const personId = box.dataset.ctrlPerson;
        const isDependent = box.dataset.isDep === "1";
        const blocked = box.querySelector(`[data-target="ctrl_block_${CSS.escape(personId)}"]`).getAttribute("aria-pressed") === "true";
        const allowRepeat = box.querySelector(`[data-target="ctrl_repeat_${CSS.escape(personId)}"]`).getAttribute("aria-pressed") === "true";
        const cancelFuture = box.querySelector(`[data-target="ctrl_cancel_${CSS.escape(personId)}"]`).getAttribute("aria-pressed") === "true";
        const reason = box.querySelector(".ctrl-reason").value.trim() || null;

        const btn = box.querySelector(".ctrl-save");
        btn.disabled = true;
        const { error } = await window.sb.rpc("set_person_booking_controls", {
          p_person_id: personId,
          p_is_dependent: isDependent,
          p_blocked: blocked,
          p_reason: reason,
          p_allow_repeat: allowRepeat,
          p_cancel_future: blocked && cancelFuture,
        });
        btn.disabled = false;
        if (error) return window.toast("Erro ao salvar controle: " + error.message);
        await resync(st);
        const refreshed = st.clients.find((x) => x.id === c.id) || c;
        ctx.persist("Controles atualizados.");
        openClientCard(st, refreshed, ctx);
      };
    });
  }

  window.vhRenderClientsTab = (view, st, ctx) => {
    view.innerHTML = `
      <div class='card'>
        <h2>Novo cliente</h2>
        <p class='muted' style='margin-bottom:10px;'>Informe nome e e-mail. O cliente entra com a senha padrão, cria uma senha nova e depois completa o WhatsApp e a data de nascimento.</p>
        <div class='row'>
          <input id='ncName' placeholder='Nome' style='flex:1;' />
          <input id='ncEmail' type='email' placeholder='E-mail' style='flex:1;' />
          <button class='primary' id='ncAdd'>Criar acesso</button>
        </div>
      </div>
      <div class='card'>
        <h2>Clientes</h2>
        <div class='row' style='margin-bottom:10px;'>
          <input id='clSearch' placeholder='Buscar por nome, WhatsApp ou e-mail' style='flex:1;' />
        </div>
        <div id='clList'></div>
      </div>`;

    const row = (c) => {
      const nDeps = (st.dependentsAll || []).filter(
        (d) => d.owner_id === c.id && !d.deleted_at,
      ).length;
      return `<div class='item-box row' style='justify-content:space-between;'>
        <div>
          <strong>${esc(c.name)}</strong>
          <div class='muted'>${esc(c.email)} • ${esc(c.whatsapp || "sem WhatsApp")} • ${c.birthDate ? BR(c.birthDate) : "sem nascimento"}${nDeps ? ` • ${nDeps} dependente(s)` : ""}</div>
        </div>
        <div class='row'>
          <button data-card='${esc(c.id)}'>Ver cadastro</button>
          <button class='ghost' data-mail='${esc(c.id)}'>Trocar e-mail</button>
        </div>
      </div>`;
    };

    const drawList = () => {
      const q = view.querySelector("#clSearch").value.trim().toLowerCase();
      const all = st.clients.filter(
        (c) =>
          !q ||
          [c.name, c.whatsapp, c.email].join(" ").toLowerCase().includes(q),
      );
      const list = all.slice(0, 60);
      view.querySelector("#clList").innerHTML =
        (list.map(row).join("") ||
          `<p class='muted'>Nenhum cliente encontrado.</p>`) +
        (all.length > list.length
          ? `<p class='muted'>Mostrando ${list.length} de ${all.length}. Use a busca.</p>`
          : "");
      view.querySelectorAll("[data-card]").forEach((b) => {
        b.onclick = () =>
          openClientCard(
            st,
            st.clients.find((c) => c.id === b.dataset.card),
            ctx,
          );
      });
      view.querySelectorAll("[data-mail]").forEach((b) => {
        b.onclick = () =>
          openEmailModal(
            st,
            st.clients.find((c) => c.id === b.dataset.mail),
            ctx,
          );
      });
    };
    view.querySelector("#clSearch").oninput = drawList;
    drawList();

    view.querySelector("#ncAdd").onclick = async () => {
      const name = view.querySelector("#ncName").value.trim();
      const email = view.querySelector("#ncEmail").value.trim();
      if (name.length < 3) return window.toast("Informe o nome completo.");
      if (!email) return window.toast("Informe o e-mail.");
      const btn = view.querySelector("#ncAdd");
      btn.disabled = true;
      const r = await window.vhInvoke("create-client", { name, email });
      btn.disabled = false;
      if (!r.ok) return window.toast(r.message);
      window.addLogEntry(st, {
        type: "cadastro",
        actor: ctx.actor,
        message: `${ctx.actor === "admin" ? "Admin" : ctx.staffName} criou o acesso de ${name}.`,
      });
      await resync(st);
      ctx.persist("Cliente criado. Passe a senha padrão de cliente a ele.");
    };
  };

  // ---------- Equipe: aba Pendências (aniversários) ----------
  window.vhRenderBirthdayTabLegacy = (view, st, ctx) => {
    const today = window.todayISO();
    const barber = ctx.barber;
    const all = window.vhBirthdays(st, today, 7);
    const operational = (st.pendingItems || []).filter((p) =>
      p.status === "pendente" && (!barber || !p.barber_id || p.barber_id === barber.id),
    );
    const waitingAppointments = (st.appointments || []).filter((a) =>
      ["aguardando_preco", "aguardando_pagamento"].includes(a.status) &&
      (!barber || (a.items || []).some((i) => i.barberId === barber.id)),
    );
    const list = barber
      ? all.filter((i) => !window.vhBirthdayDone(st, i, barber.id))
      : all;
    let filterBarber = "";

    const when = (i) =>
      i.daysAhead === 0
        ? "Hoje"
        : i.daysAhead === 1
          ? "Amanhã"
          : BR(i.occurrence);

    const itemHtml = (i) => {
      const pending = !barber
        ? st.barbers.filter((b) => !window.vhBirthdayDone(st, i, b.id))
        : [];
      return `<div class='item-box row' style='justify-content:space-between;'>
        <div>
          <strong>${esc(i.name)}</strong>
          ${i.kind === "d" ? `<span class='badge'>Dependente de ${esc(i.ownerName)}</span>` : ""}
          <span class='badge gold'>${when(i)}</span>
          <div class='muted'>Faz ${i.turning} anos • ${BR(i.birth)}${i.whatsapp ? "" : " • sem WhatsApp"}</div>
          ${!barber ? `<div class='muted'>Falta resolver: ${esc(pending.map((b) => b.name).join(", ") || "ninguém")}</div>` : ""}
        </div>
        <div class='row'>
          <button data-wa='${esc(i.subject)}|${esc(i.occurrence)}' ${i.whatsapp ? "" : "disabled"}>Mensagem</button>
          ${barber ? `<button class='ok' data-done='${esc(i.subject)}|${esc(i.occurrence)}'>Concluído</button>` : ""}
        </div>
      </div>`;
    };

    const settingsCard = !barber
      ? (() => {
          const cfg = (st.settings && st.settings.birthday_message) || {};
          const dm = window.vhDefaultBirthdayMsg;
          return `<div class='card'>
            <h2>Mensagem de aniversário</h2>
            <p class='muted' style='margin-bottom:8px;'>Use {nome} para o nome e {dependente} para o dependente. A mensagem do dependente vai para o WhatsApp do titular.</p>
            <div class='field'><label>Mensagem para o cliente</label><textarea id='bmClient' rows='2'>${esc(cfg.client || dm.client)}</textarea></div>
            <div class='field'><label>Mensagem para o dependente</label><textarea id='bmDep' rows='2'>${esc(cfg.dependent || dm.dependent)}</textarea></div>
            <button class='primary' id='bmSave'>Salvar mensagens</button>
          </div>`;
        })()
      : "";

    view.innerHTML = `
      <div class='card'>
        <h2><span>Pendências: aniversariantes (hoje e próximos 6 dias)</span>
          ${!barber ? `<select id='pdBarber'><option value=''>Todos os barbeiros</option>${st.barbers.map((b) => `<option value='${esc(b.id)}'>${esc(b.name)}</option>`).join("")}</select>` : ""}
        </h2>
        <div id='pdList'></div>
      </div>
      <div class='card'>
        <h2>Ações operacionais</h2>
        <div id='pdOps'></div>
      </div>
      ${settingsCard}`;

    const draw = () => {
      let rows = list;
      if (!barber && filterBarber)
        rows = all.filter((i) => !window.vhBirthdayDone(st, i, filterBarber));
      view.querySelector("#pdList").innerHTML =
        rows.map(itemHtml).join("") ||
        `<p class='muted'>Nenhuma pendência.</p>`;
      view.querySelector("#pdOps").innerHTML = [
        ...waitingAppointments.map((a) => {
          const label = a.status === "aguardando_preco" ? "Confirmar preço" : "Confirmar pagamento";
          const first = (a.items || [])[0] || {};
          return `<div class='item-box row' style='justify-content:space-between;'><div><strong>${esc(label)}</strong> • ${esc(a.clientName)}<div class='muted'>${BR(a.date)} ${esc(a.start)} — ${esc(first.serviceId || "Serviço")}</div></div><div class='row'>${a.status === "aguardando_preco" ? `<button class='primary' data-price='${esc(a.id)}'>Informar preço</button><button class='danger' data-price-reject='${esc(a.id)}'>Recusar</button>` : `<button class='primary' data-payment='${esc(a.id)}'>Confirmar adiantamento</button>`}</div></div>`;
        }),
        ...operational.map((p) => {
          if (p.type === "fixed_slot_closed") {
            const occ = p.payload?.occurrence_id || "";
            return `<div class='item-box row' style='justify-content:space-between;'><div><strong>Horário fixo fechado</strong><div class='muted'>${esc(p.payload?.client_name || "Cliente")} • ${BR(p.payload?.date)} ${esc(p.payload?.start_time || "")}</div></div><div class='row'><button class='ok' data-fixed-accept='${esc(occ)}' data-fixed-pending='${esc(p.id)}'>Aceitar</button><button class='danger' data-fixed-decline='${esc(occ)}' data-fixed-pending='${esc(p.id)}'>Recusar</button></div></div>`;
          }
          return `<div class='item-box row' style='justify-content:space-between;'><div><strong>${esc(p.type || "Pendência")}</strong><div class='muted'>${esc(p.payload?.message || p.payload?.description || "Ação operacional pendente")}</div></div><button class='ok' data-opdone='${esc(p.id)}'>Concluído</button></div>`;
        }),
      ].join("") || `<p class='muted'>Nenhuma ação operacional pendente.</p>`;
      const find = (key) => {
        const [subject, occ] = key.split("|");
        return all.find((i) => i.subject === subject && i.occurrence === occ);
      };
      view.querySelectorAll("[data-price-reject]").forEach((b) => {
        b.onclick = async () => {
          const a = waitingAppointments.find((x) => x.id === b.dataset.priceReject);
          if (!a) return;
          window.openModal(`<h2>Recusar solicitação de preço</h2><p class='muted'>O cliente poderá ver o motivo informado.</p><div class='field'><label>Motivo</label><textarea id='priceRejectReason' maxlength='500' rows='4' required></textarea></div><div class='row'><button class='danger' id='priceRejectSave'>Recusar atendimento</button><button class='ghost' onclick='closeModal()'>Voltar</button></div>`);
          document.getElementById('priceRejectSave').onclick = async () => {
            const reason = document.getElementById('priceRejectReason').value.trim();
            if (!reason) return window.toast('Informe o motivo da recusa.');
            if (window.sb) {
              const { error } = await window.sb.rpc('staff_reject_appointment_price', { p_appointment_id: a.id, p_reason: reason });
              if (error) return window.toast('Erro ao recusar: ' + error.message);
            }
            a.status = 'cancelado'; a.priceRejectionReason = reason;
            window.closeModal(); ctx.persist('Solicitação recusada com motivo.');
          };
        };
      });
      view.querySelectorAll("[data-price]").forEach((b) => {
        b.onclick = () => {
          const a = waitingAppointments.find((x) => x.id === b.dataset.price);
          const it = a?.items?.[0];
          if (!a || !it) return;
          window.openModal(`<h2>Confirmar preço</h2><p>${esc(a.clientName)} • ${BR(a.date)} ${esc(a.start)}</p><div class='field'><label>Preço final</label><input id='confirmPrice' type='number' min='0' step='0.01' value='${Number(it.price || 0)}' /></div><div class='row'><button class='primary' id='confirmPriceSave'>Confirmar</button><button class='ghost' onclick='closeModal()'>Cancelar</button></div>`);
          document.getElementById("confirmPriceSave").onclick = async () => {
            const price = Number(document.getElementById("confirmPrice").value);
            if (!Number.isFinite(price) || price < 0) return window.toast("Informe um preço válido.");
            const items = a.items.map((x, idx) => idx === 0 ? { ...x, price } : x);
            const total = items.reduce((sum, x) => sum + Number(x.price || 0), 0);
            const patch = { items, total, status: "agendado" };
            if (window.sb) { const { error } = await window.sb.rpc("staff_confirm_appointment_price", { p_appointment_id: a.id, p_items: items, p_total: total, p_needs_advance: false, p_advance_required: 0 }); if (error) return window.toast("Erro ao confirmar preço: " + error.message); }
            Object.assign(a, patch);
            window.closeModal(); ctx.persist("Preço confirmado.");
          };
        };
      });
      view.querySelectorAll("[data-payment]").forEach((b) => {
        b.onclick = async () => {
          const a = waitingAppointments.find((x) => x.id === b.dataset.payment);
          if (!a) return;
          const pay = await window.vhAskPayment(a);
          if (!pay) return;
          const amount = Number(a.advanceRequired || 0);
          const payBy = window.VH_AUTH?.profile?.full_name || "Equipe";
          const confirmedAt = new Date().toISOString();
          const items = a.items.map((it) => ({ ...it, advancePaid: amount, advancePaymentMethod: pay, advanceConfirmedAt: confirmedAt, advanceConfirmedBy: payBy }));
          if (window.sb) { const { error } = await window.sb.rpc("staff_confirm_appointment_advance", { p_appointment_id: a.id, p_amount: amount, p_payment_method: pay }); if (error) return window.toast("Erro ao confirmar pagamento: " + error.message); }
          Object.assign(a, { status: "agendado", paymentMethod: pay, advancePaid: amount, advanceConfirmedAt: confirmedAt, advanceConfirmedBy: payBy, items }); ctx.persist("Pagamento confirmado.");
        };
      });
      view.querySelectorAll("[data-opdone]").forEach((b) => {
        b.onclick = async () => {
          const p = operational.find((x) => x.id === b.dataset.opdone);
          if (!p) return;
          if (window.sb) { const { error } = await window.sb.from("pending_items").update({ status: "concluido", resolved_at: new Date().toISOString(), resolved_by: window.VH_AUTH?.profile?.full_name || "Equipe" }).eq("id", p.id); if (error) return window.toast("Erro ao concluir pendência: " + error.message); }
          p.status = "concluido"; ctx.persist("Pendência concluída.");
        };
      });
      const decideFixed = async (occId, pendingId, accept) => {
        if (!occId) return window.toast("Ocorrência não encontrada.");
        if (window.sb) {
          const { error } = await window.sb.rpc("staff_decide_fixed_slot_occurrence", { p_occurrence_id: occId, p_accept: accept });
          if (error) return window.toast("Erro ao responder horário fixo: " + error.message);
        }
        const p = operational.find((x) => x.id === pendingId);
        if (p) p.status = "concluido";
        ctx.persist(accept ? "Ocorrência aceita." : "Ocorrência recusada.");
      };
      view.querySelectorAll("[data-fixed-accept]").forEach((b) => { b.onclick = () => decideFixed(b.dataset.fixedAccept, b.dataset.fixedPending, true); });
      view.querySelectorAll("[data-fixed-decline]").forEach((b) => { b.onclick = () => decideFixed(b.dataset.fixedDecline, b.dataset.fixedPending, false); });
      view.querySelectorAll("[data-wa]").forEach((b) => {
        b.onclick = () => {
          const i = find(b.dataset.wa);
          if (i)
            window.open(
              window.whatsappLink(i.whatsapp, window.vhBirthdayMessage(st, i)),
              "_blank",
            );
        };
      });
      view.querySelectorAll("[data-done]").forEach((b) => {
        b.onclick = async () => {
          const i = find(b.dataset.done);
          if (!i) return;
          const row = {
            subject: i.subject,
            occurrence: i.occurrence,
            barber_id: barber.id,
            action: "done",
          };
          if (window.sb && window.VH_AUTH?.mode === "supabase") {
            const { error } = await window.sb
              .from("birthday_resolutions")
              .upsert(row);
            if (error)
              return window.toast("Erro ao concluir: " + error.message);
          }
          st.birthdayDone = [...(st.birthdayDone || []), row];
          window.saveLocalState(st);
          ctx.persist();
        };
      });
    };
    draw();

    if (!barber) {
      view.querySelector("#pdBarber").onchange = (e) => {
        filterBarber = e.target.value;
        draw();
      };
      view.querySelector("#bmSave").onclick = async () => {
        const value = {
          client: view.querySelector("#bmClient").value.trim(),
          dependent: view.querySelector("#bmDep").value.trim(),
        };
        if (!value.client || !value.dependent)
          return window.toast("Preencha as duas mensagens.");
        if (window.sb && window.VH_AUTH?.mode === "supabase") {
          const { error } = await window.sb
            .from("app_settings")
            .upsert({
              key: "birthday_message",
              value,
              updated_at: new Date().toISOString(),
            });
          if (error) return window.toast("Erro ao salvar: " + error.message);
        }
        st.settings = { ...(st.settings || {}), birthday_message: value };
        ctx.persist("Mensagens salvas.");
      };
    }
  };
  window.vhRenderPendingTab = (view, st, ctx) => {
    const barber = ctx.barber || null;
    const today = window.todayISO();
    const birthdayRows = window.vhBirthdays(st, today, 7);
    const operational = (st.pendingItems || []).filter((p) => p.status === "pendente" && (!barber || !p.barber_id || p.barber_id === barber.id));
    const waiting = (st.appointments || []).filter((a) => ["aguardando_preco", "aguardando_pagamento"].includes(a.status) && (!barber || (a.items || []).some((i) => i.barberId === barber.id)));
    const transfers = (st.transferProposals || []).filter(p => p.status === "pendente" && (!barber || p.to_barber_id === barber.id));
    const transferAppts = (st.appointments || []).filter(a => ["agendado", "aguardando_preco", "aguardando_pagamento"].includes(a.status) && (!barber || (a.items || []).some(i => i.barberId === barber.id)));
    view.innerHTML = `<div class="card"><h2>Pendências</h2><div id="vhPendBirthdays"></div></div><div class="card"><h2>Ações operacionais <button class="ghost" id="expirePendingNow">Expirar vencidas</button></h2><div id="vhPendOps"></div></div><div class="card"><h2>Transferir / trocar atendimento</h2><div class="grid-3"><select id="transferAppt"><option value="">Atendimento</option>${transferAppts.map(a=>`<option value="${esc(a.id)}">${esc(a.clientName)} • ${BR(a.date)} ${esc(a.start)}</option>`).join("")}</select><select id="transferBarber"><option value="">Novo barbeiro</option>${(st.barbers||[]).filter(b=>b.active!==false && !b.booking_blocked).map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select><select id="swapAppt"><option value="">Sem troca casada</option>${transferAppts.map(a=>`<option value="${esc(a.id)}">${esc(a.clientName)} • ${BR(a.date)} ${esc(a.start)}</option>`).join("")}</select></div><button class="primary" id="transferCreate">Propor</button><div id="transferInbox"></div></div>`;
    const bHost = view.querySelector("#vhPendBirthdays");
    const done = (i) => window.vhBirthdayDone(st, i, barber?.id);
    const bRows = birthdayRows.filter((i) => !barber || !done(i));
    bHost.innerHTML = bRows.map((i) => `<div class="item-box row" style="justify-content:space-between"><div><strong>${esc(i.name)}</strong><span class="badge gold">${i.daysAhead === 0 ? "Hoje" : i.daysAhead === 1 ? "Amanhã" : BR(i.occurrence)}</span><div class="muted">${i.whatsapp ? "WhatsApp disponível" : "Sem WhatsApp"}</div></div><div class="row"><button data-bday-wa="${esc(i.subject)}|${esc(i.occurrence)}" ${i.whatsapp ? "" : "disabled"}>Mensagem</button>${barber ? `<button class="ok" data-bday-done="${esc(i.subject)}|${esc(i.occurrence)}">Concluído</button>` : ""}</div></div>`).join("") || `<p class="muted">Sem aniversários pendentes.</p>`;
    view.querySelector("#vhPendOps").innerHTML = [...waiting.map((a) => `<div class="item-box row" style="justify-content:space-between"><div><strong>${a.status === "aguardando_preco" ? "Confirmação de preço" : "Confirmação de pagamento"}</strong> • ${esc(a.clientName)}<div class="muted">${BR(a.date)} ${esc(a.start)}</div></div><button class="primary" data-appt-action="${esc(a.id)}">${a.status === "aguardando_preco" ? "Informar preço" : "Confirmar pagamento"}</button></div>`), ...operational.map((p) => `<div class="item-box row" style="justify-content:space-between"><div><strong>${esc(p.type)}</strong><div class="muted">${esc(p.payload?.message || p.payload?.description || "Pendência operacional")}</div></div><button class="ok" data-pending-done="${esc(p.id)}">Concluído</button></div>`)].join("") || `<p class="muted">Nenhuma ação operacional pendente.</p>`;
    view.querySelector("#expirePendingNow").onclick = async () => { if (!window.sb) return window.toast("Conecte ao Supabase."); const { data, error } = await window.sb.rpc("expire_pending_appointments"); if (error) return window.toast("Erro ao expirar pendências: " + error.message); ctx.persist(`${Number(data || 0)} pendência(s) expirada(s).`); };
    view.querySelector("#transferCreate").onclick = async () => { const apptId=view.querySelector("#transferAppt").value,toBarber=view.querySelector("#transferBarber").value,swapId=view.querySelector("#swapAppt").value||null; if(!apptId||!toBarber)return window.toast("Selecione atendimento e barbeiro."); if(swapId===apptId)return window.toast("Escolha outro atendimento para a troca."); if(!window.sb)return window.toast("A transferência exige conexão com o Supabase."); const {data,error}=await window.sb.rpc("staff_propose_transfer",{p_appointment_id:apptId,p_to_barber_id:toBarber,p_swap_appointment_id:swapId}); if(error)return window.toast("Erro ao propor: "+error.message); if(data)st.transferProposals=[...(st.transferProposals||[]),data]; ctx.persist("Proposta enviada."); };
    view.querySelector("#transferInbox").innerHTML=transfers.map(p=>`<div class="item-box row" style="justify-content:space-between"><div><strong>${esc(p.type==="swap"?"Troca casada":"Transferência")}</strong><div class="muted">Atendimento ${esc(p.appointment_id)} • proposta por ${esc(p.proposed_by||"Equipe")}</div></div><div class="row"><button class="ok" data-transfer-accept="${esc(p.id)}">Aceitar</button><button class="danger" data-transfer-reject="${esc(p.id)}">Recusar</button></div></div>`).join("")||`<p class="muted">Nenhuma proposta recebida.</p>`;
    view.querySelectorAll("[data-transfer-accept],[data-transfer-reject]").forEach(btn=>btn.onclick=async()=>{const accepted=btn.hasAttribute("data-transfer-accept"),id=btn.dataset.transferAccept||btn.dataset.transferReject;const {error}=await window.sb.rpc("staff_decide_transfer",{p_proposal_id:id,p_accept:accepted});if(error)return window.toast("Erro ao responder: "+error.message);const row=(st.transferProposals||[]).find(x=>x.id===id);if(row)row.status=accepted?"aceito":"recusado";ctx.persist(accepted?"Transferência aceita.":"Proposta recusada.");});
    const findBirthday = (key) => { const [subject, occurrence] = key.split("|"); return birthdayRows.find((i) => i.subject === subject && i.occurrence === occurrence); };
    view.querySelectorAll("[data-bday-wa]").forEach((b) => b.onclick = () => { const i = findBirthday(b.dataset.bdayWa); if (i) window.open(window.whatsappLink(i.whatsapp, window.vhBirthdayMessage(st, i)), "_blank"); });
    view.querySelectorAll("[data-bday-done]").forEach((b) => b.onclick = async () => { const i = findBirthday(b.dataset.bdayDone); if (!i || !barber) return; const row = { subject: i.subject, occurrence: i.occurrence, barber_id: barber.id, action: "done" }; if (window.sb) { const { error } = await window.sb.from("birthday_resolutions").upsert(row); if (error) return window.toast("Erro ao concluir: " + error.message); } st.birthdayDone = [...(st.birthdayDone || []), row]; ctx.persist("Pendência concluída."); });
    view.querySelectorAll("[data-pending-done]").forEach((b) => b.onclick = async () => { const p = operational.find((x) => x.id === b.dataset.pendingDone); if (!p) return; if (window.sb) { const { error } = await window.sb.from("pending_items").update({ status: "concluido", resolved_at: new Date().toISOString(), resolved_by: window.VH_AUTH?.profile?.full_name || "Equipe" }).eq("id", p.id); if (error) return window.toast("Erro ao concluir: " + error.message); } p.status = "concluido"; ctx.persist("Pendência concluída."); });
    view.querySelectorAll("[data-appt-action]").forEach((b) => b.onclick = async () => { const a = waiting.find((x) => x.id === b.dataset.apptAction); if (!a) return; if (a.status === "aguardando_preco") { const first = a.items?.[0]; if (!first) return; window.openModal(`<h2>Confirmar preço</h2><div class="field"><label>Preço</label><input id="vhPrice" type="number" min="0" step="0.01" value="${Number(first.price || 0)}"></div><button class="primary" id="vhPriceSave">Confirmar</button>`); document.getElementById("vhPriceSave").onclick = async () => { const price = Number(document.getElementById("vhPrice").value); if (!Number.isFinite(price) || price < 0) return window.toast("Preço inválido."); const confirmedBy = window.VH_AUTH?.profile?.full_name || "Equipe"; const items = a.items.map((it, n) => n ? it : { ...it, price, priceConfirmedBy: confirmedBy, priceConfirmedAt: new Date().toISOString(), priceNeedsConfirmation: false }); const total = items.reduce((sum, it) => sum + Number(it.price || 0), 0); const special = window.vhSpecialDateFor(st, a.date); const includedAll = items.length > 0 && items.every((it) => window.vhServiceIncludedForPlan(st, a.clientId, it.serviceId, a.date)); const pct = special && (!includedAll || special.applies_to_monthly) ? Number(special.advance_percent || 0) : 0; const required = Math.round(total * pct) / 100; const status = required > Number(a.advancePaid || 0) ? "aguardando_pagamento" : "agendado"; const nextItems = items.map(it => ({ ...it, advanceRequired: required, advancePercent: pct })); const patch = { items: nextItems, total, status }; if (window.sb) { const { error } = await window.sb.rpc("staff_confirm_appointment_price", { p_appointment_id: a.id, p_items: nextItems, p_total: total, p_needs_advance: required > 0, p_advance_required: required }); if (error) return window.toast(error.message); } Object.assign(a, { ...patch, priceNeedsConfirmation: false, advanceRequired: required, advancePercent: pct }); window.closeModal(); ctx.persist(required > 0 ? "Preço confirmado; aguardando adiantamento." : "Preço confirmado."); }; } else { const method = await window.vhAskPayment(a); if (!method) return; const amount = Number(a.advanceRequired || a.total || 0); if (window.sb) { const { error } = await window.sb.rpc("staff_confirm_appointment_advance", { p_appointment_id: a.id, p_amount: amount, p_payment_method: method }); if (error) return window.toast(error.message); } Object.assign(a, { status: "agendado", advancePaid: amount, paymentMethod: method }); ctx.persist("Pagamento confirmado."); } });
  };
})();

// ==================== 3. PORTAL DO CLIENTE ====================
if (document.getElementById("clientOnboarding")) {
  (function () {
    let state = loadLocalState();
    let activeTab = "agendar";
    let client = null;
    let draft = { date: todayISO(), items: [] };

    function resolveClient(auth) {
      const id = auth?.user?.id || "cli-local";
      const name = auth?.profile?.full_name || auth?.user?.email || "Cliente";
      const whatsapp = auth?.profile?.whatsapp || "";
      client = {
        id,
        name,
        email: auth?.user?.email || "",
        whatsapp,
        dependents: window.vhMyDependents(state),
      };
      if (state.services.length && state.barbers.length) {
        draft.items = [
          {
            personKey: "owner",
            personName: client.name,
            serviceId: state.services[0].id,
            barberId: (state.barbers.find((b) => !b.booking_blocked) || state.barbers[0])?.id || "",
            start: "",
          },
        ];
      }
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
          [auth?.profile?.role, ...(auth?.profile?.roles || [])].filter(
            Boolean,
          ),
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
                  `<option value="${r}" ${r === "cliente" ? "selected" : ""}>${roleLabels[r] || r}</option>`,
              )
              .join("")}</select>`
          : "";
      ctrl.innerHTML = `
        <span class="badge gold">${client?.name || "Cliente"}</span>
        ${roleSwitcher}
        ${auth?.mode === "supabase" ? `<button class="ghost" id="btnLogout">Sair</button>` : `<span class="badge">Modo local</span>`}
      `;
      ctrl.querySelector("#roleSwitch")?.addEventListener("change", (e) => {
        const target = e.target.value;
        if (target === "admin") window.location.href = "./admin/";
        if (target === "barbeiro") window.location.href = "./barbeiro/";
      });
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
      window.vhRenderPortalNavigation({
        tabs,
        activeTab,
        mobilePrimary: ["agendar", "meus", "perfil"],
        onSelect: (key) => {
          activeTab = key;
          render();
        },
      });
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

        const blockedPeople = [];
        if (window.VH_AUTH?.profile?.booking_blocked) {
          blockedPeople.push(client.name);
        }
        for (const d of client.dependents || []) {
          const dep = (state.myDependents || []).find(
            (x) => String(x.id) === String(d.id),
          );
          if (dep?.booking_blocked) blockedPeople.push(d.name);
        }
        if (blockedPeople.length) {
          view.innerHTML = `<div class="card"><h2>Agendamento indisponível</h2><p>Não é possível realizar novos agendamentos devido bloqueio temporário, entre em contato com a administração.</p><div class="muted">Pessoa(s): ${blockedPeople.map(window.vhEsc).join(", ")}</div></div>`;
          return;
        }

        const activeFuture = state.appointments.find(
          (a) => a.clientId === client.id && a.status === "agendado",
        );
        draft.items.forEach((it, idx) => {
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
          const price = computeServicePrice(
            state,
            it.serviceId,
            draft.date,
          ).final;
          return { ...it, end, price };
        });
        const total = placed.reduce((s, p) => s + p.price, 0);
        const minStart =
          placed
            .map((p) => p.start)
            .filter(Boolean)
            .sort()[0] || "--:--";
        const maxEnd =
          placed
            .map((p) => p.end)
            .filter(Boolean)
            .sort()
            .slice(-1)[0] || "--:--";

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
                      <select class='d-srv' data-idx='${idx}' style='flex:1;'>${window
                        .vhServicesFor(state, it.barberId)
                        .map(
                          (s) =>
                            `<option value='${s.id}' ${it.serviceId === s.id ? "selected" : ""}>${s.name} — ${fmtBRL(computeServicePrice(state, s.id, draft.date).final)}</option>`,
                        )
                        .join("")}</select>
                      <select class="d-barb" data-idx="${idx}">${state.barbers.filter((b) => !b.booking_blocked).map((b) => `<option value="${b.id}" ${it.barberId === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select>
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
                <div class="label">${placed.some((p) => state.services.find((s) => s.id === p.serviceId)?.priceFrom) ? "Estimativa — preço sujeito à confirmação do barbeiro" : "Total previsto"}</div>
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
            barberId: (state.barbers.find((b) => !b.booking_blocked) || state.barbers[0])?.id || "",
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
            barberId: (state.barbers.find((b) => !b.booking_blocked) || state.barbers[0])?.id || "",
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
        view
          .querySelector("#btnConfirm")
          ?.addEventListener("click", async () => {
            const clash = window.vhFindIncompat(
              state,
              placed,
              draft.date,
              client.id,
              null,
            );
            if (clash.length) return toast(window.vhIncompatText(clash[0]));
            const hasPriceFrom = placed.some((p) => state.services.find((s) => s.id === p.serviceId)?.priceFrom);
            const special = window.vhSpecialDateFor(state, draft.date);
            const includedAll = placed.length > 0 && placed.every((it) => window.vhServiceIncludedForPlan(state, client.id, it.serviceId, draft.date));
            const advancePercent = special && (!includedAll || special.applies_to_monthly) ? Number(special.advance_percent || 0) : 0;
            const advanceAmount = Math.round(total * advancePercent) / 100;
            const appt = {
              id: "appt-" + Date.now(),
              clientId: client.id,
              clientName: client.name,
              whatsapp: client.whatsapp || "",
              date: draft.date,
              start: minStart,
              end: maxEnd,
              status: hasPriceFrom ? "aguardando_preco" : advanceAmount > 0 ? "aguardando_pagamento" : "agendado",
              priceNeedsConfirmation: hasPriceFrom,
              total,
              items: placed,
              specialDateId: special?.id || null,
              advanceRequired: advanceAmount,
              advancePercent,
              pendingExpiresHours: Number(special?.pending_expires_hours || 24),
              pendingCreatedAt: new Date().toISOString(),
              pendingExpiresAt: special ? new Date(Date.now() + Number(special.pending_expires_hours || 24) * 3600000).toISOString() : null,
            };
            if (window.sb) {
              const { error } = await window.sb.from("appointments").insert({
                id: appt.id,
                client_user_id: appt.clientId,
                client_id: String(appt.clientId),
                client_name: appt.clientName,
                whatsapp: appt.whatsapp,
                appt_date: appt.date,
                start_time: appt.start,
                end_time: appt.end,
                status: appt.status,
                total: appt.total,
                special_date_id: appt.specialDateId,
                advance_required: appt.advanceRequired,
                advance_percent: appt.advancePercent,
                pending_expires_at: appt.pendingExpiresAt,
                items: appt.items,
              });
              if (error) return toast("Erro ao salvar no Supabase: " + error.message);
              const includedItems = placed.filter((it) => window.vhServiceIncludedForPlan(state, client.id, it.serviceId, draft.date));
              if (includedItems.length) {
                const { data: planId, error: quotaError } = await window.sb.rpc("reserve_monthly_quotas", { p_client_id: client.id, p_service_ids: includedItems.map(it => String(it.serviceId)), p_appointment_id: appt.id });
                if (quotaError) {
                  await window.sb.from("appointments").delete().eq("id", appt.id);
                  return toast("Não foi possível reservar a franquia: " + quotaError.message);
                }
                if (planId) { appt.monthlyPlanId = planId; appt.quotaReserved = true; }
              }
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
                  return `<div class="item-box"><div class="row" style="justify-content:space-between;"><strong class="tabular">${a.date} • ${a.start}–${a.end} • ${fmtBRL(a.total)}</strong><span class="badge ${a.status === "concluido" ? "ok" : ["agendado", "aguardando_preco", "aguardando_pagamento"].includes(a.status) ? "gold" : "danger"}">${a.status}</span></div>${a.advanceRequired ? `<div class="muted">Adiantamento exigido: ${fmtBRL(a.advanceRequired)} (${Number(a.advancePercent||0)}%)</div>` : ""}${a.priceNeedsConfirmation ? `<div class="muted">Aguardando confirmação do barbeiro com o preço.</div>` : ""}${a.priceRejectionReason ? `<div class="muted">Motivo da recusa: ${window.vhEsc(a.priceRejectionReason)}</div>` : ""}${canDel ? `<div class="row" style="margin-top:8px;"><button class="danger hold-btn" data-hold-action="cancelAppt" data-arg1="${a.id}" ${okCancel ? "" : "disabled"}><span class="hold-fill"></span><span class="hold-label">${okCancel ? "Deslize para cancelar" : `Até ${state.rules.cancelMinHours}h antes`}</span><span class="hold-thumb" aria-hidden="true">›</span></button></div>` : ""}</div>`;
                })
                .join("")
            : `<p class="muted">${empty}</p>`;
        view.innerHTML = `<div class="grid-3"><div class="card"><h2>Futuros</h2>${box(
          mine.filter((a) => ["agendado", "aguardando_preco", "aguardando_pagamento"].includes(a.status)),
          "Sem agendamentos.",
          true,
        )}</div><div class="card"><h2>Concluídos</h2>${box(
          mine.filter((a) => a.status === "concluido"),
          "Sem concluídos.",
          false,
        )}</div><div class="card"><h2>Cancelados / Frustrados</h2>${box(
          mine.filter((a) => ["cancelado", "frustrado"].includes(a.status)),
          "Sem registros.",
          false,
        )}</div></div>`;
        bindHoldButtons(view);
      }

      if (activeTab === "perfil") {
        window.vhRenderProfileTab(view, state, client, {
          persist,
          onProfileSaved: (p) => {
            client.name = p.name;
            client.whatsapp = p.whatsapp;
            draft.items.forEach((it) => {
              if (it.personKey === "owner") it.personName = p.name;
            });
          },
          onDependentsChanged: () => {
            client.dependents = window.vhMyDependents(state);
            draft.items = draft.items.filter(
              (it) =>
                it.personKey === "owner" ||
                client.dependents.some((d) => d.id === it.personKey),
            );
          },
        });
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
      if (!a) return window.toast("Agendamento não encontrado.");
      if (window.sb) {
        const { error } = await window.sb
          .from("appointments")
          .update({ status: "cancelado" })
          .eq("id", id);
        if (error) return window.toast("Erro ao cancelar horário: " + error.message);
      }
      a.status = "cancelado";
      addLogEntry(state, {
        type: "cancelamento",
        actor: "cliente",
        message: `${client.name} cancelou ${a.date} ${a.start}.`,
        clientId: client.id,
        appointmentId: a.id,
      });
      persist("Horário cancelado.");
      return { success: true, message: "Horário cancelado." };
    };
    window.remDep = (id) => {
      client.dependents = (client.dependents || []).filter((d) => d.id !== id);
      draft.items = draft.items.filter((it) => it.personKey !== id);
      persist("Dependente removido.");
    };

    async function boot() {
      const started = performance.now();
      const diag = !!window.vhBootDiag?.();
      const step = (name, action) => window.vhBootStep ? window.vhBootStep(`boot cliente ${name}`, action) : action();
      const auth = await step("auth/profile", () => requireAuthRole(["cliente"], () => renderLoginCard("Entrar — VilaHair", boot)));
      if (!auth) return;
      window.vhSetBootLoading?.(true, "Preparando seu painel...");
      try {
        await step("dados essenciais", () => window.syncFromSupabase(state, auth));
        resolveClient(auth);
        renderTopbar(auth);
        render();
        window.vhSetBootLoading?.(false);
        if (diag) console.info(`[VH timing] boot cliente total: ${(performance.now() - started).toFixed(1)}ms`);
      } catch (error) {
        window.vhSetBootLoading?.(false);
        throw error;
      }
    }
    boot();
  })();
}
