// washer-dash.js
/* Washer dashboard client
   Responsibilities:
   - Manage bookings (list, accept, decline, complete, arrived)
   - Manage washer services (list, create, activate/deactivate, delete)
   - Load and keep profile/avatar in sync across tabs
   - Show notifications, recent reviews, earnings, and KPIs
   - File upload wiring for booking proof images
   - Designed to tolerate multiple backend response shapes and to work with legacy helper functions
*/

const {
  apiGet,
  apiPost,
  apiPatch,
  apiUpload,
  API_BASE,
  tokenKey,
  authHeaders,
  apiGetAllow404,
  handleAuthError: _handleAuthErrorFromConfig
} = window;

/* Authentication error handler
   Uses an externally provided handler if available; otherwise falls back to a basic handler
   that clears stored token and redirects to the login route on 401.
*/
const handleAuthError = typeof _handleAuthErrorFromConfig === 'function'
  ? _handleAuthErrorFromConfig
  : (e => {
      if (e?.status === 401) {
        try { localStorage.removeItem(tokenKey); } catch {}
        window.location.href = 'index.html#login';
        return true;
      }
      return false;
    });

/* Constants for avatar persistence and placeholder image */
const AVATAR_STORAGE_KEY = 'profileAvatarUrl';
const AVATAR_PLACEHOLDER = 'assets/images/user-sign-icon-front-side.jpg';

/* Local runtime state used across the module */
let _BOOKINGS_CACHE = [];
let _SELECTED_ID = null;
let _DELEGATE_ATTACHED = false;

/* Small utility helpers */
const sel = q => document.querySelector(q);
function fmtNgn(n) { return new Intl.NumberFormat('en-NG', { style:'currency', currency:'NGN', maximumFractionDigits:0 }).format(n || 0); }
function fmtMoney(n) { if (n == null) return '₦0'; return new Intl.NumberFormat('en-NG', { style:'currency', currency:'NGN', maximumFractionDigits:0 }).format(n); }
function capitalize(s){ return (s||'').charAt(0).toUpperCase()+ (s||'').slice(1); }
function isObj(x){ return x && typeof x === 'object'; }
function fmtDateLocal(dt) { if (!dt) return ''; const d = new Date(dt); return d.toLocaleString(); }

/* ============================
   Service management (add, toggle, load)
   ============================ */

/* Robust boolean parser for user-provided strings (defaults when ambiguous) */
function parseBool(input, dflt = true) {
  if (input == null || input === '') return dflt;
  const s = String(input).trim().toLowerCase();
  if (['y','yes','true','1'].includes(s)) return true;
  if (['n','no','false','0'].includes(s)) return false;
  return dflt;
}

/* Interactive flow to add a new service.
   Uses prompts (legacy/admin tooling). Validates role and constructs payload for backend.
*/
async function addServiceFlow() {
  try {
    const me = await apiGet('/user/myProfile');
    const role = (me?.role || me?.userRole || 'guest').toLowerCase();
    if (!(role === 'washer' || role === 'admin')) {
      alert('You must be logged in as a washer or admin to add a service.');
      return;
    }

    const name = prompt('Service name (e.g., "Basic Wash")');
    if (!name) return;
    const priceStr = prompt('Price (in Naira, e.g., 30000)');
    if (priceStr == null) return;
    const priceNaira = Number(String(priceStr).replace(/[^\d.]/g, '')) || 0;
    const description = prompt('Description (optional)') || '';
    const isActiveStr = prompt('Active? (yes/no, default: yes)');
    const isActive = parseBool(isActiveStr, true);

    const payload = { name: name.trim(), price: priceNaira, description, isActive };

    await apiPost('/services/create', payload);
    alert('Service created successfully');
    await loadWasherServices();
  } catch (err) {
    console.error('Add service failed:', err);
    alert(`Could not create service.\n${err?.message || err}`);
  }
}

/* Template builder: converts service payload into a DOM node for display */
function svcRowTemplate(raw) {
  const svc = {
    id: raw.id ?? raw.serviceId ?? '',
    name: raw.name ?? raw.serviceName ?? '—',
    price: Number(raw.price ?? raw.amount ?? 0),
    description: raw.description ?? raw.details ?? raw.note ?? '—',
    isActive: !!raw.isActive
  };

  const wrap = document.createElement('div');
  wrap.className = 'service-card';
  wrap.dataset.id = svc.id;

  wrap.innerHTML = `
    <div class="service-head">
      <div class="service-meta">
        <div class="service-name">${escapeHtml(svc.name)}</div>
        <div class="service-desc">${escapeHtml(svc.description)}</div>
      </div>
    </div>

    <div class="service-footer">
      <div class="service-price">${fmtNgn(svc.price)}</div>
      <div class="service-actions" role="group" aria-label="service actions">
        <button class="pill small" data-act="toggle-active" data-id="${svc.id}" data-cur="${svc.isActive ? 'true' : 'false'}">
          ${svc.isActive ? 'Deactivate' : 'Activate'}
        </button>
        <button class="pill small mini-delete" data-act="delete-service" data-id="${svc.id}">Delete</button>
      </div>
    </div>
  `;

  return wrap;
}

/* Fetch and render services for the washer. Handles various API response shapes. */
async function loadWasherServices() {
  const box = document.querySelector('#washerServicesList');
  if (!box) return;

  box.innerHTML = `<div style="opacity:.7;">Loading services…</div>`;
  try {
    const res = await fetch(`${API_BASE.replace(/\/$/, '')}/services`, { headers: authHeaders() });
    const data = await res.json().catch(()=>null);

    if (!res.ok) {
      box.innerHTML = `<div style="color:#c33;">Failed to load services (${res.status})</div>`;
      return;
    }

    const list = Array.isArray(data) ? data : (data.data || data.services || []);
    if (!list.length) {
      box.innerHTML = `<div style="opacity:.7;">You have no services yet.</div>`;
      return;
    }

    box.innerHTML = '';
    list.forEach(item => box.appendChild(svcRowTemplate(item)));
  } catch (err) {
    console.error('loadWasherServices failed:', err);
    box.innerHTML = `<div style="color:#c33;">Failed to load services</div>`;
  }
}

/* Delegate handler: toggle a service's active state. Uses PATCH to backend. */
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act="toggle-active"]');
  if (!btn) return;
  e.preventDefault();
  const serviceId = btn.getAttribute('data-id');
  const cur = btn.getAttribute('data-cur') === 'true';
  const nextState = !cur;
  try {
    btn.setAttribute('aria-busy', 'true');
    const r = await fetch(`${API_BASE.replace(/\/$/, '')}/services/${serviceId}/active`, {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: nextState })
    });
    if (!r.ok) {
      const body = await r.json().catch(()=>null);
      alert(`Could not change status (${r.status})`);
      console.error('toggle-active failed', r.status, body);
    } else {
      await loadWasherServices();
    }
  } catch (err) {
    console.error(err);
    alert(`Could not change status (${err?.message || err})`);
  } finally {
    btn.removeAttribute('aria-busy');
  }
});

