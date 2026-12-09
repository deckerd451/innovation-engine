// ======================================================================
// CharlestonHacks Innovation Engine — SUPABASE CLIENT (CYNQ Enhanced)
// Fully aligned with:
//   ✓ community table (user_id PK, unique email)
//   ✓ cynq_cards table for Human-Centered Design workflows
//   ✓ RLS: auth.uid() = user_id
//   ✓ Profile System FINAL
//   ✓ Storage: hacksbucket
//   ✓ FIXED: Never overwrites existing user data!
// ======================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { guardFetch, createSessionCheck } from "./session-guard.js";

// ======================================================================
// 1. CREATE SUPABASE CLIENT (Singleton pattern to prevent multiple instances)
// ======================================================================
// Check if client already exists on window to prevent multiple GoTrueClient instances
let supabaseInstance;

if (window.supabase) {
  // Reuse existing client if module is imported multiple times
  supabaseInstance = window.supabase;
  console.log("♻️ Reusing existing Supabase client");
} else {
  // Create new client only if one doesn't exist
  try {
    supabaseInstance = createClient(
      "https://mqbsjlgnsirqsmfnreqd.supabase.co",
      "sb_publishable_hKGoZiLtCe6BxgQjG23h2Q_hbGC-At3",
      {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false, // Disable - auth.js handles URL parsing to avoid lock
          storage: window.localStorage, // Explicit localStorage usage
          storageKey: 'supabase.auth.token', // Consistent storage key
          flowType: 'pkce', // Use PKCE flow for better security
          debug: false, // Disable debug to reduce noise
        },
        realtime: {
          params: {
            eventsPerSecond: 10 // Limit events to prevent overwhelming the connection
          },
          timeout: 10000, // 10 second timeout for connection attempts
          heartbeatIntervalMs: 30000, // Send heartbeat every 30 seconds
          reconnectAfterMs: (tries) => {
            // Exponential backoff: 1s, 2s, 4s, 8s, max 30s
            return Math.min(1000 * Math.pow(2, tries), 30000);
          }
        },
        global: {
          headers: {
            'X-Client-Info': 'charlestonhacks-dashboard'
          },
          // A 401 from the data API can mean the session was ended elsewhere.
          fetch: guardFetch((...args) => fetch(...args), createSessionCheck(() => supabaseInstance, {
            onEnded: () => window.dispatchEvent(new CustomEvent("ie-session-ended"))
          }))
        }
      }
    );
    window.supabase = supabaseInstance;
    console.log("✅ Supabase client initialized");
    console.log("ℹ️ WebSocket errors are expected and handled gracefully - system uses polling fallback");
    
    // ✅ SUPABASE OPTIMIZATION: Initialize bootstrap session and realtime manager.
    // Each module logs its own ready message; no extra log needed here.
    if (window.bootstrapSession) {
      window.bootstrapSession.initialize(supabaseInstance);
    }
    if (window.realtimeManager) {
      window.realtimeManager.initialize(supabaseInstance);
    }
  } catch (error) {
    console.error("❌ Failed to initialize Supabase client:", error);
    throw error;
  }
}

export const supabase = supabaseInstance;
export const supabaseClient = supabaseInstance;
// ======================================================================
// 2. OAUTH PROVIDERS
// ======================================================================
// NOTE: auth.js's oauthLogin() is the actual OAuth entry point used by the
// app. These two exports are unused by the current UI, but are fixed here
// too so no obsolete redirect target survives if something starts calling
// them. Compute the redirect dynamically (like auth.js does) instead of
// hardcoding the old deckerd451.github.io/innovation-engine/ project-pages
// URL — the site is now served from a custom domain root (see CNAME) and
// that hardcoded host+path 404s.
function _oauthRedirectTo() {
  const base = window.location.pathname.replace(/\/index\.html$/, '/').replace(/\/+$/, '');
  return window.location.origin + base + '/index.html';
}

export async function signInWithGitHub() {
  return await supabase.auth.signInWithOAuth({
    provider: "github",
    options: {
      redirectTo: _oauthRedirectTo(),
    },
  });
}

export async function signInWithGoogle() {
  return await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: _oauthRedirectTo(),
    },
  });
}

