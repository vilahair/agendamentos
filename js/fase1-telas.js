// VilaHair - Fase 1 (telas)
// Aba Serviços (novo, editar, excluir) e aba Reajustes.
// Precisa ser carregado depois do fase1.js.
(function () {
  const esc = window.vhEsc;
  const BR = window.vhBR;
  const cmpAdj = window.vhCmpAdj;
  const money = (v) => window.fmtBRL(v);

  // ---------- 6) Aba Serviços (novo, editar, excluir) ----------
  window.vhRenderServicesTab = (view, st, ctx) => {
    const day = ctx.currentDay;
    const list = st.services
      .map((s) => {
        const pr = window.computeServicePrice(st, s.id, day);
        const inc = (st.incompat || [])
          .filter((p) => p.a === String(s.id) || p.b === String(s.id))
          .map((p) => {
            const o = p.a === String(s.id) ? p.b : p.a;
            const os = st.services.find((x) => String(x.id) === o);
            return os ? `${esc(os.name)} (${p.days} d)` : '';
          })
          .filter(Boolean);
        return `<div class='item-box row' style='justify-content:space-between;'>
          <div>
            <strong>${esc(s.name)}</strong> — Base <span class='tabular'>${money(s.price)}</span> → <strong class='tabular'>${money(pr.final)}</strong>
            <div class='muted tabular'>Etapa 1: ${s.step1}m • Pausa: ${s.pause}m • Etapa 2: ${s.step2}m</div>
            ${inc.length ? `<div class='muted'>Incompatível com: ${inc.join(', ')}</div>` : ''}
          </div>
          <div class='row'>
            <button data-edit='${esc(s.id)}'>Editar</button>
            <button class='danger hold-btn' data-hold-ms='650' data-hold-action='delSrv' data-arg1='${esc(s.id)}'><div class='hold-fill'></div><span>Segure p/ excluir</span></button>
          </div>
        </div>`;
      })
      .join('');

    view.innerHTML = `
      <div class='grid-2'>
        <div class='card'>
          <h2>Novo serviço</h2>
          <div class='field'><label>Nome</label><input id='srvName' /></div>
          <div class='grid-2'>
            <div class='field'><label>Preço base</label><input type='number' step='0.01' id='srvPrice' value='60' /></div>
            <div class='field'><label>Etapa 1 (min)</label><input type='number' id='srvStep1' value='30' /></div>
          </div>
          <div class='grid-2'>
            <div class='field'><label>Pausa (min)</label><input type='number' id='srvPause' value='0' /></div>
            <div class='field'><label>Etapa 2 (min)</label><input type='number' id='srvStep2' value='0' /></div>
          </div>
          <button class='primary' id='btnAddSrv'>Adicionar serviço</button>
        </div>
        <div class='card'>
          <h2>Serviços (prévia em ${esc(BR(day))})</h2>
          ${list || `<p class='muted'>Nenhum serviço cadastrado.</p>`}
        </div>
      </div>`;

    window.bindHoldButtons(view);
    view.querySelectorAll('[data-edit]').forEach((b) => {
      b.onclick = () => openEditService(st, b.dataset.edit, ctx);
    });

    view.querySelector('#btnAddSrv').onclick = async () => {
      const name = view.querySelector('#srvName').value.trim();
      if (!name) return window.toast('Informe o nome do serviço.');
      const srv = {
        id: 'srv-' + Date.now(),
        name,
        price: Number(view.querySelector('#srvPrice').value || 0),
        step1: Number(view.querySelector('#srvStep1').value || 15),
        pause: Number(view.querySelector('#srvPause').value || 0),
        step2: Number(view.querySelector('#srvStep2').value || 0),
        incompatibleWith: [],
      };
      if (window.sb && window.VH_AUTH?.mode === 'supabase') {
        const { error } = await window.sb.from('services').insert({
          id: srv.id,
          name: srv.name,
          price: srv.price,
          step1: srv.step1,
          pause: srv.pause,
          step2: srv.step2,
        });
        if (error) return window.toast('Erro ao salvar serviço: ' + error.message);
      }
      st.services.push(srv);
      window.addLogEntry(st, {
        type: 'servico',
        actor: 'admin',
        message: `Admin criou ${name} (${money(srv.price)}).`,
      });
      ctx.persist('Serviço adicionado.');
    };
  };

  function openEditService(st, sid, ctx) {
    const s = st.services.find((x) => String(x.id) === String(sid));
    if (!s) return;
    const others = st.services.filter((x) => String(x.id) !== String(sid));
    const cur = {};
    for (const p of st.incompat || []) {
      if (p.a === String(sid)) cur[p.b] = p.days;
      else if (p.b === String(sid)) cur[p.a] = p.days;
    }
    const on = {};
    others.forEach((o) => {
      on[o.id] = cur[o.id] != null;
    });

    window.openModal(`
      <h2>Editar serviço</h2>
      <div class='field'><label>Nome</label><input id='edName' value='${esc(s.name)}' /></div>
      <div class='grid-2'>
        <div class='field'><label>Preço base</label><input type='number' step='0.01' id='edPrice' value='${s.price}' /></div>
        <div class='field'><label>Etapa 1 (min)</label><input type='number' id='edStep1' value='${s.step1}' /></div>
      </div>
      <div class='grid-2'>
        <div class='field'><label>Pausa (min)</label><input type='number' id='edPause' value='${s.pause}' /></div>
        <div class='field'><label>Etapa 2 (min)</label><input type='number' id='edStep2' value='${s.step2}' /></div>
      </div>
      <h3>Incompatível com</h3>
      <p class='muted' style='margin-bottom:8px;'>O cliente não pode fazer os dois no mesmo dia, e precisa esperar o intervalo em dias entre um e outro. A regra vale nos dois sentidos.</p>
      ${
        others
          .map(
            (o) => `<div class='elastic-field' style='justify-content:space-between;'>
              <span class='elastic-label' data-inc='${esc(o.id)}'>${esc(o.name)}</span>
              <span class='row'>
                <input type='number' min='1' max='365' value='${cur[o.id] || 7}' data-days='${esc(o.id)}' style='width:76px;' />
                <span class='muted'>dias</span>
                <button type='button' class='elastic-btn' data-inc='${esc(o.id)}' aria-pressed='false'><span class='elastic-core'></span></button>
              </span>
            </div>`,
          )
          .join('') || `<p class='muted'>Não há outros serviços cadastrados.</p>`
      }
      <div class='row' style='margin-top:12px;'>
        <button class='primary' id='edSave'>Salvar</button>
        <button class='ghost' onclick='closeModal()'>Cancelar</button>
      </div>
    `);

    const box = document.getElementById('modalBox');
    const sync = () => {
      box.querySelectorAll('button[data-inc]').forEach((b) => {
        const v = !!on[b.dataset.inc];
        b.classList.toggle('is-on', v);
        b.setAttribute('aria-pressed', String(v));
      });
      box.querySelectorAll('input[data-days]').forEach((i) => {
        const v = !!on[i.dataset.days];
        i.disabled = !v;
        i.style.opacity = v ? '1' : '0.4';
      });
    };
    box.querySelectorAll('[data-inc]').forEach((el) => {
      el.onclick = () => {
        on[el.dataset.inc] = !on[el.dataset.inc];
        sync();
      };
    });
    sync();

    document.getElementById('edSave').onclick = async () => {
      const name = document.getElementById('edName').value.trim();
      const price = Number(document.getElementById('edPrice').value);
      const step1 = Math.floor(Number(document.getElementById('edStep1').value));
      const pause = Math.floor(Number(document.getElementById('edPause').value || 0));
      const step2 = Math.floor(Number(document.getElementById('edStep2').value || 0));
      if (!name) return window.toast('Informe o nome do serviço.');
      if (!(price >= 0)) return window.toast('Informe um preço válido.');
      if (!(step1 > 0) || pause < 0 || step2 < 0) return window.toast('Confira os tempos do serviço.');

      const timesChanged = step1 !== Number(s.step1) || pause !== Number(s.pause) || step2 !== Number(s.step2);
      const priceChanged = price !== Number(s.price);
      const openCount = st.appointments.filter(
        (a) =>
          a.status === 'agendado' &&
          a.date >= window.todayISO() &&
          (a.items || []).some((i) => String(i.serviceId) === String(sid)),
      ).length;
      if (openCount && (timesChanged || priceChanged)) {
        const ok = window.confirm(
          `${openCount} agendamento(s) em aberto usam este serviço e mantêm o preço e o tempo atuais. A mudança vale só para novos agendamentos. Continuar?`,
        );
        if (!ok) return;
      }

      const pairs = others
        .filter((o) => on[o.id])
        .map((o) => {
          const inp = [...box.querySelectorAll('input[data-days]')].find((i) => i.dataset.days === String(o.id));
          const d = Math.floor(Number(inp ? inp.value : 7)) || 7;
          return { other: String(o.id), days: Math.max(1, Math.min(365, d)) };
        });

      if (window.sb && window.VH_AUTH?.mode === 'supabase') {
        const { error } = await window.sb
          .from('services')
          .update({ name, price, step1, pause, step2 })
          .eq('id', sid);
        if (error) return window.toast('Erro ao salvar serviço: ' + error.message);
        const { error: e2 } = await window.sb.rpc('set_service_incompat', {
          p_service: String(sid),
          p_pairs: pairs,
        });
        if (e2) return window.toast('Serviço salvo, mas houve erro nas incompatibilidades: ' + e2.message);
      }

      const oldName = s.name;
      s.name = name;
      s.price = price;
      s.step1 = step1;
      s.pause = pause;
      s.step2 = step2;
      st.incompat = (st.incompat || []).filter((p) => p.a !== String(sid) && p.b !== String(sid));
      pairs.forEach((p) => st.incompat.push({ a: String(sid), b: p.other, days: p.days }));

      window.addLogEntry(st, {
        type: 'servico',
        actor: 'admin',
        message: `Admin editou ${oldName}${oldName !== name ? ` (novo nome: ${name})` : ''}: ${money(price)}, ${step1}/${pause}/${step2} min, ${pairs.length} incompatibilidade(s).`,
      });
      window.closeModal();
      if (window.sb && window.VH_AUTH?.mode === 'supabase') {
        // Recarrega para trazer o tempo antigo gravado nos agendamentos em aberto
        await window.syncFromSupabase(st, window.VH_AUTH);
      }
      ctx.persist('Serviço atualizado.');
    };
  }

  // ---------- 7) Aba Reajustes ----------
  async function savePricing(st) {
    if (!window.sb || window.VH_AUTH?.mode !== 'supabase') return;
    await window.sb.from('pricing_state').upsert({ id: 'default', state: st.pricing });
  }

  window.vhRenderPricingTab = (view, st, ctx) => {
    const today = window.todayISO();
    const rj = {};
    const dr = {};

    const toggleRows = (attr) =>
      st.services
        .map(
          (s) => `<div class='elastic-field' style='justify-content:space-between;'>
            <span class='elastic-label' data-${attr}='${esc(s.id)}'>${esc(s.name)}</span>
            <span class='row'>
              ${attr === 'rj' ? `<span class='muted tabular' data-prev='${esc(s.id)}'>—</span>` : ''}
              <button type='button' class='elastic-btn' data-${attr}='${esc(s.id)}' aria-pressed='false'><span class='elastic-core'></span></button>
            </span>
          </div>`,
        )
        .join('') || `<p class='muted'>Nenhum serviço cadastrado.</p>`;

    const adjs = [...(st.priceAdjustments || [])].sort((a, b) => cmpAdj(b, a));
    const hist = adjs
      .map((e) => {
        const upcoming = String(e.valid_from) > today;
        const names = (e.service_ids || []).map(
          (id) => (st.services.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço removido',
        );
        const v = Number(e.value);
        return `<div class='item-box row' style='justify-content:space-between;'>
          <div>
            <strong class='tabular'>${BR(e.valid_from)}</strong> • ${v > 0 ? '+' : '-'}${e.mode === 'percent' ? Math.abs(v) + '%' : money(Math.abs(v))}
            <span class='badge ${upcoming ? 'gold' : 'ok'}'>${upcoming ? 'Programado' : 'Em vigor'}</span>
            <div class='muted'>${esc(names.join(', '))}</div>
          </div>
          ${upcoming ? `<button class='danger' data-rjdel='${esc(e.id)}'>Excluir</button>` : ''}
        </div>`;
      })
      .join('');

    const rules = st.pricing.dateRules || [];
    const rulesHtml = rules.length
      ? `<div class='grid-3'>${rules
          .map(
            (r) => `<div class='item-box'>
              <div class='row' style='justify-content:space-between;'>
                <strong>${esc(r.name)}</strong>
                <span class='badge ${r.active ? 'gold' : ''}'>${r.active ? 'Ativa' : 'Pausada'}</span>
              </div>
              <div class='muted tabular' style='margin:6px 0;'>${BR(r.startDate)} até ${BR(r.endDate)} • ${r.mode === 'percent' ? r.value + '%' : money(r.value)}</div>
              <div class='row'>
                <button data-drtoggle='${esc(r.id)}'>${r.active ? 'Pausar' : 'Ativar'}</button>
                <button class='danger' data-drdel='${esc(r.id)}'>Excluir</button>
              </div>
            </div>`,
          )
          .join('')}</div>`
      : `<p class='muted'>Nenhuma regra.</p>`;

    view.innerHTML = `
      <div class='card'>
        <h2>Novo reajuste de preços</h2>
        <p class='muted' style='margin-bottom:10px;'>O reajuste soma ou subtrai do preço vigente de cada serviço marcado, a partir da data de vigência. Quem agenda uma data a partir da vigência já vê o preço novo.</p>
        <div class='grid-3'>
          <div class='field'><label>Tipo</label><select id='rjMode'><option value='percent'>Percentual (%)</option><option value='fixed'>Valor fixo (R$)</option></select></div>
          <div class='field'><label>Direção</label><select id='rjDir'><option value='up'>Aumentar</option><option value='down'>Diminuir</option></select></div>
          <div class='field'><label>Valor</label><input type='number' step='0.01' min='0' id='rjValue' value='10' /></div>
          <div class='field'><label>Vale a partir de</label><input type='date' id='rjDate' min='${today}' value='${today}' /></div>
        </div>
        <h3>Serviços reajustados</h3>
        <div class='row' style='margin-bottom:8px;'>
          <button class='ghost' id='rjAll'>Marcar todos</button>
          <button class='ghost' id='rjNone'>Desmarcar todos</button>
        </div>
        ${toggleRows('rj')}
        <button class='primary' id='rjApply'>Aplicar reajuste</button>
      </div>

      <div class='card'>
        <h2>Reajustes programados e histórico</h2>
        ${hist || `<p class='muted'>Nenhum reajuste aplicado ainda.</p>`}
      </div>

      <div class='grid-2'>
        <div class='card'>
          <h2>Nova regra por data (feriados e promoções)</h2>
          <div class='field'><label>Nome</label><input id='drName' placeholder='Ex.: Natal e Ano Novo' /></div>
          <div class='grid-2'>
            <div class='field'><label>Início</label><input type='date' id='drStart' value='${today}' /></div>
            <div class='field'><label>Fim</label><input type='date' id='drEnd' value='${window.shiftISO(today, 7)}' /></div>
          </div>
          <div class='grid-2'>
            <div class='field'><label>Tipo</label><select id='drMode'><option value='percent'>Percentual (%)</option><option value='fixed'>Valor fixo (R$)</option></select></div>
            <div class='field'><label>Valor (negativo = desconto)</label><input type='number' step='0.01' id='drValue' value='15' /></div>
          </div>
          <h3>Serviços afetados</h3>
          ${toggleRows('dr')}
          <button class='primary' id='drAdd'>+ Adicionar regra</button>
        </div>
        <div class='card'>
          <h2>Regras por data</h2>
          ${rulesHtml}
        </div>
      </div>`;

    const paint = (attr, map) => {
      view.querySelectorAll(`button[data-${attr}]`).forEach((b) => {
        const v = !!map[b.dataset[attr]];
        b.classList.toggle('is-on', v);
        b.setAttribute('aria-pressed', String(v));
      });
    };

    const refresh = () => {
      const date = view.querySelector('#rjDate').value || today;
      const mode = view.querySelector('#rjMode').value;
      const dir = view.querySelector('#rjDir').value;
      const val = Number(view.querySelector('#rjValue').value || 0) * (dir === 'down' ? -1 : 1);
      view.querySelectorAll('[data-prev]').forEach((el) => {
        const sid = el.dataset.prev;
        if (!rj[sid] || !val) {
          el.textContent = '—';
          return;
        }
        const curP = window.vhAdjustedBase(st, sid, date);
        el.textContent = `${money(curP)} → ${money(window.vhApplyAdj(curP, { mode, value: val }))}`;
      });
      paint('rj', rj);
    };

    view.querySelectorAll('[data-rj]').forEach((el) => {
      el.onclick = () => {
        rj[el.dataset.rj] = !rj[el.dataset.rj];
        refresh();
      };
    });
    view.querySelectorAll('[data-dr]').forEach((el) => {
      el.onclick = () => {
        dr[el.dataset.dr] = !dr[el.dataset.dr];
        paint('dr', dr);
      };
    });
    ['#rjMode', '#rjDir', '#rjValue', '#rjDate'].forEach((id) => {
      view.querySelector(id).oninput = refresh;
      view.querySelector(id).onchange = refresh;
    });
    view.querySelector('#rjAll').onclick = () => {
      st.services.forEach((s) => {
        rj[s.id] = true;
      });
      refresh();
    };
    view.querySelector('#rjNone').onclick = () => {
      st.services.forEach((s) => {
        rj[s.id] = false;
      });
      refresh();
    };

    view.querySelector('#rjApply').onclick = async () => {
      const date = view.querySelector('#rjDate').value;
      const mode = view.querySelector('#rjMode').value;
      const dir = view.querySelector('#rjDir').value;
      const raw = Number(view.querySelector('#rjValue').value);
      const ids = st.services.filter((s) => rj[s.id]).map((s) => String(s.id));
      if (!(raw > 0)) return window.toast('Informe um valor maior que zero.');
      if (!date || date < today) return window.toast('A data de vigência precisa ser hoje ou futura.');
      if (!ids.length) return window.toast('Marque pelo menos um serviço.');
      const signed = dir === 'down' ? -raw : raw;
      const label = `${signed > 0 ? '+' : '-'}${mode === 'percent' ? raw + '%' : money(raw)}`;
      if (!window.confirm(`Aplicar ${label} a partir de ${BR(date)} em ${ids.length} serviço(s)?`)) return;

      let row = {
        id: 'local-' + Date.now(),
        valid_from: date,
        mode,
        value: signed,
        service_ids: ids,
        created_at: new Date().toISOString(),
      };
      if (window.sb && window.VH_AUTH?.mode === 'supabase') {
        const { data, error } = await window.sb
          .from('price_adjustments')
          .insert({ valid_from: date, mode, value: signed, service_ids: ids })
          .select()
          .single();
        if (error) return window.toast('Erro ao salvar reajuste: ' + error.message);
        row = data;
      }
      st.priceAdjustments = st.priceAdjustments || [];
      st.priceAdjustments.push(row);
      st.priceAdjustments.sort(cmpAdj);
      const names = st.services.filter((s) => ids.includes(String(s.id))).map((s) => s.name);
      window.addLogEntry(st, {
        type: 'preco',
        actor: 'admin',
        message: `Admin aplicou reajuste de ${label} a partir de ${BR(date)}: ${names.join(', ')}.`,
      });
      ctx.persist('Reajuste aplicado.');
      offerUpdateOpenAppointments(st, row, ctx);
    };

    view.querySelectorAll('[data-rjdel]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.rjdel;
        if (!window.confirm('Excluir este reajuste programado? Agendamentos já atualizados para ele não voltam sozinhos.')) return;
        if (window.sb && window.VH_AUTH?.mode === 'supabase') {
          const { error } = await window.sb.from('price_adjustments').delete().eq('id', id);
          if (error) return window.toast('Erro ao excluir: ' + error.message);
        }
        st.priceAdjustments = (st.priceAdjustments || []).filter((e) => String(e.id) !== String(id));
        window.addLogEntry(st, { type: 'preco', actor: 'admin', message: 'Admin excluiu um reajuste programado.' });
        ctx.persist('Reajuste excluído.');
      };
    });

    view.querySelector('#drAdd').onclick = async () => {
      const name = view.querySelector('#drName').value.trim();
      const startDate = view.querySelector('#drStart').value;
      const endDate = view.querySelector('#drEnd').value;
      const mode = view.querySelector('#drMode').value;
      const value = Number(view.querySelector('#drValue').value || 0);
      const serviceIds = st.services.filter((s) => dr[s.id]).map((s) => s.id);
      if (!name || !startDate || !endDate) return window.toast('Preencha nome e datas.');
      if (endDate < startDate) return window.toast('A data final não pode ser antes da inicial.');
      if (!serviceIds.length) return window.toast('Marque pelo menos um serviço.');
      st.pricing.dateRules.push({
        id: 'dr-' + Date.now(),
        name,
        startDate,
        endDate,
        mode,
        value,
        serviceIds,
        active: true,
      });
      await savePricing(st);
      window.addLogEntry(st, {
        type: 'preco',
        actor: 'admin',
        message: `Admin criou a regra por data ${name} (${BR(startDate)} a ${BR(endDate)}).`,
      });
      ctx.persist('Regra adicionada.');
    };

    view.querySelectorAll('[data-drtoggle]').forEach((b) => {
      b.onclick = () => window.toggleDateRule(b.dataset.drtoggle);
    });
    view.querySelectorAll('[data-drdel]').forEach((b) => {
      b.onclick = () => window.deleteDateRule(b.dataset.drdel);
    });

    refresh();
  };

  // Depois de um reajuste: o que fazer com os agendamentos em aberto afetados
  function offerUpdateOpenAppointments(st, row, ctx) {
    const ids = (row.service_ids || []).map(String);
    const affected = st.appointments
      .filter((a) => a.status === 'agendado' && a.date >= row.valid_from)
      .map((a) => {
        const changes = (a.items || [])
          .filter((it) => ids.includes(String(it.serviceId)))
          .map((it) => ({
            it,
            old: Number(it.price || 0),
            nw: window.computeServicePrice(st, it.serviceId, a.date).final,
          }))
          .filter((c) => Math.abs(c.old - c.nw) > 0.004);
        return changes.length ? { a, changes } : null;
      })
      .filter(Boolean);
    if (!affected.length) return;

    const nameOf = (id) => (st.services.find((s) => String(s.id) === String(id)) || {}).name || 'Serviço';
    window.openModal(`
      <h2>Agendamentos em aberto afetados</h2>
      <p class='muted' style='margin-bottom:10px;'>${affected.length} agendamento(s) já marcados caem a partir da vigência e estão com o preço antigo. O que fazer?</p>
      <div style='max-height:44vh;overflow:auto;'>
        ${affected
          .map(
            ({ a, changes }) => `<label class='item-box' style='display:block;cursor:pointer;'>
              <input type='checkbox' data-ap='${esc(a.id)}' style='min-height:auto;margin-right:8px;' />
              <strong>${esc(a.clientName || 'Cliente')}</strong> • ${BR(a.date)} ${esc(a.start)}
              <div class='muted'>${changes.map((c) => `${esc(nameOf(c.it.serviceId))}: ${money(c.old)} → ${money(c.nw)}`).join(' • ')}</div>
            </label>`,
          )
          .join('')}
      </div>
      <div class='row' style='margin-top:12px;'>
        <button id='upKeep'>Manter todos</button>
        <button id='upAll' class='primary'>Atualizar todos</button>
        <button id='upSel'>Atualizar os marcados</button>
      </div>
    `);

    const apply = async (list) => {
      let errors = 0;
      for (const { a, changes } of list) {
        const items = (a.items || []).map((it) => {
          const c = changes.find((x) => x.it === it);
          return c ? { ...it, price: c.nw } : it;
        });
        const total = Math.round(items.reduce((s, it) => s + Number(it.price || 0), 0) * 100) / 100;
        if (window.sb && window.VH_AUTH?.mode === 'supabase') {
          const { error } = await window.sb.from('appointments').update({ items, total }).eq('id', a.id);
          if (error) {
            errors++;
            continue;
          }
        }
        a.items = items;
        a.total = total;
      }
      return errors;
    };

    document.getElementById('upKeep').onclick = () => {
      window.addLogEntry(st, {
        type: 'preco',
        actor: 'admin',
        message: `Admin manteve o preço de ${affected.length} agendamento(s) em aberto após o reajuste.`,
      });
      window.closeModal();
      ctx.persist('Agendamentos mantidos com o preço antigo.');
    };
    const run = async (list) => {
      const errors = await apply(list);
      window.addLogEntry(st, {
        type: 'preco',
        actor: 'admin',
        message: `Admin atualizou o preço de ${list.length - errors} agendamento(s) em aberto após o reajuste.`,
      });
      window.closeModal();
      ctx.persist(errors ? `${errors} agendamento(s) não puderam ser atualizados.` : 'Preços atualizados.');
    };
    document.getElementById('upAll').onclick = () => run(affected);
    document.getElementById('upSel').onclick = () => {
      const marked = [...document.querySelectorAll('#modalBox [data-ap]')]
        .filter((c) => c.checked)
        .map((c) => c.dataset.ap);
      const list = affected.filter(({ a }) => marked.includes(String(a.id)));
      if (!list.length) return window.toast('Marque pelo menos um agendamento.');
      run(list);
    };
  }
})();