/* Delegate handler: delete a service using DELETE endpoint. Provides user feedback. */
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act="delete-service"]');
  if (!btn) return;
  e.preventDefault();

  const serviceId = btn.getAttribute('data-id');
  if (!serviceId) return alert('Service id missing');

  if (!confirm('Delete this service? This action cannot be undone.')) return;

  try {
    btn.setAttribute('aria-busy', 'true');

    const res = await fetch(`${API_BASE.replace(/\/$/, '')}/services/delete/${encodeURIComponent(serviceId)}`, {
      method: 'DELETE',
      headers: { ...authHeaders() } // include Bearer token
    });

    if (res.status === 204) {
      alert('Service deleted');
      await loadWasherServices();
      return;
    }

    let body = null;
    try { body = await res.json(); } catch(e) { body = await res.text().catch(()=>null); }

    if (res.status === 403) {
      alert('You are not allowed to delete this service (forbidden).');
    } else if (res.status === 404) {
      alert('Service not found (it may already be deleted).');
      await loadWasherServices();
    } else {
      console.error('Delete service failed', res.status, body);
      alert(`Delete failed: ${res.status} ${body?.message || body || ''}`);
    }
  } catch (err) {
    console.error('Delete service error', err);
    alert('Could not delete service — network error.');
  } finally {
    btn.removeAttribute('aria-busy');
  }
});

/* ============================
   Profile & avatar utilities
   ============================ */

/* Load the current user profile and update header/avatar elements */
async function loadProfile() {
  try {
    const me = await apiGet('/user/myProfile');
    const name = me?.name || me?.fullName || me?.email || 'Washer';
    const initials = name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();

    const nameEl = document.getElementById('washerName');
    if (nameEl) nameEl.textContent = name;

    const avatarImg = document.getElementById('washerAvatar');
    const stored = localStorage.getItem(AVATAR_STORAGE_KEY);

    const photoUrl = me?.profilePictureUrl || me?.profilePhoto || me?.photo || me?.avatarUrl || stored || AVATAR_PLACEHOLDER;
    if (avatarImg) {
      avatarImg.onerror = () => { avatarImg.onerror = null; avatarImg.src = AVATAR_PLACEHOLDER; };
      avatarImg.src = photoUrl;
    }

    if (photoUrl && photoUrl !== stored) {
      try { localStorage.setItem(AVATAR_STORAGE_KEY, photoUrl); } catch {}
    }

    const initialsEl = document.getElementById('washerInitials');
    if (initialsEl) {
      const hasImg = !!photoUrl && photoUrl !== AVATAR_PLACEHOLDER;
      initialsEl.textContent = initials;
      initialsEl.style.display = hasImg ? 'none' : 'block';
      if (avatarImg) avatarImg.style.display = hasImg ? 'block' : 'none';
    }
  } catch (e) {
    if (!handleAuthError(e)) console.error('loadProfile failed:', e);
  }
}

/* ============================
   Notifications helper (unread count)
   ============================ */

async function loadNotifications() {
  try {
    const cnt = await apiGet('/notifications/unread-count');
    const el = document.getElementById('notifBadge');
    if (el) el.textContent = cnt?.count ?? 0;
  } catch (e) {
    if (!handleAuthError(e)) console.warn('notifications unavailable', e?.message);
  }
}

/* ============================
   Booking normalization & loading
   ============================ */

/* Normalize booking objects from heterogeneous API shapes */
function normalizeBooking(b) {
  if (!b) return null;

  const id = b.id ?? b.bookingId ?? b.code ?? null;

  let rawStatus = '';
  if (typeof b.status === 'string' && b.status.trim() !== '') rawStatus = b.status;
  else if (typeof b._status === 'string' && b._status.trim() !== '') rawStatus = b._status;
  else if (typeof b.bookingStatus === 'string' && b.bookingStatus.trim() !== '') rawStatus = b.bookingStatus;
  else if (typeof b.washerResponse === 'string' && b.washerResponse.trim() !== '') rawStatus = b.washerResponse;
  else rawStatus = '';

  const status = rawStatus ? String(rawStatus).toLowerCase() : 'unknown';

  const userName = b.user?.name || b.user?.fullName || b.customerName || b.customer || 'Unknown';

  const scheduledTime = b.scheduledTime || b.scheduled_date || b.scheduledAt || b.scheduleTime || null;

  const out = { ...b, id, status, _status: status, userName, scheduledTime };

  if (!b.status && !b._status && !b.bookingStatus && !b.washerResponse) {
    console.warn(`Booking ${id} had no explicit status fields; normalized to 'unknown'`, b);
  }

  return out;
}

