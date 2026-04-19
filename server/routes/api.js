/**
 * Diajem Global Black News — Public API Routes
 * All endpoints are public (no auth required)
 */

const express = require('express');
const https = require('https');
const { getDb } = require('../db');
const categories = require('../../config/categories.json');
const staticSettings = require('../../config/settings.json');
const { searchProducts, getMarketplace, keywordsForCategory } = require('../amazon');

const router = express.Router();

// Helper: fetch URL as string (follows up to 3 redirects)
function fetchUrl(url, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DiajemBot/1.0)' } }, (res) => {
      if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location && redirectsLeft > 0) {
        return resolve(fetchUrl(res.headers.location, redirectsLeft - 1));
      }
      let data = '';
      res.on('data', chunk => { data += chunk; if (data.length > 500000) req.destroy(); });
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

// Helper: resolve a YouTube @handle to a channel ID by fetching the channel page
async function resolveYouTubeHandle(handle) {
  try {
    const path = handle.startsWith('@') ? handle : '@' + handle;
    const html = await new Promise((resolve, reject) => {
      const req = https.get(`https://www.youtube.com/${path}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept': 'text/html,application/xhtml+xml',
        }
      }, (res) => {
        // Some regions get immediate redirect to channel URL
        const loc = res.headers.location || '';
        const locMatch = loc.match(/\/(UC[A-Za-z0-9_-]{22})/);
        if (locMatch) return resolve('CHANNEL:' + locMatch[1]);

        let data = '';
        res.on('data', chunk => { data += chunk; if (data.length > 300000) req.destroy(); });
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.setTimeout(12000, () => { req.destroy(); reject(new Error('Timeout')); });
    });

    if (typeof html === 'string' && html.startsWith('CHANNEL:')) {
      return html.slice(8);
    }

    // Extract channelId from page HTML
    const m = html.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);
    if (m) return m[1];

    // Try externalId pattern
    const m2 = html.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/);
    if (m2) return m2[1];

    return null;
  } catch(e) {
    return null;
  }
}

// Helper: parse YouTube RSS XML
function parseYouTubeRSS(xml) {
  const items = [];
  // Split on <entry> boundaries
  const parts = xml.split('<entry>');
  for (let i = 1; i < parts.length; i++) {
    const entry = parts[i].split('</entry>')[0];
    // Extract fields with simple non-greedy tag patterns (avoid template-literal \\s issues)
    const videoIdM = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    if (!videoIdM) continue;
    const videoId = videoIdM[1].trim();
    const titleM   = entry.match(/<title>([^<]*)<\/title>/);
    const pubM     = entry.match(/<published>([^<]+)<\/published>/);
    const nameM    = entry.match(/<name>([^<]+)<\/name>/);
    const thumbM   = entry.match(/<media:thumbnail[^>]* url="([^"]+)"/);
    items.push({
      videoId,
      title:       titleM  ? titleM[1].trim()  : '',
      published:   pubM    ? pubM[1].trim()    : '',
      thumbnail:   thumbM  ? thumbM[1]         : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      link:        `https://www.youtube.com/watch?v=${videoId}`,
      channelName: nameM   ? nameM[1].trim()   : '',
    });
  }
  return items;
}

// Helper: slugify
function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// GET /api/settings — merges DB settings with static config
router.get('/settings', (req, res) => {
  const db = getDb();
  let dbSettings = {};
  try {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    rows.forEach(r => { dbSettings[r.key] = r.value; });
  } catch(e) { /* table may not exist yet */ }

  res.json({
    site: {
      name: dbSettings.site_name || staticSettings.site?.name || 'Diajem Global Black News',
      tagline: dbSettings.site_tagline || staticSettings.site?.tagline || 'History That Shakes The Black World',
      description: dbSettings.site_description || staticSettings.site?.description || '',
    },
    social: {
      youtube: dbSettings.social_youtube || staticSettings.social?.youtube || '',
      youtube_sports: dbSettings.social_youtube_sports || '',
      instagram: dbSettings.social_instagram || staticSettings.social?.instagram || '',
      twitter: dbSettings.social_twitter || staticSettings.social?.twitter || '',
      facebook: dbSettings.social_facebook || staticSettings.social?.facebook || '',
      tiktok: dbSettings.social_tiktok || staticSettings.social?.tiktok || '',
    },
    adsense: {
      publisher_id: dbSettings.adsense_publisher_id || 'ca-pub-XXXXXXXXXX',
      enabled: dbSettings.adsense_enabled === '1',
      auto_ads: dbSettings.adsense_auto_ads === '1',
      verification: dbSettings.adsense_verification || '',
    },
    youtube: {
      news_channel_id: dbSettings.youtube_news_channel_id || '',
      sports_channel_id: dbSettings.youtube_sports_channel_id || '',
    },
    newsletter: {
      active: dbSettings.newsletter_active === '1',
      endpoint: dbSettings.newsletter_endpoint || '',
    }
  });
});

// GET /api/ad-slots — returns active ad slot codes for public rendering
router.get('/ad-slots', (req, res) => {
  const db = getDb();
  try {
    const slots = db.prepare('SELECT location, code, network, status FROM ad_slots WHERE status = 1').all();
    const map = {};
    slots.forEach(s => { map[s.location] = { code: s.code, network: s.network }; });
    res.json(map);
  } catch(e) {
    res.json({});
  }
});

// GET /api/banners/:location — returns active banner for a slot (rotated by weight)
router.get('/banners/:location', (req, res) => {
  const db = getDb();
  try {
    const slot = db.prepare('SELECT id FROM ad_slots WHERE location = ?').get(req.params.location);
    if (!slot) return res.json(null);
    const today = new Date().toISOString().split('T')[0];
    const banners = db.prepare(`
      SELECT * FROM banners
      WHERE slot_id = ? AND status = 1
        AND (start_date = '' OR start_date <= ?)
        AND (end_date = '' OR end_date >= ?)
    `).all(slot.id, today, today);
    if (!banners.length) return res.json(null);
    // Weighted random selection
    const totalWeight = banners.reduce((s, b) => s + (b.weight || 1), 0);
    let rand = Math.random() * totalWeight;
    let selected = banners[0];
    for (const b of banners) {
      rand -= (b.weight || 1);
      if (rand <= 0) { selected = b; break; }
    }
    // Track impression
    db.prepare('UPDATE banners SET impressions = impressions + 1 WHERE id = ?').run(selected.id);
    res.json(selected);
  } catch(e) {
    res.json(null);
  }
});

// Helper: get or auto-resolve a YouTube channel ID from DB settings
async function getChannelId(db, key, handle) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    const stored = row?.value || '';
    // Already resolved
    if (stored && !stored.startsWith('UC_placeholder')) return stored;

    // Try to auto-resolve from @handle
    const resolved = await resolveYouTubeHandle(handle);
    if (resolved) {
      try {
        db.prepare('INSERT OR REPLACE INTO settings (key, value, label) VALUES (?, ?, ?)').run(
          key, resolved,
          key === 'youtube_news_channel_id' ? 'YouTube News Channel ID' : 'YouTube Sports Channel ID'
        );
      } catch(e) { /* ignore write error */ }
      return resolved;
    }
    return null;
  } catch(e) {
    return null;
  }
}

