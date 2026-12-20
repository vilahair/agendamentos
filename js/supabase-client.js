window.VILAHAIR_SUPABASE_URL = "https://zrxiipcdqyikzyvbrucl.supabase.co";
window.VILAHAIR_SUPABASE_ANON_KEY =
  "sb_publishable_q2-6IdzxKgmjS26ciyNKRg_MOxJV6Nd";

// Detecta a volta do link de confirmação (antes do SDK limpar a URL)
try {
  if (/type=(signup|email)/.test(window.location.hash))
    sessionStorage.setItem("vh_email_confirmed", "1");
} catch {}

window.isSupabaseConfigured = function () {
  const url = String(window.VILAHAIR_SUPABASE_URL || "").trim();
  const key = String(window.VILAHAIR_SUPABASE_ANON_KEY || "").trim();
  return (
    url.startsWith("https://") &&
    !url.includes("SEU-PROJETO") &&
    key.length > 25 &&
    !key.includes("SUA-ANON-KEY") &&
    Boolean(
      window.supabase && typeof window.supabase.createClient === "function",
    )
  );
};

window.sb = window.isSupabaseConfigured()
  ? window.supabase.createClient(
      window.VILAHAIR_SUPABASE_URL.trim(),
      window.VILAHAIR_SUPABASE_ANON_KEY.trim(),
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      },
    )
  : null;

window.requireAuthRole = async function (allowedRoles, loginCallback) {
  if (!window.sb) {
    return {
      mode: "local",
      user: null,
      profile: {
        role: allowedRoles[0],
        full_name: "Modo Local",
        whatsapp: "+5511999991111",
      },
    };
  }

  const {
    data: { session },
    error: sessionError,
  } = await window.sb.auth.getSession();

  if (sessionError) {
    window.toast("Erro ao verificar sessão no Supabase.");
    return null;
  }

  if (!session) {
    if (typeof loginCallback === "function") loginCallback();
    return null;
  }

  const { data: profile, error } = await window.sb
    .from("profiles")
    .select("*")
    .eq("id", session.user.id)
    .single();

  if (error || !profile) {
    window.toast("Não foi possível carregar seu perfil no Supabase.");
    return null;
  }

  const role = profile.role || "cliente";
  profile.role = role;

  if (!allowedRoles.includes(role)) {
    const pathname = window.location.pathname;
    const base =
      pathname.includes("/barbeiro/") || pathname.includes("/admin/")
        ? "../"
        : "./";
    const dest =
      role === "admin" ? "admin/" : role === "barbeiro" ? "barbeiro/" : "";
    window.location.href = base + dest;
    return null;
  }

  try {
    if (sessionStorage.getItem("vh_email_confirmed")) {
      sessionStorage.removeItem("vh_email_confirmed");
      window.toast("E-mail confirmado com sucesso! Bem-vindo(a).");
    }
  } catch {}

  if (profile.must_change_password === true) {
    await window.forcePasswordChange();
    profile.must_change_password = false;
  }

  return { mode: "supabase", user: session.user, profile };
};
