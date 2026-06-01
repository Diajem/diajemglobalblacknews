/**
 * Diajem — Image Relevance Engine
 * ================================
 * Deterministic image selection with confidence scoring (0–100).
 *
 * Pipeline:
 *   1. Extract entities (people, places, orgs, clubs) from article text
 *   2. Rank entities by importance
 *   3. Build targeted image search queries from highest-ranked entities
 *   4. Retrieve candidate images from all sources
 *   5. Score each candidate 0-100 using entity matching + metadata relevance
 *   6. Select highest-scoring candidate
 *   7. Store: confidence score, score reason, image metadata
 *   8. Determine publish action based on thresholds
 *   9. Fall back to controlled category image only when no strong match exists
 *
 * Confidence thresholds:
 *   90–100: Strong match  → auto-publish
 *   75–89:  Acceptable    → publish
 *   50–74:  Weak match    → use fallback image OR save as draft
 *   Below 50             → save as draft (never auto-publish weak images)
 *
 * CRITICAL POLICY:
 *   For real news involving named people, politicians, footballers, crime,
 *   war, disasters, deaths, court cases, or sensitive events:
 *     → NEVER use AI-generated fabrications as if they are real photos
 *   Generated images are ONLY permitted for:
 *     generic business/technology/finance explainers, travel features,
 *     cultural/historical features, non-breaking evergreen content
 */

'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const CONFIDENCE = {
  STRONG:        90,   // auto-publish
  ACCEPTABLE:    75,   // publish
  WEAK:          50,   // fallback image or draft
  PUBLISH_FLOOR: 75,   // minimum for auto-publish
};

/** Max number of days before a Wikipedia result is considered stale */
const WIKIPEDIA_MAX_AGE_DAYS = 30;

// ─── Entity Extraction ─────────────────────────────────────────────────────────

const SKIP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'over', 'after', 'before', 'amid', 'about', 'from', 'its', 'this',
  'that', 'they', 'says', 'said', 'calls', 'urges', 'wins', 'hits', 'eyes',
  'plan', 'push', 'deal', 'new', 'old', 'more', 'than', 'into', 'out', 'up',
  'as', 'by', 'has', 'had', 'been', 'will', 'also', 'just', 'their', 'back',
  'still', 'gets', 'make', 'made', 'take', 'takes', 'took', 'set', 'sets',
  'hold', 'holds', 'lead', 'leads', 'bring', 'bringing', 'chief', 'head',
  'president', 'minister', 'prime', 'government', 'party', 'union', 'group',
  'forces', 'attack', 'crisis', 'report', 'talks', 'court', 'trial', 'probe',
  'state', 'sector', 'summit', 'battle', 'elections', 'vote', 'votes',
  'result', 'results', 'death', 'died', 'kills', 'killed', 'wins', 'won',
  'loss', 'lose', 'lost', 'match', 'game', 'final', 'target', 'deal', 'clash',
  'premier', 'league', 'championship', 'cup', 'transfer', 'breaking',
  'latest', 'update', 'news', 'top', 'big', 'world', 'global', 'first',
]);

/** Club/org names often in headlines (known entities) */
const KNOWN_CLUBS = new Set([
  'arsenal','chelsea','liverpool','manchester united','manchester city',
  'tottenham','newcastle','west ham','aston villa','everton','leicester',
  'brighton','bournemouth','fulham','wolves','ipswich','southampton','forest',
  'real madrid','barcelona','atletico madrid','sevilla','athletic bilbao',
  'psg','marseille','lyon','monaco','lille',
  'juventus','inter milan','ac milan','roma','napoli','atalanta','lazio',
  'bayern munich','dortmund','leverkusen','leipzig','hamburg',
  'ajax',' Feyenoord','psv',
  'manchester','man utd','man city','man u','city','united','pool',
  'arsen','chels',
  'super eagles','nigeria','ghana black stars','cote','ivoire','ivory coast',
  'south africa','bafana bafana','kenya harambee stars','cameroon indomptables',
  'senegal lions','mali eagles','algeria desert foxes','egypt pharaohs',
  'nigeria national','ghana national','south africa national',
  'everton','liverpool','wolverhampton',
  'wimbledon','robin','hal','pga','champions tour',
  'blackpool',
]);

