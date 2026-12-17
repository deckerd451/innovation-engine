// ================================================================
// CharlestonHacks Innovation Engine — AUTH CONTROLLER (ROOT)
// File: /auth.js
// ================================================================
// OAuth-safe auth flow for GitHub Pages + Supabase.
//
// Improvements vs prior version:
// ✅ NO Supabase client recreation during retries (prevents lock AbortError cascades)
// ✅ NO stopAutoRefresh() during boot (avoids half-disabled auth state)
// ✅ Single-flight init + single auth subscription guard
// ✅ One cleanOAuthUrlSoon() (duplicate removed)
// ✅ AbortError handling = backoff + retry getSession only (no destructive loops)
// ✅ Exposes window.__authReady for other modules (ecosystem, session restoration, synapse init)
// ✅ No silent failures: visible authError UI + console logging
//
// Emits:
//  - profile-loaded  { detail: { user, profile } }
//  - profile-new     { detail: { user, reason } } -- no profile loaded:
//                    reason "create-failed" (a new member's profile couldn't
//                    be saved), "error", or "timeout" (still loading). Never
//                    create a profile in response: call
//                    window.retrySignedInProfile(), which claims first.
//  - user-logged-out { detail: {} }
//  - app-ready       { detail: { user } }
//  - auth-ready      { detail: {} }
//
// Requires (loaded earlier):
//  - window.supabase from /assets/js/supabaseClient.js
//
// NOTE:
// - Does NOT auto-boot by default.
// - Call window.setupLoginDOM() then window.initLoginSystem() from main.js.
// ================================================================

/* global window, document */

