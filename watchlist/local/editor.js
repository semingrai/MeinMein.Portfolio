// Editing tools. app.js loads this only when the local server answers.
import { BY_HAND, MONTHS, alwaysLast, state, topFive, hooks, h, entries, partsOf, place, play, select, stopPlaying, renderLists, renderDetail } from '../app.js';
import { jojoOpenings } from '../series.js';

const status = h('p', { className: 'save-status', role: 'status' });
const publishButton = h('button', { type: 'button', className: 'publish', onclick: publish }, 'Publish');

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'X-Watchlist': '1', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('The editor is not running. Open edit-watchlist.cmd again.');
  }
  const json = await res.json();
  if (!res.ok) throw new Error(json.error);
  return json;
}

function say(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function showState({ live, unpublished }) {
  publishButton.disabled = !live || !unpublished;
  say(!live ? 'Saved on this computer. The page is not live yet.'
    : unpublished ? 'Saved on this computer. Not published yet.' : 'Everything is published.');
}

// ---------- saving ----------

let timer = null;
let dirty = false;
let saving = Promise.resolve();

function saveSoon() {
  dirty = true;
  say('Saving…');
  clearTimeout(timer);
  timer = setTimeout(saveNow, 500);
}

function saveNow() {
  clearTimeout(timer);
  saving = saving.then(async () => {
    if (!dirty) return true;
    dirty = false;
    try {
      const result = await call('PUT', '/api/items', { items: state.items });
      if (!dirty) showState(result);
      return true;
    } catch (err) {
      dirty = true;
      say(`Not saved. ${err.message}`, true);
      return false;
    }
  });
  return saving;
}

addEventListener('beforeunload', e => {
  if (!dirty) return;
  saveNow();
  e.preventDefault();
});

async function publish() {
  publishButton.disabled = true;
  if (!(await saveNow())) { publishButton.disabled = false; return; }
  say('Publishing…');
  try {
    showState(await call('POST', '/api/publish'));
    say('Published. The live page updates in about a minute.');
  } catch (err) {
    publishButton.disabled = false;
    say(err.message, true);
  }
}

// ---------- changing the list ----------

function reorder(items) {
  const changed = items.some((item, i) => item !== state.items[i]);
  state.items = items;
  renderLists();
  renderDetail();
  if (changed) saveSoon();
}

// Takes one thing out of a list and puts it back at another place.
function shifted(list, from, to) {
  const rest = list.filter((_, i) => i !== from);
  rest.splice(Math.min(Math.max(to, 0), rest.length), 0, list[from]);
  return rest;
}

// A spot in the Top 5.
function moveOverall(id, to) {
  const item = state.items.find(i => i.id === id);
  const next = topFive().filter(i => i !== item)[Math.max(to, 0)]; // the title it goes in front of
  const rest = state.items.filter(i => i !== item);
  rest.splice(next ? rest.indexOf(next) : rest.length, 0, item);
  reorder(rest);
}

// A spot inside a series. Other titles keep their places.
function movePart(id, to) {
  const parts = partsOf(state.items.find(i => i.id === id));
  const order = shifted(parts, parts.findIndex(i => i.id === id), to);
  reorder(state.items.map(item => (parts.includes(item) ? order.shift() : item)));
}

// A spot in the full ranking, where a series counts as one. Only the first 20 are set by hand.
function moveEntry(key, to) {
  const all = entries();
  const from = all.findIndex(e => e.key === key);
  const { parts } = all[from];
  if (to >= BY_HAND && from >= BY_HAND) {
    reorder(state.items);
    return say(`Below ${BY_HAND}, titles are sorted by rating. Change the rating, or drag it into the top ${BY_HAND}.`);
  }
  if (from === to) return reorder(state.items);
  const others = all.filter(e => e.key !== key);
  let moving = parts;
  let next;
  if (to < BY_HAND) {
    next = others[Math.max(to, 0)]?.parts[0]; // the title it goes in front of
    const end = next ? state.items.indexOf(next) : state.items.length;
    const ahead = parts.filter(p => state.items.indexOf(p) < end);
    moving = ahead.length ? ahead : [parts[0]];
  } else {
    // It leaves the first 20, so the best one below moves up into place 20.
    const up = others[BY_HAND - 1];
    const below = others.slice(BY_HAND - 1).flatMap(e => e.parts).filter(i => !alwaysLast(i));
    next = state.items.find(i => below.includes(i));
    moving = [up.parts[0], ...parts];
  }
  if (moving.includes(next)) next = state.items.slice(state.items.indexOf(next)).find(i => !moving.includes(i));
  const rest = state.items.filter(i => !moving.includes(i));
  rest.splice(next ? rest.indexOf(next) : rest.length, 0, ...moving);
  reorder(rest);
}

function remove(id) {
  const at = state.items.findIndex(i => i.id === id);
  state.items.splice(at, 1);
  state.selected = (state.items[at] || state.items[at - 1])?.id ?? null;
  renderLists();
  renderDetail();
  saveSoon();
}

// AniList gives most covers a colour. For the rest, take the strongest one from the picture.
async function coverColor(src) {
  const img = Object.assign(new Image(), { src });
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: 24, height: 34 });
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 24, 34);
  const px = ctx.getImageData(0, 0, 24, 34).data;
  let best = null, strength = -1;
  for (let i = 0; i < px.length; i += 4) {
    const rgb = [px[i], px[i + 1], px[i + 2]];
    const s = Math.max(...rgb) - Math.min(...rgb);
    if (s > strength) { strength = s; best = rgb; }
  }
  return `#${best.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

async function add(result) {
  say(`Adding ${result.title}…`);
  try {
    const item = await call('POST', '/api/item', { id: result.id });
    if (state.items.some(i => i.id === item.id)) return true;
    item.color ||= await coverColor(item.cover).catch(() => null);
    state.items.push(item);
    select(item.id, { open: false });
    saveSoon();
    return true;
  } catch (err) {
    say(err.message, true);
    return false;
  }
}

// ---------- search bar ----------

function searchBar() {
  const list = h('ul', { className: 'results', id: 'results', hidden: true });
  const input = h('input', {
    type: 'search', placeholder: 'Search any anime or show', autocomplete: 'off',
    'aria-label': 'Search any anime or show',
  });
  const box = h('div', { className: 'search' }, input, list);
  let run = 0;
  let wait;

  const close = () => { run++; clearTimeout(wait); list.hidden = true; };
  const note = message => { list.replaceChildren(h('li', { className: 'note' }, message)); list.hidden = false; };

  async function lookUp(q) {
    const mine = ++run;
    try {
      const { results, missing } = await call('GET', `/api/search?q=${encodeURIComponent(q)}`);
      if (mine !== run) return;
      if (!results.length) return note(`Nothing found for “${q}”. Try the original or a shorter title.`);
      list.replaceChildren(...results.map(r => {
        const listed = () => state.items.some(i => i.id === r.id);
        const label = h('em', {});
        const show = () => {
          label.textContent = listed() ? 'On your list' : '+ Add';
          label.classList.toggle('added', listed());
        };
        show();
        // The results stay open after adding, so several titles can go in at once.
        const button = h('button', { type: 'button', onclick: async () => {
          if (listed()) { close(); return select(r.id); }
          button.disabled = true;
          label.textContent = 'Adding…';
          await add(r);
          button.disabled = false;
          show();
        } },
          h('img', { src: r.thumb, alt: '', width: 46, height: 65 }),
          h('span', {}, h('strong', {}, r.title), h('small', {}, [r.type, r.year, r.studio].filter(Boolean).join(', '))),
          label);
        return h('li', {}, button);
      }), ...missing.map(m => h('li', { className: 'note' }, `The ${m} search is not answering right now.`)));
      list.hidden = false;
    } catch (err) {
      if (mine === run) note(err.message);
    }
  }

  input.addEventListener('focus', () => { if (input.value.trim() && list.querySelector('button')) list.hidden = false; });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.target.closest('input, textarea, select')) return;
    e.preventDefault();
    input.focus();
  });
  input.addEventListener('input', () => {
    close();
    const q = input.value.trim();
    if (q.length < 2) return;
    note('Searching…');
    wait = setTimeout(() => lookUp(q), 350);
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); input.focus(); }
    if (e.key === 'Enter' && e.target === input) {
      list.querySelector('button')?.click(); // Enter adds the first result
      input.select(); // typing again starts a new search
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [input, ...list.querySelectorAll('button')];
    const next = stops[stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  });
  document.addEventListener('pointerdown', e => box.contains(e.target) || close());
  return box;
}

// ---------- opening song ----------
// JoJo parts bring their own. For everything else, pick it here once.

function openingField(item) {
  const list = h('ul', { className: 'songs' });
  const note = message => list.replaceChildren(h('li', { className: 'note' }, message));
  const input = h('input', { type: 'search', placeholder: 'Search the opening song', autocomplete: 'off', 'aria-label': 'Search the opening song' });
  let run = 0;
  let wait;

  const choose = song => {
    item.opening = song;
    stopPlaying();
    if (song) play(item);
    input.value = '';
    showChosen();
    saveSoon();
  };
  const showChosen = () => list.replaceChildren(...(item.opening
    ? [h('li', {}, h('span', {}, `${item.opening.song}, ${item.opening.artist}`), h('button', { type: 'button', className: 'remove', onclick: () => choose(null) }, 'Remove'))] : []));

  input.addEventListener('input', () => {
    clearTimeout(wait);
    const mine = ++run;
    const q = input.value.trim();
    if (q.length < 2) return showChosen();
    wait = setTimeout(async () => {
      try {
        const { songs } = await call('GET', `/api/songs?q=${encodeURIComponent(q)}`);
        if (mine !== run) return;
        if (!songs.length) return note('No song found. Try the song name with the artist.');
        list.replaceChildren(...songs.map(s => h('li', {}, h('button', { type: 'button', onclick: () => choose(s) }, h('strong', {}, s.song), h('small', {}, s.artist)))));
      } catch (err) {
        if (mine === run) note(err.message);
      }
    }, 400);
  });
  showChosen();
  return h('div', { className: 'wide opening-field' }, h('span', {}, 'Opening'), input, list);
}

// ---------- rating, rank and review fields ----------

function fields(item) {
  const spot = place(item);
  const scoreInput = h('input', {
    type: 'number', min: 0, max: 10, step: 0.1, value: item.score ?? '', placeholder: '–',
    oninput: e => {
      const ok = e.target.validity.valid;
      e.target.setAttribute('aria-invalid', String(!ok));
      if (!ok) return say('Ratings go from 0 to 10, with one decimal.', true);
      item.score = e.target.value === '' ? null : Number(e.target.value);
      renderLists(); // below 20 this can move it
      rankInput.value = place(item).number;
      saveSoon();
    },
  });
  const rankInput = h('input', {
    type: 'number', min: 1, max: spot.of, step: 1, value: spot.number,
    onchange: e => (spot.grouped ? movePart : moveEntry)(item.id, (Math.round(Number(e.target.value)) || spot.number) - 1),
  });
  const [year = '', month = ''] = (item.watched || '').split('-');
  const thisYear = new Date().getFullYear();
  const option = (value, label, chosen) => h('option', { value, selected: value === chosen }, label);
  const monthSelect = h('select', { 'aria-label': 'Month watched', onchange: () => {
    if (monthSelect.value && !yearSelect.value) yearSelect.value = String(thisYear);
    setWatched();
  } }, option('', 'Month', month), MONTHS.map((m, i) => option(String(i + 1).padStart(2, '0'), m, month)));
  const yearSelect = h('select', { 'aria-label': 'Year watched', onchange: () => {
    if (!yearSelect.value) monthSelect.value = '';
    setWatched();
  } }, option('', 'Year', year), Array.from({ length: thisYear - 1979 }, (_, i) => String(thisYear - i)).map(y => option(y, y, year)));
  function setWatched() {
    item.watched = [yearSelect.value, monthSelect.value].filter(Boolean).join('-') || null;
    saveSoon();
  }

  const review = h('textarea', {
    rows: 5, maxLength: 2000, value: item.review, placeholder: 'A few lines about it',
    oninput: e => { item.review = e.target.value; renderLists(); saveSoon(); },
  });
  const removeButton = h('button', { type: 'button', className: 'remove', onclick: () => {
    if (removeButton.dataset.sure) return remove(item.id);
    removeButton.dataset.sure = '1';
    removeButton.textContent = 'Click again to remove it and its review';
  }, onblur: () => { delete removeButton.dataset.sure; removeButton.textContent = 'Remove from list'; } }, 'Remove from list');

  return [
    h('div', { className: 'fields' },
      h('label', {}, 'Rating', scoreInput),
      h('label', {}, spot.label, rankInput),
      h('div', { className: 'wide watched-fields' }, h('span', {}, 'Watched'), monthSelect, yearSelect),
      jojoOpenings(item).length ? null : openingField(item),
      h('label', { className: 'wide' }, 'Review', review)),
    removeButton,
  ];
}

// ---------- drag to reorder ----------
// Works in the Top 5, in the ranking and inside a series. The others move aside while you drag.
// A title dragged from one list onto another takes that spot there.

let drag = null; // over: a title in another list, last: the one just swapped with

const kind = li => (li.parentElement.id === 'top-list' ? 'top' : li.parentElement.id === 'ranking' ? 'entry' : 'part');
const MOVES = { top: moveOverall, entry: moveEntry, part: movePart };

function makeDraggable(li, item) { // no item means a whole series
  li.draggable = true;
  li.querySelectorAll('img').forEach(img => { img.draggable = false; });
  if (li.querySelector('.row')) li.prepend(h('span', { className: 'grip', title: 'Drag to change the rank', 'aria-hidden': 'true' }, '⠿'));
  li.addEventListener('dragstart', e => {
    e.stopPropagation(); // a part sits inside the group, which can be dragged too
    drag = { key: li.dataset.key, item, li, from: kind(li), over: null, last: null };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item?.title ?? li.dataset.key);
    setTimeout(() => li.classList.add('dragging')); // after the browser has taken its picture
  });
  li.addEventListener('dragend', e => {
    e.stopPropagation();
    const { key, over } = drag;
    const spot = over || li;
    drag = null;
    const to = [...spot.parentElement.children].indexOf(spot);
    const go = MOVES[kind(spot)];
    renderLists(); // Escape puts everything back
    if (e.dataTransfer.dropEffect !== 'none') go(key, to);
  });
}

// The title under the pointer, if the dragged one can take its spot.
function targetOf(e) {
  let li = e.target.closest?.('#top-list > li, #ranking li');
  if (!li) return null;
  const series = drag.item && place(drag.item).grouped ? partsOf(drag.item).map(i => i.id) : null;
  if (kind(li) === 'part' && !series) li = li.closest('#ranking > li');
  if (kind(li) === 'top') return drag.item ? li : null; // a whole series does not fit one spot
  return !series || (kind(li) === 'part' && series.includes(li.dataset.key)) ? li : null;
}

function dragOver(e) {
  if (!drag) return;
  e.preventDefault(); // letting go anywhere counts
  e.dataTransfer.dropEffect = 'move';
  const target = targetOf(e);
  if (!target) return;
  if (target === drag.li) { drag.last = null; return; }
  if (target === drag.last) return; // already swapped, do not swap straight back
  drag.last = target;
  drag.over?.classList.remove('drop-here');
  drag.over = null;
  if (kind(target) !== drag.from) {
    drag.over = target;
    target.classList.add('drop-here');
    return;
  }
  // Take the spot of the title under the pointer. The ones in between shift over.
  const places = [...target.parentElement.children];
  target[places.indexOf(drag.li) > places.indexOf(target) ? 'before' : 'after'](drag.li);
}

// Titles added before the links existed get them once, when the editor opens.
async function findLinks() {
  const missing = state.items.filter(i => i.id.startsWith('anilist-') && typeof i.links !== 'string');
  if (!missing.length) return;
  try {
    const { links } = await call('POST', '/api/links', { ids: missing.map(i => i.id) });
    for (const item of missing) if (links[item.id] !== undefined) item.links = links[item.id];
    renderLists();
    saveSoon();
  } catch (err) {
    console.error(err); // tried again next time; parts with matching names are grouped anyway
  }
}

export function setup(initial) {
  document.body.classList.add('editing');
  hooks.detailBody = fields;
  hooks.row = makeDraggable;
  document.addEventListener('dragover', dragOver);
  document.addEventListener('drop', dragOver); // a quick flick may end without a last dragover
  hooks.emptyText = 'Nothing here yet. Search a title above to add your first one.';
  document.getElementById('tools').append(searchBar(), publishButton, status);
  showState(initial);
  setTimeout(findLinks, 4000); // after the opening animation
}
