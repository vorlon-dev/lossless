# zoozy-share — per-song link previews for Zoozy

A tiny single-file Cloudflare Worker that renders **per-song Open Graph pages**.

When someone shares a song from the Zoozy app, the link points here:

```
https://<worker>/s/<videoId>?t=<title>&a=<artist>&c=<coverUrl>
```

Crawlers (Telegram, WhatsApp, X, iMessage, Discord...) read the meta tags of
that page and show a real **song card** — artwork, title, artist — instead of
the generic website banner. Humans who open the link get a dark song card
with **Listen on Zoozy** and **Watch video** buttons.

If the app doesn't send `t/a/c` params, the worker falls back to YouTube's
public oEmbed endpoint (no API key) for title + channel + thumbnail, so old
or hand-made links still render correctly.

## Deploy (2 minutes, no tools)

1. Cloudflare dashboard → **Workers & Pages → Create → Worker** (any name, e.g. `zoozy-share`) → Deploy.
2. Click **Edit code**, delete the placeholder, paste the whole contents of [`share.js`](./share.js), **Deploy**.
3. Your URL is `https://<worker-name>.<your-subdomain>.workers.dev` — test it:

```
https://<worker>/s/dQw4w9WgXcQ?t=Never%20Gonna%20Give%20You%20Up&a=Rick%20Astley
```

The Telegram/WhatsApp preview will show the song title, artist and artwork.
(Already-cached previews keep their old image for a while; new links are fine.)

## Deploy with Wrangler

From this folder (it has its own `wrangler.toml`, separate from the root
Antra Flux worker):

```bash
cd share-worker
npx wrangler login
npx wrangler deploy
```

## Optional: pretty subdomain

In the worker → **Settings → Domains & Routes**, add e.g.
`share.zoozy.muralx.co.in` (the DNS zone must be on that Cloudflare account).
Then update the `shareBase` constant in the app's `lib/services/share_link.dart`.

## Constants

Top of `share.js`:

| Constant | Meaning |
| --- | --- |
| `SITE_URL` | Where the *Listen on Zoozy* button and `/` redirect go |
| `DOWNLOAD_URL` | Reserved for a direct download button (currently the GitHub release) |
| `BRAND` / `TAGLINE` | Shown on the card and in `og:description` |

## Endpoints

| Route | Behavior |
| --- | --- |
| `GET /s/<id>?t=&a=&c=` | Song OG page (`t` title, `a` artist, `c` https cover URL — all optional) |
| `GET /watch?v=<id>` | Same, legacy-compat alias |
| `GET /` | 302 → Zoozy website |
| `GET /health` | `{"ok":true}` |

All dynamic values are HTML-escaped; `c` is only accepted as http(s).
Pages are served with `cache-control: public, max-age=1800`.
