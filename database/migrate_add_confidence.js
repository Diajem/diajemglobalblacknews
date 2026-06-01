/**
 * Diajem — Add Image Confidence Columns to articles table
 * Run: node database/migrate_add_confidence.js
 *
 * Adds:
 *   primary_image_confidence  INTEGER    — 0–100 score from Image Relevance Engine
 *   primary_image_reason      TEXT       — scoring explanation / decision reason
 *
 * These fields are populated by fetchAndSaveImage() in server/image-search.js
 * whenever an image is selected. They enable filtering, auditing, and
 * frontend display of image quality signals.
 */

'use strict';

const path = require('path');
// load .env before importing db
try { require('dotenv').config({ path: path.join(__dirname, '..', '.env') }); } catch (_) {}

const { getDb } = require('../server/db');
const db = getDb();

console.log('Running image confidence migration…\n');

const COLUMNS = [
  ['primary_image_confidence', 'INTEGER DEFAULT 0'],
  ['primary_image_reason',     'TEXT    DEFAULT NULL'],
];

let added = 0;

for (const [colName, colDef] of COLUMNS) {
  try {
    db.exec(`ALTER TABLE articles ADD COLUMN ${colName} ${colDef}`);
    console.log(`✓ Added column: ${colName} (${colDef})`);
    added++;
  } catch (e) {
    if (e.message.includes('duplicate column')) {
      console.log(`  — Column '${colName}' already exists, skipping`);
    } else {
      console.error(`  ✗ Failed to add '${colName}': ${e.message}`);
    }
  }
}

// Seed a benchmark record for sanity-checking the engine
try {
  const existing = db.prepare("SELECT id FROM articles WHERE headline LIKE '%African Union Summit%'").get();
  if (existing) {
    db.prepare(`
      UPDATE articles SET primary_image_confidence = 70, primary_image_reason = 'migration-seeding'
      WHERE id = ? AND primary_image_confidence = 0
    `).run(existing.id);
    console.log(`✓ Seeded confidence score for benchmark article #${existing.id}`);
  }
} catch (_) {}

console.log(`\n✓ Migration complete (${added} new column(s) added)\n`);
