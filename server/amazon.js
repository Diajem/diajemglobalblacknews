/**
 * Diajem News — Amazon Product Advertising API Integration
 * Routes visitors to correct marketplace and tracking ID by country.
 */

const ProductAdvertisingAPIv1 = require('paapi5-nodejs-sdk');

// ─── Marketplace configuration ──────────────────────────────────────────────

const MARKETPLACES = {
  UK: {
    host:       'webservices.amazon.co.uk',
    region:     'eu-west-1',
    trackingId: process.env.AMAZON_TRACKING_ID_UK || 'diajemglobal-21',
    domain:     'amazon.co.uk',
  },
  US: {
    host:       'webservices.amazon.com',
    region:     'us-east-1',
    trackingId: process.env.AMAZON_TRACKING_ID_US || 'diajemgroup-20',
    domain:     'amazon.com',
  },
  ES: {
    host:       'webservices.amazon.es',
    region:     'eu-west-1',
    trackingId: process.env.AMAZON_TRACKING_ID_ES || 'diajemgroup00-21',
    domain:     'amazon.es',
  },
  DE: {
    host:       'webservices.amazon.de',
    region:     'eu-west-1',
    trackingId: process.env.AMAZON_TRACKING_ID_DE || 'diajemgroup0c-21',
    domain:     'amazon.de',
  },
  FR: {
    host:       'webservices.amazon.fr',
    region:     'eu-west-1',
    trackingId: process.env.AMAZON_TRACKING_ID_FR || 'diajemgroup0a-21',
    domain:     'amazon.fr',
  },
  IT: {
    host:       'webservices.amazon.it',
    region:     'eu-west-1',
    trackingId: process.env.AMAZON_TRACKING_ID_IT || 'diajemgroup04-21',
    domain:     'amazon.it',
  },
};

// ─── Country → marketplace mapping ─────────────────────────────────────────

const COUNTRY_TO_MARKET = {
  GB: 'UK', UK: 'UK',
  US: 'US',
  ES: 'ES',
  DE: 'DE',
  AT: 'DE', CH: 'DE',
  FR: 'FR',
  IT: 'IT',
};

// ─── Category keyword mapping ───────────────────────────────────────────────

const CATEGORY_KEYWORDS = {
  'africa':         'africa history books politics culture',
  'caribbean':      'caribbean culture travel books history',
  'diaspora':       'black british books diaspora culture identity',
  'sports':         'football boots african sports equipment',
  'culture':        'afrobeats music albums black culture arts',
  'ai & technology':'technology books artificial intelligence future',
  'technology':     'technology books artificial intelligence future',
  'finance':        'investment finance books africa wealth building',
  'travel':         'africa caribbean travel guide explorer',
  'health':         'health wellness nutrition books lifestyle',
  'default':        'africa books black culture history',
};

function keywordsForCategory(category) {
  if (!category) return CATEGORY_KEYWORDS.default;
  const key = category.toLowerCase().trim();
  return CATEGORY_KEYWORDS[key] || CATEGORY_KEYWORDS.default;
}

// ─── Country detection ──────────────────────────────────────────────────────

/**
 * Detect visitor's 2-letter country code from request.
 * Checks CF-IPCountry header (Cloudflare), then X-Country header,
 * then falls back to Accept-Language heuristic.
 */
function detectCountry(req) {
  // Cloudflare or proxy-injected country header
  const cfCountry = req.headers['cf-ipcountry'];
  if (cfCountry && cfCountry !== 'XX') return cfCountry.toUpperCase();

  const xCountry = req.headers['x-country'];
  if (xCountry) return xCountry.toUpperCase();

  // Accept-Language fallback: en-GB → GB, de-DE → DE, etc.
  const lang = req.headers['accept-language'] || '';
  const m = lang.match(/[a-z]{2}-([A-Z]{2})/);
  if (m) return m[1].toUpperCase();

  return 'US'; // safe default
}

/**
 * Returns the marketplace config for a visitor request or explicit country code.
 */
