// VilaHair - Fase 2A (núcleo)
// Dados de clientes e dependentes, aniversários, cadastro obrigatório
// (telefone e nascimento) e chamadas às funções do Supabase.
(function () {
  const esc = window.vhEsc;
  const myRole = () => window.VH_AUTH?.profile?.role || '';
  const pad = (n) => String(n).padStart(2, '0');

  // ---------- Utilidades ----------
  window.vhNormPhone = (raw) => {
    const d = String(raw || '').split('').filter((c) => c >= '0' && c <= '9').join('');
    if (d.length < 10 || d.length > 13) return '';
    return '+' + (d.length <= 11 ? '55' + d : d);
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
      return { ok: false, message: msg || (error && error.message) || 'Erro inesperado.' };
    }
    return { ok: true, data };
  };

  const daysBetween = (d1, d2) =>
    Math.round((new Date(d1 + 'T12:00:00') - new Date(d2 + 'T12:00:00')) / 86400000);

  // ---------- Dependentes ----------
  window.vhMyDependents = (st) =>
    (st.myDependents || [])
      .filter((d) => !d.deleted_at)
      .map((d) => ({ id: d.id, name: d.full_name, birthDate: d.birth_date }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  // Etiqueta para perfil de dependente excluído (histórico e faturamento)
  window.vhDeletedTag = (st, personKey) => {
    if (!personKey || personKey === 'owner' || personKey === 'avulso') return '';
    const all = [...(st.dependentsAll || []), ...(st.myDependents || [])];
    const d = all.find((x) => String(x.id) === String(personKey));
    return d && d.deleted_at ? ` <span class='badge danger'>Perfil excluído</span>` : '';
  };

  // ---------- Aniversários ----------
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

  window.vhOccurrence = (birthISO, year) => {
    const p = String(birthISO).split('-').map(Number);
    const m = p[1];
    const d = m === 2 && p[2] === 29 && !isLeap(year) ? 28 : p[2];
    return `${year}-${pad(m)}-${pad(d)}`;
  };

  // Aniversários de hoje até (days - 1) dias à frente
  window.vhBirthdays = (st, startISO, days) => {
    const out = [];
    const endISO = window.shiftISO(startISO, days - 1);
    const years = [...new Set([Number(startISO.slice(0, 4)), Number(endISO.slice(0, 4))])];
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
      add('c', c.id, c.name, c.name, c.whatsapp, c.birthDate);
    }
    for (const d of st.dependentsAll || []) {
      if (d.deleted_at) continue;
      const o = owners.get(d.owner_id);
      if (!o) continue;
      add('d', d.id, d.full_name, o.name, o.whatsapp, d.birth_date);
    }
    out.sort(
      (a, b) =>
        a.occurrence.localeCompare(b.occurrence) || a.name.localeCompare(b.name, 'pt-BR'),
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
    window.vhBirthdays(st, window.todayISO(), 7).filter((i) => !isDone(st, i, barberId));

  window.vhPendingCount = (st, barberId) => window.vhPendingFor(st, barberId).length;

  const DEFAULT_MSG = {
    client: 'Olá, {nome}! A equipe da VilaHair deseja a você um feliz aniversário! 🎉',
    dependent:
      'Olá, {nome}! A equipe da VilaHair deseja ao(à) {dependente} um feliz aniversário! 🎉',
  };
  window.vhDefaultBirthdayMsg = DEFAULT_MSG;

  window.vhBirthdayMessage = (st, item) => {
    const cfg = (st.settings && st.settings.birthday_message) || {};
    const tpl = item.kind === 'd' ? cfg.dependent || DEFAULT_MSG.dependent : cfg.client || DEFAULT_MSG.client;
    const first = (s) => String(s || '').split(' ')[0];
    return tpl
      .split('{nome}')
      .join(item.kind === 'd' ? first(item.ownerName) : first(item.name))
      .split('{dependente}')
      .join(first(item.name));
  };

  // ---------- Carrega os dados novos junto com a sincronização ----------
  const prevSync = window.syncFromSupabase;
  window.syncFromSupabase = async function (st, auth) {
    await prevSync.apply(this, arguments);
    if (!window.sb || auth?.mode !== 'supabase') return st;
    const role = auth.profile?.role;
    const staff = role === 'admin' || role === 'barbeiro';

    if (staff) {
      const [cl, dp, bd, cfg] = await Promise.all([
        window.sb.rpc('staff_list_clients'),
        window.sb.rpc('staff_list_dependents'),
        window.sb.from('birthday_resolutions').select('*'),
        window.sb.from('app_settings').select('*').eq('key', 'birthday_message'),
      ]);
      if (!cl.error && Array.isArray(cl.data)) {
        st.clients = cl.data.map((c) => ({
          id: c.id,
          name: c.full_name || c.email,
          email: c.email,
          whatsapp: c.whatsapp || '',
          birthDate: c.birth_date || '',
          createdAt: c.created_at,
        }));
      }
      if (!dp.error && Array.isArray(dp.data)) st.dependentsAll = dp.data;
      if (!bd.error && Array.isArray(bd.data)) st.birthdayDone = bd.data;
      if (!cfg.error && cfg.data && cfg.data[0]) {
        st.settings = { ...(st.settings || {}), birthday_message: cfg.data[0].value };
      }
    } else {
      st.clients = [];
      st.dependentsAll = [];
      st.birthdayDone = [];
      const mine = await window.sb
        .from('dependents')
        .select('*')
        .eq('owner_id', auth.user.id)
        .order('full_name', { ascending: true });
      if (!mine.error && Array.isArray(mine.data)) st.myDependents = mine.data;
    }

    window.saveLocalState(st);
    return st;
  };

  // ---------- Cadastro obrigatório (telefone e nascimento) ----------
  window.vhCompleteProfileScreen = (auth) =>
    new Promise((resolve) => {
      const box = document.getElementById('authView');
      const p = auth.profile || {};
      box.classList.remove('hidden');
      box.innerHTML = `
        <h2>Complete seu cadastro</h2>
        <p class='muted' style='margin-bottom:12px;'>Para continuar, informe seu WhatsApp e sua data de nascimento.</p>
        <div class='grid-2'>
          <div class='field'><label>Nome completo</label><input id='cpName' value='${esc(p.full_name || '')}' autocomplete='name' /></div>
          <div class='field'><label>WhatsApp (com DDD)</label><input type='tel' id='cpWhats' value='${esc(p.whatsapp || '')}' placeholder='(11) 99999-9999' autocomplete='tel' /></div>
          <div class='field'><label>Data de nascimento</label><input type='date' id='cpBirth' max='${window.todayISO()}' value='${esc(p.birth_date || '')}' /></div>
        </div>
        <div class='row'>
          <button class='primary' id='cpGo'>Salvar e continuar</button>
          <button class='ghost' id='cpOut'>Sair</button>
        </div>
      `;
      box.querySelector('#cpOut').onclick = async () => {
        await window.sb.auth.signOut();
        location.reload();
      };
      box.querySelector('#cpGo').onclick = async () => {
        const name = box.querySelector('#cpName').value.trim();
        const whats = box.querySelector('#cpWhats').value;
        const birth = box.querySelector('#cpBirth').value;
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
        box.classList.add('hidden');
        box.innerHTML = '';
        window.toast('Cadastro completo!');
        resolve();
      };
    });

  const prevReq = window.requireAuthRole;
  window.requireAuthRole = async function () {
    const r = await prevReq.apply(this, arguments);
    if (
      r &&
      r.mode === 'supabase' &&
      r.profile &&
      r.profile.role === 'cliente' &&
      (!r.profile.whatsapp || !r.profile.birth_date)
    ) {
      await window.vhCompleteProfileScreen(r);
    }
    return r;
  };
})();
