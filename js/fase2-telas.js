// VilaHair - Fase 2A (telas)
// Meu cadastro e dependentes (cliente), aba Clientes e aba Pendências (equipe).
// Precisa ser carregado depois do fase2.js.
(function () {
  const esc = window.vhEsc;
  const BR = window.vhBR;
  const money = (v) => window.fmtBRL(v);

  async function resync(st) {
    if (window.sb && window.VH_AUTH?.mode === 'supabase') {
      await window.syncFromSupabase(st, window.VH_AUTH);
    }
  }

  // ---------- Troca de e-mail (cliente: própria conta; equipe: qualquer cliente) ----------
  function openEmailModal(st, target, ctx) {
    const self = !target;
    window.openModal(`
      <h2>Trocar e-mail</h2>
      <p class='muted' style='margin-bottom:10px;'>${self ? 'Digite o novo e-mail e a sua senha atual.' : `Novo e-mail de ${esc(target.name)}. Atual: ${esc(target.email)}.`} A troca vale na hora, sem e-mail de confirmação, e fica registrada.</p>
      <div class='field'><label>Novo e-mail</label><input type='email' id='emNew' /></div>
      ${self ? `<div class='field'><label>Senha atual</label><input type='password' id='emPass' autocomplete='current-password' /></div>` : ''}
      <div class='row'>
        <button class='primary' id='emSave'>Trocar e-mail</button>
        <button class='ghost' onclick='closeModal()'>Cancelar</button>
      </div>
    `);
    document.getElementById('emSave').onclick = async () => {
      const newEmail = document.getElementById('emNew').value.trim();
      const password = self ? document.getElementById('emPass').value : undefined;
      if (!newEmail) return window.toast('Informe o novo e-mail.');
      if (self && !password) return window.toast('Informe a sua senha atual.');
      const btn = document.getElementById('emSave');
      btn.disabled = true;
      const body = self ? { newEmail, password } : { userId: target.id, newEmail };
      const r = await window.vhInvoke('change-email', body);
      btn.disabled = false;
      if (!r.ok) return window.toast(r.message);
      window.closeModal();
      if (self) {
        await window.sb.auth.refreshSession();
        ctx.onEmailChanged && ctx.onEmailChanged(newEmail);
        window.toast('E-mail alterado. Use o novo e-mail para entrar da próxima vez.');
      } else {
        window.toast('E-mail alterado.');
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
          <div class='field'><label>Data de nascimento</label><input type='date' id='pfBirth' max='${today}' value='${esc(p.birth_date || '')}' /></div>
          <div class='row'>
            <button class='primary' id='pfSave'>Salvar</button>
            <button id='pfEmail'>Trocar e-mail</button>
          </div>
          <p class='muted' style='margin-top:8px;'>E-mail atual: ${esc(client.email)}</p>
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
                (d) => `<div class='item-box row' style='justify-content:space-between;'>
                  <div><strong>${esc(d.full_name)}</strong><div class='muted'>Nascimento: ${BR(d.birth_date)}</div></div>
                  <button class='danger hold-btn' data-hold-ms='650' data-hold-action='vhRemDep' data-arg1='${esc(d.id)}'><div class='hold-fill'></div><span>Segure p/ excluir</span></button>
                </div>`,
              )
              .join('') || `<p class='muted'>Nenhum dependente.</p>`
          }
        </div>
      </div>`;

    window.bindHoldButtons(view);

    view.querySelector('#pfSave').onclick = async () => {
      const name = view.querySelector('#pfName').value.trim();
      const whats = view.querySelector('#pfWhats').value;
      const birth = view.querySelector('#pfBirth').value;
      if (name.length < 3) return window.toast('Informe seu nome completo.');
      if (!window.vhNormPhone(whats)) return window.toast('Informe um WhatsApp válido, com DDD.');
      if (!birth) return window.toast('Informe sua data de nascimento.');
      const { error } = await window.sb.rpc('update_my_profile', {
        p_name: name,
        p_whatsapp: whats,
        p_birth: birth,
      });
      if (error) return window.toast(error.message);
      p.full_name = name;
      p.whatsapp = window.vhNormPhone(whats);
      p.birth_date = birth;
      ctx.onProfileSaved({ name, whatsapp: p.whatsapp });
      ctx.persist('Cadastro atualizado.');
    };

    view.querySelector('#pfEmail').onclick = () =>
      openEmailModal(st, null, {
        persist: ctx.persist,
        onEmailChanged: (e) => {
          client.email = e;
        },
      });

    view.querySelector('#depAdd').onclick = async () => {
      const name = view.querySelector('#depName').value.trim();
      const birth = view.querySelector('#depBirth').value;
      if (name.length < 3) return window.toast('Informe o nome completo do dependente.');
      if (!birth || birth > today) return window.toast('Informe a data de nascimento do dependente.');
      const { data, error } = await window.sb
        .from('dependents')
        .insert({ owner_id: window.VH_AUTH.user.id, full_name: name, birth_date: birth })
        .select()
        .single();
      if (error) return window.toast('Erro ao salvar dependente: ' + error.message);
      st.myDependents = [...(st.myDependents || []), data];
      ctx.onDependentsChanged();
      ctx.persist('Dependente adicionado.');
    };

    window.vhRemDep = async (id) => {
      const d = deps.find((x) => String(x.id) === String(id));
      if (!d) return;
      const ok = window.confirm(
        `Excluir ${d.full_name}? Os agendamentos futuros dele serão cancelados. O histórico de atendimentos fica guardado.`,
      );
      if (!ok) return;
      const r = await window.vhInvoke('delete-dependent', { dependentId: id });
      if (!r.ok) return window.toast(r.message);
      await resync(st);
      ctx.onDependentsChanged();
      ctx.persist(
        r.data && r.data.cancelled
          ? `Dependente excluído. ${r.data.cancelled} agendamento(s) futuro(s) ajustado(s).`
          : 'Dependente excluído.',
      );
    };
  };

  // ---------- Equipe: aba Clientes ----------
  function openClientCard(st, c, ctx) {
    const deps = (st.dependentsAll || []).filter((d) => d.owner_id === c.id);
    const nameOf = (id) => (st.services.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço';
    const hist = st.appointments
      .filter((a) => a.clientId === c.id)
      .sort((a, b) => `${b.date}${b.start}`.localeCompare(`${a.date}${a.start}`))
      .slice(0, 30);

    window.openModal(`
      <h2>${esc(c.name)}</h2>
      <div class='muted' style='margin-bottom:10px;'>
        E-mail: ${esc(c.email)}<br/>
        WhatsApp: ${esc(c.whatsapp || 'não informado')}<br/>
        Nascimento: ${c.birthDate ? BR(c.birthDate) : 'não informado'}
      </div>
      <h3>Dependentes</h3>
      ${
        deps
          .map(
            (d) => `<div class='item-box'>
              <strong>${esc(d.full_name)}</strong>${d.deleted_at ? ` <span class='badge danger'>Perfil excluído</span>` : ''}
              <div class='muted'>Nascimento: ${BR(d.birth_date)}</div>
            </div>`,
          )
          .join('') || `<p class='muted'>Sem dependentes.</p>`
      }
      <h3>Últimos atendimentos</h3>
      <div style='max-height:34vh;overflow:auto;'>
        ${
          hist
            .map(
              (a) => `<div class='item-box'>
                <strong class='tabular'>${BR(a.date)} ${esc(a.start)}</strong> • ${esc(a.status)} • ${money(a.total)}${a.status === 'concluido' ? ` • ${window.vhPayLabel(a.paymentMethod)}` : ''}
                <div class='muted'>${(a.items || [])
                  .map((it) => `${esc(it.personName || c.name)}${window.vhDeletedTag(st, it.personKey)}: ${esc(nameOf(it.serviceId))}`)
                  .join(' • ')}</div>
              </div>`,
            )
            .join('') || `<p class='muted'>Sem atendimentos.</p>`
        }
      </div>
      <div class='row' style='margin-top:12px;'>
        <button id='ccEmail'>Trocar e-mail</button>
        <button class='ghost' onclick='closeModal()'>Fechar</button>
      </div>
    `);
    document.getElementById('ccEmail').onclick = () => openEmailModal(st, c, ctx);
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
      const nDeps = (st.dependentsAll || []).filter((d) => d.owner_id === c.id && !d.deleted_at).length;
      return `<div class='item-box row' style='justify-content:space-between;'>
        <div>
          <strong>${esc(c.name)}</strong>
          <div class='muted'>${esc(c.email)} • ${esc(c.whatsapp || 'sem WhatsApp')} • ${c.birthDate ? BR(c.birthDate) : 'sem nascimento'}${nDeps ? ` • ${nDeps} dependente(s)` : ''}</div>
        </div>
        <div class='row'>
          <button data-card='${esc(c.id)}'>Ver cadastro</button>
          <button class='ghost' data-mail='${esc(c.id)}'>Trocar e-mail</button>
        </div>
      </div>`;
    };

    const drawList = () => {
      const q = view.querySelector('#clSearch').value.trim().toLowerCase();
      const all = st.clients.filter(
        (c) => !q || [c.name, c.whatsapp, c.email].join(' ').toLowerCase().includes(q),
      );
      const list = all.slice(0, 60);
      view.querySelector('#clList').innerHTML =
        (list.map(row).join('') || `<p class='muted'>Nenhum cliente encontrado.</p>`) +
        (all.length > list.length ? `<p class='muted'>Mostrando ${list.length} de ${all.length}. Use a busca.</p>` : '');
      view.querySelectorAll('[data-card]').forEach((b) => {
        b.onclick = () => openClientCard(st, st.clients.find((c) => c.id === b.dataset.card), ctx);
      });
      view.querySelectorAll('[data-mail]').forEach((b) => {
        b.onclick = () => openEmailModal(st, st.clients.find((c) => c.id === b.dataset.mail), ctx);
      });
    };
    view.querySelector('#clSearch').oninput = drawList;
    drawList();

    view.querySelector('#ncAdd').onclick = async () => {
      const name = view.querySelector('#ncName').value.trim();
      const email = view.querySelector('#ncEmail').value.trim();
      if (name.length < 3) return window.toast('Informe o nome completo.');
      if (!email) return window.toast('Informe o e-mail.');
      const btn = view.querySelector('#ncAdd');
      btn.disabled = true;
      const r = await window.vhInvoke('create-client', { name, email });
      btn.disabled = false;
      if (!r.ok) return window.toast(r.message);
      window.addLogEntry(st, {
        type: 'cadastro',
        actor: ctx.actor,
        message: `${ctx.actor === 'admin' ? 'Admin' : ctx.staffName} criou o acesso de ${name}.`,
      });
      await resync(st);
      ctx.persist('Cliente criado. Passe a senha padrão de cliente a ele.');
    };
  };

  // ---------- Equipe: aba Pendências (aniversários) ----------
  window.vhRenderPendingTab = (view, st, ctx) => {
    const today = window.todayISO();
    const barber = ctx.barber;
    const all = window.vhBirthdays(st, today, 7);
    const list = barber ? all.filter((i) => !window.vhBirthdayDone(st, i, barber.id)) : all;
    let filterBarber = '';

    const when = (i) =>
      i.daysAhead === 0 ? 'Hoje' : i.daysAhead === 1 ? 'Amanhã' : BR(i.occurrence);

    const itemHtml = (i) => {
      const pending = !barber
        ? st.barbers.filter((b) => !window.vhBirthdayDone(st, i, b.id))
        : [];
      return `<div class='item-box row' style='justify-content:space-between;'>
        <div>
          <strong>${esc(i.name)}</strong>
          ${i.kind === 'd' ? `<span class='badge'>Dependente de ${esc(i.ownerName)}</span>` : ''}
          <span class='badge gold'>${when(i)}</span>
          <div class='muted'>Faz ${i.turning} anos • ${BR(i.birth)}${i.whatsapp ? '' : ' • sem WhatsApp'}</div>
          ${!barber ? `<div class='muted'>Falta resolver: ${esc(pending.map((b) => b.name).join(', ') || 'ninguém')}</div>` : ''}
        </div>
        <div class='row'>
          <button data-wa='${esc(i.subject)}|${esc(i.occurrence)}' ${i.whatsapp ? '' : 'disabled'}>Mensagem</button>
          ${barber ? `<button class='ok' data-done='${esc(i.subject)}|${esc(i.occurrence)}'>Concluído</button>` : ''}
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
      : '';

    view.innerHTML = `
      <div class='card'>
        <h2><span>Pendências: aniversariantes (hoje e próximos 6 dias)</span>
          ${!barber ? `<select id='pdBarber'><option value=''>Todos os barbeiros</option>${st.barbers.map((b) => `<option value='${esc(b.id)}'>${esc(b.name)}</option>`).join('')}</select>` : ''}
        </h2>
        <div id='pdList'></div>
      </div>
      ${settingsCard}`;

    const draw = () => {
      let rows = list;
      if (!barber && filterBarber) rows = all.filter((i) => !window.vhBirthdayDone(st, i, filterBarber));
      view.querySelector('#pdList').innerHTML = rows.map(itemHtml).join('') || `<p class='muted'>Nenhuma pendência.</p>`;
      const find = (key) => {
        const [subject, occ] = key.split('|');
        return all.find((i) => i.subject === subject && i.occurrence === occ);
      };
      view.querySelectorAll('[data-wa]').forEach((b) => {
        b.onclick = () => {
          const i = find(b.dataset.wa);
          if (i) window.open(window.whatsappLink(i.whatsapp, window.vhBirthdayMessage(st, i)), '_blank');
        };
      });
      view.querySelectorAll('[data-done]').forEach((b) => {
        b.onclick = async () => {
          const i = find(b.dataset.done);
          if (!i) return;
          const row = { subject: i.subject, occurrence: i.occurrence, barber_id: barber.id, action: 'done' };
          if (window.sb && window.VH_AUTH?.mode === 'supabase') {
            const { error } = await window.sb.from('birthday_resolutions').upsert(row);
            if (error) return window.toast('Erro ao concluir: ' + error.message);
          }
          st.birthdayDone = [...(st.birthdayDone || []), row];
          window.saveLocalState(st);
          ctx.persist();
        };
      });
    };
    draw();

    if (!barber) {
      view.querySelector('#pdBarber').onchange = (e) => {
        filterBarber = e.target.value;
        draw();
      };
      view.querySelector('#bmSave').onclick = async () => {
        const value = {
          client: view.querySelector('#bmClient').value.trim(),
          dependent: view.querySelector('#bmDep').value.trim(),
        };
        if (!value.client || !value.dependent) return window.toast('Preencha as duas mensagens.');
        if (window.sb && window.VH_AUTH?.mode === 'supabase') {
          const { error } = await window.sb
            .from('app_settings')
            .upsert({ key: 'birthday_message', value, updated_at: new Date().toISOString() });
          if (error) return window.toast('Erro ao salvar: ' + error.message);
        }
        st.settings = { ...(st.settings || {}), birthday_message: value };
        ctx.persist('Mensagens salvas.');
      };
    }
  };
})();
