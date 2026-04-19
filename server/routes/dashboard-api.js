/**
 * Diajem Global Black News — Dashboard API Routes (Protected)
 */

const express = require('express');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db');
const { fetchFeedById, fetchAllFeeds } = require('../../rss/fetcher');
const { findAndSaveImage }             = require('../../rss/image-search');
const { requireAuth } = require('../middleware/auth');
const categories = require('../../config/categories.json');

const router = express.Router();

// All dashboard API routes require auth
router.use(requireAuth);

// ---------- HELPERS ----------

function slugify(text) {
  return text.toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function wordCount(html) {
  return (html || '').replace(/<[^>]+>/g, '').split(/\s+/).filter(Boolean).length;
}

function logAction(db, req, action, entityType, entityId, notes) {
  db.prepare(`
    INSERT INTO activity_log (user_id, action, entity_type, entity_id, notes, ip_address)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.session.userId, action, entityType, entityId, notes || null, req.ip);
}

// ---------- STATS ----------

router.get('/stats', (req, res) => {
  const db = getDb();
  const stats = {
    stories: db.prepare("SELECT COUNT(*) as cnt FROM stories WHERE status = 'new'").get().cnt,
    articles_draft: db.prepare("SELECT COUNT(*) as cnt FROM articles WHERE status = 'draft'").get().cnt,
    articles_published: db.prepare("SELECT COUNT(*) as cnt FROM articles WHERE status = 'published'").get().cnt,
    rss_inbox: db.prepare('SELECT COUNT(*) as cnt FROM rss_items WHERE imported = 0').get().cnt,
    scripts_pending: db.prepare("SELECT COUNT(*) as cnt FROM scripts WHERE video_status = 'script-needed'").get().cnt,
    media_count: db.prepare('SELECT COUNT(*) as cnt FROM media').get().cnt,
    recent_activity: db.prepare(`
      SELECT al.*, u.display_name
      FROM activity_log al
      LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.created_at DESC
      LIMIT 10
    `).all()
  };
  res.json(stats);
});

// ---------- STORIES ----------

router.get('/stories', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 20;
  const offset = (page - 1) * limit;
  const status = req.query.status || 'new';

  const conditions = ['1=1'];
  const params = [];

  if (status !== 'all') {
    conditions.push('s.status = ?');
    params.push(status);
  }
  if (req.query.category) {
    conditions.push('s.category = ?');
    params.push(req.query.category);
  }
  if (req.query.q) {
    conditions.push('(s.source_title LIKE ? OR s.notes LIKE ?)');
    const like = `%${req.query.q}%`;
    params.push(like, like);
  }

  const where = conditions.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM stories s WHERE ${where}`).get(...params).cnt;
  const stories = db.prepare(`
    SELECT s.*, f.name as feed_name
    FROM stories s
    LEFT JOIN rss_feeds f ON s.rss_feed_id = f.id
    WHERE ${where}
    ORDER BY s.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({ stories, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

router.get('/stories/:id', (req, res) => {
  const db = getDb();
  const story = db.prepare(`
    SELECT s.*, f.name as feed_name, f.url as feed_url
    FROM stories s
    LEFT JOIN rss_feeds f ON s.rss_feed_id = f.id
    WHERE s.id = ?
  `).get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  res.json(story);
});

router.post('/stories', (req, res) => {
  const db = getDb();
  const { source_url, source_title, source_text, source_outlet, category, subcategory,
          region, country, content_type, tags, notes } = req.body;

  if (!source_title) return res.status(400).json({ error: 'source_title is required' });

  const result = db.prepare(`
    INSERT INTO stories (source_url, source_title, source_text, source_outlet, category,
                         subcategory, region, country, content_type, tags, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
  `).run(source_url || null, source_title, source_text || null, source_outlet || null,
         category || null, subcategory || null, region || null, country || null,
         content_type || 'breaking-news', tags || null, notes || null);

  logAction(db, req, 'story_create', 'story', result.lastInsertRowid, source_title);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/stories/:id', (req, res) => {
  const db = getDb();
  const { source_title, source_text, source_outlet, category, subcategory,
          region, country, content_type, tags, notes, status } = req.body;

  const story = db.prepare('SELECT id FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  db.prepare(`
    UPDATE stories SET
      source_title = COALESCE(?, source_title),
      source_text = COALESCE(?, source_text),
      source_outlet = COALESCE(?, source_outlet),
      category = COALESCE(?, category),
      subcategory = COALESCE(?, subcategory),
      region = COALESCE(?, region),
      country = COALESCE(?, country),
      content_type = COALESCE(?, content_type),
      tags = COALESCE(?, tags),
      notes = COALESCE(?, notes),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(source_title || null, source_text || null, source_outlet || null, category || null,
         subcategory || null, region || null, country || null, content_type || null,
         tags || null, notes || null, status || null, req.params.id);

  logAction(db, req, 'story_update', 'story', req.params.id, `Updated story #${req.params.id}`);
  res.json({ success: true });
});

router.delete('/stories/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM stories WHERE id = ?').run(req.params.id);
  logAction(db, req, 'story_delete', 'story', req.params.id, `Deleted story #${req.params.id}`);
  res.json({ success: true });
});