/* Load bookings for the current washer. Supports query params and fallback to client cache */
async function loadWasherBookings({ status = '', page = 1, limit = 10 } = {}) {
  try {
    const qs = [];
    if (status) qs.push(`status=${encodeURIComponent(status)}`);
    if (page) qs.push(`page=${page}`);
    if (limit) qs.push(`limit=${limit}`);
    const qstr = qs.length ? `?${qs.join('&')}` : '';

    const base = API_BASE.replace(/\/$/, '');
    const url = `${base}/bookings/washer/bookings${qstr}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: { ...authHeaders(), 'Accept': 'application/json' },
      cache: 'no-store'
    });

    if (res.status === 304) {
      console.warn('Bookings GET returned 304 Not Modified — using client cache (_BOOKINGS_CACHE).');
    }

    let respJson = null;
    try { respJson = await res.json(); } catch (err) { }

    if (!respJson || !Array.isArray(respJson.bookings)) {
      console.warn('Bookings response missing bookings array — falling back to client cache.');
      const normalized = window._BOOKINGS_CACHE || [];
      const AVAILABLE_STATUSES = ['pending','available','new','requested','created'];
      const ACTIVE_STATUSES = ['accepted','assigned','confirmed','in-progress','arrived'];
      const HISTORY_STATUSES = ['completed','paid','cancelled','canceled','declined'];
      const today = new Date().toISOString().slice(0,10);
      renderAvailable(normalized.filter(b => AVAILABLE_STATUSES.includes(b.status)));
      renderSchedule(normalized.filter(b => ACTIVE_STATUSES.includes(b.status) && String(b.scheduledTime || '').slice(0,10) === today));
      renderHistory(normalized.filter(b => HISTORY_STATUSES.includes(b.status)));
      renderEarningsFromBookings(normalized);
      return { bookings: normalized, pagination: { page, limit, total: normalized.length, totalPages: 1 } };
    }

    const arr = respJson.bookings;
    const normalized = arr.map(normalizeBooking);
    window._BOOKINGS_CACHE = normalized;

    const AVAILABLE_STATUSES = ['pending','available','new','requested','created','assigned','accepted'];
    const ACTIVE_STATUSES = ['accepted','assigned','confirmed','in-progress','arrived'];
    const HISTORY_STATUSES = ['completed','paid','cancelled','canceled','declined'];
    const today = new Date().toISOString().slice(0,10);

    renderAvailable(normalized.filter(b => AVAILABLE_STATUSES.includes(b.status)));
    renderSchedule(normalized.filter(b => ACTIVE_STATUSES.includes(b.status) && String(b.scheduledTime || '').slice(0,10) === today));
    renderHistory(normalized.filter(b => HISTORY_STATUSES.includes(b.status)));
    renderEarningsFromBookings(normalized);

    attachDelegateOnce();
    return respJson;
  } catch (e) {
    console.error('loadWasherBookings failed (network/error):', e);
    if (!handleAuthError(e)) {
      const normalized = window._BOOKINGS_CACHE || [];
      renderAvailable(normalized.filter(b => ['pending','available','new','requested','created'].includes(b.status)));
      renderSchedule(normalized.filter(b => ['accepted','assigned','confirmed','in-progress','arrived'].includes(b.status)));
      renderHistory(normalized.filter(b => ['completed','paid','cancelled','canceled','declined'].includes(b.status)));
    }
    return { bookings: window._BOOKINGS_CACHE || [], pagination: { page:1, limit:10, total: (window._BOOKINGS_CACHE||[]).length, totalPages:1 } };
  }
}

/* Select a booking to view its details */
function selectBooking(id) {
  _SELECTED_ID = id;
  loadBookingDetail(id);
}

/* Load a single booking's details; supports apiGetAllow404 fallback and client cache */
async function loadBookingDetail(id) {
  if (!id) return;
  try {
    let tryResp = null;
    if (typeof apiGetAllow404 === 'function') {
      tryResp = await apiGetAllow404(`/bookings/${id}`);
      if (tryResp && tryResp.__status === 404) {
        const cached = _BOOKINGS_CACHE.find(x => String(x.id) === String(id));
        if (cached) return populateBookingDetail(cached);
        sel('#detailStatus') && (sel('#detailStatus').textContent = 'Not found');
        return null;
      }
    }

    const full = tryResp && tryResp.data ? tryResp.data : await apiGet(`/bookings/${id}`);
    const booking = full?.booking ?? full;
    if (!booking) {
      const cached = _BOOKINGS_CACHE.find(x => String(x.id) === String(id));
      if (cached) return populateBookingDetail(cached);
      sel('#detailStatus') && (sel('#detailStatus').textContent = 'Not found');
      return null;
    }
    _BOOKINGS_CACHE = _BOOKINGS_CACHE.map(x => String(x.id) === String(booking.id) ? normalizeBooking(booking) : x);
    return populateBookingDetail(booking);
  } catch (err) {
    console.error('loadBookingDetail error', err);
    if (!handleAuthError(err)) {
      const cached = _BOOKINGS_CACHE.find(x => String(x.id) === String(id));
      if (cached) return populateBookingDetail(cached);
    }
    return null;
  }
}

/* Populate the booking detail pane with normalized booking data */
function populateBookingDetail(bRaw) {
  const b = normalizeBooking(bRaw) || bRaw;
  const customer = b.userName || b.user?.name || b.customerName || '—';
  const phone = b.user?.phone || b.phone || '';
  const addr = b.address || b.location || b.addressArea || b.locationArea || '';
  const car = b.car ? `${b.car.make || ''} ${b.car.model || ''}`.trim() : (b.carType || '');
  const service = b.service?.name || b.serviceName || 'Wash';
  const notes = b.instructions || b.note || b.customerNote || '—';
  const code = b.id || b.bookingId || b.code || '—';
  const status = (b.status || b._status || 'unknown').toString();

  if (sel('#detailBookingId')) sel('#detailBookingId').textContent = code;
  if (sel('#detailBookingCode')) sel('#detailBookingCode').textContent = code;

  if (sel('#detailCustomerName')) sel('#detailCustomerName').textContent = customer;
  if (sel('#detailServiceName')) sel('#detailServiceName').textContent = service;
  if (sel('#detailScheduledTime')) sel('#detailScheduledTime').textContent = fmtDateLocal(b.scheduledTime);
  if (sel('#detailInstructions')) {
    const di = sel('#detailInstructions');
    if (di.tagName === 'TEXTAREA' || di.tagName === 'INPUT') di.value = notes;
    else di.textContent = notes;
  }
  if (sel('#detailStatus')) sel('#detailStatus').textContent = status.toUpperCase();

  const call = sel('#btnCall'); const nav = sel('#btnNavigate');
  if (call) call.href = phone ? `tel:${phone}` : 'javascript:void(0)';
  if (nav) nav.href = addr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}` : 'javascript:void(0)';

  try {
    window._BOOKINGS_CACHE = window._BOOKINGS_CACHE || [];
    const idx = window._BOOKINGS_CACHE.findIndex(x => String(x.id) === String(b.id));
    if (idx >= 0) window._BOOKINGS_CACHE[idx] = normalizeBooking(b);
    else window._BOOKINGS_CACHE.unshift(normalizeBooking(b));
  } catch (e) { }

  wireStatusButtons(b.id);
  wireUpload(b.id);

  _SELECTED_ID = b.id;
  window._SELECTED_ID = b.id;

  return b;
}

/* ============================
   Renderers: Available, Schedule, History
   ============================ */

/* Render available jobs as compact cards */
function renderAvailable(items) {
  const host = document.getElementById('availableJobsList');
  if (!host) return;
  host.innerHTML = '';
  if (!items || !items.length) { host.innerHTML = `<p class="muted">No available jobs yet.</p>`; return; }

  for (const b of items) {
    const id = b.id ?? b.bookingId ?? b.code ?? '—';
    const price = b.price ?? b.amount ?? b.servicePrice ?? 0;
    const service = b.service?.name ?? b.serviceName ?? 'Wash';
    const customer = b.userName || b.user?.name || b.customerName || 'Customer';
    const car = b.car ? `${b.car.make || ''} ${b.car.model || ''}`.trim() : (b.carType || '');

    const area = b.locationArea || b.addressArea || b.area || b.zone || '';
    const addr = b.address || b.location || b.addressLine || b.locationName || b.address_line || area || '';

    const when = b.scheduledTime ? new Date(b.scheduledTime).toLocaleString() : '';

    const el = document.createElement('div');
    el.className = 'ajob';
    el.dataset.bookingId = id;

    el.innerHTML = `
      <div class="ajob-strip">
        <span class="service">${service}</span>
        <span class="time">${when}</span>
      </div>

      <div class="ajob-info">
        <p class="cust"><strong>${customer}</strong> <span class="mini-id">#${id}</span></p>
        <p>🚗 ${car}</p>
        <p>📍 <span class="job-location">${addr ? escapeHtml(addr) : 'No address provided'}</span></p>
        <p>💰 ${fmtNgn(price)}</p>
      </div>

      <div class="ajob-actions">
        <button class="pill btn-accept" data-action="accept" data-id="${id}">Accept</button>
        <button class="pill btn-decline" data-action="decline" data-id="${id}">Decline</button>
        <button class="pill btn-details" data-action="showCard" data-id="${id}">Details</button>
      </div>
    `;

    el.addEventListener('click', (ev) => {
      if (ev.target.closest('.ajob-actions')) return;
      selectBooking(id);
    });

    host.appendChild(el);
  }
}

/* Simple HTML escaping for safety when inserting text nodes */
function escapeHtml(s) {
  if (!s) return s;
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* Render today's schedule rows */
function renderSchedule(items) {
  const tbody = document.querySelector('#scheduleTbody');
  if (!tbody) return;
  tbody.innerHTML = '';
  for (const b of items) {
    const tr = document.createElement('tr');
    const when = b.scheduledTime ? new Date(b.scheduledTime) : null;
    const customer = b.userName || b.user?.name || b.customerName || '';
    const carText = b.car ? `${b.car.make || ''} ${b.car.model || ''}`.trim() : (b.carType || '');
    const serviceText = b.service?.name || b.serviceName || '';
    const areaText = b.addressArea || b.locationArea || b.area || '';

    const priceVal = (typeof getBookingAmount === 'function') ? getBookingAmount(b) : (b.price || b.amount || b.service?.price || 0);

    tr.innerHTML = `
      <td>${when ? when.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : ''}</td>
      <td>${escapeHtml(customer)}</td>
      <td>${escapeHtml(carText)}</td>
      <td>${escapeHtml(serviceText)}</td>
      <td>${escapeHtml(areaText)}</td>
      <td>${fmtNgn(priceVal)}</td>
      <td><span class="status accepted">${capitalize(b.status || '')}</span></td>
    `;
    tbody.appendChild(tr);
  }
}

/* Compute canonical booking amount across different payload shapes */
function getBookingAmount(b) {
  if (!b) return 0;
  const cand =
    (b.earning != null ? b.earning
      : (b.amount != null ? b.amount
        : (b.service?.price != null ? b.service.price
          : (b.service?.amount != null ? b.service.amount
            : (b.transaction?.amount != null ? b.transaction.amount
              : 0
            )))));
  return Number(cand) || 0;
}

/* Render history rows; falls back to client cache if server doesn't provide items */
function renderHistory(items) {
  const tbody = document.querySelector('#historyTbody');
  if (!tbody) {
    console.warn('renderHistory: #historyTbody not found');
    return;
  }
  tbody.innerHTML = '';

  console.group(`renderHistory — items: ${Array.isArray(items) ? items.length : 0}`);
  console.log(items && items.slice ? items.slice(0,10) : items);
  console.groupEnd();

  if ((!items || !items.length) && Array.isArray(window._BOOKINGS_CACHE) && window._BOOKINGS_CACHE.length) {
    console.warn('renderHistory: items empty — falling back to window._BOOKINGS_CACHE for history candidates');
    const HISTORY_STATUSES = ['completed','paid','cancelled','canceled','declined'];
    items = window._BOOKINGS_CACHE.filter(b => HISTORY_STATUSES.includes((b.status||'').toLowerCase()));
    console.log('fallback items count:', items.length);
  }

  for (const b of items) {
    const status = (b && (b.status || b._status)) ? String(b.status || b._status).toLowerCase() : 'unknown';
    const statusLabel = status ? status.toUpperCase() : 'UNKNOWN';

    const dt = b && (b.completedAt ? new Date(b.completedAt) : (b.scheduledTime ? new Date(b.scheduledTime) : null));
    const tr = document.createElement('tr');

    const customer = (b && (b.userName || (b.user && b.user.name) || b.customerName)) || '';

    const tdDate = document.createElement('td'); tdDate.textContent = dt ? dt.toLocaleDateString() : '';
    const tdTime = document.createElement('td'); tdTime.textContent = dt ? dt.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '';
    const tdCust = document.createElement('td'); tdCust.textContent = customer;
    const tdCar = document.createElement('td'); tdCar.textContent = b && b.car ? `${b.car.make || ''} ${b.car.model || ''}`.trim() : (b && b.carType ? b.carType : '');
    const tdService = document.createElement('td'); tdService.textContent = b && (b.service?.name || b.serviceName) || '';
    const tdEarning = document.createElement('td');
    const earningAmount = getBookingAmount(b);
    tdEarning.textContent = fmtNgn(earningAmount);

    const tdStatus = document.createElement('td');
    const span = document.createElement('span');
    span.textContent = statusLabel;
    span.style.color = 'inherit';
    span.style.opacity = '1';
    span.style.fontWeight = '600';
    span.className = `status ${status}`;
    tdStatus.appendChild(span);

    tr.appendChild(tdDate);
    tr.appendChild(tdTime);
    tr.appendChild(tdCust);
    tr.appendChild(tdCar);
    tr.appendChild(tdService);
    tr.appendChild(tdEarning);
    tr.appendChild(tdStatus);

    tbody.appendChild(tr);
  }
}

/* ============================
   Earnings and wallet summary
   ============================ */

/* Compute recent earnings and update earnings table + summary KPIs */
function renderEarningsFromBookings(list) {
  const now = new Date();
  const sevenDaysAgo = new Date(now); sevenDaysAgo.setDate(now.getDate() - 7);
  const isInLast7 = (d) => {
    const dt = d ? new Date(d) : null; return dt && dt >= sevenDaysAgo && dt <= now;
  };

  const completed = list.filter(b => (b.status || '').toLowerCase() === 'paid');

  const getBookingAmount = (b) => {
    const cand = (b?.earning != null ? b.earning : (b?.amount != null ? b.amount : (b?.service?.price != null ? b.service.price : 0)));
    return Number(cand) || 0;
  };

  const recent = completed.filter(b => isInLast7(b.completedAt || b.scheduledTime));
  const tbody = sel('#earningsTbody');
  if (tbody) {
    tbody.innerHTML = '';
    for (const b of recent) {
      const dt = new Date(b.completedAt || b.scheduledTime || Date.now());
      const amount = getBookingAmount(b);
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>${dt.toLocaleDateString()}</td>
        <td>${dt.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</td>
        <td>${b.userName || b.user?.name || b.customerName || ''}</td>
        <td>${b.car ? `${b.car.make || ''} ${b.car.model || ''}`.trim() : (b.carType || '')}</td>
        <td>${b.service?.name || b.serviceName || ''}</td>
        <td>${fmtNgn(amount)}</td>
      `;
      tbody.appendChild(row);
    }
  }

  const totalWeek = recent.reduce((s, b) => s + getBookingAmount(b), 0);
  const cancelledWeek = list.filter(b => (b.status || '').toLowerCase() === 'cancelled' && isInLast7(b.updatedAt || b.scheduledTime)).length;

  sel('#totalEarningsWeek') && (sel('#totalEarningsWeek').textContent = fmtNgn(totalWeek));
  sel('#jobsCompletedWeek') && (sel('#jobsCompletedWeek').textContent = String(recent.length));
  sel('#jobsCancelledWeek') && (sel('#jobsCancelledWeek').textContent = String(cancelledWeek));

  hydrateWalletSummary(totalWeek);
}

/* Attempt to fetch wallet summary from API; if unavailable, derive from bookings cache */
async function hydrateWalletSummary(fallbackWeekly) {
  try {
    const r = await fetch(`${API_BASE.replace(/\/$/, '')}/wallet/summary`, { headers: authHeaders() });
    if (r.ok) {
      const w = await r.json();
      sel('#lastWithdrawal') && (sel('#lastWithdrawal').textContent = w?.lastWithdrawalDate ? new Date(w.lastWithdrawalDate).toLocaleDateString() : '—');
      sel('#walletBalance')  && (sel('#walletBalance').textContent  = fmtNgn(w?.balance));
      sel('#nextSettlement') && (sel('#nextSettlement').textContent = w?.nextSettlementDate ? new Date(w.nextSettlementDate).toLocaleDateString() : '—');
      return;
    }
  } catch (err) {
    // proceed to fallback computation
  }

  const bookings = Array.isArray(window._BOOKINGS_CACHE) ? window._BOOKINGS_CACHE : [];
  const completed = bookings.filter(b => (b.status || b._status || '').toLowerCase() === 'completed');
  const sum = completed.reduce((s, b) => s + (Number(
      b.earning ?? b.amount ?? b.service?.price ?? b.transaction?.amount ?? 0
    ) || 0), 0);

  sel('#lastWithdrawal') && (sel('#lastWithdrawal').textContent = '—');
  sel('#walletBalance') && (sel('#walletBalance').textContent = fmtNgn(fallbackWeekly ?? sum));
  sel('#nextSettlement') && (sel('#nextSettlement').textContent = '—');
}

/* ============================
   Booking actions: accept / decline flows
   ============================ */

/* Accept booking action: sends PATCH and refreshes data, with error handling */
async function acceptBookingAction(id) {
  if (!id) return;
  const card = document.querySelector(`.ajob[data-booking-id="${id}"]`);
  try {
    _SELECTED_ID = id;
    window._SELECTED_ID = id;

    if (card) card.querySelectorAll('button').forEach(btn => btn.disabled = true);
    await apiPatch(`/bookings/accept/${id}`, {});
    await loadWasherBookings();
    await loadBookingDetail(id);
    try {
      const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
      notifyUserForBookingAction(booking || id, 'accepted');
    } catch(e){ console.warn('notify after accept failed', e); }

  } catch (err) {
    const sc = err?.status || err?.statusCode || (err?.response && err.response.status) || null;
    if (sc === 409) {
      alert('Cannot accept this booking — server reports a conflict (status changed). Refreshing list.');
      await loadWasherBookings();
      return;
    }
    if (sc === 403) {
      alert('Forbidden: you are not allowed to accept this booking.');
      return;
    }
    if (!handleAuthError(err)) {
      console.error('acceptBookingAction error', err);
      alert(err?.message || 'Accept failed');
    }
  } finally {
    if (card) card.querySelectorAll('button').forEach(btn => btn.disabled = false);
  }
}

/* Decline booking action: confirm and send decline request; includes fallback messaging */
async function declineBookingAction(id) {
  if (!id) return;
  const cached = (window._BOOKINGS_CACHE || _BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
  if (cached && String(cached.status).toLowerCase() !== 'assigned') {
    if (!confirm(`Booking #${id} current status is "${cached.status}". Server typically allows decline only when status is "assigned". Attempt anyway?`)) {
      await loadBookingDetail(id);
      return;
    }
  }

  const card = document.querySelector(`.ajob[data-booking-id="${id}"]`);
  try {
    _SELECTED_ID = id;
    window._SELECTED_ID = id;

    if (card) card.querySelectorAll('button').forEach(btn => btn.disabled = true);
    await apiPatch(`/bookings/decline/${id}`, {});
    await loadWasherBookings();
    await loadBookingDetail(id);
    try {
      const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
      notifyUserForBookingAction(booking || id, 'declined');
    } catch(e){ console.warn('notify after decline failed', e); }

  } catch (err) {
    const sc = err?.status || err?.statusCode || (err?.response && err.response.status) || null;
    if (sc === 409) {
      alert('Cannot decline this booking — server reports it is not awaiting washer response. Refreshing.');
      await loadWasherBookings();
      return;
    }
    if (sc === 403) {
      alert('Forbidden: you are not the assigned washer for this booking.');
      return;
    }
    if (!handleAuthError(err)) {
      console.error('declineBookingAction error', err);
      alert(err?.message || 'Decline failed');
    }
  } finally {
    if (card) card.querySelectorAll('button').forEach(btn => btn.disabled = false);
  }
}

/* ============================
   Reviews: checking eligibility and submission
   ============================ */

/* Check whether a booking can be reviewed by the current user */
async function canUserReviewBooking(bookingId) {
  try {
    const res = await fetch(`${API_BASE.replace(/\/$/, '')}/reviews/booking/${encodeURIComponent(bookingId)}/can-review`, {
      method: 'GET',
      headers: authHeaders()
    });
    if (!res.ok) {
      return { canReview: false, reason: `Server returned ${res.status}` };
    }
    const j = await res.json();
    return j;
  } catch (err) {
    console.error('canUserReviewBooking error', err);
    return { canReview: false, reason: err?.message || 'network' };
  }
}

/* Submit a review for a booking to the backend */
async function submitBookingReview(bookingId, rating, comment) {
  try {
    const url = `${API_BASE.replace(/\/$/, '')}/reviews/booking/${encodeURIComponent(bookingId)}`;
    const payload = { rating: Number(rating), comment: comment || '' };
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const txt = await res.text().catch(()=>null);
      console.error('submitBookingReview failed', res.status, txt);
      return { ok: false, status: res.status, body: txt };
    }
    const j = await res.json().catch(()=>null);
    return { ok: true, data: j };
  } catch (err) {
    console.error('submitBookingReview error', err);
    return { ok: false, error: err };
  }
}

/* Load recent reviews for a washer and render into a compact panel */
async function loadWasherRecentReviews(washerId) {
  try {
    if (!washerId) return;
    const containerId = 'washerRecentReviews';
    let container = document.getElementById(containerId);

    const ratePanel = document.querySelector('.rate-panel');
    if (!container && ratePanel) {
      container = document.createElement('div');
      container.id = containerId;
      container.style.marginTop = '12px';
      container.style.fontSize = '.95rem';
      container.innerHTML = `<strong>Recent reviews:</strong><div class="reviews-list" style="margin-top:8px;"></div>`;
      ratePanel.appendChild(container);
    }
    if (!container) return;

    const res = await fetch(`${API_BASE.replace(/\/$/, '')}/reviews/washer/${encodeURIComponent(washerId)}`, {
      headers: authHeaders()
    });
    if (!res.ok) {
      container.querySelector('.reviews-list').innerHTML = `<div style="opacity:.8;color:#c33">Unable to load reviews (${res.status})</div>`;
      return;
    }
    const reviews = await res.json().catch(()=>[]);
    const listEl = container.querySelector('.reviews-list');
    listEl.innerHTML = '';

    if (!Array.isArray(reviews) || reviews.length === 0) {
      listEl.innerHTML = `<div style="opacity:.8">No reviews yet</div>`;
      return;
    }

    reviews.slice(0,5).forEach(rv => {
      const d = new Date(rv.createdAt || rv.updatedAt || Date.now());
      const star = '★'.repeat(Math.max(0, Math.min(5, Math.round(rv.rating || 0))));
      const node = document.createElement('div');
      node.style.padding = '8px 0';
      node.style.borderBottom = '1px solid rgba(255,255,255,0.04)';
      node.innerHTML = `<div style="font-weight:600">${escapeHtml(rv.user?.name || 'Anonymous')} <span style="color:#ffb400;margin-left:6px">${star}</span></div>
                        <div style="opacity:.85;margin-top:4px">${escapeHtml(rv.comment || '')}</div>
                        <div style="opacity:.6;font-size:.85rem;margin-top:4px">${d.toLocaleDateString()}</div>`;
      listEl.appendChild(node);
    });
  } catch (err) {
    console.error('loadWasherRecentReviews error', err);
  }
}

/* Delegated handler for leaving a review (uses prompt-based inputs in this legacy flow) */
document.addEventListener('click', async (e) => {
  const btn = e.target.closest && e.target.closest('.rate-btn, .rate-btn *');
  if (!btn) return;

  e.preventDefault();

  try {
    const me = await apiGet('/user/myProfile').catch(()=>null);
    const role = (me?.role || me?.userRole || '').toLowerCase();

    if (role !== 'user') {
      alert('Only customers (users) can leave a review for a booking. If you are a customer, please login to the customer dashboard and leave a review for the completed booking.');
      if (me?.washerId || me?.id) {
        const washerId = me.washerId ?? me.id;
        loadWasherRecentReviews(washerId);
      }
      return;
    }

    const selectedId = window._SELECTED_ID || _SELECTED_ID || (document.getElementById('detailBookingId') && document.getElementById('detailBookingId').textContent) || null;
    if (!selectedId) {
      alert('Please open the Booking Details for the booking you want to review (select an entry from your job history).');
      return;
    }

    const can = await canUserReviewBooking(selectedId);
    if (!can || !can.canReview) {
      alert(`You cannot review this booking: ${can?.reason || 'Booking may be incomplete, unpaid, or already reviewed.'}`);
      return;
    }

    let rating = prompt('Rate this booking 1 (worst) to 5 (best):', '5');
    if (rating == null) return;
    rating = Number(String(rating).trim());
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      alert('Rating must be an integer between 1 and 5.');
      return;
    }

    let comment = prompt('Optional comment (max 500 chars):', '');
    if (comment == null) comment = '';

    const res = await submitBookingReview(selectedId, rating, comment);
    if (res.ok) {
      alert('Thank you — your review has been submitted.');
      await loadBookingDetail(selectedId);
      const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(selectedId));
      const washerId = booking?.service?.washer?.id ?? booking?.washerId ?? null;
      if (washerId) loadWasherRecentReviews(washerId);
    } else {
      alert('Failed to submit review. ' + (res.status ? `Server returned ${res.status}` : (res.error?.message || 'Error')));
    }
  } catch (err) {
    console.error('Leave review handler error', err);
    alert('Could not submit review. Check console for details.');
  }
});

