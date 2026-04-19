/**
 * Diajem Global Black News — Database Singleton
 */

const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'database', 'diajem.db');

let _db = null;

function getDb() {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    // Incremental schema migrations — safe to run on every start
    const migrations = [
      'ALTER TABLE stories ADD COLUMN suggested_image TEXT',
    ];
    // Seed default settings
    const defaultSettings = [
      ['auto_publish_rewrites', '1', 'Auto-Publish AI Rewrites'],
      ['rss_last_fetch_summary', '', 'Last RSS Fetch Summary'],
    ];
    for (const [key, value, label] of defaultSettings) {
      try {
        _db.prepare('INSERT OR IGNORE INTO settings (key, value, label) VALUES (?, ?, ?)').run(key, value, label);
      } catch (_) {}
    }
    for (const sql of migrations) {
      try { _db.prepare(sql).run(); } catch (_) { /* column already exists */ }
    }
  }
  return _db;
}

module.exports = { getDb };
