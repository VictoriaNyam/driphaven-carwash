(function () {
  'use strict';

  // ---- CONFIG (use window.* if you set them elsewhere) ----
  const API_BASE = window.API_BASE || 'https://drip-haven.onrender.com/v1';
  const ROLE_ROUTES = window.ROLE_ROUTES || {
    user:   'owner-dashboard.html',
    washer: 'washer-dashboard.html',
    admin:  'admin-dashboard.html',
  };

  // ---- utils ----
  const safeRouteForRole = (role) => {
    const r = String(role || '').trim().toLowerCase();
    if (r === 'washer') return ROLE_ROUTES?.washer || 'washer-dashboard.html';
    if (r === 'admin')  return ROLE_ROUTES?.admin  || 'admin-dashboard.html';
    return ROLE_ROUTES?.user || 'owner-dashboard.html';
  };

  const toAbs = (relPath, role) => {
    // harden against undefined/empty routes
    let p = relPath || safeRouteForRole(role);
    if (typeof p !== 'string') p = String(p || '');
    if (!p) p = safeRouteForRole(role);

    // already absolute?
    if (/^(https?:)?\/\//i.test(p)) return p;
    if (p.startsWith('/')) return p;

    // resolve relative to current folder
    const base = location.href.replace(/[^/?#]+([?#].*)?$/, '');
    return new URL(p, base).href;
  };

  const go = (url) => {
    console.log('[login] redirect →', url);
    location.href = url;
    setTimeout(() => location.replace(url), 150);
  };

  // POST with timeout + retry
  async function apiPost(path, body) {
    if (!navigator.onLine) throw new Error('You appear to be offline.');

    const attempt = async (label) => {
      const ctrl = new AbortController();
      let timedOut = false;
      const t = setTimeout(() => { timedOut = true; ctrl.abort('timeout'); }, 25_000);

      try {
        const res = await fetch(`${API_BASE}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
        return data || {};
      } catch (err) {
        if (err?.name === 'AbortError') {
          if (timedOut) throw new Error(`Request timed out after 25s (${label}).`);
          throw new Error('Request was aborted before completion.');
        }
        if (err instanceof TypeError) {
          throw new Error('Network error: unable to reach the server.');
        }
        throw err;
      } finally { clearTimeout(t); }
    };

    try { return await attempt('first'); }
    catch (e) { console.warn('[login] retrying:', e.message); await new Promise(r => setTimeout(r, 600)); return attempt('retry'); }
  }

  const decodeJwt = (jwt) => {
    try {
      if (!jwt || jwt.split('.').length < 2) return {};
      const base64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(atob(base64).split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
      return JSON.parse(json);
    } catch { return {}; }
  };

  const resolveRole = ({ payload, token }) => {
    // 1) from response body
    let role =
      payload?.role ||
      payload?.data?.role ||
      payload?.user?.role ||
      payload?.data?.user?.role || null;

    // 2) from JWT
    if (!role && token) {
      const c = decodeJwt(token);
      role = c?.role || (Array.isArray(c?.roles) ? c.roles[0] : null) || c?.app_metadata?.role || null;
    }

    // 3) from localStorage
    if (!role) role = localStorage.getItem('role');

    role = String(role || '').trim().toLowerCase();
    if (!['user','washer','admin'].includes(role)) role = 'user';
    return role;
  };

  // main 
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('loginForm');
    if (!form) return;

    form.setAttribute('action', '#');
    form.setAttribute('novalidate', '');

    const btn = form.querySelector('button[type="submit"]');
    const setBusy = (b) => { if (btn) { btn.disabled = b; btn.setAttribute('aria-busy', String(b)); } };

    let inFlight = false;

    console.log('Config loaded (login):', API_BASE);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (inFlight) return;

      const email = form.email?.value?.trim();
      const password = form.password?.value || '';
      if (!email || !password) return alert('Please fill in all fields.');

      inFlight = true; setBusy(true);
      try {
        const payload = await apiPost('/auth/login', { email, password });

        // include camelCase accessToken
        const token =
          payload?.access_token ||
          payload?.accessToken ||
          payload?.token ||
          payload?.data?.access_token ||
          payload?.data?.accessToken ||
          payload?.data?.token || null;

        if (token) localStorage.setItem('token', token);
        else console.warn('[login] No token in body (cookie session or minimal response).');

        console.log('[login] payload:', payload);
        console.log('[login] localStorage.role (pre):', localStorage.getItem('role'));
        if (token) { try { console.log('[login] jwt claims:', decodeJwt(token)); } catch {} }

        let role = resolveRole({ payload, token });

        // Admin hardening
        if (role === 'admin') {
          const bodySaysAdmin =
            payload?.role === 'admin' || payload?.data?.role === 'admin' ||
            payload?.user?.role === 'admin' || payload?.data?.user?.role === 'admin';
          const c = token ? decodeJwt(token) : {};
          const jwtSaysAdmin = String(c?.role || (Array.isArray(c?.roles) ? c.roles[0] : '') || c?.app_metadata?.role || '').toLowerCase() === 'admin';
          if (!bodySaysAdmin && !jwtSaysAdmin) role = 'user';
        }

        localStorage.setItem('role', role);
        const userObj = payload?.user || payload?.data?.user || { email, role, id: payload?.id, name: payload?.name };
        localStorage.setItem('user', JSON.stringify(userObj));

        // Safe routing 
        const route = safeRouteForRole(role);
        const dest  = toAbs(route, role);
        console.table({ phase: 'login', resolvedRole: role, route, dest, tokenPresent: !!token });
        go(dest);
      } catch (err) {
        console.error('Login error:', err);
        alert(` ${err.message || 'Login failed'}`);
      } finally {
        setBusy(false);
        inFlight = false;
      }
    });
  });
})();
