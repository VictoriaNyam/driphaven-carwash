// Admin Dashboard (safe version with graceful empty states)
import {
  apiGet, apiGetR, apiPostR, apiPatchR, apiDelete, myProfile
} from './config.js';

// Tiny DOM helpers
const $  = (sel, root = document) => root.querySelector(sel);
const setText = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };

function applyAvatar(url) {
  document.querySelectorAll('.avatar-img, #welcomeAvatar').forEach(img => {
    if (!img) return;
    img.src = url || 'images/default-avatar.png';
    img.onerror = () => { img.src = 'images/default-avatar.png'; };
  });
}
function el(id) { return document.getElementById(id); }
function safeNum(n, d = 0) { const x = Number(n); return Number.isFinite(x) ? x : d; }
function pct(n) { return `${Math.round(safeNum(n))}%`; }
function naira(n) { return '₦' + safeNum(n).toLocaleString(); }

function thisMonthRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0,10);
  const end   = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString().slice(0,10);
  return { start, end };
}

async function loadWelcome() {
  // Load cached avatar then fetch profile and apply avatar + initials
  const cached = localStorage.getItem('avatarUrl');
  if (cached) applyAvatar(cached);

  const res = await myProfile();
  if (!res?.ok) return;
  const u = res.body;

  const nameOrEmail = u?.name || u?.email || 'Admin';
  const initials = nameOrEmail.split(' ')
    .map(s => s?.[0]?.toUpperCase())
    .slice(0, 2)
    .join('');
  document.querySelector('#welcomeName').textContent = nameOrEmail;
  const initialsEl = document.querySelector('#welcomeInitials');
  if (initialsEl) initialsEl.textContent = initials;

  const imgUrl =
    u?.profilePictureUrl || u?.profilePicture || u?.avatar || u?.photo || u?.image || cached;
  if (imgUrl) {
    applyAvatar(imgUrl);
    localStorage.setItem('avatarUrl', imgUrl);
  }
}

