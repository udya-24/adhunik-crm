/* ==========================================================================
   Adhunik MES Intelligence CRM Authentication System
   Production-Grade Authentication Layer
   Tech Stack:
   - Supabase
   - Vanilla JavaScript
   - Role Based SaaS Authentication
   ========================================================================== */

(function () {

  "use strict";

  /* ==========================================================================
     CONFIGURATION
     ========================================================================== */

  const config = window.ADHUNIK_CRM_CONFIG || {};

  const SUPABASE_URL =
    config.supabaseUrl ||
    "https://daoyaioghsookefnrvpq.supabase.co";

  const SUPABASE_ANON_KEY =
    config.supabaseAnonKey || "";

  const CDN_FALLBACK_URL =
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

  /* ==========================================================================
     STORAGE KEYS
     ========================================================================== */

  const AUTH_STORAGE_KEY = "crm_user";

  const AUTH_LOGIN_AT_KEY = "crm_login_at";

  const AUTH_EXPIRES_AT_KEY = "crm_expires_at";

  const AUTH_REMEMBER_EMAIL_KEY = "crm_remember_email";

  const SESSION_DURATION_MS =
    8 * 60 * 60 * 1000;

  const REMEMBER_SESSION_DURATION_MS =
    30 * 24 * 60 * 60 * 1000;

  /* ==========================================================================
     ROLE ROUTING
     ========================================================================== */

  const ROLE_HOME = {

    admin:
      "/admin/admin.html",

    super_admin:
      "/admin/admin.html",

    manager:
      "/manager/index.html",

    sales_manager:
      "/manager/index.html",

    technical:
      "/technical/index.html",

    technical_team:
      "/technical/index.html",

    user:
      "/user/user.html",

    sales_executive:
      "/user/user.html",

    viewer:
      "/viewer/viewer.html"
  };

  /* ==========================================================================
     GLOBAL VARIABLES
     ========================================================================== */

  let supabaseClient = null;

  let authReady = false;

  let authInitError = "";

  /* ==========================================================================
     INITIALIZATION
     ========================================================================== */

  document.addEventListener(
    "DOMContentLoaded",
    bootAuth
  );

  async function bootAuth() {

    console.log(
      "%c[AUTH] Booting Authentication System",
      "color: green; font-size: 14px;"
    );

    renderDeviceInfo();

    renderLoginActivity();

    updateDebugPanel(
      "Starting",
      null
    );

    try {

      await initializeSupabase();

      authReady = true;

      console.log(
        "%c[AUTH] Supabase Connected",
        "color: lime; font-size: 14px;"
      );

      updateDebugPanel(
        "Connected",
        null
      );

    } catch (error) {

      console.error(
        "[AUTH] Initialization Failed",
        error
      );

      authInitError =
        error.message ||
        "Supabase initialization failed";

      updateDebugPanel(
        "Connection Failed",
        null
      );
    }

    if (isLoginPage()) {

      bootLoginPage();

    } else {

      bootProtectedPage();
    }
  }

  /* ==========================================================================
     SUPABASE INITIALIZATION
     ========================================================================== */

  async function initializeSupabase() {

    await ensureSupabaseCdn();

    if (!SUPABASE_ANON_KEY) {

      throw new Error(
        "Supabase anon key missing."
      );
    }

    supabaseClient =
      window.supabase.createClient(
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

    window.supabaseClient =
      supabaseClient;

    console.log(
      "[AUTH] Supabase Client Created",
      SUPABASE_URL
    );
  }

  function ensureSupabaseCdn() {

    if (
      window.supabase &&
      typeof window.supabase.createClient === "function"
    ) {

      console.log(
        "[AUTH] Supabase CDN Already Loaded"
      );

      return Promise.resolve();
    }

    return new Promise(
      (resolve, reject) => {

        const script =
          document.createElement("script");

        script.src =
          CDN_FALLBACK_URL;

        script.async = true;

        script.onload = () => {

          console.log(
            "[AUTH] Supabase CDN Loaded"
          );

          resolve();
        };

        script.onerror = () => {

          reject(
            new Error(
              "Unable to load Supabase CDN"
            )
          );
        };

        document.head.appendChild(script);
      }
    );
  }

  /* ==========================================================================
     LOGIN PAGE
     ========================================================================== */

  function bootLoginPage() {

    console.log(
      "[AUTH] Initializing Login Page"
    );

    const form =
      document.getElementById(
        "login-form"
      );

    const emailInput =
      document.getElementById(
        "login-email"
      );

    const passwordInput =
      document.getElementById(
        "login-password"
      );

    const rememberInput =
      document.getElementById(
        "remember-me"
      );

    const togglePassword =
      document.getElementById(
        "toggle-password"
      );

    if (
      !form ||
      !emailInput ||
      !passwordInput
    ) {

      console.error(
        "[AUTH] Login form IDs missing"
      );

      return;
    }

    console.log(
      "[AUTH] Login Form IDs Verified"
    );

    const rememberedEmail =
      localStorage.getItem(
        AUTH_REMEMBER_EMAIL_KEY
      );

    if (rememberedEmail) {

      emailInput.value =
        rememberedEmail;

      if (rememberInput) {

        rememberInput.checked = true;
      }
    }

    const activeSession =
      getValidSession();

    if (activeSession) {

      console.log(
        "[AUTH] Existing Session Found"
      );

      redirectToRole(
        activeSession.profile.role
      );

      return;
    }

    if (togglePassword) {

      togglePassword.addEventListener(
        "click",
        () => {

          const isHidden =
            passwordInput.type === "password";

          passwordInput.type =
            isHidden
              ? "text"
              : "password";

          togglePassword.textContent =
            isHidden
              ? "Hide"
              : "Show";
        }
      );
    }

    form.addEventListener(
      "submit",
      async function (event) {

        event.preventDefault();

        await handleLogin({
          email:
            emailInput.value
              .trim()
              .toLowerCase(),

          password:
            passwordInput.value.trim(),

          remember:
            Boolean(
              rememberInput &&
              rememberInput.checked
            )
        });
      }
    );
  }

  /* ==========================================================================
     LOGIN LOGIC
     ========================================================================== */

  async function handleLogin(payload) {

    console.log(
      "[AUTH] Login Attempt Started"
    );

    const loginButton =
      document.getElementById(
        "login-button"
      );

    if (
      !payload.email ||
      !payload.password
    ) {

      showAuthAlert(
        "Please enter email and password.",
        "error"
      );

      return;
    }

    if (!authReady) {

      showAuthAlert(
        authInitError ||
        "Authentication not ready.",
        "error"
      );

      return;
    }

    setLoading(
      loginButton,
      true
    );

    updateDebugPanel(
      "Fetching User",
      null
    );

    try {

      const profile =
        await findCrmUserByEmail(
          payload.email
        );

      if (!profile) {

        console.warn(
          "[AUTH] User Not Found"
        );

        showAuthAlert(
          "Login failed. Check your email and password.",
          "error"
        );

        updateDebugPanel(
          "Authentication Failed",
          null
        );

        return;
      }

      console.log(
        "[AUTH] User Found",
        profile
      );

      if (
        !verifyPassword(
          payload.password,
          profile.password
        )
      ) {

        console.warn(
          "[AUTH] Password Mismatch"
        );

        showAuthAlert(
          "Login failed. Check your email and password.",
          "error"
        );

        updateDebugPanel(
          "Authentication Failed",
          null
        );

        return;
      }

      console.log(
        "%c[AUTH] Authentication Successful",
        "color: lime; font-size: 14px;"
      );

      persistSession(
        profile,
        payload.remember
      );

      if (payload.remember) {

        localStorage.setItem(
          AUTH_REMEMBER_EMAIL_KEY,
          payload.email
        );

      } else {

        localStorage.removeItem(
          AUTH_REMEMBER_EMAIL_KEY
        );
      }

      showAuthAlert(
        "Login successful. Redirecting...",
        "success"
      );

      updateDebugPanel(
        "Authenticated",
        profile
      );

      setTimeout(() => {

        redirectToRole(
          profile.role
        );

      }, 800);

    } catch (error) {

      console.error(
        "[AUTH] Login Failed",
        error
      );

      showAuthAlert(
        error.message ||
        "Authentication failed.",
        "error"
      );

      updateDebugPanel(
        "Login Failed",
        null
      );

    } finally {

      setLoading(
        loginButton,
        false
      );
    }
  }

  /* ==========================================================================
     FETCH USER
     ========================================================================== */

  async function findCrmUserByEmail(email) {

    console.log(
      "[AUTH] Starting User Lookup"
    );

    console.log(
      "[AUTH] Searching Email:",
      email
    );

    const { data, error } =
      await supabaseClient
        .from("crm_users")
        .select("*")
        .eq("email", email)
        .single();

    console.log(
      "[AUTH] Supabase Response:",
      data
    );

    console.log(
      "[AUTH] Supabase Error:",
      error
    );

    if (error) {

      console.error(
        "[AUTH] Database Query Failed",
        error
      );

      throw new Error(
        error.message
      );
    }

    if (!data) {

      console.warn(
        "[AUTH] No Matching User Found"
      );

      return null;
    }

    return data;
  }

  /* ==========================================================================
     PASSWORD CHECK
     ========================================================================== */

  function verifyPassword(
    inputPassword,
    storedPassword
  ) {

    console.log(
      "[AUTH] Comparing Passwords"
    );

    console.log(
      "[AUTH] Entered Password:",
      inputPassword
    );

    console.log(
      "[AUTH] Stored Password:",
      storedPassword
    );

    if (!storedPassword) {

      console.warn(
        "[AUTH] Stored Password Missing"
      );

      return false;
    }

    const input =
      String(inputPassword).trim();

    const stored =
      String(storedPassword).trim();

    return input === stored;
  }

  /* ==========================================================================
     SESSION MANAGEMENT
     ========================================================================== */

  function persistSession(
    profile,
    remember
  ) {

    const issuedAt =
      new Date();

    const expiresAt =
      new Date(
        issuedAt.getTime() +
        (
          remember
            ? REMEMBER_SESSION_DURATION_MS
            : SESSION_DURATION_MS
        )
      );

    const session = {

      issuedAt:
        issuedAt.toISOString(),

      expiresAt:
        expiresAt.toISOString(),

      profile: {
        id:
          profile.id,

        full_name:
          profile.full_name,

        email:
          profile.email,

        role:
          profile.role,

        department:
          profile.department,

        phone:
          profile.phone
      }
    };

    localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify(session)
    );

    localStorage.setItem(
      AUTH_LOGIN_AT_KEY,
      issuedAt.toISOString()
    );

    localStorage.setItem(
      AUTH_EXPIRES_AT_KEY,
      expiresAt.toISOString()
    );

    console.log(
      "[AUTH] Session Stored"
    );
  }

  function readSession() {

    try {

      return JSON.parse(
        localStorage.getItem(
          AUTH_STORAGE_KEY
        ) || "null"
      );

    } catch {

      return null;
    }
  }

  function getValidSession() {

    const session =
      readSession();

    if (
      !session ||
      !session.profile
    ) {

      return null;
    }

    const expiresAt =
      new Date(
        session.expiresAt
      );

    if (
      Date.now() >=
      expiresAt.getTime()
    ) {

      clearStoredAuth();

      return null;
    }

    return session;
  }

  function clearStoredAuth() {

    localStorage.removeItem(
      AUTH_STORAGE_KEY
    );

    localStorage.removeItem(
      AUTH_LOGIN_AT_KEY
    );

    localStorage.removeItem(
      AUTH_EXPIRES_AT_KEY
    );
  }

  /* ==========================================================================
     ROUTING
     ========================================================================== */

  function redirectToRole(role) {

    const normalized =
      String(role || "")
        .trim()
        .toLowerCase();

    const path =
      ROLE_HOME[normalized] ||
      "/login.html";

    console.log(
      "[AUTH] Redirecting:",
      path
    );

    window.location.replace(
      path
    );
  }

  function redirectToLogin() {

    window.location.replace(
      "/login.html"
    );
  }

  /* ==========================================================================
     PROTECTED PAGES
     ========================================================================== */

  function bootProtectedPage() {

    const session =
      getValidSession();

    if (!session) {

      console.warn(
        "[AUTH] Unauthorized Access"
      );

      redirectToLogin();

      return;
    }

    renderDashboardUser();

    updateDebugPanel(
      "Session Active",
      session.profile
    );

    attachLogoutButton();

    console.log(
      "[AUTH] Route Guard Passed"
    );
  }

  /* ==========================================================================
     LOGOUT
     ========================================================================== */

  async function crmLogout() {

    console.log(
      "[AUTH] Logging Out"
    );

    clearStoredAuth();

    try {

      if (
        supabaseClient &&
        supabaseClient.auth
      ) {

        await supabaseClient.auth.signOut();
      }

    } catch (error) {

      console.warn(
        "[AUTH] Supabase Logout Warning",
        error
      );
    }

    redirectToLogin();
  }

  function attachLogoutButton() {

    const button =
      document.getElementById(
        "logout-button"
      ) ||
      document.getElementById(
        "logout-btn"
      );

    if (!button) return;

    button.addEventListener(
      "click",
      crmLogout
    );
  }

  /* ==========================================================================
     UI HELPERS
     ========================================================================== */

  function renderDashboardUser() {

    const session =
      getValidSession();

    if (!session) return;

    const label =
      document.getElementById(
        "auth-user-label"
      ) ||
      document.getElementById(
        "profile-name"
      );

    const meta =
      document.getElementById(
        "auth-user-meta"
      ) ||
      document.getElementById(
        "profile-role"
      );

    if (label) {

      label.textContent =
        session.profile.full_name ||
        session.profile.email;
    }

    if (meta) {

      meta.textContent =
        session.profile.role;
    }
  }

  function renderDeviceInfo() {

    const target =
      document.getElementById(
        "device-info"
      );

    if (!target) return;

    const ua =
      navigator.userAgent;

    const browser =
      ua.includes("Chrome")
        ? "Chrome"
        : ua.includes("Firefox")
        ? "Firefox"
        : "Browser";

    target.textContent =
      `${browser} on ${navigator.platform}`;
  }

  function renderLoginActivity() {

    const target =
      document.getElementById(
        "login-activity"
      );

    if (!target) return;

    const lastLogin =
      localStorage.getItem(
        AUTH_LOGIN_AT_KEY
      );

    target.textContent =
      lastLogin
        ? new Date(lastLogin)
            .toLocaleString()
        : "No previous login";
  }

  function setLoading(
    button,
    loading
  ) {

    if (!button) return;

    button.disabled =
      loading;

    const label =
      button.querySelector(
        ".button-label"
      );

    if (label) {

      label.textContent =
        loading
          ? "Authenticating..."
          : "Authenticate";
    }
  }

  function showAuthAlert(
    message,
    type
  ) {

    const alert =
      document.getElementById(
        "auth-alert"
      );

    if (!alert) {

      window.alert(message);

      return;
    }

    alert.textContent =
      message;

    alert.className =
      `auth-alert show ${type}`;

    setTimeout(() => {

      alert.classList.remove(
        "show"
      );

    }, 5000);
  }

  function updateDebugPanel(
    sessionStatus,
    user
  ) {

    const cdn =
      document.getElementById(
        "debug-cdn"
      );

    const client =
      document.getElementById(
        "debug-client"
      );

    const session =
      document.getElementById(
        "debug-session"
      );

    const currentUser =
      document.getElementById(
        "debug-user"
      );

    if (cdn) {

      cdn.textContent =
        window.supabase
          ? "Yes"
          : "No";
    }

    if (client) {

      client.textContent =
        supabaseClient
          ? "Connected"
          : "Failed";
    }

    if (session) {

      session.textContent =
        sessionStatus;
    }

    if (currentUser) {

      currentUser.textContent =
        user?.email || "None";
    }
  }

  /* ==========================================================================
     UTILITIES
     ========================================================================== */

  function isLoginPage() {

    return (
      /\/login\.html$/i.test(
        window.location.pathname
      ) ||

      document.body.classList.contains(
        "auth-page"
      )
    );
  }

  /* ==========================================================================
     GLOBAL EXPORTS
     ========================================================================== */

  window.crmLogout =
    crmLogout;

})();