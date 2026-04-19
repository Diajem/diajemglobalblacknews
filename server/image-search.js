/**
 * Diajem — Centralised Image Search Module
 *
 * Pipeline (in order):
 *   1. Google Custom Search Images API   — high quality, editorial photos
 *   2. Bing Image Search via RapidAPI    — broad coverage fallback
 *   3. Wikipedia image search            — always available, no quota
 *
 * Each provider is skipped gracefully if credentials are missing or the
 * service is unavailable. Returns null only if all three fail.
 *
 * Usage:
 *   const { searchImage, fetchAndSaveImage } = require('./image-search');
 *   const url = await searchImage('Bola Tinubu Nigeria president');
 *   await fetchAndSaveImage(db, articleId, headline, category);
 */

'use strict';

const https = require('https');

// ─── Credentials ──────────────────────────────────────────────────────────────

const GOOGLE_KEY  = process.env.GOOGLE_SEARCH_API_KEY;
const GOOGLE_CX   = process.env.GOOGLE_SEARCH_ENGINE_ID;
const BING_KEY    = process.env.BING_RAPIDAPI_KEY;
const BING_HOST   = process.env.BING_RAPIDAPI_HOST || 'bing-image-search5.p.rapidapi.com';

// ─── In-memory cache (1-hour TTL) ────────────────────────────────────────────

const _cache = new Map();
const CACHE_TTL = 60 * 60 * 1000;

function _fromCache(key) {
  const e = _cache.get(key);
  if (!e) return undefined;
  if (Date.now() - e.ts > CACHE_TTL) { _cache.delete(key); return undefined; }
  return e;
}
function _toCache(key, url, provider) {
  _cache.set(key, { ts: Date.now(), url, provider });
}

// ─── Shared HTTP GET → JSON ───────────────────────────────────────────────────