function getMarketplace(reqOrCountry) {
  const code = (typeof reqOrCountry === 'string')
    ? reqOrCountry.toUpperCase()
    : detectCountry(reqOrCountry);

  const marketKey = COUNTRY_TO_MARKET[code] || 'US';
  return { marketKey, ...MARKETPLACES[marketKey] };
}

// ─── PA API client factory ──────────────────────────────────────────────────

function makeClient(marketplace) {
  const defaultClient = ProductAdvertisingAPIv1.ApiClient.instance;
  defaultClient.accessKey  = process.env.AMAZON_ACCESS_KEY;
  defaultClient.secretKey  = process.env.AMAZON_SECRET_KEY;
  defaultClient.host       = marketplace.host;
  defaultClient.region     = marketplace.region;
  return new ProductAdvertisingAPIv1.DefaultApi();
}

// ─── Simple search results cache (5 min TTL) ───────────────────────────────

const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

function cacheKey(keywords, marketKey) {
  return `${marketKey}:${keywords}`;
}

function fromCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL) { cache.delete(key); return null; }
  return entry.data;
}

function toCache(key, data) {
  cache.set(key, { ts: Date.now(), data });
}

// ─── Build affiliate link ───────────────────────────────────────────────────

function buildAffiliateLink(item, marketplace) {
  const asin = item.ASIN;
  if (!asin) return null;
  return `https://www.${marketplace.domain}/dp/${asin}?tag=${marketplace.trackingId}`;
}

// ─── Parse PA API response ──────────────────────────────────────────────────

function parseProducts(response, marketplace) {
  const results = [];
  const items = response?.SearchResult?.Items || [];

  for (const item of items.slice(0, 3)) {
    const title = item.ItemInfo?.Title?.DisplayValue || 'Unknown Product';
    const imageUrl = item.Images?.Primary?.Medium?.URL || null;

    let price = null;
    const listing = item.Offers?.Listings?.[0];
    if (listing?.Price?.DisplayAmount) {
      price = listing.Price.DisplayAmount;
    }

    const affiliateLink = buildAffiliateLink(item, marketplace);
    if (!affiliateLink) continue;

    results.push({ title, imageUrl, price, affiliateLink, asin: item.ASIN });
  }

  return results;
}

// ─── Main search function ───────────────────────────────────────────────────

/**
 * Search Amazon for products.
 * @param {string} keywords   - search terms
 * @param {string} marketKey  - 'UK' | 'US' | 'DE' | 'FR' | 'ES' | 'IT'
 * @returns {Promise<Array>}  - up to 3 product objects
 */
function searchProducts(keywords, marketKey = 'US') {
  const mk = MARKETPLACES[marketKey] || MARKETPLACES.US;
  const ck = cacheKey(keywords, marketKey);
  const cached = fromCache(ck);
  if (cached) return Promise.resolve(cached);

  const client = makeClient(mk);

  const request = new ProductAdvertisingAPIv1.SearchItemsRequest();
  request.PartnerTag     = mk.trackingId;
  request.PartnerType    = 'Associates';
  request.Keywords       = keywords;
  request.SearchIndex    = 'All';
  request.ItemCount      = 3;
  request.Resources      = [
    'ItemInfo.Title',
    'Images.Primary.Medium',
    'Offers.Listings.Price',
  ];

  return new Promise((resolve) => {
    client.searchItems(request, (error, data) => {
      if (error) {
        console.error(`[AMAZON] Search error (${marketKey}):`, error.message || error);
        resolve([]);
        return;
      }
      try {
        const products = parseProducts(data, mk);
        toCache(ck, products);
        resolve(products);
      } catch (e) {
        console.error('[AMAZON] Parse error:', e.message);
        resolve([]);
      }
    });
  });
}

// ─── Exports ────────────────────────────────────────────────────────────────

module.exports = {
  searchProducts,
  getMarketplace,
  detectCountry,
  keywordsForCategory,
  MARKETPLACES,
  CATEGORY_KEYWORDS,
};