// Convert story → draft article
router.post('/stories/:id/to-article', (req, res) => {
  const db = getDb();
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const headline = req.body.headline || story.source_title;
  let slug = slugify(headline);

  // Ensure unique slug
  let suffix = 0;
  let uniqueSlug = slug;
  while (db.prepare('SELECT id FROM articles WHERE slug = ?').get(uniqueSlug)) {
    suffix++;
    uniqueSlug = `${slug}-${suffix}`;
  }

  const wc = wordCount(story.source_text || '');
  // Pre-fill suggested_image from RSS if available; editor will show it with "needs review" warning
  const suggestedImg = story.suggested_image || null;
  const result = db.prepare(`
    INSERT INTO articles (story_id, headline, standfirst, body, author, category, subcategory,
                          region, country, content_type, tags, status, slug, word_count, read_time,
                          primary_image_url, primary_image_rights)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)
  `).run(story.id, headline, '', story.source_text || '', 'Diajem Editorial',
         story.category, story.subcategory, story.region, story.country,
         story.content_type, story.tags, uniqueSlug, wc, Math.ceil(wc / 200),
         suggestedImg, suggestedImg ? 'uncertain' : null);

  db.prepare("UPDATE stories SET status = 'in-progress', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(story.id);
  logAction(db, req, 'story_to_article', 'article', result.lastInsertRowid, `Story #${story.id} → Article #${result.lastInsertRowid}`);

  res.json({ success: true, articleId: result.lastInsertRowid });
});

// ---------- ARTICLES ----------

router.get('/articles', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 20;
  const offset = (page - 1) * limit;

  const conditions = ['1=1'];
  const params = [];

  if (req.query.status && req.query.status !== 'all') {
    conditions.push('status = ?');
    params.push(req.query.status);
  }
  if (req.query.category) {
    conditions.push('category = ?');
    params.push(req.query.category);
  }
  if (req.query.q) {
    conditions.push('(headline LIKE ? OR standfirst LIKE ?)');
    const like = `%${req.query.q}%`;
    params.push(like, like);
  }

  const where = conditions.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM articles WHERE ${where}`).get(...params).cnt;
  const articles = db.prepare(`
    SELECT id, headline, standfirst, author, category, subcategory, status,
           featured, published_at, created_at, slug, word_count, read_time, content_type
    FROM articles
    WHERE ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({ articles, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

router.get('/articles/:id', (req, res) => {
  const db = getDb();
  const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).json({ error: 'Article not found' });
  res.json(article);
});

router.post('/articles', (req, res) => {
  const db = getDb();
  const { headline, standfirst, body, author, category, subcategory, region, country,
          content_type, tags, status, featured, primary_image_url, primary_image_credit,
          primary_image_alt, primary_image_rights, secondary_image_url, secondary_image_credit,
          secondary_image_alt, story_id } = req.body;

  if (!headline) return res.status(400).json({ error: 'Headline is required' });

  let slug = slugify(headline);
  let suffix = 0;
  let uniqueSlug = slug;
  while (db.prepare('SELECT id FROM articles WHERE slug = ?').get(uniqueSlug)) {
    suffix++;
    uniqueSlug = `${slug}-${suffix}`;
  }

  const wc = wordCount(body || '');
  const result = db.prepare(`
    INSERT INTO articles (story_id, headline, standfirst, body, author, category, subcategory,
                          region, country, content_type, tags, status, featured,
                          primary_image_url, primary_image_credit, primary_image_alt, primary_image_rights,
                          secondary_image_url, secondary_image_credit, secondary_image_alt,
                          slug, word_count, read_time)
    VALUES (@story_id, @headline, @standfirst, @body, @author, @category, @subcategory,
            @region, @country, @content_type, @tags, @status, @featured,
            @primary_image_url, @primary_image_credit, @primary_image_alt, @primary_image_rights,
            @secondary_image_url, @secondary_image_credit, @secondary_image_alt,
            @slug, @word_count, @read_time)
  `).run({
    story_id: story_id || null, headline, standfirst: standfirst || '',
    body: body || '', author: author || 'Diajem Editorial',
    category: category || '', subcategory: subcategory || '',
    region: region || '', country: country || '',
    content_type: content_type || 'feature', tags: tags || '',
    status: status || 'draft', featured: featured ? 1 : 0,
    primary_image_url: primary_image_url || null, primary_image_credit: primary_image_credit || null,
    primary_image_alt: primary_image_alt || null, primary_image_rights: primary_image_rights || 'uncertain',
    secondary_image_url: secondary_image_url || null, secondary_image_credit: secondary_image_credit || null,
    secondary_image_alt: secondary_image_alt || null,
    slug: uniqueSlug, word_count: wc, read_time: Math.ceil(wc / 200)
  });

  logAction(db, req, 'article_create', 'article', result.lastInsertRowid, headline);
  res.json({ success: true, id: result.lastInsertRowid, slug: uniqueSlug });
});

router.put('/articles/:id', (req, res) => {
  const db = getDb();
  const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).json({ error: 'Article not found' });

  const { headline, standfirst, body, author, category, subcategory, region, country,
          content_type, tags, status, featured, primary_image_url, primary_image_credit,
          primary_image_alt, primary_image_rights, secondary_image_url, secondary_image_credit,
          secondary_image_alt, image_source_url } = req.body;

  // Regenerate slug only if headline changed
  let slug = article.slug;
  if (headline && headline !== article.headline) {
    let newSlug = slugify(headline);
    let suffix = 0;
    let uniqueSlug = newSlug;
    while (db.prepare('SELECT id FROM articles WHERE slug = ? AND id != ?').get(uniqueSlug, article.id)) {
      suffix++;
      uniqueSlug = `${newSlug}-${suffix}`;
    }
    slug = uniqueSlug;
  }

  const finalBody = body !== undefined ? body : article.body;
  const wc = wordCount(finalBody);

  db.prepare(`
    UPDATE articles SET
      headline = @headline, standfirst = @standfirst, body = @body, author = @author,
      category = @category, subcategory = @subcategory, region = @region, country = @country,
      content_type = @content_type, tags = @tags, status = @status, featured = @featured,
      primary_image_url = @primary_image_url, primary_image_credit = @primary_image_credit,
      primary_image_alt = @primary_image_alt, primary_image_rights = @primary_image_rights,
      secondary_image_url = @secondary_image_url, secondary_image_credit = @secondary_image_credit,
      secondary_image_alt = @secondary_image_alt, image_source_url = @image_source_url,
      slug = @slug, word_count = @word_count, read_time = @read_time,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = @id
  `).run({
    id: req.params.id,
    headline: headline || article.headline,
    standfirst: standfirst !== undefined ? standfirst : article.standfirst,
    body: finalBody,
    author: author || article.author,
    category: category !== undefined ? category : article.category,
    subcategory: subcategory !== undefined ? subcategory : article.subcategory,
    region: region !== undefined ? region : article.region,
    country: country !== undefined ? country : article.country,
    content_type: content_type || article.content_type,
    tags: tags !== undefined ? tags : article.tags,
    status: status || article.status,
    featured: featured !== undefined ? (featured ? 1 : 0) : article.featured,
    primary_image_url: primary_image_url !== undefined ? primary_image_url : article.primary_image_url,
    primary_image_credit: primary_image_credit !== undefined ? primary_image_credit : article.primary_image_credit,
    primary_image_alt: primary_image_alt !== undefined ? primary_image_alt : article.primary_image_alt,
    primary_image_rights: primary_image_rights || article.primary_image_rights,
    secondary_image_url: secondary_image_url !== undefined ? secondary_image_url : article.secondary_image_url,
    secondary_image_credit: secondary_image_credit !== undefined ? secondary_image_credit : article.secondary_image_credit,
    secondary_image_alt: secondary_image_alt !== undefined ? secondary_image_alt : article.secondary_image_alt,
    image_source_url: image_source_url !== undefined ? (image_source_url || null) : article.image_source_url,
    slug, word_count: wc, read_time: Math.ceil(wc / 200)
  });

  logAction(db, req, 'article_update', 'article', req.params.id, headline || article.headline);
  res.json({ success: true, slug });
});

// Publish article
router.post('/articles/:id/publish', (req, res) => {
  const db = getDb();
  const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).json({ error: 'Article not found' });

  db.prepare(`
    UPDATE articles SET status = 'published', published_at = COALESCE(published_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(req.params.id);

  // Update related story
  if (article.story_id) {
    db.prepare("UPDATE stories SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(article.story_id);
  }

  logAction(db, req, 'article_publish', 'article', req.params.id, article.headline);
  res.json({ success: true });
});

// Unpublish article
router.post('/articles/:id/unpublish', (req, res) => {
  const db = getDb();
  db.prepare(`
    UPDATE articles SET status = 'draft', updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(req.params.id);
  logAction(db, req, 'article_unpublish', 'article', req.params.id, '');
  res.json({ success: true });
});

router.delete('/articles/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM articles WHERE id = ?').run(req.params.id);
  logAction(db, req, 'article_delete', 'article', req.params.id, `Deleted article #${req.params.id}`);
  res.json({ success: true });
});

