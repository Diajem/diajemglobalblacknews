/**
 * Diajem — Wikipedia Image Search
 * Tries multiple query strategies to find a relevant image.
 * No API key required.
 */

const https = require('https');

// ─── Cache (2-hour TTL) ───────────────────────────────────────────────────────

const cache = new Map();
const CACHE_TTL = 2 * 60 * 60 * 1000;
function fromCache(k) {
  const e = cache.get(k);
  if (!e) return undefined;
  if (Date.now() - e.ts > CACHE_TTL) { cache.delete(k); return undefined; }
  return e.v;
}
function toCache(k, v) { cache.set(k, { ts: Date.now(), v }); }

// ─── HTTP helper ──────────────────────────────────────────────────────────────

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: 10000,
      headers: { 'User-Agent': 'DiajemNewsBot/1.0 (+https://diajemnews.com)' }
    }, (res) => {
      let body = '';
      res.on('data', d => { body += d; if (body.length > 300_000) req.destroy(); });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (_) { reject(new Error('JSON parse error')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

// ─── Image quality filter ─────────────────────────────────────────────────────

const BAD = [
  /Flag_of_/i, /\bflag\b/i, /\bcoat.of.arms\b/i, /\bsilhouette\b/i,
  /\blogo\b/i, /\bicon\b/i, /\bblank\b/i, /\.svg[/?]/i, /\.svg$/i,
  /\bmap\b/i, /\bplaceholder\b/i, /\bdefault\b/i,
  /Question_book/i, /Crystal_Clear/i, /Commons-logo/i,
];
function isGoodImage(url) {
  if (!url) return false;
  if (BAD.some(p => p.test(url))) return false;
  return true;
}

// ─── Build query candidates from headline ─────────────────────────────────────

// Title prefixes to strip when searching for a person name
const TITLE_PREFIXES = /^(president|senator|minister|governor|general|colonel|ambassador|dr\.?|mr\.?|mrs\.?|ms\.?|sir|lord|prime\s+minister|vice\s+president)\s+/i;

// Generic words that produce irrelevant Wikipedia results when used alone
const GENERIC_WORDS = new Set([
  'major', 'coalition', 'group', 'forces', 'attack', 'crisis', 'report',
  'calls', 'claims', 'talks', 'court', 'trial', 'probe', 'plan', 'deal',
  'state', 'party', 'union', 'board', 'chief', 'head', 'move', 'push',
  'north', 'south', 'east', 'west', 'central', 'national', 'global',
  'federal', 'local', 'region', 'sector', 'summit', 'crisis', 'battle',
]);

function isProperNounWord(word) {
  // Must be capitalised in original headline, 5+ chars, not a generic word
  return word.length >= 5 &&
    word[0] === word[0].toUpperCase() &&
    word[0] !== word[0].toLowerCase() &&
    !GENERIC_WORDS.has(word.toLowerCase());
}

// Well-known entities that appear in Diajem headlines and have good Wikipedia images
const KNOWN_PLACES = new Set([
  'nigeria','nigeria\'s','nigerian','ghana','ghanaian','kenya','kenyan',
  'ethiopia','senegal','senegalese','tanzania','zimbabwe','angola','zambia',
  'cameroon','mozambique','sudan','egypt','morocco','algeria','togo','rwanda',
  'liberia','malawi','botswana','namibia','congo','somalia','gabon','benin',
  'mali','niger','chad','uganda','eritrea','mauritius','seychelles',
  'south africa','north africa',
  'jamaica','jamaican','trinidad','barbados','haiti','guyana','bahamas','cuba',
  'dominican','antigua','grenada','belize',
  'lagos','nairobi','accra','abuja','pretoria','johannesburg','cape town',
  'harare','kampala','dakar','addis ababa','cairo','khartoum',
  'kingston','port of spain','bridgetown','nassau','havana',
]);

/**
 * Extract specific proper nouns from ANY position in the headline.
 * Scans all words looking for known places or capitalised specific nouns.
 */
function extractProperNouns(headline) {
  const found = [];
  const words = headline.split(/\s+/);

  // Check consecutive capitalised word pairs (e.g. "Peter Obi", "South Africa", "Pope Francis")
  for (let i = 0; i < words.length - 1; i++) {
    const w1 = words[i].replace(/[^a-zA-Z']/g, '');
    const w2 = words[i + 1].replace(/[^a-zA-Z']/g, '');
    if (w1.length >= 3 && w2.length >= 3 &&
        w1[0] === w1[0].toUpperCase() && w2[0] === w2[0].toUpperCase() &&
        !GENERIC_WORDS.has(w1.toLowerCase()) && !GENERIC_WORDS.has(w2.toLowerCase())) {
      found.push(w1 + ' ' + w2);
    }
  }

  // Check known place names (single words that are known locations)
  for (const w of words) {
    const clean = w.replace(/[^a-zA-Z']/g, '').toLowerCase();
    if (KNOWN_PLACES.has(clean) && clean.length >= 4) {
      // Use proper capitalised form
      found.push(w.replace(/[^a-zA-Z']/g, ''));
    }
  }

  return [...new Set(found)];
}

/**
 * Returns an ordered list of search queries to try, shortest/most specific first.
 * Strategy: proper nouns live at the start of news headlines, but also throughout.
 */
function buildQueryCandidates(headline) {
  const words = headline.trim().split(/\s+/).filter(Boolean);
  const candidates = new Set();

  // Strip common title prefix to get the actual person name
  const stripped = headline.replace(TITLE_PREFIXES, '').trim();
  const strippedWords = stripped.split(/\s+/).filter(Boolean);

  // Candidate 1: first 2 words of stripped headline (person name after title)
  if (strippedWords.length >= 2) candidates.add(strippedWords.slice(0, 2).join(' '));

  // Candidate 2: surname only — only if it's a proper noun (capitalised, specific)
  if (strippedWords.length >= 1 && isProperNounWord(strippedWords[0])) {
    candidates.add(strippedWords[0]);
  }

  // Candidate 3: first 2 words of raw headline
  if (words.length >= 2) candidates.add(words.slice(0, 2).join(' '));

  // Candidate 4: specific proper nouns found anywhere in the headline
  // (catches "Angola" in "Pope Begins Angola Visit", "Lagos" in "AI Startups from Lagos")
  const nouns = extractProperNouns(headline);
  for (const noun of nouns.slice(0, 4)) candidates.add(noun);

  // Candidate 5: first 4 words
  if (words.length >= 4) candidates.add(words.slice(0, 4).join(' '));

  // Candidate 6: headline up to 55 chars
  const short = headline.substring(0, 55).replace(/\s+\S*$/, '');
  if (short.length > 10) candidates.add(short);

  return [...candidates];
}

// ─── Wikipedia lookup for one query ──────────────────────────────────────────

/**
 * Check that a Wikipedia page title is actually relevant to the search query.
 * Requires at least one significant word (4+ chars) from the query to appear
 * in the Wikipedia page title (case-insensitive). Prevents false matches like
 * "Trinidad Police" → spider taxonomy pages.
 */
function isTitleRelevant(pageTitle, query) {
  const titleLower = pageTitle.toLowerCase();
  const queryWords = query.toLowerCase().split(/\s+/).filter(w => w.length >= 4);
  return queryWords.some(w => titleLower.includes(w));
}

async function tryQuery(query) {
  const searchUrl = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action: 'opensearch',
    search: query,
    limit:  5,
    format: 'json',
    redirects: 'resolve',
  });

  const searchData = await getJson(searchUrl);
  const titles = (searchData[1] || []).slice(0, 5);
  if (!titles.length) return null;

  // Filter titles for relevance before fetching images
  const relevant = titles.filter(t => isTitleRelevant(t, query));
  if (!relevant.length) return null;

  // Fetch thumbnails for all relevant titles in one request
  const imgUrl = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
    action:      'query',
    titles:      relevant.join('|'),
    prop:        'pageimages',
    pithumbsize: 800,
    piprop:      'thumbnail',
    format:      'json',
  });

  const imgData = await getJson(imgUrl);
  const pages   = Object.values(imgData?.query?.pages || {});

  // Return first page that has a good image AND whose title is relevant
  for (const page of pages) {
    if (!isTitleRelevant(page.title || '', query)) continue;
    const src = page?.thumbnail?.source;
    if (src && isGoodImage(src)) {
      return { url: src, title: page.title };
    }
  }
  return null;
}

// ─── Main export ──────────────────────────────────────────────────────────────

async function searchWikipediaImage(headline) {
  if (!headline || headline.length < 4) return null;

  const cacheKey = headline.substring(0, 80).toLowerCase();
  const cached = fromCache(cacheKey);
  if (cached !== undefined) return cached;

  const queries = buildQueryCandidates(headline);

  for (const q of queries) {
    try {
      console.log(`  [WIKI] Trying: "${q}"`);
      const hit = await tryQuery(q);
      if (hit) {
        console.log(`  [WIKI] Found via "${hit.title}": ${hit.url.substring(0, 80)}`);
        toCache(cacheKey, hit.url);
        return hit.url;
      }
    } catch (err) {
      console.warn(`  [WIKI] Error on "${q}": ${err.message}`);
    }
    // Small pause between Wikipedia requests
    await new Promise(r => setTimeout(r, 250));
  }

  console.log(`  [WIKI] No image found for: "${headline.substring(0, 60)}"`);
  toCache(cacheKey, null);
  return null;
}

async function fetchAndSaveWikipediaImage(db, articleId, headline) {
  try {
    const imageUrl = await searchWikipediaImage(headline);
    if (imageUrl) {
      const r = db.prepare(`
        UPDATE articles
        SET primary_image_url    = ?,
            primary_image_rights = 'wikipedia',
            updated_at           = CURRENT_TIMESTAMP
        WHERE id = ?
          AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
      `).run(imageUrl, articleId);
      if (r.changes > 0) {
        console.log(`  [WIKI] Saved to article #${articleId}`);
        return imageUrl;
      }
    }
    return null;
  } catch (e) {
    console.warn(`  [WIKI] Save error for #${articleId}: ${e.message}`);
    return null;
  }
}

module.exports = { searchWikipediaImage, fetchAndSaveWikipediaImage };