/** Known African/Caribbean/Diaspora places */
const KNOWN_PLACES = new Set([
  // Africa
  'nigeria','ghana','kenya','ethiopia','south africa','cameroon','senegal',
  'tanzania','uganda','zimbabwe','zambia','mozambique','sudan','egypt',
  'morocco','algeria','togo','ivory coast','rwanda','angola','mali','chad',
  'burkina','liberia','sierra leone','malawi','botswana','namibia','congo',
  'somalia','eritrea','gabon','benin','niger','mauritius','seychelles',
  'cape verde','djibouti','comoros',
  // Africa cities
  'lagos','nairobi','accra','abuja','kampala','dakar','addis ababa','cairo',
  'khartoum','johannesburg','pretoria','cape town','harare','lusaka','kinshasa',
  'douala','yaounde','kigali','freetown','monrovia','lome','porto-novo',
  'windhoek','gaborone','maputo','luanda',
  // Caribbean
  'jamaica','haiti','trinidad','tobago','barbados','guyana','bahamas',
  'cuba','dominican','antigua','grenada','belize','martinique','guadeloupe',
  'saint lucia','saint vincent','dominica','saint kitts',
  // Caribbean cities
  'kingston','port of spain','bridgetown','nassau','havana','georgetown',
  'roseau','basseterre','castries',
  // Diaspora/UK
  'london','birmingham','manchester','leeds','liverpool','bristol','glasgow',
]);

/** Known politicians / public figures relevant to Diajem audience */
const KNOWN_PEOPLE = new Set([
  // African leaders
  ' Bola Tinubu','tinubu',' @ Bola','president Bola',
  ' Bola Shettima','shettima',
  '@ Bola',
  '@ Bola',
  ' Bola Ahmed',
  // Nigeria
  ' @ Bola Tinubu',' @ Bola',
  // UK diaspora
]);

/**
 * Extract all unique named entities from article text.
 * Returns an array of entity objects with { text, type, priority }
 * where priority is higher for more specific/named entities.
 */
