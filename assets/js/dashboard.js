/**
 * Diajem Global Black News — Dashboard Utility Library
 */

/* ─── Auth ───────────────────────────────────────── */

const Auth = {
  user: null,

  async check() {
    try {
      const res = await fetch('/auth/me', { credentials: 'include' });
      if (!res.ok) throw new Error('Not authenticated');
      this.user = await res.json();
      return this.user;
    } catch {
      window.location.href = '/dashboard/login.html';
      return null;
    }
  },

  async logout() {
    await fetch('/auth/logout', { method: 'POST', credentials: 'include' });
    window.location.href = '/dashboard/login.html';
  }
};

/* ─── API ────────────────────────────────────────── */

const DashAPI = {
  async request(method, path, body = null) {
    const opts = {
      method,
      credentials: 'include',
      headers: {}
    };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  get:    (path)       => DashAPI.request('GET',    path),
  post:   (path, body) => DashAPI.request('POST',   path, body),
  put:    (path, body) => DashAPI.request('PUT',    path, body),
  delete: (path)       => DashAPI.request('DELETE', path),

  // Stats
  getStats: () => DashAPI.get('/api/dashboard/stats'),

  // Stories
  getStories: (params) => DashAPI.get('/api/dashboard/stories?' + new URLSearchParams(params)),
  getStory:   (id)     => DashAPI.get(`/api/dashboard/stories/${id}`),
  updateStory:(id, b)  => DashAPI.put(`/api/dashboard/stories/${id}`, b),
  deleteStory:(id)     => DashAPI.delete(`/api/dashboard/stories/${id}`),
  storyToArticle:(id, b) => DashAPI.post(`/api/dashboard/stories/${id}/to-article`, b),

  // Articles
  getArticles: (params) => DashAPI.get('/api/dashboard/articles?' + new URLSearchParams(params)),
  getArticle:  (id)     => DashAPI.get(`/api/dashboard/articles/${id}`),
  createArticle:(b)     => DashAPI.post('/api/dashboard/articles', b),
  updateArticle:(id, b) => DashAPI.put(`/api/dashboard/articles/${id}`, b),
  deleteArticle:(id)    => DashAPI.delete(`/api/dashboard/articles/${id}`),
  publishArticle:(id)   => DashAPI.post(`/api/dashboard/articles/${id}/publish`),
  unpublishArticle:(id) => DashAPI.post(`/api/dashboard/articles/${id}/unpublish`),

  // RSS Feeds
  getRssFeeds:  ()         => DashAPI.get('/api/dashboard/rss-feeds'),
  updateFeed:   (id, b)    => DashAPI.put(`/api/dashboard/rss-feeds/${id}`, b),
  fetchFeed:    (feedId)   => DashAPI.post(`/api/dashboard/rss-feeds/${feedId}/fetch`),
  fetchAllFeeds:()         => DashAPI.post('/api/dashboard/rss-feeds/fetch-all'),

  // RSS Inbox
  getInbox:     (params)   => DashAPI.get('/api/dashboard/rss-inbox?' + new URLSearchParams(params)),
  importItem:   (id)       => DashAPI.post(`/api/dashboard/rss-inbox/${id}/import`),
  dismissItem:  (id)       => DashAPI.delete(`/api/dashboard/rss-inbox/${id}`),

  // Scripts
  getScripts:   (params)   => DashAPI.get('/api/dashboard/scripts?' + new URLSearchParams(params)),
  getScript:    (id)       => DashAPI.get(`/api/dashboard/scripts/${id}`),
  createScript: (b)        => DashAPI.post('/api/dashboard/scripts', b),
  updateScript: (id, b)    => DashAPI.put(`/api/dashboard/scripts/${id}`, b),
  deleteScript: (id)       => DashAPI.delete(`/api/dashboard/scripts/${id}`),

  // Media
  getMedia:     (params)   => DashAPI.get('/api/dashboard/media?' + new URLSearchParams(params)),
  deleteMedia:  (id)       => DashAPI.delete(`/api/dashboard/media/${id}`),
  updateMedia:  (id, b)    => DashAPI.put(`/api/dashboard/media/${id}`, b),

  // Article → Script
  articleToScript: (id, body) => DashAPI.post(`/api/dashboard/articles/${id}/to-script`, body),

  // Settings
  getSettings:    ()      => DashAPI.get('/api/dashboard/settings'),
  saveSettings:   (b)     => DashAPI.put('/api/dashboard/settings', b),
  getRssFetchSummary: ()  => DashAPI.get('/api/dashboard/rss-fetch-summary'),
  setAutoPublish: (on)    => DashAPI.post('/api/dashboard/settings/auto-publish', { enabled: on }),
  rewritePending: ()      => DashAPI.post('/api/dashboard/rewrite-pending', {}),

  // Ad Slots
  getAdSlots:     ()      => DashAPI.get('/api/dashboard/ad-slots'),
  updateAdSlot:   (id, b) => DashAPI.put(`/api/dashboard/ad-slots/${id}`, b),

  // Affiliates
  getAffiliates:  ()      => DashAPI.get('/api/dashboard/affiliates'),
  updateAffiliate:(id, b) => DashAPI.put(`/api/dashboard/affiliates/${id}`, b),

  // Banners
  getBanners:     ()      => DashAPI.get('/api/dashboard/banners'),
  createBanner:   (b)     => DashAPI.post('/api/dashboard/banners', b),
  updateBanner:   (id, b) => DashAPI.put(`/api/dashboard/banners/${id}`, b),
  deleteBanner:   (id)    => DashAPI.delete(`/api/dashboard/banners/${id}`),
};

/* ─── Toast Notifications ────────────────────────── */

const Toast = {
  _container: null,

  _getContainer() {
    if (!this._container) {
      this._container = document.createElement('div');
      this._container.className = 'toast-container';
      document.body.appendChild(this._container);
    }
    return this._container;
  },

  show(message, type = 'info', duration = 3500) {
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    const icons = { success: '✓', error: '✕', info: 'ℹ' };
    el.innerHTML = `<span>${icons[type] || 'ℹ'}</span><span>${message}</span>`;
    this._getContainer().appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(10px)';
      el.style.transition = '0.25s ease';
      setTimeout(() => el.remove(), 300);
    }, duration);
  },

  success: (msg) => Toast.show(msg, 'success'),
  error:   (msg) => Toast.show(msg, 'error'),
  info:    (msg) => Toast.show(msg, 'info'),
};

