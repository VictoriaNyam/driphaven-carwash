// js/car-owner-profile.js
// Car owner profile page: UI bindings, profile CRUD, avatar handling, ID verification, 

(function () {
  const els = {
    welcome: document.querySelector('.welcome strong'),
    avatar: document.querySelector('.avatar'),
    fullName: document.getElementById('fullName'),
    email: document.getElementById('email'),
    phone: document.getElementById('phone'),
    address: document.getElementById('address'),
    editBtn: document.getElementById('editBtn'),
    saveBtn: document.getElementById('saveBtn'),

    // Existing file input for ID uploads (not profile photo)
    uploadInput: document.getElementById('idUpload'),

    removePicBtn: document.getElementById('removePicBtn'),
    deleteMeBtn: document.getElementById('deleteMeBtn'),

    //  Add Photo button + hidden input for profile photo
    addPicBtn: document.getElementById('addPicBtn'),
    profilePicInput: document.getElementById('profilePicInput'),
  };

  // Constants and storage keys
  const PLACEHOLDER = './assets/images/avatar-placeholder.png';
  const HEADER_SELECTOR = '[data-avatar="header"]';
  const AVATAR_STORAGE_KEY = 'profileAvatarUrl';

  // --- utilities
  const busy = (btn, on) => {
    if (!btn) return;
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
    btn.disabled = !!on;
  };

  async function apiDelete(path) {
    // Send authenticated DELETE request and return JSON or null
    const res = await fetch(`${window.API_BASE}${path}`, {
      method: 'DELETE',
      headers: window.authHeaders(),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`DELETE ${path} -> ${res.status} ${text}`);
    }
    try { return await res.json(); } catch { return null; }
  }

  // ===== Avatar helpers =====
  function applyAvatarToHeader(url) {
    // Update header avatar elements with provided URL or placeholder
    const src = (url && String(url).trim()) || PLACEHOLDER;
    document.querySelectorAll(HEADER_SELECTOR).forEach(img => {
      if (img && img.src !== src) img.src = src;
    });
  }

  function persistAvatar(url) {
    // Persist avatar URL to localStorage or remove key if placeholder
    try {
      if (url && url !== PLACEHOLDER) {
        localStorage.setItem(AVATAR_STORAGE_KEY, url);
      } else {
        localStorage.removeItem(AVATAR_STORAGE_KEY);
      }
    } catch {}
  }

  function broadcastAvatar(url) {
    // Dispatch an in-page event so other listeners update immediately
    try { window.dispatchEvent(new CustomEvent('avatar:updated', { detail: { url } })); } catch {}
    // Cross-tab synchronization is handled via localStorage 'storage' events
  }

  function applyAvatarEverywhere(url) {
    // Apply avatar to page, header, persist and broadcast
    if (els.avatar) els.avatar.src = (url && String(url).trim()) || PLACEHOLDER;
    applyAvatarToHeader(url);
    persistAvatar(url);
    broadcastAvatar(url);
  }

  // ---- load profile data and hydrate UI
  async function loadProfile() {
    try {
      const data = await window.apiGet('/user/myProfile');

      const name = data.name || data.fullName || data.username || '';
      const email = data.email || '';
      const phone = data.phone || data.phoneNumber || '';
      const address = data.address || data.location || '';
      const photo = data.profilePictureUrl || data.avatarUrl || data.photoURL || '';

      if (els.welcome) els.welcome.textContent = name || 'User';
      if (els.fullName) els.fullName.value = name;
      if (els.email) els.email.value = email;
      if (els.phone) els.phone.value = phone;
      if (els.address) els.address.value = address;

      // Prefer backend photo, else stored value, else placeholder
      const stored = localStorage.getItem(AVATAR_STORAGE_KEY);
      const finalPhoto = photo || stored || PLACEHOLDER;
      applyAvatarEverywhere(finalPhoto);

      console.log('Profile loaded', data);
    } catch (err) {
      console.warn('⚠️ Could not load profile:', err.message);
      applyAvatarEverywhere(PLACEHOLDER);
      if (String(err).includes('401')) {
        // authentication failure handled elsewhere
      }
    }
  }

  // ---- enable or disable editing
  function setEditable(on) {
    [els.fullName, els.email, els.phone, els.address].forEach((inp) => {
      if (!inp) return;
      inp.readOnly = !on;
      inp.classList.toggle('is-editing', on);
    });
    if (els.editBtn) els.editBtn.hidden = on;
    if (els.saveBtn) els.saveBtn.hidden = !on;
  }

  // ---- save edited profile
  async function saveProfile() {
    const payload = {};
    if (els.fullName?.value) payload.name = els.fullName.value.trim();
    if (els.email?.value) payload.email = els.email.value.trim();
    if (els.phone?.value) payload.phone = els.phone.value.trim();
    if (els.address?.value) payload.address = els.address.value.trim();

    busy(els.saveBtn, true);
    try {
      const res = await window.apiPatch('/user/me/update', payload);
      console.log(' Updated:', res);

      // Update UI immediately and reload profile to ensure consistency
      const newName = res.name || payload.name;
      if (newName && els.welcome) els.welcome.textContent = newName;

      setEditable(false);
      await loadProfile();
      alert('Profile updated successfully.');
    } catch (err) {
      console.error(err);
      alert(`Update failed: ${err.message}`);
    } finally {
      busy(els.saveBtn, false);
    }
  }

  // ---- change password flow
  async function changePassword() {
    // Validate fields, call backend, and force re-login on success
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
      // Backend expects: currentPassword, newPassword, passwordConfirm (== newPassword)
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

  // ---- upload profile picture (image-only, with fallback field names)
  async function uploadProfilePic(file) {
    if (!file) return;

    // Client-side validation
    if (!/^image\/(png|jpe?g|gif)$/i.test(file.type)) {
      return alert('Use PNG/JPG/GIF');
    }
    if (file.size > 5 * 1024 * 1024) {
      return alert('Max 5MB');
    }

    // Live preview before upload
    try {
      const previewURL = URL.createObjectURL(file);
      applyAvatarToHeader(previewURL);
      if (els.avatar) els.avatar.src = previewURL;
    } catch {}

    busy(els.uploadInput || els.profilePicInput, true);
    try {
      // Try 'image' form key first
      let fd = new FormData();
      fd.append('image', file, file.name);
      let res, ok = true;
      try {
        res = await window.apiUpload('/user/profile-picture', fd);
      } catch (e1) {
        ok = false;
      }

      // Fallback to 'file' key if first attempt failed
      if (!ok) {
        fd = new FormData();
        fd.append('file', file, file.name);
        res = await window.apiUpload('/user/profile-picture', fd);
      }

      console.log('Photo uploaded:', res);
      const url = res.profilePictureUrl || res.url || '';
      if (url) {
        applyAvatarEverywhere(url);
      } else {
        // If backend didn't return URL, reload profile to obtain image
        await loadProfile();
      }
      alert('Profile picture updated ');
    } catch (err) {
      console.error(err);
      alert(`Upload failed: ${err.message}`);
      // Revert preview to stored or placeholder on failure
      const stored = localStorage.getItem(AVATAR_STORAGE_KEY) || PLACEHOLDER;
      applyAvatarToHeader(stored);
      if (els.avatar) els.avatar.src = stored;
    } finally {
      // Reset file inputs and UI state
      if (els.uploadInput) els.uploadInput.value = '';
      if (els.profilePicInput) els.profilePicInput.value = '';
      busy(els.uploadInput || els.profilePicInput, false);
    }
  }

  // ---- remove profile picture
  async function removeProfilePic() {
    if (!confirm('Remove your profile picture?')) return;
    busy(els.removePicBtn, true);
    try {
      await apiDelete('/user/profile-picture');
      persistAvatar('');
      applyAvatarToHeader(PLACEHOLDER);
      if (els.avatar) els.avatar.src = PLACEHOLDER;
      broadcastAvatar(PLACEHOLDER);
      alert('Photo removed ');
    } catch (err) {
      console.error(err);
      alert(`Remove failed: ${err.message}`);
    } finally {
      busy(els.removePicBtn, false);
    }
  }

  // ---- delete account (destructive)
  async function deleteMe() {
    if (!confirm('This will permanently delete your account. Continue?')) return;
    busy(els.deleteMeBtn, true);
    try {
      await apiDelete('/user/deleteMe');
      localStorage.removeItem('authToken');
      localStorage.removeItem('token');
      persistAvatar('');
      alert('Account deleted.');
      location.href = '/';
    } catch (err) {
      console.error(err);
      alert(`Delete failed: ${err.message}`);
    } finally {
      busy(els.deleteMeBtn, false);
    }
  }

  // ---- UI bindings
  function bindUI() {
    els.editBtn?.addEventListener('click', () => setEditable(true));
    els.saveBtn?.addEventListener('click', saveProfile);

    // ID upload handler for driver license or NIN
    els.uploadInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // Determine ID type (radio selection or default to NIN)
      const chosen = document.querySelector('input[name="idtype"]:checked')?.value || 'nin';

      if (chosen === 'dl') {
        if (!/^image\/(png|jpe?g|gif)$/i.test(file.type) && file.type !== 'application/pdf') {
          return alert('Please upload a PNG/JPG/GIF image or PDF for driver license.');
        }
        if (file.size > 10 * 1024 * 1024) return alert('Max size 10 MB');
      }

      const fd = new FormData();
      if (chosen === 'dl') {
        fd.append('driversLicense', file, file.name);
      } else {
        const ninVal = prompt('Enter your NIN (numbers only):');
        if (!ninVal) return alert('NIN is required to verify using NIN.');
        fd.append('nin', ninVal.trim());
      }

      const statusEl = document.querySelector('.status span');
      if (statusEl) statusEl.textContent = 'Uploading…';
      try {
        const res = await window.apiUpload('/user/verify-id', fd);
        console.log('verify-id response', res);
        const st = res.idVerificationStatus || res.status || res.idVerification || 'pending';
        if (statusEl)
          statusEl.textContent = st
            ? st.charAt(0).toUpperCase() + st.slice(1)
            : 'Pending';
        alert(res.message || 'ID submitted. Status: ' + st);
        await loadProfile(); // refresh UI after submission
      } catch (err) {
        console.error('ID upload failed', err);
        alert('Upload failed: ' + (err?.message || err));
        if (statusEl) statusEl.textContent = 'Pending';
      } finally {
        if (els.uploadInput) els.uploadInput.value = '';
      }
    });

    // Add Photo -> trigger hidden file input
    els.addPicBtn?.addEventListener('click', () => {
      els.profilePicInput?.click();
    });
    els.profilePicInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) uploadProfilePic(file);
    });

    els.removePicBtn?.addEventListener('click', removeProfilePic);
    els.deleteMeBtn?.addEventListener('click', deleteMe);

    // Update avatar when other tabs/pages broadcast changes
    window.addEventListener('avatar:updated', (e) => {
      const url = e?.detail?.url || localStorage.getItem(AVATAR_STORAGE_KEY) || PLACEHOLDER;
      applyAvatarToHeader(url);
      if (els.avatar) els.avatar.src = url;
    });

    // Cross-tab avatar changes via storage event
    window.addEventListener('storage', (ev) => {
      if (ev.key === AVATAR_STORAGE_KEY) {
        const url = ev.newValue || PLACEHOLDER;
        applyAvatarToHeader(url);
        if (els.avatar) els.avatar.src = url;
      }
    });
    document.getElementById('pwdSubmit')?.addEventListener('click', changePassword);
  }

  // ---- boot sequence
  document.addEventListener('DOMContentLoaded', async () => {
    bindUI();
    setEditable(false);
    await loadProfile();
  });
})();