/* Preload washer reviews when a washer is viewing their own dashboard */
(async function tryLoadWasherSelfReviews() {
  try {
    const me = await apiGet('/user/myProfile').catch(()=>null);
    const washerId = me?.washerId ?? (me?.role && me.role.toLowerCase() === 'washer' ? me.id : null);
    if (washerId) await loadWasherRecentReviews(washerId);
  } catch (e) { }
})();

/* ============================
   Upload wiring: pick, preview, upload
   ============================ */

/* Wire input elements for file selection and upload for booking proof */
function wireUpload(id) {
  const pickBtn = document.getElementById('btnPickPhoto') || document.querySelector('[data-upload="pick"]');
  const input = document.getElementById('proofPhotoInput') || document.getElementById('fileProof') || document.querySelector('input[type="file"][name="proofPhoto"]');
  const uploadBtn = document.getElementById('btnUploadPhoto') || document.querySelector('[data-upload="submit"]');
  const preview = document.getElementById('proofPreview');

  if (!pickBtn && !input && !uploadBtn) return;

  if (pickBtn && input) pickBtn.onclick = (e) => { e.preventDefault(); input.click(); };

  if (input) {
    input.onchange = (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      if (preview && file) preview.src = URL.createObjectURL(file);
      if (uploadBtn) uploadBtn.disabled = false;
    };
  }

  if (uploadBtn && input) {
    uploadBtn.onclick = async (ev) => {
      ev.preventDefault();
      const file = input.files && input.files[0];
      if (!file) return alert('Select a file first');
      try {
        uploadBtn.disabled = true;
        const fd = new FormData();
        fd.append('photo', file);
        fd.append('bookingId', String(id));

        const res = await fetch(`${API_BASE.replace(/\/$/, '')}/bookings/${encodeURIComponent(id)}/upload`, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + (localStorage.authToken || localStorage.token || '') },
          body: fd
        });

        if (!res.ok) {
          const txt = await res.text().catch(()=>null);
          console.error('Upload failed', res.status, txt);
          alert('Upload failed: ' + res.status);
        } else {
          alert('Upload successful');
          await loadBookingDetail(id);
          await loadWasherBookings();
        }
      } catch (err) {
        console.error('Upload error', err);
        alert('Upload error: ' + (err.message || err));
      } finally {
        uploadBtn.disabled = false;
      }
    };
  }
}