/* ─── Confirm Dialog ─────────────────────────────── */

function confirm(message, onConfirm, options = {}) {
  const { title = 'Confirm', confirmLabel = 'Confirm', danger = false } = options;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal--sm">
      <div class="modal-header">
        <h3>${title}</h3>
        <button class="modal-close" aria-label="Close">✕</button>
      </div>
      <div class="modal-body"><p style="font-size:0.9rem">${message}</p></div>
      <div class="modal-footer">
        <button class="btn btn--outline" id="conf-cancel">Cancel</button>
        <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" id="conf-ok">${confirmLabel}</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('.modal-close').onclick =
    overlay.querySelector('#conf-cancel').onclick = () => overlay.remove();
  overlay.querySelector('#conf-ok').onclick = () => { overlay.remove(); onConfirm(); };
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}

/* ─── Format Helpers ─────────────────────────────── */

function formatDate(str, short = false) {
  if (!str) return '—';
  const d = new Date(str);
  if (short) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function timeAgo(str) {
  if (!str) return '';
  const diff = (Date.now() - new Date(str)) / 1000;
  if (diff < 60)   return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function statusBadge(status) {
  const labels = {
    'new': 'New', 'draft': 'Draft', 'in-progress': 'In Progress',
    'published': 'Published', 'archived': 'Archived',
    'script-needed': 'Script Needed', 'ready': 'Ready',
    'filming': 'Filming', 'editing': 'Editing', 'done': 'Done'
  };
  const classes = {
    'new': 'new', 'draft': 'draft', 'in-progress': 'in-progress',
    'published': 'published', 'archived': 'archived',
    'script-needed': 'draft', 'ready': 'ready',
    'filming': 'filming', 'editing': 'editing', 'done': 'done'
  };
  return `<span class="status-badge status-badge--${classes[status] || ''}">${labels[status] || status}</span>`;
}

function catBadge(cat, sub) {
  const labels = {
    'africa': 'Africa', 'caribbean': 'Caribbean', 'diaspora': 'Diaspora',
    'sports': 'Sports', 'culture': 'Culture', 'ai-technology': 'AI & Tech',
    'finance': 'Finance', 'travel': 'Travel', 'health-wellbeing': 'Health',
    'diajem-tv': 'Diajem TV', 'podcast': 'Podcast'
  };
  const label = labels[cat] || cat || '—';
  return `<span title="${sub || ''}" style="font-size:0.72rem;font-weight:700;color:#A8893A">${label}${sub ? ' / ' + sub : ''}</span>`;
}

/* ─── Categories Data ────────────────────────────── */

const CATEGORIES = [
  { slug: 'africa', name: 'Africa', subs: ['nigeria','west-africa','east-africa','southern-africa','north-africa','african-union','politics','business-economy','security-conflict','development'] },
  { slug: 'caribbean', name: 'Caribbean', subs: ['jamaica','trinidad-tobago','barbados','haiti','dominican-republic','cuba','regional-affairs','tourism','energy','business'] },
  { slug: 'diaspora', name: 'Diaspora', subs: ['uk','usa','canada','europe','black-communities','black-business','immigration','education','identity-race','culture'] },
  { slug: 'sports', name: 'Sports', subs: ['premier-league','la-liga','serie-a','bundesliga','ligue-1','champions-league','europa-league','conference-league','afcon','world-cup','world-cup-qualifiers','african-football','transfers','match-reports'] },
  { slug: 'ai-technology', name: 'AI & Technology', subs: ['ai-tools','startups','big-tech','innovation','policy','digital-culture'] },
  { slug: 'finance', name: 'Finance', subs: ['markets','personal-finance','african-business','caribbean-economy','diaspora-wealth','investing','entrepreneurship'] },
  { slug: 'travel', name: 'Travel', subs: ['destinations','hotels','airlines','visa-migration','africa-travel','caribbean-travel'] },
  { slug: 'culture', name: 'Culture', subs: ['music','film','fashion','food','literature','heritage'] },
  { slug: 'health-wellbeing', name: 'Health & Wellbeing', subs: ['public-health','mental-health','nutrition','fitness','healthcare-systems'] },
  { slug: 'diajem-tv', name: 'Diajem TV', subs: ['interviews','reports','documentaries','news-bulletins'] },
  { slug: 'podcast', name: 'Podcast', subs: ['interviews','analysis','special-series'] },
];

function buildCategorySelects(catSelectId, subSelectId, currentCat, currentSub) {
  const catSel = document.getElementById(catSelectId);
  const subSel = document.getElementById(subSelectId);
  if (!catSel) return;

  function populateSubs(catSlug) {
    if (!subSel) return;
    const cat = CATEGORIES.find(c => c.slug === catSlug);
    subSel.innerHTML = '<option value="">— Select subcategory —</option>';
    if (cat) {
      for (const sub of cat.subs) {
        const opt = document.createElement('option');
        opt.value = sub;
        opt.textContent = sub.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        if (sub === currentSub) opt.selected = true;
        subSel.appendChild(opt);
      }
    }
  }

  catSel.innerHTML = '<option value="">— Select category —</option>';
  for (const cat of CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = cat.slug;
    opt.textContent = cat.name;
    if (cat.slug === currentCat) opt.selected = true;
    catSel.appendChild(opt);
  }

  populateSubs(currentCat);
  catSel.addEventListener('change', () => populateSubs(catSel.value));
}

/* ─── Sidebar User Info ──────────────────────────── */

function initSidebarUser(user) {
  const nameEl = document.getElementById('sidebar-user-name');
  const roleEl = document.getElementById('sidebar-user-role');
  const avatarEl = document.getElementById('sidebar-avatar');

  if (nameEl) nameEl.textContent = user.displayName || user.username;
  if (roleEl) roleEl.textContent = user.role;
  if (avatarEl) avatarEl.textContent = (user.displayName || user.username).charAt(0).toUpperCase();

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      if (window.confirm('Log out of the dashboard?')) await Auth.logout();
    });
  }
}

