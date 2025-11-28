//  Global JS (shared across pages)
import { apiGet, apiPost, apiPatch, API_BASE, tokenKey, authHeaders } from './config.js';
// Hamburger menu toggle
document.addEventListener("DOMContentLoaded", () => {
  const hamburger = document.querySelector(".hamburger");
  const nav = document.querySelector(".main-nav");

  if (hamburger && nav) {
    hamburger.addEventListener("click", () => {
      nav.classList.toggle("show");
    });
  }
});
// Animate hamburger to "X" and keep ARIA accurate
const $ham = document.getElementById("hamburger");
$ham?.addEventListener("click", () => {
  const isOpen = $ham.classList.toggle("is-open");
  $ham.setAttribute("aria-expanded", String(isOpen));
});
// Logout
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', () => {
    localStorage.removeItem(tokenKey);
    window.location.href = 'index.html#login';
  });


(function () {
  // Helpers 
  const $ = (s) => document.querySelector(s);

  function isAuthed() {
  return !!(localStorage.getItem('authToken') || localStorage.getItem('token'));
}

  function getUserRole() {
    // Look in multiple places and normalize
    let role =
      localStorage.getItem('userRole') ||
      sessionStorage.getItem('userRole') ||
      '';

    if (!role) {
      try {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        role = user.role || user.userRole || '';
      } catch {}
    }

    if (!role) {
      const token = localStorage.getItem('authToken') || '';
      if (token.split('.').length === 3) {
        try {
          const payload = JSON.parse(atob(token.split('.')[1]));
          role = payload.role || payload.claims?.role || '';
        } catch {}
      }
    }

    role = String(role).toLowerCase().trim();
    if (['admin', 'administrator', 'superadmin', 'staff-admin'].includes(role)) return 'admin';
    if (['washer', 'wash', 'operator', 'technician'].includes(role)) return 'washer';
    // default “car owner” bucket
    if (['car-owner', 'car_owner', 'owner', 'user', 'customer', 'client'].includes(role) || !role) return 'car-owner';
    return 'car-owner';
  }

  function resolveProfileByRole(role) {
    if (role === 'admin') return 'admin-profile.html';
    if (role === 'washer') return 'washer-profile.html';
    return 'car-owner-profile.html';
  }

  function resolveDashboardByRole(role) {
    if (role === 'admin') return 'admin-dashboard.html';
    if (role === 'washer') return 'washer-dashboard.html';
    return 'owner-dashboard.html'; // car-owner
  }

  function goLoginRedirect(intendedPath) {
    try { sessionStorage.setItem('authRedirect', intendedPath || location.pathname); } catch {}
    window.location.href = 'index.html#auth';
  }

  //  Attach guards to header links 
  function protectLink(sel, type) {
    const el = $(sel);
    if (!el) return;

    el.addEventListener('click', (e) => {
      const requiresAuth = el.hasAttribute('data-requires-auth');
     
      const baseHref = el.getAttribute('data-href') || el.getAttribute('href') || '';

      if (type === 'profile') {
        if (!isAuthed()) {
          e.preventDefault();
          goLoginRedirect('car-owner-profile.html'); 
          return;
        }
        e.preventDefault();
        const role = getUserRole();
        window.location.href = resolveProfileByRole(role);
        return;
      }

      if (type === 'dashboard') {
        if (!isAuthed()) {
          e.preventDefault();
          goLoginRedirect('dashboard.html');
          return;
        }
        e.preventDefault();
        const role = getUserRole();
        window.location.href = resolveDashboardByRole(role);
        return;
      }

      if (requiresAuth && !isAuthed()) {
        e.preventDefault();
        goLoginRedirect(baseHref || '/');
      }
    });
  }

  // Desktop
  protectLink('#navProfile', 'profile');
  protectLink('#navDashboard', 'dashboard');

  // Mobile
  protectLink('#mProfile', 'profile');
  protectLink('#mDashboard', 'dashboard');

  
  $('#loginBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    goLoginRedirect(location.pathname);
  });
  $('#signUpBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    goLoginRedirect(location.pathname);
  });

 
  const hamburger = $('#hamburger');
  const mobileMenu = $('#mobileMenu');
  if (hamburger && mobileMenu) {
    hamburger.addEventListener('click', () => {
      const open = mobileMenu.classList.toggle('open');
      hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
})();
//Logout button ids: support both #logoutBtn and #logoutBtnTop
(() => {
  const ids = ['logoutBtn', 'logoutBtnTop'];
  ids.forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('click', () => {
      try {
        if (typeof tokenKey !== 'undefined') localStorage.removeItem(tokenKey);
        localStorage.removeItem('authToken');
        localStorage.removeItem('token');
      } catch {}
      window.location.href = 'index.html#login';
    });
  });
})();