function getJson(urlOrOptions, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const isStr = typeof urlOrOptions === 'string';
    let opts;
    if (isStr) {
      const u = new URL(urlOrOptions);
      opts = {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: { 'User-Agent': 'DiajemNewsBot/1.0', ...extraHeaders },
        timeout: 12000,
      };
    } else {
      opts = { ...urlOrOptions, timeout: urlOrOptions.timeout || 12000 };
    }

    const req = https.request(opts, res => {
      let body = '';
      res.on('data', d => { body += d; if (body.length > 1_000_000) req.destroy(); });
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${body.substring(0, 200)}`));
          return;
        }
        try { resolve(JSON.parse(body)); }
        catch (_) { reject(new Error('JSON parse error')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
    req.end();
  });
}

// ─── Image URL quality filter ─────────────────────────────────────────────────

const BAD_PATTERNS = [
  /\.svg(\?|\/|$)/i,
  /Flag_of_/i,
  /\bflag\b/i,
  /\blogo\b/i,
  /\bicon\b/i,
  /\bplaceholder\b/i,
  /\bblank\b/i,
  /\bsilhouette\b/i,
  /\bnoimage\b/i,
  /\bdefault\b/i,
  /data:image/i,
  /1x1\.(gif|png|jpg)/i,
  /pixel\.(gif|png|jpg)/i,
  /spacer\.(gif|png|jpg)/i,
  // Filter out paintings, illustrations, maps, food
  /\bpainting\b/i,
  /\billustrat/i,
  /\bcartoon\b/i,
  /\bclipart\b/i,
  /\brecipe\b/i,
  /\bfood\b/i,
  /\bcooking\b/i,
  /\bmap\b/i,
  /Van_Gogh/i,
  /Raffaello/i,
  /\bportrait_of\b/i,
];

function isUsableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (!url.startsWith('http')) return false;
  if (BAD_PATTERNS.some(p => p.test(url))) return false;
  return true;
}

// ─── Keyword extractor ────────────────────────────────────────────────────────

const SKIP_WORDS = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with',
  'over','after','before','amid','about','from','its','this','that','they',
  'says','said','calls','urges','wins','hits','eyes','plan','push','deal',
  'new','old','more','than','into','out','up','as','by','has','had','been',
  'will','also','just','its','their','amid','after','back','still',
]);

// Known category → query suffix mappings for more specific searches
const CATEGORY_SUFFIXES = {
  'sports':         'football match news photo',
  'africa':         'africa news photo',
  'caribbean':      'caribbean news photo',
  'diaspora':       'black diaspora news photo',
  'culture':        'music culture news photo',
  'finance':        'business economy news photo',
  'health-wellbeing':'health news photo',
  'ai-technology':  'technology news photo',
  'travel':         'travel destination photo',
};

/**
 * Extract the most specific proper nouns from a headline, then build a
 * targeted search query with a category-appropriate suffix.
 *
 * Prioritises: person names → club/org names → place names → remaining keywords
 */
function extractKeywords(headline, category) {
  // Step 1: pull capitalised multi-word sequences (proper nouns)
  const properNouns = [];
  const words = headline.split(/\s+/);
  let run = [];
  for (const w of words) {
    const clean = w.replace(/[^a-zA-Z'-]/g, '');
    if (clean.length >= 2 && clean[0] === clean[0].toUpperCase() && clean[0] !== clean[0].toLowerCase()) {
      run.push(clean);
    } else {
      if (run.length >= 2) properNouns.push(run.join(' '));
      run = [];
    }
  }
  if (run.length >= 2) properNouns.push(run.join(' '));

  // Step 2: fall back to filtered single keywords if no pairs found
  const singleKeywords = words
    .map(w => w.replace(/[^a-zA-Z'-]/g, ''))
    .filter(w => w.length > 3 && !SKIP_WORDS.has(w.toLowerCase()));

  // Step 3: build query — proper nouns first, then fill to 5 terms
  const parts = [...new Set([...properNouns, ...singleKeywords])].slice(0, 5);
  const base = parts.join(' ').trim() || headline.substring(0, 60);

  // Step 4: append category-appropriate suffix
  const suffix = CATEGORY_SUFFIXES[category] || 'news photo';
  return `${base} ${suffix}`;
}

// Also expose a version without suffix for Wikipedia (which needs plain terms)
function extractKeywordsPlain(headline) {
  const words = headline.split(/\s+/);
  return words
    .map(w => w.replace(/[^a-zA-Z'-]/g, ''))
    .filter(w => w.length > 3 && !SKIP_WORDS.has(w.toLowerCase()))
    .slice(0, 6)
    .join(' ')
    .trim();
}

// ─── Provider 1: Google Custom Search Images ──────────────────────────────────

async function searchGoogle(query) {
  if (!GOOGLE_KEY || !GOOGLE_CX) throw new Error('Google CSE credentials not configured');

  const params = new URLSearchParams({
    key:        GOOGLE_KEY,
    cx:         GOOGLE_CX,
    q:          query,
    searchType: 'image',
    num:        5,
    imgSize:    'large',
    imgType:    'photo',
    safe:       'active',
  });

  const data = await getJson(`https://www.googleapis.com/customsearch/v1?${params}`);

  if (data.error) throw new Error(`Google CSE: ${data.error.message}`);

  for (const item of data.items || []) {
    if (isUsableUrl(item.link)) return item.link;
    if (isUsableUrl(item.image?.thumbnailLink)) return item.image.thumbnailLink;
  }
  return null;
}

// ─── Provider 2: Bing Image Search via RapidAPI ───────────────────────────────

async function searchBing(query) {
  if (!BING_KEY) throw new Error('BING_RAPIDAPI_KEY not configured');

  const path = `/api/v1/bing/search?q=${encodeURIComponent(query)}&count=5&safeSearch=Moderate&imageType=Photo`;

  const opts = {
    hostname: BING_HOST,
    path,
    method:  'GET',
    headers: {
      'X-RapidAPI-Key':  BING_KEY,
      'X-RapidAPI-Host': BING_HOST,
      'User-Agent':      'DiajemNewsBot/1.0',
    },
    timeout: 12000,
  };

  const data = await getJson(opts);

  // Handle different response shapes from various Bing RapidAPI providers
  const items = data.value || data.results || data.images || (Array.isArray(data) ? data : []);

  for (const item of items) {
    const url = item.contentUrl || item.url || item.link || item.imageUrl;
    if (isUsableUrl(url)) return url;
    const thumb = item.thumbnailUrl || item.thumbnail?.contentUrl;
    if (isUsableUrl(thumb)) return thumb;
  }
  return null;
}

// ─── Provider 3: Wikipedia (no key required) ─────────────────────────────────

const { searchWikipediaImage } = require('../rss/image-search-wikipedia');

// ─── Main search function ─────────────────────────────────────────────────────

/**
 * Search for an image relevant to the query using the full provider pipeline.
 *
 * @param {string} query            - search terms (headline or keywords)
 * @param {string} [fallbackCategory] - used for cache key disambiguation
 * @returns {Promise<{url: string, provider: string}|null>}
 */
async function searchImage(query, fallbackCategory) {
  if (!query || query.trim().length < 3) return null;

  const cacheKey = query.toLowerCase().substring(0, 100);
  const cached = _fromCache(cacheKey);
  if (cached !== undefined) {
    if (cached.url) console.log(`  [IMAGE] Cache hit (${cached.provider}): ${cached.url.substring(0, 70)}`);
    return cached.url ? { url: cached.url, provider: cached.provider } : null;
  }

  // ── Provider 1: Google Custom Search ──────────────────────────────────────
  try {
    const url = await searchGoogle(query);
    if (url) {
      console.log(`  [IMAGE] Google CSE: ${url.substring(0, 80)}`);
      _toCache(cacheKey, url, 'Google Images');
      return { url, provider: 'Google Images' };
    }
  } catch (err) {
    if (!err.message.includes('does not have the access') && !err.message.includes('403')) {
      console.warn(`  [IMAGE] Google CSE failed: ${err.message.substring(0, 80)}`);
    }
  }

  // ── Provider 2: Bing Image Search ─────────────────────────────────────────
  try {
    const url = await searchBing(query);
    if (url) {
      console.log(`  [IMAGE] Bing: ${url.substring(0, 80)}`);
      _toCache(cacheKey, url, 'Bing Images');
      return { url, provider: 'Bing Images' };
    }
  } catch (err) {
    console.warn(`  [IMAGE] Bing failed: ${err.message.substring(0, 80)}`);
  }

  // ── Provider 3: Wikipedia ─────────────────────────────────────────────────
  try {
    const url = await searchWikipediaImage(query);
    if (url) {
      console.log(`  [IMAGE] Wikipedia: ${url.substring(0, 80)}`);
      _toCache(cacheKey, url, 'Wikipedia');
      return { url, provider: 'Wikipedia' };
    }
  } catch (err) {
    console.warn(`  [IMAGE] Wikipedia failed: ${err.message.substring(0, 80)}`);
  }

  _toCache(cacheKey, null, null);
  return null;
}

// ─── Save to article record ───────────────────────────────────────────────────

/**
 * Search for an image and update an article's primary_image_url.
 * Only updates if the article currently has a placeholder or no image.
 *
 * @param {Object} db
 * @param {number} articleId
 * @param {string} headline
 * @param {string} category
 * @returns {Promise<string|null>} image URL if saved, else null
 */
async function fetchAndSaveImage(db, articleId, headline, category) {
  try {
    const keywords = extractKeywords(headline, category);
    const result   = await searchImage(keywords || headline, category);

    if (!result) return null;

    const r = db.prepare(`
      UPDATE articles
      SET primary_image_url    = ?,
          primary_image_credit = ?,
          primary_image_rights = ?,
          updated_at           = CURRENT_TIMESTAMP
      WHERE id = ?
        AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
    `).run(result.url, result.provider, result.provider.toLowerCase().replace(/\s+/g, '-'), articleId);

    if (r.changes > 0) {
      console.log(`  [IMAGE] Saved to article #${articleId} via ${result.provider}`);
      return result.url;
    }
    return null;
  } catch (e) {
    console.warn(`  [IMAGE] fetchAndSave error for #${articleId}: ${e.message}`);
    return null;
  }
}

module.exports = { searchImage, fetchAndSaveImage, extractKeywords, extractKeywordsPlain };
