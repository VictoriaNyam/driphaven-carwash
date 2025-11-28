(function () {
  'use strict';

  // ---- CONFIG 
  const API_BASE = window.API_BASE || 'https://drip-haven.onrender.com/v1';
  const ROLE_ROUTES = window.ROLE_ROUTES || {
    user:   'owner-dashboard.html',
    washer: 'washer-dashboard.html',
    admin:  'admin-dashboard.html',
  };
  const ALLOWED_SIGNUP_ROLES = new Set(['user', 'washer']); // no public admin

  //  utils 
  const toAbs = (relPath) => {
    if (/^(https?:)?\/\//i.test(relPath) || relPath.startsWith('/')) return relPath;
    const base = location.href.replace(/[^/?#]+([?#].*)?$/, '');
    return new URL(relPath, base).href;
  };
  const go = (url) => { location.href = url; setTimeout(() => location.replace(url), 150); };
  const apiPost = async (path, body) => {
    if (!navigator.onLine) throw new Error('You appear to be offline.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12_000);
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      return data;
    } finally { clearTimeout(timer); }
  };

  //  main 
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('signupForm');
    if (!form) return;
    form.setAttribute('action', '#');

    const btn = form.querySelector('button[type="submit"]');
    const setBusy = (b) => { if (btn) { btn.disabled = b; btn.setAttribute('aria-busy', String(b)); } };

    console.log('Config loaded (signup):', API_BASE);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.name?.value?.trim();
      const email = form.email?.value?.trim();
      const role = String(form.role?.value || '').trim().toLowerCase();
      const password = form.password?.value || '';
      const passwordConfirm = form.passwordConfirm?.value || '';

      if (!name || !email || !role || !password || !passwordConfirm) return alert('Please fill in all fields.');
      if (!ALLOWED_SIGNUP_ROLES.has(role)) return alert('Select Car owner (user) or Car washer (washer).');
      if (password !== passwordConfirm) return alert('Passwords do not match.');

      setBusy(true);
      try {
        const payload = await apiPost('/auth/signup', { name, email, role, password, passwordConfirm });
        localStorage.setItem('role', role);
        const token = payload?.access_token || payload?.token || null;
        if (token) localStorage.setItem('token', token);
        const user = payload?.user || { name, email, role };
        localStorage.setItem('user', JSON.stringify(user));

        const dest = toAbs(ROLE_ROUTES[role] || ROLE_ROUTES.user);
        console.table({ phase: 'signup', role, dest, tokenPresent: !!token });
        go(dest);
      } catch (err) {
        console.error('Signup error:', err);
        alert(` ${err.message || 'Signup failed'}`);
      } finally { setBusy(false); }
    });
  });
})();

