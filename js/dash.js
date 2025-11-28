// dash.js
// Dashboard client script — orchestrates profile, notifications, services, bookings,
// payments, reviews, maps and related UI behaviors. Designed to be resilient to
// varying backend response shapes and to operate alongside legacy helpers.


// -----------------------------
// Configuration and external helpers (sourced from config.js)
// -----------------------------
const API_BASE         = window.API_BASE ?? 'https://drip-haven.onrender.com/v1';
const apiGet           = window.apiGet;
const apiPost          = window.apiPost;
const apiPatch         = window.apiPatch;
const apiUpload        = window.apiUpload;
const authHeaders      = window.authHeaders;
const AVATAR_STORAGE_KEY = 'profileAvatarUrl';
const AVATAR_PLACEHOLDER = window.AVATAR_PLACEHOLDER ?? 'assets/images/user-sign-icon-front-side.jpg';


// -----------------------------
// Lightweight DOM & utility helpers
// -----------------------------
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function requireSession() {
  // Ensure an auth token exists; otherwise redirect to login.
  const t = localStorage.getItem('authToken') || localStorage.getItem('token');
  if (!t) {
    alert('Please login to access your dashboard.');
    window.location.href = 'index.html#login';
    throw new Error('No session token');
  }
}

function getRole() {
  // Read cached user role from localStorage; default to 'user'.
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    return u?.role || 'user';
  } catch { return 'user'; }
}
function getUser() {
  // Return cached user object (best-effort).
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch { return {}; }
}
function nameFromUser(u) {
  // Derive a display name from available profile fields.
  if (!u) return 'User';
  if (u.name) return u.name;
  if (u.fullName) return u.fullName;
  if (u.email) return u.email.split('@')[0];
  return 'User';
};
function escapeHtml(s='') {
  // Minimal HTML-escape utility to prevent markup injection in rendered strings.
  return s.replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}
function formatTime(ts) {
  // Convert timestamp to locale string; return empty string for invalid values.
  const d = new Date(ts);
  return isNaN(d) ? '' : d.toLocaleString();
}
function setAvatarSrc(imgEl, src) {
  // Set avatar image src with placeholder fallback on error.
  if (!imgEl) return;
  imgEl.onerror = () => { imgEl.src = AVATAR_PLACEHOLDER; };
  imgEl.src = src || AVATAR_PLACEHOLDER;
}
function fileToDataUrl(file) {
  // Convert File to DataURL (promise-based).
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}
function toIsoDateTime(raw) {
  // Convert a local-datetime-like string to ISO format; return null on failure.
  try {
    const d = new Date(raw);
    return d.toISOString();
  } catch { return null; }
}


// -----------------------------
// DOM references used across the module
// -----------------------------
const roleLabel   = $('#roleLabel');
const welcomeEl   = $('#welcome');
const avatarEl    = $('#avatar');
const avatarFileEl= $('#avatarFile');


// -----------------------------
// Profile loading & avatar synchronization
// -----------------------------
async function loadProfile() {
  // Fetch current profile and update welcome text and avatar.
  try {
    const me = await apiGet('/user/myProfile');
    const name = nameFromUser(me);
    if (welcomeEl) welcomeEl.textContent = name;

    const stored = localStorage.getItem(AVATAR_STORAGE_KEY) || localStorage.getItem('avatarDataUrl');
    const url =
      me?.profilePictureUrl ||
      me?.avatarUrl ||
      me?.photoURL ||
      me?.avatar ||
      me?.image ||
      stored ||
      AVATAR_PLACEHOLDER;

    if (avatarEl) setAvatarSrc(avatarEl, url);

    // Keep local storage synchronized with latest backend-provided avatar URL.
    if (url && url !== stored) {
      try { localStorage.setItem(AVATAR_STORAGE_KEY, url); } catch {}
    }
  } catch (e) {
    console.warn('Profile load failed:', e.message);
  }
}


// -----------------------------
// Notifications: normalization, rendering and badge control
// -----------------------------
const notifList  = document.getElementById('notif-list'); // <div id="notif-list">
const notifBadge = document.getElementById('notifDot');    // <span id="notifDot">

function setBadge(n) {
  // Update unread notifications badge (compact display).
  if (!notifBadge) return;
  const v = Number(n || 0);
  notifBadge.textContent = v > 99 ? '99+' : String(v);
  notifBadge.style.display = v > 0 ? 'inline-block' : 'none';
}

function normalizeList(payload) {
  // Normalize various notification response shapes to a plain array.
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.notifications)) return payload.notifications;
  if (payload && Array.isArray(payload.data)) return payload.data;
  return [];
}

