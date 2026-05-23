/* Adhunik MES CRM authentication.
   Replace the placeholders below with your Supabase Project URL and anon/public key.
   Never expose a Supabase service_role key in browser code. */
const SUPABASE_URL = "https://daoyaioghsookefnrvpq.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhb3lhaW9naHNvb2tlZm5ydnBxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1MDAzMDMsImV4cCI6MjA5NTA3NjMwM30.cDq6JLidWiyg6tmvNlJWiAjrUAf6seLka9EoPIU5aL4";

const AUTH_STORAGE_KEY = "crm_user";
const AUTH_LOGIN_AT_KEY = "crm_login_at";
const AUTH_REMEMBER_KEY = "crm_remember_email";

const authConfigReady =
  SUPABASE_URL !== "https://daoyaioghsookefnrvpq.supabase.co" &&
  SUPABASE_ANON_KEY !== "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhb3lhaW9naHNvb2tlZm5ydnBxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1MDAzMDMsImV4cCI6MjA5NTA3NjMwM30.cDq6JLidWiyg6tmvNlJWiAjrUAf6seLka9EoPIU5aL4" &&
  window.supabase;

const sb = authConfigReady
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

document.addEventListener("DOMContentLoaded", function () {
  renderDeviceInfo();

  if (isLoginPage()) {
    bootLoginPage();
  } else {
    bootProtectedPage();
  }
});

function isLoginPage() {
  return /login\.html$/i.test(window.location.pathname) || document.body.classList.contains("auth-page");
}

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null");
  } catch (error) {
    return null;
  }
}

function getUserRole(user) {
  return (
    user?.app_metadata?.role ||
    user?.user_metadata?.role ||
    user?.role ||
    "sales"
  ).toString().toLowerCase();
}

function roleRedirectFor(user) {
  const role = getUserRole(user);
  if (role === "admin") return "admin.html";
  if (role === "viewer") return "readonly.html";
  return "index.html";
}

function bootLoginPage() {
  const form = document.getElementById("login-form");
  const email = document.getElementById("login-email");
  const password = document.getElementById("login-password");
  const remember = document.getElementById("remember-me");
  const forgot = document.getElementById("forgot-password");
  const toggle = document.getElementById("toggle-password");
  const savedEmail = localStorage.getItem(AUTH_REMEMBER_KEY);

  if (savedEmail) {
    email.value = savedEmail;
    remember.checked = true;
  }

  renderLoginActivity();
  redirectIfActiveSession();

  toggle.addEventListener("click", function () {
    const showing = password.type === "text";
    password.type = showing ? "password" : "text";
    toggle.textContent = showing ? "Show" : "Hide";
    toggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  });

  forgot.addEventListener("click", handleForgotPassword);

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    await handleLogin({
      email: email.value.trim(),
      password: password.value,
      remember: remember.checked
    });
  });
}

async function redirectIfActiveSession() {
  const storedUser = readStoredUser();
  if (storedUser && !sb) {
    window.location.replace(roleRedirectFor(storedUser));
    return;
  }

  if (!sb) return;

  const { data } = await sb.auth.getSession();
  if (data?.session?.user) {
    persistLogin(data.session.user);
    window.location.replace(roleRedirectFor(data.session.user));
  }
}

async function handleLogin(payload) {
  const button = document.getElementById("login-button");

  if (!payload.email || !payload.password) {
    showAuthAlert("Enter both email and password to continue.");
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
    showAuthAlert("Enter a valid business email address.");
    return;
  }

  if (!sb) {
    showAuthAlert("Supabase is not configured yet. Add your Project URL and anon key in auth.js.");
    return;
  }

  setLoading(button, true);

  try {
    const { data, error } = await sb.auth.signInWithPassword({
      email: payload.email,
      password: payload.password
    });

    if (error) throw error;

    if (payload.remember) localStorage.setItem(AUTH_REMEMBER_KEY, payload.email);
    else localStorage.removeItem(AUTH_REMEMBER_KEY);

    persistLogin(data.user);
    window.location.replace(roleRedirectFor(data.user));
  } catch (error) {
    showAuthAlert(error.message || "Authentication failed. Please try again.");
  } finally {
    setLoading(button, false);
  }
}

async function handleForgotPassword() {
  const email = document.getElementById("login-email").value.trim();

  if (!email) {
    showAuthAlert("Enter your email first, then request a reset link.");
    return;
  }

  if (!sb) {
    showAuthAlert("Password reset needs Supabase configuration in auth.js.");
    return;
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });

  if (error) {
    showAuthAlert(error.message || "Could not send reset link.");
    return;
  }

  showAuthAlert("Password reset link sent. Check your inbox.", "success");
}

function bootProtectedPage() {
  renderDashboardUser();
  attachLogoutButton();
  verifyProtectedSession();

  if (sb) {
    sb.auth.onAuthStateChange(function (event, session) {
      if (event === "SIGNED_OUT" || !session) {
        clearAuthAndRedirect();
      } else if (session.user) {
        persistLogin(session.user);
        renderDashboardUser();
      }
    });
  }
}

async function verifyProtectedSession() {
  const storedUser = readStoredUser();

  if (!storedUser) {
    clearAuthAndRedirect();
    return;
  }

  if (!sb) return;

  const { data, error } = await sb.auth.getSession();

  if (error || !data?.session?.user) {
    clearAuthAndRedirect();
    return;
  }

  if (data.session.expires_at && Date.now() >= data.session.expires_at * 1000) {
    clearAuthAndRedirect();
    return;
  }

  persistLogin(data.session.user);
  renderDashboardUser();
}

function persistLogin(user) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
  localStorage.setItem(AUTH_LOGIN_AT_KEY, new Date().toISOString());
}

function clearAuthAndRedirect() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  localStorage.removeItem(AUTH_LOGIN_AT_KEY);

  if (!isLoginPage()) {
    window.location.replace("login.html");
  }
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
    if (sb) await sb.auth.signOut();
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

window.crmLogout = crmLogout;
