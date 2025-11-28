import { listAllServices, listMyCars, createBooking, getCurrentPositionOnce } from './config.js';

// Verify required helper functions are present
(function verifyHelpers() {
  const fns = {
    listAllServices,
    listMyCars,
    createBooking,
    getCurrentPositionOnce,
  };
  const missing = Object.entries(fns)
    .filter(([_, fn]) => typeof fn !== 'function')
    .map(([name]) => name);

  if (missing.length) {
    console.warn('Config helpers missing:', missing);
  } else {
    console.log('Config helpers OK');
  }
})();

// Horizontal slider initializer for vehicle/package carousels
(function () {
  const SELECTORS = [
    { root: '[data-veh-slider]', track: '[data-veh-track]', prev: '[data-veh-prev]', next: '[data-veh-next]' },
    { root: '[data-slider]',     track: '[data-track]',     prev: '[data-prev]',     next: '[data-next]' }
  ];

  function initOne(rootSel, trackSel, prevSel, nextSel) {
    document.querySelectorAll(rootSel).forEach(root => {
      const track = root.querySelector(trackSel);
      const prev  = root.querySelector(prevSel);
      const next  = root.querySelector(nextSel);
      if (!track || !prev || !next) return;

      const getStep = () => {
        const first = track.children[0];
        if (!first) return 240;
        const style = getComputedStyle(track);
        const gap = parseFloat(style.columnGap || style.gap || 0);
        return first.getBoundingClientRect().width + gap;
      };

      const scrollByStep = (dir) => {
        track.scrollBy({ left: dir * getStep(), behavior: 'smooth' });
      };

      prev.addEventListener('click', () => scrollByStep(-1));
      next.addEventListener('click', () => scrollByStep(1));

      // Keyboard navigation and horizontal-wheel support
      track.setAttribute('tabindex', '0');
      track.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') scrollByStep(1);
        if (e.key === 'ArrowLeft')  scrollByStep(-1);
      });
      track.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
        e.preventDefault();
        track.scrollLeft += e.deltaX;
      }, { passive: false });
    });
  }

  SELECTORS.forEach(s => initOne(s.root, s.track, s.prev, s.next));
})();

// Booking form widget: load services, cars and submit booking
(async () => {
  const $ = (sel, el=document) => el.querySelector(sel);
  const $$ = (sel, el=document) => [...el.querySelectorAll(sel)];
  const elBookingCard = $('.form-card'); // booking form container
  if (!elBookingCard) return; // defend against missing page structure

  // Insert Service + Car selectors into the form
  const ui = document.createElement('div');
  ui.className = 'form-row';
  ui.innerHTML = `
    <div>
      <label>Service</label>
      <select id="svcSelect"><option>Loading services...</option></select>
    </div>
    <div>
      <label>Your Car</label>
      <select id="carSelect"><option>Loading cars...</option></select>
    </div>
  `;
  elBookingCard.appendChild(ui);

  // Insert date/time input with guidance
  const dtWrap = document.createElement('div');
  dtWrap.className = 'form-row';
  dtWrap.innerHTML = `
    <div>
      <label>Preferred Date & Time</label>
      <input id="whenInput" type="datetime-local" />
      <p class="muted small">If left empty, we’ll schedule ~30 minutes from now.</p>
    </div>
  `;
  elBookingCard.appendChild(dtWrap);

  // DOM references for selects
  const svcSelect = $('#svcSelect');
  const carSelect = $('#carSelect');

  // Load available services from backend
  let services = [];
  try {
    services = await listAllServices(); // expected array of {id, name, price, ...}
    if (!Array.isArray(services)) services = [];
  } catch (e) {
    console.error('Failed to load services', e);
    services = [];
  }
  svcSelect.innerHTML = services.length
    ? `<option value="">Select a service</option>` +
      services.map(s => `<option value="${s.id}">${s.name} — ₦${(s.price||0).toLocaleString()}</option>`).join('')
    : `<option value="">No services yet</option>`;

  // Load user's cars from backend
  let cars = [];
  try {
    cars = await listMyCars(); // expected array of {id, make, model, plateNumber, ...}
    if (!Array.isArray(cars)) cars = [];
  } catch (e) {
    console.error('Failed to load cars', e);
    cars = [];
  }
  carSelect.innerHTML = cars.length
    ? `<option value="">Select your car</option>` +
      cars.map(c => `<option value="${c.id}">${c.make||''} ${c.model||''} (${c.plateNumber||'no-plate'})</option>`).join('')
    : `<option value="">No cars found — add a car on your dashboard first.</option>`;

  // Bind submit action to create booking
  const submitBtn = $('.actions .submit');
  if (!submitBtn) return;

  submitBtn.addEventListener('click', async () => {
    try {
      // Require authentication token
      const token = localStorage.getItem('authToken') || localStorage.getItem('token') || '';
      if (!token) {
        alert('Please log in first (you need to be a User).');
        location.href = 'index.html#login';
        return;
      }

      // Validate selected service and car
      const serviceId = Number(svcSelect.value);
      const carId = Number(carSelect.value);
      if (!serviceId) return alert('Please select a service.');
      if (!carId)     return alert('Please select your car.');

      // Determine scheduled time (use input or default to now+30min)
      const whenEl = $('#whenInput');
      let scheduledTime;
      if (whenEl && whenEl.value) {
        scheduledTime = new Date(whenEl.value); // local datetime -> Date
      } else {
        scheduledTime = new Date(Date.now() + 30 * 60 * 1000);
      }
      const scheduledISO = scheduledTime.toISOString();

      // Obtain geolocation with fallback coordinates
      const where = await getCurrentPositionOnce();
      const latitude  = where?.lat ?? 6.422526;
      const longitude = where?.lng ?? 3.402397;

      // Compose payload and call createBooking
      const payload = { carId, serviceId, scheduledTime: scheduledISO, latitude, longitude };
      const result = await createBooking(payload);

      // Success feedback
      console.log('Booking created:', result);
      alert('Booking created successfully! You can track it from your dashboard.');
      // Optionally redirect to tracking page:
      // location.href = 'tracking.html';
    } catch (err) {
      console.error(err);
      const msg = err?.message || String(err);
      if (/401|403/i.test(msg)) {
        alert('Session expired. Please log in again.');
        localStorage.removeItem('authToken'); localStorage.removeItem('token');
        location.href = 'index.html#login';
        return;
      }
      alert(`Booking failed: ${msg}`);
    }
  });
})();