// KPI + Revenue
async function loadStats() {
  // Build safe ISO range for today and call stats endpoint
  const today = new Date();
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  const startISO = new Date(Date.UTC(y, m, d, 0, 0, 0, 0)).toISOString();
  const endISO   = new Date(Date.UTC(y, m, d, 23, 59, 59, 999)).toISOString();

  const r = await apiGetR(`/bookings/stats/overview?startDate=${encodeURIComponent(startISO)}&endDate=${encodeURIComponent(endISO)}`);

  // Safely parse numeric KPIs
  const totalBookings = r.ok ? Number(r.body?.overview?.totalBookings ?? 0) : 0;
  const pending       = r.ok ? Number(r.body?.overview?.pendingBookings ?? 0) : 0;

  // Update KPI elements
  const elTotal = document.getElementById('kpiTotalBookingsToday');
  if (elTotal) elTotal.textContent = String(totalBookings);

  const elPending = document.querySelector('.overview .kpi:nth-child(2) .value');
  if (elPending) elPending.textContent = String(pending);

  // Active washers count
  const w = await apiGetR('/washers/allWashers');
  const washersCount = w.ok ? (w.body?.washer?.length ?? 0) : 0;
  setText('.overview .kpi:nth-child(3) .value', String(washersCount));

  // Revenue chart container
  const c = $('.duo .chart');

  // Helper to wait for Chart.js if loaded later
  function waitForChart(timeout = 3000, interval = 80) {
    return new Promise((resolve) => {
      const start = Date.now();
      (function check() {
        if (typeof Chart !== 'undefined') return resolve(true);
        if (Date.now() - start > timeout) return resolve(false);
        setTimeout(check, interval);
      })();
    });
  }

  // Fetch daily stats again with ISO datetimes (safe)
  const todayISO = new Date().toISOString().slice(0, 10);
  const isoStart = new Date(todayISO + 'T00:00:00.000Z').toISOString();
  const isoEnd   = new Date(todayISO + 'T23:59:59.999Z').toISOString();
  const statsResp = await apiGetR(`/bookings/stats/overview?startDate=${encodeURIComponent(isoStart)}&endDate=${encodeURIComponent(isoEnd)}`);

  const totalRev = statsResp.ok ? Number(statsResp.body?.revenue?.totalRevenue ?? statsResp.body?.totalRevenue ?? 0) : 0;
  const avgRev   = statsResp.ok ? Number(statsResp.body?.revenue?.averageRevenue ?? statsResp.body?.averageRevenue ?? 0) : 0;

  if (c) {
    // Ensure canvas exists or fallback to numeric display
    c.innerHTML = `<canvas id="revenueChart" style="width:100%;height:140px"></canvas>`;
    const canvas = c.querySelector('#revenueChart');
    if (!canvas) {
      c.innerHTML = `<div style="padding:12px">Revenue: ₦${totalRev.toLocaleString()} — Avg: ₦${avgRev.toLocaleString()}</div>`;
    } else {
      const chartAvailable = await waitForChart(3000);
      if (!chartAvailable) {
        // Fallback numeric display when Chart.js not available
        c.innerHTML = `<div style="height:140px;display:grid;place-items:center;border:1px dashed #2b3f6b;border-radius:10px">
          <div>
            <div><b>Total Revenue:</b> ₦${totalRev.toLocaleString()}</div>
            <div><b>Avg/Completed:</b> ₦${avgRev.toLocaleString()}</div>
            <small>Chart library not available</small>
          </div>
        </div>`;
      } else {
        // Render Chart.js bar chart, destroying old instance if present
        if (window._revenueChartInstance) {
          try { window._revenueChartInstance.destroy(); } catch (e) { /* ignore */ }
          window._revenueChartInstance = null;
        }

        window._revenueChartInstance = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: ['Total Revenue', 'Avg per Completed'],
            datasets: [{
              label: '₦ (Naira)',
              data: [totalRev, avgRev],
              borderWidth: 1,
            }]
          },
          options: {
            maintainAspectRatio: false,
            scales: {
              y: {
                beginAtZero: true,
                ticks: {
                  callback: (val) => '₦' + Number(val).toLocaleString()
                }
              }
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: ctx => {
                    return ctx.dataset.label
                      ? `${ctx.dataset.label}: ₦${Number(ctx.parsed.y).toLocaleString()}`
                      : `₦${Number(ctx.parsed.y).toLocaleString()}`;
                  }
                }
              }
            }
          }
        });
      }
    }
  }
}
function escapeHtml(str = '') {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
                  .replace(/"/g,'&quot;').replace(/'/g,'&#039;');
}

async function fetchAllBookings({ startISO, endISO, status } = {}) {
  // Paginate through bookings/search with safe defaults and max limit
  const MAX_LIMIT = 100; // backend validation: limit must not be > 100
  let page = 1;
  let all = [];
  const baseQs = new URLSearchParams();
  if (startISO) baseQs.set('startDate', startISO);
  if (endISO) baseQs.set('endDate', endISO);
  if (status) baseQs.set('status', status);

  while (true) {
    const qs = new URLSearchParams(baseQs);
    qs.set('limit', String(MAX_LIMIT));
    qs.set('page', String(page));
    const url = `/bookings/search?${qs.toString()}`;
    const resp = await apiGetR(url);
    if (!resp || !resp.ok) {
      console.warn('fetchAllBookings: non-ok response', url, resp && resp.status, resp && resp.body);
      break;
    }

    const items = Array.isArray(resp.body) ? resp.body : (resp.body?.bookings || resp.body?.data || []);
    if (!items || items.length === 0) break;

    all = all.concat(items);

    if (items.length < MAX_LIMIT) break;

    page += 1;
    if (page > 50) { console.warn('fetchAllBookings: reached page limit 50, stopping'); break; }
  }

  return all;
}

// Bookings table loader: fetch bookings via /bookings/search (paged) and render
async function loadBookings() {
  const tbody = document.querySelector('section.panel .table-wrap tbody'); // first table
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;opacity:.7">Loading bookings…</td></tr>`;

  try {
    // Default to last 30 days to limit table size
    const daysBack = 30;
    const end = new Date();
    const start = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
    const isoStart = new Date(start.getFullYear(), start.getMonth(), start.getDate()).toISOString();
    const isoEnd = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23,59,59,999).toISOString();

    // Fetch paged bookings safely
    let bookingsList = [];
    try {
      bookingsList = await fetchAllBookings({ startISO: isoStart, endISO: isoEnd });
    } catch (err) {
      console.warn('loadBookings: fetchAllBookings failed, falling back to single page', err);
      const r = await apiGetR('/bookings/search?limit=100&page=1');
      bookingsList = r && r.ok ? (Array.isArray(r.body) ? r.body : (r.body?.bookings || [])) : [];
    }

    // Fallback to /bookings/all if nothing returned
    if (!bookingsList || bookingsList.length === 0) {
      const rAll = await apiGetR('/bookings/all');
      bookingsList = rAll && rAll.ok ? (Array.isArray(rAll.body) ? rAll.body : (rAll.body?.bookings || [])) : [];
    }

    // Build table rows with safe fallbacks for fields
    const rows = bookingsList.map(b => {
      const dt   = new Date(b?.scheduledTime || b?.createdAt || Date.now());
      const date = dt.toLocaleDateString();
      const time = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const carType = (
        b?.car?.type ||
        [b?.car?.make, b?.car?.model].filter(Boolean).join(' ') ||
        b?.vehicle || b?.carType || '—'
      );

      const serviceName = b?.service?.name || b?.serviceName || '—';

      const locationCandidates = [
        b?.locationText,
        b?.location,
        b?.address,
        b?.formattedAddress,
        b?.pickupAddress,
        b?.service?.locationText,
        b?.service?.address,
        (b?.latitude != null && b?.longitude != null) ? `${b.latitude}, ${b.longitude}` : null,
        (b?.service?.latitude != null && b?.service?.longitude != null) ? `${b.service.latitude}, ${b.service.longitude}` : null
      ];
      const location = locationCandidates.find(x => x && String(x).trim()) || '—';

      const washerName = b?.service?.washer?.user?.name
                       || b?.service?.washer?.name
                       || b?.washer?.user?.name
                       || b?.washer?.name
                       || '—';

      const statusTxt = b?.status || 'pending';

      return `
        <tr>
          <td>${date}</td>
          <td>${time}</td>
          <td>${escapeHtml(b?.user?.name || b?.user?.email || '—')}</td>
          <td>${escapeHtml(carType)}</td>
          <td>${escapeHtml(serviceName)}</td>
          <td>${escapeHtml(location)}</td>
          <td>${escapeHtml(washerName)}</td>
          <td><span class="badge ${badgeClass(statusTxt)}">${escapeHtml(statusTxt)}</span></td>
          <td class="actions">
            <a href="#" data-id="${b?.id}" data-act="view">View</a>
          </td>
        </tr>`;
    }).join('');

    tbody.innerHTML = rows || `<tr><td colspan="9" style="text-align:center;opacity:.7">No bookings yet</td></tr>`;
  } catch (err) {
    console.error('loadBookings error:', err);
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#c33">Failed to load bookings</td></tr>`;
  }
}

