// Local editor for the watchlist. Runs only on this computer (127.0.0.1).
// The public site is plain files, so visitors have nothing to save to.
// Start it with edit-watchlist.cmd. No packages to install.

const http = require('http');
const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 4178;
const SITE = path.resolve(__dirname, '..');
const REPO = path.resolve(SITE, '..');
const DATA = path.join(SITE, 'data.json');
const COVERS = path.join(SITE, 'covers');
const PAGE = `http://localhost:${PORT}/watchlist/`;
const MAX_COVER = 1.5 * 1024 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
};

class UserError extends Error {}

// ---------- title search ----------

async function getJson(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
  if (res.status === 429) throw new UserError('Too many searches. Wait a minute and try again.');
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

async function anilist(query, variables) {
  const json = await getJson('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return json.data;
}

const ANIME_FIELDS = `id title { english romaji } format episodes seasonYear startDate { year }
  genres studios(isMain: true) { nodes { name } } coverImage { extraLarge medium color }`;

function fromAnilist(m) {
  return {
    id: `anilist-${m.id}`,
    title: m.title.english || m.title.romaji,
    type: m.format === 'MOVIE' ? 'Anime film' : 'Anime',
    year: m.seasonYear || m.startDate?.year || null,
    studio: m.studios.nodes[0]?.name || '',
    episodes: m.format === 'MOVIE' ? null : m.episodes || null,
    genres: m.genres.slice(0, 3),
    color: m.coverImage.color || null,
    thumb: m.coverImage.medium,
    images: [m.coverImage.extraLarge],
  };
}

function fromTvmaze(s, episodes = null) {
  return {
    id: `tvmaze-${s.id}`,
    title: s.name,
    type: 'Show',
    year: s.premiered ? Number(s.premiered.slice(0, 4)) : null,
    studio: s.network?.name || s.webChannel?.name || '',
    episodes,
    genres: s.genres.slice(0, 3),
    color: null,
    thumb: s.image?.medium || null,
    images: [s.image?.original, s.image?.medium].filter(Boolean),
  };
}

async function search(q) {
  const [anime, shows] = await Promise.allSettled([
    anilist(`query ($q: String) { Page(perPage: 7) { media(search: $q, type: ANIME, isAdult: false) { ${ANIME_FIELDS} } } }`, { q })
      .then(d => d.Page.media.map(m => fromAnilist(m))),
    // TVmaze lists anime too; AniList has better entries for those.
    getJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`)
      .then(list => list.map(r => r.show).filter(s => s.image && !s.genres.includes('Anime')).slice(0, 5).map(s => fromTvmaze(s))),
  ]);
  if (anime.status === 'rejected' && shows.status === 'rejected') throw anime.reason;
  // Closest title first: the same, then starting with it, then containing it.
  const plain = s => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const want = plain(q);
  const distance = ({ title }) => {
    const t = plain(title);
    return t === want ? 0 : t.startsWith(want) ? 1 : t.includes(want) ? 2 : 3;
  };
  return {
    results: [...(anime.value || []), ...(shows.value || [])].sort((a, b) => distance(a) - distance(b)).map(({ images, ...r }) => r),
    missing: [anime.status === 'rejected' && 'anime', shows.status === 'rejected' && 'TV shows'].filter(Boolean),
  };
}

// The other parts of each title's series: "20,1735". Follows prequels and sequels a few steps,
// so parts still find each other when the ones between them are not on the list.
const SAME_SERIES = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'SUMMARY', 'COMPILATION'];
const MAIN_LINE = ['PREQUEL', 'SEQUEL', 'PARENT'];

async function findLinks(ids) {
  const edges = new Map();
  let next = ids;
  for (let step = 0; step < 3 && next.length; step++) {
    for (let i = 0; i < next.length; i += 50) {
      const d = await anilist('query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id relations { edges { relationType node { id type } } } } } }', { ids: next.slice(i, i + 50) });
      for (const m of d.Page.media) edges.set(m.id, m.relations.edges.filter(e => e.node.type === 'ANIME' && SAME_SERIES.includes(e.relationType)));
    }
    next = [...new Set([...edges.values()].flat().filter(e => MAIN_LINE.includes(e.relationType)).map(e => e.node.id))].filter(id => !edges.has(id));
  }
  return Object.fromEntries(ids.filter(id => edges.has(id)).map(id => {
    const found = new Set();
    const line = new Set([id]);
    for (const at of line) { // grows while it runs
      for (const e of edges.get(at) || []) {
        found.add(e.node.id);
        if (MAIN_LINE.includes(e.relationType)) line.add(e.node.id);
      }
    }
    found.delete(id);
    return [`anilist-${id}`, [...found].join()];
  }));
}

// Opening songs, as 30 second previews. The Japanese store has the original singers.
async function searchSongs(q) {
  const { results } = await getJson(`https://itunes.apple.com/search?media=music&entity=song&limit=8&country=JP&term=${encodeURIComponent(q)}`);
  return { songs: results.map(r => cleanOpening({ song: r.trackName, artist: r.artistName, preview: r.previewUrl, link: r.trackViewUrl })).filter(Boolean) };
}

async function fetchItem(id) {
  const [, source, num] = /^(anilist|tvmaze)-(\d+)$/.exec(id || '') || [];
  if (!source) throw new UserError('Unknown title.');
  let found;
  if (source === 'anilist') {
    const d = await anilist(`query ($id: Int) { Media(id: $id, type: ANIME) { ${ANIME_FIELDS} } }`, { id: Number(num) });
    found = fromAnilist(d.Media);
  } else {
    const s = await getJson(`https://api.tvmaze.com/shows/${num}?embed=episodes`);
    found = fromTvmaze(s, s._embedded?.episodes?.length || null);
  }
  const { thumb, images, ...item } = found;
  const links = source === 'anilist' ? (await findLinks([Number(num)]).catch(() => ({})))[id] ?? null : null;
  return { ...item, links, cover: await saveCover(item.id, images), score: null, watched: null, review: '' };
}

async function saveCover(id, urls) {
  for (const [i, url] of urls.entries()) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[res.headers.get('content-type')?.split(';')[0]];
    if (!res.ok || !ext) continue;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_COVER && i < urls.length - 1) continue; // a smaller copy follows
    await fs.mkdir(COVERS, { recursive: true });
    await fs.writeFile(path.join(COVERS, id + ext), bytes);
    return `covers/${id}${ext}`;
  }
  throw new UserError('That title has no cover picture to download.');
}

// ---------- saving ----------

const text = (v, max) => String(v ?? '').slice(0, max);
const whole = v => (Number.isInteger(v) && v > 0 ? v : null);

function cleanOpening(o) {
  if (!/^https:\/\/audio-ssl\.itunes\.apple\.com\/[^\s"]+$/.test(o?.preview) || !/^https:\/\/music\.apple\.com\/[^\s"]+$/.test(o.link)) return null;
  return { song: text(o.song, 200), artist: text(o.artist, 200), preview: text(o.preview, 500), link: text(o.link, 1000) };
}

function cleanItem(i) {
  if (!/^(anilist|tvmaze)-\d+$/.test(i?.id)) throw new UserError('Unknown title.');
  if (!new RegExp(`^covers/${i.id}\\.(jpg|png|webp)$`).test(i.cover)) throw new UserError('Bad cover path.');
  const score = i.score === null || i.score === undefined ? null : Number(i.score);
  if (score !== null && !(score >= 0 && score <= 10)) throw new UserError('Ratings go from 0 to 10.');
  return {
    id: i.id, title: text(i.title, 200), type: text(i.type, 20), year: whole(i.year), studio: text(i.studio, 100),
    episodes: whole(i.episodes), genres: (Array.isArray(i.genres) ? i.genres : []).slice(0, 3).map(g => text(g, 30)),
    color: /^#[0-9a-f]{6}$/i.test(i.color) ? i.color : null, cover: i.cover,
    score: score === null ? null : Math.round(score * 10) / 10,
    watched: /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(i.watched) ? i.watched : null, review: text(i.review, 2000),
    opening: cleanOpening(i.opening),
    links: typeof i.links === 'string' && /^[\d,]{0,3000}$/.test(i.links) ? i.links : null,
  };
}

async function readItems() {
  try {
    return JSON.parse(await fs.readFile(DATA, 'utf8')).items;
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err; // never overwrite a file we could not read
  }
}

async function saveItems(list) {
  if (!Array.isArray(list)) throw new UserError('Nothing to save.');
  const items = list.map(cleanItem);
  const ids = new Set(items.map(i => i.id));
  if (ids.size !== items.length) throw new UserError('The same title is on the list twice.');
  const before = await readItems();
  await fs.writeFile(`${DATA}.tmp`, JSON.stringify({ items }, null, 2) + '\n');
  await fs.rename(`${DATA}.tmp`, DATA);
  for (const old of before) {
    if (!ids.has(old.id)) await fs.rm(path.join(SITE, old.cover), { force: true });
  }
}

// One write at a time, in the order the requests came in.
let queue = Promise.resolve();
const inOrder = job => (queue = queue.catch(() => {}).then(job));

// ---------- publishing (git) ----------

// Ten minutes, because a first upload with hundreds of covers is slow.
const git = (...args) => new Promise((resolve, reject) => {
  execFile('git', args, { cwd: REPO, timeout: 600000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout.trim())));
});

const MAX_UPLOAD = 1.5e6; // about a minute on a slow connection
const CONTENT = ['watchlist']; // the whole watchlist folder, never the rest of the portfolio

async function publishState() {
  const live = Boolean(await git('ls-tree', 'origin/main', 'watchlist/index.html').catch(() => ''));
  const edited = await git('status', '--porcelain', '--', ...CONTENT);
  const unsent = live ? await git('diff', '--name-only', 'origin/main', 'HEAD', '--', ...CONTENT) : '';
  return { live, unpublished: Boolean(edited || unsent) };
}

async function publish() {
  if (await git('branch', '--show-current') !== 'main') throw new UserError('Switch the portfolio repo to the main branch first.');
  await git('fetch', 'origin', 'main').catch(() => { throw new UserError('Could not reach GitHub. Check your internet.'); });
  const { live, unpublished } = await publishState();
  if (!live) throw new UserError('The watchlist page is not on GitHub yet. Push the site once, then this button works.');
  if (!unpublished) return;
  if (Number(await git('rev-list', '--count', 'HEAD..origin/main'))) {
    throw new UserError('GitHub has newer portfolio changes. Pull them first, then publish.');
  }
  // Pushing sends every waiting commit, so stop if some are not about the watchlist content.
  const waiting = (await git('log', '--name-only', '--format=', 'origin/main..HEAD')).split('\n').filter(Boolean);
  if (waiting.some(f => !CONTENT.some(c => f === c || f.startsWith(`${c}/`)))) {
    throw new UserError('You have other portfolio commits that are not pushed yet. Push those first, then publish.');
  }
  await git('add', '-A', '--', ...CONTENT);
  const covers = (await git('diff', '--cached', '--name-only', '--diff-filter=AM', 'origin/main', '--', 'watchlist/covers')).split('\n').filter(Boolean);
  const batches = [[]];
  let size = 0;
  for (const file of covers) {
    const bytes = (await fs.stat(path.join(REPO, file))).size;
    if (size && size + bytes > MAX_UPLOAD) { batches.push([]); size = 0; }
    batches.at(-1).push(file);
    size += bytes;
  }
  // The connection drops on big uploads, so many covers go in several small ones. The list goes last,
  // so the live page never asks for a cover that is not there yet.
  if (batches.length > 1) {
    if (waiting.length) await git('reset', '--soft', 'origin/main'); // split what an earlier try left behind
    for (const files of batches) {
      await git('commit', '-m', 'Update watchlist', '--', ...files);
      await push();
    }
  }
  if (await git('status', '--porcelain', '--', ...CONTENT)) await git('commit', '-m', 'Update watchlist', '--', ...CONTENT);
  await push();
}

// Plain HTTP/1.1 with a big buffer: uploads with covers were dropped without it.
async function push() {
  const send = () => git('-c', 'http.version=HTTP/1.1', '-c', 'http.postBuffer=157286400', 'push', 'origin', 'main');
  await send().catch(send).catch(err => { // one more try, in case the connection dropped
    console.error(err.stderr);
    throw new UserError('The upload did not get through. Your list is safe on this computer. Click Publish again.');
  });
}

// ---------- server ----------

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 5e6) throw new UserError('Too much data.');
  }
  return JSON.parse(body || '{}');
}

