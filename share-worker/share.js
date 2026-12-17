/**
 * Zoozy Share — per-song Open Graph pages
 * ─────────────────────────────────────────────────────────────────────────────
 * GET /s/<videoId>?t=<title>&a=<artist>&c=<coverUrl>
 * GET /watch?v=<videoId>        (legacy-compat alias)
 *
 * Returns a real HTML page whose <meta property="og:*"> tags describe the
 * SONG — artwork, title, artist — so Telegram / WhatsApp / X / iMessage
 * link previews show the track instead of the website banner. Human visitors
 * get a dark song card with a "Listen on Zoozy" button.
 *
 * Metadata strategy:
 *   1. t / a / c query params sent by the app (fastest, exact) — used if present
 *   2. otherwise YouTube oEmbed (no API key) → title + channel + thumbnail
 *   3. otherwise safe generic fallbacks, so the page never breaks
 *
 * Everything is HTML-escaped; `c` is only accepted as http(s).
 *
 * Deploy:  cd share-worker && npx wrangler deploy
 * (or paste this file into a new Worker in the Cloudflare dashboard)
 */

const SITE_URL = 'https://zoozy.muralx.co.in/';
const DOWNLOAD_URL = 'https://github.com/vorlon-dev/Zen-music/releases/latest';
const BRAND = 'Zoozy';
const TAGLINE = 'Free music for Android — no ads, no limits.';

const OEMBED = 'https://www.youtube.com/oembed?format=json&url=';
const YT_IMG = 'https://i.ytimg.com/vi/';
const IMG_CANDIDATES = [
  ['maxresdefault', 1280, 720],
  ['sddefault', 640, 480],
  ['hqdefault', 480, 360],
];

const META_CACHE_MAX = 512;
const metaCache = new Map(); // id -> { title, artist, img:{url,w,h} }

