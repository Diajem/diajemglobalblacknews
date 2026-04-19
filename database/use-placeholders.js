/**
 * Diajem — Replace Unsplash image URLs with category SVG placeholders
 * Run: node database/use-placeholders.js
 *
 * Clears primary_image_url and secondary_image_url for any article
 * where those URLs point to unsplash.com, and sets primary_image_url
 * to /assets/images/placeholder-{category}.svg instead.
 */

const { getDb } = require('../server/db');

const PLACEHOLDER = (category) => {
  const valid = ['africa','caribbean','diaspora','sports','ai-technology','finance','culture','health-wellbeing','travel'];
  const cat = (category || '').toLowerCase().trim();
  return `/assets/images/placeholder-${valid.includes(cat) ? cat : 'default'}.svg`;
};

const db = getDb();

const articles = db.prepare(`
  SELECT id, category, primary_image_url, secondary_image_url
  FROM articles
  WHERE primary_image_url LIKE '%unsplash%'
     OR secondary_image_url LIKE '%unsplash%'
`).all();

if (!articles.length) {
  console.log('No articles with Unsplash URLs found.');
  process.exit(0);
}

console.log(`Found ${articles.length} article(s) with Unsplash URLs. Updating…\n`);

const update = db.prepare(`
  UPDATE articles
  SET primary_image_url = ?,
      secondary_image_url = ?
  WHERE id = ?
`);

for (const a of articles) {
  const newPrimary = PLACEHOLDER(a.category);
  const newSecondary = '';
  update.run(newPrimary, newSecondary, a.id);
  console.log(`  Article ${a.id} (${a.category || 'unknown'}): → ${newPrimary}`);
}

console.log(`\n✓ Done. ${articles.length} article(s) updated.`);
console.log('  Restart the server if it is running.');