function badgeClass(status = '') {
  // Map status to badge class
  const s = String(status).toLowerCase();
  if (s === 'completed' || s === 'resolved') return 'b-green';
  if (['assigned', 'open', 'in-progress'].includes(s)) return 'b-amber';
  if (['declined', 'cancelled', 'canceled', 'pending'].includes(s)) return 'b-red';
  return 'b-amber';
}

// Washers table loader: derive washers from bookings and merge with API list
async function loadWashers() {
  const tbody = [...document.querySelectorAll('section.panel .table-wrap tbody')][1];
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;opacity:.7">Loading washers (from bookings)…</td></tr>`;

  try {
    // Fetch recent bookings (last 90 days) to extract washers
    const days = 90;
    const end = new Date();
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const startISO = new Date(start.getFullYear(), start.getMonth(), start.getDate()).toISOString();
    const endISO   = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23,59,59,999).toISOString();

    let bookings = [];
    try {
      bookings = await fetchAllBookings({ startISO, endISO });
    } catch (err) {
      console.warn('loadWashersFromBookings: fetchAllBookings failed, falling back to limited fetch', err);
      const sr = await apiGetR(`/bookings/search?limit=100&page=1`);
      bookings = (sr && sr.ok) ? (Array.isArray(sr.body) ? sr.body : (sr.body?.bookings || [])) : [];
    }

    // Build unique washer map from bookings
    const washerMap = new Map();
    for (const b of bookings) {
      const washerObj = b?.service?.washer || null;
      if (!washerObj) continue;
      const wid = washerObj?.id ?? washerObj?.user?.id ?? null;
      if (!wid) continue;

      const user = washerObj?.user || {};
      const entry = washerMap.get(String(wid)) || {
        id: wid,
        name: user?.name || washerObj?.name || '—',
        phone: user?.phoneNumber || user?.phone || user?.mobile || null,
        email: user?.email || null,
        isAvailable: !!washerObj?.isAvailable,
        averageRating: washerObj?.averageRating ?? washerObj?.rating ?? 0,
        jobsCompleted: 0,
        raw: washerObj
      };

      const st = (b?.status || '').toLowerCase();
      if (st === 'completed') entry.jobsCompleted = (entry.jobsCompleted || 0) + 1;

      washerMap.set(String(wid), entry);
    }

    // Merge with /washers/allWashers to include washers with no bookings
    const respWashers = await apiGetR('/washers/allWashers');
    const washersFromApi = (respWashers && respWashers.ok) ? (respWashers.body?.washer || []) : [];

    for (const w of washersFromApi) {
      const uid = String(w?.id ?? w?.user?.id ?? '');
      if (!uid) continue;
      if (!washerMap.has(uid)) {
        washerMap.set(uid, {
          id: w?.id ?? (w?.user?.id ?? null),
          name: w?.user?.name || w?.name || '—',
          phone: w?.user?.phone || w?.user?.phoneNumber || null,
          email: w?.user?.email || null,
          isAvailable: !!w?.isAvailable,
          averageRating: w?.averageRating ?? 0,
          jobsCompleted: 0,
          raw: w
        });
      } else {
        const ent = washerMap.get(uid);
        if ((!ent.phone || String(ent.phone).trim() === '') && (w?.user?.phone || w?.user?.phoneNumber)) {
          ent.phone = w.user.phone || w.user.phoneNumber || ent.phone;
        }
        if ((!ent.email || String(ent.email).trim() === '') && w?.user?.email) ent.email = w.user.email;
      }
    }

    // Render rows sorted by jobsCompleted desc
    const rows = Array.from(washerMap.values())
      .sort((a,b) => (b.jobsCompleted || 0) - (a.jobsCompleted || 0))
      .map(w => {
        const phone = w.phone || '—';
        const rating = Number(w.averageRating || 0).toFixed(1);
        const jobs = Number(w.jobsCompleted || 0);
        return `
          <tr>
            <td>🔵</td>
            <td>${escapeHtml(w.name || '—')}</td>
            <td><span class="badge ${w.isAvailable ? 'b-green' : 'b-red'}">${w.isAvailable ? 'Active' : 'Inactive'}</span></td>
            <td>${escapeHtml(String(phone))}</td>
            <td>${rating}</td>
            <td>${jobs}</td>
            <td class="actions"><a href="#" data-id="${w.id}" data-act="approve-washer">Approve</a></td>
          </tr>`;
      }).join('');

    tbody.innerHTML = rows || `<tr><td colspan="7" style="text-align:center;opacity:.7">No washers found</td></tr>`;
  } catch (err) {
    console.error('loadWashersFromBookings error:', err);
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#c33">Failed to load washers</td></tr>`;
  }
}

