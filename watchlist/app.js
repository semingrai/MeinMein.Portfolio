import { playIntro } from './intro.js';
import { groupSeries, openings, partName, seriesName } from './series.js';

const $ = id => document.getElementById(id);

// Everything on the page is drawn from these. The order of items is the order set by hand. It decides
// the Top 5 and the first 20 places of the full ranking. Sorting below that never changes it.
export const state = { items: [], selected: null, open: new Set() };

export const BY_HAND = 20; // places set by hand. Everything below goes by rating.
export const alwaysLast = item => /^one piece\b/i.test(item.title);
const best = parts => Math.max(...parts.map(p => p.score ?? -1)); // unrated goes below every rating

export const topFive = () => state.items.filter(i => !alwaysLast(i)).slice(0, 5);

// The full ranking: one entry per title, but the parts of a series share one, placed where the best part is.
// From place 21 on the best rating comes first (a series counts with its best part), and One Piece is always last.
// Kept until the list changes, because drawing a long list asks for it very often.
let known = { list: '', entries: [] };
export function entries() {
  const list = state.items.map(i => [i.id, i.score, i.links]).join();
  if (known.list !== list) {
    const all = groupSeries(state.items).map(parts => ({
      key: parts.length > 1 ? `series ${parts.map(p => p.id).sort()[0]}` : parts[0].id, parts,
    }));
    const ranked = all.filter(e => !e.parts.some(alwaysLast));
    known = { list, entries: [
      ...ranked.slice(0, BY_HAND),
      ...ranked.slice(BY_HAND).sort((a, b) => best(b.parts) - best(a.parts)),
      ...all.filter(e => e.parts.some(alwaysLast)),
    ] };
  }
  return known.entries;
}

export const partsOf = item => entries().find(e => e.parts.includes(item)).parts;

// Where a title stands in the full ranking, or inside its series.
export function place(item) {
  const all = entries();
  const entry = all.findIndex(e => e.parts.includes(item));
  const { parts } = all[entry];
  return parts.length > 1
    ? { grouped: true, label: 'Rank in series', number: parts.indexOf(item) + 1, of: parts.length, entry }
    : { grouped: false, label: 'Rank', number: entry + 1, of: all.length, entry };
}

// Small element builder. Text is always set as text, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

export const score = item => (item.score === null ? null : item.score.toFixed(1));

const facts = item => [
  item.studio, item.year,
  item.episodes && `${item.episodes} episode${item.episodes === 1 ? '' : 's'}`,
].filter(Boolean).join(', ');

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Saved as "2024-03", or "2024" when only the year is known.
function watchedText(item) {
  if (!item.watched) return null;
  const [year, month] = item.watched.split('-');
  return `Watched ${month ? `${MONTHS[month - 1]} ` : ''}${year}`;
}

// Cover colours can be very dark or washed out. Keep the hue, fix the lightness.
export function accent(item) {
  if (!item?.color) return '#d9d4cb';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(item.color.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `hsl(${Math.round(hue * 60)} ${Math.round(Math.min(s, 0.8) * 100)}% ${Math.round(Math.min(Math.max(l, 0.64), 0.78) * 100)}%)`;
}

// The top 5 of either list match their diamond border. Everything below takes its cover's colour.
const special = item => topFive().includes(item) || place(item).entry < 5;
const tone = item => (special(item) ? '#aee0f7' : accent(item));

// The local editor fills these in. Visitors get the plain versions.
export const hooks = { detailBody: null, row: null, emptyText: 'Nothing here yet.' };

// Opening a top 5 title makes the panel and its cover pop out.
function pop() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const out = { duration: 480, easing: 'cubic-bezier(.2, .9, .3, 1)', fill: 'backwards' };
  if (!matchMedia('(max-width: 940px)').matches) { // the phone sheet already slides up
    $('detail').animate([
      { transform: 'translateX(50px) scale(.88)', opacity: 0 },
      { transform: 'scale(1.025)', opacity: 1, offset: 0.6 },
      { transform: 'none' },
    ], out);
  }
  $('detail').querySelector('.detail-main img').animate([
    { transform: 'scale(.6) rotate(-5deg)', opacity: 0 },
    { transform: 'scale(1.06) rotate(1deg)', opacity: 1, offset: 0.65 },
    { transform: 'none' },
  ], { ...out, duration: 560, delay: 90 });
}