/* ============================
   Status buttons wiring (arrived, complete, decline)
   ============================ */

/* Wire status control buttons and ensure previous listeners are cleared */
function wireStatusButtons(id) {
  if (!id) return;

  function clearHandlers(el) {
    if (!el) return;
    const cloned = el.cloneNode(true);
    el.parentNode && el.parentNode.replaceChild(cloned, el);
    return cloned;
  }

  let btnArr = sel('#btnArrived');
  let btnDone = sel('#btnComplete') || sel('#btnDone');
  let btnDecl = sel('#btnDecline');

  btnArr = clearHandlers(btnArr) || sel('#btnArrived');
  btnDone = clearHandlers(btnDone) || sel('#btnComplete') || sel('#btnDone');
  btnDecl = clearHandlers(btnDecl) || sel('#btnDecline');

  if (btnArr) {
    btnArr.disabled = false;
    btnArr.addEventListener('click', async () => {
      try {
        btnArr.disabled = true;
        try {
          await apiPatch(`/bookings/arrived/${id}`, {});
        } catch (err1) {
          await apiPatch(`/bookings/status/${id}`, { status: 'arrived' });
        }
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'ARRIVED';
        await loadWasherBookings();
        await loadBookingDetail(id);
        try {
          const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
          notifyUserForBookingAction(booking || id, 'arrived');
        } catch(e){ console.warn('notify after arrived failed', e); }
      } catch (err) {
        if (!handleAuthError(err)) {
          console.error('Arrived action failed', err);
          alert('Could not mark as arrived: ' + (err?.message || err?.status || 'error'));
        }
      } finally { btnArr.disabled = false; }
    });
  }

  if (btnDone) {
    btnDone.disabled = false;
    btnDone.addEventListener('click', async () => {
      try {
        btnDone.disabled = true;
        await apiPatch(`/bookings/completed/${id}`, {});
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'COMPLETED';
        await loadWasherBookings();
        await loadBookingDetail(id);
        try {
          const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
          notifyUserForBookingAction(booking || id, 'completed');
        } catch (e) { console.warn('notify after complete failed', e); }
      } catch (err) {
        if (!handleAuthError(err)) {
          console.error('Complete action failed', err);
          alert('Could not mark complete: ' + (err?.message || err?.status || 'error'));
        }
      } finally { btnDone.disabled = false; }
    });
  }

  if (btnDecl) {
    btnDecl.disabled = false;
    btnDecl.addEventListener('click', async () => {
      try {
        if (!confirm('Are you sure you want to decline this job?')) return;
        btnDecl.disabled = true;
        await apiPatch(`/bookings/decline/${id}`, {});
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'DECLINED';
        await loadWasherBookings();
        await loadBookingDetail(id);
      } catch (err) {
        if (!handleAuthError(err)) {
          console.error('Decline action failed', err);
          const sc = err?.status || err?.statusCode || (err?.response && err.response.status) || null;
          if (sc === 409) {
            alert('Cannot decline: booking status conflict. Refreshing list.');
            await loadWasherBookings();
            await loadBookingDetail(id);
            return;
          }
          alert('Could not decline booking: ' + (err?.message || sc || 'error'));
        }
      } finally { btnDecl.disabled = false; }
    });
  }
}

