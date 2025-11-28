// js/admin-profile.js
import {
  API_BASE,
  authHeaders,
  getToken,
  clearToken,
  apiGet,
  apiGetR,
  apiPostR,
  apiPatchR,
  myProfile,
  loadNotifications,
} from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (t, c) => { const n = document.createElement(t); if (c) n.className = c; return n; };
const toast = (m, ok = true) => alert(m);


// --- Authentication guard
async function ensureAuthed() {
  // Redirect to login if no token or profile fetch fails
  const tok = getToken?.();
  if (!tok) { window.location.href = 'index.html#login'; return null; }
  const prof = await myProfile();
  if (!prof.ok) { clearToken?.(); window.location.href = 'index.html#login'; return null; }
  return prof.body || null;
}

// --- Role-aware navigation links
function applyNavRole(p) {
  // Hide auth buttons and set profile/dashboard links based on role
  const authBtns = document.querySelector('.auth-buttons');
  if (authBtns) authBtns.style.display = 'none';
  const navProfile = document.getElementById('navProfile');
  if (navProfile) {
    navProfile.href = p?.role === 'admin' ? 'admin-profile.html'
                 : p?.role === 'washer' ? 'washer-profile.html'
                 : 'car-owner-profile.html';
  }
  const navDash = document.getElementById('navDashboard');
  if (navDash) {
    navDash.href = p?.role === 'admin' ? 'admin-dashboard.html'
               : p?.role === 'washer' ? 'washer-dashboard.html'
               : 'dashboard.html';
  }
}

// --- Populate personal info form (GET + PATCH endpoint compatible)
function fillPersonalInfo(profile) {
  const inputs = $$('.pi-form input');
  if (inputs.length >= 5) {
    inputs[0].value = profile?.fullName ?? profile?.name ?? '';
    inputs[1].value = profile?.email ?? '';
    inputs[2].value = profile?.phone ?? profile?.phoneNumber ?? '';
    inputs[3].value = profile?.address ?? '';
    inputs[4].value = profile?.bankDetails ?? '';
  }
  const stripName = document.querySelector('.strip-user-name b');
  if (stripName) stripName.textContent = profile?.fullName ?? profile?.name ?? 'Admin';
}

// Replace existing handleSavePersonalInfo in js/admin-profile.js with this:
async function handleSavePersonalInfo(e) {
  // Collect form values, parse bank field, and PATCH /user/me/update
  e?.preventDefault?.();
  const inputs = document.querySelectorAll('.pi-form input');
  if (inputs.length < 5) return;

  const name    = inputs[0].value.trim();
  const email   = inputs[1].value.trim();
  const phone   = inputs[2].value.trim();
  const address = inputs[3].value.trim();
  const bankRaw = inputs[4].value.trim(); // e.g. "GTBank 0000212334" or "0000212334"

  // Parse bank input into accountName and accountNumber
  let accountName = '';
  let accountNumber = '';
  if (bankRaw) {
    const parts = bankRaw.split(/\s+/);
    if (parts.length === 1) {
      accountNumber = parts[0];
    } else {
      accountName = parts.slice(0, parts.length - 1).join(' ');
      accountNumber = parts[parts.length - 1];
    }
  }

  const payload = {};
  if (name)    payload.name = name;
  if (email)   payload.email = email;
  if (phone)   payload.phoneNumber = phone;      // backend expects phoneNumber
  if (address) payload.address = address;
  if (accountNumber) payload.accountNumber = accountNumber; // backend expects accountNumber
  if (accountName)   payload.accountName = accountName;     // backend expects accountName

  if (!Object.keys(payload).length) {
    alert('Nothing to update.');
    return;
  }

  const r = await apiPatchR('/user/me/update', payload);
  if (r.ok) {
    alert('Profile saved.');
    // Refresh profile locally after successful save
    const prof = await myProfile();
    if (prof.ok) fillPersonalInfo(prof.body);
  } else {
    alert(`Save failed: ${r.status} ${r.body?.message || JSON.stringify(r.body) || 'Unknown error'}`);
  }
}


function applyAvatarEverywhere(url) {
  // Apply given avatar URL to all avatar image elements
  document.querySelectorAll('.avatar-img').forEach(img => {
    if (!img) return;
    img.src = url || 'images/default-avatar.png';
    img.onerror = () => { img.src = 'images/default-avatar.png'; };
  });
}

