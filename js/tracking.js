
async function fetchMyBooking() {
  // First try app helper if present
  try {
    if (typeof apiGetAllow404 === 'function') {
      const r = await apiGetAllow404('/bookings/myBooking');

      if (r == null) return null;
      if (r.__status === 404) return null;
      if (r.data) return r.data;
      if (r.body) return r.body.booking || r.body.data || r.body;
      if (r.ok && r.body) return r.body.booking || r.body.data || r.body;

      if (r.id || r.scheduledTime) return r;
    }
  } catch (e) {
    console.warn('apiGetAllow404 failed:', e);
  }


  try {
    const token = localStorage.getItem('token') || localStorage.getItem('authToken') || localStorage.getItem('accessToken');
    if (!token) return null;
    const res = await fetch((typeof API_BASE !== 'undefined' ? API_BASE : '') + '/bookings/myBooking', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      console.warn('direct fetch /bookings/myBooking failed', res.status);
      return null;
    }
    const body = await res.json().catch(() => null);
    // body might be { booking: {...} } or { data: {...} } or booking object directly
    return body?.data || body?.booking || body;
  } catch (e) {
    console.error('fetchMyBooking direct fetch failed:', e);
    return null;
  }
}

// Normalize washer/booking shape for the UI
function normalizeBookingForTracking(raw) {
  if (!raw) return null;
  // booking-level quick picks
  const booking = raw.booking || raw.data || raw || {};

  // Car/vehicle
  const car = booking.car || booking.vehicle || booking.carDetails || {};

  // Washer object — try multiple common shapes
  const washerCandidate = booking.washer || booking.assignedWasher || booking.service?.washer || booking.washerInfo || {};
  const washerUser = washerCandidate?.user || washerCandidate;

  // Location: try washer's currentLocation, then booking lat/lng
  const loc = washerCandidate?.location || washerCandidate?.currentLocation || booking?.washerLocation || {};
  const lat = Number(loc?.lat ?? loc?.latitude ?? washerCandidate?.latitude ?? booking?.latitude ?? NaN);
  const lng = Number(loc?.lng ?? loc?.longitude ?? washerCandidate?.longitude ?? booking?.longitude ?? NaN);

  // ETA: check several fields
  const eta = booking.etaText || booking.estimatedTimeOfArrival || booking.eta || booking.eta_seconds || null;

  // Compose normalized object
  return {
    id: booking.id || booking.bookingId || null,
    scheduledTime: booking.scheduledTime || booking.createdAt || null,
    eta,
    car: {
      brand: car.make || car.brand || car.manufacturer || null,
      model: car.model || car.name || null,
      year: car.year || null,
      plateNumber: car.plateNumber || car.plate || car.registration || null,
    },
    washer: {
      id: washerCandidate?.id || washerCandidate?.userId || washerUser?.id || null,
      name: washerUser?.name || washerCandidate?.name || `${washerUser?.firstName || ''} ${washerUser?.lastName || ''}`.trim() || 'Washer',
      rating: Number(washerCandidate?.rating ?? washerUser?.averageRating ?? NaN),
      ratingCount: Number(washerCandidate?.ratingCount ?? washerUser?.totalReviews ?? NaN),
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      rawWasher: washerCandidate
    },
    raw: booking
  };
}

// Render the normalized booking
function renderBooking(bkRaw) {
  const b = normalizeBookingForTracking(bkRaw);
  if (!b) {
    renderEmptyState();
    return;
  }

  // Vehicle line
  const parts = [
    b.car.brand,
    b.car.model,
    b.car.year ? String(b.car.year) : ''
  ].filter(Boolean).join(' ');
  const plate = b.car.plateNumber ? ` • ${b.car.plateNumber}` : '';
  const vehicleLine = (parts || '') + plate;

  const etaText = b.eta || '—';

  if (elVehicle()) {
    elVehicle().innerHTML = `
      <strong>Vehicle’s Detail:</strong> ${vehicleLine || '—'} <br>
      <strong>Estimated Time of Arrival:</strong> ${etaText}
    `;
  }

  // Washer card


// Washer photo element (create if not present)
function elWasherPhoto() {
  return _q(['#washerPhoto', '.washer-photo']) || _ensurePlaceholder('washerPhoto', 'Washer photo', '.tracking-container');
}
const washerPhotoEl = elWasherPhoto();

// Prefer image sources: washer.user.profilePictureUrl, washer.rawWasher.idPhotoUrl, fallback
const photoSrc =
  b.washer.rawWasher?.user?.profilePictureUrl ||
  b.washer.rawWasher?.idPhotoUrl ||
  b.washer.rawWasher?.pictureUrl ||
  '/assets/img/washer-default.png';

if (washerPhotoEl) {
  washerPhotoEl.innerHTML = `<img src="${photoSrc}" alt="Washer photo" style="width:80px;height:80px;border-radius:50%;object-fit:cover;border:1px solid #e2e8f0">`;
}

// Map / location
const mapEl = elMapBox();
if (mapEl) {
  if (b.washer.lat != null && b.washer.lng != null) {
    mapEl.innerHTML = `
      <div>
        <div><strong>${b.washer.name}</strong></div>
        <div>Lat: ${b.washer.lat.toFixed(5)}, Lng: ${b.washer.lng.toFixed(5)}</div>
        <div style="margin-top:6px">
          <a href="https://www.google.com/maps/search/?api=1&query=${b.washer.lat},${b.washer.lng}"
             target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
        </div>
      </div>
    `;
  } else {
    mapEl.textContent = 'Waiting for washer location…';
  }
}

  // Rating
  if (elRatingBox()) {
    const r = b.washer.rating;
    const rc = b.washer.ratingCount;
    if (Number.isFinite(r)) {
      const full = Math.round(r);
      elRatingBox().innerHTML = '⭐'.repeat(full) + '☆'.repeat(Math.max(0, 5 - full)) +
        `<br><span>${r.toFixed(1)}/5</span><br>` +
        `Based on ${Number.isFinite(rc) ? rc : '—'} reviews`;
    } else {
      elRatingBox().textContent = 'No ratings yet';
    }
  }

  

  // Save last rendered booking so polling can diff if needed
  window.__lastRenderedBooking = b.raw;
}

// Polling helpers (unchanged, but safer)
let pollTimer = null;
function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    try {
      const b = await fetchMyBooking();
      if (!b) return;
      renderBooking(b);
    } catch (e) {
      console.warn('polling fetch failed', e);
    }
  }, 10000);
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

// Boot (DOMContentLoaded)
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const booking = await fetchMyBooking();
    if (!booking) {
      renderEmptyState();
    } else {
      renderBooking(booking);
      startPolling();
    }
    wireSearch(); // keep existing search UX
  } catch (err) {
    console.error('Tracking init failed:', err);
    renderEmptyState();
  }
});

// cleanup
window.addEventListener('beforeunload', stopPolling);