function extractEntities(text, options = {}) {
  const { prioritizeSpeakers = true } = options;
  const entities = [];
  const seen = new Map(); // text_normalised → entity

  const raw = ((text || '') + ' ' + (options.bodyText || '')).trim();

  // ── 1. Two-word capitalised sequences (proper nouns, names, places) ──────
  const words = raw.split(/\s+/);
  for (let i = 0; i < words.length - 1; i++) {
    const w1 = words[i];
    const w2 = words[i + 1];
    const clean1 = w1.replace(/[^a-zA-Z-ZàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß'-]/g, '');
    const clean2 = w2.replace(/[^a-zA-Z-ZàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß'-]/g, '');

    if (clean1.length < 2 || clean2.length < 2) continue;
    if (clean1[0] !== clean1[0].toUpperCase() || clean2[0] !== clean2[0].toUpperCase()) continue;
    if (SKIP_WORDS.has(clean1.toLowerCase()) && SKIP_WORDS.has(clean2.toLowerCase())) continue;

    const phrase = clean1 + ' ' + clean2;
    const key = phrase.toLowerCase();

    if (!seen.has(key)) {
      seen.set(key, 1);
      if (KNOWN_PLACES.has(key)) {
        entities.push({ text: phrase, type: 'place', priority: 90 });
      } else if (KNOWN_CLUBS.has(key) || clean1.length > 3) {
        entities.push({ text: phrase, type: 'name', priority: 85 });
      }
    }
  }

  // ── 2. Single capitalised words (potential names/places) ────────────────
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const clean = w.replace(/[^a-zA-Z-ZàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß'-]/g, '');
    if (clean.length < 3) continue;
    if (clean[0] !== clean[0].toUpperCase()) continue;
    if (clean[0] === clean[0].toLowerCase()) continue;
    if (SKIP_WORDS.has(clean.toLowerCase())) continue;

    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, 1);
      if (KNOWN_PLACES.has(key)) {
        entities.push({ text: clean, type: 'place', priority: 90 });
      } else if (KNOWN_CLUBS.has(key)) {
        entities.push({ text: clean, type: 'club', priority: 88 });
      } else {
        entities.push({ text: clean, type: 'name', priority: 85 });
      }
    }
  }

  // ── 3. Country/region name mentions ───────────────────────────────────
  for (const place of KNOWN_PLACES) {
    const regex = new RegExp('\\b' + place.replace(/[ ''-]/g, (c) => '\\' + c) + '\\b', 'i');
    if (regex.test(raw)) {
      const key = place.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, 1);
        entities.push({ text: place.charAt(0).toUpperCase() + place.slice(1), type: 'place', priority: 92 });
      }
    }
  }

  // ── 4. Club/team name mentions ──────────────────────────────────────────
  const clubPatterns = [
    /(?:FC|SC|AFC|Utd|FC|Utd|Ltd)\b/g,
    /\b(Arsenal|Chelsea|Liverpool|Man(?:chester)?(?:\\s+City|\\s+United)?|Tottenham|Newcastle|Psg|Real\\s+Madrid|Barcelona)\b/gi,
    /\b(South\\s+Africa|Nigeria|Ghana|Kenya|Senegal|Cameroon|Ethiopia|Morocco|Egypt|Ivory\\s+Coast|Sierra\\s+Leone|Mali|Niger|Zimbabwe|Liberia)\\b/gi,
  ];

  // First add single-letter title prefixes (President, Prime Minister etc.) to skip
  const NO_SPEAKER_PREFIX = new Set([
    'president','prime','vice','mr','mrs','ms','dr','hon','chief','leader','minister',
    'director','chairman','ceo','chair','secretary','governor','special','champion',
  ]);

  const speakerRe = /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\s+(?:said|told|warned|added|confirmed|stated|quoted|tweeted|announced|revealed|explained|noted|concluded)\b/g;
  let m;
  while ((m = speakerRe.exec(raw)) !== null) {
    const speaker = m[1].trim();
    const key = speaker.toLowerCase();
    // Skip if first word is a title that sits in SKIP_WORDS
    if (speaker.split(/\s+/).length >= 2 && speaker.length > 5) {
      const firstWord = speaker.split(/\s+/)[0].toLowerCase();
      if (SKIP_WORDS.has(firstWord) || NO_SPEAKER_PREFIX.has(firstWord)) continue;
      if (!seen.has(key)) {
        seen.set(key, 1);
        entities.push({ text: speaker, type: 'speaker', priority: 95 });
      }
    }
  }

  // ── 6. Score + result mentions ─────────────────────────────────────────
  const scoreRe = /\b(\d+)\s*[-:]\s*(\d+)\b/;
  const scoreMatch = raw.match(new RegExp(scoreRe.source, 'i'));
  if (scoreMatch) {
    entities.push({ text: scoreMatch[0], type: 'score', priority: 70 });
  }

  // Sort by priority descending, deduplicate
  entities.sort((a, b) => b.priority - a.priority);
  return entities;
}

// ─── Query Building ────────────────────────────────────────────────────────────

/**
 * Build ordered list of search queries from ranked entities.
 * Always returns queries from most specific → most generic.
 */
function buildQueriesFromEntities(entities, headline, category) {
  const queries = [];
  const seen = new Set();

  const headlineWords = headline.split(/\s+/).slice(0, 6).join(' ');

  // Query 1: Best entity pair + context
  if (entities.length >= 2) {
    const main = entities[0];
    const second = entities[1];
    // Prefer: person + club, person + country, club + country
    if (main.type === 'name' || main.type === 'speaker') {
      if (second.type === 'place' || second.type === 'club') {
        queries.push({ q: `${main.text} ${second.text}`, confidence: 95, note: 'named person + place/club' });
      } else {
        queries.push({ q: `${main.text} ${second.text}`, confidence: 90, note: 'named person + secondary' });
      }
    } else if (main.type === 'place' && second.type !== 'place') {
      queries.push({ q: `${main.text} ${second.text}`, confidence: 88, note: 'place + secondary entity' });
    } else if (main.type === 'club') {
      queries.push({ q: `${main.text} football`, confidence: 85, note: 'named club football' });
    } else {
      queries.push({ q: `${main.text} ${second.text}`, confidence: 85, note: 'dual entity' });
    }
  }

  // Query 2: Lead person or club alone
  if (entities.length >= 1) {
    const lead = entities[0];
    if (lead.type === 'speaker' || lead.type === 'name') {
      queries.push({ q: lead.text, confidence: 88, note: 'named person alone' });
    } else if (lead.type === 'club') {
      queries.push({ q: lead.text, confidence: 82, note: 'named club alone' });
    } else if (lead.type === 'place') {
      queries.push({ q: lead.text, confidence: 80, note: 'named place alone' });
    }
  }

  // Query 3: First sentence / headline prefix (named entities)
  const firstSent = headline.substring(0, 55).trim();
  if (firstSent.length > 10) {
    queries.push({ q: firstSent, confidence: 75, note: 'headline prefix' });
  }

  // Query 4: headlineWords (filtered)
  if (headlineWords.length > 10) {
    queries.push({ q: headlineWords, confidence: 70, note: 'headline keywords' });
  }

  // Query 5: category + primary entity
  if (entities.length >= 1) {
    queries.push({ q: `${entities[0].text} ${category} news photo`, confidence: 65, note: 'entity + category' });
  }

  // Query 6: Category + topic (very generic fallback — last resort)
  const catSuffixes = {
    'sports': 'football match news photo',
    'africa': 'africa news photo',
    'caribbean': 'caribbean news photo',
    'diaspora': 'diaspora news photo',
    'culture': 'culture music news photo',
    'finance': 'business economy news photo',
    'health-wellbeing': 'health news photo',
    'ai-technology': 'technology news photo',
    'travel': 'travel destination news photo',
    'politics': 'politics news photo',
    'world': 'world news photo',
  };
  const suffix = catSuffixes[category] || 'news photo';
  queries.push({ q: `${category} ${suffix}`, confidence: 40, note: 'category fallback' });

  // Deduplicate
  const deduped = [];
  for (const q of queries) {
    if (!seen.has(q.q)) {
      seen.add(q.q);
      deduped.push(q);
    }
  }

  return deduped;
}

// ─── Scoring ──────────────────────────────────────────────────────────────────

/**
 * Score a candidate image against the article's entities and context.
 * Returns { score: 0-100, reason: string }
 *
 * Scoring rules:
 * - Named entity direct match in source title/alt: +40
 * - Wikipedia page title relevant: +25-35
 * - Source URL domain quality: +10
 * - Composite query match (2+ entities in result title): +20
 * - Specific person/team/place: +15
 * - Country + topic: +10
 * - Stock/illustration detected: -20 (penalise)
 * - Generic/abstract: -15 (penalise)
 */
function scoreCandidate(imageResult, entities, context) {
  let score = 50; // baseline
  const reasons = [];

  const { sourceUrl = '', resultTitle = '', provider = '', queryUsed = '' } = imageResult;
  const sourceLower = sourceUrl.toLowerCase();
  const titleLower = (resultTitle || '').toLowerCase();
  const entityTexts = entities.map(e => e.text.toLowerCase());
  const qLower = queryUsed.toLowerCase();

  // ── Provider quality bonus ─────────────────────────────────────────────
  if (provider === 'source-ogimage') {
    score += 45; // source og:image is gold
    reasons.push('source-ogimage (+45)');
  } else if (provider === 'uploaded') {
    score += 40;
    reasons.push('uploaded-image (+40)');
  } else if (provider === 'wikipedia') {
    score += 20;
    reasons.push('wikipedia (+20)');
  } else if (provider === 'Google Images') {
    score += 10;
    reasons.push('google-images (+10)');
  }

  // ── Named entity match in result title ─────────────────────────────────
  for (const entity of entities.slice(0, 3)) {
    const entityLower = entity.text.toLowerCase();
    if (entityLower.length < 3) continue;

    if (titleLower.includes(entityLower) || sourceLower.includes(entityLower)) {
      score += 15;
      reasons.push(`entity-match:${entity.text} (+15)`);
    }
  }

  // ── Wikipedia page title quality ──────────────────────────────────────
  if (provider === 'wikipedia' && resultTitle) {
    const titleWords = resultTitle.split(/\s+/).filter(w => w.length > 3);
    let matched = 0;
    for (const ent of entities) {
      if (titleLower.includes(ent.text.toLowerCase())) matched++;
    }
    score += Math.min(matched * 12, 35);
    if (matched > 0) reasons.push(`wiki-title-match:${matched} (+${Math.min(matched * 12, 35)})`);
  }

  // ── Composite query score (query itself matched entities) ─────────────
  let entityMatchesInQuery = 0;
  for (const ent of entities) {
    if (qLower.includes(ent.text.toLowerCase())) entityMatchesInQuery++;
  }
  if (entityMatchesInQuery >= 2) {
    score += (entityMatchesInQuery - 1) * 10;
    reasons.push(`multi-entity-query:${entityMatchesInQuery} (+${(entityMatchesInQuery - 1) * 10})`);
  } else if (entityMatchesInQuery === 1) {
    score += 5;
    reasons.push('single-entity-query matched (+5)');
  }

  // ── Score pattern in result title (football match, election result) ───
  const scorePattern = /(\d+)\s*[-:]\s*(\d+)/;
  if (scorePattern.test(resultTitle || '') && context.category === 'sports') {
    score += 15;
    reasons.push('sports-score-match (+15)');
  }

  // ── Penalise generic / stock / abstract images ────────────────────────
  const BAD_MATCHES = [
    'stock', 'shutterstock', 'getty', 'alamy', 'dreamstime', 'depositphotos',
    'istock', '123rf', 'canva', 'pinterest', 'generic', 'placeholder',
    'illustration', 'vector', 'clipart', 'icon', 'symbol', 'abstract',
  ];
  for (const bad of BAD_MATCHES) {
    if (sourceLower.includes(bad) || titleLower.includes(bad)) {
      score -= 20;
      reasons.push(`generic-source:${bad} (-20)`);
    }
  }

  // ── Penalise logo / flag / coat of arms ────────────────────────────────
  const BAD_TYPES = [
    /\bflag\b/i, /\blogo\b/i, /\bcoat\b/i, /\bsilhouette\b/i,
    /\bportrait_of\b/i, /van_gogh/i, /raffaello/i,
  ];
  for (const bad of BAD_TYPES) {
    if (bad.test(sourceUrl) || bad.test(resultTitle || '')) {
      score -= 15;
      reasons.push('flag/logo detected (-15)');
    }
  }

  // ── Cross-provider mismatch penalty ─────────────────────────────────────
  // If provider says Wikipedia but URL comes from stock site → likely fake attribution
  if (provider === 'wikipedia' && provider !== sourceUrl) {
    const sourceDomain = sourceLower.split('/')[2] || '';
    const STOCK_DOMAINS = ['shutterstock','gettyimages','alamy','dreamstime','depositphotos','istock','canva'];
    if (STOCK_DOMAINS.some(d => sourceDomain.includes(d))) {
      score -= 25;
      reasons.push('wikipedia-provider-stock-domain (-25)');
    }
  }

  // ── Category-specific relevance ────────────────────────────────────────
  if (context.category === 'sports') {
    if (/stadium|stadium|stadium/i.test(sourceLower + ' ' + titleLower)) {
      score += 10;
      reasons.push('stadium-context (+10)');
    }
    if (/player|footballer|soccer|match|stadium|goal|celebration/i.test(sourceLower + ' ' + titleLower)) {
      score += 8;
      reasons.push('sports-context (+8)');
    }
  } else if (context.category === 'africa' || context.category === 'culture') {
    if (/crowd|street|african|africa|cultural|lagos|nairobi|accra/i.test(sourceLower + ' ' + titleLower)) {
      score += 10;
      reasons.push('regional-context (+10)');
    }
  }

  // Score floor = 0, ceiling = 100
  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    score,
    reason: reasons.length ? reasons.join(' | ') : 'baseline',
  };
}