// Reports & Analytics renderers
function renderTopWashers(list) {
  // Render top washers list into RA host
  const host = el('raTopWashers');
  if (!host) return;
  if (!list.length) {
    host.innerHTML = `<div class="row"><span>—</span><b>0</b></div>`;
    return;
  }
  host.innerHTML = list.slice(0, 5).map(w =>
    `<div class="row"><span>${w.name || '—'}</span><b>${w.count}</b></div>`
  ).join('');
}

function renderTopServices(items) {
  // Render top services with percent bars
  const host = el('raTopServices');
  if (!host) return;
  if (!items.length) {
    host.innerHTML = `<div class="barrow"><div class="cap"><span>—</span><span>0%</span></div><div class="barwrap"><div class="barfill" style="width:0%"></div></div></div>`;
    return;
  }
  const total = items.reduce((s, x) => s + x.count, 0) || 1;
  host.innerHTML = items.slice(0, 5).map(svc => {
    const p = Math.round((svc.count / total) * 100);
    return `
      <div class="barrow">
        <div class="cap"><span>${svc.name || '—'}</span><span>${p}%</span></div>
        <div class="barwrap"><div class="barfill" style="width:${p}%"></div></div>
      </div>`;
  }).join('');
}

// Load reports & analytics and compute metrics
async function loadReportsAnalytics() {
  const setTextSafe = (selector, val) => { try { const eln = document.querySelector(selector); if (eln) eln.textContent = String(val); } catch(e){} };

  function isoStartFromYMD(ymd) { if (!ymd) return null; return new Date(ymd + 'T00:00:00.000Z').toISOString(); }
  function isoEndFromYMD(ymd) { if (!ymd) return null; return new Date(ymd + 'T23:59:59.999Z').toISOString(); }

  const { start, end } = thisMonthRange();

  // Attempt server analytics fetch
  let analytics = { totalBookings:0, completedBookings:0, totalRevenue:0, customers:0 };
  try {
    const a = await apiGetR('/bookings/analytics');
    if (a.ok && a.body) {
      analytics.totalBookings = Number(a.body?.totalBookings || 0);
      analytics.completedBookings = Number(a.body?.completedBookings || 0);
      analytics.totalRevenue = Number(a.body?.totalRevenue || a.body?.revenue?.totalRevenue || 0);
      analytics.customers = Number(a.body?.customers || 0);
    }
  } catch(e) { console.warn('analytics fetch error', e); }

  // Initial render of basic KPIs
  setTextSafe('#raTotalOrders', analytics.totalBookings || '0');
  setTextSafe('#raCustomers', analytics.customers || '0');
  setTextSafe('#raRevenue', '₦' + Number(analytics.totalRevenue || 0).toLocaleString());
  setTextSafe('#raFulfillment', analytics.totalBookings ? `${Math.round((analytics.completedBookings / Math.max(1, analytics.totalBookings)) * 100)}%` : '0%');
  setTextSafe('#raCompletedThisMonth', analytics.completedBookings || '0');
  try { buildAnalyticsChart(analytics); } catch(e){}

  // Fetch bookings for the month using ISO datetimes
  let fetchedBookings = [];
  try {
    fetchedBookings = await fetchAllBookings({ startISO: isoStartFromYMD(start), endISO: isoEndFromYMD(end) });
  } catch (err) {
    console.warn('loadReportsAnalytics: fetchAllBookings failed', err);
    fetchedBookings = [];
  }

  // Fallback to /bookings/all if none fetched
  if (!fetchedBookings || fetchedBookings.length === 0) {
    try {
      const rAll = await apiGetR('/bookings/all');
      if (rAll.ok) fetchedBookings = Array.isArray(rAll.body) ? rAll.body : (rAll.body?.bookings || rAll.body?.data || []);
      else console.warn('/bookings/all non-ok', rAll.status, rAll.body);
    } catch(e) { console.warn('/bookings/all error', e); }
  }
  fetchedBookings = fetchedBookings || [];

  // Filter bookings to this month range
  const startObj = new Date(start + 'T00:00:00.000Z');
  const endObj = new Date(end + 'T23:59:59.999Z');
  const bookings = fetchedBookings.filter(b => {
    try { const t = new Date(b?.scheduledTime || b?.createdAt || null); return t && !isNaN(t) && t >= startObj && t <= endObj; }
    catch(e){ return false; }
  });

  // Customers count
  const users = new Set(bookings.map(b => b?.user?.id || b?.user?.email || b?.userId).filter(Boolean));
  setTextSafe('#raCustomers', users.size);

  // Completed count and top washers
  let completedCount = 0;
  const washerMap = new Map();
  for (const b of bookings) {
    const st = (b?.status || '').toString().toLowerCase();
    if (st !== 'completed') continue;
    completedCount++;
    const wid = b?.service?.washer?.id || b?.service?.washerId || b?.washer?.id || b?.washerId;
    const wname = b?.service?.washer?.user?.name || b?.service?.washer?.name || b?.washer?.user?.name || b?.washer?.name || '—';
    if (!wid) continue;
    const cur = washerMap.get(wid) || { id: wid, name: wname, count: 0 };
    cur.count += 1;
    washerMap.set(wid, cur);
  }
  setTextSafe('#raCompletedThisMonth', completedCount);
  const topWashers = Array.from(washerMap.values()).sort((a,b)=>b.count-a.count);
  try { renderTopWashers(topWashers); } catch(e){}

  // Top services
  const svcMap = new Map();
  for (const b of bookings) {
    const sname = b?.service?.name || b?.serviceName || b?.service?.title;
    if (!sname) continue;
    const cur = svcMap.get(sname) || { name: sname, count: 0 };
    cur.count += 1;
    svcMap.set(sname, cur);
  }
  const topServices = Array.from(svcMap.values()).sort((a,b)=>b.count-a.count);
  try { renderTopServices(topServices); } catch(e){}

  // Final KPI aggregation and render
  const finalAnalytics = {
    totalBookings: analytics.totalBookings || bookings.length,
    completedBookings: analytics.completedBookings || completedCount,
    totalRevenue: analytics.totalRevenue || 0,
    customers: analytics.customers || users.size
  };

  setTextSafe('#raTotalOrders', finalAnalytics.totalBookings);
  setTextSafe('#raCompletedThisMonth', finalAnalytics.completedBookings);
  setTextSafe('#raCustomers', finalAnalytics.customers);
  setTextSafe('#raRevenue', '₦' + Number(finalAnalytics.totalRevenue || 0).toLocaleString());
  setTextSafe('#raFulfillment', `${Math.round((finalAnalytics.completedBookings / Math.max(1, finalAnalytics.totalBookings)) * 100)}%`);

  try { buildAnalyticsChart(finalAnalytics); } catch(e) { console.warn('buildAnalyticsChart failed', e); }

  console.info('Analytics computed from', bookings.length, 'bookings (fetched:', fetchedBookings.length, '). Top washers:', topWashers.slice(0,5));
}