/* ============================
   Fallback delegate for detail buttons
   ============================ */

/* Attach fallback listeners to ensure actions exist even if markup varies */
(function attachDetailButtonsFallback() {
  if (window.__detail_buttons_fallback_attached) return;
  window.__detail_buttons_fallback_attached = true;

  document.body.addEventListener('click', async (ev) => {
    const target = ev.target;
    const btn = target.closest && target.closest('#btnComplete, #btnDecline, #btnArrived');
    if (!btn) return;

    const id = window._SELECTED_ID || _SELECTED_ID || (btn.dataset && btn.dataset.id) || null;
    if (!id) {
      console.warn('No booking selected — cannot perform detail action.');
      return;
    }

    try {
      btn.disabled = true;

      if (btn.id === 'btnComplete') {
        try {
          await apiPatch(`/bookings/completed/${id}`, {});
        } catch (err) {
          try { await apiPatch(`/bookings/status/${id}`, { status: 'completed' }); } catch(e){ throw err; }
        }
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'COMPLETED';
        await loadWasherBookings();
        await loadBookingDetail(id);
        try {
          const booking = (window._BOOKINGS_CACHE || []).find(x => String(x.id) === String(id));
          notifyUserForBookingAction(booking || id, 'completed');
        } catch (e) { console.warn('notify after complete (fallback) failed', e); }
        return;
      }

      if (btn.id === 'btnDecline') {
        if (!confirm('Are you sure you want to decline this job?')) return;
        try {
          await apiPatch(`/bookings/decline/${id}`, {});
        } catch (err) {
          const sc = err?.status || err?.statusCode || (err?.response && err.response.status) || null;
          if (sc === 409) {
            alert('Cannot decline: booking status conflict. Refreshing list.');
            await loadWasherBookings();
            await loadBookingDetail(id);
            return;
          }
          if (sc === 403) {
            alert('Forbidden: you are not the assigned washer for this booking.');
            return;
          }
          throw err;
        }
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'DECLINED';
        await loadWasherBookings();
        await loadBookingDetail(id);
        return;
      }

      if (btn.id === 'btnArrived') {
        try {
          await apiPatch(`/bookings/arrived/${id}`, {});
        } catch (err) {
          try { await apiPatch(`/bookings/status/${id}`, { status: 'arrived' }); } catch(e){ throw err; }
        }
        if (sel('#detailStatus')) sel('#detailStatus').textContent = 'ARRIVED';
        await loadWasherBookings();
        await loadBookingDetail(id);
        return;
      }
    } catch (err) {
      if (!handleAuthError(err)) {
        console.error('Detail button action failed', err);
        alert(err?.message || 'Action failed — check console for details.');
      }
    } finally {
      btn.disabled = false;
    }
  });
})();