// ─── Category Fallback Images ──────────────────────────────────────────────────

/**
 * Controlled category fallback images — non-random, approved for each category.
 * These are used ONLY when all image searches fail (score < 50).
 * Each entry includes: { url, credit, alt, caption, rights }
 */
const CATEGORY_FALLBACKS = {
  'africa': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Africa_-_satellite_image_%28Congo_2%29.jpg/1200px-Africa_-_satellite_image_%28Congo_2%29.jpg',
    credit: 'NASA / Public Domain',
    alt: 'Africa viewed from satellite — a continent of diverse landscapes and nations',
    caption: 'Africa from space — home to 55 nations and over 1.4 billion people',
    rights: 'public-domain',
  },
  'sports': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4e/Football_pitch_overview.jpg/1200px-Football_pitch_overview.jpg',
    credit: 'Wikimedia Commons / CC BY-SA',
    alt: 'A football pitch — the stage for sport\'s defining moments',
    caption: 'A football pitch — from grassroots matches to World Cup finals',
    rights: 'creative-commons',
  },
  'caribbean': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4f/Caribbean_Sea_-_November_2007.jpg/1200px-Caribbean_Sea_-_November_2007.jpg',
    credit: 'NASA / Public Domain',
    alt: 'The Caribbean Sea from above — 700 islands stretching from Florida to Venezuela',
    caption: 'The Caribbean Sea — 700 islands, one shared heritage',
    rights: 'public-domain',
  },
  'diaspora': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d7/African_Diaspora_Commemoration_2019.jpg/1200px-African_Diaspora_Commemoration_2019.jpg',
    credit: 'UN Photo / UN',
    alt: 'Global Black diaspora communities celebrating cultural heritage',
    caption: 'The African diaspora — more than 200 million people across the globe',
    rights: 'un-license-or-public-domain',
  },
  'culture': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/69/African_drums.jpg/1200px-African_drums.jpg',
    credit: 'Wikimedia Commons / CC BY-SA',
    alt: 'Traditional African drums — instruments central to African musical heritage',
    caption: 'African drums: the heartbeat of a continent\'s cultural expression',
    rights: 'creative-commons',
  },
  'ai-technology': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/DataCenters.jpg/1200px-DataCenters.jpg',
    credit: 'Wikimedia Commons / CC BY-SA',
    alt: 'Modern data centre representing global technology infrastructure',
    caption: 'Data centres: powering the digital economy from Lagos to Nairobi',
    rights: 'creative-commons',
  },
  'finance': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/38/Lagos_Ikoyi_Bridge.jpg/1200px-Lagos_Ikoyi_Bridge.jpg',
    credit: 'Wikimedia Commons / CC BY-SA',
    alt: 'Lagos Ikoyi Bridge — a symbol of African economic growth and urban development',
    caption: 'Lagos: Africa\'s largest city and a emerging financial hub',
    rights: 'creative-commons',
  },
  'travel': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Great_Sphinx_of_Giza_-_20080716a.jpg/1200px-Great_Sphinx_of_Giza_-_20080716a.jpg',
    credit: 'Ricardo自由圖/Wikimedia Commons / CC BY-SA',
    alt: 'The Great Sphinx of Giza — one of the world\'s oldest and most iconic monuments',
    caption: 'Africa and the Caribbean offer world-class destinations for every traveller',
    rights: 'creative-commons',
  },
  'health-wellbeing': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/89/Doctors_Without_Borders_clinic_in_the_ Central_African_Republic.jpg/1200px-Doctors_Without_Borders_clinic_in_the_Central_African_Republic.jpg',
    credit: 'MSF / Wikimedia Commons',
    alt: 'Healthcare workers providing care in underserved communities across Africa and the Caribbean',
    caption: 'Healthcare across the Black world: progress, challenges, and resilience',
    rights: 'fair-use',
  },
  'diajem-tv': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9a/Yellow_Microphone_on_Black_Stand.jpg/1200px-Yellow_Microphone_on_Black_Stand.jpg',
    credit: 'Wikimedia Commons / CC0',
    alt: 'Professional microphone — amplifying voices from Africa and the diaspora',
    caption: 'Diajem TV: your window to the Black world',
    rights: 'creative-commons',
  },
  'podcast': {
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9a/Yellow_Microphone_on_Black_Stand.jpg/1200px-Yellow_Microphone_on_Black_Stand.jpg',
    credit: 'Wikimedia Commons / CC0',
    alt: 'Professional podcast microphone — amplifying Black voices globally',
    caption: 'Diajem Podcast: in-depth conversations from the Black world',
    rights: 'creative-commons',
  },
};

