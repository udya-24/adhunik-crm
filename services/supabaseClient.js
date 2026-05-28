export const config = window.ADHUNIK_CRM_CONFIG;

if (!config) {
  throw new Error("Missing js/config.js before Supabase services.");
}

if (!window.supabase || typeof window.supabase.createClient !== "function") {
  throw new Error("Supabase CDN is not loaded.");
}

export const supabaseClient = window.supabase.createClient(
  config.supabaseUrl,
  config.supabaseAnonKey,
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true
    }
  }
);

const AUTH_STORAGE_KEY = "crm_user";
const AUTH_LOGIN_AT_KEY = "crm_login_at";
const AUTH_EXPIRES_AT_KEY = "crm_expires_at";

const ROLE_ALIASES = {
  admin: "admin",
  super_admin: "admin",
  manager: "manager",
  sales_manager: "manager",
  technical: "technical",
  technical_team: "technical",
  user: "user",
  sales_executive: "user",
  viewer: "viewer"
};

const ROLE_HOME = {
  admin: "/admin/admin.html",
  manager: "/manager/index.html",
  technical: "/technical/index.html",
  user: "/user/user.html",
  viewer: "/viewer/viewer.html"
};

export function normalizeRole(role) {
  const key = String(role || "").trim().toLowerCase();
  return ROLE_ALIASES[key] || key;
}

export function readCrmSession() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null");
  } catch (error) {
    return null;
  }
}

export function getSessionUser() {
  const session = readCrmSession();
  if (!session || !session.profile) return null;

  const expiresAt = new Date(session.expiresAt || localStorage.getItem(AUTH_EXPIRES_AT_KEY) || 0);
  if (!expiresAt.getTime() || Date.now() >= expiresAt.getTime()) {
    clearLocalSession();
    return null;
  }

  return session.profile;
}

export async function getCurrentProfile() {
  const profile = getSessionUser();
  if (!profile) return null;
  return profile;
}

export function homeForRole(role) {
  return ROLE_HOME[normalizeRole(role)] || "/login.html";
}

export async function requireRole(allowedRoles) {
  const profile = await getCurrentProfile();
  if (!profile) {
    sessionStorage.setItem("crm_access_error", "Please sign in to continue.");
    window.location.replace(resolveLoginPath());
    return null;
  }

  const allowed = (allowedRoles || []).map(normalizeRole);
  if (allowed.length && !allowed.includes(normalizeRole(profile.role))) {
    window.location.replace(homeForRole(profile.role));
    return null;
  }

  return profile;
}

export async function signOut() {
  clearLocalSession();

  try {
    await supabaseClient.auth.signOut();
  } catch (error) {
    console.warn("[Auth] Supabase signOut skipped", error);
  }

  window.location.replace(resolveLoginPath());
}

export function clearLocalSession() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  localStorage.removeItem(AUTH_LOGIN_AT_KEY);
  localStorage.removeItem(AUTH_EXPIRES_AT_KEY);
}

export function resolveAppPath(path) {
  if (/^(https?:)?\/\//.test(path) || path.startsWith("/")) return path;
  return `/${path.replace(/^\/+/, "")}`;
}

export function resolveLoginPath() {
  return "/login.html";
}
