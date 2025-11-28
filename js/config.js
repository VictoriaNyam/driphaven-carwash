// config.js
// API base configuration and HTTP helper utilities

// Base API
export const API_BASE = 'https://drip-haven.onrender.com/v1';

// Expose base to legacy global code
window.API_BASE = API_BASE;


// Token management helpers


export function getToken() {
  // Return stored JWT (compatibility: support both keys)
  return localStorage.getItem('token') || localStorage.getItem('authToken') || '';
}
export function setToken(jwt) {
  // Persist token under both keys for backward compatibility
  localStorage.setItem('token', jwt || '');
  localStorage.setItem('authToken', jwt || '');
}
export function clearToken() {
  // Remove known token keys
  localStorage.removeItem('token');
  localStorage.removeItem('authToken');
}
export const tokenKey = 'authToken';

// Helper: GET that allows 404

export async function apiGetAllow404(path) {
  const res = await fetch(`${window.API_BASE}${path}`, {
    headers: window.authHeaders(),
  });

  if (res.status === 404) return { __status: 404, data: null };

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text || null; }

  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || res.statusText || 'Request failed';
    throw new Error(`GET ${path} -> ${res.status} ${msg}`);
  }
  return { __status: res.status, data };
}

// Expose for non-module callers
window.apiGetAllow404 = apiGetAllow404;

// Convenience wrapper: add new car (uses apiPost)
export function addCar(carPayload) {
  return apiPost('/cars/add-car', carPayload);
}
window.addCar = addCar;


// Auth header construction

export function authHeaders(extra = {}, { json = true } = {}) {
  const token = getToken();
  const headers = { ...(json ? { 'Content-Type': 'application/json' } : {}), ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}
window.authHeaders = authHeaders;


// Safe fetch (tolerant of non-JSON responses)

async function safeFetch(url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text || null; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || res.statusText || 'Request failed';
    throw new Error(`${(init.method || 'GET')} ${url} -> ${res.status} ${msg}`);
  }
  return data;
}


// JSON-based API helpers

export function apiGet(path) {
  return safeFetch(`${API_BASE}${path}`, {
    headers: authHeaders(),
  });
}

export function apiPost(path, body) {
  return safeFetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body || {}),
  });
}

export function apiPatch(path, body) {
  const hasBody = body !== null && body !== undefined;
  return safeFetch(`${API_BASE}${path}`, {
    method: 'PATCH',
    headers: authHeaders(),               // ensure Authorization included
    ...(hasBody ? { body: JSON.stringify(body) } : {}) // omit empty body
  });
}


// Multipart upload helper

export function apiUpload(path, formData) {
  return safeFetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: authHeaders({}, { json: false }), // browser sets content-type boundary
    body: formData,
  });
}

// Expose for legacy inline scripts
window.apiGet = apiGet;
window.apiPost = apiPost;
window.apiPatch = apiPatch;
window.apiUpload = apiUpload;

console.log('Config loaded:', API_BASE);


// Compatibility layer: non-throwing wrappers and auth utilities


// Resolve runtime API base (allow override)
const _API = (p) => (window.DRIP_API || window.API_BASE || API_BASE) + p;

// Non-throwing fetch that returns { ok, status, body }
async function safeFetchResp(url, init = {}) {
  try {
    const res  = await fetch(url, init);
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = text || null; }
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    return { ok: false, status: 0, body: String(err) };
  }
}

// New "R" wrappers that return standardized response objects
export const apiGetR   = (path)        => safeFetchResp(_API(path), { headers: authHeaders() });
export const apiPostR  = (path, body={})=> safeFetchResp(_API(path), { method:'POST',  headers: authHeaders(), body: JSON.stringify(body) });
export const apiPatchR = (path, body={})=> safeFetchResp(_API(path), { method:'PATCH', headers: authHeaders(), body: JSON.stringify(body) });

// Delete wrapper (non-throwing)
export const apiDelete = (path)        => safeFetchResp(_API(path), { method:'DELETE', headers: authHeaders() });
window.apiDelete = apiDelete;


// Authentication utilities

export async function login({ email, password }) {
  const r = await apiPostR('/auth/login', { email, password });
  if (r.ok && r.body?.accessToken) setToken(r.body.accessToken);
  return r;
}

export function myProfile() {
  return apiGetR('/user/myProfile');
}

/* Washer dashboard helpers (safe implementations) */

