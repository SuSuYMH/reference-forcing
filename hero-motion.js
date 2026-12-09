'use strict';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function installHeroMotion() {
  const hero = document.querySelector('.project-hero');
  const wall = hero?.querySelector('.hero-filmwall');
  const toggle = hero?.querySelector('#hero-motion-toggle[data-motion-toggle]');
  if (!wall || !toggle) return;

  for (const track of wall.querySelectorAll('.hero-film-track')) {
    const group = track.querySelector('.hero-film-group');
    if (!group?.childElementCount) continue;
    track.style.setProperty('--hero-film-count', group.childElementCount);
    const copy = group.cloneNode(true);
    copy.setAttribute('data-film-copy', '');
    track.append(copy);
  }
  if (!wall.querySelector('[data-film-copy]')) return;

  let pausedByUser;
  let visible = !('IntersectionObserver' in window);
  const paused = () => pausedByUser ?? reducedMotion.matches;
  function update() {
    const userPaused = paused();
    wall.toggleAttribute('data-film-paused', userPaused || !visible || document.hidden);
    toggle.setAttribute('aria-pressed', String(userPaused));
    toggle.textContent = userPaused ? 'Resume motion' : 'Pause motion';
  }

  toggle.addEventListener('click', () => {
    pausedByUser = !paused();
    update();
  });
  reducedMotion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(hero);
  }
  update();
  wall.setAttribute('data-film-ready', '');
  toggle.hidden = false;
}

function revealSectionHeadings() {
  if (reducedMotion.matches || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('section-title-enter');
      observer.unobserve(entry.target);
    }
  }, {threshold: .18});
  for (const heading of document.querySelectorAll('.showcase-section > .section-title')) {
    observer.observe(heading);
  }
}

installHeroMotion();
revealSectionHeadings();
