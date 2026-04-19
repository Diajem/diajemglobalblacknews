/**
 * Diajem Global Black News — RSS Feed Fetcher Module
 * Triggered manually via dashboard or auto-scheduler.
 * Only imports items published within the last 4 hours.
 */

const Parser = require('rss-parser');
const path = require('path');
const { fetchSourceImage, fetchHtml } = require('./image-fetch');

const MAX_ITEM_AGE_HOURS = 4;

const parser = new Parser({
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: false }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: false }],
      ['enclosure', 'enclosure'],
      ['itunes:image', 'itunesImage', { keepArray: false }],
    ]
  },
  timeout: 15000,
  headers: {
    'User-Agent': 'DiajemNewsBot/1.0 (+https://diajemnews.com/bot)'
  }
});

/**
 * Extract image URL from RSS item using multiple possible fields in priority order.
 * Logs result per item for debugging.
 */
function extractImage(item, title) {
  const label = (title || item.title || '').substring(0, 60);

  // 1. media:content
  if (item.mediaContent && item.mediaContent.$) {
    const url = item.mediaContent.$.url;
    if (url) { console.log(`  [IMAGE] Found (media:content): ${url.substring(0, 80)} — "${label}"`); return url; }
  }

  // 2. media:thumbnail
  if (item.mediaThumbnail && item.mediaThumbnail.$) {
    const url = item.mediaThumbnail.$.url;
    if (url) { console.log(`  [IMAGE] Found (media:thumbnail): ${url.substring(0, 80)} — "${label}"`); return url; }
  }

  // 3. enclosure (image type)
  if (item.enclosure && item.enclosure.url) {
    const type = item.enclosure.type || '';
    if (type.startsWith('image/') || item.enclosure.url.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i)) {
      const url = item.enclosure.url;
      console.log(`  [IMAGE] Found (enclosure): ${url.substring(0, 80)} — "${label}"`);
      return url;
    }
  }

  // 4. itunes:image href attribute
  if (item.itunesImage) {
    const url = typeof item.itunesImage === 'string'
      ? item.itunesImage
      : (item.itunesImage.$ && item.itunesImage.$.href) || null;
    if (url) { console.log(`  [IMAGE] Found (itunes:image): ${url.substring(0, 80)} — "${label}"`); return url; }
  }

  // 5. <image><url> tag (some feeds)
  if (item.image && item.image.url) {
    const url = item.image.url;
    console.log(`  [IMAGE] Found (image.url): ${url.substring(0, 80)} — "${label}"`);
    return url;
  }

  // 7. img tag inside content HTML
  const content = item.content || item.summary || item['content:encoded'] || '';
  const imgMatch = content.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch) {
    const url = imgMatch[1];
    console.log(`  [IMAGE] Found (HTML img): ${url.substring(0, 80)} — "${label}"`);
    return url;
  }

  console.log(`  [IMAGE] None found for: "${label}"`);
  return null;
}

/**
 * Returns true if the item's published date is within maxHours.
 * Items with no parseable date are accepted (can't know age).
 */
function isRecentEnough(publishedDate, maxHours = MAX_ITEM_AGE_HOURS) {
  if (!publishedDate) return true;
  const d = new Date(publishedDate);
  if (isNaN(d.getTime())) return true;
  return d >= new Date(Date.now() - maxHours * 60 * 60 * 1000);
}

/**
 * Clean HTML tags from text
 */
