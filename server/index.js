/**
 * Diajem Global Black News — Main Server
 * Run: node server/index.js
 */

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const dashboardApiRoutes = require('./routes/dashboard-api');
const { requireAuth } = require('./middleware/auth');
const { fetchAllFeeds } = require('../rss/fetcher');
const { rewritePendingItems } = require('../rss/ai-rewrite');
const { getDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'diajem-news-secret-2025-change-in-production';

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(cors({ origin: process.env.SITE_URL || `http://localhost:${PORT}`, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// ─── Static Files ─────────────────────────────────────────────────────────────

// Public assets (CSS, JS, images, uploads)
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));

// Public website — served from /public/
app.use(express.static(path.join(__dirname, '..', 'public')));

// ─── API Routes ───────────────────────────────────────────────────────────────

app.use('/auth', authRoutes);
app.use('/api', apiRoutes);
app.use('/api/dashboard', dashboardApiRoutes);

// ─── Dashboard Routes ─────────────────────────────────────────────────────────
// Serve dashboard HTML files with auth check (except login)

const dashboardDir = path.join(__dirname, '..', 'dashboard');

// Login page — public
app.get('/dashboard/login', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  res.sendFile(path.join(dashboardDir, 'login.html'));
});

app.get('/dashboard/login.html', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  res.sendFile(path.join(dashboardDir, 'login.html'));
});

// All other dashboard pages — protected
app.use('/dashboard', requireAuth, (req, res, next) => {
  // Strip trailing slash
  let filePath = req.path === '/' ? 'index.html' : req.path.replace(/^\//, '');
  if (!filePath.endsWith('.html')) filePath += '.html';

  const fullPath = path.join(dashboardDir, filePath);
  if (fs.existsSync(fullPath)) {
    return res.sendFile(fullPath);
  }
  next();
});

// ─── Public Page Routes ───────────────────────────────────────────────────────
// SPA-style fallbacks for public pages

const publicDir = path.join(__dirname, '..', 'public');

app.get('/article', (req, res) => res.sendFile(path.join(publicDir, 'article.html')));
app.get('/category/:cat', (req, res) => res.sendFile(path.join(publicDir, 'category.html')));
app.get('/search', (req, res) => res.sendFile(path.join(publicDir, 'search.html')));
app.get('/about', (req, res) => res.sendFile(path.join(publicDir, 'about.html')));
app.get('/diajem-tv', (req, res) => res.sendFile(path.join(publicDir, 'diajem-tv.html')));

// ─── 404 Handler ─────────────────────────────────────────────────────────────

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.status(404).sendFile(path.join(publicDir, '404.html'), (err) => {
    if (err) res.status(404).send('<h1>404 — Page not found</h1><a href="/">Return home</a>');
  });
});

// ─── Error Handler ────────────────────────────────────────────────────────────

app.use((err, req, res, next) => {
  console.error(err.stack);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
  res.status(500).send('<h1>500 — Server error</h1>');
});

// ─── RSS Auto-Fetcher ─────────────────────────────────────────────────────────

