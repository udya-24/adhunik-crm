/* Adhunik MES CRM authentication for static HTML hosting.
   Use only the Supabase anon/public key here. Never expose service_role keys. */
const SUPABASE_URL = "https://daoyaioghsookefnrvpq.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhb3lhaW9naHNvb2tlZm5ydnBxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1MDAzMDMsImV4cCI6MjA5NTA3NjMwM30.cDq6JLidWiyg6tmvNlJWiAjrUAf6seLka9EoPIU5aL4";

const AUTH_STORAGE_KEY = "crm_user";
const AUTH_LOGIN_AT_KEY = "crm_login_at";
const AUTH_REMEMBER_KEY = "crm_remember_email";
const CDN_FALLBACK_URL = "https://unpkg.com/@supabase/supabase-js@2";

let supabaseClient = null;
let authReady = false;
let authInitError = "";

document.addEventListener("DOMContentLoaded", function () {
  renderDeviceInfo();
  renderLoginActivity();
  updateDebugPanel("Starting", null);

  initializeAuth()
    .then(function () {
      if (isLoginPage()) bootLoginPage();
      else bootProtectedPage();
    })
    .catch(function (error) {
      authInitError = error.message || "Supabase failed to initialize.";
      console.error("Supabase initialization failed:", error);
      updateDebugPanel("Failed", null);

      if (isLoginPage()) {
        bootLoginPage();
        showAuthAlert("Supabase CDN could not initialize. Check network/CDN access and reload.", "error");
      } else {
        clearAuthAndRedirect();
      }
    });
});

async function initializeAuth() {
  await ensureSupabaseCdn();

  console.log("Supabase Loaded:", window.supabase);

  const createdClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
      }
    }
  );

  supabaseClient = createdClient;
  window.supabaseClient = supabaseClient;

  console.log("Supabase Client:", supabaseClient);

  if (!supabaseClient || !supabaseClient.auth) {
    throw new Error("Supabase client was not created correctly.");
  }

  authReady = true;
  updateDebugPanel("Connected", null);
}

function ensureSupabaseCdn() {
  if (window.supabase && typeof window.supabase.createClient === "function") {
    return Promise.resolve();
  }

  return loadSupabaseScript(CDN_FALLBACK_URL).then(function () {
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("Supabase CDN loaded, but createClient is unavailable.");
    }
  });
}

function loadSupabaseScript(src) {
  return new Promise(function (resolve, reject) {
    const existing = document.querySelector('script[data-supabase-fallback="true"]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.supabaseFallback = "true";
    script.onload = resolve;
    script.onerror = function () {
      reject(new Error("Supabase CDN failed to load from jsDelivr and fallback CDN."));
    };
    document.head.appendChild(script);
  });
}

function isLoginPage() {
  return /login\.html$/i.test(window.location.pathname) || document.body.classList.contains("auth-page");
}

function bootLoginPage() {
  const form = document.getElementById("login-form");
  const email = document.getElementById("login-email");
  const password = document.getElementById("login-password");
  const remember = document.getElementById("remember-me");
  const forgot = document.getElementById("forgot-password");
  const toggle = document.getElementById("toggle-password");

  if (!form || !email || !password) return;

  const savedEmail = localStorage.getItem(AUTH_REMEMBER_KEY);
  if (savedEmail) {
    email.value = savedEmail;
    remember.checked = true;
  }

  redirectIfActiveSession();

  if (toggle) {
    toggle.addEventListener("click", function () {
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      toggle.textContent = showing ? "Show" : "Hide";
      toggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
    });
  }

  if (forgot) forgot.addEventListener("click", handleForgotPassword);

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    await handleLogin({
      email: email.value.trim(),
      password: password.value,
      remember: remember && remember.checked
    });
  });
}

async function redirectIfActiveSession() {
  if (!authReady || !supabaseClient) return;

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    updateDebugPanel("Session error", null);
    return;
  }

  const user = data && data.session && data.session.user;
  updateDebugPanel(user ? "Session active" : "No session", user);

  if (user) {
    persistLogin(user);
    window.location.replace(roleRedirectFor(user));
  }
}

async function handleLogin(payload) {
  const button = document.getElementById("login-button");

  if (!payload.email || !payload.password) {
    showAuthAlert("Enter both email and password to continue.", "error");
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
    showAuthAlert("Enter a valid business email address.", "error");
    return;
  }

  if (!authReady || !supabaseClient) {
    showAuthAlert(authInitError || "Supabase is still loading. Please try again in a moment.", "error");
    updateDebugPanel("Failed", null);
    return;
  }

  setLoading(button, true);

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: payload.email,
      password: payload.password
    });

    if (error) throw error;
    if (!data || !data.user) throw new Error("Login succeeded but no user was returned.");

    if (payload.remember) localStorage.setItem(AUTH_REMEMBER_KEY, payload.email);
    else localStorage.removeItem(AUTH_REMEMBER_KEY);

    persistLogin(data.user);
    updateDebugPanel("Authenticated", data.user);
    window.location.replace(roleRedirectFor(data.user));
  } catch (error) {
    updateDebugPanel("Login failed", null);
    showAuthAlert(error.message || "Authentication failed. Please try again.", "error");
  } finally {
    setLoading(button, false);
  }
}