// ── helpers ──────────────────────────────────────────────────────────────────

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function clamp(s, max) {
  const t = String(s == null ? '' : s).trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

function isHttpUrl(s) {
  try {
    const u = new URL(String(s));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

async function fetchOembed(id) {
  const target = OEMBED + encodeURIComponent('https://www.youtube.com/watch?v=' + id);
  const res = await fetch(target, {
    signal: AbortSignal.timeout(4000),
    headers: { 'user-agent': 'ZoozyShare/1.0 (+https://zoozy.muralx.co.in)' },
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!res.ok) return null;
  const j = await res.json();
  return {
    title: clamp(j.title, 140),
    artist: clamp(j.author_name, 100),
  };
}

async function pickYtImage(id) {
  for (const [name, w, h] of IMG_CANDIDATES) {
    const url = YT_IMG + id + '/' + name + '.jpg';
    try {
      const r = await fetch(url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(3500),
        cf: { cacheTtl: 86400, cacheEverything: true },
      });
      if (r.ok) return { url, w, h };
    } catch {
      /* try next */
    }
  }
  return { url: YT_IMG + id + '/hqdefault.jpg', w: 480, h: 360 };
}

async function metaFor(id, t, a, c) {
  // 1) exact values from the app — no network needed
  const appTitle = t ? clamp(t, 140) : '';
  const appArtist = a ? clamp(a, 100) : '';
  const appImg = isHttpUrl(c) ? clamp(c, 600) : '';

  if (!appTitle || !appArtist || !appImg) {
    const cached = metaCache.get(id);
    if (cached) {
      return {
        title: appTitle || cached.title,
        artist: appArtist || cached.artist,
        img: appImg ? { url: appImg, w: null, h: null } : cached.img,
      };
    }

    // 2) YouTube oEmbed + thumbnail probe (each step fails safe)
    let oe = null;
    try {
      oe = await fetchOembed(id);
    } catch {
      oe = null;
    }
    let img = null;
    if (!appImg) {
      try {
        img = await pickYtImage(id);
      } catch {
        img = { url: YT_IMG + id + '/hqdefault.jpg', w: 480, h: 360 };
      }
    }

    const meta = {
      title: appTitle || (oe && oe.title) || 'Shared song',
      artist: appArtist || (oe && oe.artist) || '',
      img: appImg ? { url: appImg, w: null, h: null } : img,
    };

    if (metaCache.size >= META_CACHE_MAX) {
      const first = metaCache.keys().next().value;
      metaCache.delete(first);
    }
    metaCache.set(id, meta);
    return meta;
  }

  return { title: appTitle, artist: appArtist, img: { url: appImg, w: null, h: null } };
}

// ── page ─────────────────────────────────────────────────────────────────────

function renderPage(id, meta, canonical) {
  const title = meta.title || 'Shared song';
  const artist = meta.artist || '';
  const ogTitle = artist ? title + ' · ' + artist : title;
  const desc = 'Listen on ' + BRAND + ' — ' + TAGLINE;
  const img = meta.img || { url: YT_IMG + id + '/hqdefault.jpg', w: 480, h: 360 };
  const ytLink = 'https://youtu.be/' + id;

  const dims = img.w && img.h
    ? '<meta property="og:image:width" content="' + img.w + '" />\n' +
      '    <meta property="og:image:height" content="' + img.h + '" />\n    '
    : '';

  return (
    '<!doctype html>\n<html lang="en">\n<head>\n' +
    '  <meta charset="utf-8" />\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
    '  <title>' + esc(ogTitle) + ' · ' + BRAND + '</title>\n' +
    '  <meta name="description" content="' + esc(desc) + '" />\n' +
    '  <meta name="theme-color" content="#0b0b10" />\n' +
    '  <meta property="og:site_name" content="' + BRAND + '" />\n' +
    '  <meta property="og:type" content="music.song" />\n' +
    '  <meta property="og:title" content="' + esc(ogTitle) + '" />\n' +
    '  <meta property="og:description" content="' + esc(desc) + '" />\n' +
    '  <meta property="og:url" content="' + esc(canonical) + '" />\n' +
    '  <meta property="og:image" content="' + esc(img.url) + '" />\n' +
    '  <meta property="og:image:secure_url" content="' + esc(img.url) + '" />\n' +
    '  ' + dims +
    '<meta property="og:image:alt" content="' + esc('Cover art — ' + title) + '" />\n' +
    '  <meta name="twitter:card" content="summary_large_image" />\n' +
    '  <meta name="twitter:title" content="' + esc(ogTitle) + '" />\n' +
    '  <meta name="twitter:description" content="' + esc(desc) + '" />\n' +
    '  <meta name="twitter:image" content="' + esc(img.url) + '" />\n' +
    '  <style>\n' +
    '    :root { color-scheme: dark; }\n' +
    '    * { margin: 0; padding: 0; box-sizing: border-box; }\n' +
    '    body {\n' +
    '      min-height: 100vh; display: flex; align-items: center; justify-content: center;\n' +
    '      background: radial-gradient(120% 120% at 50% 0%, #171722 0%, #0b0b10 55%, #07070b 100%);\n' +
    '      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;\n' +
    '      color: #f2f2f5; padding: 24px;\n' +
    '    }\n' +
    '    .card {\n' +
    '      width: 100%; max-width: 380px; text-align: center;\n' +
    '      background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.09);\n' +
    '      border-radius: 26px; padding: 30px 26px 26px;\n' +
    '      box-shadow: 0 30px 80px rgba(0,0,0,.55);\n' +
    '    }\n' +
    '    .brand {\n' +
    '      display: inline-flex; align-items: center; gap: 8px;\n' +
    '      font-size: 13px; font-weight: 700; letter-spacing: .16em;\n' +
    '      text-transform: uppercase; color: #9aa0b4; margin-bottom: 22px;\n' +
    '    }\n' +
    '    .brand::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #7c5cff; }\n' +
    '    .cover {\n' +
    '      width: 100%; aspect-ratio: 1/1; object-fit: cover; border-radius: 20px;\n' +
    '      border: 1px solid rgba(255,255,255,.1); background: #14141c;\n' +
    '    }\n' +
    '    h1 { font-size: 19px; font-weight: 650; margin: 20px 4px 6px; line-height: 1.35; word-break: break-word; }\n' +
    '    .artist { font-size: 14px; color: #a5a9bd; margin-bottom: 24px; word-break: break-word; }\n' +
    '    .actions { display: flex; flex-direction: column; gap: 10px; }\n' +
    '    .btn {\n' +
    '      display: block; padding: 13px 16px; border-radius: 14px;\n' +
    '      font-size: 14.5px; font-weight: 600; text-decoration: none;\n' +
    '      border: 1px solid rgba(255,255,255,.14); color: #f2f2f5;\n' +
    '      background: rgba(255,255,255,.06); transition: background .15s ease;\n' +
    '    }\n' +
    '    .btn:hover { background: rgba(255,255,255,.1); }\n' +
    '    .btn.primary { background: #7c5cff; border-color: #7c5cff; color: #fff; }\n' +
    '    .btn.primary:hover { background: #8d70ff; }\n' +
    '    .foot { margin-top: 22px; font-size: 11.5px; color: #6d7183; }\n' +
    '  </style>\n' +
    '</head>\n<body>\n' +
    '  <main class="card">\n' +
    '    <div class="brand">' + BRAND + '</div>\n' +
    '    <img class="cover" src="' + esc(img.url) + '" alt="' + esc('Cover art — ' + title) + '" />\n' +
    '    <h1>' + esc(title) + '</h1>\n' +
    (artist ? '    <p class="artist">' + esc(artist) + '</p>\n' : '    <p class="artist"></p>\n') +
    '    <div class="actions">\n' +
    '      <a class="btn primary" href="' + SITE_URL + '">Listen on ' + BRAND + '</a>\n' +
    '      <a class="btn" href="' + esc(ytLink) + '">Watch video</a>\n' +
    '    </div>\n' +
    '    <p class="foot">Shared with ' + BRAND + ' — ' + esc(TAGLINE) + '</p>\n' +
    '  </main>\n' +
    '</body>\n</html>\n'
  );
}

// ── router ───────────────────────────────────────────────────────────────────

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'zoozy-share' }), {
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      });
    }

    let id = null;
    let m = path.match(/^\/s\/([A-Za-z0-9_-]{1,64})\/?$/);
    if (m) id = m[1];
    if (!id && (path === '/watch' || path === '/s')) {
      const v = url.searchParams.get('v') || url.searchParams.get('id') || '';
      if (/^[A-Za-z0-9_-]{1,64}$/.test(v)) id = v;
    }

    if (path === '/' || path === '') {
      return Response.redirect(SITE_URL, 302);
    }

    if (!id) {
      return new Response(renderNotFound(), {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }

    const t = url.searchParams.get('t') || '';
    const a = url.searchParams.get('a') || '';
    const c = url.searchParams.get('c') || '';
    const meta = await metaFor(id, t, a, c);

    const canonical = url.origin + '/s/' + id;
    return new Response(renderPage(id, meta, canonical), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=1800',
        'access-control-allow-origin': '*',
      },
    });
  },
};

function renderNotFound() {
  return (
    '<!doctype html>\n<html lang="en">\n<head>\n' +
    '  <meta charset="utf-8" />\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
    '  <title>Not found · ' + BRAND + '</title>\n' +
    '  <meta name="theme-color" content="#0b0b10" />\n' +
    '  <style>\n' +
    '    body { min-height: 100vh; display: flex; align-items: center; justify-content: center;\n' +
    '      background: #0b0b10; color: #f2f2f5; font-family: system-ui, sans-serif; }\n' +
    '    a { color: #8d70ff; }\n' +
    '  </style>\n' +
    '</head>\n<body>\n' +
    '  <main style="text-align:center">\n' +
    '    <p style="font-size:42px;font-weight:700">404</p>\n' +
    '    <p style="color:#a5a9bd;margin-top:8px">That link does not look like a song.</p>\n' +
    '    <p style="margin-top:18px"><a href="' + SITE_URL + '">Open ' + BRAND + '</a></p>\n' +
    '  </main>\n' +
    '</body>\n</html>\n'
  );
}
