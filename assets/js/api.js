/**
 * Diajem Global Black News — Public Site API Helper
 */

const API = {
  async get(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },

  async getArticles(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.get(`/api/articles${qs ? '?' + qs : ''}`);
  },

  async getFeatured(limit = 4) {
    return this.get(`/api/articles/featured?limit=${limit}`);
  },

  async getLatest(limit = 10) {
    return this.get(`/api/articles/latest?limit=${limit}`);
  },

  async getByCategory(per = 4) {
    return this.get(`/api/articles/by-category?per=${per}`);
  },

  async getArticle(slug) {
    return this.get(`/api/articles/${slug}`);
  },

  async search(q, page = 1) {
    return this.get(`/api/search?q=${encodeURIComponent(q)}&page=${page}`);
  },

  async getCategories() {
    return this.get('/api/categories');
  },

  async getSettings() {
    return this.get('/api/settings');
  },

  async getTrending(limit = 5) {
    return this.get(`/api/articles/trending?limit=${limit}`);
  },

  async getYouTubeFeed(channel = 'news') {
    return this.get(`/api/youtube-feed?channel=${channel}`);
  },

  async getAdSlots() {
    return this.get('/api/ad-slots');
  },

  async getBanner(location) {
    return this.get(`/api/banners/${location}`);
  }
};

/* ─── Helpers ──────────────────────────────────────── */

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = (Date.now() - new Date(dateStr)) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(dateStr);
}

function catLabel(slug) {
  const map = {
    'africa': 'Africa', 'caribbean': 'Caribbean', 'diaspora': 'Diaspora',
    'sports': 'Sports', 'culture': 'Culture', 'ai-technology': 'AI & Technology',
    'finance': 'Finance', 'travel': 'Travel', 'health-wellbeing': 'Health & Wellbeing',
    'diajem-tv': 'Diajem TV', 'podcast': 'Podcast'
  };
  return map[slug] || slug;
}

function catColor(slug) {
  const map = {
    'africa': '#2D7D46', 'caribbean': '#1E6FA8', 'diaspora': '#7B3FB5',
    'sports': '#CC2936', 'culture': '#D4680C', 'ai-technology': '#0F6B7A',
    'finance': '#1A5C3A', 'travel': '#2855A0', 'health-wellbeing': '#6B2D8B',
    'diajem-tv': '#8B1A1A', 'podcast': '#4A1A6B'
  };
  return map[slug] || '#0a0a0a';
}

/* ─── Article Card Templates ───────────────────────── */

/**
 * Returns true if the image URL is one of our SVG category placeholders
 * (or completely absent). In that case cards use a clean coloured bg instead.
 */
function isPlaceholderImage(url) {
  if (!url) return true;
  return url.includes('/assets/images/placeholder-');
}

/**
 * A clean dark category-coloured background with just the category label.
 * No watermark, no SVG artefacts — used on homepage/category cards.
 */
function renderCatBg(category) {
  const bg    = catColor(category);
  const label = catLabel(category);
  return `<div class="article-card__image--cat-bg" style="background:${bg};width:100%;height:100%;display:flex;align-items:center;justify-content:center"><span style="color:rgba(255,255,255,0.55);font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.12em">${label}</span></div>`;
}

/**
 * Global fallback called by onerror on card images.
 * Using a named function avoids embedding HTML (with double-quotes) inside
 * an HTML attribute (also double-quoted), which breaks the parser.
 */
function _cardImgErr(img, category) {
  const parent = img.parentElement;
  if (!parent) return;
  parent.style.background = catColor(category);
  parent.innerHTML = renderCatBg(category);
}

