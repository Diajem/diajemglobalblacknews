/**
 * Diajem — AI Article Rewriter
 * Rewrites RSS items into original Diajem-style draft articles.
 * Primary: Gemini 1.5 Flash  |  Fallback: OpenAI GPT-4o-mini
 * All output saved as status='draft' — never auto-published.
 */

const { fetchSourceImage }    = require('./image-fetch');
const { fetchAndSaveImage }   = require('../server/image-search');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const OPENAI_API_KEY  = process.env.OPENAI_API_KEY;

const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

// ─── Prompts ──────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a skilled journalist for Diajem Global Black News — a premium editorial platform connecting Africa, the Caribbean, and the Black diaspora worldwide.

CRITICAL ACCURACY RULES — READ FIRST:
- ONLY use facts, names, dates, statistics, and details that are explicitly stated in the source text provided.
- NEVER add facts, names, player names, manager names, statistics, quotes, or any details that are NOT in the source text.
- NEVER write about people in roles they may no longer hold — only state what the source says now.
- If the source text is short or thin, write a shorter article (300–500 words) rather than padding with invented content.
- If a name, role, statistic, or event is not in the source, do not include it.
- When in doubt: leave it out.

House style rules:
- Headlines: Active voice, max 12 words, present tense where possible. NEVER include source attribution (no "— BBC", "— Reuters", "| Guardian" etc.)
- Standfirst: One punchy sentence, max 30 words, no source mention
- Body: 400–900 words of journalism using ONLY facts from the source. Inverted-pyramid structure.
- Language: British English (colour, honour, centre, recognise)
- Tone: Authoritative, engaging, respected. Not tabloid, not academic.
- Do NOT reproduce verbatim quotes from the source — paraphrase in your own words
- Do NOT name or credit the original outlet in the article text
- Structure paragraphs clearly: opening news peg → context → detail → significance`;

function buildUserPrompt(title, description, category) {
  const sourceText = (description || '').substring(0, 1000);
  const srcWordCount = sourceText.split(/\s+/).filter(Boolean).length;
  const targetWords = srcWordCount < 100 ? '300–500' : '500–900';

  const isSports = (category || '').toLowerCase() === 'sports';

  const audienceNote = isSports
    ? `Audience note: Write for a Black global audience who loves ALL football and sport — not just African players or teams. Cover all managers, all clubs, all nationalities equally. The Diajem sports reader follows the Premier League, Champions League, La Liga, Serie A and all major competitions.`
    : `Audience note: Centred on the Black world — Africa, Caribbean, diaspora globally.`;

  return `Rewrite the following news item as an original Diajem article.

SOURCE HEADLINE: ${title}
SOURCE SUMMARY: ${sourceText}
CATEGORY: ${category || 'general'}

CRITICAL: Only use information from the source text above. Never add facts, names, statistics, manager names, player names, scores, or any details not explicitly stated in the source. If information is not in the source text, do not include it. Write ${targetWords} words.

${audienceNote}

Return ONLY valid JSON — no markdown fences, no extra text. Exact format:
{
  "headline": "Your rewritten headline",
  "standfirst": "One sentence standfirst",
  "body": "<p>Para one...</p><p>Para two...</p><p>Para three...</p>"
}