/* ============================
   Delegate for card actions (accept, decline, details)
   ============================ */

/* Attach a single delegated listener for card actions to avoid multiple bindings */
function attachDelegateOnce() {
  if (_DELEGATE_ATTACHED) return;
  _DELEGATE_ATTACHED = true;

  document.body.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    e.preventDefault();

    const action = btn.dataset.action;
    const id = btn.dataset.id || btn.closest('.ajob')?.dataset.bookingId;
    if (!action || !id) return;

    try {
      if (action === 'accept') {
        if (confirm(`Accept booking #${id}?`)) await acceptBookingAction(id);
        return;
      }
      if (action === 'decline') {
        if (confirm(`Decline booking #${id}?`)) await declineBookingAction(id);
        return;
      }
      if (action === 'showCard' || action === 'details') {
        await loadBookingDetail(id);
        return;
      }
      if (action === 'complete') {
        await apiPatch(`/bookings/completed/${id}`, {});
        await loadWasherBookings();
        await loadBookingDetail(id);
        return;
      }
    } catch (err) {
      if (!handleAuthError(err)) alert(err.message || 'Action failed');
    }
  });
}

/* ============================
   KPI calculation and top-actions wiring
   ============================ */

/* Helper to format a date key 'YYYY-MM-DD' for KPI grouping */
function _todayKey(d = new Date()) {
  const dt = new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/* Update KPI widgets on the page: earnings, completed, pending (uses bookings cache or API) */
async function updateKPIs() {
  try {
    let bookings = Array.isArray(window._BOOKINGS_CACHE) ? window._BOOKINGS_CACHE : [];
    if (!bookings || !bookings.length) {
      try {
        const resp = await fetch(`${API_BASE.replace(/\/$/, '')}/bookings/washer/bookings?page=1&limit=50`, { headers: authHeaders() });
        if (resp.ok) {
          const j = await resp.json().catch(()=>null);
          bookings = Array.isArray(j?.bookings) ? j.bookings.map(normalizeBooking) : bookings;
          if (Array.isArray(bookings)) window._BOOKINGS_CACHE = bookings;
        }
      } catch (e) { }
    }

    const todayKey = _todayKey();
    const completedStatuses = ['completed','done','paid'];
    const pendingStatuses = ['pending','available','requested','created','new'];

    const bookingDateKey = (b) => {
      const dt = b?.completedAt ?? b?.updatedAt ?? b?.scheduledTime ?? b?.scheduled_date ?? null;
      if (!dt) return null;
      try {
        return _todayKey(new Date(dt));
      } catch (e) { return null; }
    };

    let completedToday = 0;
    let earningsToday = 0;
    let pendingToday = 0;

    for (const b of (bookings || [])) {
      const status = String((b.status || b._status || b.bookingStatus || '').toLowerCase()).trim();
      const dKey = bookingDateKey(b);

      if (completedStatuses.includes(status) && dKey === todayKey) {
        completedToday++;
        earningsToday += Number(getBookingAmount ? getBookingAmount(b) : (b.amount || b.service?.price || 0)) || 0;
      }

      if (dKey === todayKey && pendingStatuses.includes(status)) {
        pendingToday++;
      }

      if (dKey === todayKey && ['assigned','accepted','confirmed','in-progress','arrived'].includes(status)) {
        pendingToday++;
      }
    }

    const kpiEls = Array.from(document.querySelectorAll('.kpis .kpi'));
    if (kpiEls && kpiEls.length >= 3) {
      const todayEl = kpiEls[0].querySelector('h3');
      if (todayEl) todayEl.textContent = fmtNgn(earningsToday);

      const compEl = kpiEls[1].querySelector('h3');
      if (compEl) compEl.textContent = String(completedToday);

      const pendEl = kpiEls[2].querySelector('h3');
      if (pendEl) pendEl.textContent = String(pendingToday);
    } else {
      const allH3 = Array.from(document.querySelectorAll('.kpis h3'));
      if (allH3.length >= 3) {
        allH3[0].textContent = fmtNgn(earningsToday);
        allH3[1].textContent = String(completedToday);
        allH3[2].textContent = String(pendingToday);
      }
    }
  } catch (err) {
    console.error('updateKPIs error', err);
  }
}

/* Wire top-action buttons that navigate to sections (Available, Today, History) */
function bindTopActionButtons() {
  const buttons = Array.from(document.querySelectorAll('.top-actions .pill-btn'));
  if (!buttons || !buttons.length) return;

  for (const btn of buttons) {
    const txt = (btn.textContent || '').toLowerCase();
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (txt.includes('available')) {
        const el = document.querySelector('#availableJobsList') || document.querySelector('.available');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); const first = el.querySelector('.ajob'); if (first) first.focus?.(); }
      } else if (txt.includes('today')) {
        const el = document.querySelector('#scheduleTbody') || document.querySelector('.schedule');
        if (el) { el.closest?.('section')?.scrollIntoView({ behavior:'smooth', block:'start' }); const first = document.querySelector('#scheduleTbody tr'); if (first) first.focus?.(); }
      } else if (txt.includes('history')) {
        const el = document.querySelector('#historyTbody') || document.querySelector('.history');
        if (el) { el.closest?.('section')?.scrollIntoView({ behavior:'smooth', block:'start' }); const first = document.querySelector('#historyTbody tr'); if (first) first.focus?.(); }
      }
    });
  }
}