/* ─── Active Nav Link ────────────────────────────── */

function setActiveNav() {
  const path = window.location.pathname;
  document.querySelectorAll('.d-nav a').forEach(a => {
    const href = a.getAttribute('href');
    if (href && (path === href || (href !== '/dashboard' && path.startsWith(href)))) {
      a.classList.add('active');
    }
  });
}

/* ─── Page Init Wrapper ──────────────────────────── */

async function initDashboard(pageFn) {
  const user = await Auth.check();
  if (!user) return;
  initSidebarUser(user);
  setActiveNav();
  if (pageFn) await pageFn(user);
}

/* ─── Pagination Helper ──────────────────────────── */

function renderPagination(pagination, container, onPage) {
  const { page, pages } = pagination;
  if (!container) return;
  if (pages <= 1) { container.innerHTML = ''; return; }

  let html = '<div class="d-pagination">';
  html += `<button data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹</button>`;

  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || (i >= page - 2 && i <= page + 2)) {
      html += `<button data-page="${i}" class="${i === page ? 'active' : ''}">${i}</button>`;
    } else if (i === page - 3 || i === page + 3) {
      html += `<span>…</span>`;
    }
  }

  html += `<button data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>›</button>`;
  html += '</div>';
  container.innerHTML = html;

  container.querySelectorAll('button[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = parseInt(btn.dataset.page);
      if (!isNaN(p)) onPage(p);
    });
  });
}

