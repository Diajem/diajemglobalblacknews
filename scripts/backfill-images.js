/**
 * Diajem — Image Backfill Script
 * Finds all published articles with placeholder images and runs the
 * full image search pipeline: Google CSE → Bing → Wikipedia.
 *
 * Run: node scripts/backfill-images.js [--limit=100] [--delay=1200]
 *
 * Quota notes:
 *   Google CSE  : 100 free queries/day
 *   Bing RapidAPI: depends on plan
 *   Wikipedia    : unlimited, no key needed
 */

require('dotenv').config();

const { getDb }              = require('../server/db');
const { fetchSourceImage }   = require('../rss/image-fetch');
const { fetchAndSaveImage }  = require('../server/image-search');

const GOOGLE_NEWS_RE = /news\.google\.com/i;

// ── CLI args ──────────────────────────────────────────────────────────────────

const args     = process.argv.slice(2);
const LIMIT    = parseInt((args.find(a => a.startsWith('--limit='))  || '--limit=100').split('=')[1]);
const DELAY_MS = parseInt((args.find(a => a.startsWith('--delay='))  || '--delay=1200').split('=')[1]);

// ── Source-page scrape stage ──────────────────────────────────────────────────

async function tryScrapeSource(db, artId, sourceUrl) {
  if (!sourceUrl || GOOGLE_NEWS_RE.test(sourceUrl)) return null;
  try {
    const imgUrl = await fetchSourceImage(sourceUrl);
    if (imgUrl) {
      const r = db.prepare(`
        UPDATE articles
        SET primary_image_url    = ?,
            image_source_url     = ?,
            primary_image_credit = 'Source',
            primary_image_rights = 'rss-feed',
            updated_at           = CURRENT_TIMESTAMP
        WHERE id = ?
          AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
      `).run(imgUrl, sourceUrl, artId);
      if (r.changes > 0) return imgUrl;
    }
  } catch (_) {}
  return null;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function run() {
  const db = getDb();

  const articles = db.prepare(`
    SELECT a.id, a.headline, a.category,
           ri.source_url
    FROM articles a
    LEFT JOIN rss_items ri ON ri.story_id = a.id
    WHERE a.status = 'published'
      AND (a.primary_image_url IS NULL OR a.primary_image_url LIKE '/assets/images/placeholder-%')
    ORDER BY a.published_at DESC
    LIMIT ?
  `).all(LIMIT);

  console.log(`\n[IMAGE BATCH] ${articles.length} articles need images (limit=${LIMIT})\n`);

  if (!articles.length) {
    console.log('[IMAGE BATCH] All published articles already have images.');
    process.exit(0);
  }

  let found = 0, missing = 0;

  for (let i = 0; i < articles.length; i++) {
    const art = articles[i];
    console.log(`[IMAGE BATCH] ${i + 1} of ${articles.length} | #${art.id} "${art.headline.substring(0, 65)}"`);

    // Stage 1: try scraping og:image from direct source URL
    const scraped = await tryScrapeSource(db, art.id, art.source_url);
    if (scraped) {
      console.log(`  → [SOURCE] ${scraped.substring(0, 80)}\n`);
      found++;
      if (i < articles.length - 1) await new Promise(r => setTimeout(r, 500));
      continue;
    }

    // Stage 2: Google CSE → Bing → Wikipedia
    const imgUrl = await fetchAndSaveImage(db, art.id, art.headline, art.category);
    if (imgUrl) {
      console.log(`  → SAVED: ${imgUrl.substring(0, 80)}\n`);
      found++;
    } else {
      console.log(`  → No image found\n`);
      missing++;
    }

    if (i < articles.length - 1) await new Promise(r => setTimeout(r, DELAY_MS));
  }

  const line = '═'.repeat(58);
  console.log(line);
  console.log('[IMAGE BATCH] COMPLETE');
  console.log(`  Processed : ${articles.length}`);
  console.log(`  Got image : ${found}  (${Math.round(found / articles.length * 100)}%)`);
  console.log(`  Missing   : ${missing}`);
  console.log(line);
  process.exit(0);
}

run().catch(e => { console.error('[IMAGE BATCH] Fatal:', e.message); process.exit(1); });