function renderArticleCard(article, variant = 'default') {
  const date = timeAgo(article.published_at);
  const hasRealImage = !isPlaceholderImage(article.primary_image_url);
  const cat = article.category || 'default';
  const imgUrl = article.primary_image_url || '';

  if (variant === 'hero') {
    // Hero: use background-image on the image div so the CSS ::after gradient
    // overlay (defined in main.css) sits correctly on top of it.
    const imgDivStyle = hasRealImage
      ? `background-image:url('${imgUrl}');background-size:cover;background-position:center top`
      : `background:${catColor(cat)}`;
    return `
      <a href="/article?slug=${article.slug}" class="article-card article-card--hero">
        <div class="article-card__image" style="${imgDivStyle}"></div>
        <div class="article-card__body">
          <div class="article-card__meta">
            <span class="cat-badge" data-cat="${cat}">${catLabel(cat)}</span>
          </div>
          <h2 class="article-card__headline">${article.headline}</h2>
          ${article.standfirst ? `<p class="article-card__standfirst">${article.standfirst}</p>` : ''}
          <div class="article-card__footer">
            <span class="article-card__date">${date}</span>
            ${article.read_time ? `<span class="article-card__read-time">${article.read_time} min read</span>` : ''}
          </div>
        </div>
      </a>`;
  }

  // For list and default variants, use <img> with a clean onerror function call.
  const imgTag = hasRealImage
    ? `<img src="${imgUrl}" alt="${(article.primary_image_alt || article.headline || '').replace(/"/g, '&quot;')}" loading="lazy" onerror="_cardImgErr(this,'${cat}')">`
    : renderCatBg(cat);

  if (variant === 'list') {
    return `
      <a href="/article?slug=${article.slug}" class="article-card article-card--list">
        <div class="article-card__image">${imgTag}</div>
        <div class="article-card__body">
          <div class="article-card__meta">
            <span class="cat-badge" data-cat="${cat}">${catLabel(cat)}</span>
          </div>
          <h3 class="article-card__headline">${article.headline}</h3>
          <div class="article-card__footer">
            <span class="article-card__date">${date}</span>
          </div>
        </div>
      </a>`;
  }

  return `
    <a href="/article?slug=${article.slug}" class="article-card">
      <div class="article-card__image">${imgTag}</div>
      <div class="article-card__body">
        <div class="article-card__meta">
          <span class="cat-badge" data-cat="${cat}">${catLabel(cat)}</span>
        </div>
        <h3 class="article-card__headline">${article.headline}</h3>
        ${article.standfirst ? `<p class="article-card__standfirst">${article.standfirst}</p>` : ''}
        <div class="article-card__footer">
          <span class="article-card__date">${date}</span>
          ${article.read_time ? `<span class="article-card__read-time">${article.read_time} min read</span>` : ''}
        </div>
      </div>
    </a>`;
}

function renderSkeletonCards(n = 4, variant = 'card') {
  return Array.from({ length: n }).map(() => `
    <div class="article-card" style="pointer-events:none">
      <div class="article-card__image loading-shimmer skeleton-card" style="aspect-ratio:16/9"></div>
      <div class="article-card__body" style="gap:0.5rem">
        <div class="loading-shimmer skeleton-text short"></div>
        <div class="loading-shimmer skeleton-text medium" style="height:1.2em"></div>
        <div class="loading-shimmer skeleton-text"></div>
        <div class="loading-shimmer skeleton-text short"></div>
      </div>
    </div>`).join('');
}

function renderPagination(pagination, onPage) {
  const { page, pages } = pagination;
  if (pages <= 1) return '';

  let html = '<div class="pagination">';
  if (page > 1) html += `<a href="#" data-page="${page - 1}">‹</a>`;

  const range = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || (i >= page - 2 && i <= page + 2)) range.push(i);
    else if (range[range.length - 1] !== '...') range.push('...');
  }

  for (const p of range) {
    if (p === '...') html += `<span class="dots">…</span>`;
    else if (p === page) html += `<span class="active">${p}</span>`;
    else html += `<a href="#" data-page="${p}">${p}</a>`;
  }

  if (page < pages) html += `<a href="#" data-page="${page + 1}">›</a>`;
  html += '</div>';
  return html;
}

/* ─── Site Header & Footer Templates ─────────────────── */

const CATEGORIES = [
  { slug: 'africa', name: 'Africa' },
  { slug: 'caribbean', name: 'Caribbean' },
  { slug: 'diaspora', name: 'Diaspora' },
  { slug: 'sports', name: 'Sports' },
  { slug: 'culture', name: 'Culture' },
  { slug: 'ai-technology', name: 'AI & Tech' },
  { slug: 'finance', name: 'Finance' },
  { slug: 'travel', name: 'Travel' },
  { slug: 'health-wellbeing', name: 'Health' },
  { slug: 'diajem-tv', name: 'Diajem TV', href: '/diajem-tv' },
];