// Helper: fetch videos for a single channel, returns [] on failure
async function fetchChannelVideos(channelId, channelName, limit = 12) {
  if (!channelId) return [];
  try {
    const xml = await fetchUrl(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
    return parseYouTubeRSS(xml).slice(0, limit).map(v => ({ ...v, channelName }));
  } catch(e) {
    return [];
  }
}

// GET /api/youtube-feed?channel=news|sports|both — fetches YouTube RSS
router.get('/youtube-feed', async (req, res) => {
  const db = getDb();
  const channelParam = req.query.channel || 'news';
  const limit = parseInt(req.query.limit) || 12;

  if (channelParam === 'both') {
    const [newsId, sportsId] = await Promise.all([
      getChannelId(db, 'youtube_news_channel_id', '@diajemnews'),
      getChannelId(db, 'youtube_sports_channel_id', '@diajemsports'),
    ]);

    if (!newsId && !sportsId) {
      return res.json({ _noChannel: true, videos: [] });
    }

    const [news, sports] = await Promise.all([
      fetchChannelVideos(newsId, 'Diajem News', limit),
      fetchChannelVideos(sportsId, 'Diajem Sports', limit),
    ]);

    const combined = [...news, ...sports]
      .sort((a, b) => new Date(b.published) - new Date(a.published))
      .slice(0, limit);

    return res.json(combined);
  }

  const isSports = channelParam === 'sports';
  const key = isSports ? 'youtube_sports_channel_id' : 'youtube_news_channel_id';
  const handle = isSports ? '@diajemsports' : '@diajemnews';
  const label = isSports ? 'Diajem Sports' : 'Diajem News';

  const channelId = await getChannelId(db, key, handle);

  if (!channelId) {
    return res.json({ _noChannel: true, videos: [] });
  }

  const videos = await fetchChannelVideos(channelId, label, limit);
  return res.json(videos);
});

// GET /api/youtube-resolve?handle=@diajemnews — resolve handle to channel ID
router.get('/youtube-resolve', async (req, res) => {
  const handle = req.query.handle || '';
  if (!handle) return res.status(400).json({ error: 'handle is required' });

  const channelId = await resolveYouTubeHandle(handle);
  if (!channelId) {
    return res.status(404).json({ error: 'Could not resolve channel ID. YouTube may require manual lookup.' });
  }

  // Save to DB
  const db = getDb();
  const key = handle.includes('sport') ? 'youtube_sports_channel_id' : 'youtube_news_channel_id';
  try {
    db.prepare('INSERT OR REPLACE INTO settings (key, value, label) VALUES (?, ?, ?)').run(
      key, channelId,
      key === 'youtube_news_channel_id' ? 'YouTube News Channel ID' : 'YouTube Sports Channel ID'
    );
  } catch(e) { /* ignore */ }

  res.json({ handle, channelId, key });
});

// GET /api/articles/trending — most recently published, slightly randomised for interest
router.get('/articles/trending', (req, res) => {
  const db = getDb();
  const limit = parseInt(req.query.limit) || 5;
  const articles = db.prepare(`
    SELECT id, headline, category, primary_image_url, published_at, slug, read_time
    FROM articles
    WHERE status = 'published'
    ORDER BY published_at DESC
    LIMIT ?
  `).all(limit * 3); // overfetch then pseudo-randomise
  // Shuffle top results for variety
  const shuffled = articles.sort(() => 0.5 - Math.random()).slice(0, limit);
  res.json(shuffled);
});

// GET /api/categories
router.get('/categories', (req, res) => {
  res.json(categories.categories);
});

// GET /api/articles
// Query params: category, subcategory, page, limit, featured, content_type
router.get('/articles', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 12));
  const offset = (page - 1) * limit;

  const conditions = ["a.status = 'published'"];
  const params = [];

  if (req.query.category) {
    conditions.push('a.category = ?');
    params.push(req.query.category);
  }
  if (req.query.subcategory) {
    conditions.push('a.subcategory = ?');
    params.push(req.query.subcategory);
  }
  if (req.query.featured === '1') {
    conditions.push('a.featured = 1');
  }
  if (req.query.content_type) {
    conditions.push('a.content_type = ?');
    params.push(req.query.content_type);
  }

  const where = conditions.join(' AND ');

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM articles a WHERE ${where}`).get(...params).cnt;
  const articles = db.prepare(`
    SELECT a.id, a.headline, a.standfirst, a.author, a.category, a.subcategory,
           a.region, a.country, a.tags, a.content_type,
           a.primary_image_url, a.primary_image_credit, a.primary_image_alt,
           a.featured, a.published_at, a.slug, a.read_time, a.word_count
    FROM articles a
    WHERE ${where}
    ORDER BY a.published_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({
    articles,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit)
    }
  });
});