/* Analytics Chart builder */
let raChart;

// Build analytics chart robustly; load Chart.js if needed
async function buildAnalyticsChart(input = {}) {
  try {
    const totalBookings = Number(input.totalBookings ?? input.bookings ?? 0) || 0;
    const customers = Number(input.customers ?? 0) || 0;
    const totalRevenue = Number(input.totalRevenue ?? (input.revenue && input.revenue.totalRevenue) ?? 0) || 0;
    const completedBookings = Number(input.completedBookings ?? 0) || 0;
    const fulfillment = totalBookings ? (completedBookings / Math.max(1, totalBookings)) * 100 : 0;

    console.info('buildAnalyticsChart input:', { totalBookings, customers, totalRevenue, completedBookings, fulfillment });

    // Ensure chart canvas exists
    let canvas = document.getElementById('raChart');
    if (!canvas) {
      const wrap = document.querySelector('.ra-card.ra-analytics .chart-wrap') || document.querySelector('.chart-wrap') || null;
      if (wrap) {
        wrap.innerHTML = '<canvas id="raChart" height="160"></canvas>';
        canvas = document.getElementById('raChart');
      } else {
        console.warn('buildAnalyticsChart: no container found to insert canvas');
        return;
      }
    }

    // Dynamic Chart.js loader
    async function ensureChartJs() {
      if (typeof Chart !== 'undefined') return Promise.resolve();
      return new Promise((resolve, reject) => {
        const src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = () => {
          console.info('Chart.js loaded dynamically');
          resolve();
        };
        s.onerror = (e) => reject(new Error('Failed to load Chart.js: ' + e));
        document.head.appendChild(s);
      });
    }

    await ensureChartJs();

    // Destroy previous instance if present
    if (window._raChartInstance) {
      try { window._raChartInstance.destroy(); } catch(e) { console.warn('destroy failed', e); }
      window._raChartInstance = null;
    }

    // Prepare data and render mixed chart
    const labels = ['Total Orders', 'Customers', 'Revenue'];
    const values = [totalBookings, customers, totalRevenue];

    const ctx = canvas.getContext('2d');
    window._raChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Values',
            data: values,
            yAxisID: 'y',
            borderWidth: 1
          },
          {
            type: 'line',
            label: '% Fulfillment',
            data: [fulfillment, fulfillment, fulfillment],
            yAxisID: 'y1',
            tension: 0.35,
            pointRadius: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
          tooltip: {
            callbacks: {
              label: (ctx) => {
                if (ctx.datasetIndex === 0) {
                  if (ctx.dataIndex === 2) return ` Revenue: ₦${Number(ctx.parsed.y||0).toLocaleString()}`;
                  return ` ${labels[ctx.dataIndex]}: ${Number(ctx.parsed.y||0).toLocaleString()}`;
                }
                return ` Fulfillment: ${Math.round(ctx.parsed.y)}%`;
              }
            }
          },
          legend: { display: true }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (v, i) => (i === 2 ? `₦${Number(v).toLocaleString()}` : Number(v).toLocaleString())
            }
          },
          y1: {
            position: 'right',
            beginAtZero: true,
            min: 0,
            max: 100,
            grid: { drawOnChartArea: false },
            ticks: { callback: (v) => `${v}%` }
          }
        }
      }
    });

    console.info('buildAnalyticsChart plotted successfully');
  } catch (err) {
    console.error('buildAnalyticsChart error:', err);
    // Fallback numeric display if chart fails
    try {
      const wrap = document.querySelector('.ra-card.ra-analytics .chart-wrap') || document.querySelector('.chart-wrap');
      if (wrap) {
        wrap.innerHTML = `
          <div style="display:flex;gap:20px;align-items:center;justify-content:center;height:160px;border-radius:8px;border:1px dashed #ddd;padding:8px">
            <div style="text-align:center"><div>Total Orders</div><div style="font-weight:700">${totalBookings}</div></div>
            <div style="text-align:center"><div>Customers</div><div style="font-weight:700">${customers}</div></div>
            <div style="text-align:center"><div>Revenue</div><div style="font-weight:700">₦${Number(totalRevenue).toLocaleString()}</div></div>
          </div>`;
      }
    } catch (_) {}
  }
}

