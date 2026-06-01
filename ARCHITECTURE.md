# Diajem Global Black News — Image Pipeline Architecture

This document maps the full article publishing pipeline, identifies image selection failure points, and explains the fix.

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                           FEED INGESTION                                        │
│  config/rss-feeds.json → rss/fetcher.js → database/rss_items table                │
│  Extracts: source_url, source_title, source_description, source_image            │
└──────────────┬──────────────────────────────────────────────────────────────────┘
               ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                        ARTICLE REWRITE                                           │
│  rss/ai-rewrite.js  →  Gemini / OpenAI  →  HTML article body                     │
│  Builds: headline, standfirst, body (400-900 words), slug                       │
└──────────────┬────────────────────────────────────────────────────────────────┘
               ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                       IMAGE SELECTION  ← MAIN PROBLEM                          │
│  Background: fetchSourceImage (og:image) + server/image-search.js                │
│  Issues:                                                                  │
│  1. fetchAndSaveImage() always succeeds (null = fail silently)                │
│  2. update-images.js only updates articles with SOURCE image (not AI rewrite)  │
│  3. No scoring, no confidence, no draft/hold logic                            │
│  4. No entity-aware query building                                           │
│  5. Wikipedia fallback: only 1st query tried (headline), fails for named news  │
│  6. No confidence-based publish gating                                        │
└──────────────┬────────────────────────────────────────────────────────────────┘
               ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                      POST PUBLISHING                                           │
│  articles table: primary_image_url, primary_image_credit,                     │
│                  primary_image_rights, image_source_url                       │
│  Status: auto-published if wc >= 400 + no source attribution in headline      │
└──────────────┬────────────────────────────────────────────────────────────────┘
               ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                   FRONTEND RENDERING                                            │
│  assets/js/api.js: renderArticleCard(), isPlaceholderImage()                  │
│  public/article.html: featured image display                                   │
│  Fallback: coloured category background if placeholder detected                │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## Key Files

### Feed Ingestion
| File | Role |
|------|------|
| `config/rss-feeds.json` | Feed definitions (url, category, outlet) |
| `rss/fetcher.js` | Parses RSS, extracts image from media:content/enclosure/og:image |
| `rss/image-fetch.js` | Scrapes og:image from source article page |

### Article Rewrite
| File | Role |
|------|------|
| `rss/ai-rewrite.js` | **Main rewrite engine**: Gemini → article → DB insert → background image pipeline |

### Image Selection  ← **THE PROBLEM ZONE**
| File | Role | Issues |
|------|------|--------|
| `rss/image-fetch.js` | Scrapes og:image from source URL | Works correctly |
| `rss/image-search-wikipedia.js` | Wikipedia image search by query | **Only uses headline; no entity extraction** |
| `rss/image-search.js` | Google CSE image search wrapper | Low relevance queries |
| **`server/image-search.js`** | **Central image pipeline**: Google CSE → Bing → Wikipedia | **No scoring, no entity extraction, no confidence, no draft gating** |
| `database/update-images.js` | Re-scrapes source images for existing articles | Only for articles WITH `source_url`, NOT AI-rewritten articles |
| `scripts/backfill-images.js` | Backfill script using existing pipeline | Uses same broken pipeline |

### Publishing / Post
| File | Role |
|------|------|
| `server/routes/dashboard-api.js` | Article CRUD, publish/unpublish, backfill trigger |
| `database/migrate.js` | Seeds 6 demo articles with Unsplash image URLs |

### Frontend
| File | Role |
|------|------|
| `assets/js/api.js` | `renderArticleCard()`, `isPlaceholderImage()`, `catColor()` |
| `public/article.html` | Featured image display with category fallback |
| `public/index.html` | Homepage cards with image/error handling |

---

## Root Cause Analysis

### Problem 1: No entity-aware query building
The image search uses raw headlines without extracting named entities:
```
Headline: "Victor Osimhen scores twice as Nigeria beat South Africa"
→ Bad query: "Victor Osimhen scores twice as Nigeria beat South Africa"
→ No intelligent entity extraction for targeted search
```

### Problem 2: Wikipedia search is fragile
- Only tries the full headline (limited by URL encoding)
- Single query attempt, no ranking
- Does not extract proper nouns from the headline

### Problem 3: No confidence scoring
- `server/image-search.js` `fetchAndSaveImage()` returns null on failure
- The calling code in `ai-rewrite.js` background handler ignores the null:
  ```js
  if (!gotImage) {
    await fetchAndSaveImage(db, articleId, result.headline, catSlug);
    // return value IGNORED — article publishes even if image search failed
  }
  ```
- No record of whether image was considered good or bad

### Problem 4: No draft/hold gating
Articles auto-publish even when the image is a placeholder:
- `ai-rewrite.js` only checks word count (≥400) and source attribution
- No check for image quality or confidence score

### Problem 5: Wrong scope in database scripts
- `database/update-images.js` rescrapes source URLs — but AI-rewritten articles don't have valid source URLs linking to Diajem articles
- The backfill only triggers when `ri.story_id = a.id` matches

### Problem 6: No AI-generated image policy enforcement
The codebase has no distinction between "real news" and "generic explainer" when deciding whether to use generated images.

---

## The Fix: Image Relevance Engine

The fix replaces the naive image-fetch pipeline with a deterministic scoring system:

### New Module: `server/image-relevance-engine.js`
- **Entity extraction** from article title + body text
- **Query generation** from ranked entities (most specific first)
- **Candidate scoring**: 0–100 based on metadata + entity matching
- **Confidence thresholds**:
  - 90–100: Strong match → auto-publish
  - 75–89: Acceptable match → publish
  - 50–74: Weak match → fallback image OR send to review
  - Below 50: No good image → save as draft
- **Audit logging**: every image decision is logged with score + reason
- **Category fallback images**: controlled, non-random, category-specific

### Key Behavioral Rules
1. **Named people/teams/countries** → specific query using extracted entities
2. **Real breaking news** → only real photos, never AI-generated
3. **Generated images** → only for evergreen/generic content
4. **Low confidence** → draft/review, never silent auto-publish
5. **Source image priority** → og:image from source URL before any search

### Files Changed
1. `server/image-relevance-engine.js` — NEW: core scoring engine
2. `server/image-search.js` — UPDATED: integrate scoring, add confidence to DB record
3. `rss/ai-rewrite.js` — UPDATED: use confidence-gated publishing
4. `assets/js/api.js` — UPDATED: expose `imageConfidenceScore` for display
5. `scripts/test-image-pipeline.js` — NEW: 23 test cases
6. `ARCHITECTURE.md` — this file

---

## Confidence Score Calculation

| Factor | Points | Condition |
|--------|--------|-----------|
| Source og:image available | +80–100 | Source article scraped |
| Exact named entity match | +85–100 | Image metadata matches extracted person/team/place |
| Composite entity query match | +80–95 | Wikipedia/Google result title contains 2+ entities |
| Country + topic match | +75–90 | e.g. "Nigeria football" |
| Category + topic match | +65–80 | Generic but contextually relevant |
| Strong Wikipedia page match | +70–85 | Wikipedia title substantially relevant |
| Category suffix only | +40–65 | Very generic fallback |
| Placeholder/failure/no-match | 0–49 | Never auto-publish |

---

## Testing Strategy

23 test cases across all 11 categories, covering:
- Named footballer with club and country
- Named political figure
- Country + sporting event
- Generic article (no named entities)
- Disasters/accidents (real photo required)
- Finance/business (explainable via generated image)
- Technology explainer
- Travel feature
- Each confirms correct confidence score and publish status
