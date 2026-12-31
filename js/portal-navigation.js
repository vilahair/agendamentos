window.vhRenderPortalNavigation = function ({ tabs, activeTab, onSelect }) {
  const nav = document.getElementById("tabsNav");
  if (!nav) return;

  const iconByKey = {
    agenda: "◷",
    agendar: "＋",
    encaixe: "＋",
    pendencias: "!",
    faturamento: "▥",
    servicos: "▣",
    reajustes: "↗",
    datas_especiais: "▦",
    planos: "◉",
    produtos: "▤",
    equipe: "♙",
    horarios: "◷",
    vendas: "▱",
    usuarios: "♙",
    clientes: "♙",
    pessoas: "♙",
    logs: "≡",
    meus: "◷",
    perfil: "◉",
  };
  const safeKey = (key) => window.vhEsc(key);
  const safeLabel = (label) => window.vhEsc(label);
  const renderDesktopButton = ([key, label]) =>
    `<button type="button" class="tab-btn vh-desktop-nav-item ${key === activeTab ? "active" : ""}" data-tab="${safeKey(key)}" ${key === activeTab ? 'aria-current="page"' : ""}><span class="vh-desktop-nav-icon" aria-hidden="true">${iconByKey[key] || "•"}</span><span class="vh-desktop-nav-label">${safeLabel(label)}</span></button>`;
  const renderMobileButton = ([key, label]) =>
    `<button type="button" class="tab-btn vh-mobile-nav-item ${key === activeTab ? "active" : ""}" data-tab="${safeKey(key)}" ${key === activeTab ? 'aria-current="page"' : ""}><span class="vh-nav-icon" aria-hidden="true">${iconByKey[key] || "•"}</span><span class="vh-nav-label">${safeLabel(label)}</span></button>`;

  nav.innerHTML = `
    <div class="vh-desktop-nav">${tabs.map(renderDesktopButton).join("")}</div>
    <div class="vh-mobile-tab-rail" role="tablist" aria-label="Seções do portal">
      ${tabs.map(renderMobileButton).join("")}
    </div>`;

  nav.querySelectorAll("button[data-tab]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onSelect(button.dataset.tab);
    });
  });

  const rail = nav.querySelector(".vh-mobile-tab-rail");
  const active = rail?.querySelector(".vh-mobile-nav-item.active");
  if (rail && active) {
    const left = active.offsetLeft - (rail.clientWidth - active.offsetWidth) / 2;
    rail.scrollLeft = Math.max(0, left);
  }
};