async function syncFeedsFromConfig() {
  try {
    const db = getDb();
    const configPath = path.join(__dirname, '..', 'config', 'rss-feeds.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const ins = db.prepare('INSERT OR IGNORE INTO rss_feeds (feed_id, name, url, default_category, default_subcategory, source_outlet, active) VALUES (?, ?, ?, ?, ?, ?, ?)');
    let added = 0;
    for (const f of config.feeds) {
      const r = ins.run(f.id, f.name, f.url, f.default_category || '', f.default_subcategory || '', f.source_outlet || '', f.active ? 1 : 0);
      if (r.changes > 0) added++;
    }
    if (added > 0) console.log(`  [RSS] Synced ${added} new feed(s) from config`);
  } catch(e) {
    console.error('  [RSS] Config sync error:', e.message);
  }
}

/**
 * Delete RSS inbox items older than 24 hours on startup (keeps inbox clean).
 */
function purgeOldRssItems() {
  try {
    const db = getDb();
    const result = db.prepare(`
      DELETE FROM rss_items
      WHERE imported = 0
        AND created_at < datetime('now', '-24 hours')
    `).run();
    if (result.changes > 0) {
      console.log(`  [RSS] Purged ${result.changes} inbox item(s) older than 24h`);
    }
  } catch(e) {
    console.error('  [RSS] Purge error:', e.message);
  }
}

let rssFetchRunning = false;

async function runRssFetch() {
  if (rssFetchRunning) return;
  rssFetchRunning = true;
  const start = Date.now();
  console.log('  [RSS] Auto-fetch starting…');
  try {
    const db = getDb();
    const results = await fetchAllFeeds(db);
    const saved   = results.reduce((s, r) => s + (r.saved   || 0), 0);
    const found   = results.reduce((s, r) => s + (r.found   || 0), 0);
    const tooOld  = results.reduce((s, r) => s + (r.tooOld  || 0), 0);
    const success = results.filter(r => r.success).length;
    const ms = Date.now() - start;
    console.log(`  [RSS] Done — ${success}/${results.length} feeds, ${found} found, ${saved} new, ${tooOld} skipped (too old) (${ms}ms)`);
    results.filter(r => !r.success).forEach(r => {
      console.warn(`  [RSS] ✗ ${r.feed.name}: ${r.error}`);
    });

    // Save fetch summary for dashboard display
    const fetchSummary = {
      time: new Date().toISOString(),
      found,
      saved,
      tooOld,
      rewritten: 0,
    };

    // AI rewrite: process newly saved items into draft articles
    const allNewIds = results._allNewItemIds || [];
    if (saved > 0 && allNewIds.length > 0) {
      console.log(`  [AI] Rewriting ${allNewIds.length} new item(s) into draft articles…`);
      setImmediate(async () => {
        try {
          const aiResult = await rewritePendingItems(db, allNewIds.length);
          console.log(`  [AI] Rewrites done — ${aiResult.succeeded} articles saved, ${aiResult.failed} failed`);
          fetchSummary.rewritten = aiResult.succeeded;
        } catch(e) {
          console.error('  [AI] Rewrite batch error:', e.message);
        } finally {
          // Save summary after rewrite completes
          try {
            db.prepare("INSERT OR REPLACE INTO settings (key, value, label) VALUES ('rss_last_fetch_summary', ?, 'Last RSS Fetch Summary')")
              .run(JSON.stringify(fetchSummary));
          } catch(_) {}
        }
      });
    } else {
      // No new items — still save the summary
      try {
        db.prepare("INSERT OR REPLACE INTO settings (key, value, label) VALUES ('rss_last_fetch_summary', ?, 'Last RSS Fetch Summary')")
          .run(JSON.stringify(fetchSummary));
      } catch(_) {}
    }
  } catch(e) {
    console.error('  [RSS] Auto-fetch error:', e.message);
  }
  rssFetchRunning = false;
}

// ─── Start ────────────────────────────────────────────────────────────────────

app.listen(PORT, async () => {
  console.log('');
  console.log('  ██████╗ ██╗ █████╗      ██╗███████╗███╗   ███╗');
  console.log('  ██╔══██╗██║██╔══██╗     ██║██╔════╝████╗ ████║');
  console.log('  ██║  ██║██║███████║     ██║█████╗  ██╔████╔██║');
  console.log('  ██║  ██║██║██╔══██║██   ██║██╔══╝  ██║╚██╔╝██║');
  console.log('  ██████╔╝██║██║  ██║╚█████╔╝███████╗██║ ╚═╝ ██║');
  console.log('  ╚═════╝ ╚═╝╚═╝  ╚═╝ ╚══════╝╚═╝     ╚═╝');
  console.log('');
  console.log('  Diajem Global Black News');
  console.log('  History That Shakes The Black World');
  console.log('');
  console.log(`  Server:    http://localhost:${PORT}`);
  console.log(`  Dashboard: http://localhost:${PORT}/dashboard`);
  console.log(`  Login:     admin / diajem2025`);
  console.log('');

  // Sync any new feeds from rss-feeds.json into the DB
  await syncFeedsFromConfig();

  // Purge stale inbox items older than 24 hours
  purgeOldRssItems();

  // Initial RSS fetch 15s after start, then every 2 hours
  setTimeout(runRssFetch, 15000);
  setInterval(runRssFetch, 2 * 60 * 60 * 1000);
  console.log('  [RSS] Auto-fetch: first run in 15s, repeating every 2 hours');
  console.log('  [AI]  Gemini rewriter active — drafts created after each fetch');
});

module.exports = app;