/* Service Area Control (connected to backend) */
async function loadServiceAreas() {
  // Load washers list and build zone map from different possible fields
  const zoneBox = document.getElementById('zoneMap');
  const zoneNameEl = document.getElementById('zoneName');
  const zoneActiveEl = document.getElementById('zoneActiveCount');
  const zoneWasherListEl = document.getElementById('zoneWasherList');

  if (zoneBox) zoneBox.innerHTML = 'Loading service zones…';
  if (zoneActiveEl) zoneActiveEl.textContent = '…';
  if (zoneWasherListEl) zoneWasherListEl.innerHTML = `<div style="opacity:.7;padding:10px">Select a zone to view washers</div>`;

  const resp = await apiGetR('/washers/allWashers');
  if (!resp.ok) {
    if (zoneBox) zoneBox.textContent = 'Failed to load washers.';
    return;
  }
  const list = resp.body?.washer || [];

  // Build zone map from various field names
  const zoneMap = new Map();
  for (const w of list) {
    const zones = Array.isArray(w.serviceZones) ? w.serviceZones
                : Array.isArray(w.zones) ? w.zones
                : Array.isArray(w.coverageAreas) ? w.coverageAreas
                : [];
    for (const z of zones) {
      const zn = String(z || '').trim();
      if (!zn) continue;
      const cur = zoneMap.get(zn) || { name: zn, washers: [] };
      cur.washers.push(w);
      zoneMap.set(zn, cur);
    }
  }

  const zones = Array.from(zoneMap.values()).sort((a, b) => a.name.localeCompare(b.name));

  if (zoneBox) {
    zoneBox.innerHTML = zones.length
      ? `<ul style="list-style:none;padding:0;margin:0;display:grid;gap:8px;">
          ${zones.map(z => `
            <li class="zone-li" data-zone="${escapeHtml(z.name)}" style="padding:8px;border:1px solid #eee;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;">
              <span class="zone-label">${escapeHtml(z.name)}</span>
              <b class="zone-count">${z.washers.length} washer${z.washers.length !== 1 ? 's' : ''}</b>
            </li>`).join('')}
        </ul>`
      : '<div>No zones found yet.</div>';
  }

  // Render washers list into side panel
  function renderWasherList(zoneData) {
    if (!zoneWasherListEl) return;
    const washers = zoneData?.washers || [];
    if (!washers.length) {
      zoneWasherListEl.innerHTML = `<div style="opacity:.7;padding:10px">No washers in ${escapeHtml(zoneData.name)}</div>`;
      return;
    }

    const rowsHtml = washers.map(w => {
      const uid = w?.user?.id ?? w?.id ?? '';
      const name = escapeHtml(w?.user?.name || w?.user?.fullName || w?.name || '—');
      const phone = escapeHtml(w?.user?.phone || w?.user?.phoneNumber || w?.phone || '—');
      const available = !!w?.isAvailable;
      const rating = Number(w?.averageRating ?? w?.rating ?? 0).toFixed(1);
      const addr = escapeHtml(w?.address || w?.serviceArea || (w?.locationText || ''));

      return `
        <div class="zone-washer-row" data-uid="${uid}" style="display:flex;justify-content:space-between;align-items:center;padding:8px;border:1px solid #f1f5fb;border-radius:8px;margin-bottom:8px;background:#fff">
          <div style="flex:1;min-width:0">
            <div style="display:flex;gap:8px;align-items:center">
              <div style="width:36px;height:36px;border-radius:50%;background:#f0f5ff;display:grid;place-items:center;font-weight:700">${(name[0]||'W').toUpperCase()}</div>
              <div style="min-width:0">
                <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name}</div>
                <div style="font-size:12px;opacity:.7">${phone} ${addr ? '· ' + addr : ''}</div>
              </div>
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;margin-left:12px">
            <div><span class="badge ${available ? 'b-green' : 'b-red'}">${available ? 'Active' : 'Inactive'}</span></div>
            <div style="min-width:46px;text-align:right">${rating}</div>
            <div style="min-width:110px;text-align:right">
              <button class="btn small" data-act="view-washer" data-id="${uid}">View</button>
              <button class="btn ghost small" data-act="assign-zone" data-id="${uid}" data-zone="${escapeHtml(zoneData.name)}">Assign</button>
            </div>
          </div>
        </div>`;
    }).join('');

    zoneWasherListEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px">${rowsHtml}</div>`;
  }

  // Wire zone click handlers
  document.querySelectorAll('.zone-li').forEach((li) => {
    li.addEventListener('click', (e) => {
      document.querySelectorAll('.zone-li').forEach(x => x.style.background = '');
      li.style.background = '#eef6ff';
      const zone = li.dataset.zone;
      const zoneData = zoneMap.get(zone);
      if (!zoneData) return;
      if (zoneNameEl) zoneNameEl.textContent = zone;
      if (zoneActiveEl) zoneActiveEl.textContent = zoneData.washers.length;
      renderWasherList(zoneData);
    });
  });

  // Auto-select first zone if available
  if (zones.length) {
    const firstZone = zones[0].name;
    const firstLi = document.querySelector(`.zone-li[data-zone="${escapeHtml(firstZone)}"]`);
    if (firstLi) {
      firstLi.click();
    } else {
      if (zoneNameEl) zoneNameEl.textContent = zones[0].name;
      if (zoneActiveEl) zoneActiveEl.textContent = zones[0].washers.length;
      if (zoneWasherListEl) renderWasherList(zones[0]);
    }
  }

  // Hook up add washer to zone button with placeholder prompt logic
  const addBtn = document.getElementById('addWasherToZoneBtn');
  if (addBtn) {
    addBtn.onclick = async () => {
      const currentZone = zoneNameEl ? zoneNameEl.textContent : null;
      if (!currentZone) return alert('Select a zone first');
      const uid = prompt(`Enter Washer USER ID to add to zone "${currentZone}" (example: 3)`);
      if (!uid) return;
      try {
        const payload = { userId: uid, zone: currentZone };
        // Replace endpoint if backend differs
        const addResp = await apiPostR('/washers/addZone', payload);
        if (addResp && addResp.ok) {
          alert('Washer added to zone. Refreshing zones…');
          await loadServiceAreas();
        } else {
          alert(`Failed to add washer to zone (${addResp?.status || 'err'})`);
        }
      } catch (err) {
        console.warn('addWasherToZone failed', err);
        alert('Failed to add washer to zone (see console).');
      }
    };
  }
}