async function api(req, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/status') return { editor: true, ...(await publishState()) };
  if (route === 'GET /api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    return q ? search(q) : { results: [], missing: [] };
  }
  if (route === 'GET /api/songs') {
    const q = (url.searchParams.get('q') || '').trim();
    return q ? searchSongs(q) : { songs: [] };
  }
  if (route === 'POST /api/links') {
    const { ids } = await readBody(req);
    return { links: await findLinks(ids.map(id => Number(/^anilist-(\d+)$/.exec(id)?.[1])).filter(Boolean)) };
  }
  if (route === 'POST /api/item') return fetchItem((await readBody(req)).id);
  if (route === 'PUT /api/items') {
    const { items } = await readBody(req);
    await inOrder(() => saveItems(items));
    return publishState();
  }
  if (route === 'POST /api/publish') {
    await inOrder(publish);
    return publishState();
  }
  return null;
}

async function serveFile(url, res) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/watchlist') return res.writeHead(302, { Location: '/watchlist/' }).end();
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(REPO, rel);
  const inside = path.relative(REPO, file);
  if (inside.startsWith('..') || path.isAbsolute(inside) || inside.split(path.sep).some(p => p.startsWith('.'))) {
    return res.writeHead(404).end('Not found');
  }
  try {
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(bytes);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const send = (code, body) => res.writeHead(code, { 'Content-Type': TYPES['.json'] }).end(JSON.stringify(body));
  // Other websites open in the same browser must not be able to use this editor.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(403, { error: 'Forbidden' });
  try {
    const url = new URL(req.url, PAGE);
    if (!url.pathname.startsWith('/api/')) return await serveFile(url, res);
    if (req.headers['x-watchlist'] !== '1') return send(403, { error: 'Forbidden' });
    const result = await api(req, url);
    return result ? send(200, result) : send(404, { error: 'Not found' });
  } catch (err) {
    if (!(err instanceof UserError)) console.error(err);
    return send(err instanceof UserError ? 400 : 500, { error: err instanceof UserError ? err.message : 'Something went wrong. Details are in the editor window.' });
  }
});

const openPage = () => {
  if (!process.argv.includes('--no-open')) execFile('cmd', ['/c', 'start', '', PAGE], { windowsHide: true });
};

server.on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log('The editor is already running. Opening it.');
  openPage();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Watchlist editor: ${PAGE}\n  Keep this window open while you edit. Close it when you are done.\n`);
  openPage();
});