// ---------- RSS FEEDS ----------

router.get('/rss-feeds', (req, res) => {
  const db = getDb();
  const feeds = db.prepare('SELECT * FROM rss_feeds ORDER BY name').all();
  res.json(feeds);
});

router.put('/rss-feeds/:id', (req, res) => {
  const db = getDb();
  const { active, name, url, default_category, default_subcategory } = req.body;
  db.prepare(`
    UPDATE rss_feeds SET
      name = COALESCE(?, name),
      url = COALESCE(?, url),
      default_category = COALESCE(?, default_category),
      default_subcategory = COALESCE(?, default_subcategory),
      active = COALESCE(?, active)
    WHERE id = ?
  `).run(name || null, url || null, default_category || null, default_subcategory || null,
         active !== undefined ? (active ? 1 : 0) : null, req.params.id);
  res.json({ success: true });
});

// Fetch a single feed
router.post('/rss-feeds/:feedId/fetch', async (req, res) => {
  const db = getDb();
  try {
    const result = await fetchFeedById(db, req.params.feedId);
    logAction(db, req, 'rss_manual_fetch', 'rss_feed', null, `Fetched: ${req.params.feedId}`);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fetch all active feeds
router.post('/rss-feeds/fetch-all', async (req, res) => {
  const db = getDb();
  try {
    const results = await fetchAllFeeds(db);
    logAction(db, req, 'rss_fetch_all', 'rss_feed', null, 'Fetched all active feeds');
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- RSS INBOX ----------

router.get('/rss-inbox', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 25;
  const offset = (page - 1) * limit;

  const conditions = ['ri.imported = 0'];
  const params = [];

  if (req.query.feed) {
    conditions.push('f.feed_id = ?');
    params.push(req.query.feed);
  }

  const where = conditions.join(' AND ');
  const total = db.prepare(`
    SELECT COUNT(*) as cnt FROM rss_items ri
    LEFT JOIN rss_feeds f ON ri.rss_feed_id = f.id
    WHERE ${where}
  `).get(...params).cnt;

  const items = db.prepare(`
    SELECT ri.*, f.name as feed_name, f.feed_id as feed_key, f.default_category, f.default_subcategory
    FROM rss_items ri
    LEFT JOIN rss_feeds f ON ri.rss_feed_id = f.id
    WHERE ${where}
    ORDER BY ri.published_date DESC, ri.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

// Import RSS item → story
router.post('/rss-inbox/:id/import', (req, res) => {
  const db = getDb();
  const item = db.prepare(`
    SELECT ri.*, f.default_category, f.default_subcategory, f.source_outlet
    FROM rss_items ri
    LEFT JOIN rss_feeds f ON ri.rss_feed_id = f.id
    WHERE ri.id = ?
  `).get(req.params.id);

  if (!item) return res.status(404).json({ error: 'RSS item not found' });
  if (item.imported) return res.status(400).json({ error: 'Already imported' });

  const storyResult = db.prepare(`
    INSERT INTO stories (source_url, source_title, source_text, rss_feed_id, rss_item_id,
                         category, subcategory, source_outlet, suggested_image, status, content_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 'breaking-news')
  `).run(item.source_url, item.source_title, item.source_description,
         item.rss_feed_id, item.id,
         item.default_category || '', item.default_subcategory || '',
         item.source_outlet || '', item.source_image || null);

  db.prepare('UPDATE rss_items SET imported = 1, story_id = ? WHERE id = ?').run(storyResult.lastInsertRowid, item.id);
  logAction(db, req, 'rss_import', 'story', storyResult.lastInsertRowid, item.source_title);

  res.json({ success: true, storyId: storyResult.lastInsertRowid });
});

// Dismiss (delete) RSS inbox item
router.delete('/rss-inbox/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM rss_items WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ---------- VIDEO SCRIPTS ----------

router.get('/scripts', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 20;
  const offset = (page - 1) * limit;

  const conditions = ['1=1'];
  const params = [];

  if (req.query.status) {
    conditions.push('s.video_status = ?');
    params.push(req.query.status);
  }

  const where = conditions.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM scripts s WHERE ${where}`).get(...params).cnt;
  const scripts = db.prepare(`
    SELECT s.*, a.headline as article_headline, a.category as article_category
    FROM scripts s
    LEFT JOIN articles a ON s.article_id = a.id
    WHERE ${where}
    ORDER BY s.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  res.json({ scripts, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

router.get('/scripts/:id', (req, res) => {
  const db = getDb();
  const script = db.prepare(`
    SELECT s.*, a.headline as article_headline
    FROM scripts s LEFT JOIN articles a ON s.article_id = a.id
    WHERE s.id = ?
  `).get(req.params.id);
  if (!script) return res.status(404).json({ error: 'Script not found' });
  res.json(script);
});

router.post('/scripts', (req, res) => {
  const db = getDb();
  const { article_id, story_id, script_title, hook, intro, body_segments, outro, cta,
          broll_notes, production_notes, video_status } = req.body;

  const result = db.prepare(`
    INSERT INTO scripts (article_id, story_id, script_title, hook, intro, body_segments,
                         outro, cta, broll_notes, production_notes, video_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(article_id || null, story_id || null, script_title || '', hook || '', intro || '',
         body_segments ? JSON.stringify(body_segments) : '[]', outro || '', cta || '',
         broll_notes || '', production_notes || '', video_status || 'script-needed');

  logAction(db, req, 'script_create', 'script', result.lastInsertRowid, script_title);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/scripts/:id', (req, res) => {
  const db = getDb();
  const { script_title, hook, intro, body_segments, outro, cta, broll_notes,
          production_notes, video_status, assigned_editor } = req.body;

  db.prepare(`
    UPDATE scripts SET
      script_title = COALESCE(?, script_title),
      hook = COALESCE(?, hook),
      intro = COALESCE(?, intro),
      body_segments = COALESCE(?, body_segments),
      outro = COALESCE(?, outro),
      cta = COALESCE(?, cta),
      broll_notes = COALESCE(?, broll_notes),
      production_notes = COALESCE(?, production_notes),
      video_status = COALESCE(?, video_status),
      assigned_editor = COALESCE(?, assigned_editor),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(script_title || null, hook || null, intro || null,
         body_segments ? JSON.stringify(body_segments) : null,
         outro || null, cta || null, broll_notes || null, production_notes || null,
         video_status || null, assigned_editor || null, req.params.id);

  logAction(db, req, 'script_update', 'script', req.params.id, '');
  res.json({ success: true });
});

router.delete('/scripts/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM scripts WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ---------- MEDIA ----------

const uploadDir = path.join(__dirname, '..', '..', 'assets', 'uploads');
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const fs = require('fs');
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only images allowed'));
  }
});

router.get('/media', (req, res) => {
  const db = getDb();
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = 24;
  const offset = (page - 1) * limit;

  const total = db.prepare('SELECT COUNT(*) as cnt FROM media').get().cnt;
  const items = db.prepare('SELECT * FROM media ORDER BY uploaded_at DESC LIMIT ? OFFSET ?').all(limit, offset);

  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

router.post('/media/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const db = getDb();
  const url = `/assets/uploads/${req.file.filename}`;

  const result = db.prepare(`
    INSERT INTO media (filename, original_name, url, credit, alt_text, rights_status, file_size, mime_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.file.filename, req.file.originalname, url,
         req.body.credit || null, req.body.alt_text || null,
         req.body.rights_status || 'uncertain', req.file.size, req.file.mimetype);

  logAction(db, req, 'media_upload', 'media', result.lastInsertRowid, req.file.originalname);
  res.json({ success: true, id: result.lastInsertRowid, url, filename: req.file.filename });
});

router.put('/media/:id', (req, res) => {
  const db = getDb();
  const { credit, alt_text, rights_status } = req.body;
  db.prepare(`
    UPDATE media SET credit = ?, alt_text = ?, rights_status = ? WHERE id = ?
  `).run(credit || null, alt_text || null, rights_status || 'uncertain', req.params.id);
  res.json({ success: true });
});

router.delete('/media/:id', (req, res) => {
  const db = getDb();
  const item = db.prepare('SELECT filename FROM media WHERE id = ?').get(req.params.id);
  if (item) {
    const fs = require('fs');
    const filePath = path.join(uploadDir, item.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM media WHERE id = ?').run(req.params.id);
  }
  res.json({ success: true });
});

// ---------- ACTIVITY LOG ----------

router.get('/activity', (req, res) => {
  const db = getDb();
  const items = db.prepare(`
    SELECT al.*, u.display_name
    FROM activity_log al
    LEFT JOIN users u ON al.user_id = u.id
    ORDER BY al.created_at DESC
    LIMIT 50
  `).all();
  res.json(items);
});

// ---------- ARTICLE → SCRIPT WORKFLOW ----------

// Generate video script from article
router.post('/articles/:id/to-script', (req, res) => {
  const db = getDb();
  const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(req.params.id);
  if (!article) return res.status(404).json({ error: 'Article not found' });

  const { script_type = 'video' } = req.body;
  const stripHtml = html => (html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const bodyText = stripHtml(article.body);
  const sentences = bodyText.split(/[.!?]+\s+/).filter(Boolean);
  const hookSentences = sentences.slice(0, 3).join('. ').trim();
  const outroText = 'Thank you for watching. Subscribe to Diajem News for more stories from Africa, the Caribbean, and the Diaspora. Hit the notification bell so you never miss an update.';

  // Build segments from body paragraphs
  const paras = (article.body || '').match(/<p[^>]*>([\s\S]*?)<\/p>/g) || [];
  const segmentTexts = paras.map(p => stripHtml(p)).filter(t => t.length > 40);
  const segCount = Math.min(segmentTexts.length, 5);
  const segments = [];
  for (let i = 0; i < segCount; i++) {
    segments.push({ heading: `Segment ${i + 1}`, text: segmentTexts[i] });
  }

  const existing = db.prepare('SELECT id FROM scripts WHERE article_id = ?').get(article.id);
  let scriptId;

  if (existing) {
    scriptId = existing.id;
    db.prepare(`
      UPDATE scripts SET
        script_title = ?,
        hook = ?,
        intro = ?,
        body_segments = ?,
        outro = ?,
        production_notes = ?,
        video_status = 'script-needed',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      article.headline,
      hookSentences || article.standfirst || '',
      article.standfirst || '',
      JSON.stringify(segments),
      outroText,
      script_type === 'podcast' ? 'PODCAST SCRIPT — structure for audio format. Add host introductions and segment transitions.' : 'VIDEO SCRIPT — add B-roll notes and visual cues for each segment.',
      existing.id
    );
  } else {
    const result = db.prepare(`
      INSERT INTO scripts (article_id, script_title, hook, intro, body_segments, outro, cta, broll_notes, production_notes, video_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'script-needed')
    `).run(
      article.id,
      article.headline,
      hookSentences || article.standfirst || '',
      article.standfirst || '',
      JSON.stringify(segments),
      outroText,
      'Like, subscribe, and hit the bell for more Diajem content.',
      'B-ROLL NEEDED: Review article images and source supplementary footage.',
      script_type === 'podcast' ? 'PODCAST SCRIPT — structure for audio format. Add host introductions and segment transitions.' : 'VIDEO SCRIPT — add B-roll notes and visual cues for each segment.'
    );
    scriptId = result.lastInsertRowid;
  }

  logAction(db, req, 'article_to_script', 'script', scriptId, `Article #${article.id} → Script #${scriptId}`);
  res.json({ success: true, scriptId });
});

// ---------- SETTINGS ----------

router.get('/settings', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT key, value, label FROM settings ORDER BY key').all();
  res.json(rows);
});

// POST /api/dashboard/rewrite-pending — trigger batch rewrite of all unprocessed RSS items
router.post('/rewrite-pending', async (req, res) => {
  const db = getDb();
  const { rewriteAllPending } = require('../../rss/ai-rewrite');

  const pending = db.prepare('SELECT COUNT(*) as cnt FROM rss_items WHERE imported = 0').get().cnt;
  if (!pending) return res.json({ success: true, message: 'No pending items', total: 0 });

  // Respond immediately — rewrite runs in background
  res.json({ success: true, message: `Rewriting ${pending} items in background…`, total: pending });

  // Background execution
  setImmediate(async () => {
    try {
      const result = await rewriteAllPending(db);
      console.log(`  [REWRITE] Manual trigger complete: ${result.succeeded}/${result.total} done`);
      // Update fetch summary with rewrite count
      try {
        const row = db.prepare("SELECT value FROM settings WHERE key = 'rss_last_fetch_summary'").get();
        const summary = row && row.value ? JSON.parse(row.value) : {};
        summary.rewritten = (summary.rewritten || 0) + result.succeeded;
        db.prepare("INSERT OR REPLACE INTO settings (key, value, label) VALUES ('rss_last_fetch_summary', ?, 'Last RSS Fetch Summary')")
          .run(JSON.stringify(summary));
      } catch (_) {}
    } catch (e) {
      console.error('  [REWRITE] Manual trigger error:', e.message);
    }
  });
});

// GET last RSS fetch summary
router.get('/rss-fetch-summary', (req, res) => {
  const db = getDb();
  const row = db.prepare("SELECT value FROM settings WHERE key = 'rss_last_fetch_summary'").get();
  try {
    res.json(row && row.value ? JSON.parse(row.value) : null);
  } catch (_) {
    res.json(null);
  }
});

// Toggle auto-publish
router.post('/settings/auto-publish', (req, res) => {
  const db = getDb();
  const { enabled } = req.body;
  db.prepare("INSERT OR REPLACE INTO settings (key, value, label) VALUES ('auto_publish_rewrites', ?, 'Auto-Publish AI Rewrites')")
    .run(enabled ? '1' : '0');
  logAction(db, req, 'settings_update', 'settings', null, `Auto-publish rewrites: ${enabled ? 'ON' : 'OFF'}`);
  res.json({ success: true, auto_publish: enabled });
});

router.put('/settings', (req, res) => {
  const db = getDb();
  const updates = req.body; // { key: value, ... }
  if (!updates || typeof updates !== 'object') return res.status(400).json({ error: 'Invalid body' });

  const upsert = db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `);
  const updateAll = db.transaction(() => {
    for (const [key, value] of Object.entries(updates)) {
      upsert.run(key, String(value ?? ''));
    }
  });
  updateAll();
  logAction(db, req, 'settings_update', 'settings', null, `Updated ${Object.keys(updates).length} setting(s)`);
  res.json({ success: true });
});

// ---------- AD SLOTS ----------

router.get('/ad-slots', (req, res) => {
  const db = getDb();
  const slots = db.prepare('SELECT * FROM ad_slots ORDER BY id').all();
  res.json(slots);
});

router.put('/ad-slots/:id', (req, res) => {
  const db = getDb();
  const { name, code, network, status } = req.body;
  db.prepare(`
    UPDATE ad_slots SET
      name = COALESCE(?, name),
      code = COALESCE(?, code),
      network = COALESCE(?, network),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name || null, code !== undefined ? code : null, network || null,
         status !== undefined ? status : null, req.params.id);
  res.json({ success: true });
});

// ---------- AFFILIATE NETWORKS ----------

router.get('/affiliates', (req, res) => {
  const db = getDb();
  const nets = db.prepare('SELECT * FROM affiliate_networks ORDER BY id').all();
  res.json(nets);
});

router.put('/affiliates/:id', (req, res) => {
  const db = getDb();
  const { account_id, tracking_id, status, notes } = req.body;
  db.prepare(`
    UPDATE affiliate_networks SET
      account_id = COALESCE(?, account_id),
      tracking_id = COALESCE(?, tracking_id),
      status = COALESCE(?, status),
      notes = COALESCE(?, notes),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    account_id !== undefined ? account_id : null,
    tracking_id !== undefined ? tracking_id : null,
    status !== undefined ? status : null,
    notes !== undefined ? notes : null,
    req.params.id
  );
  res.json({ success: true });
});

// ---------- BANNERS ----------

router.get('/banners', (req, res) => {
  const db = getDb();
  const banners = db.prepare(`
    SELECT b.*, a.name as slot_name, a.location as slot_location
    FROM banners b
    LEFT JOIN ad_slots a ON b.slot_id = a.id
    ORDER BY b.created_at DESC
  `).all();
  res.json(banners);
});

router.post('/banners', (req, res) => {
  const db = getDb();
  const { slot_id, name, type, image_url, ad_code, destination_url, network, start_date, end_date, weight } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  const result = db.prepare(`
    INSERT INTO banners (slot_id, name, type, image_url, ad_code, destination_url, network, start_date, end_date, weight)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(slot_id || null, name, type || 'image', image_url || '', ad_code || '', destination_url || '',
         network || '', start_date || '', end_date || '', weight || 1);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/banners/:id', (req, res) => {
  const db = getDb();
  const { slot_id, name, type, image_url, ad_code, destination_url, network, start_date, end_date, weight, status } = req.body;
  db.prepare(`
    UPDATE banners SET
      slot_id = COALESCE(?, slot_id),
      name = COALESCE(?, name),
      type = COALESCE(?, type),
      image_url = COALESCE(?, image_url),
      ad_code = COALESCE(?, ad_code),
      destination_url = COALESCE(?, destination_url),
      network = COALESCE(?, network),
      start_date = COALESCE(?, start_date),
      end_date = COALESCE(?, end_date),
      weight = COALESCE(?, weight),
      status = COALESCE(?, status),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    slot_id !== undefined ? slot_id : null,
    name || null, type || null,
    image_url !== undefined ? image_url : null,
    ad_code !== undefined ? ad_code : null,
    destination_url !== undefined ? destination_url : null,
    network !== undefined ? network : null,
    start_date !== undefined ? start_date : null,
    end_date !== undefined ? end_date : null,
    weight !== undefined ? weight : null,
    status !== undefined ? status : null,
    req.params.id
  );
  res.json({ success: true });
});

router.delete('/banners/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM banners WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ─── Image backfill via Google Custom Search ──────────────────────────────────
// POST /api/dashboard/backfill-images?limit=50
// Finds articles with placeholder images and fetches real images via Google.

router.post('/backfill-images', async (req, res) => {
  const db = getDb();
  const limit = Math.min(parseInt(req.query.limit || req.body?.limit || 50), 100);

  const articles = db.prepare(`
    SELECT id, headline, category
    FROM articles
    WHERE primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%'
    ORDER BY published_at DESC
    LIMIT ?
  `).all(limit);

  if (!articles.length) {
    return res.json({ ok: true, message: 'All articles already have images', found: 0, updated: 0 });
  }

  // Run async without blocking the HTTP response
  res.json({ ok: true, message: `Backfilling images for ${articles.length} articles in background`, queued: articles.length });

  // Process with 2s delay between calls to respect Google quota
  (async () => {
    let updated = 0;
    for (let i = 0; i < articles.length; i++) {
      const art = articles[i];
      try {
        const img = await findAndSaveImage(db, art.id, art.headline, art.category);
        if (img) updated++;
      } catch (_) {}
      if (i < articles.length - 1) await new Promise(r => setTimeout(r, 2000));
    }
    console.log(`[BACKFILL] Complete: ${updated}/${articles.length} images fetched`);
  })();
});

module.exports = router;