/* Pending washers list loader */
async function loadPendingWashers() {
  try {
    // Get all washers and filter KYC pending
    const all = await apiGet('/washers/allWashers'); // returns { washer: [...] }
    const list = (all?.washer || []).filter(w => String(w.kycStatus).toLowerCase() === 'pending');

    const box = $('#pendingWashers');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = `<div style="opacity:.7;padding:12px">No pending washers</div>`;
      return;
    }

    box.innerHTML = list.map(w => `
      <div class="pending-item" style="display:flex;justify-content:space-between;align-items:center;border:1px solid #e6ecf7;border-radius:10px;padding:10px;margin:8px 0;background:#fff">
        <div>
          <div><b>${w?.user?.name || w?.user?.email || 'Washer'}</b> · <small>${w.kycStatus}</small></div>
          <div style="opacity:.8">User ID: ${w?.user?.id}</div>
          <div>${w.idPhotoUrl ? `<a href="${w.idPhotoUrl}" target="_blank">ID Photo</a>` : 'No ID photo'}</div>
        </div>
        <div>
          <button class="btn" data-act="approve-washer" data-id="${w?.user?.id}">Approve</button>
          <button class="btn ghost" data-act="reject-washer" data-id="${w?.user?.id}">Reject</button>
        </div>
      </div>
    `).join('');
  } catch (e) {
    console.error('Failed to load pending washers:', e);
    const box = $('#pendingWashers');
    if (box) box.innerHTML = `<div style="color:#c33;padding:12px">Failed to load pending washers</div>`;
  }
}

// Global click handler for data-act actions
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const id  = a.getAttribute('data-id');
  const act = a.getAttribute('data-act');

  // Approve booking action
  if (act === 'approve' && a.closest('section.panel .bar')?.textContent.includes('Bookings')) {
    const r = await apiPatchR(`/bookings/approve/${id}`);
    if (r.ok) await loadBookings();
    return;
  }

  // Approve washer via API
  if (act === 'approve-washer' && id) {
    const r = await apiGetR(`/washers/approve/${id}`);
    if (r.ok) {
      alert('Washer approved');
      await loadWashers();
      await loadPendingWashers();
    } else {
      alert(`Approve failed (${r.status})`);
    }
    return;
  }

  // Reject washer via API
  if (act === 'reject-washer' && id) {
    const r = await apiGetR(`/washers/reject/${id}`);
    if (r.ok) {
      alert('Washer rejected');
      await loadWashers();
      await loadPendingWashers();
    } else {
      alert(`Reject failed (${r.status})`);
    }
  }
});