// --- Avatar / ID upload handling
function wireProfileUpload() {
  // Upload profile image (multipart POST) and handle delete
  const btn = document.querySelector('#upload-btn');
  if (!btn) return;

  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.onchange = async () => {
      const file = picker.files?.[0];
      if (!file) return;

      const form = new FormData();
      form.append('image', file); // backend expects field name "image"

      const res = await fetch(`${API_BASE}/user/profile-picture`, {
        method: 'POST',
        headers: authHeaders({}, { json: false }),
        body: form,
      });

      const txt = await res.text();
      let data; try { data = JSON.parse(txt); } catch { data = { raw: txt }; }

      if (!res.ok) {
        toast(`Upload failed: ${res.status} ${data?.message || txt}`, false);
        return;
      }

      // Accept multiple common response keys for image URL
      const url =
        data?.url ||
        data?.imageUrl ||
        data?.avatar ||
        data?.profilePicture ||
        data?.data?.url ||
        data?.data?.imageUrl ||
        null;

      if (url) {
        applyAvatarEverywhere(url);
        localStorage.setItem('avatarUrl', url);
      } else {
        // Fallback: refresh profile and extract image URL
        try {
          const r = await myProfile();
          if (r.ok) {
            const u = r.body;
            const uUrl =
              u?.profilePictureUrl || u?.profilePicture || u?.avatar || u?.photo || u?.image || null;
            if (uUrl) {
              applyAvatarEverywhere(uUrl);
              localStorage.setItem('avatarUrl', uUrl);
            }
          }
        } catch {}
      }

      toast('Profile photo updated.');
    };
    picker.click();
  });

  // Remove photo -> DELETE /user/profile-picture
  const removeBtn = document.querySelector('#remove-photo-btn');
  if (removeBtn) {
    removeBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      const r = await fetch(`${API_BASE}/user/profile-picture`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (r.ok) {
        localStorage.removeItem('avatarUrl');
        applyAvatarEverywhere('images/default-avatar.png');
        toast('Profile photo removed.');
      } else {
        toast(`Remove failed: ${r.status} ${await r.text()}`, false);
      }
    });
  }
}
// ---------- Dashboard preferences helpers (front-end only)
function getDashboardSwitches() {
  // Map preference checkboxes by expected order
  const dashChecks = [...document.querySelectorAll('.switches input[type="checkbox"]')];
  return {
    fleetOverview:     dashChecks[0],
    analytics:         dashChecks[1],
    jobQueue:          dashChecks[2],
    washerPerformance: dashChecks[3],
  };
}

function readDashboardPrefsFromUI() {
  // Read checkbox states to prefs object
  const s = getDashboardSwitches();
  return {
    fleetOverview:     !!s.fleetOverview?.checked,
    analytics:         !!s.analytics?.checked,
    jobQueue:          !!s.jobQueue?.checked,
    washerPerformance: !!s.washerPerformance?.checked,
  };
}

function writeDashboardPrefsToUI(prefs) {
  // Apply prefs object to UI checkboxes
  const s = getDashboardSwitches();
  if (!prefs) return;
  if (s.fleetOverview)     s.fleetOverview.checked     = prefs.fleetOverview     ?? true;
  if (s.analytics)         s.analytics.checked         = prefs.analytics         ?? true;
  if (s.jobQueue)          s.jobQueue.checked          = prefs.jobQueue          ?? true;
  if (s.washerPerformance) s.washerPerformance.checked = prefs.washerPerformance ?? true;
}

function saveDashboardPrefsLocal(prefs) {
  // Persist dashboard prefs to localStorage and poke timestamp
  localStorage.setItem('dashboardPrefs', JSON.stringify(prefs || {}));
  localStorage.setItem('dashboardPrefs__ts', String(Date.now()));
}

function loadDashboardPrefsLocal() {
  // Read prefs from localStorage safely
  try { return JSON.parse(localStorage.getItem('dashboardPrefs') || 'null'); }
  catch { return null; }
}

// Initialize switches from local storage
function initDashboardPrefsUI() {
  const cached = loadDashboardPrefsLocal();
  if (cached) writeDashboardPrefsToUI(cached);
}

// Wire live save and explicit save button
function wireDashboardPrefsSaving() {
  const group = document.querySelector('.switches');
  if (group) {
    group.addEventListener('change', () => {
      saveDashboardPrefsLocal(readDashboardPrefsFromUI());
    });
  }
  const saveBtn = document.querySelector('.prefs-grid .btn.primary');
  if (saveBtn) {
    saveBtn.addEventListener('click', (e) => {
      // Ensure current state is saved locally
      saveDashboardPrefsLocal(readDashboardPrefsFromUI());
    });
  }
}



