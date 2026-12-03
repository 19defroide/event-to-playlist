// Extract artist names from an event page's HTML.
// Order of strategies: schema.org JSON-LD performers, embedded app JSON
// (__NEXT_DATA__ and similar), then links to /artists/<slug> (Shotgun).

const decodeEntities = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

const clean = (s) => decodeEntities(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function uniqueNames(names) {
  const seen = new Set();
  const out = [];
  for (const raw of names) {
    const name = clean(raw);
    if (!name || name.length > 80) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function fromJsonLd(html) {
  const names = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const visit = (node) => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node || typeof node !== 'object') return;
      if (node['@graph']) visit(node['@graph']);
      for (const key of ['performer', 'performers']) {
        const p = node[key];
        if (!p) continue;
        for (const item of [].concat(p)) {
          if (typeof item === 'string') names.push(item);
          else if (item && item.name) names.push(item.name);
        }
      }
      if (node.subEvent) visit(node.subEvent);
    };
    visit(data);
  }
  return uniqueNames(names);
}

function fromEmbeddedJson(html) {
  const names = [];
  const re = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;
  const m = re.exec(html);
  if (!m) return [];
  let data;
  try { data = JSON.parse(m[1]); } catch { return []; }
  const keys = /^(artists|lineup|lineUp|performers|performer)$/;
  const visit = (node, depth = 0) => {
    if (depth > 40 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1));
    for (const [k, v] of Object.entries(node)) {
      if (keys.test(k) && Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string') names.push(item);
          else if (item && typeof item.name === 'string') names.push(item.name);
          else if (item && item.artist && typeof item.artist.name === 'string') names.push(item.artist.name);
        }
      } else {
        visit(v, depth + 1);
      }
    }
  };
  visit(data);
  return uniqueNames(names);
}

function fromArtistLinks(html) {
  const names = [];
  const re = /<a\b[^>]*href=["'][^"']*\/artists\/[^"'/?#]+["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const inner = m[1];
    let name = clean(inner);
    // Some cards repeat the name (label + caption): "Name Name" -> "Name".
    const half = name.length / 2;
    if (name.length % 2 === 1 && name.slice(0, Math.floor(half)) === name.slice(Math.ceil(half))) {
      name = name.slice(0, Math.floor(half));
    }
    if (!name) {
      const alt = /alt=["']([^"']+)["']/i.exec(inner);
      if (alt) name = alt[1];
    }
    names.push(name);
  }
  return uniqueNames(names);
}

function eventTitle(html) {
  const og = /<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html);
  const t = og ? og[1] : (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '';
  const title = clean(t);
  // Shotgun titles look like "Event name, City · Shotgun Tickets".
  if (/·\s*Shotgun/i.test(title)) return title.replace(/\s*·\s*Shotgun.*$/i, '').replace(/,\s*[^,]*$/, '').trim();
  return title;
}

function extractLineup(html) {
  for (const [source, fn] of [['json-ld', fromJsonLd], ['embedded-json', fromEmbeddedJson], ['artist-links', fromArtistLinks]]) {
    const artists = fn(html);
    if (artists.length) return { title: eventTitle(html), artists, source };
  }
  return { title: eventTitle(html), artists: [], source: 'none' };
}

module.exports = { extractLineup, fromJsonLd, fromEmbeddedJson, fromArtistLinks, eventTitle };
