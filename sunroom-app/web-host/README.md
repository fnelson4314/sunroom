# Static host config for the exported web bundle

`expo export -p web` writes one HTML file per route plus `session/[id].html`
for the dynamic one. A plain static host serves NONE of the routes the app
actually navigates to: Expo Router uses `/configure`, not `/configure.html`, so
every route 404s on refresh or on a shared link. Measured before this existed —
`/configure`, `/login`, `/quote`, `/editor` and `/session/<uuid>` were all 404
while the `.html` files beside them were 200.

Copy the file matching your host into the export's ROOT:

| host | file |
| --- | --- |
| Vercel | `vercel.json` |
| Netlify, Cloudflare Pages | `_redirects` |

`npm run export:web` does the export AND the copy, so the config cannot be
forgotten on a rebuild. It needs the API URL, which is inlined at BUILD time:

    EXPO_PUBLIC_API_URL=https://<api host> npm run export:web

Without that variable the bundle points every device at the building machine's
own localhost.

## Why the `/session/:id` rewrite points at index.html

The export writes the dynamic route as the literal file `session/[id].html`.
Vercel will not resolve those brackets as a rewrite destination, so the rewrite
hands the request to `index.html` and the client router reads
`location.pathname` from there. Verified live: without it,
`/session/<uuid>` 404s while every other route is 200 — and that is exactly the
URL session detail links to, so a shared or refreshed session link would break.

`vercel.json` takes no `comment` key (it rejects unknown properties, and JSON has
no comments), which is why this note lives here.

## The Vercel project link

`expo export` deletes and recreates `dist-web`, taking `dist-web/.vercel` with
it — and without that file `vercel deploy` creates a BRAND NEW project named
after the directory rather than updating the existing one. That happened once:
a deploy went to `dist-web-six-ashen.vercel.app` instead of the live site.

`web-host/.vercel` is the stashed copy and `npm run export:web` restores it, so
the link survives a rebuild. If a deploy ever lands on an unexpected domain,
that file is what went missing.
