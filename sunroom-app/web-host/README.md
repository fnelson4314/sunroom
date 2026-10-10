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

## Do NOT connect a Git repository to the Vercel project

This bit the live site on 2026-09-07. The repo was connected to the Vercel
project, so a push to `main` (commit 709c7bf) triggered a GIT build. A git build
runs from the REPO ROOT, and the root has no `package.json` and nothing to
build, so Vercel produced an EMPTY deployment, marked it Ready (an empty build
is a successful build) and promoted it over the working CLI upload. Every route
returned `404: NOT_FOUND` while the dashboard showed a green Ready status.

Nothing about this project deploys from git. The bundle is built locally with
`npm run export:web` (which inlines `EXPO_PUBLIC_API_URL` and
`EXPO_PUBLIC_SENTRY_DSN` at BUILD time) and uploaded with `vercel deploy --prod`
from `dist-web`. A connected repository therefore has no upside and exactly one
effect: it turns every push to `main` into a 404'd production site.

**Vercel project settings -> Git -> Disconnect.** If it is ever reconnected,
this is the failure to expect, and Instant Rollback to the last CLI-sourced
deployment is the fast way back. Tell the two apart by the Source line: a good
deploy shows no branch or commit, a git build shows `main` and a SHA.

The same rule applies to the Railway services for the same reason: both build
from an image uploaded by `railway up`, not from the repo. See RAILWAY.md.

## The security headers (2026-10-05)

The first route in `vercel.json` adds `nosniff`, `X-Frame-Options: DENY`, a
referrer policy and a Permissions-Policy to every response, then `continue`s to
the routing below it. It has to be a ROUTE: this file uses the legacy `routes`
format, and Vercel refuses a top-level `headers` block beside `routes`.

`camera=(self)` is load-bearing: the capture screen calls `getUserMedia` from
our own origin, and `camera=()` would kill it. The 3D viewer's iframe is a
`srcDoc` frame of OUR page, so `X-Frame-Options` (which governs being framed BY
someone else) does not touch it.

No Content-Security-Policy yet, deliberately. The app talks to Supabase,
Railway and Sentry, uses `blob:`/`data:` images, and the viewer pulls three.js
from cdnjs inside the `srcDoc` frame; a wrong enforced CSP blanks the whole app.
Ship it as `Content-Security-Policy-Report-Only` with a report endpoint first.
