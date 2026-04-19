/**
 * Diajem — Google Custom Search Image Fetcher
 * Uses Google Custom Search JSON API (image search) to find
 * a relevant news image for an article headline.
 *
 * Quota: 100 free queries/day. Results cached per query (1 hour).
 * Falls back silently — never throws, always returns null on failure.
 */

const https = require('https');

const API_KEY = process.env.GOOGLE_SEARCH_API_KEY;
const CX      = process.env.GOOGLE_SEARCH_ENGINE_ID;

// ─── Simple in-process cache (1-hour TTL) ────────────────────────────────────

const cache  = new Map();
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

function fromCache(key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts > CACHE_TTL) { cache.delete(key); return undefined; }
  return entry.value;
}

function toCache(key, value) {
  cache.set(key, { ts: Date.now(), value });
}

// ─── HTTP GET helper (returns parsed JSON or throws) ──────────────────────────

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 10000 }, (res) => {
      let body = '';
      res.on('data', d => { body += d; if (body.length > 500_000) req.destroy(); });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('JSON parse error: ' + body.substring(0, 200))); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

// ─── Image URL validators ────────────────────────────────────────────────────

const BAD_DOMAINS = [
  'googleusercontent.com', 'gstatic.com', 'google.com/images',
  'placeholder', 'blank', 'pixel', 'spacer', '1x1',
  'data:image', 'base64',
];

function isUsableImage(url) {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('data:')) return false;
  const lower = url.toLowerCase();
  if (BAD_DOMAINS.some(d => lower.includes(d))) return false;
  // Must look like a real image path
  if (!/\.(jpg|jpeg|png|gif|webp|avif)(\?|$|#)/i.test(url) &&
      !/\/images?\//i.test(url) &&
      !url.includes('media') &&
      !url.includes('photo') &&
      !url.includes('cdn')) {
    // Allow if it has an image-like pattern even without extension
    return false;
  }
  return true;
}

// ─── Main search function ────────────────────────────────────────────────────

/**
 * Search Google Custom Search for an image matching the given headline/query.
 * Returns the first usable image URL, or null if none found.
 *
 * @param {string} query - article headline or search terms
 * @param {string} [category] - optional category hint appended to query
 * @returns {Promise<string|null>}
 */
async function searchImage(query, category) {
  if (!API_KEY || !CX) {
    console.warn('[IMAGE SEARCH] GOOGLE_SEARCH_API_KEY or GOOGLE_SEARCH_ENGINE_ID not set');
    return null;
  }

  if (!query || query.trim().length < 5) return null;

  // Build search query — headline + optional category context
  const searchTerms = query.trim().substring(0, 120);
  const cacheKey = searchTerms.toLowerCase();

  const cached = fromCache(cacheKey);
  if (cached !== undefined) {
    console.log(`  [IMAGE SEARCH] Cache hit for: "${searchTerms.substring(0, 60)}"`);
    return cached;
  }

  const params = new URLSearchParams({
    key:        API_KEY,
    cx:         CX,
    q:          searchTerms,
    searchType: 'image',
    num:        10,
    imgType:    'photo',
    safe:       'active',
    imgSize:    'large',
  });

  const url = `https://www.googleapis.com/customsearch/v1?${params.toString()}`;

  try {
    console.log(`  [IMAGE SEARCH] Searching: "${searchTerms.substring(0, 70)}"`);
    const data = await getJson(url);

    if (data.error) {
      console.warn(`  [IMAGE SEARCH] API error: ${data.error.message}`);
      toCache(cacheKey, null);
      return null;
    }

    const items = data.items || [];
    if (!items.length) {
      console.log(`  [IMAGE SEARCH] No results for: "${searchTerms.substring(0, 60)}"`);
      toCache(cacheKey, null);
      return null;
    }

    // Pick first usable image — prefer larger ones
    for (const item of items) {
      const url = item.link;
      if (isUsableImage(url)) {
        console.log(`  [IMAGE SEARCH] Found: ${url.substring(0, 80)}`);
        toCache(cacheKey, url);
        return url;
      }
      // Also try the image thumbnailLink
      const thumb = item.image?.thumbnailLink;
      if (thumb && isUsableImage(thumb)) {
        console.log(`  [IMAGE SEARCH] Found (thumb): ${thumb.substring(0, 80)}`);
        toCache(cacheKey, thumb);
        return thumb;
      }
    }

    // Nothing usable
    console.log(`  [IMAGE SEARCH] No usable image in ${items.length} results for: "${searchTerms.substring(0, 60)}"`);
    toCache(cacheKey, null);
    return null;

  } catch (err) {
    console.warn(`  [IMAGE SEARCH] Fetch error: ${err.message}`);
    return null;
  }
}

/**
 * Search for an image and update an article record.
 * Only updates if the article currently has a placeholder image or no image.
 * Non-blocking — call via setImmediate or directly.
 *
 * @param {Object} db        - better-sqlite3 instance
 * @param {number} articleId
 * @param {string} headline
 * @param {string} category
 * @returns {Promise<string|null>} - the image URL if found, else null
 */
async function fetchAndSaveGoogleImage(db, articleId, headline, category) {
  try {
    const imageUrl = await searchImage(headline, category);
    if (imageUrl) {
      const result = db.prepare(`
        UPDATE articles
        SET primary_image_url    = ?,
            primary_image_rights = 'google-search',
            updated_at           = CURRENT_TIMESTAMP
        WHERE id = ?
          AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
      `).run(imageUrl, articleId);

      if (result.changes > 0) {
        console.log(`  [IMAGE SEARCH] Saved to article #${articleId}: ${imageUrl.substring(0, 80)}`);
        return imageUrl;
      } else {
        console.log(`  [IMAGE SEARCH] Article #${articleId} already has a non-placeholder image — skipped`);
        return null;
      }
    }
    return null;
  } catch (e) {
    console.warn(`  [IMAGE SEARCH] fetchAndSave error for #${articleId}: ${e.message}`);
    return null;
  }
}

// ─── Combined pipeline: Google CSE → Wikipedia ───────────────────────────────

const { searchWikipediaImage, fetchAndSaveWikipediaImage } = require('./image-search-wikipedia');

/**
 * Find an image for an article using all available sources:
 * 1. Google Custom Search (if API enabled)
 * 2. Wikipedia image search (always available, no key needed)
 *
 * Saves the result to the article record if it currently has a placeholder.
 *
 * @param {Object} db
 * @param {number} articleId
 * @param {string} headline
 * @param {string} category
 * @returns {Promise<string|null>}
 */
async function findAndSaveImage(db, articleId, headline, category) {
  // Stage 1: Google Custom Search (only if API key configured and active)
  if (API_KEY && CX) {
    try {
      const keywords = headline.trim().substring(0, 120);
      const googleUrl = await searchImage(keywords, category);
      if (googleUrl) {
        const r = db.prepare(`
          UPDATE articles
          SET primary_image_url    = ?,
              primary_image_rights = 'google-search',
              updated_at           = CURRENT_TIMESTAMP
          WHERE id = ?
            AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
        `).run(googleUrl, articleId);
        if (r.changes > 0) {
          console.log(`  [IMAGE] Google CSE saved for #${articleId}`);
          return googleUrl;
        }
      }
    } catch (_) {}
  }

  // Stage 2: Wikipedia image search
  return fetchAndSaveWikipediaImage(db, articleId, headline);
}

module.exports = { searchImage, fetchAndSaveGoogleImage, findAndSaveImage };
