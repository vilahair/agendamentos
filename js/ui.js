// ==================== HORÁRIOS, PAUSAS E EXCEÇÕES (COMPARTILHADO) ====================
window.ensureBarberSchedule = function (st, barber) {
  if (!barber.schedule) {
    barber.schedule = {
      closed: false,
      openHour: st.rules?.openHour || "09:00",
      closeHour: st.rules?.closeHour || "19:00",
      pauses: Array.isArray(st.rules?.defaultPauses) ? JSON.parse(JSON.stringify(st.rules.defaultPauses)) : [{ start: "13:00", end: "14:00" }],
      dayOverrides: {}
    };
  }
  if (!Array.isArray(barber.schedule.pauses)) barber.schedule.pauses = [];
  if (!barber.schedule.dayOverrides) barber.schedule.dayOverrides = {};
  return barber.schedule;
};

window.renderBarberScheduleEditor = function (container, st, barber, onSave, actor = "barbeiro") {
  const sc = window.ensureBarberSchedule(st, barber);
  const ovEntries = Object.entries(sc.dayOverrides).sort((a, b) => a[0].localeCompare(b[0]));

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h2>Horário padrão — ${barber.name}</h2>
        ${window.elasticToggleHTML(`bClosed_${barber.id}`, !!sc.closed, "Indisponível / Folga no padrão")}
        <div class="grid-2">
          <div class="field"><label>Abertura</label><input type="time" id="scOpen_${barber.id}" value="${sc.openHour}" step="900" /></div>
          <div class="field"><label>Fechamento</label><input type="time" id="scClose_${barber.id}" value="${sc.closeHour}" step="900" /></div>
        </div>
        <h3>Pausas diárias (almoço, descanso)</h3>
        <div id="scPausesList_${barber.id}">
          ${sc.pauses.length ? sc.pauses.map((p, idx) => `
            <div class="item-box row" style="justify-content:space-between;">
              <span class="tabular">${p.start} – ${p.end}</span>
              <button type="button" class="danger" data-rem-pause="${idx}" style="min-height:32px; padding:4px 9px; font-size:0.78rem;">Remover</button>
            </div>
          `).join("") : `<p class="muted">Nenhuma pausa configurada.</p>`}
        </div>
        <div class="row" style="margin:10px 0;">
          <input type="time" id="newPauseStart_${barber.id}" value="13:00" step="900" />
          <input type="time" id="newPauseEnd_${barber.id}" value="14:00" step="900" />
          <button type="button" id="addPauseBtn_${barber.id}">+ Adicionar pausa</button>
        </div>
        <button type="button" class="primary" id="saveSchedBtn_${barber.id}">Salvar horário padrão</button>
      </div>

      <div class="card">
        <h2>Exceção por data específica</h2>
        <p class="muted" style="margin-bottom:10px;">Use para marcar folga, feriado ou horário diferente em um dia específico.</p>
        <div class="field"><label>Data</label><input type="date" id="ovDate_${barber.id}" value="${window.todayISO()}" /></div>
        ${window.elasticToggleHTML(`ovClosed_${barber.id}`, true, "Fechado / Folga nesta data")}
        <div class="grid-2">
          <div class="field"><label>Abertura (se atender)</label><input type="time" id="ovOpen_${barber.id}" value="${sc.openHour}" step="900" /></div>
          <div class="field"><label>Fechamento (se atender)</label><input type="time" id="ovClose_${barber.id}" value="${sc.closeHour}" step="900" /></div>
        </div>
        <button type="button" class="primary" id="saveOvBtn_${barber.id}">Salvar exceção</button>

        <h3>Exceções cadastradas</h3>
        ${ovEntries.length ? ovEntries.map(([d, o]) => `
          <div class="item-box row" style="justify-content:space-between;">
            <span class="tabular"><strong>${d}</strong> — ${o.closed ? "Folga / Fechado" : `${o.openHour} às ${o.closeHour}`}</span>
            <button type="button" class="danger" data-rem-ov="${d}" style="min-height:32px; padding:4px 9px; font-size:0.78rem;">Excluir</button>
          </div>
        `).join("") : `<p class="muted">Nenhuma exceção cadastrada.</p>`}
      </div>
    </div>
  `;

  window.bindElasticToggles(container);

  container.querySelector(`#addPauseBtn_${barber.id}`).onclick = () => {
    const start = container.querySelector(`#newPauseStart_${barber.id}`).value;
    const end = container.querySelector(`#newPauseEnd_${barber.id}`).value;
    if (!start || !end || window.toMin(end) <= window.toMin(start)) return window.toast("Informe um intervalo de pausa válido.");
    sc.pauses.push({ start, end });
    window.addLogEntry(st, { type: "horario", actor, message: `Pausa adicionada (${start}–${end}) para ${barber.name}.`, barberIds: [barber.id] });
    onSave("Pausa adicionada.");
  };

  container.querySelectorAll("[data-rem-pause]").forEach(btn => {
    btn.onclick = () => {
      sc.pauses.splice(Number(btn.dataset.remPause), 1);
      onSave("Pausa removida.");
    };
  });

  container.querySelector(`#saveSchedBtn_${barber.id}`).onclick = () => {
    sc.closed = container.querySelector(`#bClosed_${barber.id}`).getAttribute("aria-pressed") === "true";
    sc.openHour = container.querySelector(`#scOpen_${barber.id}`).value || "09:00";
    sc.closeHour = container.querySelector(`#scClose_${barber.id}`).value || "19:00";
    if (window.toMin(sc.closeHour) <= window.toMin(sc.openHour)) return window.toast("Horário de fechamento deve ser maior que o de abertura.");
    window.addLogEntry(st, { type: "horario", actor, message: `Horário padrão de ${barber.name} atualizado (${sc.closed ? "Indisponível" : `${sc.openHour}–${sc.closeHour}`}).`, barberIds: [barber.id] });
    onSave("Horário padrão salvo.");
  };

  container.querySelector(`#saveOvBtn_${barber.id}`).onclick = () => {
    const d = container.querySelector(`#ovDate_${barber.id}`).value;
    if (!d) return window.toast("Informe a data da exceção.");
    const closed = container.querySelector(`#ovClosed_${barber.id}`).getAttribute("aria-pressed") === "true";
    const openHour = container.querySelector(`#ovOpen_${barber.id}`).value || sc.openHour;
    const closeHour = container.querySelector(`#ovClose_${barber.id}`).value || sc.closeHour;
    sc.dayOverrides[d] = { closed, openHour, closeHour, pauses: closed ? [] : JSON.parse(JSON.stringify(sc.pauses)) };
    window.addLogEntry(st, { type: "horario", actor, message: `Exceção em ${d} para ${barber.name}: ${closed ? "Folga" : `${openHour}–${closeHour}`}.`, barberIds: [barber.id] });
    onSave("Exceção salva.");
  };

  container.querySelectorAll("[data-rem-ov]").forEach(btn => {
    btn.onclick = () => {
      delete sc.dayOverrides[btn.dataset.remOv];
      onSave("Exceção removida.");
    };
  });
};
