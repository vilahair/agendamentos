window.toast = function (msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg; el.style.display = "block";
  clearTimeout(window.toast._t);
  window.toast._t = setTimeout(() => { el.style.display = "none"; }, 3400);
};

window.openModal = function (html) {
  document.getElementById("modalBox").innerHTML = `<div class="sheet-handle"></div>${html}`;
  document.getElementById("modalBackdrop").style.display = "flex";
};
window.closeModal = function () {
  document.getElementById("modalBackdrop").style.display = "none";
};
document.getElementById("modalBackdrop")?.addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop") window.closeModal();
});

const logoImg = document.getElementById("logoImg");
if (logoImg) {
  logoImg.addEventListener("error", () => {
    if (logoImg.src !== window.FALLBACK_LOGO_SVG) logoImg.src = window.FALLBACK_LOGO_SVG;
  });
}

window.elasticToggleHTML = (id, checked, labelText) =>
  `<div class="elastic-field"><button type="button" class="elastic-btn ${checked ? "is-on" : ""}" id="${id}" aria-pressed="${checked ? "true" : "false"}"><span class="elastic-core"></span></button><span class="elastic-label" data-target="${id}">${labelText}</span></div>`;

window.bindElasticToggles = function (root) {
  const trigger = (btn) => {
    const next = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", String(next));
    btn.classList.toggle("is-on", next);
  };
  root.querySelectorAll(".elastic-btn").forEach(btn => { btn.onclick = () => trigger(btn); });
  root.querySelectorAll(".elastic-label").forEach(lbl => {
    lbl.onclick = () => { const btn = root.querySelector("#" + lbl.dataset.target); if (btn) trigger(btn); };
  });
};

window.bindHoldButtons = function (root = document) {
  root.querySelectorAll(".hold-btn").forEach(btn => {
    const ms = Number(btn.dataset.holdMs || 700), fill = btn.querySelector(".hold-fill");
    let timer = null, start = 0;
    const stop = () => { clearInterval(timer); timer = null; if (fill) fill.style.width = "0%"; };
    const startHold = (e) => {
      if (btn.disabled) return;
      if (e.cancelable) e.preventDefault();
      stop(); start = performance.now();
      timer = setInterval(() => {
        const pct = Math.min(100, ((performance.now() - start) / ms) * 100);
        if (fill) fill.style.width = pct + "%";
        if (pct >= 100) {
          stop();
          const fn = window[btn.dataset.holdAction];
          if (typeof fn === "function") fn(btn.dataset.arg1, btn.dataset.arg2);
        }
      }, 25);
    };
    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    btn.addEventListener("selectstart", (e) => e.preventDefault());
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, stop));
  });
};

window.syncSegmentedThumb = function (seg) {
  const active = seg?.querySelector(".seg-btn.active"), thumb = seg?.querySelector(".seg-thumb");
  if (!active || !thumb) return;
  thumb.style.width = active.offsetWidth + "px";
  thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
};

window.renderLoginCard = function (title, onSuccess) {
  const box = document.getElementById("authView");
  box.classList.remove("hidden");
  box.innerHTML = `
    <h2>${title}</h2>
    <p class="muted" style="margin-bottom:12px;">Entre com sua conta cadastrada no Supabase.</p>
    <div class="grid-2">
      <div class="field"><label>E-mail</label><input type="email" id="loginEmail" placeholder="voce@email.com" /></div>
      <div class="field"><label>Senha</label><input type="password" id="loginPass" placeholder="••••••••" /></div>
    </div>
    <div class="row">
      <button class="primary" id="btnLogin">Entrar</button>
      <button class="ghost" id="btnSignup">Criar conta</button>
    </div>
  `;
  box.querySelector("#btnLogin").onclick = async () => {
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    const { error } = await window.sb.auth.signInWithPassword({ email, password });
    if (error) return window.toast(error.message);
    box.classList.add("hidden");
    onSuccess();
  };
  box.querySelector("#btnSignup").onclick = async () => {
    const email = box.querySelector("#loginEmail").value.trim();
    const password = box.querySelector("#loginPass").value;
    const { error } = await window.sb.auth.signUp({ email, password });
    if (error) return window.toast(error.message);
    window.toast("Conta criada! Verifique seu e-mail se a confirmação estiver ativa.");
  };
};