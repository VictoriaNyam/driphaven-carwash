
const navToggle = document.getElementById('navToggle');
const mainNav = document.getElementById('mainNav');

navToggle?.addEventListener('click', () => {
  mainNav.classList.toggle('open');
  navToggle.setAttribute('aria-expanded', mainNav.classList.contains('open'));
});


//hamburger
document.addEventListener("DOMContentLoaded", () => {
  const hamburger = document.querySelector(".hamburger");
  const nav = document.querySelector(".mobile-menu");

  if (hamburger && nav) {
    hamburger.addEventListener("click", () => {
      nav.classList.toggle("show");
    });
  }
});

// --- Services Slider ---
document.addEventListener("DOMContentLoaded", () => {
  const track = document.getElementById("servicesTrack");
  const nextBtn = document.getElementById("nextBtn");
  const prevBtn = document.getElementById("prevBtn");

  let index = 0;
  const cards = document.querySelectorAll(".service-card");
  const total = cards.length;

  function updateSlider() {
    const width = cards[0].offsetWidth + 16; 
    track.style.transform = `translateX(-${index * width}px)`;
  }

  nextBtn.addEventListener("click", () => {
    if (index < total - 1) index++;
    updateSlider();
  });

  prevBtn.addEventListener("click", () => {
    if (index > 0) index--;
    updateSlider();
  });

  // Touch swipe for mobile
  let startX = 0;
  track.addEventListener("touchstart", (e) => startX = e.touches[0].clientX);
  track.addEventListener("touchend", (e) => {
    const endX = e.changedTouches[0].clientX;
    if (startX - endX > 50 && index < total - 1) index++;
    if (endX - startX > 50 && index > 0) index--;
    updateSlider();
  });
});

