// Series: the full ranking keeps the parts of one series together, and JoJo parts bring their own opening.
// Parts are found by title, and by the links between titles that the editor gets from AniList.

const isJojo = item => /jojo's bizarre adventure|jojo no kimyou na bouken/i.test(item.title);

// "Attack on Titan Season 3 Part 2" and "Attack on Titan: Final Season" both belong to "Attack on Titan".
const ENDING = /\s+(\((tv|\d{4})\)|(the )?final season.*|\d+(st|nd|rd|th) season.*|season \d+.*|(part|cour) \d+|(?<!\bno\. )\d)$/i;
const ROMAN = /\s+(II|III|IV|VI{0,3})$/;

function seriesOf(item) {
  if (isJojo(item)) return "JoJo's Bizarre Adventure";
  let name = item.title.split(/:\s|:$|\s[-–~[]/)[0].trim();
  for (let last; last !== name;) {
    last = name;
    name = name.replace(ENDING, '').replace(ROMAN, '');
  }
  return name || item.title;
}

// Splits a list into series, in the order their best parts are ranked. Shows and anime only meet through links.
export function groupSeries(items) {
  const leader = new Map();
  const find = key => {
    while (leader.has(key) && leader.get(key) !== key) key = leader.get(key);
    return key;
  };
  const join = (a, b) => leader.set(find(a), find(b));
  const ids = new Set(items.map(i => i.id));
  for (const item of items) {
    join(item.id, `${item.type === 'Show' ? 'show' : 'anime'} ${seriesOf(item).toLowerCase()}`);
    for (const id of item.links ? item.links.split(',') : []) {
      if (ids.has(`anilist-${id}`)) join(item.id, `anilist-${id}`);
    }
  }
  return [...Map.groupBy(items, item => find(item.id)).values()];
}

// The name most parts share. On a tie, the shortest.
export function seriesName(parts) {
  const names = Map.groupBy(parts.map(seriesOf), name => name.toLowerCase());
  return [...names.values()].sort((a, b) => b.length - a.length || a[0].length - b[0].length)[0][0];
}

// The part of the title that differs: "Golden Wind", "Season 2".
export function partName(item, series) {
  const title = item.title.replace(/^jojo no kimyou na bouken/i, series);
  let rest = '';
  if (title.toLowerCase().startsWith(series.toLowerCase()) && /^(:\s|\s)/.test(title.slice(series.length))) rest = title.slice(series.length);
  else if (title.endsWith(`: ${series}`)) rest = title.slice(0, -series.length);
  rest = rest.replace(/^[:\s]+([-–]\s)?|[:\s]+$/g, '').replace(/^-(.+?)-/, '$1');
  return rest.length < 4 || rest.startsWith('(') ? item.title : rest[0].toUpperCase() + rest.slice(1);
}

// Official 30 second previews from Apple Music. The first match wins.
const clip = (song, artist, preview, link) => ({
  song, artist, preview: `https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview${preview}.plus.aac.p.m4a`, link: `https://music.apple.com/jp/album/${link}`,
});
const SADAME = clip('Sono Chi no Sadame', 'Hiroaki TOMMY Tominaga', '221/v4/6a/9e/a7/6a9ea79e-4411-0e73-25fb-60f3d68ebbf2/mzaf_13957144212801643739', '576686644?i=576686692');
const BLOODY = clip('BLOODY STREAM', 'Coda', '115/v4/74/2a/9a/742a9a7d-b945-a842-527e-e0d9ce8c48c3/mzaf_12592526914545874770', '595259066?i=595259109');
const JOJO = [
  [/egypt/i, clip('Sono Chi no Kioku ~end of THE WORLD~', 'JO☆STARS', '221/v4/85/8c/4d/858c4d20-0a4d-8ce4-da89-39fad73b1b72/mzaf_12635449449836601451', '961856340?i=961856558')],
  [/stardust crusaders/i, clip('STAND PROUD', 'Jin Hashimoto', '115/v4/38/79/47/38794796-aabf-7203-62af-87e6c24a8009/mzaf_13465377958610963246', '864764537?i=864764609')],
  [/unbreakable/i, clip('Crazy Noisy Bizarre Town', 'THE DU', '221/v4/cf/a3/f2/cfa3f2bb-4754-0388-6613-9fdf1ee74da9/mzaf_11430399539696955662', '1106360627?i=1106360647')],
  [/golden wind|ougon no kaze/i, clip('Fighting Gold', 'Coda', '211/v4/9f/fb/a6/9ffba68c-fdf6-39fc-9a4f-19e270e2307d/mzaf_5464030870178227116', '1440010534?i=1440010537')],
  [/stone ocean/i, clip('STONE OCEAN', 'ichigo', '211/v4/d8/31/56/d83156e2-0dc9-08e8-1fcd-5ab98438c9ac/mzaf_5774263888199589079', '1594293518?i=1594293520')],
  [/steel ball run/i, clip('SPIN', 'Kroi', '211/v4/b0/18/b4/b018b427-e910-2d46-ad96-b7e40fd830b8/mzaf_8364305176090011792', '6810484114?i=6810484116')],
  [/battle tendency|sentou chouryuu/i, BLOODY],
  [/phantom blood/i, SADAME],
  [/(adventure|bouken)( \((tv|2012)\))?$/i, SADAME, BLOODY], // the 2012 series is Parts 1 and 2
];

// The songs a title plays, in order. Other titles play the one picked in the editor.
export function jojoOpenings(item) {
  if (!isJojo(item) || item.year < 2007) return []; // the 1993 and 2000 videos had other music
  return JOJO.find(([title]) => title.test(item.title))?.slice(1) ?? [];
}
export function openings(item) {
  const own = jojoOpenings(item);
  return own.length ? own : item.opening ? [item.opening] : [];
}
