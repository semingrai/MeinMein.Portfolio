// Editing tools. app.js loads this only when the local server answers.
import { state, hooks, h, select, renderLists, renderDetail } from '../app.js';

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

function move(id, to) {
  const from = state.items.findIndex(i => i.id === id);
  const target = Math.min(Math.max(to, 0), state.items.length - 1);
  if (from < 0 || from === target) return renderDetail();
  state.items.splice(target, 0, ...state.items.splice(from, 1));
  renderLists();
  renderDetail();
  saveSoon();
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
  if (state.items.some(i => i.id === result.id)) return select(result.id);
  say(`Adding ${result.title}…`);
  try {
    const item = await call('POST', '/api/item', { id: result.id });
    if (state.items.some(i => i.id === item.id)) return;
    item.color ||= await coverColor(item.cover).catch(() => null);
    state.items.push(item);
    select(item.id);
    saveSoon();
  } catch (err) {
    say(err.message, true);
  }
}

// ---------- search bar ----------

function searchBar() {
  const list = h('ul', { className: 'results', id: 'results', hidden: true });
  const input = h('input', {
    type: 'search', placeholder: 'Search an anime or show to add', autocomplete: 'off',
    'aria-label': 'Search an anime or show to add',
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
        const at = state.items.findIndex(i => i.id === r.id);
        return h('li', {}, h('button', { type: 'button', onclick: () => { close(); input.value = ''; add(r); } },
          h('img', { src: r.thumb, alt: '', width: 36, height: 51 }),
          h('span', {}, h('strong', {}, r.title), h('small', {}, [r.type, r.year, r.studio].filter(Boolean).join(', '))),
          h('em', {}, at < 0 ? 'Add' : `Ranked ${at + 1}`)));
      }), ...missing.map(m => h('li', { className: 'note' }, `The ${m} search is not answering right now.`)));
      list.hidden = false;
    } catch (err) {
      if (mine === run) note(err.message);
    }
  }

  input.addEventListener('input', () => {
    close();
    const q = input.value.trim();
    if (q.length < 2) return;
    note('Searching…');
    wait = setTimeout(() => lookUp(q), 350);
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); input.focus(); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [input, ...list.querySelectorAll('button')];
    const next = stops[stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  });
  document.addEventListener('pointerdown', e => box.contains(e.target) || close());
  return box;
}

// ---------- rating, rank and review fields ----------

function fields(item, index) {
  const scoreInput = h('input', {
    type: 'number', min: 0, max: 10, step: 0.1, value: item.score ?? '', placeholder: '–',
    oninput: e => {
      const ok = e.target.validity.valid;
      e.target.setAttribute('aria-invalid', String(!ok));
      if (!ok) return say('Ratings go from 0 to 10, with one decimal.', true);
      item.score = e.target.value === '' ? null : Number(e.target.value);
      renderLists();
      saveSoon();
    },
  });
  const rankInput = h('input', {
    type: 'number', min: 1, max: state.items.length, step: 1, value: index + 1,
    onchange: e => move(item.id, (Math.round(Number(e.target.value)) || index + 1) - 1),
  });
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
      h('label', {}, 'Rating out of 10', scoreInput),
      h('label', {}, 'Rank', rankInput),
      h('label', { className: 'wide' }, 'Review', review)),
    removeButton,
  ];
}

// ---------- drag to reorder ----------

let dragged = null;

function makeDraggable(li, item, index) {
  li.draggable = true;
  li.title = 'Drag to change the rank';
  li.addEventListener('dragstart', e => {
    dragged = item.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.title);
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => { dragged = null; li.classList.remove('dragging'); });
  li.addEventListener('dragover', e => {
    if (!dragged) return;
    e.preventDefault();
    const from = state.items.findIndex(i => i.id === dragged);
    li.classList.toggle('drop-above', index < from);
    li.classList.toggle('drop-below', index > from);
  });
  li.addEventListener('dragleave', () => li.classList.remove('drop-above', 'drop-below'));
  li.addEventListener('drop', e => {
    e.preventDefault();
    if (dragged) move(dragged, index);
  });
}

export function setup(initial) {
  document.body.classList.add('editing');
  hooks.detailBody = fields;
  hooks.row = makeDraggable;
  hooks.emptyText = 'Nothing here yet. Search a title above to add your first one.';
  document.getElementById('tools').append(searchBar(), publishButton, status);
  showState(initial);
}