function formatTimeShort(t) {
  // Render a short localized time (e.g., "3:45 PM").
  const d = new Date(t);
  if (isNaN(d)) return '';
  let h = d.getHours(), m = d.getMinutes().toString().padStart(2,'0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

function isToday(t){
  // True when timestamp corresponds to today's date.
  const d = new Date(t), now = new Date();
  return d.getFullYear()===now.getFullYear() &&
         d.getMonth()===now.getMonth() &&
         d.getDate()===now.getDate();
}

function renderNotifications(items) {
  // Render a short list of notifications in the notifications card.
  const root = document.getElementById('notif-list');
  if (!root) return;
  root.innerHTML = '';

  if (!items.length) {
    root.innerHTML = `<div class="notif-empty">No notifications yet.</div>`;
    return;
  }

  // Prefer to show today's notifications first (as a compact preview).
  const todays = items.filter(n => isToday(n.createdAt || n.time || n.date || Date.now()));

  (todays.length ? todays : items.slice(0, 4)).forEach(n => {
    const msg = n.message ?? n.body ?? n.title ?? 'Notification';
    const when = n.createdAt ?? n.time ?? n.date ?? Date.now();

    const row = document.createElement('div');
    row.className = 'notif-pill';
    row.innerHTML = `
      <div class="ico">🔔</div>
      <div class="txt"><q>${escapeHtml(msg)}</q></div>
      <div class="time">${formatTimeShort(when)}</div>
    `;
    root.appendChild(row);
  });
}

async function loadUnreadCount() {
  // Fetch unread count and update badge.
  try {
    const res = await apiGet('/notifications/unread-count');
    const n = Number(res?.count ?? res?.unread ?? res ?? 0);
    setBadge(n);
  } catch (e) {
    setBadge(0);
  }
}

async function loadNotifications() {
  // Fetch notifications list and render, then refresh unread count.
  try {
    const raw = await apiGet('/notifications');
    const list = normalizeList(raw);
    renderNotifications(list);
  } catch (e) {
    renderNotifications([]);
  } finally {
    loadUnreadCount();
  }
}

// Optional "Mark all as read" button behavior
const markAllBtn = document.getElementById('markAllRead');
if (markAllBtn) {
  markAllBtn.addEventListener('click', async () => {
    try {
      await apiPatch('/notifications/read-all', {});
      await loadNotifications();
    } catch {}
  });
}


// -----------------------------
// Services: catalog rendering
// -----------------------------
async function loadServices() {
  // Load list of active services and render into #servicesList.
  try {
    const res = await apiGet('/services/active');
    const list = Array.isArray(res) ? res : (res?.services || res?.data || []);
    const box  = $('#servicesList');
    if (!box) return;
    box.innerHTML = '';
    list.forEach(svc => {
      const div = document.createElement('div');
      div.className = 'service-item';
      div.innerHTML = `
        <div class="service-name">${escapeHtml(svc.name || 'Service')}</div>
        <div class="service-meta">NGN ${Number(svc.price || 0).toLocaleString()}</div>
      `;
      box.appendChild(div);
    });
  } catch (e) {
    console.warn('Services failed:', e.message);
  }
}


// -----------------------------
// Cars: load and render
// -----------------------------
async function loadCars() {
  // Fetch user's vehicles and render into #carsList.
  try {
    const res = await apiGet('/cars');
    const list = Array.isArray(res) ? res : (res?.cars || []);
    const box  = $('#carsList');
    if (!box) return;
    box.innerHTML = '';
    list.forEach(car => {
      const div = document.createElement('div');
      div.className = 'car-item';
      div.innerHTML = `
        <div class="car-name">${escapeHtml(car.make || '')} ${escapeHtml(car.model || '')}</div>
        <div class="car-meta">${escapeHtml(car.plateNumber || '')}</div>
      `;
      box.appendChild(div);
    });
  } catch (e) {
    console.warn('Cars failed:', e.message);
  }
}


// -----------------------------
// Bookings: list, create and helpers
// -----------------------------
async function loadMyBookings() {
  // Fetch user's bookings and render via renderMyBookings.
  try {
    const res = await apiGet('/bookings/myBooking');
    const list = Array.isArray(res) ? res : (res?.bookings || []);
    renderMyBookings(list);
  } catch (e) {
    console.error('myBooking:', e.message);
    renderMyBookings([]);
  }
}

async function createBooking(payload) {
  // Create a booking using the backend endpoint (payload shape documented in comments).
  return apiPost('/bookings/create', payload);
}

async function resolveBookingAmount(b) {
  // Determine booking amount by inspecting multiple possible fields or fetching service.
  if (Number(b?.amount)) return Number(b.amount);
  if (Number(b?.price)) return Number(b.price);
  if (Number(b?.service?.price)) return Number(b.service.price);

  const svcId = b?.service?.id ?? b?.serviceId;
  if (!svcId) return 0;

  try {
    const svc = await apiGet(`/services/${svcId}`); // adapt path if needed
    const price = Number(svc?.price || svc?.data?.price || 0);
    return price;
  } catch (e) {
    console.warn('Failed to load service price', svcId, e);
    return 0;
  }
}


/**
 * Render bookings list into #bookings-list
 * Expects `list` to be an array of booking objects (or empty).
 */
async function renderMyBookings(list) {
  const box = $('#bookings-list');
  if (!box) return;
  box.innerHTML = '';

  if (!Array.isArray(list) || list.length === 0) {
    box.innerHTML = `
      <div style="opacity:.6;font-size:.9rem;">
        No bookings yet.
      </div>`;
    return;
  }

  // Render booking cards/rows
  list.forEach(b => {
    const serviceName =
      b?.service?.name ||
      b?.serviceName ||
      'Service';

    const status = (b?.status || 'Upcoming');
    const scheduledRaw = b?.scheduledTime || b?.date || b?.createdAt || null;

    let prettyDate = '';
    let prettyTime = '';
    if (scheduledRaw) {
      const d = new Date(scheduledRaw);
      if (!isNaN(d)) {
        prettyDate = d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
        prettyTime = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(' ', '');
      }
    }

    const amount = Number(b?.amount) || Number(b?.service?.price) || Number(b?.price) || 0;
    const serviceId = b?.service?.id ?? b?.serviceId ?? null;
    const bookingId = b?.id ?? b?.bookingId ?? null;

    const div = document.createElement('div');
    div.className = 'booking-block';
    div.innerHTML = `
      <div class="booking-left">
        <div class="booking-status-pill">${escapeHtml(String(status))}</div>
        <div class="booking-service">${escapeHtml(serviceName)}</div>
        <div class="booking-time">${escapeHtml(prettyTime || '')}${prettyDate ? ' • ' + escapeHtml(prettyDate) : ''}</div>
      </div>

      <div class="booking-meta">

        <div class="btn-row">

          ${
            (String(status || '').toLowerCase() !== 'paid' && serviceId)
              ? `<button class="btn btn-primary pay-btn" data-service-id="${escapeHtml(String(serviceId))}" data-booking-id="${escapeHtml(String(bookingId || ''))}" data-amount="${escapeHtml(String(amount || 0))}">Pay</button>`
              : `<span style="opacity:.85;font-size:.95rem;">${escapeHtml(String(status))}</span>`
          }
        </div>
      </div>
    `;

    // Append booking block to the list
    box.appendChild(div);

    // Optional details button wiring (navigates to booking details if available)
    const detailsBtn = div.querySelector('.view-details');
    if (detailsBtn) {
      detailsBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        const id = detailsBtn.getAttribute('data-booking-id');
        if (!id) return alert('Booking id missing');
        window.location.href = `booking-details.html?id=${encodeURIComponent(id)}`;
      });
    }

    // Pay action wiring
    const payBtn = div.querySelector('.pay-btn');
    if (payBtn) {
      payBtn.addEventListener('click', async (ev) => {
        ev.preventDefault();

        const bId = payBtn.getAttribute('data-booking-id');
        if (!bId) return alert('Booking id missing');

        // UI guard: show progress state
        payBtn.setAttribute('aria-busy', 'true');
        const prevText = payBtn.textContent;
        payBtn.textContent = 'Initializing…';

        // Open a blank tab immediately to avoid popup blocking by browsers
        let checkoutWindow = null;
        try { checkoutWindow = window.open('', '_blank'); }
        catch (err) { checkoutWindow = null; }

        try {
          // Call approve endpoint (responsibility: return payment initiation data)
          const result = await approveAndInitPayment({ bookingId: bId });

          if (!result || !result.url) {
            if (checkoutWindow && !checkoutWindow.closed) try { checkoutWindow.close(); } catch (_) {}
            throw new Error('Payment URL not returned.');
          }

          // Navigate blank tab to checkout URL or open new tab
          try {
            if (checkoutWindow && !checkoutWindow.closed) {
              checkoutWindow.location.href = result.url;
              checkoutWindow.focus();
            } else {
              window.open(result.url, '_blank');
              alert('Popup may have been blocked — a new tab was opened. Complete payment there.');
            }
          } catch (err) {
            window.open(result.url, '_blank');
          }

          const txRef = result.reference || null;

          // Fast-path: attempt immediate verification if reference available
          if (txRef) {
            try {
              await apiGet(`/transaction/callback?reference=${encodeURIComponent(txRef)}`).catch(()=>null);
              await apiPatch(`/bookings/verify?payload=${encodeURIComponent(txRef)}`).catch(()=>null);
            } catch (e) {
              console.warn('Active verification attempt failed (will fallback to polling):', e);
            }
          }

          // Polling fallback: periodically check booking status (short-lived)
          let attempts = 0;
          const maxAttempts = 12; // ~60 seconds
          const pollIntervalMs = 5000;

          const checkPaymentStatus = async () => {
            attempts++;
            try {
              const refreshed = await apiGet(`/bookings/${encodeURIComponent(bId)}`);
              const booking = refreshed?.booking || refreshed || {};
              const pStatus = String(booking?.paymentStatus || '').toLowerCase();
              const sStatus = String(booking?.status || '').toLowerCase();

              if (pStatus === 'authorized' || pStatus === 'paid' || sStatus === 'paid') {
                // -- Post-payment actions: verification, UI refresh, notifications, event emission --

                // 1) Best-effort server-side verification
                if (txRef) {
                  try {
                    await apiPatch(`/bookings/verify?payload=${encodeURIComponent(txRef)}`);
                  } catch (e) {
                    console.warn("Verify retry failed (non-fatal):", e);
                  }
                }

                // 2) Refresh bookings UI
                try {
                  if (typeof loadMyBookings === "function") {
                    await loadMyBookings();
                  }
                } catch (e) {
                  console.warn("loadMyBookings failed:", e);
                }

                // 3) Create in-app notification using backend endpoint (best-effort)
                try {
                  const user = getUser();
                  const userId = user?.id || user?.userId;
                  if (userId) {
                    await apiPost(`/notifications/notify/${userId}`, {
                      userId,
                      title: "Payment Completed",
                      message: `Payment for booking #${bId} was successful. You can now leave a review.`,
                      type: "PAYMENT"
                    }).catch((err) => console.warn("Notification error:", err));
                  }
                } catch (e) {
                  console.warn("Notification create error:", e);
                }

                // 4) Refresh notification list/badge
                try {
                  if (typeof loadNotifications === "function") {
                    await loadNotifications();
                  }
                } catch (e) {}

                // 5) Emit booking:paid event so other modules react (e.g., reviews)
                try {
                  window.dispatchEvent(new CustomEvent("booking:paid", { detail: { bookingId: bId } }));
                } catch (e) {}

                // 6) User-visible confirmation
                alert("Payment completed successfully! You can now leave a review.");

                return;
              }

              // Occasionally retry server-side verify if reference present
              if (txRef && attempts % 3 === 0) {
                await apiGet(`/transaction/callback?reference=${encodeURIComponent(txRef)}`).catch(()=>null);
                await apiPatch(`/bookings/verify?payload=${encodeURIComponent(txRef)}`).catch(()=>null);
              }
            } catch (err) {
              console.warn('Payment poll error:', err);
            }

            if (attempts < maxAttempts) {
              setTimeout(checkPaymentStatus, pollIntervalMs);
            } else {
              alert('Payment verification taking longer than expected. Please refresh bookings later.');
            }
          };

          // start polling after a short delay to give provider time to process
          setTimeout(checkPaymentStatus, 3000);

        } catch (err) {
          console.error('Payment init failed', err);
          alert('Could not start payment: ' + (err?.message || String(err)));
        } finally {
          payBtn.removeAttribute('aria-busy');
          payBtn.textContent = prevText || 'Pay';
        }
      });
    }
  }); // end list.forEach
}


