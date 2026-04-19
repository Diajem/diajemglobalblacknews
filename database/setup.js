/**
 * Diajem Global Black News — Database Setup Script
 * Run: node database/setup.js
 */

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'diajem.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');
const RSS_FEEDS_PATH = path.join(__dirname, '..', 'config', 'rss-feeds.json');

console.log('🗞️  Diajem Global Black News — Database Setup');
console.log('==============================================');

// Create or open database
const db = new Database(DB_PATH);
console.log(`✓ Database: ${DB_PATH}`);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Read and execute schema
const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
const statements = schema.split(';').map(s => s.trim()).filter(s => s.length > 0);

console.log(`✓ Executing ${statements.length} schema statements...`);
for (const stmt of statements) {
  try {
    db.exec(stmt + ';');
  } catch (err) {
    if (!err.message.includes('already exists')) {
      console.error(`  ✗ Error: ${err.message}`);
      console.error(`  Statement: ${stmt.substring(0, 80)}...`);
    }
  }
}
console.log('✓ Schema applied');

// Create default admin user
const existingAdmin = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
if (!existingAdmin) {
  const passwordHash = bcrypt.hashSync('diajem2025', 10);
  db.prepare(`
    INSERT INTO users (username, password_hash, display_name, role)
    VALUES (?, ?, ?, ?)
  `).run('admin', passwordHash, 'Admin', 'admin');
  console.log('✓ Default admin user created (username: admin, password: diajem2025)');
} else {
  console.log('✓ Admin user already exists');
}

// Seed RSS feeds from config
const rssConfig = JSON.parse(fs.readFileSync(RSS_FEEDS_PATH, 'utf8'));
const insertFeed = db.prepare(`
  INSERT OR IGNORE INTO rss_feeds (feed_id, name, url, default_category, default_subcategory, source_outlet, active)
  VALUES (@feed_id, @name, @url, @default_category, @default_subcategory, @source_outlet, @active)
`);

let feedsInserted = 0;
for (const feed of rssConfig.feeds) {
  const result = insertFeed.run({
    feed_id: feed.id,
    name: feed.name,
    url: feed.url,
    default_category: feed.default_category || '',
    default_subcategory: feed.default_subcategory || '',
    source_outlet: feed.source_outlet || '',
    active: feed.active ? 1 : 0
  });
  if (result.changes > 0) feedsInserted++;
}
console.log(`✓ RSS feeds seeded: ${feedsInserted} new feeds added`);

