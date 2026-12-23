// VilaHair - Fase 1 (núcleo)
// Ordem alfabética, forma de pagamento, sincronização dos dados novos,
// preço com reajustes por vigência e incompatibilidade entre serviços.
(function () {
  const esc = (v) =>
    String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(new RegExp(String.fromCharCode(34), 'g'), '&quot;')
      .replace(/'/g, '&#39;');
  const money = (v) => window.fmtBRL(v);
  const BR = (iso) => {
    const p = String(iso || '').split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || '');
  };
  const cmpAdj = (a, b) =>
    String(a.valid_from).localeCompare(String(b.valid_from)) ||
    String(a.created_at).localeCompare(String(b.created_at));

  // ---------- 1) Ordem alfabética em todas as listas ----------
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  const byName = (a, b) => collator.compare(a.name || '', b.name || '');
  window.vhSortLists = (st) => {
    for (const k of ['services', 'barbers', 'clients']) {
      if (Array.isArray(st[k])) st[k].sort(byName);
    }
  };
  const origSave = window.saveLocalState;
  window.saveLocalState = function (st) {
    try {
      window.vhSortLists(st);
    } catch (_) {}
    return origSave.call(this, st);
  };

  // ---------- 2) Forma de pagamento ----------
  const PAY = [
    ['pix', 'PIX'],
    ['credito', 'Crédito'],
    ['debito', 'Débito'],
    ['dinheiro', 'Dinheiro'],
  ];
  window.vhPayLabel = (p) => (PAY.find((x) => x[0] === p) || [null, 'Não informado'])[1];

  window.vhAskPayment = (appt) =>
    new Promise((resolve) => {
      let done = false;
      const bd = document.getElementById('modalBackdrop');
      const onBackdrop = (e) => {
        if (e.target.id === 'modalBackdrop') finish(null);
      };
      const finish = (v) => {
        if (done) return;
        done = true;
        if (bd) bd.removeEventListener('click', onBackdrop);
        window.closeModal();
        resolve(v);
      };
      window.openModal(`
        <h2>Forma de pagamento</h2>
        <p class='muted' style='margin-bottom:12px;'>${appt ? `${esc(appt.clientName || '')} • ${money(appt.total)}` : ''}<br/>Escolha como o pagamento foi feito para concluir o atendimento.</p>
        <div class='grid-3'>${PAY.map(([k, l]) => `<button class='primary' data-pay='${k}'>${l}</button>`).join('')}</div>
        <div class='row' style='margin-top:12px;'><button class='ghost' id='payCancel'>Cancelar</button></div>
      `);
      document.querySelectorAll('[data-pay]').forEach((b) => {
        b.onclick = () => finish(b.dataset.pay);
      });
      document.getElementById('payCancel').onclick = () => finish(null);
      if (bd) bd.addEventListener('click', onBackdrop);
    });

  // ---------- 3) Carrega os dados novos junto com a sincronização ----------
  const prevSync = window.syncFromSupabase;
  window.syncFromSupabase = async function (st, auth) {
    await prevSync.apply(this, arguments);
    if (!window.sb || auth?.mode !== 'supabase') return st;

    const [adj, inc, pay] = await Promise.all([
      window.sb
        .from('price_adjustments')
        .select('*')
        .order('valid_from', { ascending: true })
        .order('created_at', { ascending: true }),
      window.sb.from('service_incompatibilities').select('*'),
      window.sb.from('appointments').select('id, payment_method'),
    ]);

    if (!adj.error && Array.isArray(adj.data)) st.priceAdjustments = adj.data;
    if (!inc.error && Array.isArray(inc.data)) {
      st.incompat = inc.data.map((r) => ({
        a: String(r.service_a),
        b: String(r.service_b),
        days: Number(r.min_days || 7),
      }));
    }
    if (!pay.error && Array.isArray(pay.data)) {
      const m = {};
      for (const r of pay.data) m[r.id] = r.payment_method;
      for (const a of st.appointments) a.paymentMethod = m[a.id] || '';
    }
    // O reajuste geral antigo foi substituído pelos reajustes com vigência
    if (st.pricing && st.pricing.globalAdjustment) st.pricing.globalAdjustment.active = false;

    window.saveLocalState(st);
    return st;
  };

  // ---------- 4) Preço vigente na data (base + reajustes + regras por data) ----------
  window.vhApplyAdj = (price, e) => {
    const v = Number(e.value || 0);
    const next = e.mode === 'percent' ? price * (1 + v / 100) : price + v;
    return Math.max(0, Math.round(next * 100) / 100);
  };

  window.vhAdjustedBase = (st, sid, dateStr) => {
    const srv = st.services.find((s) => s.id === sid);
    if (!srv) return 0;
    let p = Number(srv.price || 0);
    for (const e of st.priceAdjustments || []) {
      if (String(e.valid_from) > dateStr) continue;
      if (!(e.service_ids || []).map(String).includes(String(sid))) continue;
      p = window.vhApplyAdj(p, e);
    }
    return p;
  };

  const origPrice = window.computeServicePrice;
  window.computeServicePrice = function (st, sid, dateStr) {
    const srv = st.services.find((s) => s.id === sid);
    if (!srv) return origPrice.apply(this, arguments);
    const adjusted = window.vhAdjustedBase(st, sid, dateStr);
    const saved = srv.price;
    srv.price = adjusted;
    try {
      return origPrice.call(this, st, sid, dateStr);
    } finally {
      srv.price = saved;
    }
  };

  // ---------- 5) Incompatibilidade entre serviços ----------
  const daysBetween = (d1, d2) =>
    Math.round((new Date(d1 + 'T12:00:00') - new Date(d2 + 'T12:00:00')) / 86400000);

  window.vhFindIncompat = (st, items, dateStr, clientId, ignoreId) => {
    const out = [];
    const pairs = st.incompat || [];
    if (!pairs.length) return out;
    const nameOf = (id) => (st.services.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço';
    items.forEach((it, i) => {
      const pk = it.personKey || 'owner';
      const sid = String(it.serviceId);
      for (const p of pairs) {
        const other = p.a === sid ? p.b : p.b === sid ? p.a : null;
        if (!other) continue;
        items.forEach((it2, j) => {
          if (j > i && (it2.personKey || 'owner') === pk && String(it2.serviceId) === other) {
            out.push({ service: nameOf(sid), other: nameOf(other), days: p.days, sameVisit: true });
          }
        });
        if (!clientId) continue;
        for (const a of st.appointments) {
          if (a.clientId !== clientId || a.id === ignoreId) continue;
          if (!['agendado', 'concluido'].includes(a.status)) continue;
          if (Math.abs(daysBetween(a.date, dateStr)) >= p.days) continue;
          const has = (a.items || []).some(
            (x) => (x.personKey || 'owner') === pk && String(x.serviceId) === other,
          );
          if (has) {
            out.push({
              service: nameOf(sid),
              other: nameOf(other),
              days: p.days,
              otherDate: a.date,
              sameVisit: false,
            });
          }
        }
      }
    });
    return out;
  };

  window.vhIncompatText = (c) =>
    c.sameVisit
      ? `${c.service} e ${c.other} não podem ser marcados juntos.`
      : `${c.service} é incompatível com ${c.other}, marcado para ${BR(c.otherDate)}. É preciso esperar ${c.days} dia(s) entre os dois.`;

  window.vhIncompatConfirmText = (list) =>
    list.map(window.vhIncompatText).join(String.fromCharCode(10)) +
    String.fromCharCode(10, 10) +
    'Deseja confirmar o agendamento mesmo assim?';

  // Ferramentas usadas também pelo arquivo das telas (fase1-telas.js)
  window.vhEsc = esc;
  window.vhBR = BR;
  window.vhCmpAdj = cmpAdj;
})();