// -----------------------------
// Approve booking and return payment initiation data
// -----------------------------
/**
 * Call booking approve endpoint and return payment url + reference.
 * Does NOT open the URL — caller must handle navigation.
 *
 * @param {{ bookingId: string|number }} opts
 * @returns {Promise<{ url: string, reference: string|null, raw: any }>}
 */
async function approveAndInitPayment({ bookingId }) {
  if (!bookingId) throw new Error('Missing bookingId');

  try {
    // Call approve endpoint; response shape may vary.
    const res = await apiPatch(`/bookings/approve/${encodeURIComponent(bookingId)}`, {});
    console.log('approve response (raw):', res);

    // Normalize transaction object from multiple possible shapes
    const tx = res?.transaction || res?.data?.transaction || res?.data || res;

    const authCandidates = [
      tx?.paymentLink,
      tx?.payment_link,
      tx?.payment_link_url,
      tx?.authorization_url,
      tx?.authorizationUrl,
      tx?.data?.authorization_url,
      tx?.data?.data?.authorization_url,
      tx?.auth_url
    ];

    const authUrl = authCandidates.find(u => typeof u === 'string' && u.trim().length > 0);

    if (!authUrl) {
      console.warn('approve response (no payment URL):', res);
      const bookingStatus = res?.booking?.status || (res?.data?.booking && res.data.booking.status);
      if (bookingStatus && bookingStatus.toLowerCase() !== 'completed') {
        throw new Error('Booking status is "' + bookingStatus + '". Payment starts only after status is "completed".');
      }
      throw new Error('No payment URL returned from approve endpoint.');
    }

    // Extract reference if available
    const reference =
      tx?.transactionReference ||
      tx?.reference ||
      tx?.transaction_ref ||
      res?.transaction?.transactionReference ||
      res?.transactionReference ||
      null;

    return { url: authUrl, reference, raw: res };
  } catch (err) {
    console.error('approveAndInitPayment failed', err);
    const msg = err?.message || String(err);
    throw new Error('Payment start failed: ' + msg);
  }
}