/* ─── Upload Helper ──────────────────────────────── */

async function uploadImage(file) {
  const fd = new FormData();
  fd.append('image', file);
  const res = await fetch('/api/dashboard/media/upload', {
    method: 'POST',
    credentials: 'include',
    body: fd
  });
  if (!res.ok) throw new Error('Upload failed');
  return res.json();
}

/* ─── Simple Rich Text Editor Init ──────────────── */

function initRichEditor(editorId, toolbarId) {
  const editor = document.getElementById(editorId);
  if (!editor) return;

  editor.contentEditable = 'true';

  const cmds = {
    bold: () => document.execCommand('bold'),
    italic: () => document.execCommand('italic'),
    underline: () => document.execCommand('underline'),
    h2: () => document.execCommand('formatBlock', false, 'H2'),
    h3: () => document.execCommand('formatBlock', false, 'H3'),
    p: () => document.execCommand('formatBlock', false, 'P'),
    ul: () => document.execCommand('insertUnorderedList'),
    ol: () => document.execCommand('insertOrderedList'),
    blockquote: () => document.execCommand('formatBlock', false, 'BLOCKQUOTE'),
    link: () => {
      const url = window.prompt('URL:', 'https://');
      if (url) document.execCommand('createLink', false, url);
    },
    unlink: () => document.execCommand('unlink'),
  };

  const toolbar = document.getElementById(toolbarId);
  if (toolbar) {
    toolbar.querySelectorAll('[data-cmd]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault();
        const cmd = btn.dataset.cmd;
        if (cmds[cmd]) cmds[cmd]();
        editor.focus();
      });
    });
  }

  // Word count
  const wc = document.getElementById(`${editorId}-wordcount`);
  if (wc) {
    editor.addEventListener('input', () => {
      const words = editor.innerText.trim().split(/\s+/).filter(Boolean).length;
      wc.textContent = `${words} words · ~${Math.ceil(words / 200)} min read`;
    });
  }

  return {
    get html() { return editor.innerHTML; },
    set html(v) { editor.innerHTML = v || ''; },
    get text() { return editor.innerText; },
  };
}

window.DashAPI = DashAPI;
window.Auth = Auth;
window.Toast = Toast;
window.confirm = confirm;
window.formatDate = formatDate;
window.timeAgo = timeAgo;
window.statusBadge = statusBadge;
window.catBadge = catBadge;
window.buildCategorySelects = buildCategorySelects;
window.initDashboard = initDashboard;
window.renderPagination = renderPagination;
window.uploadImage = uploadImage;
window.initRichEditor = initRichEditor;
window.CATEGORIES = CATEGORIES;