function stripHtml(html) {
  if (!html) return '';
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Fetch a single RSS feed and return parsed items
 * @param {Object} feedConfig - feed configuration object
 * @returns {Object} result with items and metadata
 */
async function fetchFeed(feedConfig) {
  const result = {
    feedId: feedConfig.feed_id || feedConfig.id,
    feedName: feedConfig.name,
    url: feedConfig.url,
    success: false,
    items: [],
    error: null,
    fetchedAt: new Date().toISOString()
  };

  try {
    const feed = await parser.parseURL(feedConfig.url);
    result.success = true;
    result.feedTitle = feed.title;

    const rawItems = (feed.items || []).map(item => ({
      source_url: item.link || item.guid || '',
      source_title: item.title ? stripHtml(item.title) : '',
      source_description: stripHtml(item.contentSnippet || item.summary || item.description || '').substring(0, 1000),
      source_image: extractImage(item, item.title),
      published_date: item.pubDate || item.isoDate || null,
      default_category: feedConfig.default_category || '',
      default_subcategory: feedConfig.default_subcategory || '',
      source_outlet: feedConfig.source_outlet || feedConfig.name
    })).filter(item => item.source_url && item.source_title);

    // Only keep items published within the last 4 hours
    const tooOld = rawItems.filter(i => !isRecentEnough(i.published_date)).length;
    const recentItems = rawItems.filter(i => isRecentEnough(i.published_date));
    if (tooOld > 0) result.tooOld = tooOld;

    // For items with no RSS image, fetch the source article HTML to extract og:image / twitter:image
    const itemsNeedingImage = recentItems.filter(i => !i.source_image);
    if (itemsNeedingImage.length > 0) {
      console.log(`  [IMAGE] Scraping source HTML for ${itemsNeedingImage.length} items without RSS image...`);
      // Fetch up to 5 in parallel to stay polite
      const BATCH = 5;
      for (let b = 0; b < itemsNeedingImage.length; b += BATCH) {
        const batch = itemsNeedingImage.slice(b, b + BATCH);
        await Promise.all(batch.map(async (item) => {
          const scraped = await fetchSourceImage(item.source_url);
          if (scraped) {
            item.source_image = scraped;
            console.log(`  [IMAGE] Scraped (source page): ${scraped.substring(0, 80)} — "${item.source_title.substring(0, 50)}"`);
          }
        }));
      }
    }

    result.items = recentItems;

  } catch (err) {
    result.success = false;
    result.error = err.message;
  }

  return result;
}

/**
 * Process a fetch result and save new items to database
 * @param {Object} db - better-sqlite3 database instance
 * @param {Object} result - result from fetchFeed()
 * @returns {Object} counts of items found and saved
 */
function saveItems(db, result) {
  if (!result.success || !result.items.length) {
    return { found: 0, saved: 0, skipped: 0, newItemIds: [] };
  }

  // Look up the rss_feed row by feed_id
  const feedRow = db.prepare('SELECT id, default_category FROM rss_feeds WHERE feed_id = ?').get(result.feedId);
  if (!feedRow) {
    return { found: result.items.length, saved: 0, skipped: result.items.length, newItemIds: [], error: 'Feed not found in database' };
  }

  const checkUrl  = db.prepare('SELECT id FROM rss_items WHERE source_url = ?');
  const insertItem = db.prepare(`
    INSERT INTO rss_items (rss_feed_id, source_url, source_title, source_description, source_image, published_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  let saved = 0;
  let skipped = 0;
  const newItemIds = [];

  const saveMany = db.transaction((items) => {
    for (const item of items) {
      if (!item.source_url) { skipped++; continue; }
      const existing = checkUrl.get(item.source_url);
      if (existing) { skipped++; continue; }
      try {
        const r = insertItem.run(
          feedRow.id,
          item.source_url,
          item.source_title,
          item.source_description,
          item.source_image,
          item.published_date
        );
        newItemIds.push({ id: r.lastInsertRowid, default_category: feedRow.default_category || '' });
        saved++;
      } catch (err) {
        skipped++;
      }
    }
  });

  saveMany(result.items);

  // Update feed last_fetched and counts
  db.prepare(`
    UPDATE rss_feeds
    SET last_fetched = CURRENT_TIMESTAMP,
        last_item_count = ?,
        total_items_fetched = total_items_fetched + ?
    WHERE id = ?
  `).run(result.items.length, saved, feedRow.id);

  return { found: result.items.length, saved, skipped, newItemIds };
}

/**
 * Fetch a single feed by its ID (manual trigger from dashboard)
 * @param {Object} db - database instance
 * @param {string} feedId - the feed_id string
 * @returns {Object} full result
 */
async function fetchFeedById(db, feedId) {
  const feed = db.prepare('SELECT * FROM rss_feeds WHERE feed_id = ?').get(feedId);
  if (!feed) throw new Error(`Feed not found: ${feedId}`);

  const fetchResult = await fetchFeed(feed);
  const counts = saveItems(db, fetchResult);

  // Log the fetch attempt
  db.prepare(`
    INSERT INTO activity_log (action, entity_type, entity_id, notes)
    VALUES ('rss_fetch', 'rss_feed', ?, ?)
  `).run(feed.id, JSON.stringify({
    feedName: feed.name,
    success: fetchResult.success,
    found: counts.found,
    saved: counts.saved,
    tooOld: fetchResult.tooOld || 0,
    error: fetchResult.error
  }));

  return {
    feed: { id: feed.feed_id, name: feed.name, url: feed.url },
    success: fetchResult.success,
    error: fetchResult.error,
    found: counts.found,
    saved: counts.saved,
    skipped: counts.skipped,
    tooOld: fetchResult.tooOld || 0,
    newItemIds: counts.newItemIds,
    fetchedAt: fetchResult.fetchedAt
  };
}

/**
 * Fetch all active feeds
 * @param {Object} db - database instance
 * @returns {Array} results for each feed
 */
async function fetchAllFeeds(db) {
  const activeFeeds = db.prepare('SELECT * FROM rss_feeds WHERE active = 1').all();
  const results = [];
  const allNewItemIds = []; // collect across all feeds for AI rewriting

  for (const feed of activeFeeds) {
    try {
      const fetchResult = await fetchFeed(feed);
      const counts = saveItems(db, fetchResult);

      db.prepare(`
        INSERT INTO activity_log (action, entity_type, entity_id, notes)
        VALUES ('rss_fetch', 'rss_feed', ?, ?)
      `).run(feed.id, JSON.stringify({
        feedName: feed.name,
        success: fetchResult.success,
        found: counts.found,
        saved: counts.saved,
        tooOld: fetchResult.tooOld || 0,
        error: fetchResult.error
      }));

      if (counts.newItemIds && counts.newItemIds.length) {
        allNewItemIds.push(...counts.newItemIds);
      }

      results.push({
        feed: { id: feed.feed_id, name: feed.name, url: feed.url },
        success: fetchResult.success,
        error: fetchResult.error,
        found: counts.found,
        saved: counts.saved,
        skipped: counts.skipped,
        tooOld: fetchResult.tooOld || 0,
        newItemIds: counts.newItemIds,
        fetchedAt: fetchResult.fetchedAt
      });
    } catch (err) {
      results.push({
        feed: { id: feed.feed_id, name: feed.name, url: feed.url },
        success: false,
        error: err.message,
        found: 0,
        saved: 0,
        skipped: 0,
        tooOld: 0,
        newItemIds: []
      });
    }
  }

  results._allNewItemIds = allNewItemIds;
  return results;
}

module.exports = { fetchFeedById, fetchAllFeeds };