// GET /api/articles/featured
// Always returns the most recently published articles — no hardcoded featured flag
router.get('/articles/featured', (req, res) => {
  const db = getDb();
  const limit = parseInt(req.query.limit) || 4;

  const articles = db.prepare(`
    SELECT id, headline, standfirst, author, category, subcategory,
           primary_image_url, primary_image_alt, published_at, slug, read_time
    FROM articles
    WHERE status = 'published'
    ORDER BY published_at DESC
    LIMIT ?
  `).all(limit);

  res.json(articles);
});

// GET /api/articles/latest
router.get('/articles/latest', (req, res) => {
  const db = getDb();
  const limit = parseInt(req.query.limit) || 10;

  const articles = db.prepare(`
    SELECT id, headline, standfirst, author, category, subcategory,
           primary_image_url, published_at, slug, read_time
    FROM articles
    WHERE status = 'published'
    ORDER BY published_at DESC
    LIMIT ?
  `).all(limit);

  res.json(articles);
});

// GET /api/articles/by-category
// Returns the latest N articles per category for homepage sections
router.get('/articles/by-category', (req, res) => {
  const db = getDb();
  const perCat = parseInt(req.query.per) || 4;
  const cats = categories.categories.map(c => c.slug);
  const result = {};

  for (const cat of cats) {
    result[cat] = db.prepare(`
      SELECT id, headline, standfirst, author, category, subcategory,
             primary_image_url, primary_image_alt, published_at, slug, read_time
      FROM articles
      WHERE status = 'published' AND category = ?
      ORDER BY published_at DESC
      LIMIT ?
    `).all(cat, perCat);
  }

  res.json(result);
});