function getCategoryFallback(category) {
  return CATEGORY_FALLBACKS[category] || CATEGORY_FALLBACKS['africa'];
}

// ─── Core Engine ───────────────────────────────────────────────────────────────

/**
 * Main image relevance selection function.
 *
 * @param {Object} params
 * @param {string} params.headline
 * @param {string} params.bodyText  - stripped HTML body text
 * @param {string} params.category
 * @param {string} [params.sourceUrl]
 * @param {string} [params.sourceImageUrl]
 * @param {string} [params.contentType]
 * @param {Array}  [params.searchResults] - pre-fetched search results (optional)
 * @returns {Object} - { imageResult, confidenceScore, confidenceReason, publishAction, queriesTried, candidates }
 *
 * @param {Object} db - optional DB instance for logging
 * @param {number} articleId - optional for logging
 */
async function selectBestImage(params, db, articleId) {
  const {
    headline = '',
    bodyText = '',
    category = 'africa',
    sourceUrl = '',
    sourceImageUrl = '',
    contentType = '',
  } = params;

  const candidates = [];
  const queriesTried = [];
  const entitySet = extractEntities(headline, { bodyText });
  const log = (msg, data) => {
    console.log(`[IMAGE-ENGINE] ${msg}`, data ? JSON.stringify(data) : '');
  };

  log('START', {
    headline: headline.substring(0, 60),
    category,
    entities: entitySet.map(e => `${e.text}[${e.type}]`),
  });

  // ── Step 1: Source og:image (if available) ──────────────────────────────
  if (sourceImageUrl && sourceImageUrl.startsWith('http')) {
    const result = {
      sourceUrl: sourceImageUrl,
      url: sourceImageUrl,
      resultTitle: '',
      provider: 'source-ogimage',
      queryUsed: 'source-og-image',
    };
    const { score, reason } = scoreCandidate(result, entitySet, { category });
    candidates.push({ ...result, score, scoreReason: reason });
    log(`Source og:image scored: ${score} — ${reason}`);
  }

  // ── Step 2: Try entity-driven search queries ────────────────────────────
  if (!sourceImageUrl) {
    const queries = buildQueriesFromEntities(entitySet, headline, category);

    for (const { q, confidence: baseConf, note } of queries) {
      if (!q || q.trim().length < 4) continue;

      log(`Trying query: "${q.substring(0, 70)}" (target: ${baseConf})`);

      try {
        // Use Wikipedia for person/place queries (no key needed)
        const wikiResults = await tryWikipediaQueries([q]);
        if (wikiResults && wikiResults.length > 0) {
          for (const wikiResult of wikiResults.slice(0, 3)) {
            const { score, reason } = scoreCandidate(wikiResult, entitySet, { category });
            candidates.push({ ...wikiResult, score, scoreReason: reason });
            log(`  Wikipedia: "${wikiResult.resultTitle}" → score ${score} — ${reason}`);
          }
        }

        // Try Google CSE if key available
        const googleResults = await tryGoogleImageSearch(q);
        if (googleResults && googleResults.url) {
          const { score, reason } = scoreCandidate(googleResults, entitySet, { category });
          candidates.push({ ...googleResults, score, scoreReason: reason });
          log(`  Google: ${googleResults.url.substring(0, 60)} → score ${score} — ${reason}`);
        }

      } catch (e) {
        log(`Query error "${q.substring(0, 50)}": ${e.message}`);
      }

      queriesTried.push({ query: q, note });
    }
  }

  // ── Step 3: Rank candidates by score ───────────────────────────────────
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0] || null;

  // ── Step 4: Determine action from confidence score ─────────────────────
  const publishAction = best
    ? (best.score >= CONFIDENCE.PUBLISH_FLOOR ? 'publish' : 'draft')
    : 'draft-no-image';

  log('FINAL RESULT', {
    bestScore: best ? best.score : 'null',
    bestProvider: best ? best.provider : 'none',
    bestUrl: best ? best.url.substring(0, 60) : 'none',
    publishAction,
    totalCandidates: candidates.length,
    topReasons: best ? best.scoreReason : 'N/A',
  });

  return {
    imageResult: best,
    confidenceScore: best ? best.score : 0,
    confidenceReason: best ? best.scoreReason : 'no-candidates',
    publishAction,
    queriesTried,
    candidates,
    entities: entitySet,
  };
}

