# The 3D renderer: Express + Three.js drawn through headless Chrome.
#
# DEPLOYMENT.md calls this "the deployment pain point" — Puppeteer needs Chromium
# plus a long tail of system libraries. The official Puppeteer image already is
# that environment, so the whole problem reduces to matching its tag to the
# puppeteer version in package.json (21.11.0). Do NOT bump one without the
# other: the image ships ONE Chrome build, and puppeteer refuses a Chrome it
# does not recognise.
FROM ghcr.io/puppeteer/puppeteer:21.11.0

# Chrome is already installed in this image. Without these, `npm ci` downloads a
# SECOND copy (~170MB) that is never used.
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable \
    NODE_ENV=production \
    PORT=3001

WORKDIR /app

# The base image runs as `pptruser`. Copy with that ownership so npm can write
# its cache and the app directory is not root-owned underneath a non-root user.
COPY --chown=pptruser:pptruser package.json package-lock.json ./
# `npm ci` (not install) — the lock file is the point of committing it, and it
# is what stops a container drifting from the machine the renderer was tuned on.
# --omit=dev: the tests/ directory is not shipped.
RUN npm ci --omit=dev

# vendor-three.min.js is three.js r128, served to the page from disk instead of
# cdnjs on every render. This COPY lists files BY NAME, so a new runtime file
# that is not added here is simply absent in production -- and the renderer
# fails OPEN back to the CDN, so the only symptom would be that the change
# silently did nothing. tests/test_render_speed.js pins this line.
COPY --chown=pptruser:pptruser server.js pnp.js photo_plumb.js scene.html vendor-three.min.js ./

# scene.html is re-read from disk on EVERY render (setCacheEnabled(false)), so it
# has to be a real file in the image, not something bundled into server.js.

EXPOSE 3001

# No health check baked in: the renderer has no cheap liveness route, and the
# only honest check is a full render, which costs a Chrome page load. Let the
# platform's own TCP check cover it.

CMD ["node", "server.js"]
