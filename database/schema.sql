-- Diajem Global Black News — Database Schema
-- SQLite via better-sqlite3

PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

-- Users table (admin accounts)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- RSS feed registry
CREATE TABLE IF NOT EXISTS rss_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  default_category TEXT,
  default_subcategory TEXT,
  source_outlet TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  last_fetched DATETIME,
  last_item_count INTEGER DEFAULT 0,
  total_items_fetched INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Raw RSS items received
CREATE TABLE IF NOT EXISTS rss_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rss_feed_id INTEGER NOT NULL,
  source_url TEXT NOT NULL UNIQUE,
  source_title TEXT,
  source_description TEXT,
  source_image TEXT,
  published_date DATETIME,
  imported INTEGER NOT NULL DEFAULT 0,
  story_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (rss_feed_id) REFERENCES rss_feeds(id)
);

-- Stories (raw intake — source material)
CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_url TEXT,
  source_title TEXT,
  source_text TEXT,
  source_outlet TEXT,
  rss_feed_id INTEGER,
  rss_item_id INTEGER,
  category TEXT,
  subcategory TEXT,
  region TEXT,
  country TEXT,
  content_type TEXT DEFAULT 'breaking-news',
  tags TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (rss_feed_id) REFERENCES rss_feeds(id)
);

-- Published articles
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id INTEGER,
  headline TEXT NOT NULL,
  standfirst TEXT,
  body TEXT,
  author TEXT DEFAULT 'Diajem Editorial',
  category TEXT,
  subcategory TEXT,
  region TEXT,
  country TEXT,
  tags TEXT,
  content_type TEXT,
  primary_image_url TEXT,
  primary_image_credit TEXT,
  primary_image_alt TEXT,
  primary_image_rights TEXT DEFAULT 'uncertain',
  secondary_image_url TEXT,
  secondary_image_credit TEXT,
  secondary_image_alt TEXT,
  secondary_image_rights TEXT DEFAULT 'uncertain',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at DATETIME,
  public_url TEXT,
  slug TEXT UNIQUE,
  read_time INTEGER DEFAULT 0,
  word_count INTEGER DEFAULT 0,
  featured INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (story_id) REFERENCES stories(id)
);

-- Video scripts
CREATE TABLE IF NOT EXISTS scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id INTEGER,
  article_id INTEGER,
  script_title TEXT,
  hook TEXT,
  intro TEXT,
  body_segments TEXT,
  outro TEXT,
  cta TEXT,
  broll_notes TEXT,
  production_notes TEXT,
  video_status TEXT DEFAULT 'script-needed',
  assigned_editor TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (story_id) REFERENCES stories(id),
  FOREIGN KEY (article_id) REFERENCES articles(id)
);

-- Media library
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  original_name TEXT,
  url TEXT NOT NULL,
  credit TEXT,
  alt_text TEXT,
  rights_status TEXT DEFAULT 'uncertain',
  file_size INTEGER,
  mime_type TEXT,
  width INTEGER,
  height INTEGER,
  uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Activity log
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  notes TEXT,
  ip_address TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Session store (if needed for persistence)
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expired DATETIME NOT NULL
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_stories_status ON stories(status);
CREATE INDEX IF NOT EXISTS idx_stories_category ON stories(category);
CREATE INDEX IF NOT EXISTS idx_stories_created ON stories(created_at);
CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status);
CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at);
CREATE INDEX IF NOT EXISTS idx_articles_slug ON articles(slug);
CREATE INDEX IF NOT EXISTS idx_rss_items_url ON rss_items(source_url);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at);