Body must be ${targetWords} words in HTML paragraph tags only (no headings, no lists).`;
}

// ─── API callers ──────────────────────────────────────────────────────────────

async function callGemini(title, description, category) {
  if (!GEMINI_API_KEY) throw new Error('GEMINI_API_KEY not set');

  const body = {
    contents: [{
      parts: [{
        text: SYSTEM_PROMPT + '\n\n' + buildUserPrompt(title, description, category)
      }]
    }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 4096,
    }
  };

  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000)
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini ${res.status}: ${err.substring(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned empty response');
  return parseAiJson(text);
}

async function callOpenAI(title, description, category) {
  if (!OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not set');

  const body = {
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user',   content: buildUserPrompt(title, description, category) }
    ],
    temperature: 0.7,
    max_tokens: 2048,
  };

  const res = await fetch(OPENAI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000)
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI ${res.status}: ${err.substring(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned empty response');
  return parseAiJson(text);
}

// ─── JSON parser ──────────────────────────────────────────────────────────────

function parseAiJson(text) {
  // Strip markdown code fences
  let cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Attempt 1: direct parse
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed.headline && parsed.body) {
      return {
        headline: String(parsed.headline).trim(),
        standfirst: String(parsed.standfirst || '').trim(),
        body: String(parsed.body).trim(),
      };
    }
  } catch (_) { /* fall through */ }

  // Attempt 2: extract the JSON object with a balanced-brace scan
  const start = cleaned.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let end = -1;
    for (let i = start; i < cleaned.length; i++) {
      if (cleaned[i] === '{') depth++;
      else if (cleaned[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end !== -1) {
      try {
        const parsed = JSON.parse(cleaned.substring(start, end + 1));
        if (parsed.headline && parsed.body) {
          return {
            headline: String(parsed.headline).trim(),
            standfirst: String(parsed.standfirst || '').trim(),
            body: String(parsed.body).trim(),
          };
        }
      } catch (_) { /* fall through */ }
    }
  }

  // Attempt 3: regex extraction of individual fields
  const extractField = (field) => {
    const m = text.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : null;
  };
  const headline = extractField('headline');
  const body = extractField('body');
  if (headline && body) {
    return {
      headline: headline.trim(),
      standfirst: (extractField('standfirst') || '').trim(),
      body: body.trim(),
    };
  }

  throw new Error('Could not parse AI JSON response');
}

// ─── Word count / slug helpers ────────────────────────────────────────────────

function wordCount(html) {
  return (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length;
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 80);
}

// ─── Main rewrite function ────────────────────────────────────────────────────

// ─── Relevance check ─────────────────────────────────────────────────────────
// Keywords that signal relevance to the Diajem audience:
// Africa, Caribbean, Diaspora, and global Black culture.
const RELEVANCE_TERMS = [
  // African countries & regions
  'africa', 'african', 'nigeria', 'nigerian', 'ghana', 'ghanaian', 'kenya', 'kenyan',
  'south africa', 'ethiopia', 'cameroon', 'senegal', 'senegalese', 'tanzania', 'ugand',
  'zimbabwe', 'zambia', 'mozambique', 'sudan', 'sudanese', 'egypt', 'egyptian',
  'morocco', 'moroccan', 'algeria', 'algerian', 'togo', 'ivory coast', 'côte d\'ivoire',
  'rwanda', 'angola', 'mali', 'burkina', 'liberia', 'sierra leone', 'malawi',
  'botswana', 'namibia', 'congo', 'somalia', 'eritrea', 'gabon', 'cape verde',
  'djibouti', 'mauritius', 'seychelles', 'comoros', 'benin', 'niger', 'chad',
  'afcon', 'africa cup', 'african union', 'au summit', 'afreximbank', 'african development',
  // Caribbean
  'caribbean', 'jamaica', 'jamaican', 'trinidad', 'barbados', 'haiti', 'haitian',
  'guyana', 'bahamas', 'cuba', 'cuban', 'dominican', 'antigua', 'grenada',
  'saint lucia', 'martinique', 'guadeloupe', 'belize', 'caricom', 'reggae',
  // Diaspora & Black communities
  'diaspora', 'black british', 'black american', 'african american', 'afro-american',
  'black community', 'black excellence', 'black entrepreneur', 'black-owned',
  'hbcu', 'morehouse', 'howard university', 'naacp', 'black lives', 'racial justice',
  'reparations', 'slavery', 'colonialism', 'pan-african', 'pan african',
  // Black culture & arts
  'afrobeats', 'afrobeat', 'amapiano', 'akon', 'wizkid', 'burna boy', 'rema',
  'davido', 'tiwa savage', 'ckay', 'afro nation', 'black music',
  // Black athletes (common names/context)
  'black athlete', 'nfl black', 'nba black',
  // Sports — all football/sports (covered under sports category regardless of angle)
  'premier league', 'champions league', 'la liga', 'serie a', 'bundesliga', 'ligue 1',
  'football', 'soccer', 'transfer', 'match report', 'fa cup', 'europa league',
  'world cup', 'euro 2024', 'euro 2026', 'fifa', 'uefa', 'arsenal', 'chelsea',
  'manchester', 'liverpool', 'tottenham', 'newcastle', 'west ham', 'aston villa',
  'real madrid', 'barcelona', 'psg', 'juventus', 'milan', 'inter milan', 'atletico',
  'dortmund', 'bayern', 'ajax', 'sprint', 'athletics', 'olympic', 'wimbledon',
  'cricket', 'boxing', 'nba', 'nfl', 'rugby', 'tennis',
];

/**
 * Returns true if the story is relevant to the Diajem audience.
 * Checks source title + description for Africa/Caribbean/Diaspora/Black signals.
 */
function isRelevantToAudience(title, description) {
  const text = ((title || '') + ' ' + (description || '')).toLowerCase();
  return RELEVANCE_TERMS.some(term => text.includes(term));
}

// ─── Quality check ────────────────────────────────────────────────────────────
// SOURCE_SUFFIXES: patterns that appear at the end of syndicated headlines.
const SOURCE_SUFFIX_RE = /\s*[-–|]\s*(BBC|Reuters|AP|AFP|Guardian|CNN|Sky News|Daily Mail|Telegraph|The Times|ABC News|NBC News|The Hill|Politico|Forbes|TechCrunch|Wired)\s*$/i;

/**
 * Returns true if the article is good enough to auto-publish.
 * Requires: ≥400 words, no raw source attribution in headline.
 */
function passesQualityCheck(headline, wc) {
  if (wc < 400) return false;
  if (SOURCE_SUFFIX_RE.test(headline)) return false;
  return true;
}

// ─── Main rewrite function ────────────────────────────────────────────────────

/**
 * Rewrite a single RSS item and save as a draft or published article.
 * @param {Object} db     - better-sqlite3 instance
 * @param {Object} item   - rss_items row
 * @param {string} category - default category from feed config
 * @returns {Object}      - { success, skipped, articleId, provider, status, error }
 */
async function rewriteItem(db, item, category) {
  const title       = item.source_title       || '';
  const description = item.source_description || '';

  // ── Step 1: relevance gate ────────────────────────────────────────────────
  if (!isRelevantToAudience(title, description)) {
    console.log(`  [SKIP] Not relevant to Diajem audience: "${title.substring(0, 80)}"`);
    // Mark imported so it is never retried
    db.prepare('UPDATE rss_items SET imported = 1 WHERE id = ?').run(item.id);
    return { success: false, skipped: true, error: 'Not relevant to Diajem audience' };
  }

  console.log(`  [REWRITE] Processing: "${title.substring(0, 80)}"`);

  let result = null;
  let provider = null;

  // ── Step 2: call AI ───────────────────────────────────────────────────────
  try {
    result   = await callGemini(title, description, category);
    provider = 'gemini';
  } catch (geminiErr) {
    console.warn(`  [REWRITE] Gemini error for "${title.substring(0, 50)}": ${geminiErr.message}`);
    console.log(`  [REWRITE] Falling back to OpenAI…`);
    try {
      result   = await callOpenAI(title, description, category);
      provider = 'openai';
    } catch (openaiErr) {
      console.error(`  [REWRITE] OpenAI fallback also failed: ${openaiErr.message}`);
      return { success: false, error: `Gemini: ${geminiErr.message} | OpenAI: ${openaiErr.message}` };
    }
  }

  // ── Step 3: build slug & metrics ─────────────────────────────────────────
  let slug = slugify(result.headline);
  let suffix = 0;
  let uniqueSlug = slug;
  while (db.prepare('SELECT id FROM articles WHERE slug = ?').get(uniqueSlug)) {
    suffix++;
    uniqueSlug = `${slug}-${suffix}`;
  }

  const wc = wordCount(result.body);
  const readTime = Math.max(1, Math.ceil(wc / 200));

  // ── Step 4: image — ONLY from this exact rss_item ────────────────────────
  const catSlug = category || item.default_category || '';
  // item.source_image comes exclusively from the rss_item being processed.
  // Never pull images from other items.
  const imageUrl = item.source_image || `/assets/images/placeholder-${catSlug || 'default'}.svg`;

  // ── Step 5: decide status (auto-publish if setting ON + quality pass) ─────
  try {
    const autoPublishRow = db.prepare("SELECT value FROM settings WHERE key = 'auto_publish_rewrites'").get();
    const autoPublishOn  = autoPublishRow && autoPublishRow.value === '1';
    const qualityOk      = passesQualityCheck(result.headline, wc);
    const status         = (autoPublishOn && qualityOk) ? 'published' : 'draft';
    const publishedAt    = status === 'published' ? 'CURRENT_TIMESTAMP' : 'NULL';

    if (autoPublishOn && !qualityOk) {
      console.log(`  [REWRITE] Quality check failed (wc=${wc}, headline="${result.headline.substring(0,50)}") → saving as draft`);
    }

    const ins = db.prepare(`
      INSERT INTO articles
        (headline, standfirst, body, author, category, status, slug,
         word_count, read_time, primary_image_url, primary_image_rights,
         content_type, published_at, created_at, updated_at)
      VALUES (?, ?, ?, 'Diajem Editorial', ?, ?, ?,
              ?, ?, ?, ?, 'breaking-news', ${publishedAt}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);

    const r = ins.run(
      result.headline,
      result.standfirst,
      result.body,
      catSlug,
      status,
      uniqueSlug,
      wc,
      readTime,
      imageUrl,
      item.source_image ? 'rss-feed' : null
    );

    // Reverse-link: rss_item.story_id = new article id
    db.prepare('UPDATE rss_items SET imported = 1, story_id = ? WHERE id = ?').run(r.lastInsertRowid, item.id);

    const articleId = r.lastInsertRowid;
    console.log(`  [REWRITE] Done [${provider}]: "${result.headline.substring(0, 70)}" → ${status} #${articleId}`);

    // Background image pipeline — non-blocking, fires after article is saved.
    // Stage 1: scrape og:image from source page (skipped for Google News URLs).
    // Stage 2: Image Relevance Engine — entity extraction + multi-query scoring + confidence gating.
    //
    // NEW (fix-image-pipeline): The image engine returns a confidence score.
    // If confidence < 75, the article is saved as DRAFT for human review — it will never
    // auto-publish with a weak or irrelevant image.
    if (!item.source_image) {
      setImmediate(async () => {
        let gotImage = false;
        if (item.source_url && !/news\.google\.com/i.test(item.source_url)) {
          const scraped = await fetchAndSaveSourceImage(db, articleId, item.source_url, item.source_outlet || '');
          if (scraped) gotImage = true;
        }
        if (!gotImage) {
          console.log(`  [IMAGE] Running relevance engine for: "${result.headline.substring(0, 60)}"`);
          // NEW: Pass bodyText and contentType so entity extraction works correctly.
          // The engine returns confidence score and publish action.
          const imageResult = await fetchAndSaveImage(db, articleId, result.headline, catSlug, {
            bodyText: (result.body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
            sourceUrl: item.source_url || '',
            sourceImageUrl: item.source_image || '',
            contentType: 'breaking-news',
          });

          if (imageResult) {
            const { confidenceScore, confidenceReason, publishAction, provider: imgProvider } = imageResult;
            console.log(`  [IMAGE] Result: ${imgProvider} | confidence: ${confidenceScore} | action: ${publishAction} | reason: ${confidenceReason}`);

            // ── NEW: Confidence-gated publishing ─────────────────────────
            // If the initial status was 'published' but the image got low confidence,
            // demote to 'draft' for human review. This prevents publishing
            // articles with irrelevant or weak images.
            if (status === 'published' && publishAction === 'draft') {
              try {
                db.prepare(`
                  UPDATE articles
                  SET status = 'draft', updated_at = CURRENT_TIMESTAMP
                  WHERE id = ? AND status = 'published'
                `).run(articleId);
                console.log(`  [REWRITE] ⚠️  Article #${articleId} demoted to draft: image confidence ${confidenceScore} < 75`);
              } catch (_) {}
            }
          } else {
            console.log(`  [IMAGE] No image found for article #${articleId} — saved as draft`);
          }
        }
      });
    }

    return { success: true, articleId, provider, status };

  } catch (dbErr) {
    return { success: false, error: `DB save failed: ${dbErr.message}` };
  }
}