// The opening plays on a loop for as long as its title stays open. Nothing is shown for it:
// clicking the big cover pauses it and plays it again.
const audio = Object.assign(new Audio(), { volume: 0.6 });
let playing = null; // the id of the title it belongs to

export function play(item) {
  const songs = openings(item);
  if (!songs.length || playing === item.id) return;
  playing = item.id;
  audio.loop = songs.length === 1;
  const start = i => {
    audio.src = songs[i].preview;
    audio.onended = () => start((i + 1) % songs.length);
    audio.play().catch(() => {}); // blocked or offline: the page just stays silent
  };
  start(0);
}

export function stopPlaying() {
  playing = null;
  audio.pause();
}

function pauseOrPlay() {
  if (!playing) return;
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

export function select(id, { open = true } = {}) {
  state.selected = id;
  renderLists();
  renderDetail();
  if (!open) return;
  const item = state.items.find(i => i.id === id);
  $('detail').scrollTop = 0;
  if (special(item)) pop();
  play(item);
  $('detail').classList.add('open'); // only matters on small screens, where this is a sheet
  if (matchMedia('(max-width: 940px)').matches) {
    document.body.classList.add('sheet-open');
    $('detail').querySelector('.close').focus();
  }
}

function closeSheet() {
  if (!$('detail').classList.contains('open')) return;
  $('detail').classList.remove('open');
  document.body.classList.remove('sheet-open');
  if (!matchMedia('(max-width: 940px)').matches) return; // on wide screens the panel stays
  stopPlaying();
  document.querySelector('.row[aria-current], .top-card[aria-current]')?.focus({ preventScroll: true });
}

export function renderLists() {
  const { items, selected } = state;
  const focusedItem = document.activeElement.closest('#top-list li, #ranking li');
  const focus = focusedItem && { list: focusedItem.closest('#top-list, #ranking'), key: focusedItem.dataset.key };
  const current = item => (item.id === selected ? 'true' : null);
  $('count').textContent = items.length ? `${items.length} title${items.length === 1 ? '' : 's'}, best first` : '';

  $('top').hidden = !items.length;
  $('top-list').replaceChildren(...topFive().map((item, i) => {
    const li = h('li', { 'data-key': item.id, style: `--accent:${tone(item)}` },
      h('button', { className: 'top-card', type: 'button', 'aria-current': current(item), onclick: () => select(item.id) },
        h('span', { className: 'poster' },
          h('img', { src: item.cover, alt: '', width: 230, height: 325 }),
          h('span', { className: 'poster-rank' }, String(i + 1)),
          score(item) && h('span', { className: 'poster-score' }, score(item))),
        h('span', { className: 'top-name' }, item.title)));
    hooks.row?.(li, item);
    return li;
  }));

  const row = (item, number, title = item.title) => {
    const li = h('li', { 'data-key': item.id, style: `--accent:${tone(item)}` },
      h('button', { className: 'row', type: 'button', 'aria-current': current(item), onclick: () => select(item.id) },
        h('span', { className: 'rank' }, String(number)),
        h('img', { src: item.cover, alt: '', width: 62, height: 88, loading: 'lazy' }),
        h('span', { className: 'row-text' },
          h('span', { className: 'row-title' }, title),
          h('span', { className: 'row-facts' }, facts(item)),
          item.review && h('span', { className: 'row-review' }, item.review)),
        score(item) && h('span', { className: 'row-score' }, score(item))));
    hooks.row?.(li, item);
    return li;
  };

  // A series is one entry that opens like a playlist.
  const seriesRow = (key, parts, number) => {
    const open = state.open.has(key);
    const name = seriesName(parts);
    const li = h('li', { 'data-key': key, className: 'group' },
      h('button', { className: 'row', type: 'button', 'aria-expanded': String(open), onclick: () => { state.open[open ? 'delete' : 'add'](key); renderLists(); } },
        h('span', { className: 'rank' }, String(number)),
        h('span', { className: 'stack' }, parts.slice(0, 3).map(p => h('img', { src: p.cover, alt: '', width: 62, height: 88, loading: 'lazy' }))),
        h('span', { className: 'row-text' },
          h('span', { className: 'row-title' }, name),
          h('span', { className: 'row-facts' }, `${parts.length} parts`)),
        h('span', { className: 'chevron', 'aria-hidden': 'true' })),
      open && h('ol', { className: 'parts' }, parts.map((p, i) => row(p, i + 1, partName(p, name)))));
    hooks.row?.(li, null);
    return li;
  };

  $('ranking').replaceChildren(...entries().map(({ key, parts }, i) => (parts.length > 1 ? seriesRow(key, parts, i + 1) : row(parts[0], i + 1))));

  // Redrawing drops keyboard focus, so put it back on the same spot.
  if (focus) focus.list.querySelector(`[data-key="${focus.key}"] > button`)?.focus({ preventScroll: true });

  $('message').hidden = items.length > 0;
  $('message').textContent = hooks.emptyText;
}

const plainBody = item => [
  item.watched && h('p', { className: 'watched' }, watchedText(item)),
  h('p', { className: item.review ? 'review' : 'review none' }, item.review || 'No review yet.'),
];

export function renderDetail() {
  const box = $('detail');
  if (playing !== state.selected) stopPlaying();
  const item = state.items.find(x => x.id === state.selected);
  box.hidden = !item;
  if (!item) return closeSheet();
  box.style.setProperty('--accent', tone(item));
  const i = topFive().indexOf(item);
  const spot = i >= 0 ? { label: 'Top 5', number: i + 1 } : place(item);
  // Previous and next walk through the Top 5 first, then down the ranking.
  const walk = [...new Set([...topFive(), ...entries().flatMap(e => e.parts)])];
  const at = walk.indexOf(item);
  const step = (label, to) => h('button', { type: 'button', className: 'step', disabled: !walk[to], onclick: () => select(walk[to].id) }, label);

  $('detail-body').replaceChildren(
    h('div', { className: 'detail-head' },
      h('div', {},
        h('h2', {}, item.title),
        h('p', { className: 'detail-facts' }, facts(item))),
      h('button', { type: 'button', className: 'close', 'aria-label': 'Close', onclick: closeSheet }, '×')),
    h('div', { className: 'detail-main' },
      h('img', { src: item.cover, alt: `Cover of ${item.title}`, width: 150, height: 212, onclick: pauseOrPlay }),
      h('dl', { className: 'numbers' },
        h('div', {}, h('dt', {}, spot.label), h('dd', { className: 'big' }, String(spot.number))),
        item.score !== null && h('div', { className: 'score-line' }, h('dt', {}, 'Rating'), h('dd', { className: 'big tint' }, score(item))))),
    ...(item.genres.length ? [h('p', { className: 'genres' }, item.genres.join(', '))] : []),
    ...(hooks.detailBody || plainBody)(item).filter(Boolean),
    h('div', { className: 'steps' }, step('← Previous', at - 1), step('Next →', at + 1)));
}

document.addEventListener('keydown', e => e.key === 'Escape' && closeSheet());
document.addEventListener('click', e => e.target.closest('#detail, .row, .top-card') || closeSheet());

async function start() {
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    state.items = (await res.json()).items;
  } catch (err) {
    console.error(err);
    hooks.emptyText = 'The list could not be loaded. Try refreshing the page.';
  }
  state.selected = (topFive()[0] || state.items[0])?.id ?? null;

  // The editor only exists while its server runs on this computer.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const res = await fetch('/api/status', { headers: { 'X-Watchlist': '1' } }).catch(() => null);
    if (res?.ok) {
      const editor = await import('./local/editor.js');
      editor.setup(await res.json());
    }
  }

  renderLists();
  renderDetail();
  playIntro(topFive().map(item => ({ cover: item.cover, color: accent(item) })));
}

start();