// -----------------------------
// Booking form options population (services, vehicles, times)
// -----------------------------
async function populateBookingFormOptions() {
  const form = $('#book-form');
  if (!form) return;

  const serviceSel = form.querySelector('select[name="service"]');
  const carSel     = form.querySelector('select[name="vehicle"]');
  const timeSel    = form.querySelector('select[name="time"]');

  // 1) Load services (value must be serviceId)
  try {
    const svcRes = await apiGet('/services/active');
    const services = Array.isArray(svcRes) ? svcRes : (svcRes?.services || svcRes?.data || []);
    if (serviceSel) {
      serviceSel.innerHTML = `<option value="">Select Service</option>` +
        services.map(s => `<option value="${s.id}">${escapeHtml(s.name)} — NGN ${Number(s.price||0).toLocaleString()}</option>`).join('');
    }
  } catch (e) { /* leave defaults if fetch fails */ }

  // 2) Load vehicles (value must be carId)
  try {
    const carRes = await apiGet('/cars');
    const cars = Array.isArray(carRes) ? carRes : (carRes?.cars || []);
    if (carSel) {
      carSel.innerHTML = `<option value="">Select Vehicle</option>` +
        cars.map(c => `<option value="${c.id}">${escapeHtml(c.make)} ${escapeHtml(c.model)} ${c.plateNumber ? '• '+escapeHtml(c.plateNumber):''}</option>`).join('');
    }
  } catch (e) { /* leave defaults if fetch fails */ }

  // 3) Time slot options: left as friendly choices or replaceable with datetime input
  if (timeSel && !timeSel.querySelector('option[value]')) {
    // keep default Morning/Afternoon/Evening if provided in HTML
  }
}


// -----------------------------
// Add Car form behavior (create vehicle)
 // -----------------------------
(function wireAddCarForm() {
  const form = document.getElementById('add-car-form');
  const resetBtn = document.getElementById('addCarReset');
  const statusEl = document.getElementById('addCarStatus');

  if (!form) return;

  const setStatus = (txt, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = txt || '';
    statusEl.style.color = isError ? '#b91c1c' : '';
  };

  resetBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    form.reset();
    setStatus('');
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    setStatus('Saving…');

    // collect values
    const fd = new FormData(form);
    const make = String(fd.get('make') || '').trim();
    const model = String(fd.get('model') || '').trim();
    const plateNumber = String(fd.get('plateNumber') || '').trim();
    const color = String(fd.get('color') || '').trim();
    
    // basic validation
    if (!make || !model) {
      setStatus('Provide both make and model.', true);
      return;
    }

    // build payload matching typical backend car model
    const payload = {
      make,
      model,
      plateNumber: plateNumber || undefined,
      color: color || undefined,
    };

    try {
      // Attempt create: uses apiPost helper. Adjust endpoint if backend differs.
      const res = await apiPost('/cars/add-car', payload);

      // Normalize response: backend might return { car: {...}} or the object itself
      const created = res?.car || res?.data || res || null;

      if (!created) {
        setStatus('Vehicle added but failed to parse response.', false);
      } else {
        setStatus('Vehicle added ✓');
        form.reset();

        // Refresh dependent lists (best-effort)
        try {
          if (typeof loadCars === 'function') await loadCars();
          if (typeof populateBookingFormOptions === 'function') await populateBookingFormOptions();
        } catch (e) {
          console.warn('Failed to refresh car lists:', e);
        }
      }
    } catch (err) {
      console.error('Add car failed:', err);
      const msg = (err?.message) || (err?.error) || 'Failed to add vehicle.';
      setStatus(msg, true);
      alert(`Could not add vehicle:\n${msg}`);
    } finally {
      // clear status after a short delay (preserve briefly on success)
      setTimeout(() => { if (statusEl && statusEl.textContent) statusEl.textContent = ''; }, 6000);
    }
  });
})();


// -----------------------------
// Book-a-wash: booking form submit handling
// -----------------------------
const newBookingForm = $('#book-form');   // matches your HTML <form id="book-form">
if (newBookingForm) {
  newBookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(newBookingForm);

    const carId     = Number(fd.get('vehicle'));
    const serviceId = Number(fd.get('service'));
    const timePick  = String(fd.get('time') || '');
    const note      = String(fd.get('instruction') || '').trim();

    // Convert friendly slot label to ISO datetime (next available slot).
    function nextSlotISO(label) {
      const now = new Date();
      const d = new Date();
      const targetHour = label === 'Morning' ? 9 : label === 'Afternoon' ? 13 : 17;
      d.setHours(targetHour, 0, 0, 0);
      if (d.getTime() < now.getTime()) d.setDate(d.getDate() + 1);
      return d.toISOString();
    }
    const scheduledTime = timePick ? nextSlotISO(timePick) : null;

    if (!carId || !serviceId || !scheduledTime) {
      alert('Please select your vehicle, service, and time.');
      return;
    }

    try {
      const { latitude, longitude } = await getGeo();
      const payload = { carId, serviceId, scheduledTime, latitude, longitude };
      // payload.instructions = note; // uncomment if backend supports

      await createBooking(payload);  // POST /v1/bookings/create
      alert('Booking created successfully!');
      newBookingForm.reset();
      await loadMyBookings();
    } catch (err) {
      console.error(err);
      alert('Could not create booking. Please try again.');
    }
  });
}


