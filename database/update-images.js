/**
 * Diajem — Update article image URLs to dynamic Unsplash featured search
 * Run: node database/update-images.js
 */

const { getDb } = require('../server/db');
const db = getDb();

// Keywords are carefully chosen to match article content and return relevant results
const updates = [
  {
    id: 1,
    // "African Union Summit Sets New Agenda for Continental Development"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?african,summit,leaders',
    primary_image_alt: 'African Union leaders gathered at the AU summit in Addis Ababa',
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?africa,trade,development',
    secondary_image_alt: 'AfCFTA trade framework promises to accelerate cross-border commerce',
  },
  {
    id: 2,
    // "Premier League: African Stars Shine as Title Race Heats Up"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?football,soccer,stadium',
    primary_image_alt: 'Premier League action — African footballers have been central to this season',
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?football,trophy,celebration',
    secondary_image_alt: 'Goal celebrations have been a staple of the Premier League season',
  },
  {
    id: 3,
    // "Jamaica Records Fastest Economic Growth in a Decade"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?jamaica,caribbean,tropical',
    primary_image_alt: "Jamaica's natural beauty and growing economy attract record investment",
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?kingston,caribbean,city',
    secondary_image_alt: "Kingston's business district has seen significant commercial development",
  },
  {
    id: 4,
    // "Black British Entrepreneurs Break Investment Records in 2025"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?business,entrepreneur,london',
    primary_image_alt: "London's financial districts are increasingly home to Black-founded businesses",
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?startup,office,diversity',
    secondary_image_alt: 'Black British entrepreneurs are transforming sectors from fintech to food',
  },
  {
    id: 5,
    // "Afrobeats Conquers the World: How African Music Became a Global Force"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?music,concert,festival',
    primary_image_alt: 'Afrobeats concerts now routinely sell out arenas across the world',
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?nigeria,lagos,music',
    secondary_image_alt: 'Lagos remains the heartbeat of Afrobeats — its influence has spread worldwide',
  },
  {
    id: 6,
    // "AI Startups from Lagos to Nairobi Attracting Global Venture Capital"
    primary_image_url: 'https://source.unsplash.com/featured/1200x600/?technology,startup,africa',
    primary_image_alt: "Africa's technology sector is producing world-class AI companies",
    primary_image_credit: 'Unsplash / CC0',
    secondary_image_url: 'https://source.unsplash.com/featured/900x500/?nairobi,innovation,tech',
    secondary_image_alt: "Nairobi's Silicon Savannah has become one of Africa's most vibrant tech hubs",
  },
];

const stmt = db.prepare(`
  UPDATE articles SET
    primary_image_url    = ?,
    primary_image_alt    = ?,
    primary_image_credit = ?,
    secondary_image_url  = ?,
    secondary_image_alt  = ?
  WHERE id = ?
`);

const runAll = db.transaction(() => {
  for (const u of updates) {
    const changes = stmt.run(
      u.primary_image_url, u.primary_image_alt, u.primary_image_credit,
      u.secondary_image_url, u.secondary_image_alt,
      u.id
    );
    console.log(`Article ${u.id}: ${changes.changes > 0 ? '✓ updated' : '✗ not found'}`);
  }
});

console.log('Updating article images to dynamic Unsplash URLs…\n');
runAll();
console.log('\nDone. Restart the server to see changes.');