// GET /api/articles/:slug
router.get('/articles/:slug', (req, res) => {
  const db = getDb();
  const article = db.prepare(`
    SELECT a.*
    FROM articles a
    WHERE a.slug = ? AND a.status = 'published'
  `).get(req.params.slug);

  // Debug: log image URL being served
  console.log(`[Article] slug="${req.params.slug}" | primary_image_url="${article ? (article.primary_image_url || 'NULL/EMPTY') : 'NOT FOUND'}"`);

  if (!article) {
    return res.status(404).json({ error: 'Article not found' });
  }

  // Related articles
  const related = db.prepare(`
    SELECT id, headline, standfirst, category, subcategory, primary_image_url, published_at, slug, read_time
    FROM articles
    WHERE status = 'published' AND category = ? AND slug != ?
    ORDER BY published_at DESC
    LIMIT 4
  `).all(article.category, article.slug);

  if (article.tags) {
    article.tagsArray = article.tags.split(',').map(t => t.trim()).filter(Boolean);
  } else {
    article.tagsArray = [];
  }

  res.json({ article, related });
});

// GET /api/search?q=...
router.get('/search', (req, res) => {
  const db = getDb();
  const q = (req.query.q || '').trim();
  if (!q || q.length < 2) {
    return res.json({ articles: [], query: q, total: 0 });
  }

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 12;
  const offset = (page - 1) * limit;
  const like = `%${q}%`;

  const total = db.prepare(`
    SELECT COUNT(*) as cnt FROM articles
    WHERE status = 'published' AND (headline LIKE ? OR standfirst LIKE ? OR body LIKE ? OR tags LIKE ?)
  `).get(like, like, like, like).cnt;

  const articles = db.prepare(`
    SELECT id, headline, standfirst, author, category, subcategory,
           primary_image_url, published_at, slug, read_time
    FROM articles
    WHERE status = 'published' AND (headline LIKE ? OR standfirst LIKE ? OR body LIKE ? OR tags LIKE ?)
    ORDER BY published_at DESC
    LIMIT ? OFFSET ?
  `).all(like, like, like, like, limit, offset);

  res.json({
    articles,
    query: q,
    total,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) }
  });
});

// ─── Amazon Products API ──────────────────────────────────────────────────────
// GET /api/amazon-products?category=africa&country=UK
// Returns up to 3 relevant affiliate products for a category and visitor country.

router.get('/amazon-products', async (req, res) => {
  const category = (req.query.category || '').trim();
  const countryParam = (req.query.country || '').toUpperCase();

  // Resolve marketplace: explicit ?country= param, or detect from request headers
  const marketplace = countryParam
    ? getMarketplace(countryParam)
    : getMarketplace(req);

  const keywords = keywordsForCategory(category);

  try {
    const products = await searchProducts(keywords, marketplace.marketKey);
    res.json({
      ok: true,
      category,
      marketplace: marketplace.marketKey,
      trackingId: marketplace.trackingId,
      products,
    });
  } catch (err) {
    console.error('[AMAZON ROUTE] Error:', err.message);
    res.json({ ok: false, products: [], error: err.message });
  }
});

module.exports = router;
