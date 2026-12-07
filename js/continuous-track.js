export function mountContinuousTrack(scroller, { items, speed = 30, focusRegion = scroller, pauseButton, pauseOnHover = true } = {}) {
  if (items.length < 2) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const repeats = items.map(item => {
    const copy = item.cloneNode(true);
    copy.dataset.carouselCopy = '';
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    return copy;
  });
  items[0].parentElement.append(...repeats);

  let cycle = 0;
  let frame = 0;
  let position = 0;
  let previousTime = 0;
  let interactionTimer;
  let inView = false;
  let hovering = false;
  let interacting = false;
  let paused = false;

  function advance(time) {
    const elapsed = Math.max(0, Math.min(time - previousTime, 50));
    previousTime = time;
    position = (position + elapsed * speed / 1000) % cycle;
    scroller.scrollLeft = position;
    frame = requestAnimationFrame(advance);
  }

  function syncAnimation() {
    const focused = focusRegion.contains(document.activeElement);
    if (!cycle || !inView || hovering || interacting || paused || focused || document.hidden || reducedMotion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!frame) {
      position = scroller.scrollLeft % cycle;
      previousTime = performance.now();
      frame = requestAnimationFrame(advance);
    }
  }

  function updateLayout() {
    const motionAllowed = !reducedMotion.matches;
    for (const repeat of repeats) repeat.hidden = !motionAllowed;
    cycle = motionAllowed ? repeats[0].offsetLeft - items[0].offsetLeft : 0;
    if (cycle <= scroller.clientWidth) {
      cycle = 0;
      for (const repeat of repeats) repeat.hidden = true;
    }
    if (pauseButton) pauseButton.hidden = !cycle;
    syncAnimation();
  }

  function pauseAfterInteraction() {
    clearTimeout(interactionTimer);
    interacting = true;
    syncAnimation();
    interactionTimer = setTimeout(() => {
      interacting = false;
      syncAnimation();
    }, 5000);
  }

  function togglePause() {
    paused = !paused;
    if (pauseButton) pauseButton.textContent = paused ? 'Retomar depoimentos' : 'Pausar depoimentos';
    syncAnimation();
  }

  pauseButton?.addEventListener('click', togglePause);
  scroller.addEventListener('pointerenter', event => {
    if (!pauseOnHover || event.pointerType !== 'mouse') return;
    hovering = true;
    syncAnimation();
  });
  scroller.addEventListener('pointerleave', event => {
    if (!pauseOnHover || event.pointerType !== 'mouse') return;
    hovering = false;
    syncAnimation();
  });
  scroller.addEventListener('touchstart', () => {
    clearTimeout(interactionTimer);
    interacting = true;
    syncAnimation();
  }, { passive: true });
  scroller.addEventListener('touchend', pauseAfterInteraction, { passive: true });
  scroller.addEventListener('touchcancel', pauseAfterInteraction, { passive: true });
  scroller.addEventListener('wheel', pauseAfterInteraction, { passive: true });
  focusRegion.addEventListener('focusin', syncAnimation);
  focusRegion.addEventListener('focusout', () => queueMicrotask(syncAnimation));
  document.addEventListener('visibilitychange', syncAnimation);
  reducedMotion.addEventListener('change', updateLayout);
  new ResizeObserver(updateLayout).observe(scroller);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncAnimation();
  }).observe(scroller);
  updateLayout();
  return togglePause;
}
