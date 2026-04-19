/**
 * Diajem — YouTube Channel ID Resolver
 * Run: node database/resolve-youtube.js
 *
 * Attempts to resolve @diajemnews and @diajemsports channel IDs
 * by fetching their YouTube pages server-side and saving to settings DB.
 */

const https = require('https');
const { getDb } = require('../server/db');

function fetchPage(handle) {
  return new Promise((resolve) => {
    const options = {
      hostname: 'www.youtube.com',
      path: '/' + handle,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Encoding': 'identity',
        'Cache-Control': 'no-cache',
      }
    };

    const req = https.request(options, (res) => {
      // Check Location header for direct channel redirect
      const location = res.headers.location || '';
      const locMatch = location.match(/\/(UC[A-Za-z0-9_-]{22})/);
      if (locMatch) {
        console.log(`  → Redirect to channel ID: ${locMatch[1]}`);
        return resolve({ channelId: locMatch[1], via: 'redirect' });
      }

      if (res.statusCode >= 300 && res.statusCode < 400) {
        console.log(`  → Redirect to: ${location} (following…)`);
        // Follow redirect to consent or channel
        fetchPageRaw(location).then(html => {
          resolve(extractChannelId(html));
        });
        return;
      }

      let data = '';
      res.on('data', chunk => {
        data += chunk;
        if (data.length > 400000) req.destroy(); // Don't download entire page
      });
      res.on('end', () => resolve(extractChannelId(data)));
    });

    req.on('error', (e) => resolve({ channelId: null, error: e.message }));
    req.setTimeout(15000, () => { req.destroy(); resolve({ channelId: null, error: 'Timeout' }); });
    req.end();
  });
}

function fetchPageRaw(url) {
  return new Promise((resolve) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; if (data.length > 200000) req.destroy(); });
      res.on('end', () => resolve(data));
    });
    req.on('error', () => resolve(''));
    req.setTimeout(12000, () => { req.destroy(); resolve(''); });
  });
}

function extractChannelId(html) {
  // Try multiple patterns
  const patterns = [
    /"channelId":"(UC[A-Za-z0-9_-]{22})"/,
    /"externalId":"(UC[A-Za-z0-9_-]{22})"/,
    /channel\/(UC[A-Za-z0-9_-]{22})/,
    /"browseId":"(UC[A-Za-z0-9_-]{22})"/,
  ];
  for (const pattern of patterns) {
    const m = html.match(pattern);
    if (m) return { channelId: m[1], via: 'html-parse' };
  }
  return { channelId: null, error: 'No channel ID found in page' };
}

async function resolveAndSave(handle, settingsKey) {
  console.log(`\nResolving ${handle}…`);
  const result = await fetchPage(handle);
  if (result.channelId) {
    console.log(`  ✓ Channel ID: ${result.channelId} (via ${result.via})`);
    const db = getDb();
    try {
      db.prepare('INSERT OR REPLACE INTO settings (key, value, label) VALUES (?, ?, ?)').run(
        settingsKey, result.channelId,
        settingsKey === 'youtube_news_channel_id' ? 'YouTube News Channel ID' : 'YouTube Sports Channel ID'
      );
      console.log(`  ✓ Saved to settings DB as "${settingsKey}"`);
    } catch(e) {
      console.error('  ✗ DB save error:', e.message);
    }
    return result.channelId;
  } else {
    console.log(`  ✗ Could not resolve: ${result.error || 'Unknown error'}`);
    console.log(`  → Manual steps:`);
    console.log(`     1. Open https://www.youtube.com/${handle}`);
    console.log(`     2. View Page Source (Ctrl+U)`);
    console.log(`     3. Search for "channelId" or "externalId"`);
    console.log(`     4. Copy the UC... value`);
    console.log(`     5. Paste into Dashboard → Settings → YouTube Channels`);
    return null;
  }
}

(async () => {
  console.log('Diajem — YouTube Channel ID Resolver');
  console.log('=====================================');

  const newsId   = await resolveAndSave('@diajemnews',   'youtube_news_channel_id');
  const sportsId = await resolveAndSave('@diajemsports', 'youtube_sports_channel_id');

  console.log('\n=== Summary ===');
  console.log(`Diajem News:   ${newsId   || 'NOT RESOLVED — enter manually in Dashboard → Settings'}`);
  console.log(`Diajem Sports: ${sportsId || 'NOT RESOLVED — enter manually in Dashboard → Settings'}`);

  if (newsId || sportsId) {
    console.log('\n✓ Restart the server for changes to take effect.');
  }
  console.log('');
})();