// ---- Change password flow
async function changePassword() {
  // Validate inputs, call backend, then log user out on success
  const curEl = document.getElementById('curPwd');
  const cfmEl = document.getElementById('newPwd1'); // "Confirm New Password"
  const newEl = document.getElementById('newPwd2'); // "New Password"
  const btn   = document.getElementById('pwdSubmit');

  const currentPassword = (curEl?.value || '').trim();
  const newPassword     = (newEl?.value || '').trim();
  const confirmPassword = (cfmEl?.value || '').trim();

  if (!currentPassword || !newPassword || !confirmPassword) {
    return alert('Please fill all password fields.');
  }
  if (newPassword.length < 8) {
    return alert('New password must be at least 8 characters.');
  }
  if (newPassword !== confirmPassword) {
    return alert('New password and confirmation do not match.');
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Updating…'; }
  try {
    // Backend expects currentPassword, newPassword, passwordConfirm
    const payload = {
      currentPassword,
      newPassword,
      passwordConfirm: newPassword
    };

    await window.apiPatch('/auth/updatePassword', payload);

    alert('Password changed successfully. Please log in again.');
    localStorage.removeItem('authToken');
    localStorage.removeItem('token');
    window.location.href = 'index.html#login';
  } catch (err) {
    const msg = err?.message || 'Password change failed.';
    alert(msg);
    console.error('changePassword:', err);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Submit'; }
  }
}


// --- Logout handler
function wireLogout() {
  const btn = document.querySelector('.logout-row .btn');
  if (!btn) return;
  btn.addEventListener('click', () => { clearToken?.(); window.location.href = 'index.html#login'; });
}

// --- Notifications refresh helper
async function refreshNotifications() {
  try { await loadNotifications(); } catch {}
}

// --- ID verification upload handlers
function wireIDVerification() {
  // Wire identifier upload (image/pdf) and optional NIN submit flow
  const uploadBtn = document.querySelector('.card .upload-btn') || null;

  if (uploadBtn) {
    // Upload drivers license via multipart POST
    uploadBtn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,application/pdf';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;

        const form = new FormData();
        form.append('driversLicense', file); // backend expects field name 'driversLicense'
        // If needed, include NIN: form.append('nin', ninValue)

        try {
          const res = await fetch(`${API_BASE}/user/verify-id`, {
            method: 'POST',
            headers: authHeaders({}, { json: false }), // multipart auth header
            body: form
          });
          const txt = await res.text();
          let data; try { data = JSON.parse(txt); } catch { data = { raw: txt }; }

          if (!res.ok) {
            alert(`Upload failed: ${res.status} ${data?.message || txt}`);
            return;
          }

          alert('ID submitted. Status: pending approval.');
          // Refresh profile to reflect new status
          const pr = await myProfile();
          if (pr.ok) fillPersonalInfo(pr.body);
        } catch (err) {
          console.error('ID upload error', err);
          alert('Upload failed (see console).');
        }
      };
      input.click();
    });
  }

  
  // Optional NIN submit flow (if NIN input/button exist)
  const ninSaveBtn = document.getElementById('idSaveBtn');
  const ninInput = document.getElementById('ninInput');
  if (ninSaveBtn && ninInput) {
    ninSaveBtn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      const ninVal = (ninInput.value || '').trim();
      if (!ninVal) return alert('Enter NIN first');
      const res = await apiPostR('/user/verify-id', { nin: ninVal });
      if (res.ok) {
        alert('NIN submitted. Awaiting approval.');
        const pr = await myProfile();
        if (pr.ok) fillPersonalInfo(pr.body);
      } else {
        alert(`Submit failed: ${res.status} ${res.body?.message || JSON.stringify(res.body)}`);
      }
    });
  }
}

// --- Wire personal info form submit
function wirePersonalInfo() {
  const form = $('.pi-form');
  if (form) form.addEventListener('submit', handleSavePersonalInfo);
}
let CURRENT_PROFILE = null;
// --- Initialization
document.addEventListener('DOMContentLoaded', async () => {
  // Ensure user is authenticated and initialize UI
  const me = await ensureAuthed();
  CURRENT_PROFILE = me;
  const initialAvatar =
    me?.profilePictureUrl || me?.profilePicture || me?.avatar || me?.photo || me?.image ||
    localStorage.getItem('avatarUrl');

  if (initialAvatar) {
    applyAvatarEverywhere(initialAvatar);
    localStorage.setItem('avatarUrl', initialAvatar);
  }

  if (!me) return;

  applyNavRole(me);
  fillPersonalInfo(me);
  wirePersonalInfo();
  wireProfileUpload();
  document.getElementById('pwdSubmit')?.addEventListener('click', changePassword);
  wireLogout();
  wireIDVerification();
  refreshNotifications();
  initDashboardPrefsUI();
  wireDashboardPrefsSaving();
  
});