// Fetch washer bookings (safe)
export async function loadWasherBookings() {
  try {
    const data = await apiGet('/bookings/washer/bookings');
    console.log('Washer bookings:', data);
    return data;
  } catch (err) {
    if (!handleAuthError(err)) console.error('Failed to load washer bookings:', err);
    return [];
  }
}

// Accept booking
export async function acceptBooking(id) {
  try {
    const res = await apiPatch(`/bookings/accept/${id}`, {});
    console.log('Booking accepted:', res);
    return res;
  } catch (err) {
    if (!handleAuthError(err)) console.error('Accept booking failed:', err);
    throw err;
  }
}

// Decline booking
export async function declineBooking(id) {
  try {
    const res = await apiPatch(`/bookings/decline/${id}`, {});
    console.log('Booking declined:', res);
    return res;
  } catch (err) {
    if (!handleAuthError(err)) console.error('Decline booking failed:', err);
    throw err;
  }
}

// Mark booking as completed
export async function completeBooking(id) {
  try {
    const res = await apiPatch(`/bookings/completed/${id}`, {});
    console.log('Booking completed:', res);
    return res;
  } catch (err) {
    if (!handleAuthError(err)) console.error('Complete booking failed:', err);
    throw err;
  }
}

// Load unread notifications count and update badge
export async function loadNotifications() {
  try {
    const cnt = await apiGet('/notifications/unread-count');
    const el = document.getElementById('notifBadge');
    if (el) el.textContent = cnt?.count ?? 0;
    return cnt;
  } catch (err) {
    if (!handleAuthError(err)) console.warn('Notifications fetch failed:', err);
    return { count: 0 };
  }
}

// Load washer profile
export async function loadWasherProfile() {
  try {
    const me = await apiGet('/user/myProfile');
    console.log('Washer profile:', me);
    return me;
  } catch (err) {
    if (!handleAuthError(err)) console.error('Profile load failed:', err);
    return null;
  }
}

console.log('Washer dashboard helpers loaded');


// Misc utilities and error handling


// Handle 401/403 by clearing token and redirecting to login
export function handleAuthError(e) {
  if (e && (e.status === 401 || e.status === 403)) {
    try { clearToken(); } catch {}
    try { window.location.href = 'index.html#login'; } catch {}
    return true;
  }
  return false;
}

// Persist token from various backend response shapes
export function saveLoginToken(result) {
  const tok =
    result?.accessToken ||
    result?.access_token ||
    result?.token ||
    result?.data?.accessToken ||
    null;

  if (!tok) return false;

  try {
    localStorage.setItem('authToken', tok);
    localStorage.setItem('token', tok);
  } catch {}
  return true;
}

// Fetch current user profile (safe)
export async function fetchMyProfile() {
  try {
    if (typeof apiGet === 'function') {
      return await apiGet('/user/myProfile');
    }
    const r = await fetch(`${API_BASE}/user/myProfile`, { headers: authHeaders() });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

// Expose selected utilities globally for legacy pages
window.handleAuthError  = window.handleAuthError  || handleAuthError;
window.saveLoginToken  = window.saveLoginToken  || saveLoginToken;
window.fetchMyProfile  = window.fetchMyProfile  || fetchMyProfile;


// Washer auth helpers

export async function ensureWasherProfile({ idPhotoUrl } = {}) {
  // Check for existing washer profile; create if not found
  const probe = await apiGetAllow404('/washers/profile');
  if (probe.__status === 200 && probe.data) return probe.data;
  if (probe.__status !== 404) {
    throw new Error(`Washer profile check failed (status ${probe.__status})`);
  }

  const body = {};
  if (idPhotoUrl) body.idPhotoUrl = idPhotoUrl;
  const created = await apiPost('/washers', body);
  return created; // expected kycStatus: 'pending'
}

export async function getWasherProfile() {
  const r = await apiGetAllow404('/washers/profile');
  if (r.__status === 200) return r.data;
  if (r.__status === 404) return null;
  throw new Error(`Unexpected status ${r.__status} getting washer profile`);
}

export async function updateWasherProfile(patch) {
  // PATCH allowed fields: idPhotoUrl, latitude, longitude, isAvailable
  return apiPatch('/washers', patch);
}


// Book-a-Wash helpers

export const listAllServices = () => apiGet('/services/all');       // public services
export const listMyCars      = () => apiGet('/cars');               // authenticated user's cars
export const createBooking   = (payload) => apiPost('/bookings/create', payload); // create booking

// Geolocation helper with fallback resolution
export function getCurrentPositionOnce() {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  });
}
