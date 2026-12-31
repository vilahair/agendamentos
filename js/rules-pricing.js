// VilaHair - Regras extras, Fase 1 (núcleo e telas) consolidado
// Ordem interna garantida: fase1.js -> fase1-telas.js -> regras.js

// ==================== 1. FASE 1 (NÚCLEO) ====================
// Ordem alfabética, forma de pagamento, sincronização dos dados novos,
// preço com reajustes por vigência e incompatibilidade entre serviços.
(function () {
  const esc = (v) =>
    String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(new RegExp(String.fromCharCode(34), "g"), "&quot;")
      .replace(/'/g, "&#39;");
  const money = (v) => window.fmtBRL(v);
  const BR = (iso) => {
    const p = String(iso || "").split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || "");
  };
  const cmpAdj = (a, b) =>
    String(a.valid_from).localeCompare(String(b.valid_from)) ||
    String(a.created_at).localeCompare(String(b.created_at));

  // ---------- 1) Ordem alfabética em todas as listas ----------
  const collator = new Intl.Collator("pt-BR", {
    sensitivity: "base",
    numeric: true,
  });
  const byName = (a, b) => collator.compare(a.name || "", b.name || "");
  window.vhSortLists = (st) => {
    for (const k of ["services", "barbers", "clients"]) {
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
    ["pix", "PIX"],
    ["credito", "Crédito"],
    ["debito", "Débito"],
    ["dinheiro", "Dinheiro"],
  ];
  window.vhPayLabel = (p) =>
    (PAY.find((x) => x[0] === p) || [null, "Não informado"])[1];

  window.vhAskPayment = (appt) =>
    new Promise((resolve) => {
      let done = false;
      const bd = document.getElementById("modalBackdrop");
      const onBackdrop = (e) => {
        if (e.target.id === "modalBackdrop") finish(null);
      };
      const finish = (v) => {
        if (done) return;
        done = true;
        if (bd) bd.removeEventListener("click", onBackdrop);
        window.closeModal();
        resolve(v);
      };
      window.openModal(`
        <h2>Forma de pagamento</h2>
        <p class='muted' style='margin-bottom:12px;'>${appt ? `${esc(appt.clientName || "")} • ${money(appt.total)}` : ""}<br/>Escolha como o pagamento foi feito para concluir o atendimento.</p>
        <div class='grid-3'>${PAY.map(([k, l]) => `<button class='primary' data-pay='${k}'>${l}</button>`).join("")}</div>
        <div class='row' style='margin-top:12px;'><button class='ghost' id='payCancel'>Cancelar</button></div>
      `);
      document.querySelectorAll("[data-pay]").forEach((b) => {
        b.onclick = () => finish(b.dataset.pay);
      });
      document.getElementById("payCancel").onclick = () => finish(null);
      if (bd) bd.addEventListener("click", onBackdrop);
    });

  // ---------- 3) Carrega os dados novos junto com a sincronização ----------
  const prevSync = window.syncFromSupabase;
  window.syncFromSupabase = async function (st, auth) {
    await prevSync.apply(this, arguments);
    if (!window.sb || auth?.mode !== "supabase") return st;

    const [adj, inc, pay] = await Promise.all([
      window.sb
        .from("price_adjustments")
        .select("*")
        .order("valid_from", { ascending: true })
        .order("created_at", { ascending: true }),
      window.sb.from("service_incompatibilities").select("*"),
      window.sb.from("appointments").select("id, payment_method"),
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
      for (const a of st.appointments) a.paymentMethod = m[a.id] || "";
    }
    // O reajuste geral antigo foi substituído pelos reajustes com vigência
    if (st.pricing && st.pricing.globalAdjustment)
      st.pricing.globalAdjustment.active = false;

    window.saveLocalState(st);
    return st;
  };

  // ---------- 4) Preço vigente na data (base + reajustes + regras por data) ----------
  window.vhApplyAdj = (price, e) => {
    const v = Number(e.value || 0);
    const next = e.mode === "percent" ? price * (1 + v / 100) : price + v;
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
    Math.round(
      (new Date(d1 + "T12:00:00") - new Date(d2 + "T12:00:00")) / 86400000,
    );

  window.vhFindIncompat = (st, items, dateStr, clientId, ignoreId) => {
    const out = [];
    const pairs = st.incompat || [];
    if (!pairs.length) return out;
    const nameOf = (id) =>
      (st.services.find((s) => String(s.id) === String(id)) || {}).name ||
      "Serviço";
    items.forEach((it, i) => {
      const pk = it.personKey || "owner";
      const sid = String(it.serviceId);
      for (const p of pairs) {
        const other = p.a === sid ? p.b : p.b === sid ? p.a : null;
        if (!other) continue;
        items.forEach((it2, j) => {
          if (
            j > i &&
            (it2.personKey || "owner") === pk &&
            String(it2.serviceId) === other
          ) {
            out.push({
              service: nameOf(sid),
              other: nameOf(other),
              days: p.days,
              sameVisit: true,
            });
          }
        });
        if (!clientId) continue;
        for (const a of st.appointments) {
          if (a.clientId !== clientId || a.id === ignoreId) continue;
          if (!["agendado", "concluido"].includes(a.status)) continue;
          if (Math.abs(daysBetween(a.date, dateStr)) >= p.days) continue;
          const has = (a.items || []).some(
            (x) =>
              (x.personKey || "owner") === pk && String(x.serviceId) === other,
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
    "Deseja confirmar o agendamento mesmo assim?";

  // Ferramentas usadas também pelas telas (Fase 1 - telas e Fase 2)
  window.vhEsc = esc;
  window.vhBR = BR;
  window.vhCmpAdj = cmpAdj;
})();

// ==================== 2. FASE 1 (TELAS) ====================
// Aba Serviços (novo, editar, excluir) e aba Reajustes.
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
            return os ? `${esc(os.name)} (${p.days} d)` : "";
          })
          .filter(Boolean);
        return `<div class='item-box row service-item-row'>
          <div class='service-item-info'>
            <strong>${esc(s.name)}</strong> — ${s.priceFrom ? "A partir de " : "Base "}<span class='tabular'>${money(s.price)}</span> → <strong class='tabular'>${money(pr.final)}</strong>
            <div class='muted tabular'>Etapa 1: ${s.step1}m • Pausa: ${s.pause}m • Etapa 2: ${s.step2}m</div>
            ${inc.length ? `<div class='muted'>Incompatível com: ${inc.join(", ")}</div>` : ""}
          </div>
          <div class='row service-item-actions'>
            <button type='button' data-edit='${esc(s.id)}' aria-label='Editar serviço ${esc(s.name)}'>Editar</button>
            <button type='button' class='danger hold-btn' data-hold-action='delSrv' data-arg1='${esc(s.id)}'><span class='hold-fill'></span><span class='hold-label'>Deslize para excluir</span><span class='hold-thumb' aria-hidden='true'>›</span></button>
          </div>
        </div>`;
      })
      .join("");

    view.innerHTML = `
      <div class='grid-2'>
        <div class='card'>
          <h2>Novo serviço</h2>
          <div class='field'><label>Nome</label><input id='srvName' /></div>
          <div class='grid-2'>
            <div class='field'><label>Preço base / inicial</label><input type='number' step='0.01' id='srvPrice' value='60' /></div>
            <div class='field'>${window.elasticToggleHTML("srvPriceFrom", false, "Preço a partir de (confirmar valor antes do atendimento)")}</div>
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
    window.bindElasticToggles(view);
    view.querySelectorAll("[data-edit]").forEach((b) => {
      b.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openEditService(st, b.dataset.edit, ctx);
      });
    });

    view.querySelector("#btnAddSrv").onclick = async () => {
      const name = view.querySelector("#srvName").value.trim();
      if (!name) return window.toast("Informe o nome do serviço.");
      const srv = {
        id: "srv-" + Date.now(),
        name,
        price: Number(view.querySelector("#srvPrice").value || 0),
        priceFrom: view.querySelector("#srvPriceFrom").getAttribute("aria-pressed") === "true",
        step1: Number(view.querySelector("#srvStep1").value || 15),
        pause: Number(view.querySelector("#srvPause").value || 0),
        step2: Number(view.querySelector("#srvStep2").value || 0),
        incompatibleWith: [],
      };
      if (window.sb && window.VH_AUTH?.mode === "supabase") {
        const { error } = await window.sb.from("services").insert({
          id: srv.id,
          name: srv.name,
          price: srv.price,
          step1: srv.step1,
          pause: srv.pause,
          step2: srv.step2,
          price_from: srv.priceFrom,
        });
        if (error)
          return window.toast("Erro ao salvar serviço: " + error.message);
      }
      st.services.push(srv);
      window.addLogEntry(st, {
        type: "servico",
        actor: "admin",
        message: `Admin criou ${name} (${money(srv.price)}).`,
      });
      ctx.persist("Serviço adicionado.");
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
        <div class='field'><label>Preço base / inicial</label><input type='number' step='0.01' id='edPrice' value='${s.price}' /></div>
        <div class='field'>${window.elasticToggleHTML("edPriceFrom", Boolean(s.priceFrom), "Preço a partir de")}</div>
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
            (
              o,
            ) => `<div class='elastic-field service-incompat-row'>
              <span class='elastic-label service-incompat-name' data-inc='${esc(o.id)}'>${esc(o.name)}</span>
              <span class='row service-incompat-controls'>
                <input type='number' min='1' max='365' value='${cur[o.id] || 7}' data-days='${esc(o.id)}' />
                <span class='muted'>dias</span>
                <button type='button' class='elastic-btn' data-inc='${esc(o.id)}' aria-pressed='false' aria-label='Definir ${esc(o.name)} como incompatível'><span class='elastic-core'></span></button>
              </span>
            </div>`,
          )
          .join("") ||
        `<p class='muted'>Não há outros serviços cadastrados.</p>`
      }
      <div class='row' style='margin-top:12px;'>
        <button class='primary' id='edSave'>Salvar</button>
        <button class='ghost' onclick='closeModal()'>Cancelar</button>
      </div>
    `);

    const box = document.getElementById("modalBox");
    window.bindElasticToggles(box);
    const sync = () => {
      box.querySelectorAll("button[data-inc]").forEach((b) => {
        const v = !!on[b.dataset.inc];
        b.classList.toggle("is-on", v);
        b.setAttribute("aria-pressed", String(v));
      });
      box.querySelectorAll("input[data-days]").forEach((i) => {
        const v = !!on[i.dataset.days];
        i.disabled = !v;
        i.style.opacity = v ? "1" : "0.4";
      });
    };
    box.querySelectorAll("[data-inc]").forEach((el) => {
      el.onclick = () => {
        on[el.dataset.inc] = !on[el.dataset.inc];
        sync();
      };
    });
    sync();

    document.getElementById("edSave").onclick = async () => {
      const name = document.getElementById("edName").value.trim();
      const price = Number(document.getElementById("edPrice").value);
      const priceFrom = document.getElementById("edPriceFrom").getAttribute("aria-pressed") === "true";
      const step1 = Math.floor(
        Number(document.getElementById("edStep1").value),
      );
      const pause = Math.floor(
        Number(document.getElementById("edPause").value || 0),
      );
      const step2 = Math.floor(
        Number(document.getElementById("edStep2").value || 0),
      );
      if (!name) return window.toast("Informe o nome do serviço.");
      if (!(price >= 0)) return window.toast("Informe um preço válido.");
      if (!(step1 > 0) || pause < 0 || step2 < 0)
        return window.toast("Confira os tempos do serviço.");

      const timesChanged =
        step1 !== Number(s.step1) ||
        pause !== Number(s.pause) ||
        step2 !== Number(s.step2);
      const priceChanged = price !== Number(s.price);
      const openCount = st.appointments.filter(
        (a) =>
          a.status === "agendado" &&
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
          const inp = [...box.querySelectorAll("input[data-days]")].find(
            (i) => i.dataset.days === String(o.id),
          );
          const d = Math.floor(Number(inp ? inp.value : 7)) || 7;
          return { other: String(o.id), days: Math.max(1, Math.min(365, d)) };
        });

      if (window.sb && window.VH_AUTH?.mode === "supabase") {
        const { error } = await window.sb
          .from("services")
          .update({ name, price, price_from: priceFrom, step1, pause, step2 })
          .eq("id", sid);
        if (error)
          return window.toast("Erro ao salvar serviço: " + error.message);
        const { error: e2 } = await window.sb.rpc("set_service_incompat", {
          p_service: String(sid),
          p_pairs: pairs,
        });
        if (e2)
          return window.toast(
            "Serviço salvo, mas houve erro nas incompatibilidades: " +
              e2.message,
          );
      }

      const oldName = s.name;
      s.name = name;
      s.price = price;
      s.priceFrom = priceFrom;
      s.step1 = step1;
      s.pause = pause;
      s.step2 = step2;
      st.incompat = (st.incompat || []).filter(
        (p) => p.a !== String(sid) && p.b !== String(sid),
      );
      pairs.forEach((p) =>
        st.incompat.push({ a: String(sid), b: p.other, days: p.days }),
      );

      window.addLogEntry(st, {
        type: "servico",
        actor: "admin",
        message: `Admin editou ${oldName}${oldName !== name ? ` (novo nome: ${name})` : ""}: ${money(price)}, ${step1}/${pause}/${step2} min, ${pairs.length} incompatibilidade(s).`,
      });
      window.closeModal();
      if (window.sb && window.VH_AUTH?.mode === "supabase") {
        // Recarrega para trazer o tempo antigo gravado nos agendamentos em aberto
        await window.syncFromSupabase(st, window.VH_AUTH);
      }
      ctx.persist("Serviço atualizado.");
    };
  }

  // ---------- 7) Aba Reajustes ----------
  async function savePricing(st) {
    if (!window.sb || window.VH_AUTH?.mode !== "supabase") return;
    await window.sb
      .from("pricing_state")
      .upsert({ id: "default", state: st.pricing });
  }

  window.vhRenderPricingTab = (view, st, ctx) => {
    const today = window.todayISO();
    const rj = {};
    const dr = {};

    const toggleRows = (attr) =>
      st.services
        .map(
          (
            s,
          ) => `<div class='elastic-field ${attr === "rj" ? "pricing-service-row" : "pricing-rule-service-row"}'>
            <span class='elastic-label' data-${attr}='${esc(s.id)}'>${esc(s.name)}</span>
            <span class='row'>
              ${attr === "rj" ? `<span class='muted tabular' data-prev='${esc(s.id)}'>—</span>` : ""}
              <button type='button' class='elastic-btn' data-${attr}='${esc(s.id)}' aria-pressed='false'><span class='elastic-core'></span></button>
            </span>
          </div>`,
        )
        .join("") || `<p class='muted'>Nenhum serviço cadastrado.</p>`;

    const adjs = [...(st.priceAdjustments || [])].sort((a, b) => cmpAdj(b, a));
    const hist = adjs
      .map((e) => {
        const upcoming = String(e.valid_from) > today;
        const names = (e.service_ids || []).map(
          (id) =>
            (st.services.find((s) => String(s.id) === String(id)) || {}).name ||
            "Serviço removido",
        );
        const v = Number(e.value);
        return `<div class='item-box row' style='justify-content:space-between;'>
          <div>
            <strong class='tabular'>${BR(e.valid_from)}</strong> • ${v > 0 ? "+" : "-"}${e.mode === "percent" ? Math.abs(v) + "%" : money(Math.abs(v))}
            <span class='badge ${upcoming ? "gold" : "ok"}'>${upcoming ? "Programado" : "Em vigor"}</span>
            <div class='muted'>${esc(names.join(", "))}</div>
          </div>
          ${upcoming ? `<button class='danger' data-rjdel='${esc(e.id)}'>Excluir</button>` : ""}
        </div>`;
      })
      .join("");

    const rules = st.pricing.dateRules || [];
    const rulesHtml = rules.length
      ? `<div class='grid-3'>${rules
          .map(
            (r) => `<div class='item-box'>
              <div class='row' style='justify-content:space-between;'>
                <strong>${esc(r.name)}</strong>
                <span class='badge ${r.active ? "gold" : ""}'>${r.active ? "Ativa" : "Pausada"}</span>
              </div>
              <div class='muted tabular' style='margin:6px 0;'>${BR(r.startDate)} até ${BR(r.endDate)} • ${r.mode === "percent" ? r.value + "%" : money(r.value)}</div>
              <div class='row'>
                <button data-drtoggle='${esc(r.id)}'>${r.active ? "Pausar" : "Ativar"}</button>
                <button class='danger' data-drdel='${esc(r.id)}'>Excluir</button>
              </div>
            </div>`,
          )
          .join("")}</div>`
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
        <div class='row pricing-actions' style='margin-bottom:8px;'>
          <button class='ghost' id='rjAll'>Marcar todos</button>
          <button class='ghost' id='rjNone'>Desmarcar todos</button>
        </div>
        <div class='pricing-service-list'>${toggleRows("rj")}</div>
        <button class='primary pricing-apply' id='rjApply'>Aplicar reajuste</button>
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
            <div class='field'><label>Direção</label><select id='drDir'><option value='up'>Aumentar</option><option value='down'>Diminuir</option></select></div>
            <div class='field'><label>Valor</label><input type='number' step='0.01' min='0' id='drValue' value='15' /></div>
          </div>
          <h3>Serviços afetados</h3>
          <div class='pricing-service-list pricing-rule-card'>${toggleRows("dr")}</div>
          <button class='primary pricing-apply' id='drAdd'>+ Adicionar regra</button>
        </div>
        <div class='card'>
          <h2>Regras por data</h2>
          ${rulesHtml}
        </div>
      </div>`;

    const paint = (attr, map) => {
      view.querySelectorAll(`button[data-${attr}]`).forEach((b) => {
        const v = !!map[b.dataset[attr]];
        b.classList.toggle("is-on", v);
        b.setAttribute("aria-pressed", String(v));
      });
    };

    const refresh = () => {
      const date = view.querySelector("#rjDate").value || today;
      const mode = view.querySelector("#rjMode").value;
      const dir = view.querySelector("#rjDir").value;
      const val =
        Number(view.querySelector("#rjValue").value || 0) *
        (dir === "down" ? -1 : 1);
      view.querySelectorAll("[data-prev]").forEach((el) => {
        const sid = el.dataset.prev;
        if (!rj[sid] || !val) {
          el.textContent = "—";
          return;
        }
        const curP = window.vhAdjustedBase(st, sid, date);
        el.textContent = `${money(curP)} → ${money(window.vhApplyAdj(curP, { mode, value: val }))}`;
      });
      paint("rj", rj);
    };

    view.querySelectorAll("[data-rj]").forEach((el) => {
      el.onclick = () => {
        rj[el.dataset.rj] = !rj[el.dataset.rj];
        refresh();
      };
    });
    view.querySelectorAll("[data-dr]").forEach((el) => {
      el.onclick = () => {
        dr[el.dataset.dr] = !dr[el.dataset.dr];
        paint("dr", dr);
      };
    });
    ["#rjMode", "#rjDir", "#rjValue", "#rjDate"].forEach((id) => {
      view.querySelector(id).oninput = refresh;
      view.querySelector(id).onchange = refresh;
    });
    view.querySelector("#rjAll").onclick = () => {
      st.services.forEach((s) => {
        rj[s.id] = true;
      });
      refresh();
    };
    view.querySelector("#rjNone").onclick = () => {
      st.services.forEach((s) => {
        rj[s.id] = false;
      });
      refresh();
    };

    view.querySelector("#rjApply").onclick = async () => {
      const date = view.querySelector("#rjDate").value;
      const mode = view.querySelector("#rjMode").value;
      const dir = view.querySelector("#rjDir").value;
      const raw = Number(view.querySelector("#rjValue").value);
      const ids = st.services.filter((s) => rj[s.id]).map((s) => String(s.id));
      if (!(raw > 0)) return window.toast("Informe um valor maior que zero.");
      if (!date || date < today)
        return window.toast("A data de vigência precisa ser hoje ou futura.");
      if (!ids.length) return window.toast("Marque pelo menos um serviço.");
      const signed = dir === "down" ? -raw : raw;
      const label = `${signed > 0 ? "+" : "-"}${mode === "percent" ? raw + "%" : money(raw)}`;
      if (
        !window.confirm(
          `Aplicar ${label} a partir de ${BR(date)} em ${ids.length} serviço(s)?`,
        )
      )
        return;

      let row = {
        id: "local-" + Date.now(),
        valid_from: date,
        mode,
        value: signed,
        service_ids: ids,
        created_at: new Date().toISOString(),
      };
      if (window.sb && window.VH_AUTH?.mode === "supabase") {
        const { data, error } = await window.sb
          .from("price_adjustments")
          .insert({ valid_from: date, mode, value: signed, service_ids: ids })
          .select()
          .single();
        if (error)
          return window.toast("Erro ao salvar reajuste: " + error.message);
        row = data;
      }
      st.priceAdjustments = st.priceAdjustments || [];
      st.priceAdjustments.push(row);
      st.priceAdjustments.sort(cmpAdj);
      const names = st.services
        .filter((s) => ids.includes(String(s.id)))
        .map((s) => s.name);
      window.addLogEntry(st, {
        type: "preco",
        actor: "admin",
        message: `Admin aplicou reajuste de ${label} a partir de ${BR(date)}: ${names.join(", ")}.`,
      });
      ctx.persist("Reajuste aplicado.");
      offerUpdateOpenAppointments(st, row, ctx);
    };

    view.querySelectorAll("[data-rjdel]").forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.rjdel;
        if (
          !window.confirm(
            "Excluir este reajuste programado? Agendamentos já atualizados para ele não voltam sozinhos.",
          )
        )
          return;
        if (window.sb && window.VH_AUTH?.mode === "supabase") {
          const { error } = await window.sb
            .from("price_adjustments")
            .delete()
            .eq("id", id);
          if (error) return window.toast("Erro ao excluir: " + error.message);
        }
        st.priceAdjustments = (st.priceAdjustments || []).filter(
          (e) => String(e.id) !== String(id),
        );
        window.addLogEntry(st, {
          type: "preco",
          actor: "admin",
          message: "Admin excluiu um reajuste programado.",
        });
        ctx.persist("Reajuste excluído.");
      };
    });

    view.querySelector("#drAdd").onclick = async () => {
      const name = view.querySelector("#drName").value.trim();
      const startDate = view.querySelector("#drStart").value;
      const endDate = view.querySelector("#drEnd").value;
      const mode = view.querySelector("#drMode").value;
      const rawValue = Number(view.querySelector("#drValue").value || 0);
      const value = view.querySelector("#drDir").value === "down" ? -rawValue : rawValue;
      const serviceIds = st.services.filter((s) => dr[s.id]).map((s) => s.id);
      if (!name || !startDate || !endDate)
        return window.toast("Preencha nome e datas.");
      if (endDate < startDate)
        return window.toast("A data final não pode ser antes da inicial.");
      if (!serviceIds.length)
        return window.toast("Marque pelo menos um serviço.");
      st.pricing.dateRules.push({
        id: "dr-" + Date.now(),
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
        type: "preco",
        actor: "admin",
        message: `Admin criou a regra por data ${name} (${BR(startDate)} a ${BR(endDate)}).`,
      });
      ctx.persist("Regra adicionada.");
    };

    view.querySelectorAll("[data-drtoggle]").forEach((b) => {
      b.onclick = () => window.toggleDateRule(b.dataset.drtoggle);
    });
    view.querySelectorAll("[data-drdel]").forEach((b) => {
      b.onclick = () => window.deleteDateRule(b.dataset.drdel);
    });

    refresh();
  };

  // Depois de um reajuste: o que fazer com os agendamentos em aberto afetados
  function offerUpdateOpenAppointments(st, row, ctx) {
    const ids = (row.service_ids || []).map(String);
    const affected = st.appointments
      .filter((a) => a.status === "agendado" && a.date >= row.valid_from)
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

    const nameOf = (id) =>
      (st.services.find((s) => String(s.id) === String(id)) || {}).name ||
      "Serviço";
    window.openModal(`
      <h2>Agendamentos em aberto afetados</h2>
      <p class='muted' style='margin-bottom:10px;'>${affected.length} agendamento(s) já marcados caem a partir da vigência e estão com o preço antigo. O que fazer?</p>
      <div style='max-height:44vh;overflow:auto;'>
        ${affected
          .map(
            ({
              a,
              changes,
            }) => `<label class='item-box' style='display:block;cursor:pointer;'>
              <input type='checkbox' data-ap='${esc(a.id)}' style='min-height:auto;margin-right:8px;' />
              <strong>${esc(a.clientName || "Cliente")}</strong> • ${BR(a.date)} ${esc(a.start)}
              <div class='muted'>${changes.map((c) => `${esc(nameOf(c.it.serviceId))}: ${money(c.old)} → ${money(c.nw)}`).join(" • ")}</div>
            </label>`,
          )
          .join("")}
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
        const total =
          Math.round(
            items.reduce((s, it) => s + Number(it.price || 0), 0) * 100,
          ) / 100;
        if (window.sb && window.VH_AUTH?.mode === "supabase") {
          const { error } = await window.sb
            .from("appointments")
            .update({ items, total })
            .eq("id", a.id);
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

    document.getElementById("upKeep").onclick = () => {
      window.addLogEntry(st, {
        type: "preco",
        actor: "admin",
        message: `Admin manteve o preço de ${affected.length} agendamento(s) em aberto após o reajuste.`,
      });
      window.closeModal();
      ctx.persist("Agendamentos mantidos com o preço antigo.");
    };
    const run = async (list) => {
      const errors = await apply(list);
      window.addLogEntry(st, {
        type: "preco",
        actor: "admin",
        message: `Admin atualizou o preço de ${list.length - errors} agendamento(s) em aberto após o reajuste.`,
      });
      window.closeModal();
      ctx.persist(
        errors
          ? `${errors} agendamento(s) não puderam ser atualizados.`
          : "Preços atualizados.",
      );
    };
    document.getElementById("upAll").onclick = () => run(affected);
    document.getElementById("upSel").onclick = () => {
      const marked = [...document.querySelectorAll("#modalBox [data-ap]")]
        .filter((c) => c.checked)
        .map((c) => c.dataset.ap);
      const list = affected.filter(({ a }) => marked.includes(String(a.id)));
      if (!list.length)
        return window.toast("Marque pelo menos um agendamento.");
      run(list);
    };
  }
})();

// ==================== 3. REGRAS EXTRAS (EX-REGRAS.JS) ====================
// Serviços por barbeiro, antecedência de agendamento, troca de senha,
// lista de usuários (admin) e nome do admin nos registros.
(function () {
  const esc = (v) =>
    String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(new RegExp(String.fromCharCode(34), "g"), "&quot;")
      .replace(/'/g, "&#39;");

  const myRole = () => window.VH_AUTH?.profile?.role || "";
  const myName = () => window.VH_AUTH?.profile?.full_name || "Admin";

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
    actor === "admin" || String(actor || "").startsWith("admin:");
  window.vhActorLabel = (actor) =>
    String(actor || "").startsWith("admin:")
      ? `${String(actor).slice(6)} (admin)`
      : actor;
  window.vhBookedBy = (a) =>
    a && a.createdBy && String(a.createdBy).endsWith("(admin)")
      ? `<div class='muted'>Agendado por ${esc(a.createdBy)}</div>`
      : "";

  const origLog = window.addLogEntry;
  window.addLogEntry = function (st, entry) {
    if (entry && entry.actor === "admin" && myRole() === "admin") {
      const label = window.vhAdminLabel();
      let msg = String(entry.message || "");
      if (!msg.includes("(admin)")) {
        msg = msg.startsWith("Admin ")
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
    const isAdmin = myRole() === "admin";
    const out = [];
    for (const s of st.services) {
      if (window.vhServiceEnabled(st, barberId, s.id)) out.push(s);
      else if (isAdmin && opts && opts.includeOff)
        out.push({ ...s, _off: true });
    }
    return out;
  };

  window.vhFixDraft = (st, items) => {
    for (const it of items) {
      const ok = window.vhServicesFor(st, it.barberId);
      if (!ok.some((s) => s.id === it.serviceId))
        it.serviceId = ok[0] ? ok[0].id : "";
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
      (new Date(dateStr + "T12:00:00") - new Date(now.date + "T12:00:00")) /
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
    if (role !== "admin" && !window.vhServiceEnabled(st, barberId, serviceId))
      return [];
    let slots = origFree.apply(this, arguments);
    if (role === "cliente") {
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
    if (!window.sb || auth?.mode !== "supabase") return st;

    const [svc, rules, made] = await Promise.all([
      window.sb.from("barber_services").select("barber_id, service_id"),
      window.sb.from("barber_booking_rules").select("*"),
      window.sb.from("appointments").select("id, created_by"),
    ]);

    if (!svc.error && Array.isArray(svc.data)) {
      const on = {};
      for (const r of svc.data) {
        (on[r.barber_id] = on[r.barber_id] || new Set()).add(
          String(r.service_id),
        );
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
      for (const a of st.appointments)
        a.createdBy = m[a.id] || a.createdBy || "";
    }

    if (auth.profile?.role === "admin") {
      const { data, error } = await window.sb.rpc("admin_list_users");
      if (!error && Array.isArray(data)) {
        st.adminUsers = data;
        st.clients = data
          .filter((u) => u.role === "cliente")
          .map((u) => ({
            id: u.id,
            name: u.full_name || u.email,
            whatsapp: u.whatsapp || "",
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
    document.getElementById("cpSave").onclick = async () => {
      const oldP = document.getElementById("cpOld").value;
      const p1 = document.getElementById("cpNew1").value;
      const p2 = document.getElementById("cpNew2").value;
      const email = window.VH_AUTH?.user?.email;
      if (!window.sb || !email)
        return window.toast("Disponível só com a conta conectada.");
      if (!oldP) return window.toast("Informe a senha atual.");
      if (p1.length < 8)
        return window.toast("A nova senha precisa ter no mínimo 8 caracteres.");
      if (p1 !== p2) return window.toast("As senhas não são iguais.");
      if (p1 === oldP)
        return window.toast("A nova senha precisa ser diferente da atual.");

      const btn = document.getElementById("cpSave");
      btn.disabled = true;
      const { error: e1 } = await window.sb.auth.signInWithPassword({
        email,
        password: oldP,
      });
      if (e1) {
        btn.disabled = false;
        return window.toast("Senha atual incorreta.");
      }
      const { error: e2 } = await window.sb.auth.updateUser({ password: p1 });
      btn.disabled = false;
      if (e2) return window.toast(e2.message);
      window.closeModal();
      window.toast("Senha alterada com sucesso!");
    };
  };

  // Coloca o botão Alterar senha ao lado do Sair em qualquer página
  function ensureTopbarButton() {
    const ctrl = document.getElementById("topbarControls");
    if (!ctrl || !window.sb) return;
    const logout = ctrl.querySelector("#btnLogout");
    if (!logout || ctrl.querySelector("#btnChangePass")) return;
    const b = document.createElement("button");
    b.className = "ghost";
    b.id = "btnChangePass";
    b.textContent = "Alterar senha";
    b.onclick = window.vhOpenChangePassword;
    ctrl.insertBefore(b, logout);
  }
  const ctrlEl = document.getElementById("topbarControls");
  if (ctrlEl)
    new MutationObserver(ensureTopbarButton).observe(ctrlEl, {
      childList: true,
    });

  // ---------- 7) Admin: liga e desliga serviços de cada barbeiro ----------
  window.vhRenderBarberServices = (host, st, barber) => {
    if (!host) return;
    if (myRole() !== "admin") {
      host.innerHTML = "";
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
          ? window.sb
              .from("barber_services")
              .upsert({ barber_id: barber.id, service_id: key })
          : window.sb
              .from("barber_services")
              .delete()
              .eq("barber_id", barber.id)
              .eq("service_id", key);
        const { error } = await q;
        if (error) return window.toast("Erro ao salvar: " + error.message);
      }
      if (isOff) off.splice(off.indexOf(key), 1);
      else off.push(key);
      window.addLogEntry(st, {
        type: "servico",
        actor: "admin",
        message: `Admin ${isOff ? "ativou" : "desativou"} ${srv ? srv.name : key} para ${barber.name}.`,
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
            <button type='button' class='elastic-btn ${on ? "is-on" : ""}' data-svc='${esc(s.id)}' aria-pressed='${on}'><span class='elastic-core'></span></button>
          </div>`;
        })
        .join("");
      host.innerHTML = `<div class='card'>
        <h2>Serviços que ${esc(barber.name)} faz</h2>
        <p class='muted' style='margin-bottom:10px;'>Serviço desligado não aparece para o cliente nem para o barbeiro. Agendamentos que já existem são mantidos.</p>
        ${rows || `<p class='muted'>Nenhum serviço cadastrado.</p>`}
      </div>`;
      host.querySelectorAll("[data-svc]").forEach((el) => {
        el.onclick = () => toggle(el.dataset.svc);
      });
    };
    draw();
  };

  // ---------- 8) Regras de agendamento (barbeiro e admin) ----------
  window.vhRenderBookingRules = (host, st, barber) => {
    if (!host) return;
    if (myRole() !== "admin" && myRole() !== "barbeiro") {
      host.innerHTML = "";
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
        ${window.elasticToggleHTML("ruleOffShift", r.allowOffShift, "Aceitar agendamento do próximo turno quando o expediente já fechou")}
        <p class='muted' style='margin-bottom:12px;'>Desligado: depois que o expediente fecha, e até o próximo começar (por exemplo, de madrugada), o cliente não consegue marcar horários do próximo turno. Quando o expediente começa, vale só a antecedência mínima.</p>
        <div class='row'>
          <button class='primary' id='ruleSave'>Salvar</button>
          <button class='ghost' onclick='closeModal()'>Cancelar</button>
        </div>
      `);
      window.bindElasticToggles(document.getElementById("modalBox"));
      document.getElementById("ruleSave").onclick = async () => {
        const hours = Math.floor(
          Number(document.getElementById("ruleHours").value),
        );
        if (!Number.isFinite(hours) || hours < 0 || hours > 720)
          return window.toast("Informe um valor de 0 a 720 horas.");
        const allow =
          document
            .getElementById("ruleOffShift")
            .getAttribute("aria-pressed") === "true";
        if (window.sb) {
          const { error } = await window.sb
            .from("barber_booking_rules")
            .upsert({
              barber_id: barber.id,
              min_notice_hours: hours,
              allow_offshift_booking: allow,
            });
          if (error) return window.toast("Erro ao salvar: " + error.message);
        }
        st.barberRules = st.barberRules || {};
        st.barberRules[barber.id] = {
          minNoticeHours: hours,
          allowOffShift: allow,
        };
        const isAdmin = myRole() === "admin";
        window.addLogEntry(st, {
          type: "equipe",
          actor: isAdmin ? "admin" : "barbeiro",
          message: `${isAdmin ? "Admin" : barber.name} alterou as regras de agendamento de ${barber.name}: antecedência de ${hours} h, próximo turno fora do expediente: ${allow ? "aceita" : "não aceita"}.`,
          barberIds: [barber.id],
        });
        window.saveLocalState(st);
        window.closeModal();
        window.toast("Regras salvas.");
        draw();
      };
    };

    const draw = () => {
      const r = window.vhRulesFor(st, barber.id);
      host.innerHTML = `<div class='card'>
        <h2><span>Regras de agendamento de ${esc(barber.name)}</span><button class='primary' id='btnBookRules'>Alterar regras</button></h2>
        <div class='row'>
          <span class='badge gold'>Antecedência mínima: ${r.minNoticeHours} h</span>
          <span class='badge ${r.allowOffShift ? "ok" : "danger"}'>Próximo turno fora do expediente: ${r.allowOffShift ? "aceita" : "não aceita"}</span>
        </div>
      </div>`;
      host.querySelector("#btnBookRules").onclick = openRules;
    };
    draw();
  };

  // ---------- 9) Admin: lista de usuários e reset de senha ----------
  window.vhRenderPlansAdmin = (view, st, ctx) => {
    const esc = window.vhEsc;
    const plans = Array.isArray(st.monthlyPlans) ? st.monthlyPlans : [];
    const assigned = Array.isArray(st.clientMonthlyPlans) ? st.clientMonthlyPlans : [];
    const services = st.services || [];
    const quotas = Array.isArray(st.planQuotas) ? st.planQuotas : [];
    const payments = Array.isArray(st.planPayments) ? st.planPayments : [];
    const quotaDraft = {};
    const includedRows = services.map(s => { quotaDraft[s.id] = { period: 'month', quantity: 1 }; return `<div class='item-box monthly-service-card' style='margin-bottom:8px'><div class='row monthly-service-head' style='justify-content:space-between'><strong>${esc(s.name)}</strong>${window.elasticToggleHTML(`planInclude_${s.id}`, false, 'Incluir')}</div><div class='grid-2 monthly-quota-grid' style='margin-top:8px'><div class='field'><label>Franquia</label><select data-quota-period='${esc(s.id)}'><option value='month'>Por mês</option><option value='week'>Por semana</option><option value='unlimited'>Ilimitada</option></select></div><div class='field' data-quota-quantity-wrap='${esc(s.id)}'><label>Quantidade</label><input type='number' min='1' step='1' value='1' data-quota-quantity='${esc(s.id)}'></div></div></div>`; }).join('');
    view.innerHTML = `<div class='grid-2'><section class='card'><h2>Criar plano mensal</h2><div class='field'><label>Nome</label><input id='planName' maxlength='100'></div><div class='field'><label>Valor mensal</label><input id='planValue' type='number' min='0' step='0.01'></div><div class='field'><label>Dia de vencimento (1–28)</label><input id='planDue' type='number' min='1' max='28' value='10'></div><div class='field'><label>Tolerância (dias)</label><input id='planTolerance' type='number' min='0' max='30' value='3'></div><h3>Serviços incluídos e franquias</h3><p class='muted'>Ative cada serviço e defina a quantidade por mês/semana ou sem limite.</p><div>${includedRows}</div>${window.elasticToggleHTML('planOtherBarbers',false,'Permitir agendar com outros barbeiros')}${window.elasticToggleHTML('planRepeat',false,'Permitir repetição de serviço')}<button class='primary' id='planCreate'>Criar plano</button></section><section class='card'><h2>Planos cadastrados</h2>${plans.map(p=>`<div class='item-box'><strong>${esc(p.name)}</strong><div class='muted'>${money(p.monthly_value)} / mês • vencimento dia ${Number(p.due_day||10)} • tolerância ${Number(p.tolerance_days||3)} dia(s)</div><div class='muted'>${(p.included_services||[]).map(x=>esc(services.find(s=>String(s.id)===String(x))?.name||x)).join(', ')||'Sem serviços incluídos'}</div></div>`).join('')||`<p class='muted'>Nenhum plano criado.</p>`}</section></div><section class='card'><h2>Atribuir plano ao cliente</h2><div class='grid-3'><select id='assignClient'><option value=''>Cliente</option>${(st.clients||[]).map(c=>`<option value='${esc(c.id)}'>${esc(c.name)}</option>`).join('')}</select><select id='assignPlan'><option value=''>Plano</option>${plans.map(p=>`<option value='${esc(p.id)}'>${esc(p.name)}</option>`).join('')}</select><select id='assignBarber'><option value=''>Barbeiro responsável (opcional)</option>${(st.barbers||[]).filter(b=>!b.booking_blocked).map(b=>`<option value='${esc(b.id)}'>${esc(b.name)}</option>`).join('')}</select></div><button class='primary' id='planAssign'>Atribuir plano</button><div style='margin-top:12px'>${assigned.filter(x=>x.active).map(x=>`<div class='item-box'>Cliente: ${esc(st.clients.find(c=>c.id===x.client_id)?.name||x.client_id)} • Plano: ${esc(plans.find(p=>p.id===x.plan_id)?.name||x.plan_id)} • ${x.barber_id?esc(st.barbers.find(b=>b.id===x.barber_id)?.name||x.barber_id):'sem responsável'} • ${payments.filter(pp=>pp.client_plan_id===x.id&&pp.status!=='pago').length?'mensalidade pendente/atrasada':'sem pendência registrada'}<div class='row'><button data-plan-end='${esc(x.id)}'>Encerrar no fim do mês</button><button class='danger' data-plan-convert='${esc(x.id)}'>Converter agora</button></div><div class='muted'>Franquias: ${quotas.filter(q=>q.client_plan_id===x.id).map(q=>`${esc(services.find(s=>s.id===q.service_id)?.name||q.service_id)} ${q.used}/${q.period==='unlimited'?'∞':q.quantity} (${esc(q.period)})`).join(' • ')||'não configuradas'}</div></div>`).join('')||`<p class='muted'>Nenhum plano ativo atribuído.</p>`}</div></section>`;
    window.bindElasticToggles(view);
    for (const service of services) {
      const toggle = view.querySelector(`#planInclude_${CSS.escape(String(service.id))}`);
      const period = view.querySelector(`[data-quota-period="${CSS.escape(String(service.id))}"]`);
      const qtyWrap = view.querySelector(`[data-quota-quantity-wrap="${CSS.escape(String(service.id))}"]`);
      const qty = view.querySelector(`[data-quota-quantity="${CSS.escape(String(service.id))}"]`);
      if (!toggle || !period || !qtyWrap || !qty) continue;
      toggle.onclick = () => { const on = toggle.getAttribute('aria-pressed') !== 'true'; toggle.setAttribute('aria-pressed', String(on)); toggle.classList.toggle('is-on', on); };
      period.onchange = () => { qtyWrap.classList.toggle('hidden', period.value === 'unlimited'); };
    }
    const paymentsHost=document.createElement('section'); paymentsHost.className='card'; paymentsHost.innerHTML=`<h2>Mensalidades do ciclo atual</h2><button class='ghost' id='refreshPlanDebt'>Atualizar atrasos e gerar cobranças</button><div id='planPaymentRows'></div>`; view.appendChild(paymentsHost);
    const paymentRows=paymentsHost.querySelector('#planPaymentRows'); paymentRows.innerHTML=payments.map(p=>`<div class='item-box row' style='justify-content:space-between'><span>${esc(assigned.find(a=>a.id===p.client_plan_id)?.client_id||'Cliente')} • venc. ${esc(p.due_date)} • ${esc(p.status)}</span>${p.status!=='pago'?`<button data-plan-pay='${esc(p.id)}'>Confirmar pagamento</button>`:''}</div>`).join('')||`<p class='muted'>Nenhuma cobrança registrada.</p>`;
    paymentsHost.querySelector('#refreshPlanDebt').onclick=async()=>{if(!window.sb)return window.toast('Conecte ao Supabase.');const {error}=await window.sb.rpc('refresh_monthly_plan_debt');if(error)return window.toast(error.message);for(const a of assigned.filter(x=>x.active)){const {error:e}=await window.sb.rpc('ensure_monthly_plan_payment',{p_client_plan_id:a.id});if(e)return window.toast(e.message);}ctx.persist('Cobranças do mês atualizadas.');};
    paymentsHost.querySelectorAll('[data-plan-pay]').forEach(b=>b.onclick=async()=>{const method=await window.vhAskPayment({clientName:'Mensalidade',total:0});if(!method)return;const {error}=await window.sb.rpc('admin_confirm_monthly_payment',{p_payment_id:b.dataset.planPay,p_method:method});if(error)return window.toast(error.message);ctx.persist('Mensalidade confirmada.');});
    const fixedHost=document.createElement('section'); fixedHost.className='card'; fixedHost.innerHTML=`<h2>Horários fixos</h2><div class='grid-3'><select id='fixedPlan'><option value=''>Plano do cliente</option>${assigned.filter(a=>a.active).map(a=>`<option value='${esc(a.id)}'>${esc(st.clients.find(c=>c.id===a.client_id)?.name||a.client_id)}</option>`).join('')}</select><select id='fixedBarber'><option value=''>Barbeiro</option>${(st.barbers||[]).filter(b=>!b.booking_blocked).map(b=>`<option value='${esc(b.id)}'>${esc(b.name)}</option>`).join('')}</select><select id='fixedService'><option value=''>Serviço</option>${services.map(s=>`<option value='${esc(s.id)}'>${esc(s.name)}</option>`).join('')}</select><select id='fixedWeekday'>${[['1','Segunda'],['2','Terça'],['3','Quarta'],['4','Quinta'],['5','Sexta'],['6','Sábado'],['0','Domingo']].map(([v,l])=>`<option value='${v}'>${l}</option>`).join('')}</select><input id='fixedTime' type='time' value='10:00' step='900'><input id='fixedPerson' value='owner' placeholder='Pessoa: owner ou ID dependente'></div><button class='primary' id='fixedAdd'>Adicionar horário fixo</button><div id='fixedList'>${(st.fixedSlots||[]).map(s=>`<div class='item-box row' style='justify-content:space-between'><span>${esc(st.clients.find(c=>c.id===(assigned.find(a=>a.id===s.client_plan_id)||{}).client_id)?.name||s.client_plan_id)} • ${esc(st.barbers.find(b=>b.id===s.barber_id)?.name||s.barber_id)} • ${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][Number(s.weekday)]} ${esc(s.start_time)} • ${esc(services.find(x=>x.id===s.service_id)?.name||s.service_id)} • ${s.paused?'Pausado':'Ativo'}</span><span class='row'><button data-fixed-pause='${esc(s.id)}'>${s.paused?'Retomar':'Pausar'}</button><button class='danger' data-fixed-stop='${esc(s.id)}'>Interromper</button></span></div>`).join('')||`<p class='muted'>Nenhum horário fixo.</p>`}</div><button class='ghost' id='fixedGenerate'>Gerar/verificar ocorrências (30 dias)</button>`;view.appendChild(fixedHost);
    fixedHost.querySelector('#fixedAdd').onclick=async()=>{const planId=fixedHost.querySelector('#fixedPlan').value,barberId=fixedHost.querySelector('#fixedBarber').value,serviceId=fixedHost.querySelector('#fixedService').value,weekday=Number(fixedHost.querySelector('#fixedWeekday').value),start=fixedHost.querySelector('#fixedTime').value,person=fixedHost.querySelector('#fixedPerson').value.trim()||'owner';if(!planId||!barberId||!serviceId||!start)return window.toast('Preencha plano, barbeiro, serviço e horário.');if(!window.sb)return window.toast('Horário fixo exige Supabase.');const {error}=await window.sb.rpc('admin_add_fixed_slot',{p_client_plan_id:planId,p_barber_id:barberId,p_service_id:serviceId,p_weekday:weekday,p_start_time:start,p_person_key:person});if(error)return window.toast('Erro ao criar horário fixo: '+error.message);ctx.persist('Horário fixo criado.');};
    fixedHost.querySelectorAll('[data-fixed-pause],[data-fixed-stop]').forEach(b=>b.onclick=async()=>{const action=b.hasAttribute('data-fixed-stop')?'stop':(b.textContent==='Retomar'?'resume':'pause');const id=b.dataset.fixedPause||b.dataset.fixedStop;const {error}=await window.sb.rpc('admin_set_fixed_slot_state',{p_fixed_slot_id:id,p_action:action});if(error)return window.toast(error.message);ctx.persist('Estado do horário fixo atualizado.');});
    fixedHost.querySelector('#fixedGenerate').onclick=async()=>{const {data,error}=await window.sb.rpc('generate_fixed_slot_occurrences',{p_days:30});if(error)return window.toast(error.message);ctx.persist(`${Number(data||0)} ocorrência(s) verificadas; confira alertas em Pendências.`);};
    view.querySelector('#planCreate').onclick=async()=>{const name=view.querySelector('#planName').value.trim(),value=Number(view.querySelector('#planValue').value),due=Number(view.querySelector('#planDue').value),tol=Number(view.querySelector('#planTolerance').value);const included=services.filter(s=>view.querySelector(`#planInclude_${CSS.escape(String(s.id))}`)?.getAttribute('aria-pressed')==='true').map(s=>String(s.id));const quotaCfg={};for(const sid of included){const period=view.querySelector(`[data-quota-period="${CSS.escape(sid)}"]`)?.value||'month';const quantity=Number(view.querySelector(`[data-quota-quantity="${CSS.escape(sid)}"]`)?.value||0);if(period!=='unlimited'&&(!Number.isInteger(quantity)||quantity<1))return window.toast('Informe uma franquia válida para cada serviço incluído.');quotaCfg[sid]={period,quantity:period==='unlimited'?0:quantity};}if(!name||!Number.isFinite(value)||value<0||due<1||due>28||tol<0||tol>30)return window.toast('Revise nome e parâmetros do plano.');if(!included.length)return window.toast('Inclua pelo menos um serviço no plano.');for(const sid of included){const q=quotaCfg[sid];if(!q||!['month','week','unlimited'].includes(q.period))return window.toast('Configure a franquia de cada serviço incluído.');} const row={id:'plan-'+crypto.randomUUID(),name,monthly_value:value,included_services:included,quota_config:quotaCfg,quotaConfig:quotaCfg,allow_other_barbers:view.querySelector('#planOtherBarbers').getAttribute('aria-pressed')==='true',allow_repeat:view.querySelector('#planRepeat').getAttribute('aria-pressed')==='true',due_day:due,tolerance_days:tol,active:true};if(window.sb){const {error}=await window.sb.from('monthly_plans').insert(row);if(error)return window.toast('Erro ao criar plano: '+error.message);}row.quotaConfig=quotaCfg;st.monthlyPlans=[...(st.monthlyPlans||[]),row];ctx.persist('Plano criado.');};ଶ
    view.querySelectorAll('[data-plan-end],[data-plan-convert]').forEach(b=>b.onclick=async()=>{const id=b.dataset.planEnd||b.dataset.planConvert,immediate=b.hasAttribute('data-plan-convert');if(!window.confirm(immediate?'Converter para cliente comum imediatamente?':'Encerrar ao fim do mês atual?'))return;if(window.sb){const {error}=await window.sb.rpc('admin_deactivate_monthly_plan',{p_client_plan_id:id,p_immediate:immediate});if(error)return window.toast('Erro ao encerrar plano: '+error.message);}const row=assigned.find(x=>x.id===id);if(row){row.active=!immediate;row.immediate_deactivate=immediate;row.end_date=immediate?window.todayISO():window.todayISO().slice(0,8)+'01';}ctx.persist(immediate?'Plano encerrado imediatamente.':'Plano marcado para encerrar ao fim do ciclo.');});
    view.querySelector('#planAssign').onclick=async()=>{const clientId=view.querySelector('#assignClient').value,planId=view.querySelector('#assignPlan').value,barberId=view.querySelector('#assignBarber').value;if(!clientId||!planId)return window.toast('Selecione cliente e plano.');const plan=plans.find(p=>String(p.id)===String(planId));let quotaCfg=plan?.quotaConfig||{};if(!Object.keys(quotaCfg).length)return window.toast('Este plano não tem configuração de franquias. Recrie/configure quotas antes de atribuir.');let row={id:'cplan-'+crypto.randomUUID(),client_id:clientId,plan_id:planId,barber_id:barberId||null,start_date:window.todayISO(),active:true};if(window.sb){const {data,error}=await window.sb.rpc('admin_assign_monthly_plan',{p_client_id:clientId,p_plan_id:planId,p_barber_id:barberId||null,p_quotas:quotaCfg});if(error)return window.toast('Erro ao atribuir plano: '+error.message);if(data){const v=Array.isArray(data)?data[0]:data;if(v)row={...v};}else {const {data:created,error:readErr}=await window.sb.from('client_monthly_plans').select('*').eq('client_id',clientId).eq('plan_id',planId).eq('active',true).order('created_at',{ascending:false}).limit(1);if(readErr)return window.toast('Plano atribuído, mas não foi possível atualizar a tela: '+readErr.message);if(created?.[0])row=created[0];}}st.clientMonthlyPlans=[...(st.clientMonthlyPlans||[]),row];ctx.persist('Plano atribuído.');};
  };

  window.vhRenderProductsAdmin = (view, st, ctx) => {
    const esc = window.vhEsc;
    const money = window.fmtBRL;
    const products = Array.isArray(st.products) ? st.products : [];
    const sales = Array.isArray(st.productSales) ? st.productSales : [];
    const adjustments = Array.isArray(st.productPriceAdjustments) ? st.productPriceAdjustments : [];
    const priceHistory = Array.isArray(st.productPriceHistory) ? st.productPriceHistory : [];
    const priceAdjustDraft = {};
    view.innerHTML=`<div class='grid-2'><section class='card'><h2>Cadastrar produto</h2><div class='field'><label>Nome</label><input id='prodName' maxlength='100'></div><div class='field'><label>Preço</label><input id='prodPrice' type='number' min='0' step='0.01'></div><div class='field'><label>Comissão</label><select id='prodCommType'><option value='percent'>Percentual (%)</option><option value='fixed'>Fixa (R$ por unidade)</option></select><input id='prodCommValue' type='number' min='0' step='0.01' value='10'></div><button class='primary' id='prodCreate'>Cadastrar</button></section><section class='card'><h2>Produtos</h2>${products.map(p=>`<div class='item-box row' style='justify-content:space-between'><div><strong>${esc(p.name)}</strong><div class='muted'>${money(p.price)} • comissão ${p.commission_type==='fixed'?money(p.commission_value):`${Number(p.commission_value)}%`}</div></div><button data-prod-sale='${esc(p.id)}'>Registrar venda</button></div>`).join('')||`<p class='muted'>Nenhum produto.</p>`}</section></div><section class='card'><h2>Vendas e comissões</h2><div class='muted'>Total vendido: ${money(sales.filter(s=>!s.cancelled).reduce((n,s)=>n+Number(s.total||0),0))} • Comissões: ${money(sales.filter(s=>!s.cancelled).reduce((n,s)=>n+Number(s.commission_value||0),0))}</div>${sales.map(s=>`<div class='item-box'>${esc(products.find(p=>p.id===s.product_id)?.name||s.product_id)} • ${esc(st.barbers.find(b=>b.id===s.barber_id)?.name||s.barber_id)} • ${money(s.total)} • comissão ${money(s.commission_value)} • ${s.cancelled?'Cancelada':'Ativa'} ${!s.cancelled?`<button class='danger' data-sale-cancel='${esc(s.id)}'>Cancelar (admin)</button>`:''}</div>`).join('')||`<p class='muted'>Sem vendas.</p>`}</section>`;
    const priceBox=document.createElement('section'); priceBox.className='card';
    priceBox.innerHTML=`<h2>Reajustes de produtos</h2><p class='muted'>Selecione cada produto e ajuste preço e/ou comissão. Vendas anteriores preservam seus snapshots.</p><div class='field'><label>Data de vigência</label><input id='prodAdjustDate' type='date' value='${window.todayISO()}' min='${window.todayISO()}'></div><div class='grid-2'>${products.filter(p=>p.active!==false).map(p=>{priceAdjustDraft[p.id]={included:false};return `<div class='item-box'><div class='row' style='justify-content:space-between'><strong>${esc(p.name)}</strong>${window.elasticToggleHTML(`prodAdjust_${p.id}`,false,'Selecionar')}</div><div class='muted'>Preço atual ${money(p.price)} • Comissão atual ${p.commission_type==='fixed'?money(p.commission_value):`${Number(p.commission_value)}%`}</div><div class='grid-2'><div class='field'><label>Preço — direção</label><select data-price-dir='${esc(p.id)}'><option value='up'>Aumentar</option><option value='down'>Diminuir</option></select><label>Tipo</label><select data-price-mode='${esc(p.id)}'><option value='fixed'>Valor fixo (R$)</option><option value='percent'>Percentual (%)</option></select><label>Valor</label><input data-price-value='${esc(p.id)}' type='number' min='0' step='0.01' value='0'></div><div class='field'><label>Comissão — direção</label><select data-commission-dir='${esc(p.id)}'><option value='up'>Aumentar</option><option value='down'>Diminuir</option></select><label>Tipo</label><select data-commission-mode='${esc(p.id)}'><option value='fixed'>Valor fixo</option><option value='percent'>Percentual</option></select><label>Valor</label><input data-commission-value='${esc(p.id)}' type='number' min='0' step='0.01' value='0'></div></div></div>`;}).join('')||`<p class='muted'>Cadastre produtos antes de programar reajustes.</p>`}</div><div class='row'><button class='primary' id='prodAdjustSave' ${products.length?'':'disabled'}>Salvar selecionados</button><button class='ghost' id='prodApplyDue'>Aplicar vencidos</button></div><h3>Programados e histórico</h3><div id='prodAdjustList'>${adjustments.map(a=>`<div class='item-box'>${esc(products.find(p=>p.id===a.product_id)?.name||a.product_id)} • ${esc(a.change_kind||a.mode)} • ${Number(a.value)} • ${esc(a.effective_date)} • ${esc(a.status)}</div>`).join('')}${priceHistory.map(h=>`<div class='item-box muted'>${esc(products.find(p=>p.id===h.product_id)?.name||h.product_id)}: ${h.change_kind==='commission'?`Comissão ${esc(h.commission_type)}: ${Number(h.commission_old_value??h.commission_value)} → ${Number(h.commission_new_value??h.commission_value)}`:`${money(h.old_price)} → ${money(h.new_price)}`} • ${esc(h.effective_date)}</div>`).join('')}</div>`;view.appendChild(priceBox);
    window.bindElasticToggles(priceBox);
    priceBox.querySelectorAll('[id^="prodAdjust_"]').forEach(toggle=>{const pid=toggle.id.slice('prodAdjust_'.length);toggle.onclick=()=>{const on=toggle.getAttribute('aria-pressed')!=='true';toggle.setAttribute('aria-pressed',String(on));toggle.classList.toggle('is-on',on);priceAdjustDraft[pid].included=on;};});
    priceBox.querySelector('#prodApplyDue').onclick=async()=>{if(!window.sb)return window.toast('Conecte ao Supabase.');const {data,error}=await window.sb.rpc('apply_due_product_price_adjustments');if(error)return window.toast(error.message);window.toast(`Reajustes aplicados: ${Number(data||0)}.`);if(typeof window.syncFromSupabase==='function')await window.syncFromSupabase(st,window.VH_AUTH);ctx.persist();};
    priceBox.querySelector('#prodAdjustSave').onclick=async()=>{const date=priceBox.querySelector('#prodAdjustDate').value;const changes=[];for(const p of products.filter(x=>x.active!==false)){if(!priceAdjustDraft[p.id]?.included)continue;const pv=Number(priceBox.querySelector(`[data-price-value='${CSS.escape(String(p.id))}']`).value),cv=Number(priceBox.querySelector(`[data-commission-value='${CSS.escape(String(p.id))}']`).value);const pm=priceBox.querySelector(`[data-price-mode='${CSS.escape(String(p.id))}']`).value,cm=priceBox.querySelector(`[data-commission-mode='${CSS.escape(String(p.id))}']`).value;const pd=priceBox.querySelector(`[data-price-dir='${CSS.escape(String(p.id))}']`).value,cd=priceBox.querySelector(`[data-commission-dir='${CSS.escape(String(p.id))}']`).value;if(pv>0)changes.push({id:p.id,kind:'price',mode:pm,value:pd==='down'?-pv:pv});if(cv>0)changes.push({id:p.id,kind:'commission',mode:cm,value:cd==='down'?-cv:cv});}if(!date||!changes.length)return window.toast('Selecione produto(s) e informe ao menos um valor.');if(!window.sb)return window.toast('Reajuste exige conexão com o Supabase.');for(const c of changes){const {error}=await window.sb.rpc('admin_schedule_product_price_adjustment',{p_product_ids:[c.id],p_mode:c.mode,p_value:c.value,p_effective_date:date,p_change_kind:c.kind});if(error)return window.toast('Erro ao reajustar '+c.kind+': '+error.message);}if(date<=window.todayISO()){const {error}=await window.sb.rpc('apply_due_product_price_adjustments');if(error)return window.toast('Reajustes salvos; erro ao aplicar: '+error.message);}ctx.persist('Reajustes de produto/comissão salvos; vendas antigas preservadas.');};
    window.bindElasticToggles(view);
    view.querySelector('#prodCreate').onclick=async()=>{const name=view.querySelector('#prodName').value.trim(),price=Number(view.querySelector('#prodPrice').value),commission_type=view.querySelector('#prodCommType').value,commission_value=Number(view.querySelector('#prodCommValue').value);if(!name||!Number.isFinite(price)||price<0||!Number.isFinite(commission_value)||commission_value<0)return window.toast('Revise os dados do produto.');const row={id:'prod-'+crypto.randomUUID(),name,price,commission_type,commission_value,active:true};if(window.sb){const {error}=await window.sb.from('products').insert(row);if(error)return window.toast('Erro ao cadastrar produto: '+error.message);}st.products=[...(st.products||[]),row];ctx.persist('Produto cadastrado.');};
    view.querySelectorAll('[data-prod-sale]').forEach(b=>b.onclick=()=>{const p=products.find(x=>x.id===b.dataset.prodSale);if(!p)return;window.openModal(`<h2>Registrar venda</h2><label>Barbeiro</label><select id='saleBarber'>${st.barbers.map(x=>`<option value='${esc(x.id)}'>${esc(x.name)}</option>`).join('')}</select><label>Quantidade</label><input id='saleQty' type='number' min='1' value='1'><button class='primary' id='saleSave'>Salvar venda</button>`);document.getElementById('saleSave').onclick=async()=>{const barber_id=document.getElementById('saleBarber').value,quantity=Math.floor(Number(document.getElementById('saleQty').value));if(quantity<1)return window.toast('Quantidade inválida.');const commission_value=(p.commission_type==='fixed'?Number(p.commission_value):Number(p.price)*Number(p.commission_value)/100)*quantity;const row={id:'sale-'+crypto.randomUUID(),product_id:p.id,barber_id,quantity,unit_price:Number(p.price),commission_value,total:Number(p.price)*quantity};if(window.sb){const {error}=await window.sb.rpc('staff_record_product_sale',{p_product_id:p.id,p_quantity:quantity,p_barber_id:barber_id});if(error)return window.toast('Erro ao registrar venda: '+error.message);}st.productSales=[...(st.productSales||[]),row];window.closeModal();ctx.persist('Venda registrada.');};});
    view.querySelectorAll('[data-sale-cancel]').forEach(b=>b.onclick=async()=>{if(!window.confirm('Cancelar esta venda? A ação ficará registrada.'))return;const now=new Date().toISOString(),actor=window.VH_AUTH?.profile?.full_name||'Admin';if(window.sb){const {error}=await window.sb.rpc('admin_cancel_product_sale',{p_sale_id:b.dataset.saleCancel});if(error)return window.toast('Erro ao cancelar: '+error.message);}const sale=st.productSales.find(x=>x.id===b.dataset.saleCancel);if(sale)Object.assign(sale,{cancelled:true,cancelled_by:actor,cancelled_at:now});ctx.persist('Venda cancelada.');});
  };

  window.vhRenderSpecialDatesAdmin = (view, st, ctx) => {
    const rows = st.specialDates || [];
    view.innerHTML = `<div class='grid-2'><section class='card'><h2>Nova data especial</h2><div class='field'><label>Descrição</label><input id='spName' maxlength='120' placeholder='Ex.: Véspera de Natal'></div><div class='grid-2'><div class='field'><label>Início</label><input id='spStart' type='date' value='${window.todayISO()}'></div><div class='field'><label>Fim</label><input id='spEnd' type='date' value='${window.todayISO()}'></div></div><div class='field'><label>Adiantamento</label><select id='spPercent'><option value='50'>50%</option><option value='100'>100%</option></select></div><div class='field'><label>Expiração pendência (horas)</label><input id='spExpire' type='number' min='1' max='168' value='24'></div>${window.elasticToggleHTML('spMonthly',false,'Aplicar também a serviços incluídos em mensalistas')}<button class='primary' id='spSave'>Salvar data especial</button></section><section class='card'><h2>Datas especiais cadastradas</h2>${rows.map(d=>`<div class='item-box'><strong>${esc(d.description)}</strong><div class='muted'>${BR(d.start_date)} a ${BR(d.end_date)} • adiantamento ${Number(d.advance_percent)}% • mensalistas: ${d.applies_to_monthly?'sim':'não'} • expira em ${Number(d.pending_expires_hours||24)}h</div><button data-sp-toggle='${esc(d.id)}'>${d.active===false?'Ativar':'Pausar'}</button></div>`).join('')||`<p class='muted'>Sem datas especiais.</p>`}</section></div>`;
    window.bindElasticToggles(view);
    view.querySelector('#spSave').onclick=async()=>{const description=view.querySelector('#spName').value.trim(),start_date=view.querySelector('#spStart').value,end_date=view.querySelector('#spEnd').value,advance_percent=Number(view.querySelector('#spPercent').value),pending_expires_hours=Number(view.querySelector('#spExpire').value),applies_to_monthly=view.querySelector('#spMonthly').getAttribute('aria-pressed')==='true';if(!description||!start_date||!end_date||end_date<start_date||pending_expires_hours<1||pending_expires_hours>168)return window.toast('Confira descrição, período e expiração.');const row={id:'special-'+crypto.randomUUID(),description,start_date,end_date,advance_percent,applies_to_monthly,pending_expires_hours,active:true};if(window.sb){const {error}=await window.sb.from('special_dates').insert(row);if(error)return window.toast('Erro ao salvar data especial: '+error.message);}st.specialDates=[...(st.specialDates||[]),row];ctx.persist('Data especial salva.');};
    view.querySelectorAll('[data-sp-toggle]').forEach(b=>b.onclick=async()=>{const row=(st.specialDates||[]).find(x=>x.id===b.dataset.spToggle);if(!row)return;const active=row.active===false;if(window.sb){const {error}=await window.sb.from('special_dates').update({active}).eq('id',row.id);if(error)return window.toast(error.message);}row.active=active;ctx.persist(active?'Data especial ativada.':'Data especial pausada.');});
  };

  window.vhRenderUsersTab = (view, st) => {
    if (!Array.isArray(st.adminUsers)) {
      view.innerHTML = `<div class='card'><h2>Usuários</h2><p class='muted'>Lista indisponível. Confira se o SQL da Parte 1 (Bloco 1B) foi executado.</p></div>`;
      return;
    }
    const users = st.adminUsers.filter(
      (u) => u.role === "cliente" || u.role === "barbeiro",
    );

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

    const resetRequests = new Set();
    window.vhResetPassword = async (id) => {
      const u = users.find((x) => x.id === id);
      if (!u) return { success: false, message: "Usuário não encontrado na lista. Atualize e tente novamente." };
      if (!window.sb) return { success: false, message: "Sem conexão com o Supabase; a senha não foi alterada." };
      if (resetRequests.has(id)) return { success: false, message: "Reset deste usuário já está em andamento." };
      resetRequests.add(id);
      try {
        const { data, error } = await window.sb.functions.invoke("reset-password", { body: { userId: id } });
        if (error || data?.error || data?.ok !== true) {
          const detail = data?.error || error?.message || "O servidor não confirmou o reset.";
          return { success: false, message: "Erro ao resetar senha: " + detail };
        }
        window.addLogEntry(st, {
          type: "seguranca",
          actor: "admin",
          message: `Admin resetou a senha de ${u.full_name || u.email} (${u.role === "barbeiro" ? "barbeiro" : "cliente"}).`,
        });
        window.saveLocalState(st);
        return { success: true, message: `Senha de ${u.full_name || u.email} resetada. A pessoa deve entrar com a senha padrão e criar uma nova.` };
      } catch (error) {
        return { success: false, message: "Falha de rede ao resetar: " + (error?.message || "tente novamente.") };
      } finally {
        resetRequests.delete(id);
      }
    };

    const row = (
      u,
    ) => `<div class='item-box row' style='justify-content:space-between;'>
      <div>
        <strong>${esc(u.full_name || "(sem nome)")}</strong>
        <span class='badge ${u.role === "barbeiro" ? "gold" : ""}'>${u.role === "barbeiro" ? "Barbeiro" : "Cliente"}</span>
        <div class='muted'>${esc(u.whatsapp || "")} • ${esc(u.email || "")}</div>
      </div>
      <button type='button' class='danger hold-btn' data-hold-action='vhResetPassword' data-arg1='${esc(u.id)}'><span class='hold-fill'></span><span class='hold-label'>Deslize para resetar a senha</span><span class='hold-thumb' aria-hidden='true'>›</span></button>
    </div>`;

    const drawList = () => {
      const q = view.querySelector("#usrSearch").value.trim().toLowerCase();
      const rf = view.querySelector("#usrRole").value;
      const all = users.filter(
        (u) =>
          (!rf || u.role === rf) &&
          (!q ||
            [u.full_name, u.whatsapp, u.email]
              .join(" ")
              .toLowerCase()
              .includes(q)),
      );
      const list = all.slice(0, 60);
      view.querySelector("#usrList").innerHTML =
        (list.map(row).join("") ||
          `<p class='muted'>Nenhum usuário encontrado.</p>`) +
        (all.length > list.length
          ? `<p class='muted'>Mostrando ${list.length} de ${all.length}. Use a busca.</p>`
          : "");
      window.bindHoldButtons(view.querySelector("#usrList"));
    };
    view.querySelector("#usrSearch").oninput = drawList;
    view.querySelector("#usrRole").onchange = drawList;
    drawList();
  };
})();
