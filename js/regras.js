// VilaHair - regras extras
// Serviços por barbeiro, antecedência de agendamento, troca de senha,
// lista de usuários (admin) e nome do admin nos registros.
(function () {
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(new RegExp(String.fromCharCode(34), 'g'), '&quot;')
      .replace(/'/g, '&#39;');

  const myRole = () => window.VH_AUTH?.profile?.role || '';
  const myName = () => window.VH_AUTH?.profile?.full_name || 'Admin';

  // ---------- 1) Guarda quem está logado ----------
  const origRequire = window.requireAuthRole;
  window.requireAuthRole = async function () {
    const r = await origRequire.apply(this, arguments);
    if (r) window.VH_AUTH = r;
    return r;
  };

  // ---------- 2) Nome do admin nos registros e nos agendamentos ----------
  window.vhAdminLabel = () => `${myName()} (admin)`;
  window.vhIsAdminActor = (actor) =>
    actor === 'admin' || String(actor || '').startsWith('admin:');
  window.vhActorLabel = (actor) =>
    String(actor || '').startsWith('admin:')
      ? `${String(actor).slice(6)} (admin)`
      : actor;
  window.vhBookedBy = (a) =>
    a && a.createdBy && String(a.createdBy).endsWith('(admin)')
      ? `<div class='muted'>Agendado por ${esc(a.createdBy)}</div>`
      : '';

  const origLog = window.addLogEntry;
  window.addLogEntry = function (st, entry) {
    if (entry && entry.actor === 'admin' && myRole() === 'admin') {
      const label = window.vhAdminLabel();
      let msg = String(entry.message || '');
      if (!msg.includes('(admin)')) {
        msg = msg.startsWith('Admin ')
          ? `${label} ${msg.slice(6)}`
          : `${msg} (por ${label})`;
      }
      entry = { ...entry, actor: `admin:${myName()}`, message: msg };
    }
    return origLog.call(this, st, entry);
  };

  // ---------- 3) Serviços por barbeiro ----------
  window.vhServiceEnabled = (st, barberId, serviceId) => {
    if (!st.barberOff) return true;
    return !(st.barberOff[barberId] || []).includes(String(serviceId));
  };

  // Admin enxerga também os desligados (marcados com _off) quando includeOff é true
  window.vhServicesFor = (st, barberId, opts) => {
    const isAdmin = myRole() === 'admin';
    const out = [];
    for (const s of st.services) {
      if (window.vhServiceEnabled(st, barberId, s.id)) out.push(s);
      else if (isAdmin && opts && opts.includeOff) out.push({ ...s, _off: true });
    }
    return out;
  };

  window.vhFixDraft = (st, items) => {
    for (const it of items) {
      const ok = window.vhServicesFor(st, it.barberId);
      if (!ok.some((s) => s.id === it.serviceId))
        it.serviceId = ok[0] ? ok[0].id : '';
    }
  };

  // ---------- 4) Regras de agendamento (para clientes) ----------
  window.vhRulesFor = (st, barberId) => ({
    minNoticeHours: 0,
    allowOffShift: true,
    ...((st.barberRules && st.barberRules[barberId]) || {}),
  });

  // Data do próximo expediente quando agora é fora do expediente (senão, null)
  window.vhNextShiftDate = (st, barber) => {
    const now = window.getNowPartsTZ();
    const cfg = window.getBarberDayConfig(st, barber, now.date);
    const inShift =
      !cfg.closed &&
      now.minutes >= window.toMin(cfg.openHour) &&
      now.minutes < window.toMin(cfg.closeHour);
    if (inShift) return null;
    for (let i = 0; i <= 14; i++) {
      const d = window.shiftISO(now.date, i);
      const c = window.getBarberDayConfig(st, barber, d);
      if (c.closed) continue;
      if (i > 0 || window.toMin(c.openHour) > now.minutes) return d;
    }
    return null;
  };

  window.vhClientCanBook = (st, barber, dateStr, hhmm) => {
    if (!barber) return true;
    const rules = window.vhRulesFor(st, barber.id);
    const now = window.getNowPartsTZ();
    const days = Math.round(
      (new Date(dateStr + 'T12:00:00') - new Date(now.date + 'T12:00:00')) /
        86400000,
    );
    const minutesAhead = days * 1440 + window.toMin(hhmm) - now.minutes;
    if (minutesAhead < rules.minNoticeHours * 60) return false;
    if (!rules.allowOffShift && window.vhNextShiftDate(st, barber) === dateStr)
      return false;
    return true;
  };

  // Filtra os horários livres conforme o perfil de quem está usando
  const origFree = window.getFree15MinStarts;
  window.getFree15MinStarts = function (st, barberId, dateStr, serviceId) {
    const role = myRole();
    if (role !== 'admin' && !window.vhServiceEnabled(st, barberId, serviceId))
      return [];
    let slots = origFree.apply(this, arguments);
    if (role === 'cliente') {
      const barber = st.barbers.find((b) => b.id === barberId);
      slots = slots.filter((t) =>
        window.vhClientCanBook(st, barber, dateStr, t),
      );
    }
    return slots;
  };

  // ---------- 5) Carrega os dados novos junto com a sincronização ----------
  const origSync = window.syncFromSupabase;
  window.syncFromSupabase = async function (st, auth) {
    await origSync.apply(this, arguments);
    if (!window.sb || auth?.mode !== 'supabase') return st;

    const [svc, rules, made] = await Promise.all([
      window.sb.from('barber_services').select('barber_id, service_id'),
      window.sb.from('barber_booking_rules').select('*'),
      window.sb.from('appointments').select('id, created_by'),
    ]);

    if (!svc.error && Array.isArray(svc.data)) {
      const on = {};
      for (const r of svc.data) {
        (on[r.barber_id] = on[r.barber_id] || new Set()).add(String(r.service_id));
      }
      st.barberOff = {};
      for (const b of st.barbers) {
        st.barberOff[b.id] = st.services
          .map((s) => String(s.id))
          .filter((id) => !(on[b.id] && on[b.id].has(id)));
      }
    }

    if (!rules.error && Array.isArray(rules.data)) {
      st.barberRules = {};
      for (const r of rules.data) {
        st.barberRules[r.barber_id] = {
          minNoticeHours: Number(r.min_notice_hours || 0),
          allowOffShift: r.allow_offshift_booking !== false,
        };
      }
    }

    if (!made.error && Array.isArray(made.data)) {
      const m = {};
      for (const r of made.data) m[r.id] = r.created_by;
      for (const a of st.appointments) a.createdBy = m[a.id] || a.createdBy || '';
    }

    if (auth.profile?.role === 'admin') {
      const { data, error } = await window.sb.rpc('admin_list_users');
      if (!error && Array.isArray(data)) {
        st.adminUsers = data;
        st.clients = data
          .filter((u) => u.role === 'cliente')
          .map((u) => ({
            id: u.id,
            name: u.full_name || u.email,
            whatsapp: u.whatsapp || '',
            email: u.email,
          }));
      }
    } else {
      // Quem não é admin nunca guarda a lista de clientes no navegador
      st.adminUsers = [];
      st.clients = [];
    }

    window.saveLocalState(st);
    return st;
  };

  // ---------- 6) Alterar a própria senha (pede a senha atual) ----------
  window.vhOpenChangePassword = () => {
    window.openModal(`
      <h2>Alterar minha senha</h2>
      <div class='field'><label>Senha atual</label><input type='password' id='cpOld' autocomplete='current-password' /></div>
      <div class='field'><label>Nova senha</label><input type='password' id='cpNew1' placeholder='Mínimo 8 caracteres' autocomplete='new-password' /></div>
      <div class='field'><label>Repita a nova senha</label><input type='password' id='cpNew2' autocomplete='new-password' /></div>
      <div class='row'>
        <button class='primary' id='cpSave'>Salvar</button>
        <button class='ghost' onclick='closeModal()'>Cancelar</button>
      </div>
    `);
    document.getElementById('cpSave').onclick = async () => {
      const oldP = document.getElementById('cpOld').value;
      const p1 = document.getElementById('cpNew1').value;
      const p2 = document.getElementById('cpNew2').value;
      const email = window.VH_AUTH?.user?.email;
      if (!window.sb || !email) return window.toast('Disponível só com a conta conectada.');
      if (!oldP) return window.toast('Informe a senha atual.');
      if (p1.length < 8) return window.toast('A nova senha precisa ter no mínimo 8 caracteres.');
      if (p1 !== p2) return window.toast('As senhas não são iguais.');
      if (p1 === oldP) return window.toast('A nova senha precisa ser diferente da atual.');

      const btn = document.getElementById('cpSave');
      btn.disabled = true;
      const { error: e1 } = await window.sb.auth.signInWithPassword({ email, password: oldP });
      if (e1) {
        btn.disabled = false;
        return window.toast('Senha atual incorreta.');
      }
      const { error: e2 } = await window.sb.auth.updateUser({ password: p1 });
      btn.disabled = false;
      if (e2) return window.toast(e2.message);
      window.closeModal();
      window.toast('Senha alterada com sucesso!');
    };
  };

  // Coloca o botão Alterar senha ao lado do Sair em qualquer página
  function ensureTopbarButton() {
    const ctrl = document.getElementById('topbarControls');
    if (!ctrl || !window.sb) return;
    const logout = ctrl.querySelector('#btnLogout');
    if (!logout || ctrl.querySelector('#btnChangePass')) return;
    const b = document.createElement('button');
    b.className = 'ghost';
    b.id = 'btnChangePass';
    b.textContent = 'Alterar senha';
    b.onclick = window.vhOpenChangePassword;
    ctrl.insertBefore(b, logout);
  }
  const ctrlEl = document.getElementById('topbarControls');
  if (ctrlEl) new MutationObserver(ensureTopbarButton).observe(ctrlEl, { childList: true });

  // ---------- 7) Admin: liga e desliga serviços de cada barbeiro ----------
  window.vhRenderBarberServices = (host, st, barber) => {
    if (!host) return;
    if (myRole() !== 'admin') {
      host.innerHTML = '';
      return;
    }

    const toggle = async (sid) => {
      st.barberOff = st.barberOff || {};
      const off = st.barberOff[barber.id] || (st.barberOff[barber.id] = []);
      const key = String(sid);
      const isOff = off.includes(key);
      const srv = st.services.find((s) => String(s.id) === key);
      if (window.sb) {
        const q = isOff
          ? window.sb.from('barber_services').upsert({ barber_id: barber.id, service_id: key })
          : window.sb.from('barber_services').delete().eq('barber_id', barber.id).eq('service_id', key);
        const { error } = await q;
        if (error) return window.toast('Erro ao salvar: ' + error.message);
      }
      if (isOff) off.splice(off.indexOf(key), 1);
      else off.push(key);
      window.addLogEntry(st, {
        type: 'servico',
        actor: 'admin',
        message: `Admin ${isOff ? 'ativou' : 'desativou'} ${srv ? srv.name : key} para ${barber.name}.`,
        barberIds: [barber.id],
      });
      window.saveLocalState(st);
      draw();
    };

    const draw = () => {
      const rows = st.services
        .map((s) => {
          const on = window.vhServiceEnabled(st, barber.id, s.id);
          return `<div class='elastic-field' style='justify-content:space-between;'>
            <span class='elastic-label' data-svc='${esc(s.id)}'>${esc(s.name)}</span>
            <button type='button' class='elastic-btn ${on ? 'is-on' : ''}' data-svc='${esc(s.id)}' aria-pressed='${on}'><span class='elastic-core'></span></button>
          </div>`;
        })
        .join('');
      host.innerHTML = `<div class='card'>
        <h2>Serviços que ${esc(barber.name)} faz</h2>
        <p class='muted' style='margin-bottom:10px;'>Serviço desligado não aparece para o cliente nem para o barbeiro. Agendamentos que já existem são mantidos.</p>
        ${rows || `<p class='muted'>Nenhum serviço cadastrado.</p>`}
      </div>`;
      host.querySelectorAll('[data-svc]').forEach((el) => {
        el.onclick = () => toggle(el.dataset.svc);
      });
    };
    draw();
  };

  // ---------- 8) Regras de agendamento (barbeiro e admin) ----------
  window.vhRenderBookingRules = (host, st, barber) => {
    if (!host) return;
    if (myRole() !== 'admin' && myRole() !== 'barbeiro') {
      host.innerHTML = '';
      return;
    }

    const openRules = () => {
      const r = window.vhRulesFor(st, barber.id);
      window.openModal(`
        <h2>Regras de agendamento: ${esc(barber.name)}</h2>
        <div class='field'>
          <label>Antecedência mínima, em horas (0 = sem limite)</label>
          <input type='number' id='ruleHours' min='0' max='720' step='1' value='${r.minNoticeHours}' />
          <span class='muted'>O cliente só consegue marcar horários que começam daqui a esta quantidade de horas ou mais.</span>
        </div>
        ${window.elasticToggleHTML('ruleOffShift', r.allowOffShift, 'Aceitar agendamento do próximo turno quando o expediente já fechou')}
        <p class='muted' style='margin-bottom:12px;'>Desligado: depois que o expediente fecha, e até o próximo começar (por exemplo, de madrugada), o cliente não consegue marcar horários do próximo turno. Quando o expediente começa, vale só a antecedência mínima.</p>
        <div class='row'>
          <button class='primary' id='ruleSave'>Salvar</button>
          <button class='ghost' onclick='closeModal()'>Cancelar</button>
        </div>
      `);
      window.bindElasticToggles(document.getElementById('modalBox'));
      document.getElementById('ruleSave').onclick = async () => {
        const hours = Math.floor(Number(document.getElementById('ruleHours').value));
        if (!Number.isFinite(hours) || hours < 0 || hours > 720)
          return window.toast('Informe um valor de 0 a 720 horas.');
        const allow = document.getElementById('ruleOffShift').getAttribute('aria-pressed') === 'true';
        if (window.sb) {
          const { error } = await window.sb.from('barber_booking_rules').upsert({
            barber_id: barber.id,
            min_notice_hours: hours,
            allow_offshift_booking: allow,
          });
          if (error) return window.toast('Erro ao salvar: ' + error.message);
        }
        st.barberRules = st.barberRules || {};
        st.barberRules[barber.id] = { minNoticeHours: hours, allowOffShift: allow };
        const isAdmin = myRole() === 'admin';
        window.addLogEntry(st, {
          type: 'equipe',
          actor: isAdmin ? 'admin' : 'barbeiro',
          message: `${isAdmin ? 'Admin' : barber.name} alterou as regras de agendamento de ${barber.name}: antecedência de ${hours} h, próximo turno fora do expediente: ${allow ? 'aceita' : 'não aceita'}.`,
          barberIds: [barber.id],
        });
        window.saveLocalState(st);
        window.closeModal();
        window.toast('Regras salvas.');
        draw();
      };
    };

    const draw = () => {
      const r = window.vhRulesFor(st, barber.id);
      host.innerHTML = `<div class='card'>
        <h2><span>Regras de agendamento de ${esc(barber.name)}</span><button class='primary' id='btnBookRules'>Alterar regras</button></h2>
        <div class='row'>
          <span class='badge gold'>Antecedência mínima: ${r.minNoticeHours} h</span>
          <span class='badge ${r.allowOffShift ? 'ok' : 'danger'}'>Próximo turno fora do expediente: ${r.allowOffShift ? 'aceita' : 'não aceita'}</span>
        </div>
      </div>`;
      host.querySelector('#btnBookRules').onclick = openRules;
    };
    draw();
  };

  // ---------- 9) Admin: lista de usuários e reset de senha ----------
  window.vhRenderUsersTab = (view, st) => {
    if (!Array.isArray(st.adminUsers)) {
      view.innerHTML = `<div class='card'><h2>Usuários</h2><p class='muted'>Lista indisponível. Confira se o SQL da Parte 1 (Bloco 1B) foi executado.</p></div>`;
      return;
    }
    const users = st.adminUsers.filter((u) => u.role === 'cliente' || u.role === 'barbeiro');

    view.innerHTML = `<div class='card'>
      <h2>Usuários</h2>
      <p class='muted' style='margin-bottom:10px;'>Resetar coloca a senha padrão do perfil e obriga a pessoa a criar uma senha nova no próximo acesso.</p>
      <div class='row' style='margin-bottom:10px;'>
        <input id='usrSearch' placeholder='Buscar por nome, WhatsApp ou e-mail' style='flex:1;' />
        <select id='usrRole'>
          <option value=''>Todos</option>
          <option value='barbeiro'>Barbeiros</option>
          <option value='cliente'>Clientes</option>
        </select>
      </div>
      <div id='usrList'></div>
    </div>`;

    window.vhResetPassword = async (id) => {
      const u = users.find((x) => x.id === id);
      if (!u || !window.sb) return;
      const { data, error } = await window.sb.functions.invoke('reset-password', {
        body: { userId: id },
      });
      if (error || data?.error) {
        let msg = data?.error;
        if (!msg && error?.context?.json) {
          try {
            msg = (await error.context.json()).error;
          } catch (_) {}
        }
        return window.toast('Erro ao resetar: ' + (msg || error.message));
      }
      window.addLogEntry(st, {
        type: 'seguranca',
        actor: 'admin',
        message: `Admin resetou a senha de ${u.full_name || u.email} (${u.role === 'barbeiro' ? 'barbeiro' : 'cliente'}).`,
      });
      window.saveLocalState(st);
      window.toast('Senha resetada. A pessoa entra com a senha padrão e cria uma nova.');
    };

    const row = (u) => `<div class='item-box row' style='justify-content:space-between;'>
      <div>
        <strong>${esc(u.full_name || '(sem nome)')}</strong>
        <span class='badge ${u.role === 'barbeiro' ? 'gold' : ''}'>${u.role === 'barbeiro' ? 'Barbeiro' : 'Cliente'}</span>
        <div class='muted'>${esc(u.whatsapp || '')} • ${esc(u.email || '')}</div>
      </div>
      <button class='danger hold-btn' data-hold-ms='900' data-hold-action='vhResetPassword' data-arg1='${esc(u.id)}'><div class='hold-fill'></div><span>Segure para resetar a senha</span></button>
    </div>`;

    const drawList = () => {
      const q = view.querySelector('#usrSearch').value.trim().toLowerCase();
      const rf = view.querySelector('#usrRole').value;
      const all = users.filter(
        (u) =>
          (!rf || u.role === rf) &&
          (!q || [u.full_name, u.whatsapp, u.email].join(' ').toLowerCase().includes(q)),
      );
      const list = all.slice(0, 60);
      view.querySelector('#usrList').innerHTML =
        (list.map(row).join('') || `<p class='muted'>Nenhum usuário encontrado.</p>`) +
        (all.length > list.length
          ? `<p class='muted'>Mostrando ${list.length} de ${all.length}. Use a busca.</p>`
          : '');
      window.bindHoldButtons(view.querySelector('#usrList'));
    };
    view.querySelector('#usrSearch').oninput = drawList;
    view.querySelector('#usrRole').onchange = drawList;
    drawList();
  };
})();