function renderHeader(activeCategory = '') {
  const homeActive = activeCategory === '' || activeCategory === 'home';
  const navLinks =
    `<a href="/" class="${homeActive ? 'active' : ''}">Home</a>` +
    CATEGORIES.map(c =>
      `<a href="${c.href || '/category/' + c.slug}" data-cat="${c.slug}" class="${activeCategory === c.slug ? 'active' : ''}">${c.name}</a>`
    ).join('');

  return `
    <div class="breaking-ticker">
      <div class="breaking-ticker__label">Breaking</div>
      <div class="breaking-ticker__track">
        <div class="breaking-ticker__items" id="ticker-items">
          <span class="breaking-ticker__item">Loading latest headlines…</span>
        </div>
      </div>
    </div>
    <header class="site-header">
      <div class="site-header__inner">
        <a href="/" class="site-logo"><img src="/assets/images/diajem-logo.png" alt="Diajem Global Black News" height="45" style="height:45px;width:auto;display:block"></a>
        <nav class="site-nav" id="site-nav">${navLinks}</nav>
        <div class="header-search">
          <input type="text" id="header-search-input" placeholder="Search..." aria-label="Search">
          <button id="header-search-btn">Go</button>
        </div>
        <button class="nav-toggle" id="nav-toggle" aria-label="Toggle menu">
          <span></span><span></span><span></span>
        </button>
      </div>
    </header>
    <nav class="cat-nav" aria-label="Categories">
      <div class="cat-nav__inner">
        <a href="/" class="${homeActive ? 'active' : ''}">Home</a>
        ${CATEGORIES.map(c =>
          `<a href="${c.href || '/category/' + c.slug}" data-cat="${c.slug}" class="${activeCategory === c.slug ? 'active' : ''}">${c.name}</a>`
        ).join('')}
      </div>
    </nav>`;
}

function renderFooter(settings = {}) {
  const social = settings.social || {};
  const site = settings.site || {};
  return `
    <footer class="site-footer">
      <div class="site-footer__top">
        <div class="footer-brand">
          <div class="logo"><img src="/assets/images/diajem-logo.png" alt="Diajem Global Black News" height="36" style="height:36px;width:auto;display:block"></div>
          <p class="tagline">${site.tagline || 'History That Shakes The Black World'}</p>
          <p>${site.description || 'Connecting Africa, the Caribbean, and the Diaspora in one editorial ecosystem.'}</p>
          <div class="footer-social">
            ${social.youtube ? `<a href="${social.youtube}" target="_blank" rel="noopener" title="YouTube">▶</a>` : ''}
            ${social.instagram ? `<a href="${social.instagram}" target="_blank" rel="noopener" title="Instagram">📸</a>` : ''}
            ${social.twitter ? `<a href="${social.twitter}" target="_blank" rel="noopener" title="X / Twitter">𝕏</a>` : ''}
            ${social.facebook ? `<a href="${social.facebook}" target="_blank" rel="noopener" title="Facebook">f</a>` : ''}
            ${social.tiktok ? `<a href="${social.tiktok}" target="_blank" rel="noopener" title="TikTok">♪</a>` : ''}
          </div>
        </div>
        <div class="footer-col">
          <h4>Sections</h4>
          <ul>
            <li><a href="/category/africa">Africa</a></li>
            <li><a href="/category/caribbean">Caribbean</a></li>
            <li><a href="/category/diaspora">Diaspora</a></li>
            <li><a href="/category/sports">Sports</a></li>
            <li><a href="/category/culture">Culture</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>More</h4>
          <ul>
            <li><a href="/category/ai-technology">AI & Technology</a></li>
            <li><a href="/category/finance">Finance</a></li>
            <li><a href="/category/travel">Travel</a></li>
            <li><a href="/category/health-wellbeing">Health & Wellbeing</a></li>
            <li><a href="/category/diajem-tv">Diajem TV</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Company</h4>
          <ul>
            <li><a href="/about">About Us</a></li>
            <li><a href="/about#contact">Contact</a></li>
            <li><a href="/about#advertise">Advertise</a></li>
            <li><a href="/about#editorial">Editorial Policy</a></li>
            <li><a href="/dashboard">Editorial Dashboard</a></li>
          </ul>
        </div>
      </div>
      <div class="site-footer__bottom">
        <span>© ${new Date().getFullYear()} Diajem Global Black News. All rights reserved.</span>
        <div style="display:flex;gap:1rem">
          <a href="/about#privacy">Privacy Policy</a>
          <a href="/about#terms">Terms of Use</a>
        </div>
      </div>
    </footer>`;
}

/* ─── Header JS Wiring ──────────────────────────────── */

async function initHeader() {
  // Mobile nav toggle
  const toggle = document.getElementById('nav-toggle');
  const nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => nav.classList.toggle('open'));
  }

  // Search
  const searchInput = document.getElementById('header-search-input');
  const searchBtn = document.getElementById('header-search-btn');
  function doSearch() {
    const q = searchInput?.value.trim();
    if (q) window.location.href = `/search?q=${encodeURIComponent(q)}`;
  }
  searchBtn?.addEventListener('click', doSearch);
  searchInput?.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });

  // Ticker — load latest headlines
  try {
    const data = await API.getLatest(8);
    const trackEl = document.getElementById('ticker-items');
    if (trackEl && data.length) {
      const items = data.map(a => `<span class="breaking-ticker__item">${a.headline}</span>`).join('');
      // Duplicate for seamless loop
      trackEl.innerHTML = items + items;
    }
  } catch (e) { /* silent fail */ }
}

/* ─── Auto-init ─────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', initHeader);