async function handleForgotPassword() {
  const email = document.getElementById("login-email").value.trim();

  if (!email) {
    showAuthAlert("Enter your email first, then request a reset link.", "error");
    return;
  }

  if (!authReady || !supabaseClient) {
    showAuthAlert(authInitError || "Supabase is still loading. Please try again in a moment.", "error");
    return;
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo });

  if (error) {
    showAuthAlert(error.message || "Could not send reset link.", "error");
    return;
  }

  showAuthAlert("Password reset link sent. Check your inbox.", "success");
}

function bootProtectedPage() {
  renderDashboardUser();
  attachLogoutButton();
  verifyProtectedSession();

  if (!supabaseClient) return;

  supabaseClient.auth.onAuthStateChange(function (event, session) {
    const user = session && session.user;
    updateDebugPanel(event, user || null);

    if (event === "SIGNED_OUT" || !session) {
      clearAuthAndRedirect();
      return;
    }

    if (user) {
      persistLogin(user);
      renderDashboardUser();
    }
  });
}

async function verifyProtectedSession() {
  if (!authReady || !supabaseClient) {
    clearAuthAndRedirect();
    return;
  }

  const { data, error } = await supabaseClient.auth.getSession();
  const session = data && data.session;
  const user = session && session.user;

  if (error || !session || !user) {
    updateDebugPanel("No session", null);
    clearAuthAndRedirect();
    return;
  }

  if (session.expires_at && Date.now() >= session.expires_at * 1000) {
    updateDebugPanel("Expired", null);
    clearAuthAndRedirect();
    return;
  }

  persistLogin(user);
  renderDashboardUser();
  updateDebugPanel("Session active", user);
}

function persistLogin(user) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
  localStorage.setItem(AUTH_LOGIN_AT_KEY, new Date().toISOString());
}

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null");
  } catch (error) {
    return null;
  }
}

function clearAuthAndRedirect() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  localStorage.removeItem(AUTH_LOGIN_AT_KEY);

  if (!isLoginPage()) {
    window.location.replace("login.html");
  }
}

function getUserRole(user) {
  return (
    (user && user.app_metadata && user.app_metadata.role) ||
    (user && user.user_metadata && user.user_metadata.role) ||
    (user && user.role) ||
    "sales"
  ).toString().toLowerCase();
}

function roleRedirectFor(user) {
  const role = getUserRole(user);
  if (role === "admin") return "admin.html";
  if (role === "viewer") return "readonly.html";
  return "index.html";
}

function attachLogoutButton() {
  const logoutButton = document.getElementById("logout-button");
  if (!logoutButton) return;
  logoutButton.addEventListener("click", crmLogout);
}

async function crmLogout() {
  const logoutButton = document.getElementById("logout-button");
  if (logoutButton) {
    logoutButton.disabled = true;
    logoutButton.textContent = "Signing out...";
  }

  try {
    if (supabaseClient) await supabaseClient.auth.signOut();
  } finally {
    clearAuthAndRedirect();
  }
}

function renderDashboardUser() {
  const user = readStoredUser();
  const label = document.getElementById("auth-user-label");
  const meta = document.getElementById("auth-user-meta");

  if (!label || !meta || !user) return;

  label.textContent = user.email || "Authenticated user";
  meta.textContent = `${getUserRole(user).toUpperCase()} · ${formatLoginTime(localStorage.getItem(AUTH_LOGIN_AT_KEY))}`;
}

function renderDeviceInfo() {
  const target = document.getElementById("device-info");
  if (!target) return;

  const ua = navigator.userAgent;
  const browser =
    ua.includes("Edg/") ? "Microsoft Edge" :
    ua.includes("Chrome/") ? "Chrome" :
    ua.includes("Firefox/") ? "Firefox" :
    ua.includes("Safari/") ? "Safari" :
    "Browser";
  const platform = navigator.platform || "Device";

  target.textContent = `${browser} on ${platform}`;
}

function renderLoginActivity() {
  const target = document.getElementById("login-activity");
  if (!target) return;
  target.textContent = formatLoginTime(localStorage.getItem(AUTH_LOGIN_AT_KEY));
}

function formatLoginTime(value) {
  if (!value) return "No active login yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No active login yet";
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function setLoading(button, isLoading) {
  if (!button) return;
  button.disabled = isLoading;
  button.classList.toggle("is-loading", isLoading);
}

function showAuthAlert(message, type) {
  const alert = document.getElementById("auth-alert");
  if (!alert) return;

  alert.textContent = message;
  alert.className = `auth-alert show ${type === "success" ? "success" : "error"}`;

  window.clearTimeout(showAuthAlert.timer);
  showAuthAlert.timer = window.setTimeout(function () {
    alert.classList.remove("show");
  }, 5200);
}

function updateDebugPanel(sessionStatus, user) {
  const cdn = document.getElementById("debug-cdn");
  const client = document.getElementById("debug-client");
  const session = document.getElementById("debug-session");
  const currentUser = document.getElementById("debug-user");

  if (!cdn || !client || !session || !currentUser) return;

  cdn.textContent = window.supabase ? "Yes" : "No";
  client.textContent = supabaseClient ? "Connected" : (authInitError ? "Failed" : "Loading");
  session.textContent = sessionStatus || "Checking";
  currentUser.textContent = user && user.email ? user.email : "None";
}

window.crmLogout = crmLogout;
