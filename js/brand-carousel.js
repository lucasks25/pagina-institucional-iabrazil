import { mountContinuousTrack } from './continuous-track.js?v=20261207-numeros';

export function mountBrandCarousel(root) {
  const items = [...root.querySelectorAll('.brand-list li')];
  const togglePause = mountContinuousTrack(root, { items, speed: 35, pauseOnHover: false });
  if (!togglePause) return;

  root.addEventListener('keydown', event => {
    if (event.key !== ' ' || event.target !== root) return;
    event.preventDefault();
    togglePause();
  });
}