/* Auto-refresh hook for KPIs that patches into loadWasherBookings when present */
(function _kpi_auto_refresh_attach() {
  setTimeout(updateKPIs, 350);

  if (typeof loadWasherBookings === 'function') {
    const original = loadWasherBookings;
    loadWasherBookings = async function patchedLoadWasherBookings(...args) {
      const res = await original.apply(this, args);
      setTimeout(() => updateKPIs(), 120);
      return res;
    };
  }

  window.updateKPIs = updateKPIs;
})();

document.addEventListener('DOMContentLoaded', () => {
  bindTopActionButtons();
  setTimeout(() => updateKPIs(), 500);
});

/* ============================
   Notification helpers: in-app + push
   ============================ */

/* Create in-app notification for a specific user via backend endpoint */
async function createInAppNotificationForUser(userId, title, message, type = 'BOOKING') {
  if (!userId) return null;
  try {
    const body = { userId: Number(userId), title: String(title || '').slice(0,200), message: String(message || '').slice(0,1000), type };
    return await apiPost(`/notifications/notify/${encodeURIComponent(userId)}`, body);
  } catch (err) {
    console.warn('createInAppNotificationForUser failed', err);
    return null;
  }
}

/* Attempt to send push notification if device token is available in booking payload */
async function sendPushIfAvailable(booking, title, bodyMessage) {
  try {
    if (!booking) return null;
    const user = booking.user || booking.customer || booking.customerUser || booking.customerInfo || null;
    const deviceId = (user && (user.deviceId || user.deviceToken || user.fcmToken || user.pushToken)) || booking.deviceId || booking.deviceToken || null;
    if (!deviceId) return null;

    const payload = { title: String(title || ''), body: String(bodyMessage || ''), deviceId: String(deviceId) };
    return await apiPost('/notifications/send', payload);
  } catch (err) {
    console.warn('sendPushIfAvailable failed', err);
    return null;
  }
}

/* Compose notification content and deliver via in-app + push channels */
async function notifyUserForBookingAction(bookingOrId, action) {
  try {
    let booking = null;
    if (!bookingOrId) return;
    if (typeof bookingOrId === 'object') booking = bookingOrId;
    else {
      booking = (window._BOOKINGS_CACHE || []).find(b => String(b.id) === String(bookingOrId));
      if (!booking) {
        try { const r = await apiGet(`/bookings/${encodeURIComponent(bookingOrId)}`); booking = (r?.booking || r) || booking; } catch(e){ }
      }
    }
    if (!booking) return;

    const bookingId = booking.id ?? booking.bookingId ?? booking.code ?? '—';
    const userId = booking.user?.id ?? booking.userId ?? booking.customerId ?? booking.customer?.id;
    if (!userId) return;

    const washerName = booking.service?.washer?.name || booking.washer?.name || booking.washerName || (await (async () => {
      try {
        const me = await apiGet('/user/myProfile').catch(()=>null);
        return me?.name || me?.fullName || null;
      } catch (e) { return null; }
    })()) || 'a washer';

    let title = '';
    let message = '';
    let type = 'BOOKING';

    if (action === 'accepted') {
      title = 'Booking accepted';
      message = `Your booking #${bookingId} has been accepted by ${washerName}. They'll be on their way.`;
      type = 'BOOKING_ACCEPTED';
    } else if (action === 'declined') {
      title = 'Booking declined';
      message = `Your booking #${bookingId} was declined by the washer. We're finding alternatives for you.`;
      type = 'NEW_BOOKING';
    } else if (action === 'arrived') {
      title = 'Washer arriving';
      message = `${washerName} is arriving for your booking #${bookingId}.`;
      type = 'WASHER_ARRIVING';
    } else if (action === 'completed') {
      title = 'Booking completed';
      message = `Your booking #${bookingId} is complete. Thank you for using DripHaven.`;
      type = 'COMPLETED';
    } else {
      title = `Booking update (#${bookingId})`;
      message = `Status updated: ${String(booking.status || action || '').toUpperCase()}`;
    }

    createInAppNotificationForUser(userId, title, message, type).catch(e => console.warn('in-app notify error', e));
    sendPushIfAvailable(booking, title, message).catch(e => console.warn('push notify error', e));
  } catch (err) {
    console.error('notifyUserForBookingAction error', err);
  }
}

/* ============================
   Initialization and boot
   ============================ */

/* Main initialization sequence: requires auth token presence, loads profile, services, bookings, notifications */
async function init() {
  const token = localStorage.getItem(tokenKey) || localStorage.getItem('authToken') || localStorage.getItem('token');
  if (!token) { window.location.href = 'index.html#login'; return; }

  await loadProfile();
  await loadWasherServices();
  await loadWasherBookings();
  await loadNotifications();

  const addServiceBtn = document.getElementById('btnAddService');
  if (addServiceBtn) addServiceBtn.addEventListener('click', e => { e.preventDefault(); addServiceFlow(); });

  /* Synchronize avatar across tabs and respond to custom events */
  (function avatarSync() {
    const avatarImg = document.getElementById('washerAvatar');
    const stored = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (avatarImg && stored) { avatarImg.onerror = () => { avatarImg.onerror = null; avatarImg.src = AVATAR_PLACEHOLDER; }; avatarImg.src = stored; }
    window.addEventListener('storage', ev => { if (ev.key === AVATAR_STORAGE_KEY && avatarImg) avatarImg.src = ev.newValue || AVATAR_PLACEHOLDER; });
    window.addEventListener('avatar:updated', e => { const url = e?.detail?.url; if (avatarImg) avatarImg.src = url || AVATAR_PLACEHOLDER; });
  })();
}

document.addEventListener('DOMContentLoaded', init);