// Seed sample demo articles for testing
const existingArticles = db.prepare('SELECT COUNT(*) as cnt FROM articles').get();
if (existingArticles.cnt === 0) {
  console.log('✓ Seeding sample articles for demo...');

  const sampleStories = [
    {
      headline: 'African Union Summit Sets New Agenda for Continental Development',
      standfirst: 'Heads of state from across Africa gathered in Addis Ababa to chart a bold new course for the continent\'s economic and political future.',
      body: '<p>The African Union Summit brought together leaders from all 55 member states this week in a landmark gathering that set the agenda for continental development over the next decade. The summit focused on three key pillars: economic integration, infrastructure development, and youth empowerment.</p><p>In a joint communiqué issued at the close of proceedings, leaders reaffirmed their commitment to the African Continental Free Trade Area (AfCFTA), pledging to remove remaining barriers to intra-African trade by the end of 2026.</p><p>"This is a defining moment for Africa," said the AU Commission Chairperson. "We are not asking the world to invest in us — we are investing in ourselves first."</p><p>The summit also addressed pressing security concerns across the Sahel region, with member states agreeing to a new rapid-response peacekeeping framework funded entirely by African nations.</p><p>Infrastructure was another major theme, with a $40 billion pledge to complete the Trans-African Highway network by 2030, a project that analysts say could reduce transport costs by up to 30 percent across the continent.</p>',
      category: 'africa',
      subcategory: 'african-union',
      region: 'Africa',
      country: 'Ethiopia',
      content_type: 'feature',
      author: 'Diajem Editorial',
      tags: 'African Union,AU Summit,AfCFTA,development,trade',
      featured: 1
    },
    {
      headline: 'Premier League: African Stars Shine as Title Race Heats Up',
      standfirst: 'Three African players delivered match-winning performances across the weekend fixtures as the Premier League title race enters its decisive phase.',
      body: '<p>It was a weekend to remember for African football in the Premier League, with standout performances from players representing Nigeria, Ivory Coast, and Senegal dominating the headlines.</p><p>The Nigerian forward\'s hat-trick at the Etihad sent shockwaves through the title race, leaving his team just three points off the summit with eight games remaining.</p><p>Meanwhile, the Ivorian midfielder\'s commanding display in the North London Derby earned rave reviews from pundits, who called it one of the finest individual performances of the season.</p><p>"African players are driving this league right now," said former England international Alan Shearer. "The quality, the athleticism, the technical ability — it\'s extraordinary."</p><p>AFCON qualifying fixtures next month threaten to disrupt the run-in, with several clubs facing potential squad gaps during the crucial month of April.</p>',
      category: 'sports',
      subcategory: 'premier-league',
      region: 'Europe',
      country: 'United Kingdom',
      content_type: 'match-report',
      author: 'Diajem Sports Desk',
      tags: 'Premier League,African players,football,title race',
      featured: 0
    },
    {
      headline: 'Jamaica Records Fastest Economic Growth in a Decade',
      standfirst: 'New data from the Statistical Institute of Jamaica shows the island economy expanded by 4.2% last year, its strongest performance since 2014.',
      body: '<p>Jamaica\'s economy grew at its fastest pace in a decade last year, according to official figures released by the Statistical Institute of Jamaica, driven by a tourism boom and significant growth in the digital services sector.</p><p>The 4.2% expansion surpassed forecasts from the International Monetary Fund, which had projected 3.1% growth for the same period. Tourism contributed an estimated 1.8 percentage points to the headline figure, with visitor arrivals surpassing 4 million for the first time in the nation\'s history.</p><p>"We are seeing the fruits of years of disciplined fiscal management," said the Finance Minister in a statement to parliament. "But we must not become complacent. The global environment remains challenging."</p><p>The growth data comes as Jamaica prepares to host the inaugural Caribbean Digital Economy Summit next month, an event that is expected to attract investors from North America, Europe, and Asia.</p>',
      category: 'caribbean',
      subcategory: 'jamaica',
      region: 'Caribbean',
      country: 'Jamaica',
      content_type: 'feature',
      author: 'Diajem Editorial',
      tags: 'Jamaica,economy,tourism,growth,Caribbean',
      featured: 1
    },
    {
      headline: 'Black British Entrepreneurs Break Investment Records in 2025',
      standfirst: 'New research reveals Black-owned businesses in the UK secured more than £2 billion in investment last year, a 40% increase on the previous record.',
      body: '<p>Black British entrepreneurs are rewriting the investment landscape, with new figures showing that Black-owned businesses secured over £2 billion in funding across the UK in 2025, shattering the previous record set just two years ago.</p><p>The data, compiled by research firm Capital Analytics and published exclusively by Diajem Global Black News, reveals a 40% year-on-year increase, with fintech, health tech, and creative industries accounting for the largest share of deals.</p><p>"This is a seismic shift," said Dr. Amara Williams of the Centre for Black Business Research. "Five years ago, we were fighting to get into rooms. Now we\'re building the rooms."</p><p>The report highlights London as the primary hub, but notes growing ecosystems in Birmingham, Manchester, and Leeds, cities where diaspora networks have coalesced into powerful entrepreneurial communities.</p><p>Notable deals include a £85 million Series B for a Manchester-based health diagnostics startup and a £120 million funding round for a London fintech platform serving African remittance markets.</p>',
      category: 'diaspora',
      subcategory: 'black-business',
      region: 'Europe',
      country: 'United Kingdom',
      content_type: 'feature',
      author: 'Diajem Business Desk',
      tags: 'Black business,investment,UK,diaspora,entrepreneurship',
      featured: 1
    },
    {
      headline: 'Afrobeats Conquers the World: How African Music Became a Global Force',
      standfirst: 'From Lekki to Los Angeles, Afrobeats has transformed from a regional sound into the world\'s most-streamed genre category. We trace the journey.',
      body: '<p>In 2015, you would have struggled to find Afrobeats on the playlists of major streaming platforms. By 2025, it is the fastest-growing music genre on every streaming service, with African artists collectively amassing over 50 billion streams annually.</p><p>The story of Afrobeats\' global takeover is not simply a music story. It is a story of diaspora networks, cultural confidence, and the power of digital distribution to bypass the traditional Western gatekeepers who once controlled what the world heard.</p><p>"We stopped asking permission," said a Lagos-based music executive. "We just made the music, pushed it out, and let the world come to us. And they came."</p><p>The numbers are staggering. African music exports generated an estimated $3 billion in revenue in 2024, up from just $400 million in 2018. Major record labels have opened offices in Lagos, Accra, and Nairobi. Global artists queue to collaborate with African producers.</p>',
      category: 'culture',
      subcategory: 'music',
      region: 'Global',
      country: '',
      content_type: 'feature',
      author: 'Diajem Culture Desk',
      tags: 'Afrobeats,music,Africa,culture,streaming',
      featured: 0
    },
    {
      headline: 'AI Startups from Lagos to Nairobi Attracting Global Venture Capital',
      standfirst: 'African artificial intelligence companies raised a combined $680 million in the first quarter of 2025, with investors citing the continent\'s unique data advantages.',
      body: '<p>African artificial intelligence startups are attracting unprecedented levels of global venture capital investment, with deals totalling $680 million in the first quarter of 2025 alone — a figure that puts the continent on track for its best-ever year in tech fundraising.</p><p>The surge is being driven by a recognition among global investors that Africa\'s unique demographic profile, unbanked populations, and linguistic diversity represent competitive advantages rather than obstacles in the AI era.</p><p>"Africa has data that the rest of the world doesn\'t have," said a partner at a Silicon Valley VC firm that recently opened a Nairobi office. "Healthcare data, agricultural data, financial behaviour data from hundreds of millions of people who have never been modelled before. That\'s gold."</p><p>Leading the charge are startups in Nigeria, Kenya, Egypt, and South Africa, with healthcare diagnostics, agricultural prediction, and financial inclusion the three hottest verticals.</p>',
      category: 'ai-technology',
      subcategory: 'startups',
      region: 'Africa',
      country: '',
      content_type: 'feature',
      author: 'Diajem Tech Desk',
      tags: 'AI,startups,Africa,venture capital,technology',
      featured: 0
    }
  ];

  const insertStory = db.prepare(`
    INSERT INTO stories (source_url, source_title, source_outlet, category, subcategory, region, country, content_type, tags, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')
  `);

  const insertArticle = db.prepare(`
    INSERT INTO articles (story_id, headline, standfirst, body, author, category, subcategory, region, country, content_type, tags, status, featured, published_at, slug, word_count, read_time)
    VALUES (@story_id, @headline, @standfirst, @body, @author, @category, @subcategory, @region, @country, @content_type, @tags, 'published', @featured, datetime('now', '-' || @offset || ' hours'), @slug, @word_count, @read_time)
  `);

  const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  for (let i = 0; i < sampleStories.length; i++) {
    const s = sampleStories[i];
    const storyResult = insertStory.run(
      `https://source.example.com/story-${i + 1}`,
      s.headline,
      'Diajem Editorial',
      s.category,
      s.subcategory,
      s.region,
      s.country,
      s.content_type,
      s.tags
    );
    const wordCount = s.body.replace(/<[^>]+>/g, '').split(/\s+/).length;
    const readTime = Math.ceil(wordCount / 200);
    insertArticle.run({
      story_id: storyResult.lastInsertRowid,
      headline: s.headline,
      standfirst: s.standfirst,
      body: s.body,
      author: s.author,
      category: s.category,
      subcategory: s.subcategory,
      region: s.region,
      country: s.country,
      content_type: s.content_type,
      tags: s.tags,
      featured: s.featured,
      slug: slugify(s.headline),
      word_count: wordCount,
      read_time: readTime,
      offset: (i * 3 + 1).toString()
    });
  }
  console.log(`✓ ${sampleStories.length} sample articles seeded`);
}

// Log setup
db.prepare(`
  INSERT INTO activity_log (action, entity_type, notes)
  VALUES ('database_setup', 'system', 'Database initialized via setup.js')
`).run();

db.close();

console.log('');
console.log('==============================================');
console.log('✓ Database setup complete!');
console.log('');
console.log('  To start the server:  npm start');
console.log('  Dashboard login:      http://localhost:3000/dashboard');
console.log('  Admin credentials:    admin / diajem2025');
console.log('==============================================');
