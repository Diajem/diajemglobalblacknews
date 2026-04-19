/**
 * Diajem News — Amazon Affiliate Widget
 * Fetches products from /api/amazon-products and renders sidebar + in-article widgets.
 * Country detection is handled server-side from request headers.
 */

(function() {

  // ── CSS injected once ────────────────────────────────────────────────────────

  var STYLES_ID = 'amazon-widget-styles';
  if (!document.getElementById(STYLES_ID)) {
    var style = document.createElement('style');
    style.id = STYLES_ID;
    style.textContent = [
      '.amz-product{display:flex;gap:0.6rem;padding:0.6rem 0;border-bottom:1px solid var(--gray-100)}',
      '.amz-product:last-child{border-bottom:none}',
      '.amz-product__img{flex:0 0 68px;width:68px;height:68px;object-fit:contain;border-radius:4px;background:#f8f8f8}',
      '.amz-product__img-placeholder{flex:0 0 68px;width:68px;height:68px;background:#f0f0f0;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:1.4rem}',
      '.amz-product__body{flex:1;min-width:0;display:flex;flex-direction:column;gap:0.3rem}',
      '.amz-product__title{font-size:0.78rem;font-weight:600;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
      '.amz-product__price{font-size:0.82rem;font-weight:700;color:#b12704}',
      '.amz-product__btn{display:inline-block;background:#f0c14b;color:#111;font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;padding:0.3rem 0.6rem;border-radius:3px;text-decoration:none;border:1px solid #a88734;width:fit-content;margin-top:auto}',
      '.amz-product__btn:hover{background:#ddb347;text-decoration:none}',
      '.amz-banner{border:1px solid #e0e0e0;border-radius:6px;padding:1rem 1.25rem;margin:1.5rem 0;background:#fffdf5}',
      '.amz-banner__title{font-size:0.8rem;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:var(--gray-500);margin-bottom:0.75rem}',
      '.amz-banner__grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:0.75rem}',
      '.amz-banner-card{display:flex;flex-direction:column;gap:0.4rem;text-decoration:none;color:inherit}',
      '.amz-banner-card:hover .amz-banner-card__title{text-decoration:underline}',
      '.amz-banner-card__img{width:100%;aspect-ratio:1;object-fit:contain;background:#f8f8f8;border-radius:4px}',
      '.amz-banner-card__img-placeholder{width:100%;aspect-ratio:1;background:#f0f0f0;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:2rem}',
      '.amz-banner-card__title{font-size:0.75rem;font-weight:600;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
      '.amz-banner-card__price{font-size:0.78rem;font-weight:700;color:#b12704}',
      '.amz-banner-card__btn{display:inline-block;background:#f0c14b;color:#111;font-size:0.65rem;font-weight:700;padding:0.25rem 0.5rem;border-radius:3px;text-align:center;border:1px solid #a88734;text-decoration:none}',
      '.amz-disclaimer{font-size:0.62rem;color:#999;margin-top:0.75rem;line-height:1.4}',
    ].join('\n');
    document.head.appendChild(style);
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  function esc(str) {
    return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function productImg(p, size) {
    if (p.imageUrl) {
      return '<img class="' + (size === 'banner' ? 'amz-banner-card__img' : 'amz-product__img') + '" src="' + esc(p.imageUrl) + '" alt="' + esc(p.title) + '" loading="lazy" onerror="this.style.display=\'none\'">';
    }
    return '<div class="' + (size === 'banner' ? 'amz-banner-card__img-placeholder' : 'amz-product__img-placeholder') + '">📦</div>';
  }

  // ── Sidebar widget renderer ─────────────────────────────────────────────────

  function renderSidebarProducts(products) {
    return products.map(function(p) {
      return [
        '<div class="amz-product">',
          productImg(p, 'sidebar'),
          '<div class="amz-product__body">',
            '<div class="amz-product__title">' + esc(p.title) + '</div>',
            p.price ? '<div class="amz-product__price">' + esc(p.price) + '</div>' : '',
            '<a href="' + esc(p.affiliateLink) + '" target="_blank" rel="noopener sponsored" class="amz-product__btn">Buy on Amazon</a>',
          '</div>',
        '</div>',
      ].join('');
    }).join('');
  }

  // ── In-article banner renderer ──────────────────────────────────────────────

  function renderBanner(products) {
    var cards = products.map(function(p) {
      return [
        '<a href="' + esc(p.affiliateLink) + '" target="_blank" rel="noopener sponsored" class="amz-banner-card">',
          productImg(p, 'banner'),
          '<div class="amz-banner-card__title">' + esc(p.title) + '</div>',
          p.price ? '<div class="amz-banner-card__price">' + esc(p.price) + '</div>' : '',
          '<span class="amz-banner-card__btn">Buy on Amazon</span>',
        '</a>',
      ].join('');
    }).join('');

    return [
      '<div class="amz-banner">',
        '<div class="amz-banner__title">From Our Store</div>',
        '<div class="amz-banner__grid">' + cards + '</div>',
        '<p class="amz-disclaimer">As an Amazon Associate Diajem earns from qualifying purchases</p>',
      '</div>',
    ].join('');
  }

  // ── Main entry point ────────────────────────────────────────────────────────

  window.loadAmazonWidgets = function(category) {
    var url = '/api/amazon-products?category=' + encodeURIComponent(category || '');

    fetch(url)
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (!data.ok || !data.products || !data.products.length) return;

        // Sidebar widget
        var sidebarWidget = document.getElementById('amazon-sidebar-widget');
        var sidebarList   = document.getElementById('amazon-products-list');
        if (sidebarWidget && sidebarList) {
          sidebarList.innerHTML = renderSidebarProducts(data.products);
          sidebarWidget.style.display = '';
        }

        // In-article banner
        var bannerEl = document.getElementById('amazon-article-banner');
        if (bannerEl) {
          bannerEl.innerHTML = renderBanner(data.products);
        }
      })
      .catch(function() {});
  };

  // ── Homepage sidebar loader ─────────────────────────────────────────────────
  // Called with a category from index.html

  window.loadAmazonHomeSidebar = function(category, containerId) {
    var url = '/api/amazon-products?category=' + encodeURIComponent(category || '');

    fetch(url)
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (!data.ok || !data.products || !data.products.length) return;

        var widget = document.getElementById('amazon-home-widget');
        var list   = document.getElementById(containerId || 'amazon-home-products');
        if (widget && list) {
          list.innerHTML = renderSidebarProducts(data.products);
          widget.style.display = '';
        }
      })
      .catch(function() {});
  };

})();