(() => {
  "use strict";

  const GUARD = "__CH_IE_AUTH_V5__";
  if (window[GUARD]) {
    console.log("⚠️ auth.js already initialized — skipping duplicate init.");
    return;
  }
  window[GUARD] = true;

  // Embedded Buildspace accepts a member session only from the CharlestonHacks portal.
  const PORTAL_AUTH_ORIGIN = "https://charlestonhacks.com";
  const PORTAL_AUTH_CHANNEL = "chs-buildspace-auth-v1";
  const BUILDSPACE_EMBEDDED_IN_PORTAL =
    window.parent !== window && window.location.origin === "https://deckerd451.github.io";
  if (BUILDSPACE_EMBEDDED_IN_PORTAL) {
    window.__CH_PORTAL_AUTH_HANDOFF__ = true;
    window.__CH_PORTAL_AUTH_PENDING__ = true;
  }

  // -----------------------------
  // Helpers
  // -----------------------------
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const log = (...args) => console.log(...args);
  const warn = (...args) => console.warn(...args);
  const err = (...args) => console.error(...args);

  const isAbortError = (e) =>
    e?.name === "AbortError" ||
    String(e?.message || "").includes("signal is aborted") ||
    String(e?.message || "").toLowerCase().includes("aborted");

  function setHint(msg) {
    const hint = $("login-hint");
    if (hint) hint.textContent = msg || "";
  }

  function showNotification(message, type = "info") {
    // Keep lightweight; your app also has a global notifier elsewhere
    log(`[${String(type).toUpperCase()}] ${message}`);
    if (typeof window.showNotification === "function") {
      try {
        window.showNotification(message, type);
      } catch (_) {}
    }
  }

  function ensureAuthErrorEl() {
    // Prefer existing authError element if present, otherwise create one under login hint.
    let el = $("authError");
    if (el) return el;

    const hint = $("login-hint");
    if (!hint?.parentElement) return null;

    el = document.createElement("div");
    el.id = "authError";
    el.style.display = "none";
    el.style.marginTop = "10px";
    el.style.padding = "10px 12px";
    el.style.borderRadius = "10px";
    el.style.border = "1px solid rgba(255, 107, 107, 0.45)";
    el.style.background = "rgba(255, 107, 107, 0.08)";
    el.style.color = "#ff6b6b";
    el.style.fontSize = "0.95rem";
    el.style.lineHeight = "1.3";
    hint.parentElement.appendChild(el);
    return el;
  }

  function clearAuthError() {
    const el = ensureAuthErrorEl();
    if (!el) return;
    el.textContent = "";
    el.style.display = "none";
  }

  function showAuthError(message, type = "error") {
    const msg = message || "Login failed.";
    if (type === "error") {
      err("[AUTH] " + msg);
    } else {
      log("[AUTH] " + msg);
    }
    const el = ensureAuthErrorEl();
    if (el) {
      el.textContent = msg;
      el.style.display = "block";
      el.style.color = type === "success" ? "#4caf50" : "#ff6b6b";
    } else {
      // ultra-safe fallback
      try {
        alert(msg);
      } catch (_) {}
    }
  }

  // -----------------------------
  // DOM refs
  // -----------------------------
  let loginSection, mainContent, mainHeader;
  let githubBtn, googleBtn;


  // -----------------------------
  // Internal state
  // -----------------------------
  let loginDOMReady = false;
  let initPromise = null;

  let bootUserId = null; // booted user id for this page load
  let profileLoadPromise = null; // in-flight profile request (single flight)
  let profileLoadInFlight = null; // profileLoadPromise until it settles
  let claimPromise = null; // this sign-in's profile claim (claimOlderProfile)

  let hasBootstrappedThisLoad = false;
  let signedInBootstrapStarted = false; // true as soon as SIGNED_IN bootstrap begins (before async work)
  let sessionTimer = null;

  // Auth subscription guard
  let authSubAttached = false;
  let authUnsub = null;
  let sessionValidation = null;
  let authGeneration = 0;
  let portalRequest = 0;
  let clearingPortalSession = false;
  let portalSignedOut = false;
  let profilePublished = false;
  // Signal to other modules that initial auth decision is done
  window.__authReady = false;

  // -----------------------------
  // DOM wiring
  // -----------------------------
  function setupLoginDOM() {
    loginSection = $("login-section");
    mainContent = $("main-content");
    mainHeader = $("main-header");

    githubBtn = $("github-login");
    googleBtn = $("google-login");

    if (!loginSection || !mainContent) {
      err("❌ login-section or main-content not found in DOM");
      return;
    }

    // Ensure non-silent error UI exists when login UI is rendered
    ensureAuthErrorEl();

    if (githubBtn && !githubBtn.dataset.bound) {
      githubBtn.addEventListener("click", () => oauthLogin("github"));
      githubBtn.dataset.bound = "1";
    }

    if (googleBtn && !googleBtn.dataset.bound) {
      googleBtn.addEventListener("click", () => oauthLogin("google"));
      googleBtn.dataset.bound = "1";
    }

    loginDOMReady = true;
    log("🎨 Login DOM setup complete (OAuth mode)");
  }



  function cancelSessionTimer() {
    if (sessionTimer) {
      clearTimeout(sessionTimer);
      sessionTimer = null;
    }
  }

  function markAuthReadyOnce() {
    if (window.__authReady) return;
    window.__authReady = true;
    window.dispatchEvent(new CustomEvent("auth-ready", { detail: {} }));
  }

  let loginUIShown = false; // single-owner: only render login UI once per page load

  function showLoginUI() {
    // never let login UI override an already-booted app
    if (hasBootstrappedThisLoad) {
      warn("🟡 showLoginUI ignored (app already bootstrapped).");
      markAuthReadyOnce();
      return;
    }

    // Single-owner: only render login UI once
    if (loginUIShown) {
      warn("🟡 showLoginUI ignored (already shown).");
      markAuthReadyOnce();
      return;
    }
    loginUIShown = true;

    loginSection?.classList.remove("hidden");
    loginSection?.classList.add("active-tab-pane");

    mainHeader?.classList.add("hidden");
    mainContent?.classList.add("hidden");

    document.body.style.overflow = "hidden";
    if (window.__CH_PORTAL_AUTH_HANDOFF__) {
      setHint("Sign in through Community Chat in the Member Portal to unlock Innovation Engine.");
      const oauthButtons = document.querySelector(".ie-oauth-buttons");
      const oauthLabel = document.querySelector(".ie-login-module-label");
      if (oauthButtons) {
        oauthButtons.hidden = true;
        oauthButtons.style.display = "none";
      }
      if (oauthLabel) {
        oauthLabel.hidden = true;
        oauthLabel.style.display = "none";
      }
    } else {
      // The buttons say what to do; the hint stays free for real messages.
      setHint("");
    }
    clearAuthError();
    log("🔒 Showing login UI");

    markAuthReadyOnce();
  }

  function showAppUI(user) {
    hasBootstrappedThisLoad = true;
    loginUIShown = false;

    loginSection?.classList.add("hidden");
    loginSection?.classList.remove("active-tab-pane");

    mainHeader?.classList.remove("hidden");
    mainContent?.classList.remove("hidden");

    document.body.style.overflow = "auto";

    const current = profileGuard();
    setTimeout(() => {
      if (!current()) return;
      window.dispatchEvent(new CustomEvent("app-ready", { detail: { user } }));
    }, 50);

    log("✅ Showing app UI for:", user?.email);
    markAuthReadyOnce();
  }

  function showProfileLoading(user) {
    log("👤 Loading profile for:", user?.email);
  }

  function hideProfileLoading() {
    // no-op
  }

  // -----------------------------
  // OAuth URL cleanup
  // -----------------------------
  // Immediate cleanup for ?code / ?error to break login loops (safe to do before session)
  function cleanOAuthUrlNow() {
    const url = new URL(window.location.href);
    const hasOAuthCode = url.searchParams.has("code");
    const hasOAuthError = url.searchParams.has("error");

    if (hasOAuthCode || hasOAuthError) {
      log("🧹 Immediately cleaning OAuth URL to break login loop…");
      window.history.replaceState({}, document.title, url.pathname);
      return true;
    }
    return false;
  }

  // Clean OAuth hash (access_token etc.) AFTER auth had a chance to parse it
  function cleanOAuthUrlSoon() {
    const url = new URL(window.location.href);
    const hasOAuthHash =
      !!url.hash &&
      (url.hash.includes("access_token") ||
        url.hash.includes("refresh_token") ||
        url.hash.includes("expires_in") ||
        url.hash.includes("token_type") ||
        url.hash.includes("error"));

    if (!hasOAuthHash) return;

    setTimeout(() => {
      log("🧹 Cleaning OAuth URL hash…");
      window.history.replaceState({}, document.title, url.pathname + url.search);
    }, 800);
  }

  // -----------------------------
  // Events
  // -----------------------------
  function emitProfileLoaded(user, profile) {
    window.dispatchEvent(
      new CustomEvent("profile-loaded", { detail: { user, profile } })
    );
  }

  function emitProfileNew(user, reason) {
    window.dispatchEvent(new CustomEvent("profile-new", { detail: { user, reason } }));
  }

  // -----------------------------
  // OAuth login
  // -----------------------------
  async function oauthLogin(provider) {
    log(`🔐 Starting OAuth login with ${provider}…`);

    if (!window.supabase) {
      err("❌ Supabase not available! Cannot login.");
      showNotification("System error. Please refresh and try again.", "error");
      showAuthError("System error. Please refresh and try again.");
      return;
    }

    clearAuthError();
    setHint("Opening provider…");

    // Stable redirect target — use the full path including any GitHub Pages
    // project-site prefix (e.g. /innovation-engine/) so OAuth returns to the
    // correct URL on both desktop and mobile Safari.
    const base = window.location.pathname.replace(/\/index\.html$/, '/').replace(/\/+$/, '');
    const redirectUrl = new URL(window.location.origin + base + '/index.html');
    try {
      if (sessionStorage.getItem('ie-origin-return') === 'clubhouse') redirectUrl.searchParams.set('ch_origin', 'clubhouse');
    } catch (_) { /* return affordance is optional when storage is unavailable */ }
    const redirectTo = redirectUrl.toString();

    const { error } = await window.supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo },
    });

    if (error) {
      err("❌ OAuth error:", error);
      setHint("Login failed. Try again.");
      showNotification("Login failed. Please try again.", "error");
      showAuthError(error.message || "OAuth login failed.");
    }
  }

  // -----------------------------
  // Logout
  // -----------------------------
  window.handleLogout = async function handleLogout() {
    log("👋 Logging out…");

    if (!window.supabase) {
      err("❌ Supabase not available!");
      return;
    }

    if (window.__CH_PORTAL_AUTH_HANDOFF__ && window.parent !== window) {
      revokePortalSession();
      resetAuthenticatedState();
      showLoginUI();
      window.parent.postMessage({
        channel: PORTAL_AUTH_CHANNEL,
        type: "SIGN_OUT_REQUEST",
        nonce: window.__CH_PORTAL_AUTH_NONCE__
      }, PORTAL_AUTH_ORIGIN);
    }

    const signOutOptions = window.__CH_PORTAL_AUTH_HANDOFF__ ? { scope: "local" } : undefined;
    const { error } = signOutOptions
      ? await window.supabase.auth.signOut(signOutOptions)
      : await window.supabase.auth.signOut();
    if (error) {
      err("❌ Logout error:", error);
      showNotification("Logout failed. Please try again.", "error");
      return;
    }

    bootUserId = null;
    profileLoadPromise = null;
    profileLoadInFlight = null;
    claimPromise = null;
    hasBootstrappedThisLoad = false;
    signedInBootstrapStarted = false;

    log("✅ Logged out successfully");
    window.dispatchEvent(new CustomEvent("user-logged-out"));
    showNotification("Logged out successfully", "success");
    showLoginUI();
  };

  // -----------------------------
  // Profile loader (single-flight)
  // -----------------------------
  function withTimeout(promise, timeoutMs, label = "Timeout") {
    return Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`${label} after ${Math.floor(timeoutMs / 1000)}s`)),
          timeoutMs
        )
      ),
    ]);
  }

  // The profile columns the website reads (assets/js/profile-columns.js):
  // never email -- the member's own email is user.email from the session.
  const OWN_COLUMNS = () => window.BuildspaceProfileColumns.own;

  // claim_community_profile_by_email links an unclaimed profile (one made
  // before accounts existed) that has the member's email to their account,
  // matching the email on the server. Started once per sign-in; the profile
  // load waits for its answer. The function returns the caller's
  // already-linked profile; otherwise it picks one unclaimed profile
  // (completed, then onboarded, then oldest) and links it, leaving any
  // others as they are. Members can't read email (see
  // docs/SECURITY_MEMBER_EMAIL_PRIVACY.md), so there is no client-side
  // lookup to fall back on: a failed claim fails the profile load, which
  // the dashboard retries (window.retrySignedInProfile), claim included.
  // An older deployed version could return a profile it hadn't linked, so
  // the profile load still checks the id is linked to this account.
  //   { id }      the profile the function returned (not yet verified)
  //   {}          nothing to claim
  //   { failed }  the claim failed
  function claimOlderProfile() {
    const current = profileGuard();
    if (claimPromise) return claimPromise;
    claimPromise = (async () => {
      try {
        log("🔗 [IDENTITY-CLAIM] Starting identity claim…");
        const { data: claimedId, error: claimError } = await window.supabase.rpc(
          "claim_community_profile_by_email"
        );
        if (!current()) return {};
        if (claimError) {
          const message = String(claimError.message || "");
          // "already linked" is expected for returning users — not a real error
          if (message.includes("already linked")) {
            log("ℹ️ [IDENTITY-CLAIM] User already has a linked profile — skipping claim.");
            return {};
          }
          warn("⚠️ [IDENTITY-CLAIM] Claim RPC error:", message || claimError);
          return { failed: true };
        }
        if (claimedId) {
          log("✅ [IDENTITY-CLAIM] Successfully claimed community profile:", claimedId);
          window.__claimedCommunityId = claimedId;
          return { id: claimedId };
        }
        log("ℹ️ [IDENTITY-CLAIM] No orphaned profile found for this email.");
        return {};
      } catch (claimEx) {
        warn("⚠️ [IDENTITY-CLAIM] Exception during claim:", claimEx);
        return { failed: true };
      }
    })();
    return claimPromise;
  }

  function notifyLinked() {
    const current = profileGuard();
    setTimeout(() => {
      if (!current()) return;
      if (typeof window.showNotification === "function") {
        window.showNotification("Welcome back! Your existing profile has been linked to your account.", "success");
      }
    }, 1000);
  }

  // A handoff can supersede any awaited query or queued callback, even
  // when the member signs back in with the same id.
  function profileGuard() {
    if (!window.__CH_PORTAL_AUTH_HANDOFF__) return () => true;
    const generation = authGeneration;
    return () => generation === authGeneration && !window.__CH_PORTAL_AUTH_PENDING__;
  }

  async function fetchUserProfile(user) {
    const current = profileGuard();
    const uid = user.id;
    const emailNorm = user.email ? user.email.toLowerCase().trim() : null;

    log(
      "🔍 [PROFILE-LINK] Starting profile resolution for uid:",
      uid,
      "email:",
      emailNorm
    );

    // ============================================================
    // STEP 1: Try to find profile by user_id (primary lookup)
    // ============================================================
    const { data: uidData, error: uidError } = await withTimeout(
      window.supabase.from("community").select(OWN_COLUMNS()).eq("user_id", uid).limit(1),
      15000,
      "Database query timeout"
    );

    if (!current()) return null;
    if (uidError) {
      err("❌ [PROFILE-LINK] Database error fetching profile by user_id:", uidError);
      throw uidError;
    }

    if (uidData && uidData.length > 0) {
      const profile = uidData[0];
      log("✅ [PROFILE-LINK] found-by-uid:", profile.id);
      return profile;
    }

    log("🔍 [PROFILE-LINK] No profile found by user_id, claiming an older profile");

    // ============================================================
    // STEP 2: Claim an older profile (made before accounts existed, so
    // user_id is NULL) that has this member's email. The claim function
    // matches the email on the server, so the website never reads members'
    // email addresses. If several share the email, it links one and leaves
    // the others as they are (they may have their own projects or
    // connections; cleaning them up is a separate, later task).
    // ============================================================
    if (!emailNorm) {
      log("⚠️ [PROFILE-LINK] No email available, cannot claim by email");
      return null;
    }

    const claim = await claimOlderProfile();
    if (claim.failed) {
      // Don't create a profile: the member may have an older one. The
      // dashboard retries the load (profile-new "error").
      throw new Error("Profile claim failed");
    }
    if (!current()) return null;
    if (!claim.id) {
      log("🔍 [PROFILE-LINK] No unclaimed profile found for this email");
      return null;
    }

    // Only a profile now linked to this account is theirs.
    const { data: claimedRows, error: claimedError } = await withTimeout(
      window.supabase.from("community").select(OWN_COLUMNS()).eq("id", claim.id).eq("user_id", uid).limit(1),
      15000,
      "Database query timeout"
    );
    if (!current()) return null;
    if (claimedError) {
      err("❌ [PROFILE-LINK] Error loading the claimed profile:", claimedError);
      throw claimedError;
    }
    if (!claimedRows || claimedRows.length === 0) {
      // Linked by another account first: claim again on the retry, which
      // finds another unclaimed profile or none.
      warn("⚠️ [PROFILE-LINK] The claimed profile", claim.id, "is not linked to this account");
      throw new Error("Claimed profile is not linked to this account");
    }
    log("✅ [PROFILE-LINK] linked-by-email: Successfully linked profile", claim.id, "to uid:", uid);
    notifyLinked();
    return claimedRows[0];
  }

  async function loadUserProfileOnce(user) {
    if (!window.supabase || !user?.id) return null;
    const current = profileGuard();
    if (!current()) return null;
    if (profileLoadPromise) return profileLoadPromise;

    const load = (async () => {
      showProfileLoading(user);
      try {
        let profile = await fetchUserProfile(user);

        // ============================================================
        // STEP 3: Create new profile if no match found
        // ============================================================
        if (!current()) return null;
        if (!profile) {
          log(
            "🆕 [PROFILE-LINK] created-new: No existing profile found, creating new profile for uid:",
            user.id
          );

          const newProfile = {
            user_id: user.id,
            email: user.email,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            onboarding_completed: false,
            profile_completed: false,
            is_hidden: false,
          };

          const { data: insertedProfile, error: insertError } = await window.supabase
            .from("community")
            .insert([newProfile])
            .select(OWN_COLUMNS())
            .single();

          if (!current()) return null;
          if (insertError) {
            err("❌ [PROFILE-LINK] Failed to create new profile:", insertError);
            setTimeout(() => current() && emitProfileNew(user, "create-failed"), 10);
            return null;
          }

          profile = insertedProfile;
          log("✅ [PROFILE-LINK] Successfully created new profile:", profile.id);
        }

        // Private avatar paths need a fresh signed URL for this session.
        // This is deliberately best-effort; the policy still fails closed.
        if (window.refreshProfilePhotoUrl) {
          await window.refreshProfilePhotoUrl(profile);
          if (!current()) return null;
        }

        // ============================================================
        // Enforce onboarding if needed
        // ============================================================
        const needsOnboarding = !profile.onboarding_completed || !profile.profile_completed || !profile.name;

        if (needsOnboarding) {
          log("⚠️ [PROFILE-LINK] onboarding-forced: Profile", profile.id, "requires onboarding");
          log("   - onboarding_completed:", profile.onboarding_completed);
          log("   - profile_completed:", profile.profile_completed);
          log("   - name:", !!profile.name);
          profile._needsOnboarding = true;
        }

        log("📋 [PROFILE-LINK] Profile resolution complete:", profile.id);
        window.currentUserProfile = profile;
        setTimeout(() => {
          if (!current()) return;
          if (window.__CH_PORTAL_AUTH_HANDOFF__) profilePublished = true;
          emitProfileLoaded(user, profile);
        }, 10);
        return profile;
      } catch (e) {
        err("❌ [PROFILE-LINK] Exception loading profile:", e);
        setTimeout(() => current() && emitProfileNew(user, "error"), 10);
        return null;
      } finally {
        hideProfileLoading();
      }
    })();
    profileLoadPromise = load;
    profileLoadInFlight = load;
    load.then(() => {
      if (profileLoadInFlight === load) profileLoadInFlight = null;
    });

    return profileLoadPromise;
  }

  // The signed-in member's profile through sign-in's own path -- by account,
  // then claiming an older profile, and creating one only when there's
  // nothing to claim -- for modules that got profile-new. A load still in
  // progress (profile-new "timeout") is waited for, not restarted; one that
  // finished without a profile is run again, claim included. The result is
  // announced as usual (profile-loaded, or profile-new again).
  function retrySignedInProfile() {
    const user = window.currentAuthUser;
    if (!user?.id) return Promise.resolve(null);
    if (profileLoadInFlight) return profileLoadInFlight;
    if (window.currentUserProfile?.user_id === user.id) return Promise.resolve(window.currentUserProfile);
    profileLoadPromise = null;
    claimPromise = null;
    return loadUserProfileOnce(user);
  }
  window.retrySignedInProfile = retrySignedInProfile;

  // -----------------------------
  // Boot logic (dedupe auth events + ensure synapse loads)
  // -----------------------------
  function resetAuthenticatedState() {
    profilePublished = false;
    authGeneration++;
    sessionValidation = null;
    bootUserId = null;
    profileLoadPromise = null;
    profileLoadInFlight = null;
    claimPromise = null;
    hasBootstrappedThisLoad = false;
    signedInBootstrapStarted = false;
    window.currentAuthUser = null;
    window.currentUserProfile = null;
    window.__claimedCommunityId = null;
    window.dispatchEvent(new CustomEvent("user-logged-out"));
  }

  // Run outside onAuthStateChange: Supabase calls can acquire the auth lock.
  // Do not release authenticated modules until the server accepts the session.
  async function bootstrapForSession(session, sourceEvent) {
    if (!session?.user || bootUserId === session.user.id) return;
    if (sessionValidation) return sessionValidation;
    const generation = authGeneration;
    sessionValidation = (async () => {
      try {
        await withTimeout((async () => {
          let result = await window.supabase.auth.getUser();
          if (generation !== authGeneration) return;
          if (result.error?.status === 401 || /jwt expired/i.test(result.error?.message || "")) {
            const refreshed = await window.supabase.auth.refreshSession();
            if (generation !== authGeneration) return;
            if (refreshed.error) throw refreshed.error;
            if (!refreshed.data?.session) throw new Error("Session expired");
            result = await window.supabase.auth.getUser();
          }
          if (result.error) throw result.error;
          if (!result.data?.user) throw new Error("No authenticated user");
          if (generation !== authGeneration) return;
          if (BUILDSPACE_EMBEDDED_IN_PORTAL && result.data.user.id !== session.user.id) {
            throw new Error("Portal account changed during validation");
          }
          await bootstrapForUser(result.data.user, sourceEvent);
        })(), 10000, "Session validation timeout");
      } catch (e) {
        if (generation !== authGeneration) return;
        warn("Session validation failed:", e.message);
        resetAuthenticatedState();
        showLoginUI();
        showAuthError("Your session could not be restored. Please sign in again.");
      } finally {
        if (generation === authGeneration) sessionValidation = null;
      }
    })();
    return sessionValidation;
  }

  async function bootstrapForUser(user, sourceEvent = "unknown") {
    if (!user?.id) return;

    if (bootUserId === user.id) {
      log(`🟡 Ignoring duplicate auth bootstrap (${sourceEvent}) for:`, user.email);
      return;
    }

    // Mark immediately — before any async work — so timeout paths can check this
    signedInBootstrapStarted = true;
    bootUserId = user.id;
    log(`🟢 Bootstrapping app for user (${sourceEvent}):`, user.email);

    cancelSessionTimer();
    cleanOAuthUrlSoon();

    // Set global user and emit authenticated-user event for other modules
    const current = profileGuard();
    window.currentAuthUser = user;
    window.dispatchEvent(new CustomEvent("authenticated-user", { detail: { user } }));

    if (!current()) return;
    showAppUI(user);

    // ============================================================
    // IDENTITY CLAIM: started now, in the background; the profile load
    // (below) waits for its answer -- never blocks the auth path
    // ============================================================
    claimOlderProfile();

    setTimeout(async () => {
      if (!current()) return;
      try {
        await withTimeout(loadUserProfileOnce(user), 10000, "Profile load timeout");
      } catch (e) {
        err("❌ Profile loading failed:", e);
        setTimeout(() => current() && emitProfileNew(user, "timeout"), 10);
      } finally {
        setTimeout(() => {
          // Unified network handles visualization init via profile-loaded event
        }, 500);
      }
    }, 100);
  }

  // -----------------------------
  // Core init
  // -----------------------------
  async function waitForSupabase(maxMs = 3000) {
    const start = Date.now();
    while (!window.supabase) {
      if (Date.now() - start > maxMs) return false;
      await sleep(50);
    }
    return true;
  }

  // session-guard.js: the server ended this tab's session (signed out
  // everywhere, or in another tab). SIGNED_OUT has already shown sign-in.
  window.addEventListener("ie-session-ended", () => {
    showAuthError("You were signed out. Please sign in again.");
  });

  function attachAuthSubscriptionOnce() {
    if (authSubAttached) return;
    if (!window.supabase?.auth?.onAuthStateChange) return;

    authSubAttached = true;
    log("📡 Setting up onAuthStateChange listener...");

    const { data: sub } = window.supabase.auth.onAuthStateChange((event, session) => {
      log(
        "⚡ Auth event received:",
        event,
        session?.user ? `user: ${session.user.email}` : "no user"
      );

      // INITIAL_SESSION with no user means user is logged out
      if (event === "INITIAL_SESSION" && !session?.user) {
        log("🟡 INITIAL_SESSION received - no active session");
        cancelSessionTimer();
        if (window.__CH_PORTAL_AUTH_HANDOFF__ && window.__CH_PORTAL_AUTH_PENDING__) {
          setHint("Verifying your CharlestonHacks member sign-in…");
          markAuthReadyOnce();
          return;
        }
        showLoginUI();
        markAuthReadyOnce();
        return;
      }

      if ((event === "INITIAL_SESSION" || event === "SIGNED_IN") && session?.user) {
        // Stored sessions and cross-tab events never authorize an embedded bootstrap.
        if (BUILDSPACE_EMBEDDED_IN_PORTAL) return;
        log("🛡️ [AUTH-GUARD] SIGNED_IN guard activated — authenticated bootstrap starting for:", session.user.email);
        cancelSessionTimer();
        const generation = authGeneration;
        setTimeout(() => {
          if (generation === authGeneration) bootstrapForSession(session, event);
        }, 0);
        return;
      }

      if (event === "SIGNED_OUT") {
        if (BUILDSPACE_EMBEDDED_IN_PORTAL && !clearingPortalSession) {
          revokePortalSession();
        }
        cancelSessionTimer();
        log("🟡 User signed out");
        resetAuthenticatedState();
        showLoginUI();
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        log("🔄 Token refreshed");
      }
    });

    authUnsub = sub?.subscription?.unsubscribe ? () => sub.subscription.unsubscribe() : null;
    window.__CH_IE_AUTH_UNSUB__ = authUnsub;
    log("✅ onAuthStateChange listener attached");
  }

  function revokePortalSession() {
    portalRequest++;
    portalSignedOut = true;
    window.__CH_PORTAL_AUTH_PENDING__ = true;
  }

  async function clearPortalStorage() {
    // Our own local SIGNED_OUT must not cancel a more recent queued SESSION.
    clearingPortalSession = true;
    try {
      await window.supabase.auth.signOut({ scope: "local" });
    } catch (_) {
      // The revoked interface stays closed even if local cleanup fails.
    } finally {
      clearingPortalSession = false;
    }
  }

  function installPortalAuthBridge() {
    if (!window.__CH_PORTAL_AUTH_HANDOFF__ || !window.supabase || window.__CH_PORTAL_AUTH_NONCE__) return;

    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const nonce = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    window.__CH_PORTAL_AUTH_NONCE__ = nonce;

    // Serialize writes to Supabase storage. A newer message invalidates even
    // a validation already in progress before its own write can begin.
    let writes = Promise.resolve();
    window.addEventListener("message", (event) => {
      if (event.origin !== PORTAL_AUTH_ORIGIN || event.source !== window.parent) return;
      const message = event.data;
      if (!message || message.channel !== PORTAL_AUTH_CHANNEL || message.nonce !== nonce) return;
      if (message.type !== "SESSION" && message.type !== "AUTH_REQUIRED") return;
      const request = ++portalRequest;
      portalSignedOut = false;
      window.__CH_PORTAL_AUTH_PENDING__ = true;
      authGeneration++;
      sessionValidation = null;
      if (bootUserId) {
        mainHeader?.classList.add("hidden");
        mainContent?.classList.add("hidden");
        // Only a fully published profile can survive a same-member refresh.
        if (!profilePublished || message.type === "AUTH_REQUIRED") resetAuthenticatedState();
      }
      writes = writes.then(async () => {
        if (request !== portalRequest) return;
        if (message.type === "SESSION") {
          try {
            const tokens = message.tokens;
            if (typeof tokens?.access_token !== "string" || !tokens.access_token ||
                typeof tokens.refresh_token !== "string" || !tokens.refresh_token) {
              throw new Error("Missing portal tokens");
            }
            const { data, error } = await window.supabase.auth.setSession(tokens);
            if (request !== portalRequest) {
              // A late write can recreate storage after sign-out. Clean it
              // before allowing another queued session to write.
              if (portalSignedOut) await clearPortalStorage();
              return;
            }
            if (error || !data?.session?.user?.id) throw error || new Error("Missing portal session");
            await window.supabase.auth.stopAutoRefresh();
            if (request !== portalRequest) return;
            const session = data.session;
            if (bootUserId && bootUserId !== session.user.id) resetAuthenticatedState();
            window.__CH_PORTAL_AUTH_PENDING__ = false;
            cancelSessionTimer();
            if (bootUserId === session.user.id) {
              mainHeader?.classList.remove("hidden");
              mainContent?.classList.remove("hidden");
              return;
            }
            log("🛡️ Portal bootstrap starting for:", session.user.email);
            void bootstrapForSession(session, "SIGNED_IN");
            return;
          } catch (error) {
            if (request !== portalRequest) return;
            err("Innovation Engine member session could not be restored:", error);
          }
        }
        resetAuthenticatedState();
        showLoginUI();
        await clearPortalStorage();
        if (request !== portalRequest) return;
        if (message.type === "SESSION") {
          showAuthError("Your member session could not be restored. Return to the portal and sign in again.");
        }
      });
    });

    window.parent.postMessage({
      channel: PORTAL_AUTH_CHANNEL,
      type: "REQUEST",
      nonce
    }, PORTAL_AUTH_ORIGIN);
  }

  async function initLoginSystem() {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      log("🚀 Initializing login system (OAuth)…");
      setHint("Checking session…");
      clearAuthError();

      const ok = await waitForSupabase(3000);
      if (!ok) {
        err("❌ CRITICAL: window.supabase is not available!");
        showLoginUI();
        return;
      }

      // Handle OAuth callback (code exchange) if present
      const url = new URL(window.location.href);
      const code = url.searchParams.get("code");
      if (code) {
        log("🔄 OAuth callback detected, exchanging code for session...");
        try {
          await window.supabase.auth.exchangeCodeForSession(code);
          log("✅ Code exchanged successfully");
          cleanOAuthUrlNow();
          setTimeout(() => window.location.reload(), 100);
          return;
        } catch (e) {
          err("❌ Failed to exchange code:", e);
          cleanOAuthUrlNow();
          // Continue to show login UI if session isn't present
        }
      }

      // Clean any OAuth error params
      if (url.searchParams.has("error")) {
        cleanOAuthUrlNow();
      }

      if (!loginDOMReady) {
        try {
          setupLoginDOM();
        } catch (_) {}
      }

      // Subscribe to auth changes for future events
      attachAuthSubscriptionOnce();
      installPortalAuthBridge();
      if (BUILDSPACE_EMBEDDED_IN_PORTAL) return;

      // Give Supabase a moment to finish any internal initialization
      await sleep(100);

      // Manual session check once (avoid unreliable INITIAL_SESSION in some environments)
      try {
        log("🔍 Checking initial session state...");
        const { data, error } = await Promise.race([
          window.supabase.auth.getSession(),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Session check timeout")), 3000)),
        ]);

        if (hasBootstrappedThisLoad || signedInBootstrapStarted) {
          log("✅ App already bootstrapped via auth event — session check result ignored");
          return;
        }

        if (error) throw error;

        const session = data?.session;
        if (session?.user) {
          log("🟢 Already logged in as:", session.user.email);
          await bootstrapForSession(session, "getSession");
        } else {
          log("🟡 No active session");
          if (window.__CH_PORTAL_AUTH_HANDOFF__ && window.__CH_PORTAL_AUTH_PENDING__) {
            setHint("Verifying your CharlestonHacks member sign-in…");
            return;
          }
          showLoginUI();
        }
      } catch (e) {
        err("❌ Session check failed:", e);
        if (hasBootstrappedThisLoad || signedInBootstrapStarted || sessionValidation) {
          log("🛡️ [AUTH-GUARD] Session check timeout ignored — authenticated bootstrap already started");
        } else if (!(window.__CH_PORTAL_AUTH_HANDOFF__ && window.__CH_PORTAL_AUTH_PENDING__)) {
          showLoginUI();
        }
      }
    })();

    return initPromise;
  }

  // Suppress noisy AbortError unhandled rejections
  window.addEventListener("unhandledrejection", (event) => {
    const r = event.reason;
    if (isAbortError(r)) {
      console.warn("⚠️ Suppressed AbortError promise rejection:", r?.message || r);
      event.preventDefault();
    }
  });

  // Diagnostic helpers (non-destructive)
  window.testAuthSystem = async function () {
    console.log("🔍 Testing auth system...");

    try {
      console.log("1. Supabase client:", !!window.supabase);
      console.log("2. Auth client:", !!window.supabase?.auth);

      const { data: userData, error: userError } = await window.supabase.auth.getUser();
      console.log(
        "3. Current user:",
        userData?.user ? `${userData.user.email} (${userData.user.id})` : "None"
      );
      console.log("4. getUser error:", userError?.message || "None");

      const { data: sessData, error: sessError } = await window.supabase.auth.getSession();
      console.log("5. Current session:", sessData?.session ? "Active" : "None");
      console.log("6. getSession error:", sessError?.message || "None");

      const authKeys = Object.keys(localStorage).filter(
        (k) => k.includes("supabase") || k.includes("sb-") || k.includes("auth")
      );
      console.log("7. Auth localStorage keys:", authKeys);
      console.log("8. __authReady:", window.__authReady);
    } catch (error) {
      console.error("❌ Auth test failed:", error);
    }
  };

  // Export to window (legacy callers)
  window.setupLoginDOM = setupLoginDOM;
  window.initLoginSystem = initLoginSystem;

  // Optional autostart flag
  const autostart = !!window.__CH_IE_AUTH_AUTOBOOT__;

  const boot = async () => {
    const run = () => {
      setupLoginDOM();
      initLoginSystem();
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run, { once: true });
    } else {
      run();
    }
  };

  if (autostart) boot();

  log("✅ auth.js loaded (v5) — awaiting main.js to boot");
})();
