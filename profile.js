// ================================================================
// CharlestonHacks Innovation Engine — PROFILE / HEADER CONTROLLER (ROOT)
// File: /profile.js
// Version: v4-avatar-avatars-folder-20260220
// ================================================================
// Responsibilities:
// - Header user display (name/initials/avatar)
// - Profile modal view + editor
// - Save profile to community table
// - Avatar upload: pick -> resize/crop -> compress -> private Supabase Storage
//
// Depends on:
// - window.supabase from /assets/js/supabaseClient.js
// - auth.js emitting: app-ready, profile-loaded, profile-new, user-logged-out
// ================================================================

/* global window, document */

(() => {
  "use strict";

  // ================================================================
  // Namespace + guard
  // ================================================================
  window.CHProfile = window.CHProfile || {};
  const VERSION = "v4-avatar-avatars-folder-20260220";
  window.CHProfile.version = VERSION;

  const GUARD = "__CH_IE_PROFILE_V4__";
  if (window[GUARD]) return;
  window[GUARD] = true;

  console.log(`[PROFILE] loaded profile.js ${VERSION}`);

  // ================================================================
  // Config
  // ================================================================
  const STYLE_ID = "ch-profile-styles-v4";
  const AVATAR_BUCKET = "hacksbucket";

  // We STANDARDIZE to: avatars/<uid>/avatar.jpg
  function avatarObjectPath(userId) {
    return `avatars/${userId}/avatar.jpg`;
  }

  const AVATAR_MAX_DIM = 512;
  const AVATAR_MAX_BYTES = 450 * 1024; // 450KB target
  const AVATAR_JPEG_QUALITY_START = 0.82;
  const AVATAR_JPEG_QUALITY_MIN = 0.6;

  const $ = (id) => document.getElementById(id);

  // Header elements
  const elUserName = () => $("user-name-header");
  const elInitials = () => $("user-initials-header");
  const elAvatar = () => $("user-avatar-header");
  const elUserMenu = () => $("user-menu");
  const btnEditProfile = () => $("btn-profile");

  // Modals
  const profileModal = () => $("profile-modal");
  const profileModalContent = () => $("modal-profile-content");

  // State
  const state = {
    user: null,
    profile: null,
  };

  // ================================================================
  // Utilities
  // ================================================================
  function ensureSupabase() {
    if (!window.supabase) throw new Error("Supabase not ready (window.supabase missing).");
    return window.supabase;
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function initialsFromName(nameOrEmail) {
    const s = (nameOrEmail || "").trim();
    if (!s) return "?";
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // cacheBust removed — stable URLs enable browser/CDN caching and reduce
  // Supabase Storage egress.  After an avatar upload the page reloads or the
  // image_url column already points to a new path, so cache-busting is unnecessary.

  function openModal(modalEl) {
    if (!modalEl) return;
    ensureStyles();
    modalEl.classList.add("active");
  }

  function closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.classList.remove("active");
  }

  // The profile is the You destination (app-nav.js). Leaving You hides it
  // and keeps it as it was, including an unsaved Edit Profile; sign-out
  // clears it.
  window.hideProfileModal = function hideProfileModal() {
    closeModal(profileModal());
  };

  // The close button (desktop) and older callers: leave You for the page it
  // was opened from.
  window.closeProfileModal = function closeProfileModal() {
    if (window.AppNav?.exit) window.AppNav.exit("you");
    else window.hideProfileModal();
  };

  const editorOpen = () => !!profileModalContent()?.querySelector("#edit-profile-form");

  function setHeaderAvatar(url, nameForAlt) {
    const host = elAvatar();
    if (!host) return;

    const finalUrl = url || "";

    if (host.tagName && host.tagName.toLowerCase() === "img") {
      if (finalUrl) {
        host.src = finalUrl;
        host.alt = nameForAlt || "Profile photo";
      } else {
        host.removeAttribute("src");
        host.alt = nameForAlt || "Profile";
      }
      return;
    }

    let img = host.querySelector("img[data-ch-avatar='1']");
    if (!finalUrl) {
      if (img) img.remove();
      return;
    }

    if (!img) {
      img = document.createElement("img");
      img.dataset.chAvatar = "1";
      img.style.width = "32px";
      img.style.height = "32px";
      img.style.borderRadius = "999px";
      img.style.objectFit = "cover";
      img.style.border = "2px solid rgba(0,224,255,0.7)";
      img.style.display = "block";
      host.appendChild(img);
    }

    img.src = finalUrl;
    img.alt = nameForAlt || "Profile photo";
  }

  function setHeaderUser(user, profile) {
    const name =
      profile?.name ||
      user?.user_metadata?.full_name ||
      user?.email ||
      "User";

    if (elUserName()) elUserName().textContent = name;
    if (elInitials()) elInitials().textContent = initialsFromName(name);

    setHeaderAvatar(profile?.image_url || "", name);

    if (elAvatar()) elAvatar().title = name;
  }

  function toast(message) {
    const t = document.createElement("div");
    t.className = "ch-toast";
    t.innerHTML = `<i class="fas fa-check-circle"></i> <span>${escapeHtml(message)}</span>`;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  function toastError(message) {
    const t = document.createElement("div");
    t.className = "ch-toast ch-toast-error";
    t.innerHTML = `<i class="fas fa-exclamation-circle"></i> <span>${escapeHtml(message)}</span>`;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function setUploaderStatus(text, kind) {
    const el = $("avatar-upload-status");
    if (!el) return;
    if (!text) {
      el.textContent = "";
      return;
    }
    if (kind === "ok") el.innerHTML = `<span class="ok">${escapeHtml(text)}</span>`;
    else if (kind === "bad") el.innerHTML = `<span class="bad">${escapeHtml(text)}</span>`;
    else el.textContent = text;
  }


  function shouldCollapseHeader() {
    return window.innerHeight && window.innerHeight <= 680;
  }

  // ================================================================
  // Styles
  // ================================================================
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      /* The profile modal has one scroll owner.  The old 35vh cap left the
         authoring form behind a second nested scroller and sticky footer. */
      #profile-modal .modal-content { box-sizing:border-box !important; display:flex; flex-direction:column; width:min(900px,calc(100vw - 48px)) !important; height:min(92dvh,900px) !important; max-height:calc(100dvh - 32px) !important; min-height:0; overflow:hidden !important; }
      #profile-modal #modal-profile-content { display:flex; flex:1 1 auto; flex-direction:column; min-height:0; min-width:0; overflow:hidden; }
      .ch-profile-layout { display:flex; flex:1 1 auto; flex-direction:column; height:100%; min-height:0; overflow:hidden; }
      .ch-profile-top { flex:1 1 0%; min-height:0; padding:1rem; overflow-y:auto !important; max-height:none !important; scrollbar-gutter:stable; overscroll-behavior:contain; }
      .ch-profile-layout.is-collapsed .ch-profile-bio, .ch-profile-layout.is-collapsed .ch-profile-cards { display:none!important; }
      @media (max-height:680px){ .ch-profile-top{padding:.85rem;} .ch-profile-bio,.ch-profile-cards{display:none;} }
      @media (max-height:560px){ .ch-profile-top{padding:.75rem;} }

      .ch-profile-header{display:flex;align-items:center;gap:1rem;margin-bottom:1.1rem;}
      /* Close: a 44px target in the window's top corner, above the content
         and clear of the header row below it. */
      #profile-modal .modal-close{position:absolute !important;top:8px !important;right:8px !important;z-index:2;min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;}
      .ch-profile-avatar{width:72px;height:72px;border-radius:999px;object-fit:cover;border:3px solid #00e0ff;flex:0 0 auto;}
      .ch-profile-avatar-placeholder{width:72px;height:72px;border-radius:999px;background:rgba(0,224,255,.1);border:3px dashed rgba(0,224,255,.3);display:flex;align-items:center;justify-content:center;flex:0 0 auto;}
      .ch-profile-avatar-initials{font-size:1.25rem;color:#00e0ff;font-weight:800;letter-spacing:.02em;}
      .ch-profile-header-text{flex:1;min-width:0;}
      .ch-profile-name{margin:0;color:#00e0ff;font-size:1.35rem;line-height:1.15;word-break:break-word;}
      .ch-profile-email{margin-top:.25rem;color:#aaa;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .ch-profile-availability{margin-top:.35rem;color:#fff;font-size:.9rem;opacity:.88;display:inline-flex;align-items:center;gap:.45rem;flex-wrap:wrap;}
      .ch-profile-availability-dot{width:9px;height:9px;border-radius:999px;background:#00ff88;display:inline-block;box-shadow:0 0 0 3px rgba(0,255,136,.12);}
      .ch-profile-bio{margin-bottom:1rem;color:#ddd;line-height:1.55;white-space:pre-wrap;}
      .ch-profile-cards{display:grid;gap:.75rem;margin-bottom:.5rem;}
      .ch-profile-card{background:rgba(0,224,255,.05);border:1px solid rgba(0,224,255,.2);border-radius:12px;padding:.9rem;}
      .ch-profile-card-label{color:#00e0ff;font-weight:800;font-size:.85rem;text-transform:uppercase;margin-bottom:.35rem;letter-spacing:.08em;}
      .ch-profile-card-value{color:#ddd;word-break:break-word;}

      /* Your Network: Network's place in You. */
      .ch-your-network{display:flex;flex-direction:column;gap:.5rem;margin-bottom:1rem;}
      .ch-your-network-open{display:flex;align-items:center;gap:.8rem;width:100%;min-height:60px;padding:.8rem .9rem;border-radius:12px;border:1px solid rgba(0,224,255,.45);background:linear-gradient(145deg,rgba(0,224,255,.14),rgba(0,224,255,.04));color:#fff;font:inherit;text-align:left;cursor:pointer;}
      .ch-your-network-open:hover,.ch-your-network-open:focus-visible{border-color:#00e0ff;outline:none;}
      .ch-your-network-icon{color:#00e0ff;font-size:1.2rem;flex:0 0 auto;}
      .ch-your-network-text{display:flex;flex-direction:column;gap:.15rem;flex:1;min-width:0;}
      .ch-your-network-text strong{font-size:1rem;}
      .ch-your-network-text span{color:#aaa;font-size:.8rem;}
      .ch-your-network-map{align-self:flex-start;display:inline-flex;align-items:center;gap:.4rem;min-height:44px;padding:.45rem .8rem;border-radius:999px;border:1px solid rgba(0,224,255,.32);background:rgba(0,224,255,.08);color:#8beeff;font:inherit;font-size:.82rem;font-weight:700;cursor:pointer;}
      .ch-your-network-map:hover,.ch-your-network-map:focus-visible{border-color:#00e0ff;color:#fff;outline:none;}

      .ch-network-experiences-card{margin-top:.6rem;padding:.8rem .9rem;border-radius:12px;background:rgba(0,224,255,.05);border:1px solid rgba(0,224,255,.2);}
      .ch-network-experiences-label{color:#00e0ff;font-weight:800;font-size:.85rem;text-transform:uppercase;letter-spacing:.08em;}
      .ch-network-experiences-blurb{color:#aaa;font-size:.8rem;line-height:1.45;margin-top:.3rem;}
      .ch-network-experiences-heading{color:#ddd;font-weight:700;font-size:.85rem;margin-top:.8rem;}
      .ch-network-experiences-subblurb{color:#aaa;font-size:.78rem;line-height:1.4;margin-top:.2rem;margin-bottom:.6rem;}
      .ch-experience-row{padding-top:.5rem;border-top:1px solid rgba(255,255,255,.08);}
      .ch-experience-name{color:#eee;font-weight:700;font-size:.85rem;display:flex;align-items:center;gap:.4rem;}
      .ch-experience-name .connected-dot{width:7px;height:7px;border-radius:999px;background:#00ff88;display:inline-block;}
      .ch-experience-desc{color:#ccc;font-size:.78rem;line-height:1.45;margin-top:.3rem;}
      .ch-experience-meta{color:#888;font-size:.72rem;margin-top:.25rem;}
      .ch-experience-actions{margin-top:.55rem;display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;}
      .ch-nearify-choices{border:0;margin:.55rem 0 0;padding:0;min-width:0;display:grid;gap:.5rem;}
      .ch-nearify-choices-legend{color:#ddd;font-weight:700;font-size:.8rem;padding:0;margin-bottom:.15rem;}
      .ch-nearify-choice{display:flex;align-items:flex-start;gap:.55rem;cursor:pointer;min-width:0;}
      .ch-nearify-choice input{width:20px;height:20px;margin:.1rem 0 0;flex:0 0 auto;accent-color:#00e0ff;}
      .ch-nearify-choice > span{display:flex;flex-direction:column;gap:.1rem;min-width:0;}
      .ch-nearify-choice-title{color:#eee;font-size:.82rem;font-weight:700;}
      .ch-nearify-choice-desc{color:#bbb;font-size:.76rem;line-height:1.4;overflow-wrap:anywhere;}
      .ch-nearify-ask{color:#e8f7ff;}
      .ch-nearify-save-btn{min-height:44px;padding:.45rem .9rem;border-radius:999px;border:1px solid rgba(0,224,255,.45);background:rgba(0,224,255,.12);color:#e8fbff;font:inherit;font-weight:700;cursor:pointer;}
      .ch-nearify-save-btn:hover,.ch-nearify-save-btn:focus-visible{border-color:#00e0ff;color:#fff;}
      .ch-nearify-save-status{color:#8beeff;font-size:.78rem;}
      .ch-right-now-card{margin-top:.75rem;padding:.9rem;border-radius:12px;background:rgba(142,92,255,.08);border:1px solid rgba(142,92,255,.32);}
      .ch-right-now-heading{color:#fff;font-weight:800;font-size:.95rem;letter-spacing:.04em;}
      .ch-right-now-copy{color:#aaa;font-size:.8rem;line-height:1.45;margin:.3rem 0 .7rem;}
      .ch-intent-row{padding:.7rem 0;border-top:1px solid rgba(255,255,255,.1);}
      .ch-intent-row:first-child{border-top:0;padding-top:0;}
      .ch-intent-label{color:#00e0ff;font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;}
      .ch-intent-subject{color:#fff;font-weight:800;margin-top:.18rem;}
      .ch-intent-statement{color:#ccc;font-size:.82rem;line-height:1.4;margin-top:.2rem;white-space:pre-wrap;}
      .ch-intent-meta{color:#888;font-size:.72rem;margin-top:.25rem;}
      .ch-intent-actions{display:flex;gap:.45rem;flex-wrap:wrap;margin-top:.5rem;}
      .ch-intent-actions button,.ch-right-now-start{border:1px solid rgba(0,224,255,.35);background:rgba(0,224,255,.08);color:#dffaff;border-radius:999px;padding:.35rem .7rem;font-size:.75rem;font-weight:700;cursor:pointer;}
      .ch-right-now-start{margin:.35rem .35rem 0 0;background:linear-gradient(135deg,#00e0ff,#0080ff);color:#001;border:0;}
      .ch-intent-form{margin-top:.75rem;padding-top:.75rem;border-top:1px solid rgba(255,255,255,.1);}
      .ch-intent-form h4{margin:0 0 .55rem;color:#fff;}
      .ch-intent-form .ch-form-group{margin-bottom:.65rem;}
      .ch-intent-form .ch-form-label{font-size:.8rem;margin-bottom:.3rem;}
      .ch-intent-form .ch-input,.ch-intent-form .ch-textarea,.ch-intent-form .ch-select{padding:.55rem;font-size:.85rem;}
      .ch-intent-form-hint{color:#999;font-size:.72rem;line-height:1.35;margin-top:.3rem;}
      .ch-intent-form-actions{display:flex;gap:.5rem;flex-wrap:wrap;}
      .ch-nearify-unlink-btn{font-size:.72rem;padding:.25rem .6rem;border-radius:20px;background:transparent;border:1px solid rgba(244,63,94,.4);color:#f43f5e;cursor:pointer;}
      .ch-nearify-unlink-btn:disabled{opacity:.5;cursor:not-allowed;}
      .ch-nearify-continue-btn{font-size:.75rem;padding:.35rem .8rem;border-radius:20px;background:linear-gradient(135deg,#00e0ff,#0080ff);border:none;color:#001;font-weight:800;cursor:pointer;}
      .ch-nearify-continue-btn:disabled{opacity:.5;cursor:not-allowed;}

      .ch-profile-actions, .ch-profile-editor-actions{
        position:static;flex:0 0 auto;padding:1rem;display:flex;gap:.75rem;flex-wrap:wrap;
        background:rgba(0,0,0,.85);backdrop-filter:blur(10px);border-top:1px solid rgba(255,255,255,.12);
      }
      .ch-profile-actions .btn{min-width:160px;}
      .btn.ch-btn-secondary{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);}

      .ch-profile-editor{padding:1rem;overflow-y:auto;min-height:0;}
      .ch-profile-editor-title{color:#00e0ff;margin:0 0 1rem 0;display:flex;align-items:center;gap:.6rem;}
      .ch-profile-editor-form{max-width:640px;}
      .ch-form-group{margin-bottom:1rem;}
      .ch-form-group.center{text-align:center;margin-bottom:1.25rem;}
      .ch-form-label{display:block;color:#aaa;margin-bottom:.5rem;font-weight:700;}
      .ch-input,.ch-textarea,.ch-select{
        width:100%;padding:.75rem;background:rgba(0,224,255,.05);border:1px solid rgba(0,224,255,.2);
        border-radius:8px;color:white;font-family:inherit;outline:none;
      }
      .ch-textarea{resize:vertical;}
      .ch-profile-image-preview{margin-bottom:.75rem;}
      .ch-profile-image-preview img{width:100px;height:100px;border-radius:999px;object-fit:cover;border:3px solid #00e0ff;}
      .ch-profile-image-placeholder{width:100px;height:100px;border-radius:999px;background:rgba(0,224,255,.1);border:3px dashed rgba(0,224,255,.3);display:inline-flex;align-items:center;justify-content:center;}

      .ch-uploader-row{display:inline-flex;align-items:center;gap:.6rem;flex-wrap:wrap;justify-content:center;margin-bottom:.25rem;}
      .ch-uploader-btn{
        background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.22);color:#fff;
        padding:.65rem .85rem;border-radius:10px;font-weight:800;cursor:pointer;
      }
      .ch-uploader-btn:disabled{opacity:.55;cursor:not-allowed;}
      .ch-uploader-hint{color:#aaa;font-size:.85rem;line-height:1.35;margin:.25rem 0;}
      .ch-uploader-status{color:#ddd;font-size:.9rem;min-height:1.2em;margin-top:.25rem;}
      .ch-uploader-status .ok{color:#00ff88;font-weight:800;}
      .ch-uploader-status .bad{color:#ff6b6b;font-weight:800;}

      .btn.ch-btn-save{
        background:linear-gradient(135deg,#00e0ff,#0080ff);border:none;padding:.9rem 1rem;border-radius:8px;
        color:white;font-weight:800;cursor:pointer;font-size:1rem;
      }
      .ch-profile-editor-actions .btn{flex:1;min-width:200px;}
      @media (max-width:700px){
        /* Full height on phones, inside the safe areas: the top of the window
           (and its close button) stays below the status bar and notch or
           Dynamic Island, the bottom above the home indicator. */
        #profile-modal .modal-content{width:calc(100vw - 16px) !important;height:calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) !important;max-height:calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) !important;margin:env(safe-area-inset-top, 0px) 0 env(safe-area-inset-bottom, 0px) !important;border-radius:12px !important;}
        .ch-profile-actions,.ch-profile-editor-actions{padding:.75rem;}
        .ch-profile-actions .btn,.ch-profile-editor-actions .btn{min-width:0;flex:1 1 140px;}
      }

      .ch-toast{
        position:fixed;top:100px;right:20px;background:linear-gradient(135deg,#00ff88,#00cc70);color:white;
        padding:1rem 1.5rem;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.3);
        z-index:10000;font-weight:800;display:flex;gap:.6rem;align-items:center;
      }
      .ch-toast-error{background:linear-gradient(135deg,#ff4444,#cc2200);}
    `;
    document.head.appendChild(style);
  }

  // ================================================================
  // Avatar: resize/crop/compress
  // ================================================================
  async function createSquareAvatarJpeg(file) {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      bitmap = await createImageBitmap(file);
    }

    const srcW = bitmap.width;
    const srcH = bitmap.height;

    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);

    const outSide = Math.min(AVATAR_MAX_DIM, side);

    const canvas = document.createElement("canvas");
    canvas.width = outSide;
    canvas.height = outSide;

    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, outSide, outSide);

    const toBlob = (quality) =>
      new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));

    let q = AVATAR_JPEG_QUALITY_START;
    let blob = await toBlob(q);

    while (blob && blob.size > AVATAR_MAX_BYTES && q > AVATAR_JPEG_QUALITY_MIN) {
      q = Math.max(AVATAR_JPEG_QUALITY_MIN, q - 0.06);
      blob = await toBlob(q);
    }

    if (!blob) throw new Error("Failed to encode avatar image.");
    return { blob, mime: "image/jpeg", width: outSide, height: outSide, size: blob.size };
  }

  // ================================================================
  // Avatar: upload + short-lived signed URL. New photos never enter the
  // shared public bucket; the database keeps the private object path.
  // ================================================================
  async function uploadAvatarToSupabase({ supabase, userId, blob, mime }) {
    const bucket = "private-avatars";
    const path = avatarObjectPath(userId);

    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, blob, {
        upsert: true,
        contentType: mime,
        cacheControl: "3600",
      });

    if (error) throw error;

    const { data, error: signedError } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, 3600);
    if (signedError || !data?.signedUrl) {
      throw signedError || new Error("Could not create a signed URL for uploaded avatar.");
    }
    return { path: `${bucket}/${path}`, url: data.signedUrl };
  }

  async function removeAvatarFromSupabase({ supabase, userId }) {
    const path = avatarObjectPath(userId);
    // best-effort
    const { error } = await supabase.storage.from("private-avatars").remove([path]);
    if (error) throw error;
  }

  // ================================================================
  // Profile view
  // ================================================================
  function renderProfileView(profile, user) {
    const name = profile?.name || user?.email || "Your Profile";
    const bio = profile?.bio || "";
    const skills = Array.isArray(profile?.skills) ? profile.skills.filter(Boolean).join(", ") : (profile?.skills || "");
    const interestsArr = Array.isArray(profile?.interests) ? profile.interests : [];
    const interests = interestsArr.length ? interestsArr.join(", ") : "";
    const availability = profile?.availability || "";
    const imageUrl = profile?.image_url || "";
    const collapsedClass = shouldCollapseHeader() ? "is-collapsed" : "";

    return `
      <div class="ch-profile-layout ${collapsedClass}">
        <div class="ch-profile-top" role="region" aria-label="Profile details">
          <div class="ch-profile-header">
            ${
              imageUrl
                ? `<img src="${escapeHtml(imageUrl)}" alt="Profile photo" class="ch-profile-avatar">`
                : `<div class="ch-profile-avatar-placeholder" aria-hidden="true">
                    <span class="ch-profile-avatar-initials">${escapeHtml(initialsFromName(name))}</span>
                  </div>`
            }
            <div class="ch-profile-header-text">
              <h2 class="ch-profile-name">${escapeHtml(name)}</h2>
              <div class="ch-profile-email">${escapeHtml(user?.email || "")}</div>
              ${
                availability
                  ? `<div class="ch-profile-availability">
                      <span class="ch-profile-availability-dot" aria-hidden="true"></span>
                      <span>${escapeHtml(availability)}</span>
                    </div>`
                  : ""
              }
            </div>
          </div>

          <div class="ch-your-network" role="group" aria-labelledby="ch-your-network-title">
            <button type="button" id="btn-open-your-network" class="ch-your-network-open">
              <i class="fas fa-users ch-your-network-icon" aria-hidden="true"></i>
              <span class="ch-your-network-text">
                <strong id="ch-your-network-title">Your network</strong>
                <span>Connections, sent requests, and the map</span>
              </span>
              <i class="fas fa-chevron-right" aria-hidden="true"></i>
            </button>
          </div>

          ${bio || skills || interests ? `<details class="ch-profile-details">
            <summary>Profile details</summary>
            ${bio ? `<div class="ch-profile-bio">${escapeHtml(bio)}</div>` : ""}
            <div class="ch-profile-cards">
              ${skills ? `<div class="ch-profile-card"><div class="ch-profile-card-label">Skills</div><div class="ch-profile-card-value">${escapeHtml(skills)}</div></div>` : ""}
              ${interests ? `<div class="ch-profile-card"><div class="ch-profile-card-label">Interests</div><div class="ch-profile-card-value">${escapeHtml(interests)}</div></div>` : ""}
            </div>
          </details>` : ""}


          <div class="ch-network-experiences-card" id="network-experiences-card" hidden>
            <div class="ch-network-experiences-label">Connected apps</div>
            <div class="ch-experience-row" id="nearify-experience-row">
              <div class="ch-experience-name">Nearify: checking…</div>
            </div>
          </div>
          <div class="ch-right-now-card" id="community-intent-card" aria-labelledby="community-intent-heading">
            <div class="ch-right-now-heading" id="community-intent-heading">Right now</div>
            <div class="ch-right-now-copy">Share what you need or can offer. You control its visibility.</div>
            <div id="community-intent-current" aria-live="polite">Loading your current statements…</div>
            <div id="community-intent-start-actions"></div>
            <div id="community-intent-form-host"></div>
          </div>
        </div>

        <div class="ch-profile-actions">
          <button type="button" id="btn-open-profile-editor" class="btn btn-primary">
            <i class="fas fa-user-edit" aria-hidden="true"></i> Edit Profile
          </button>
          <button type="button" id="btn-profile-settings" class="btn ch-btn-secondary">
            <i class="fas fa-cog" aria-hidden="true"></i> Settings
          </button>
          ${window.isAdminUser?.() === true ? `<button type="button" id="btn-profile-admin" class="btn ch-btn-secondary">
            <i class="fas fa-user-shield" aria-hidden="true"></i> Admin panel
          </button>` : ''}
          <button type="button" id="btn-profile-logout" class="btn ch-btn-secondary">
            <i class="fas fa-sign-out-alt" aria-hidden="true"></i> Log out
          </button>
        </div>
      </div>
    `;
  }

  // The profile view: Your Network (Network has no tab of its own; app-nav.js
  // opens it), then account controls, including Admin for authorized admins (live
  // here, in You).
  function showProfileView() {
    const content = profileModalContent();
    if (!content) return;
    ensureStyles();
    content.innerHTML = renderProfileView(state.profile, state.user);
    const top = content.querySelector('.ch-profile-top');
    const actions = content.querySelector('.ch-profile-actions');
    const edit = content.querySelector('#btn-open-profile-editor');
    if (top && actions && edit) {
      edit.classList.add('ch-profile-edit-action');
      top.querySelector('.ch-profile-header').after(edit);
      top.append(actions);
    }
    // Participation and collaboration settings (built by home-view.js; You
    // shows them under Account) and Your hackathon projects. Your steps,
    // projects and activity are on Home.
    if (top && window.HomeView?.attachWork) {
      const work = document.createElement('div');
      work.className = 'ch-your-work';
      const network = top.querySelector('.ch-your-network');
      if (network) network.after(work); else top.append(work);
      window.HomeView.attachWork(work);
      // Your hackathon projects (hackathon-claim.js), for members with a claim.
      window.HackathonClaims?.attach?.(work);
    }


    $("btn-open-profile-editor")?.addEventListener("click", () => window.openProfileEditor?.(), { once: true });
    $("btn-open-your-network")?.addEventListener("click", () => window.AppNav?.openNetwork?.());
    $("btn-profile-settings")?.addEventListener("click", () => window.SettingsModal?.open?.());
    $("btn-profile-admin")?.addEventListener("click", () => {
      if (window.isAdminUser?.() === true) window.openAdminPanel?.();
    });
    $("btn-profile-logout")?.addEventListener("click", () => {
      if (window.doLogout) window.doLogout();
      else window.handleLogout?.();
    });

    _loadNearifyExperienceRow(content);
    _loadCommunityIntents(content);
  }

  // Who sees your photo, from Settings: the same server choice as Edit
  // Profile's checkbox (set_my_photo_visibility records consent server-side).
  window.ProfilePhotoChoice = {
    current() {
      const p = state.profile || window.currentUserProfile || {};
      return p.photo_visible === true && !!p.photo_consent_at;
    },
    async set(visible) {
      const supabase = ensureSupabase();
      if (!supabase) return { success: false };
      const { data, error } = await supabase.rpc('set_my_photo_visibility', { p_visible: visible === true });
      if (error || !data) return { success: false };
      for (const p of [state.profile, window.currentUserProfile]) {
        if (p) { p.photo_visible = data.photo_visible; p.photo_consent_at = data.photo_consent_at; }
      }
      return { success: true, visible: data.photo_visible === true && !!data.photo_consent_at };
    },
  };

  window.openProfileModal = function openProfileModal() {
    const modal = profileModal();
    const content = profileModalContent();
    if (!modal || !content) return;

    window.AppNav?.enter?.("you");
    ensureStyles();
    // Back in You with Edit Profile open: the unsaved changes are still there.
    if (!editorOpen()) showProfileView();

    openModal(modal);
  };

  // ================================================================
  // Nearify network-experience row (identity linking is initiated
  // from the Nearify app itself — see assets/js/nearify-link.js —
  // this surfaces link + authorization status and lets the user
  // disconnect, or reconfirm during the transitional consent-copy
  // update. Buildspace never initiates or completes linking itself:
  // "not connected" only ever points back to the Nearify app.
  // ================================================================
  async function _loadNearifyExperienceRow(content) {
    return _fillNearifyRow(content.querySelector("#nearify-experience-row"));
  }

  // Everything below is scoped to the row itself: Settings shows the row
  // (settings-modal.js moves it there while open), so its buttons must not
  // look it up through You's content.
  async function _fillNearifyRow(rowEl) {
    if (!rowEl || !window.NearifyLink) return;
    const content = rowEl;

    try {
      const [{ linked, linkedAt }, { status }] = await Promise.all([
        window.NearifyLink.getLinkedStatus(),
        window.NearifyLink.getAuthorizationStatus(),
      ]);

      if (!linked) {
        rowEl.innerHTML = `
          <div class="ch-experience-name">Nearify</div>
          <div class="ch-experience-desc">Connect from the Nearify app to use your community profile there. Once connected, people you meet at Nearify events see your first name and last initial and the events you were both at, under People you met in Innovation Engine.</div>
        `;
        return;
      }

      if (status === "needs_reconfirmation") {
        rowEl.innerHTML = `
          <div class="ch-experience-name">Nearify</div>
          <div class="ch-experience-desc">We've clarified how your community profile works with Nearify. When you participate in a Nearify experience, your profile can help Nearify make relevant introductions for you and explain why another participant may benefit from meeting you.</div>
          <div class="ch-experience-desc">People you meet at Nearify events see your first name and last initial and the events you were both at, under People you met in Innovation Engine. Your connections also see your full name, photo and short bio.</div>
          <div class="ch-experience-actions">
            <button type="button" class="ch-nearify-continue-btn" id="nearify-continue-btn">Continue</button>
          </div>
        `;
        content.querySelector("#nearify-continue-btn")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = "Continuing…";
          const result = await window.NearifyLink.reconfirmAuthorization();
          if (result?.success) {
            _fillNearifyRow(rowEl);
          } else {
            btn.disabled = false;
            btn.textContent = "Continue";
          }
        }, { once: true });
        return;
      }

      // authorized (or a defensive fallback for an unexpected status
      // while linked=true — never render the reconfirmation prompt or
      // the not-connected copy for a genuinely linked identity)
      const when = linkedAt ? new Date(linkedAt).toLocaleDateString() : "";
      const disconnectCopy = `<div class="ch-experience-desc">Disconnecting unlinks your accounts, stops Nearify using your profile, deletes your Nearify event check-ins here and takes you off everyone’s People you met. Signing out of the Nearify app doesn’t disconnect.</div>`;
      const meta = when ? `<div class="ch-experience-meta">Connected since ${escapeHtml(when)}</div>` : "";
      const permissions = window.NearifyLink.getPermissions ? await window.NearifyLink.getPermissions() : null;

      if (!permissions) {
        // The server cannot answer about separate choices (not deployed
        // yet): one switch, as before.
        rowEl.innerHTML = `
        <details class="ch-connected-app"><summary><span class="ch-experience-name"><span class="connected-dot" aria-hidden="true"></span>Nearify · Connected</span><span class="ch-app-manage">Manage</span></summary>
        <div class="ch-experience-desc">Use my community profile to make introductions more relevant when I participate in Nearify experiences.</div>
        <div class="ch-experience-desc">People you meet at Nearify events see your first name and last initial and the events you were both at, under People you met in Innovation Engine. Your connections also see your full name, photo and short bio.</div>
        ${disconnectCopy}
        ${meta}
        <div class="ch-experience-actions">
          <button type="button" class="ch-nearify-unlink-btn" id="nearify-unlink-btn">Disconnect</button>
        </div>
        </details>
      `;
      } else {
        // Four separate choices. Until the member has chosen once, the
        // row opens itself and says that nothing more is shared yet.
        const choice = (id, checked, title, desc) => `
          <label class="ch-nearify-choice" for="${id}">
            <input type="checkbox" id="${id}" ${checked ? "checked" : ""}>
            <span><span class="ch-nearify-choice-title">${title}</span><span class="ch-nearify-choice-desc">${desc}</span></span>
          </label>`;
        rowEl.innerHTML = `
        <details class="ch-connected-app" ${permissions.choicesConfirmed ? "" : "open"}><summary><span class="ch-experience-name"><span class="connected-dot" aria-hidden="true"></span>Nearify · Connected</span><span class="ch-app-manage">${permissions.choicesConfirmed ? "Manage" : "Choose"}</span></summary>
        ${permissions.choicesConfirmed ? "" : `<div class="ch-experience-desc ch-nearify-ask">Choose what Nearify and Innovation Engine share. Nothing more is shared until you do.</div>`}
        <fieldset class="ch-nearify-choices"><legend class="ch-nearify-choices-legend">What Nearify and Innovation Engine share</legend>
          ${choice("nearify-perm-context", permissions.useContext, "Use my profile to help me in Nearify", "Nearify can suggest who to meet at your event and say why, from your skills, projects and organizations.")}
          ${choice("nearify-perm-share", permissions.sharePresence, "Share my Nearify activity here", "Your event check-ins are kept in Innovation Engine, and you see People you met. Turning this off deletes your check-ins here.")}
          ${choice("nearify-perm-discoverable", permissions.discoverable, "Let Nearify show me to other members", "People at your event and people you met see your first name and last initial, the events you were both at, and what you have in common. Your connections also see your full name, photo and short bio.")}
          ${choice("nearify-perm-relationship-context", permissions.shareRelationshipContext, "Use my relationship context in Innovation Engine", "Your private view of shared events, interests and connection history can help Innovation Engine surface relevant possibilities. Never includes your private notes or message content.")}
        </fieldset>
        ${disconnectCopy}
        ${meta}
        <div class="ch-experience-actions">
          <button type="button" class="ch-nearify-save-btn" id="nearify-save-btn">Save choices</button>
          <button type="button" class="ch-nearify-unlink-btn" id="nearify-unlink-btn">Disconnect</button>
          <span class="ch-nearify-save-status" id="nearify-save-status" role="status" aria-live="polite"></span>
        </div>
        </details>
      `;
        content.querySelector("#nearify-save-btn")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          const status = content.querySelector("#nearify-save-status");
          btn.disabled = true;
          btn.textContent = "Saving…";
          const result = await window.NearifyLink.setPermissions({
            useContext: !!content.querySelector("#nearify-perm-context")?.checked,
            sharePresence: !!content.querySelector("#nearify-perm-share")?.checked,
            discoverable: !!content.querySelector("#nearify-perm-discoverable")?.checked,
            shareRelationshipContext: !!content.querySelector("#nearify-perm-relationship-context")?.checked,
          });
          if (result?.success) {
            await _fillNearifyRow(rowEl);
            const saved = rowEl.querySelector("#nearify-save-status");
            if (saved) saved.textContent = "Saved";
            rowEl.querySelector("details")?.setAttribute("open", "");
          } else {
            btn.disabled = false;
            btn.textContent = "Save choices";
            if (status) status.textContent = "Couldn’t save. Try again.";
          }
        });
      }
      content.querySelector("#nearify-unlink-btn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "Disconnecting…";
        const result = await window.NearifyLink.unlinkAccount();
        if (result?.success) {
          _fillNearifyRow(rowEl);
        } else {
          btn.disabled = false;
          btn.textContent = "Disconnect";
        }
      }, { once: true });
    } catch (err) {
      console.warn("[Profile] Nearify experience status check failed:", err);
      rowEl.innerHTML = "";
    }
  }

  // ================================================================
  // Small, explicit current-intent authoring loop.  The UI deliberately
  // keeps one active statement of each kind visible; the database functions
  // remain the authority for episode, confirmation, and end semantics.
  // ================================================================
  function normalizeIntentSubject(label) {
    return String(label || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/_+/g, "_");
  }

  function intentTypeLabel(type) {
    return type === "offering" ? "Can help with" : "Looking for";
  }

  function operationStorageKey(type, subjectKey) {
    return `ch-intent-operation:${type}:${subjectKey}`;
  }

  function operationIdFor(type, subjectKey) {
    const key = operationStorageKey(type, subjectKey);
    try {
      const existing = window.localStorage.getItem(key);
      if (existing) return existing;
      const next = crypto.randomUUID();
      window.localStorage.setItem(key, next);
      return next;
    } catch (_) {
      return crypto.randomUUID();
    }
  }

  function clearOperationId(type, subjectKey) {
    try { window.localStorage.removeItem(operationStorageKey(type, subjectKey)); } catch (_) {}
  }

  function renderIntentRow(intent) {
    const type = intent.intent_type;
    const currentWord = type === "offering" ? "Still available" : "Still looking";
    const visibilityText = intent.visibility === "private"
      ? "Only you can see this"
      : "Shared with authorized community experiences";
    return `
      <div class="ch-intent-row" data-intent-id="${escapeHtml(intent.id)}">
        <div class="ch-intent-label">${escapeHtml(intentTypeLabel(type))}</div>
        <div class="ch-intent-subject">${escapeHtml(intent.subject_label)}</div>
        <div class="ch-intent-statement">${escapeHtml(intent.statement)}</div>
        <div class="ch-intent-meta">${visibilityText} · currently active</div>
        <div class="ch-intent-actions">
          <button type="button" data-intent-action="edit">Edit</button>
          <button type="button" data-intent-action="confirm">${currentWord}</button>
          <button type="button" data-intent-action="end">End</button>
        </div>
      </div>`;
  }

  function _loadCommunityIntents(content) {
    const currentEl = content.querySelector("#community-intent-current");
    const actionsEl = content.querySelector("#community-intent-start-actions");
    if (!currentEl || !actionsEl) return;
    const supabase = ensureSupabase();

    const render = (intents) => {
      const rows = Array.isArray(intents) ? intents.filter((i) => i?.active) : [];
      currentEl.innerHTML = rows.length
        ? rows.map(renderIntentRow).join("")
        : `<div class="ch-intent-meta">Nothing shared right now.</div>`;
      const byType = new Set(rows.map((i) => i.intent_type));
      actionsEl.innerHTML = ["seeking", "offering"].map((type) => {
        const label = byType.has(type) ? `Edit ${intentTypeLabel(type)}` : intentTypeLabel(type);
        return `<button type="button" class="ch-right-now-start" data-intent-start="${type}">${escapeHtml(label)}</button>`;
      }).join("");
      actionsEl.querySelectorAll("[data-intent-start]").forEach((button) => {
        button.addEventListener("click", () => openIntentComposer(content, button.dataset.intentStart, null, rows), { once: true });
      });
      currentEl.querySelectorAll("[data-intent-action]").forEach((button) => {
        button.addEventListener("click", () => {
          const row = rows.find((i) => i.id === button.closest("[data-intent-id]")?.dataset.intentId);
          if (!row) return;
          if (button.dataset.intentAction === "edit") openIntentComposer(content, row.intent_type, row, rows);
          else if (button.dataset.intentAction === "confirm") confirmIntent(content, row);
          else endIntent(content, row);
        }, { once: true });
      });
    };

    supabase.rpc("get_my_community_intents").then(({ data, error }) => {
      if (error) {
        console.warn("[Profile] current intent load failed:", error);
        currentEl.innerHTML = `<div class="ch-intent-meta">Current statements are unavailable right now.</div>`;
        actionsEl.innerHTML = "";
        return;
      }
      render(data?.intents || []);
    });
  }

  function openIntentComposer(content, type, existing, rows) {
    const host = content.querySelector("#community-intent-form-host");
    if (!host) return;
    const profile = state.profile || {};
    const suggestions = [
      ...(typeof profile.skills === "string" ? profile.skills.split(",") : []),
      ...(Array.isArray(profile.interests) ? profile.interests : []),
    ].map((s) => String(s).trim()).filter(Boolean);
    const uniqueSuggestions = [...new Set(suggestions)].slice(0, 12);
    host.innerHTML = `
      <form class="ch-intent-form" id="community-intent-form">
        <h4>${escapeHtml(existing ? `Update “${intentTypeLabel(type)}”` : intentTypeLabel(type))}</h4>
        <div class="ch-form-group">
          <label class="ch-form-label" for="community-intent-subject">${type === "offering" ? "What could you help with?" : "What are you looking for?"}</label>
          <input class="ch-input" id="community-intent-subject" list="community-intent-suggestions" required maxlength="80" value="${escapeHtml(existing?.subject_label || "")}" placeholder="e.g. Product design" />
          <datalist id="community-intent-suggestions">${uniqueSuggestions.map((s) => `<option value="${escapeHtml(s)}"></option>`).join("")}</datalist>
          <div class="ch-intent-form-hint">This becomes a clear, consistent subject so people can understand what you mean.</div>
        </div>
        <div class="ch-form-group">
          <label class="ch-form-label" for="community-intent-statement">Add a short note <span style="font-weight:400;color:#888">(optional)</span></label>
          <textarea class="ch-textarea" id="community-intent-statement" rows="2" maxlength="280" placeholder="Add a little context, in your own words.">${escapeHtml(existing?.statement || "")}</textarea>
        </div>
        <div class="ch-form-group">
          <label class="ch-form-label" for="community-intent-visibility">Who can see this?</label>
          <select class="ch-select" id="community-intent-visibility">
            <option value="nearify" ${existing?.visibility !== "private" ? "selected" : ""}>Authorized community experiences (including Nearify when linked)</option>
            <option value="private" ${existing?.visibility === "private" ? "selected" : ""}>Only me for now</option>
          </select>
        </div>
        <div class="ch-intent-form-actions">
          <button type="submit" class="btn ch-btn-save">${existing ? "Save" : "Share"}</button>
          <button type="button" class="btn ch-btn-secondary" id="community-intent-cancel">Cancel</button>
        </div>
      </form>`;
    host.querySelector("#community-intent-cancel")?.addEventListener("click", () => { host.innerHTML = ""; }, { once: true });
    host.querySelector("#community-intent-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const subjectLabel = host.querySelector("#community-intent-subject")?.value.trim() || "";
      const subjectKey = normalizeIntentSubject(subjectLabel);
      if (!subjectKey) return toastError("Choose a subject first.");
      const statementInput = host.querySelector("#community-intent-statement")?.value.trim() || "";
      const statement = statementInput || (type === "offering" ? `I can help with ${subjectLabel}.` : `I’m looking for ${subjectLabel}.`);
      const visibility = host.querySelector("#community-intent-visibility")?.value || "nearify";
      const submit = host.querySelector("[type=submit]");
      if (submit) { submit.disabled = true; submit.textContent = "Sharing…"; }
      try {
        const supabase = ensureSupabase();
        const operationId = operationIdFor(type, subjectKey);
        const { error } = await supabase.rpc("begin_community_intent", {
          p_client_operation_id: operationId,
          p_intent_type: type,
          p_subject_key: subjectKey,
          p_subject_label: subjectLabel,
          p_statement: statement,
          p_visibility: visibility,
        });
        if (error) throw error;
        clearOperationId(type, subjectKey);
        host.innerHTML = "";
        toast(existing ? "Your statement was updated." : "Shared with your community.");
        _loadCommunityIntents(content);
      } catch (error) {
        console.error("[Profile] intent publish failed:", error);
        toastError(error?.message || "Could not share that right now.");
        if (submit) { submit.disabled = false; submit.textContent = existing ? "Save" : "Share"; }
      }
    }, { once: true });
    host.querySelector("#community-intent-subject")?.focus();
  }

  async function confirmIntent(content, intent) {
    try {
      const { error } = await ensureSupabase().rpc("confirm_community_intent", {
        p_intent_id: intent.id,
        p_confirmation_operation_id: crypto.randomUUID(),
      });
      if (error) throw error;
      toast(intent.intent_type === "offering" ? "Marked as still available." : "Marked as still looking.");
      _loadCommunityIntents(content);
    } catch (error) { toastError(error?.message || "Could not confirm that right now."); }
  }

  async function endIntent(content, intent) {
    try {
      const { error } = await ensureSupabase().rpc("end_community_intent", {
        p_intent_id: intent.id,
        p_client_operation_id: crypto.randomUUID(),
      });
      if (error) throw error;
      toast("That statement has ended.");
      _loadCommunityIntents(content);
    } catch (error) { toastError(error?.message || "Could not end that right now."); }
  }

  // ================================================================
  // Profile editor
  // ================================================================
  function renderProfileEditor(profile, user) {
    const safeProfile = profile || {};
    const existingImageUrl = safeProfile.image_url || "";
    const interests =
      Array.isArray(safeProfile?.interests)
        ? safeProfile.interests.join(", ")
        : (safeProfile?.interests || "");

    return `
      <div class="ch-profile-layout">
        <div class="ch-profile-editor" role="region" aria-label="Edit profile">
          <h2 class="ch-profile-editor-title">
            <i class="fas fa-user-edit"></i> Edit Your Profile
          </h2>

          <form id="edit-profile-form" class="ch-profile-editor-form">
            <div class="ch-form-group center">
              <div id="edit-profile-image-preview" class="ch-profile-image-preview">
                ${
                  existingImageUrl
                    ? `<img id="avatar-preview-img" src="${escapeHtml(existingImageUrl)}" alt="Profile photo">`
                    : `<div class="ch-profile-image-placeholder" aria-hidden="true">
                        <i class="fas fa-user" style="font-size:2.5rem;color:rgba(0,224,255,0.3);"></i>
                      </div>`
                }
              </div>

              <div class="ch-uploader-row">
                <button type="button" id="btn-avatar-pick" class="ch-uploader-btn">
                  <i class="fas fa-camera"></i> Choose Photo
                </button>

                <input type="file" id="edit-avatar-file" accept="image/*" style="display:none" />

                ${
                  existingImageUrl
                    ? `<button type="button" id="btn-avatar-remove" class="ch-uploader-btn" style="border-color: rgba(255,255,255,0.18);">
                        <i class="fas fa-trash"></i> Remove
                      </button>`
                    : ""
                }
              </div>

              <div class="ch-uploader-hint">
                We’ll resize & optimize automatically.<br>
                Target: ${AVATAR_MAX_DIM}×${AVATAR_MAX_DIM}, ≤ ${Math.round(AVATAR_MAX_BYTES / 1024)}KB.
              </div>

              <div id="avatar-upload-status" class="ch-uploader-status" aria-live="polite"></div>
            </div>

            <div class="ch-form-group">
              <label for="edit-photo-visible">
                <input type="checkbox" id="edit-photo-visible" ${safeProfile.photo_visible === true && safeProfile.photo_consent_at ? 'checked' : ''}>
                Show my photo to other signed-in members
              </label>
              <p class="ch-uploader-hint">Off by default. You and admins can still see your photo. Accepting a connection or uploading a photo does not change this setting.</p>
            </div>

            <div class="ch-form-group">
              <label class="ch-form-label" for="edit-name">Name *</label>
              <input
                type="text"
                id="edit-name"
                class="ch-input"
                value="${escapeHtml(safeProfile.name || "")}"
                required
                placeholder="Your full name"
              />
            </div>

            <div class="ch-form-group">
              <label class="ch-form-label" for="edit-bio">Bio</label>
              <textarea id="edit-bio" class="ch-textarea" rows="3"
                placeholder="Tell us about yourself...">${escapeHtml(safeProfile.bio || "")}</textarea>
            </div>

            <div class="ch-form-group">
              <label class="ch-form-label" for="edit-skills">Skills (comma-separated)</label>
              <input id="edit-skills" class="ch-input" value="${escapeHtml(safeProfile.skills || "")}"
                placeholder="e.g., JavaScript, React, Python, Design" />
            </div>

            <div class="ch-form-group">
              <label class="ch-form-label" for="edit-interests">Interests (comma-separated)</label>
              <input id="edit-interests" class="ch-input" value="${escapeHtml(interests)}"
                placeholder="e.g., AI, Web3, Sustainability" />
            </div>

            <div class="ch-form-group">
              <label class="ch-form-label" for="edit-availability">Availability</label>
              <select id="edit-availability" class="ch-select">
                ${["Available now","Available for mentoring","Looking for opportunities","Busy","Not available"]
                  .map((v) => `<option value="${v}" ${safeProfile.availability === v ? "selected" : ""}>${v}</option>`)
                  .join("")}
              </select>
            </div>

            <div style="height: 16px;"></div>
          </form>
        </div>

        <div class="ch-profile-editor-actions">
          <button type="submit" form="edit-profile-form" id="btn-save-profile" class="btn ch-btn-save">
            <i class="fas fa-save"></i> Save Changes
          </button>
          <button type="button" id="edit-cancel" class="btn ch-btn-secondary">
            Cancel
          </button>
        </div>
      </div>
    `;
  }

  window.openProfileEditor = async function openProfileEditor() {
    let selectedFile = null;
    let pendingRemoveAvatar = false;

    const modal = profileModal();
    const content = profileModalContent();
    if (!modal || !content) return;

    // Already editing (and maybe left for another tab): keep the changes.
    if (editorOpen()) {
      window.AppNav?.enter?.("you");
      openModal(modal);
      return;
    }

    // Into You now, so leaving while the profile loads is respected.
    window.openProfileModal?.();
    const stillInYou = () => !window.AppNav || window.AppNav.current() === "you";

    try {
      const supabase = ensureSupabase();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toastError("Please log in first.");
        return;
      }

      const { data: row, error } = await supabase
        .from("community")
        .select(window.BuildspaceProfileColumns.own)
        .eq("user_id", user.id)
        .maybeSingle();

      if (error) {
        console.error("[PROFILE] load error:", error);
        toastError("Error loading profile: " + error.message);
        return;
      }

      // Left for another tab meanwhile: stay there, with no editor.
      if (!stillInYou()) return;

      const profile = row || { user_id: user.id };

      ensureStyles();
      content.innerHTML = renderProfileEditor(profile, user);

      const preview = $("edit-profile-image-preview");
      const pickBtn = $("btn-avatar-pick");
      const fileInput = $("edit-avatar-file");
      const removeBtn = $("btn-avatar-remove");
      const saveBtn = $("btn-save-profile");

      const setPreviewToUrl = (url) => {
        if (!preview) return;
        if (url) preview.innerHTML = `<img id="avatar-preview-img" src="${escapeHtml(url)}" alt="Profile photo">`;
        else preview.innerHTML = `<div class="ch-profile-image-placeholder" aria-hidden="true">
          <i class="fas fa-user" style="font-size:2.5rem;color:rgba(0,224,255,0.3);"></i>
        </div>`;
      };

      const setPreviewToObjectUrl = (objUrl) => {
        if (!preview) return;
        preview.innerHTML = `<img id="avatar-preview-img" src="${escapeHtml(objUrl)}" alt="Profile photo preview">`;
      };

      const setBusy = (busy) => {
        if (pickBtn) pickBtn.disabled = !!busy;
        if (removeBtn) removeBtn.disabled = !!busy;
        if (saveBtn) {
          saveBtn.disabled = !!busy;
          saveBtn.innerHTML = busy
            ? '<i class="fas fa-spinner fa-spin"></i> Saving…'
            : '<i class="fas fa-save"></i> Save Changes';
        }
      };

      pickBtn?.addEventListener("click", () => fileInput?.click());

      fileInput?.addEventListener("change", () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;

        if (!/^image\//i.test(f.type)) {
          setUploaderStatus("Please choose an image file.", "bad");
          fileInput.value = "";
          return;
        }

        selectedFile = f;
        pendingRemoveAvatar = false;

        if (f.size > 10 * 1024 * 1024) setUploaderStatus("Large image selected — optimizing may take a moment.", "");
        else setUploaderStatus("Photo selected. It will be optimized on save.", "ok");

        const objUrl = URL.createObjectURL(f);
        setPreviewToObjectUrl(objUrl);

        setTimeout(() => {
          try { URL.revokeObjectURL(objUrl); } catch {}
        }, 15_000);
      });

      removeBtn?.addEventListener("click", () => {
        selectedFile = null;
        pendingRemoveAvatar = true;
        if (fileInput) fileInput.value = "";
        setPreviewToUrl("");
        setUploaderStatus("Photo will be removed on save.", "");
      });

      // Cancel discards the changes and returns to the profile.
      $("edit-cancel")?.addEventListener("click", () => showProfileView(), { once: true });

      $("edit-profile-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        setBusy(true);
        setUploaderStatus("", "");

        try {
          const updated = {
            user_id: user.id,
            name: ($("edit-name")?.value || "").trim(),
            bio: ($("edit-bio")?.value || "").trim(),
            skills: ($("edit-skills")?.value || "").trim(),
            interests: ($("edit-interests")?.value || "")
              .split(",").map((i) => i.trim()).filter(Boolean),
            availability: $("edit-availability")?.value || null,
          };

          if (!updated.name) {
            setUploaderStatus("Name is required.", "bad");
            $("edit-name")?.focus();
            setBusy(false);
            return;
          }

          // Avatar logic
          if (selectedFile) {
            setUploaderStatus("Optimizing photo…", "");
            const { blob, mime, size, width, height } = await createSquareAvatarJpeg(selectedFile);
            setUploaderStatus(`Uploading ${width}×${height} (${Math.round(size / 1024)}KB)…`, "");

            const uploadedAvatar = await uploadAvatarToSupabase({
  supabase,
  userId: user.id,
  blob,
  mime,
});

updated.avatar_storage_path = uploadedAvatar.path;
updated.image_url = uploadedAvatar.url;

// ✅ Immediately switch modal preview from blob URL to real stored URL
setPreviewToUrl(uploadedAvatar.url);

setUploaderStatus("Photo uploaded.", "ok");
          } else if (pendingRemoveAvatar) {
            updated.image_url = null;

            try {
              await removeAvatarFromSupabase({ supabase, userId: user.id });
            } catch (err) {
              console.warn("[PROFILE] avatar delete failed (ignored):", err);
            }

            setUploaderStatus("Photo removed.", "ok");
          }

          const isExisting = !!profile?.id;
          const q = supabase.from("community");

          const { error: saveError } = isExisting
            ? await q.update(updated).eq("id", profile.id)
            : await q.insert(updated);

          if (saveError) {
            console.error("[PROFILE] save error:", saveError);
            setUploaderStatus("Error saving profile: " + saveError.message, "bad");
            setBusy(false);
            return;
          }

          const { data: photoPreference, error: photoError } = await supabase.rpc('set_my_photo_visibility', {
            p_visible: $("edit-photo-visible")?.checked === true,
          });
          if (photoError) {
            setUploaderStatus("Profile saved, but photo visibility could not be saved. Please try again.", "bad");
            setBusy(false);
            return;
          }
          updated.photo_visible = photoPreference.photo_visible;
          updated.photo_consent_at = photoPreference.photo_consent_at;

          // Update in-memory state + header
          state.user = user;

          const merged = { ...(profile || {}), ...updated };
          if (typeof updated.image_url === "undefined") merged.image_url = profile?.image_url || null;

          state.profile = merged;
          window.currentUserProfile = merged;
          setHeaderUser(user, state.profile);

          toast("Profile updated successfully!");
          showProfileView();

          window.dispatchEvent(new CustomEvent("profile-loaded", { detail: { user, profile: state.profile } }));
        } catch (err) {
          console.error("[PROFILE] submit error:", err);
          setUploaderStatus(err?.message || "Unexpected error. Please try again.", "bad");
          toastError("Unexpected error while saving.");
          setBusy(false);
        }
      });

      window.AppNav?.enter?.("you");
      openModal(modal);
    } catch (err) {
      console.error("[PROFILE] open editor error:", err);
      toastError(err?.message || "Error opening profile editor.");
    }
  };


  // ================================================================
  // Wiring
  // ================================================================
  function bindUI() {
    elUserMenu()?.addEventListener("click", () => window.openProfileModal?.());
    btnEditProfile()?.addEventListener("click", () => window.openProfileEditor?.());
  }

  // Keep CHProfile exports
  window.CHProfile.openModal = () => window.openProfileModal?.();
  window.CHProfile.openEditor = () => window.openProfileEditor?.();
  window.CHProfile.normalizeIntentSubject = normalizeIntentSubject;

  // A different account: the previous member's profile (or unsaved edit)
  // does not carry over.
  function forgetOtherAccount(user) {
    if (!user?.id || !state.user?.id || user.id === state.user.id) return;
    window.hideProfileModal();
    const content = profileModalContent();
    if (content) content.innerHTML = "";
  }

  // Listen for auth events
  window.addEventListener("app-ready", (e) => {
    const d = e?.detail || {};
    forgetOtherAccount(d.user);
    if (d.user) state.user = d.user;
    if (d.profile) {
      state.profile = d.profile;
      setHeaderUser(state.user, state.profile);
    }
  });

  window.addEventListener("profile-loaded", (e) => {
    const d = e?.detail || {};
    forgetOtherAccount(d.user);
    if (d.user) state.user = d.user;
    if (d.profile) {
      state.profile = d.profile;
      setHeaderUser(state.user, state.profile);
    }
  });

  window.addEventListener("profile-new", (e) => {
    const d = e?.detail || {};
    if (d.user) state.user = d.user;
    if (d.profile) {
      state.profile = d.profile;
      setHeaderUser(state.user, state.profile);
    }
  });

  // Sign-out: no profile (or unsaved edit) of the previous member stays on
  // the page.
  window.addEventListener("user-logged-out", () => {
    state.user = null;
    state.profile = null;
    setHeaderAvatar("", "Profile");
    window.hideProfileModal();
    const content = profileModalContent();
    if (content) content.innerHTML = "";
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindUI, { once: true });
  } else {
    bindUI();
  }
})();