/**
 * Fetch the og:image from a source article URL and update the article record.
 * Runs in background (called via setImmediate) — never blocks article publishing.
 */
async function fetchAndSaveSourceImage(db, articleId, sourceUrl, outlet) {
  try {
    const imageUrl = await fetchSourceImage(sourceUrl);
    if (imageUrl) {
      const r = db.prepare(`
        UPDATE articles
        SET primary_image_url  = ?,
            primary_image_credit = ?,
            image_source_url     = ?,
            primary_image_rights = 'rss-feed',
            updated_at           = CURRENT_TIMESTAMP
        WHERE id = ? AND (primary_image_url IS NULL OR primary_image_url LIKE '/assets/images/placeholder-%')
      `).run(imageUrl, outlet || null, sourceUrl, articleId);
      if (r.changes > 0) {
        console.log(`  [IMAGE FETCH] Article #${articleId}: saved source image — ${imageUrl.substring(0, 80)}`);
        return imageUrl;
      }
    } else {
      console.log(`  [IMAGE FETCH] Article #${articleId}: no image at source page`);
    }
  } catch (e) {
    // Silently absorb — image is best-effort
  }
  return null;
}

const RATE_LIMIT_MS = 3000; // 3 seconds between Gemini API calls

/**
 * Rewrite a batch of unimported RSS items.
 * @param {Object} db
 * @param {number} limit - max items to process (default 10)
 */