// -----------------------------
// Notification polling module (robust, simple polling + render)
// -----------------------------
(function notifPollingModule() {
  if (window.__notif_polling_attached) return;
  window.__notif_polling_attached = true;

  let _notifPollTimer = null;
  let _notifLastCount = null;
  let _notifPollingInterval = 15000; // default 15s
  let _notifUserId = null;

  const _base = (typeof API_BASE !== 'undefined' ? API_BASE.replace(/\/$/, '') : '');
  const _headers = () => (typeof authHeaders === 'function' ? authHeaders() : {});

  const $badge = () => document.getElementById('notifBadge');
  const $list  = () => document.getElementById('notificationsList');

  function renderNotificationsList(notifs = []) {
    const container = $list();
    if (!container) return;
    container.innerHTML = '';
    const slice = (Array.isArray(notifs) ? notifs.slice(0,5) : []);
    if (!slice.length) {
      container.innerHTML = '<div class="muted small">No notifications</div>';
      return;
    }
    for (const n of slice) {
      const d = new Date(n.createdAt || n.updatedAt || Date.now());
      const item = document.createElement('div');
      item.className = 'notif-row';
      item.style.padding = '8px';
      item.style.borderBottom = '1px solid rgba(255,255,255,0.03)';
      item.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(n.title || 'Notification')}</div>
            <div style="opacity:.85;margin-top:4px;font-size:.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(n.message || '')}</div>
          </div>
          <div style="flex:0 0 auto; margin-left:8px; text-align:right; font-size:.78rem; opacity:.7;">
            ${d.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}
            <div style="font-size:.74rem; opacity:.6">${d.toLocaleDateString()}</div>
          </div>
        </div>
      `;
      container.appendChild(item);
    }
  }

  function escapeHtml(s) {
    if (!s) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  async function fetchUnreadCount() {
    try {
      const res = await fetch(`${_base}/notifications/unread-count`, { headers: _headers(), cache: 'no-store' });
      if (!res.ok) {
        console.warn('notif polling: unread-count returned', res.status);
        return null;
      }
      const j = await res.json().catch(()=>null);
      return (j && (j.count != null ? Number(j.count) : (j?.data?.count != null ? Number(j.data.count) : null)));
    } catch (err) {
      console.warn('notif polling error', err);
      return null;
    }
  }

  async function fetchNotificationsForUser() {
    try {
      const res = await fetch(`${_base}/notifications`, { headers: _headers(), cache: 'no-store' });
      if (!res.ok) {
        console.warn('notif polling: GET /notifications failed', res.status);
        return [];
      }
      const j = await res.json().catch(()=>[]);
      return Array.isArray(j) ? j : (Array.isArray(j?.data) ? j.data : (Array.isArray(j?.notifications) ? j.notifications : []));
    } catch (err) {
      console.warn('fetchNotificationsForUser error', err);
      return [];
    }
  }

  async function ensureUserId() {
    if (_notifUserId) return _notifUserId;
    try {
      if (typeof apiGet === 'function') {
        const me = await apiGet('/user/myProfile').catch(()=>null);
        const uid = me?.id ?? me?.userId ?? me?.id ?? null;
        _notifUserId = uid;
        return uid;
      }
    } catch (err) { /* ignore */ }
    return null;
  }

  async function pollOnce() {
    try {
      const count = await fetchUnreadCount();
      if (count == null) return;

      const badgeEl = $badge();
      if (badgeEl) {
        badgeEl.textContent = String(count);
        badgeEl.style.display = (Number(count) > 0 ? 'inline-block' : 'none');
      }

      if (_notifLastCount == null) {
        _notifLastCount = count;
        if (count > 0) {
          const uid = await ensureUserId();
          if (uid) {
            const notifs = await fetchNotificationsForUser(uid);
            renderNotificationsList(notifs);
          }
        }
        return;
      }

      if (Number(count) > Number(_notifLastCount)) {
        const notifs = await fetchNotificationsForUser(); // fetch latest notifications
        renderNotificationsList(notifs);
      }
      _notifLastCount = Number(count);
    } catch (err) {
      console.warn('notif polling iteration failed', err);
    }
  }

  function startNotificationPolling(intervalMs = 15000) {
    try {
      _notifPollingInterval = Number(intervalMs) || 15000;
      if (_notifPollTimer) clearInterval(_notifPollTimer);
      pollOnce().catch(e => console.warn('notif initial poll failed', e));
      _notifPollTimer = setInterval(() => {
        pollOnce().catch(e => console.warn('notif poll failed', e));
      }, _notifPollingInterval);
      window._notif_poll_timer = _notifPollTimer;
      console.info('Notification polling started (interval ms):', _notifPollingInterval);
    } catch (err) {
      console.warn('startNotificationPolling error', err);
    }
  }

  function stopNotificationPolling() {
    if (_notifPollTimer) {
      clearInterval(_notifPollTimer);
      _notifPollTimer = null;
      window._notif_poll_timer = null;
      console.info('Notification polling stopped');
    }
  }

  window.startNotificationPolling = startNotificationPolling;
  window.stopNotificationPolling = stopNotificationPolling;
  window._notifPolling = { start: startNotificationPolling, stop: stopNotificationPolling };

  // Auto-start polling by default
  startNotificationPolling(15000);

})();


// -----------------------------
// Geolocation helper (promise-based)
// -----------------------------
function getGeo() {
  // Return { latitude, longitude } if available, else null values.
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ latitude: null, longitude: null });
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude:  pos.coords.latitude,
        longitude: pos.coords.longitude
      }),
      () => resolve({ latitude: null, longitude: null }),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}


// -----------------------------
// Reviews module (robust, resilient to missing helpers)
// -----------------------------
(function robustReviewsModule() {
  const API_BASE = window.API_BASE || 'https://drip-haven.onrender.com/v1';

  // Safe API wrappers: favor existing global helpers, else fallback to fetch.
  async function safeApiGet(path) {
    if (typeof window.apiGet === 'function') {
      return window.apiGet(path);
    }
    const url = (path.startsWith('http') ? path : (API_BASE + path));
    const headers = (typeof window.authHeaders === 'function') ? window.authHeaders() : buildAuthHeader();
    const r = await fetch(url, { method: 'GET', headers });
    if (!r.ok) throw new Error(`GET ${url} failed ${r.status}`);
    return r.json().catch(()=>null);
  }
  async function safeApiPost(path, body) {
    if (typeof window.apiPost === 'function') {
      return window.apiPost(path, body);
    }
    const url = (path.startsWith('http') ? path : (API_BASE + path));
    const headers = (typeof window.authHeaders === 'function') ? window.authHeaders() : Object.assign({'Content-Type':'application/json'}, buildAuthHeader());
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!r.ok) {
      const text = await r.text().catch(()=>null);
      throw new Error(`POST ${url} failed ${r.status} ${text||''}`);
    }
    return r.json().catch(()=>null);
  }
  async function safeApiPatch(path, body) {
    if (typeof window.apiPatch === 'function') {
      return window.apiPatch(path, body);
    }
    const url = (path.startsWith('http') ? path : (API_BASE + path));
    const headers = (typeof window.authHeaders === 'function') ? window.authHeaders() : Object.assign({'Content-Type':'application/json'}, buildAuthHeader());
    const r = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
    if (!r.ok) {
      const text = await r.text().catch(()=>null);
      throw new Error(`PATCH ${url} failed ${r.status} ${text||''}`);
    }
    return r.json().catch(()=>null);
  }

  function buildAuthHeader() {
    // Utility to build Authorization header from tokens in localStorage.
    const token = localStorage.getItem('authToken') || localStorage.getItem('token') || localStorage.getItem('accessToken');
    if (token) return { Authorization: `Bearer ${token}` };
    return {};
  }

  // DOM helpers (local to reviews module)
  const q = (s, root = document) => root.querySelector(s);
  const qq = (s, root = document) => Array.from((root || document).querySelectorAll(s));
  function escapeHtml(s = '') { return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
  function toast(msg) { try { if (typeof window.toast === 'function') return window.toast(msg); } catch(e){} alert(msg); }

  // Locate or create review UI placeholders; the module is tolerant if the markup differs.
  const possibleRoots = ['#reviewSection', '#reviews', '.reviews', '#review-area', '#reviewSectionRoot'];
  const root = possibleRoots.map(s => document.querySelector(s)).find(Boolean);
  if (!root) {
    console.warn('Reviews UI not found: tried selectors', possibleRoots);
    return;
  }

  // Find/create UI elements used by the reviews flow.
  let hintEl = q('#reviewHint', root) || q('.review-hint', root);
  if (!hintEl) {
    hintEl = document.createElement('div'); hintEl.id = 'reviewHint'; hintEl.style.marginBottom = '6px';
    root.prepend(hintEl);
  }
  let chooser = q('#bookingChooser', root) || q('.booking-chooser', root);
  if (!chooser) {
    chooser = document.createElement('div'); chooser.id = 'bookingChooser'; chooser.style.display = 'none';
    chooser.innerHTML = `<select id="reviewBookingSelect"></select>`;
    root.appendChild(chooser);
  }
  let selectEl = q('#reviewBookingSelect', root) || chooser.querySelector('select');
  if (!selectEl) {
    selectEl = document.createElement('select'); selectEl.id = 'reviewBookingSelect'; chooser.appendChild(selectEl);
  }
  let submitBtn = q('.review-submit', root) || q('#reviewSubmit', root);
  if (!submitBtn) {
    submitBtn = document.createElement('button'); submitBtn.className = 'review-submit'; submitBtn.textContent = 'Submit Review';
    submitBtn.style.marginTop = '8px';
    root.appendChild(submitBtn);
  }
  let refreshBtn = q('#refreshEligible', root) || q('.refresh-eligible', root);
  if (!refreshBtn) {
    refreshBtn = document.createElement('button'); refreshBtn.id = 'refreshEligible'; refreshBtn.textContent = 'Refresh'; refreshBtn.style.marginLeft = '8px';
    submitBtn.after(refreshBtn);
  }
  let textArea = q('#reviewText', root) || q('.review-text', root);
  if (!textArea) {
    textArea = document.createElement('textarea'); textArea.id = 'reviewText'; textArea.placeholder = 'Write your comment (optional)'; textArea.rows = 3;
    textArea.style.width = '100%'; textArea.style.marginTop = '8px';
    submitBtn.before(textArea);
  }

  // Star picker: create interactive 1-5 rating control if not present
  let starsWrap = q('.stars', root);
  if (!starsWrap) {
    starsWrap = document.createElement('div'); starsWrap.className = 'stars';
    for (let i=1;i<=5;i++) {
      const sp = document.createElement('span'); sp.setAttribute('data-value', String(i)); sp.style.cursor='pointer'; sp.style.fontSize='1.2rem'; sp.style.marginRight='4px'; sp.textContent='☆';
      starsWrap.appendChild(sp);
    }
    textArea.after(starsWrap);
  }

  // Paint / wire star interactions and persist the chosen rating locally.
  function wireStars() {
    const spans = qq('.stars span', root);
    let selected = Number(localStorage.getItem('reviewRating')||0);
    function paint(){
      spans.forEach(s=> {
        const v = Number(s.getAttribute('data-value')||0);
        s.textContent = v <= selected ? '★' : '☆';
      });
    }
    spans.forEach(s=>{
      s.addEventListener('click', ()=> {
        selected = Number(s.getAttribute('data-value')||0);
        localStorage.setItem('reviewRating', String(selected));
        paint();
      });
    });
    paint();
    return { get: () => selected, reset: () => { selected = 0; localStorage.removeItem('reviewRating'); paint(); } };
  }
  const starPicker = wireStars();

  // Check whether a specific booking is eligible for review.
  async function canReview(bookingId) {
    try {
      const res = await (typeof window.apiGet === 'function' ? window.apiGet(`/reviews/booking/${encodeURIComponent(bookingId)}/can-review`) : safeApiGet(`/reviews/booking/${encodeURIComponent(bookingId)}/can-review`));
      if (typeof res === 'boolean') return res;
      if (res && (res.canReview !== undefined)) return Boolean(res.canReview);
      return false;
    } catch (e) {
      console.warn('canReview check failed for', bookingId, e);
      return false;
    }
  }

  // Load bookings that are eligible for review and populate select control.
  async function loadEligibleBookings() {
    hintEl.textContent = 'Loading eligible bookings…';
    selectEl.innerHTML = '';
    chooser.style.display = 'none';
    try {
      const listRaw = await (typeof window.apiGet === 'function' ? window.apiGet('/bookings/myBooking') : safeApiGet('/bookings/myBooking'));
      const bookings = Array.isArray(listRaw?.data || listRaw) ? (listRaw.data || listRaw) : [];
      const eligible = [];
      for (const b of bookings) {
        const id = b?.id ?? b?.bookingId;
        if (!id) continue;
        if (await canReview(id)) eligible.push({ id, label: (b?.service?.name || b?.serviceName || 'Service') + ' • #' + id });
      }
      if (!eligible.length) {
        hintEl.textContent = 'No eligible bookings to review yet. A booking becomes reviewable after completion and authorized payment.';
        chooser.style.display = 'none';
        submitBtn.setAttribute('disabled','true');
        return { eligible: [], chosenId: null };
      }
      selectEl.innerHTML = eligible.map(x => `<option value="${escapeHtml(String(x.id))}">${escapeHtml(String(x.label))}</option>`).join('');
      chooser.style.display = 'block';
      hintEl.textContent = 'Choose a completed booking to review';
      submitBtn.removeAttribute('disabled');
      return { eligible, chosenId: selectEl.value || null };
    } catch (err) {
      console.error('loadEligibleBookings failed', err);
      hintEl.textContent = 'Failed to load bookings. Try Refresh.';
      chooser.style.display = 'none';
      submitBtn.setAttribute('disabled','true');
      return { eligible: [], chosenId: null };
    }
  }

  // Submit a review for a specific booking.
  async function submitReview(bookingId, rating, comment) {
    if (!bookingId) throw new Error('bookingId required');
    if (!rating || rating < 1) throw new Error('rating required (1-5)');
    return (typeof window.apiPost === 'function')
      ? window.apiPost(`/reviews/booking/${encodeURIComponent(bookingId)}`, { rating: Number(rating), comment: comment || undefined })
      : safeApiPost(`/reviews/booking/${encodeURIComponent(bookingId)}`, { rating: Number(rating), comment: comment || undefined });
  }

  // Load reviews authored by the current user and render.
  async function loadMyReviews() {
    const listEl = q('#myReviewsList', root) || q('.my-reviews', root);
    if (!listEl) return;
    listEl.innerHTML = `<div style="opacity:.7">Loading…</div>`;
    try {
      const res = await (typeof window.apiGet === 'function' ? window.apiGet('/reviews/my-reviews') : safeApiGet('/reviews/my-reviews'));
      const items = Array.isArray(res?.data || res) ? (res.data || res) : [];
      if (!items.length) {
        listEl.innerHTML = `<div style="opacity:.7">You haven't written any reviews yet.</div>`;
        return;
      }
      listEl.innerHTML = items.map(rv => {
        const stars = '★'.repeat(rv.rating || 0) + '☆'.repeat(5 - (rv.rating || 0));
        return `<div class="review-item"><div style="font-weight:600">${escapeHtml(rv.washer?.user?.name || '')}</div><div>${escapeHtml(rv.comment || '')}</div><div style="opacity:.7">${escapeHtml(String(rv.createdAt || rv.updatedAt || ''))} • ${escapeHtml(stars)}</div></div>`;
      }).join('');
    } catch (e) {
      console.error('loadMyReviews failed', e);
      listEl.innerHTML = `<div style="color:#b91c1c">Failed to load your reviews</div>`;
    }
  }

  // Wire UI events for refresh and submit actions.
  refreshBtn.addEventListener('click', async (ev) => {
    ev.preventDefault();
    refreshBtn.setAttribute('aria-busy','true');
    await loadEligibleBookings();
    await loadMyReviews();
    refreshBtn.removeAttribute('aria-busy');
  });

  selectEl.addEventListener('change', () => {
    if (selectEl.value) submitBtn.removeAttribute('disabled');
  });

  // Robust submit handler: supports existing apiPost helper or fallback fetch.
  submitBtn?.addEventListener('click', async (ev) => {
    ev.preventDefault();
    const chosenId = selectEl?.value || (document.querySelector('#reviewBookingSelect')?.value) || null;
    const rating = (typeof starPicker?.get === 'function') ? starPicker.get() : Number(localStorage.getItem('reviewRating') || 0);
    const comment = (textArea?.value || document.querySelector('#reviewText')?.value || '').trim();

    if (!chosenId) { return alert('Select a booking to review.'); }
    if (!rating || rating < 1) { return alert('Select a star rating.'); }

    try {
      submitBtn.setAttribute('aria-busy','true');
      submitBtn.setAttribute('disabled','true');

      if (typeof window.apiPost === 'function') {
        await window.apiPost(`/reviews/booking/${encodeURIComponent(chosenId)}`, { rating: Number(rating), comment: comment || undefined });
      } else {
        const token = localStorage.getItem('authToken') || localStorage.getItem('token') || localStorage.getItem('accessToken');
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        const res = await fetch((window.API_BASE || 'https://drip-haven.onrender.com/v1') + `/reviews/booking/${encodeURIComponent(chosenId)}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ rating: Number(rating), comment: comment || undefined })
        });
        if (!res.ok) {
          const txt = await res.text().catch(()=>null);
          throw new Error(txt || ('HTTP ' + res.status));
        }
      }

      // On success: reset UI and refresh relevant lists
      alert('Review submitted. Thank you!');
      try { starPicker?.reset && starPicker.reset(); } catch(e){}
      if (textArea) textArea.value = '';
      if (typeof loadMyReviews === 'function') try { await loadMyReviews(document.querySelector('#reviewSection') || document.body); } catch(e){}
      if (typeof loadEligibleBookings === 'function') try { await loadEligibleBookings(document.querySelector('#reviewSection') || document.body); } catch(e){}
      if (typeof loadMyBookings === 'function') try { await loadMyBookings(); } catch(e){}
    } catch (err) {
      console.error('submit review failed', err);
      alert('Failed to submit review: ' + (err?.message || err));
    } finally {
      submitBtn.removeAttribute('aria-busy');
      submitBtn.removeAttribute('disabled');
    }
  });

  // React to external booking:paid events to refresh review eligibility
  window.addEventListener('booking:paid', async (ev) => {
    try {
      await loadEligibleBookings();
      await loadMyReviews();
    } catch (e) { /* ignore errors during background refresh */ }
  });

  // Initialize module by loading eligible bookings + user reviews
  (async () => {
    await loadEligibleBookings();
    await loadMyReviews();
  })();

})(); // end robustReviewsModule


// -----------------------------
// See All / View All toggles for compact lists
// -----------------------------
function toggleSeeAll(sectionId, listSelector, maxVisible = 3) {
  const section = document.getElementById(sectionId);
  const list = section?.querySelector(listSelector);
  const btn = section?.querySelector('.see-all, .bookings-viewall');
  if (!section || !list || !btn) return;

  let expanded = false;

  const updateView = () => {
    const items = Array.from(list.children);
    items.forEach((item, i) => {
      item.style.display = expanded || i < maxVisible ? 'grid' : 'none';
    });
    btn.textContent = expanded ? 'Show Less' : 'See All';
  };

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    expanded = !expanded;
    updateView();
  });

  // Initial render
  updateView();
}


// -----------------------------
// Boot sequence: initialize dashboard on DOM ready
// -----------------------------
document.addEventListener('DOMContentLoaded', async () => {
  try {
    requireSession();

    // Provide immediate feedback from cached user while network loads.
    const cachedUser = getUser();
    if (welcomeEl && cachedUser && Object.keys(cachedUser).length) {
      welcomeEl.textContent = nameFromUser(cachedUser);
    }
    if (roleLabel) {
      const pretty = { user: 'Car Owner', washer: 'Car Washer', admin: 'Admin' }[getRole()];
      roleLabel.textContent = `Dashboard: ${pretty || 'Car Owner'}`;
    }

    await loadProfile();

    // Avatar sync across tabs and same-tab events
    (function avatarSync() {
      const stored =
        localStorage.getItem(AVATAR_STORAGE_KEY) ||
        localStorage.getItem('avatarDataUrl');
      if (avatarEl) setAvatarSrc(avatarEl, stored || AVATAR_PLACEHOLDER);

      window.addEventListener('storage', (ev) => {
        if (ev.key === AVATAR_STORAGE_KEY && avatarEl) {
          setAvatarSrc(avatarEl, ev.newValue || AVATAR_PLACEHOLDER);
        }
      });

      window.addEventListener('avatar:updated', (e) => {
        const url = e?.detail?.url;
        if (url && avatarEl) setAvatarSrc(avatarEl, url);
      });
    })();

    // Load primary dashboard data in parallel
    await Promise.all([
      loadNotifications(),
      loadServices(),
      loadCars(),
      loadMyBookings(),
      populateBookingFormOptions(),
    ]);
    toggleSeeAll('notifications', '#notif-list', 4);  // show first 4 notifications
    toggleSeeAll('bookings', '#bookings-list', 3);    // show first 3 bookings

    // Track washer map & ETA (initial + periodic)
    await loadTrackWasher();
    setInterval(loadTrackWasher, 60000);

    // Periodic refresh for notifications
    setInterval(loadNotifications, 60_000);
  } catch (e) {
    console.error(e);
  }
});


// -----------------------------
// Track Washer: map render, distance & ETA estimation
// -----------------------------
function kmDistance(aLat, aLng, bLat, bLng) {
  // Haversine formula for distance between two lat/lng points (returns km).
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s1 = Math.sin(dLat / 2) ** 2 +
             Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) *
             Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(s1), Math.sqrt(1 - s1));
  return R * c;
}

function renderWasherMap({ userPos, washerPos, washerName }) {
  // Render Leaflet map markers and fit bounds if coordinates available.
  if (typeof L === 'undefined') return;
  const mapEl = document.getElementById('map');
  if (!mapEl) return;
  let map = mapEl._leaflet_map;
  if (!map) {
    map = L.map('map');
    mapEl._leaflet_map = map;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(map);
  }

  // Remove previous markers
  (map._markers || []).forEach(m => map.removeLayer(m));
  map._markers = [];

  if (userPos) {
    const mUser = L.marker([userPos.lat, userPos.lng]).addTo(map)
      .bindPopup('You');
    map._markers.push(mUser);
  }
  if (washerPos) {
    const mWasher = L.marker([washerPos.lat, washerPos.lng]).addTo(map)
      .bindPopup(`${washerName || 'Washer'}`);
    map._markers.push(mWasher);
  }

  const points = [];
  if (userPos) points.push([userPos.lat, userPos.lng]);
  if (washerPos) points.push([washerPos.lat, washerPos.lng]);
  if (points.length) {
    map.fitBounds(points, { padding: [40, 40], maxZoom: 16 });
  } else {
    map.setView([6.5244, 3.3792], 12); // Lagos fallback
  }
}

async function loadTrackWasher() {
  // Fetch latest active booking and display washer position + ETA.
  const card   = document.querySelector('#track-washer');
  const nameEl = card?.querySelector('.washer-name');
  const etaEl  = card?.querySelector('.eta');
  if (!card) return false;

  try {
    // 1) Load user's bookings and pick most relevant active booking
    const resp = await apiGet('/bookings/myBooking');
    const list = Array.isArray(resp) ? resp : (resp?.bookings || resp?.data || []);
    const activeSet = new Set(['assigned','accepted','in-progress']);

    const active = list
      .filter(b => activeSet.has(String(b.status || '').toLowerCase()))
      .sort((a, b) => {
        const ta = new Date(a.scheduledTime || 0).getTime() || a.id || 0;
        const tb = new Date(b.scheduledTime || 0).getTime() || b.id || 0;
        return tb - ta;
      })[0];

    if (!active) {
      nameEl && (nameEl.textContent = 'No active booking');
      etaEl  && (etaEl.textContent  = '—');
      renderWasherMap({});
      return false;
    }

    // 2) Fetch full booking details for washer and coordinates
    const full = await apiGet(`/bookings/${active.id}`);
    const booking   = full?.booking || full || {};
    const svc       = booking?.service || {};
    const washer    = svc?.washer || booking?.washer || {};
    const washerUsr = washer?.user || {};

    // Display washer name
    const washerName = washerUsr?.name || washerUsr?.fullName || washer?.fullName || 'Your Washer';
    nameEl && (nameEl.textContent = washerName);

    // Washer avatar selection (use setAvatarSrc helper if present)
    const avatarImg = card?.querySelector('.washer-info .avatar');
    const washerPhoto =
      washerUsr?.profilePictureUrl ||
      washerUsr?.avatarUrl ||
      washer?.avatarUrl ||
      washer?.photoUrl ||
      washer?.image ||
      washer?.photo ||
      null;
    if (avatarImg && typeof setAvatarSrc === 'function') {
      setAvatarSrc(avatarImg, washerPhoto);
    } else if (avatarImg && washerPhoto) {
      avatarImg.src = washerPhoto;
    }

    // Normalize washer coordinates from multiple possible fields
    const wLat = Number(
      washer?.latitude ??
      washer?.lat ??
      washer?.location?.latitude ??
      washer?.location?.lat
    );
    const wLng = Number(
      washer?.longitude ??
      washer?.lng ??
      washer?.location?.longitude ??
      washer?.location?.lng
    );

    // Normalize user/booking coordinates
    const uLat = Number(
      booking?.latitude ??
      booking?.lat ??
      booking?.location?.latitude ??
      booking?.location?.lat
    );
    const uLng = Number(
      booking?.longitude ??
      booking?.lng ??
      booking?.location?.longitude ??
      booking?.location?.lng
    );

    const washerPos = (Number.isFinite(wLat) && Number.isFinite(wLng)) ? { lat: wLat, lng: wLng } : null;
    const userPos   = (Number.isFinite(uLat) && Number.isFinite(uLng)) ? { lat: uLat, lng: uLng } : null;

    renderWasherMap({ userPos, washerPos, washerName });

    // Prefer backend-provided ETA; otherwise compute from distance.
    const etaMinutesFromApi =
      booking?.etaMinutes ??
      svc?.etaMinutes ??
      washer?.etaMinutes ??
      null;

    if (etaEl) {
      if (etaMinutesFromApi != null && isFinite(Number(etaMinutesFromApi))) {
        etaEl.textContent = `Arriving in ~${Math.max(1, Math.round(Number(etaMinutesFromApi)))} min`;
      } else if (washerPos && userPos) {
        const distKm = kmDistance(userPos.lat, userPos.lng, washerPos.lat, washerPos.lng);
        const etaMin = Math.max(1, Math.round((distKm / 25) * 60)); // assume ~25 km/h average speed
        etaEl.textContent = `Arriving in ~${etaMin} min`;
      } else {
        etaEl.textContent = 'Awaiting location…';
      }
    }

    return true;
  } catch (e) {
    if (e.status === 404 || /no bookings found/i.test(e?.message || '')) {
      nameEl && (nameEl.textContent = 'No active booking');
      etaEl  && (etaEl.textContent  = '—');
      renderWasherMap({});
      return false;
    }
    console.error('Track washer failed (unexpected):', e?.message || e);
    return false;
  }
}
