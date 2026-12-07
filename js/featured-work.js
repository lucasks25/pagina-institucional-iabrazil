import { mountContinuousTrack } from './continuous-track.js?v=20261207-numeros';

const reviews = document.querySelector('#reviews');
const list = reviews?.querySelector('#reviews-list');
const preview = reviews?.querySelector('#client-review-preview');

if (list) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!list.children.length && local && preview) {
    list.append(preview.content.cloneNode(true));
    const note = reviews.querySelector('.client-reviews-note');
    if (note) note.hidden = false;
  }

  const cards = [...list.querySelectorAll('.client-review')];
  reviews.hidden = !cards.length;
  document.querySelectorAll('[data-reviews-link]').forEach(link => { link.hidden = reviews.hidden; });

  mountContinuousTrack(list, {
    items: cards,
    focusRegion: reviews,
    pauseButton: reviews.querySelector('[data-reviews-autoplay]'),
  });
}