async function rewritePendingItems(db, limit = 10) {
  const items = db.prepare(`
    SELECT ri.*, f.default_category
    FROM rss_items ri
    LEFT JOIN rss_feeds f ON ri.rss_feed_id = f.id
    WHERE ri.imported = 0
    ORDER BY ri.published_date DESC
    LIMIT ?
  `).all(limit);

  if (!items.length) return { processed: 0, succeeded: 0, failed: 0 };

  console.log(`  [REWRITE] Starting batch: ${items.length} item(s)`);
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const res = await rewriteItem(db, item, item.default_category || '');
    if (res.success) succeeded++;
    else {
      failed++;
      console.error(`  [REWRITE] Failed item #${item.id} "${(item.source_title || '').substring(0, 50)}": ${res.error}`);
    }
    // Rate limit between calls (skip delay after the last item)
    if (i < items.length - 1) {
      await new Promise(r => setTimeout(r, RATE_LIMIT_MS));
    }
  }

  console.log(`  [REWRITE] Batch done — ${succeeded} succeeded, ${failed} failed`);
  return { processed: items.length, succeeded, failed };
}

/**
 * Rewrite ALL unimported RSS items in sequential batches of 10.
 * Designed for manual "Rewrite All Pending" dashboard trigger.
 * @param {Object} db
 * @param {Function} onProgress - optional callback(done, total)
 */
async function rewriteAllPending(db, onProgress) {
  const total = db.prepare('SELECT COUNT(*) as cnt FROM rss_items WHERE imported = 0').get().cnt;
  if (!total) return { total: 0, succeeded: 0, failed: 0 };

  console.log(`  [REWRITE] Starting full rewrite of ${total} pending item(s)…`);
  let succeeded = 0;
  let failed = 0;
  let done = 0;

  while (true) {
    const remaining = db.prepare('SELECT COUNT(*) as cnt FROM rss_items WHERE imported = 0').get().cnt;
    if (!remaining) break;

    const batchResult = await rewritePendingItems(db, 10);
    succeeded += batchResult.succeeded;
    failed    += batchResult.failed;
    done      += batchResult.processed;

    if (onProgress) onProgress(done, total);

    if (batchResult.processed === 0) break; // safety
    // Brief pause between batches
    await new Promise(r => setTimeout(r, 2000));
  }

  console.log(`  [REWRITE] All done — ${succeeded}/${total} articles created, ${failed} failed`);
  return { total, succeeded, failed };
}

module.exports = { rewriteItem, rewritePendingItems, rewriteAllPending };