/* Service Menu Editor (read-only display) */
(function initServiceMenuDisplay() {
  const editor = document.querySelector('.svc-card.editor');
  if (!editor) return;

  const tbody = editor.querySelector('.editor-table .tbody');
  const tfoot = editor.querySelector('.editor-table .tfoot');

  // Hide add footer since admin cannot create from this UI
  if (tfoot) tfoot.style.display = 'none';

  // Normalize header label for status column
  const headCells = editor.querySelectorAll('.editor-table .thead .th');
  if (headCells?.length >= 5) {
    headCells[4].textContent = 'Status';
  }

  // NGN formatter
  const ngn = (n) => '₦' + Number(n ?? 0).toLocaleString();

  // Normalize service object fields with safe fallbacks
  function normalizeSvc(raw = {}) {
    const id =
      raw.id ?? raw.serviceId ?? raw._id ?? raw.uuid ?? raw.ID ?? '';

    const name =
      raw.name ?? raw.title ?? raw.serviceName ?? '—';

    const priceRaw =
      raw.price ?? raw.amount ?? raw.cost ?? raw.fee ?? 0;

    const washerName=
      raw.washerName ||
      raw?.washer?.user?.name ||
      raw?.service?.washer?.user?.name ||
      raw?.service?.washerName ||
      raw?.washer?.name ||
      '—';

    const statusVal = String(
      raw.status ?? raw.isActive ?? raw.active ?? ''
    ).toLowerCase();

    const isActive =
      typeof raw.isActive === 'boolean'
        ? raw.isActive
        : (statusVal === 'active' || statusVal === 'true' || statusVal === '1');

    return {
      id,
      name,
      price: Number(priceRaw) || 0,
      washerName,
      isActive
    };
  }

  // Row template for service display
  function rowTemplate(svcRaw) {
    const svc = normalizeSvc(svcRaw);

    const el = document.createElement('div');
    el.className = 'tr';
    el.dataset.id = svc.id;

    el.innerHTML = `
      <div class="td drag" title="Service">${svc.id ? '⋮⋮' : ''}</div>
      <div class="td"><div class="svc-name-r">${svc.name}</div></div>
      <div class="td"><div class="svc-price-r">${ngn(svc.price)}</div></div>
      <div class="svc-desc">${svc.washerName}</div>

      <div class="td action">
        <span class="badge ${svc.isActive ? 'b-green' : 'b-red'}">
          ${svc.isActive ? 'Active' : 'Inactive'}
        </span>
      </div>
    `;
    return el;
  }

  function renderEmpty(msg = 'No services yet.') {
    tbody.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'tr';
    empty.innerHTML = `<div class="td" style="grid-column: 1 / -1; opacity:.75; padding:10px">${msg}</div>`;
    tbody.appendChild(empty);
  }

  // Load services from backend and render
  async function loadServices() {
    tbody.innerHTML = '<div class="tr"><div class="td">Loading services…</div></div>';

    const r = await apiGetR('/services/active');
    console.log(r.body)
    if (!r.ok) {
      renderEmpty(`Failed to load services (${r.status})`);
      return;
    }

    const arr = Array.isArray(r.body) ? r.body : (r.body?.data || []);
    tbody.innerHTML = '';
    arr.forEach((svc) => tbody.appendChild(rowTemplate(svc)));
    if (!tbody.children.length) renderEmpty();
  }

  // Expose and load initially
  window.loadServices = loadServices;
  loadServices();
})();

// Dashboard preference toggles mapping
const DASHBOARD_TOGGLES = {
  fleetOverview: '.overview-container',
  analytics: '.ra-card.ra-analytics',
  washerPerformance: '.ra-card.ra-top',
};

// Find bookings panel section by header text
function findBookingsPanelSection() {
  const bars = document.querySelectorAll('section.panel .bar');
  for (const bar of bars) {
    if (bar.textContent.toLowerCase().includes('bookings')) {
      return bar.closest('section.panel');
    }
  }
  return null;
}

// Apply saved dashboard preferences to show/hide sections
function applyDashboardPrefs(prefs = {}) {
  const effective = {
    fleetOverview:     prefs.fleetOverview     ?? true,
    analytics:         prefs.analytics         ?? true,
    jobQueue:          prefs.jobQueue          ?? true,
    washerPerformance: prefs.washerPerformance ?? true,
  };

  const fleet = document.querySelector(DASHBOARD_TOGGLES.fleetOverview);
  if (fleet) fleet.style.display = effective.fleetOverview ? '' : 'none';

  const analyticsEl = document.querySelector(DASHBOARD_TOGGLES.analytics);
  if (analyticsEl) analyticsEl.style.display = effective.analytics ? '' : 'none';

  const bookingsPanel = findBookingsPanelSection();
  if (bookingsPanel) bookingsPanel.style.display = effective.jobQueue ? '' : 'none';

  const wp = document.querySelector(DASHBOARD_TOGGLES.washerPerformance);
  if (wp) wp.style.display = effective.washerPerformance ? '' : 'none';
}

function getDashboardPrefsLocal() {
  try { return JSON.parse(localStorage.getItem('dashboardPrefs') || 'null'); }
  catch { return null; }
}

// React to dashboardPrefs changes from other tabs
window.addEventListener('storage', (e) => {
  if (e.key === 'dashboardPrefs' || e.key === 'dashboardPrefs__ts') {
    applyDashboardPrefs(getDashboardPrefsLocal() || {});
  }
});

// Initialize on DOMContentLoaded
window.addEventListener('DOMContentLoaded', async () => {
  const localDashPrefs = getDashboardPrefsLocal();
  applyDashboardPrefs(localDashPrefs || {});

  await loadWelcome();
  await Promise.all([
    loadStats(),
    loadBookings(),
    loadWashers(),
    loadServices(),
    loadPendingWashers(),
    loadReportsAnalytics(),
    loadServiceAreas(),
  ]);
});