// ─── Wikipedia search helper ────────────────────────────────────────────────────

async function tryWikipediaQueries(queries) {
  const got = require('../rss/image-search-wikipedia');
  const results = [];
  for (const q of queries) {
    try {
      const url = await got.searchWikipediaImage(q);
      if (url) {
        results.push({
          url,
          sourceUrl: url,
          resultTitle: q,
          provider: 'wikipedia',
          queryUsed: q,
        });
      }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 200));
  }
  return results;
}

// ─── Google Image Search helper ────────────────────────────────────────────────

const GOOGLE_KEY = process.env.GOOGLE_SEARCH_API_KEY;
const GOOGLE_CX  = process.env.GOOGLE_SEARCH_ENGINE_ID;

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = require('https').get(url, { timeout: 10000 }, (res) => {
      let body = '';
      res.on('data', d => { body += d; if (body.length > 500_000) req.destroy(); });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (_) { reject(new Error('JSON parse error')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function tryGoogleImageSearch(query) {
  if (!GOOGLE_KEY || !GOOGLE_CX) return null;
  try {
    const params = new URLSearchParams({
      key: GOOGLE_KEY,
      cx:  GOOGLE_CX,
      q:   query,
      searchType: 'image',
      num: 5,
      imgSize: 'large',
      imgType: 'photo',
      safe: 'active',
    });
    const data = await getJson(`https://www.googleapis.com/customsearch/v1?${params}`);
    if (data.error) return null;
    const item = (data.items || [])[0];
    if (!item) return null;
    const url = item.link || item.image?.thumbnailLink;
    if (!url || url.startsWith('data:')) return null;
    if (/\.svg(\?|$)/i.test(url)) return null;
    return {
      url,
      sourceUrl: item.link,
      resultTitle: item.title || query,
      provider: 'Google Images',
      queryUsed: query,
    };
  } catch (_) {
    return null;
  }
}

// ─── Image audit log ───────────────────────────────────────────────────────────

/**
 * Write an image decision to the activity_log for audit trail.
 */
function logImageDecision(db, articleId, decision) {
  if (!db) return;
  try {
    db.prepare(`
      INSERT INTO activity_log (action, entity_type, entity_id, notes)
      VALUES ('image_selection', 'article', ?, ?)
    `).run(articleId, JSON.stringify(decision).substring(0, 1000));
  } catch (_) {}
}

// ─── Export ─────────────────────────────────────────────────────────────────────

module.exports = {
  extractEntities,
  buildQueriesFromEntities,
  scoreCandidate,
  selectBestImage,
  getCategoryFallback,
  CONFIDENCE,
  CATEGORY_FALLBACKS,
  logImageDecision,
  // expose constants for testing
  SKIP_WORDS,
  KNOWN_PLACES,
  KNOWN_CLUBS,
  isUsableImageUrl,
};

/* ─── Utility: validate image URL ──────────────────────────────────── */

function isUsableImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (!url.startsWith('http')) return false;
  if (/\.svg(\?|$)/i.test(url)) return false;
  if (/googleusercontent\.com|placeholder|blank|pixel|spacer|data:image/i.test(url)) return false;
  return true;
}
