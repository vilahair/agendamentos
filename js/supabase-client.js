window.VILAHAIR_SUPABASE_URL = "https://SEU-PROJETO.supabase.co";
window.VILAHAIR_SUPABASE_ANON_KEY = "SUA-ANON-KEY-AQUI";

window.isSupabaseConfigured = function () {
  return (
    window.VILAHAIR_SUPABASE_URL.startsWith("https://") &&
    !window.VILAHAIR_SUPABASE_URL.includes("SEU-PROJETO") &&
    window.VILAHAIR_SUPABASE_ANON_KEY.length > 25 &&
    !window.VILAHAIR_SUPABASE_ANON_KEY.includes("SUA-ANON-KEY") &&
    !!window.supabase
  );
};

window.sb = window.isSupabaseConfigured()
  ? window.supabase.createClient(window.VILAHAIR_SUPABASE_URL, window.VILAHAIR_SUPABASE_ANON_KEY)
  : null;

window.requireAuthRole = async function (allowedRoles, loginCallback) {
  if (!window.sb) {
    return { mode: "local", user: null, profile: { role: allowedRoles[0], full_name: "Modo Local", whatsapp: "+5511999991111" } };
  }
  const { data: { session } } = await window.sb.auth.getSession();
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
  if (!allowedRoles.includes(profile.role)) {
    const base = window.location.pathname.includes("/barbeiro/") || window.location.pathname.includes("/admin/") ? "../" : "./";
    const dest = profile.role === "admin" ? "admin/" : profile.role === "barbeiro" ? "barbeiro/" : "";
    window.location.href = base + dest;
    return null;
  }
  return { mode: "supabase", user: session.user, profile };
};