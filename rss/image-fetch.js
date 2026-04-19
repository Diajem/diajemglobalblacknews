/**
 * Diajem — Source Article Image Fetcher
 * Fetches the HTML of a source article URL and extracts the best image.
 * Priority: og:image → twitter:image → og:image:secure_url → first large <img>
 * Used by ai-rewrite.js and fetcher.js.
 */

const https = require('https');
const http  = require('http');

const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES        = 100000; // 100 KB — enough for all meta tags + early body

/**
 * Fetch HTML from a URL, following up to 3 redirects.
 * Returns the HTML string, or null on any error/timeout.
 */
function fetchHtml(url, redirectsLeft = 3) {
  return new Promise((resolve) => {
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      return resolve(null);
    }
    try {
      const mod = url.startsWith('https') ? https : http;
      const req = mod.get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; DiajemNewsBot/1.0; +https://diajemnews.com/bot)',
          'Accept':     'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        timeout: FETCH_TIMEOUT_MS,
      }, (res) => {
        // Follow redirects
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          req.destroy();
          let next = res.headers.location;
          if (!next.startsWith('http')) {
            try { next = new URL(next, url).href; } catch (_) { return resolve(null); }
          }
          return resolve(fetchHtml(next, redirectsLeft - 1));
        }
        if (res.statusCode !== 200) { req.destroy(); return resolve(null); }

        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
          if (data.length > MAX_BYTES) req.destroy();
        });
        res.on('end',   () => resolve(data));
        res.on('error', () => resolve(null));
      });
      req.on('error',   () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    } catch (_) {
      resolve(null);
    }
  });
}

/**
 * Returns true if the URL looks like a usable editorial image.
 */
function isUsableImage(url) {
  if (!url || typeof url !== 'string') return false;
  if (!url.startsWith('http'))         return false;
  if (/\.(svg|gif|ico)(\?|$)/i.test(url)) return false;
  return true;
}

/**
 * Extract the best image URL from an HTML string.
 * Returns the URL string, or null if nothing usable found.
 */
function extractImageFromHtml(html) {
  if (!html) return null;

  // 1. og:image (two attribute orderings)
  const og1 = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const og2 = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const ogUrl = (og1 || og2)?.[1];
  if (isUsableImage(ogUrl)) return ogUrl;

  // 2. twitter:image
  const tw1 = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
  const tw2 = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);
  const twUrl = (tw1 || tw2)?.[1];
  if (isUsableImage(twUrl)) return twUrl;

  // 3. og:image:secure_url
  const sec1 = html.match(/<meta[^>]+property=["']og:image:secure_url["'][^>]+content=["']([^"']+)["']/i);
  const sec2 = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image:secure_url["']/i);
  const secUrl = (sec1 || sec2)?.[1];
  if (isUsableImage(secUrl)) return secUrl;

  // 4. First <img> in the HTML that looks like editorial content
  const imgRe = /<img[^>]+src=["']([^"']+)["'][^>]*/gi;
  let m;
  while ((m = imgRe.exec(html)) !== null) {
    const src = m[1];
    if (!isUsableImage(src)) continue;
    // Skip logos, icons, tracking pixels, ads
    if (/logo|icon|avatar|sprite|pixel|banner|ad[_-]|tracking|spacer|blank/i.test(src)) continue;
    if (src.match(/\.(jpg|jpeg|png|webp)/i)) return src;
  }

  return null;
}

/**
 * Main entry point: fetch a source article URL and return its best image.
 * Returns { imageUrl, source: 'og:image'|'twitter:image'|'html-img'|'none' } or null.
 */
async function fetchSourceImage(sourceUrl) {
  if (!sourceUrl) return null;
  try {
    const html = await fetchHtml(sourceUrl);
    const imageUrl = extractImageFromHtml(html);
    return imageUrl || null;
  } catch (_) {
    return null;
  }
}

module.exports = { fetchSourceImage, fetchHtml, extractImageFromHtml };