// ======================================================================
// 3. ENSURE COMMUNITY USER EXISTS (MIGRATED TO USE BOOTSTRAP SESSION)
// ======================================================================
export async function ensureCommunityUser() {
  // ✅ SUPABASE OPTIMIZATION: Use bootstrap session if available
  if (window.bootstrapSession?.isInitialized) {
    console.log('✅ Using bootstrapSession.getCommunityUser()');
    const communityUser = await window.bootstrapSession.getCommunityUser();
    if (communityUser) {
      console.log(`✅ Community user loaded via bootstrap: ${communityUser.id}`);
      return communityUser;
    }
    // If bootstrap returns null, fall through to legacy logic
  }

  // LEGACY FALLBACK (will be removed after full migration)
  console.warn('⚠️ Using legacy ensureCommunityUser (should migrate to bootstrap)');
  
  // Use the global user set by auth.js to avoid calling getSession()
  const user = window.currentAuthUser;

  if (!user) {
    console.warn("⚠️ No logged-in user for community sync");
    return;
  }

  // --- STEP 1: CHECK IF PROFILE ALREADY EXISTS (by user_id) ---
  const { data: existingProfile, error: fetchError } = await supabase
    .from("community")
    .select("id, user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    console.error("❌ Error checking for existing profile:", fetchError);
    return;
  }

  // --- STEP 2: IF PROFILE EXISTS, DO NOTHING (PRESERVE USER DATA!) ---
  if (existingProfile) {
    console.log(
      `✅ Profile already exists for: ${user.email} (id: ${existingProfile.id})`
    );
    return;
  }

  // --- STEP 2.5: CLAIM A MIGRATED PROFILE (matched by email on the server) ---
  // This handles users from the old app who are logging in for the first
  // time; claim_community_profile_by_email links an unclaimed profile with
  // their email, without the website reading anyone's email. It returns the
  // profile it picked even if another account linked it first, so check the
  // profile is now this account's.
  const { data: claimedId, error: claimError } = await supabase.rpc(
    "claim_community_profile_by_email"
  );

  if (!claimError && claimedId) {
    const { data: claimed } = await supabase
      .from("community")
      .select("id")
      .eq("id", claimedId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (claimed) {
      console.log(`✅ Successfully reclaimed profile ${claimedId} for ${user.email}`);
      return;
    }
    console.warn(`⚠️ Claimed profile ${claimedId} is not linked to this account`);
  }

  // --- STEP 3: ONLY INSERT IF NEW USER ---
  console.log(`🆕 Creating new profile for: ${user.email}`);
  
  const payload = {
    user_id: user.id,
    email: user.email,
    name: user.email?.split("@")[0] || "New User",
    skills: "",
    interests: [],
    availability: "Available",
    bio: "",
    image_url: null,
    profile_completed: false,
  };

  const { data, error } = await supabase
    .from("community")
    .insert(payload)
    .select("id")
    .single();

  if (error) {
    console.error("❌ Failed to create community profile:", error);
    return;
  }

  console.log(
    `✅ New profile created for: ${user.email} → id: ${data.id}`
  );
}

// ======================================================================
// 4. CYNQ WORKFLOW HELPER FUNCTIONS
// ======================================================================

/**
 * Fetch all CYNQ cards for the current user
 */
export async function getCYNQCards() {
  const user = window.currentAuthUser;

  if (!user) {
    throw new Error("User not authenticated");
  }

  const { data, error } = await supabase
    .from("cynq_cards")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

/**
 * Create a new CYNQ card
 */
export async function createCYNQCard(cardData) {
  const user = window.currentAuthUser;

  if (!user) {
    throw new Error("User not authenticated");
  }

  const { data, error } = await supabase
    .from("cynq_cards")
    .insert({
      ...cardData,
      user_id: user.id,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Update an existing CYNQ card
 */
export async function updateCYNQCard(cardId, updates) {
  const { data, error } = await supabase
    .from("cynq_cards")
    .update(updates)
    .eq("id", cardId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Delete a CYNQ card
 */
export async function deleteCYNQCard(cardId) {
  const { error } = await supabase
    .from("cynq_cards")
    .delete()
    .eq("id", cardId);

  if (error) throw error;
  return true;
}

/**
 * Get CYNQ cards by stage
 */
export async function getCYNQCardsByStage(stage) {
  const user = window.currentAuthUser;

  if (!user) {
    throw new Error("User not authenticated");
  }

  const { data, error } = await supabase
    .from("cynq_cards")
    .select("*")
    .eq("user_id", user.id)
    .eq("stage", stage)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

/**
 * Get card count by stage for current user
 */
export async function getCYNQCardCounts() {
  const cards = await getCYNQCards();
  
  const counts = {
    empathize: 0,
    define: 0,
    ideate: 0,
    prototype: 0,
    test: 0,
  };

  cards.forEach(card => {
    if (counts.hasOwnProperty(card.stage)) {
      counts[card.stage]++;
    }
  });

  return counts;
}

/**
 * Move card to different stage
 */
export async function moveCYNQCard(cardId, newStage) {
  return await updateCYNQCard(cardId, { stage: newStage });
}

// ======================================================================
// 5. AUTH STATE LISTENER
// ======================================================================
// NOTE: Auth state changes are handled by auth.js to avoid duplicate
// listeners and lock contention. The ensureCommunityUser() function
// is called from profile.js after successful authentication.

// ======================================================================
// 6. UTILITY FUNCTIONS
// ======================================================================

/**
 * Check if user is authenticated
 */
export async function isAuthenticated() {
  return !!window.currentAuthUser;
}

/**
 * Get current user
 */
export async function getCurrentUser() {
  return window.currentAuthUser || null;
}

/**
 * Get user profile from community table
 */
export async function getUserProfile() {
  const user = window.currentAuthUser;
  if (!user) return null;

  const { data, error } = await supabase
    .from("community")
    .select(window.BuildspaceProfileColumns.own)
    .eq("user_id", user.id)
    .single();

  if (error) {
    console.error("Error fetching user profile:", error);
    return null;
  }

  return data;
}

// ======================================================================
// 7. EXPORT ALL FUNCTIONS
// ======================================================================
export default {
  supabase,
  signInWithGitHub,
  signInWithGoogle,
  ensureCommunityUser,
  getCYNQCards,
  createCYNQCard,
  updateCYNQCard,
  deleteCYNQCard,
  getCYNQCardsByStage,
  getCYNQCardCounts,
  moveCYNQCard,
  isAuthenticated,
  getCurrentUser,
  getUserProfile,
};
