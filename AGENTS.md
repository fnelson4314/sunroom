# AGENTS.md

This file provides guidance to Codex (claude.ai/code) when working with code in this repository.

## THE APP IS DEPLOYED AND LIVE — 2026-09-07

Read this before assuming anything below describes a local-only project.

| | |
| --- | --- |
| Web app (reps use this) | **https://sunroom-henna.vercel.app** |
| API | **https://sunroom-backend-production.up.railway.app** |
| Railway project | `incredible-light` — `sunroom-backend` (api), `sunroom-celery` (worker), `renderer`, `Redis-HGT6` |
| Vercel project | `sunroom` (aliases `sunroom-henna`, `sunroom-sightline6`) |
| Error reporting | Sentry, two projects (backend + web), both verified receiving |

A real generation ran end to end in production on 2026-09-07 (session
`322b6521`, 148.8s: api -> Redis -> worker -> renderer over the private network
-> gpt-image-2 -> mask re-lock -> Topaz upscale -> checkpoint V12). The row it
wrote is correctly paired: size columns, price, render and `render_key` all
agree between the row and its active checkpoint.

**The four dev terminals are now DEVELOPMENT ONLY.** Nothing on the workstation
needs to run for the deployed app to work. They are still the right way to
iterate (uvicorn `--reload`, Expo fast-refresh); they are no longer the product.

**Deploying is not `git push`.** Both backend services build from an UPLOADED
image (`railway up` from `sunroom-backend/`), and the web bundle is built
locally and uploaded (`npm run export:web`, then `vercel deploy --prod` from
`dist-web`). Runbooks: `sunroom-backend/RAILWAY.md` and
`sunroom-app/web-host/README.md`. Deployment traps that each cost a wasted
cycle are written up there — read them before debugging a deploy.

**EVERY NEW FILE GOES IN ITS PLACE — NEVER IN A ROOT, NEVER "FOR NOW"**
(user, 2026-10-05, right after the repo was tidied: "make sure our file
structure stays clean from now on"). Standing rule, same weight as the deploy
and doc rules. Before creating ANY file, pick its home from this table; if
nothing fits, ask rather than drop it somewhere.

| What | Where |
| --- | --- |
| Frontend check | `sunroom-app/tests/<name>.test.mjs` (fixtures in `tests/fixtures/`). Paths inside resolve from `APP_ROOT`. Never in the app root, `hooks/` or `components/` |
| Backend check | `sunroom-backend/tests/test_<name>.py` |
| Renderer check | `sunroom-backend/sunroom-3d/tests/test_<name>.js` |
| Measurement / data / one-off maintenance script | `sunroom-backend/tools/` (its output in a gitignored or named subfolder, e.g. `tools/contract_output/`) |
| Frontend build or dev script | `sunroom-app/scripts/` |
| Workstation helper (ports, deploy verification) | `scripts/` at the repo root |
| SQL migration | `sunroom-backend/migrations/` |
| Working notes, plans, audits, write-ups | `docs/` |
| App code | the existing folder for its kind: `app/`, `components/`, `hooks/`, `services/`, `utils/`, `constants/`, `contexts/` |
| `.env` backup | `sunroom-backend/.env.backups/` |
| Scratch: probe renders, debug JPEGs, A/B output, temp scripts | the session SCRATCHPAD, never the repo. A composite you want to keep goes in `docs/` with a sentence saying why |

Three things that put clutter here last time, so watch for them: a tool whose
default output directory is "." (run from the root, it writes into the root);
a debug image saved beside the code that made it; and `npm install` run from a
folder with no `package.json`. The repo root holds only README, AGENTS.md,
DESIGN.md and PRODUCT.md (the design skill reads the last two there), plus
the config dotfolders. AGENTS.md, `.agents/` (Codex copies of the skills),
`.codex/` and skills-lock.json were REMOVED on 2026-10-29 (user): nobody
runs Codex here, and AGENTS.md was a stale copy of this file. Run `git status` before finishing: an
unexpected new file anywhere is either moved to its home or deleted.

**WING AND GABLE SHAPES ARE SET IN STONE. DO NOT CHANGE THEM** (user,
2026-12-15: "all those rules should be set in stone ... We shouldn't be
adding any new rules ... make this clear rule not to touch these unless
absolutely necessary"). The owner confirmed every case below from pictures of
the wall visualizer, the 3D view, the photo composite and the yard view.
Standing rule, the same weight as the deploy and file-placement rules.

Which wall carries the shape: a GABLE on B; a STUDIO's wings on A and C, EACH
of them (a 3-wall studio has two wings, and both follow the rule). The other
walls are the "straight" walls: A and C beside a gable, B under the wings.

Glass, under a NEW studio or gable roof, for every wall that carries the shape:

| # | When | Shape |
| --- | --- | --- |
| 0 | the room is 7 ft or less (the configured wall height) | triangle, always (and a 7 ft room has no transom at all, below) |
| A | it has a transom of its own (`fixed_transom`, `fixed_tk`, `oper_tk`, `door_t`) | triangle |
| B | otherwise a straight wall has a transom | right trapezoid (wing) / pentagon (gable): the flat base lands on that transom's sill, so the frame runs level around the corner |
| C | no transom anywhere | right trapezoid / pentagon: the flat base is the wall's height above a 7 ft door line |

Screen rooms: the room transom on = right trapezoid / pentagon whose base is
the room transom; off = triangle. A 7 ft screen room cannot have the room
transom, so it is always triangles. A screen door's own transom
(`screen_door_t`, the leftover over a 7 ft door) never counts. Under an
EXISTING roof the walls stop at the roof's edge and none of this applies.

**NO TRANSOM ON A 7 FT ROOM** (user, 2026-12-15: "any rooms that are 7 foot
tall, no units should be allowed to have transoms"). A wall of 7 ft (84 in)
or less takes no transom unit, glass or screen. One rule,
`NO_TRANSOM_MAX_IN` / `transomAllowed` in `sunroom-app/hooks/useConfigureState.ts`:
- typing the height (`setWallDimension` → `settleTransoms`) takes them off:
  each transom unit becomes the same unit without one (`WITHOUT_TRANSOM`:
  door + transom → door, T & K → kneewall), its transom height and solid
  transom go, the wall's Transom Glass add-on goes, and the screen room's
  transom box turns off (`settleScreenTransom`; `screenTransomAllowed`: every
  wall with a height is 7 ft or less). They are HELD on the wall
  (`heldTransoms`, `transom.held`), not deleted, because the feet/inches box
  sends every keystroke: 7'6" passes through 7'0" and 10 ft through 1 ft.
  Back over 7 ft they return, unless a unit was changed in between (then
  they stay off) or the rep set the screen box themselves;
- the unit picker (`WallBuilder` `PanelPickerModal`, `transomOk`) does not
  offer transom units on that wall, and `setWallPanelType` refuses them;
  the screen room shows "No transom on a 7 ft room" instead of its box, and
  `setScreenTransom` refuses it;
- a design saved at 7 ft with transoms opens without them (`hydrateFromDraft`);
- the price never charges Transom Glass or a solid transom on that wall
  (`wallAddOnLines`, `sidingSqFt`), whatever is stored;
- the yard view draws none (`arDesignFrom`, inlined).
A height not typed yet allows them. Under an existing roof each wall has its
own height, so the rule is per wall; the screen room's one transom stays
while any wall is over 7 ft. Guard: `sunroom-app/tests/no_transom_7ft.test.mjs`.

Where the shape rule lives. All of them must agree; change them together or
not at all:

- **Wall visualizer (the baseline)**: `sunroom-app/components/configure/WallBuilder.tsx`
  `gableHeightsPx` (glass), `ScreenRoomBuilder.tsx` / `screenGableFlatIn`
  (screen). It draws the same SHAPE in every case; its flat base is
  schematic (wall − 7 ft), not the transom line.
- **3D view and the photo composite**: ONE code path,
  `sunroom-backend/sunroom-3d/scene.html`, the `header-align` block (the
  viewer's `/scene` and the composite's `/render` both run it). The flat
  includes the 2026-11-25 header (`HEAD_FT`) and the rail offset, so the base
  sits exactly on the straight wall's transom sill.
- **Yard view (AR)**: `sunroom-app/utils/arCapture.ts` `arDesignFrom`, the
  "WING AND GABLE SHAPES" block (glass) and the screen block above it.
  Inlined there because that file imports nothing.

Guards (run them before and after touching any of the above):
`sunroom-backend/sunroom-3d/tests/test_wing_shape_rule.js` (19 cases, both
wings, glass and screen; reads the renderer's own `header-align` log),
`test_header_align.js`, `test_screen_door_wing.js`,
`sunroom-app/tests/ar_capture.test.mjs` (the same cases in the yard view) and
`sunroom-app/tests/no_transom_7ft.test.mjs`.
Pictures of every case: build them as on 2026-12-15 (wall visualizer from the
web build, 3D view from `scene.html` in viewer mode, the composite from a
local renderer's `/render` on a stand-in photo, the yard view from
`sunroom-app/scripts/ar-design-preview.mjs`) and show the owner BEFORE
shipping a change.

**For an agent: do not change these rules, their order, the 7 ft threshold or
which wall carries the shape** unless the owner explicitly asks for that exact
change. A view that draws a case differently from the table is a BUG IN THAT
VIEW: fix the view to match the table, never the table to match a view. If a
case looks wrong, render it and ask; do not "improve" the rule.

What broke it (2026-12-15, reported as "the wings stay triangle shaped" with a
screenshot of one triangle and one trapezoid):
- Only wall A's wing (the `bSpec` slot) went through `header-align`. Wall
  C's (`dSpec`) drew whatever the app sent as `gableFlatIn`: the default
  transom height, whether or not any unit had a transom. So a 3-wall studio
  could show one wing a trapezoid and the other a triangle, and after the
  2026-11-25 header, C's base sat about 5 in off B's transom line (the frames
  that did not line up).
- A 3-wall gable only looked at wall A for the transom, not C.
- The renderer's suffix test (`_t` / `_tk`) missed `fixed_transom`, which the
  wall visualizer counts as a transom.
- The yard view had no glass rule at all: every wing and gable was a triangle.
The shape rule itself did not change. The fix made every view and every
carrying wall follow it.

**PRODUCTION AND DEVELOPMENT SHARE ONE SUPABASE PROJECT, AND THAT IS NOW A
DECISION RATHER THAN A DEFERRAL** (user, 2026-09-20: "i dont care about the dev
prod split ... we like having the test sessions to look back on and we can just
delete them whenever we want anyway"). The 2026-09-07 note parked it with a
"revisit before the first real pilot" trigger; that trigger is CANCELLED. The
plan still exists in `sunroom-backend/ENVIRONMENTS.md` if the position ever
changes — **do not put it back on the roadmap without asking.**

What follows from it, and is the thing to actually keep in mind: local work
touches live rows. A test run that WRITES is writing to the same table a rep
reads. That is why the CI workflow points `SUPABASE_URL` at an unroutable host
rather than at the real project — a check that can reach production is a check
that can damage it, and the one place this rule is cheap to hold is the one
place nobody is watching the output.

## Current product handoff — 2026-09-20

This section records the latest working-tree changes and supersedes older
descriptions below where they disagree. Implemented does not mean committed:
**everything through 2026-09-20 is deployed and uncommitted**, living only on
this workstation. Preserve existing uncommitted work. The active roadmap is at
the top of `docs/TODO.md`.

### Where things stand — 2026-09-20

Read this first, then the dated sections. The detail for 2026-09-19 and
2026-09-20 lives under "Small changes" further down; the index below it is
2026-09-18 and is still accurate for that day.

**All three services are deployed and green** as of 2026-09-20: web
(`verify-web.ps1` LIVE), api + worker, renderer. Baseline 42 frontend checks +
TypeScript, 15/15 backend, 23/23 renderer, `smoke:web` 7/7.

**Shipped 2026-09-19:** which way each window and door SLIDES, in the
configurator and tappable in the 3D viewer; the customer-facing price switch
(a held press masks every price); the pinch that no longer plots a point; the
magnifier removed; the level under-existing cut; the customer's phone number;
the "Demo Wood" catalog split; and the CONTRACT's second and third passes —
the review screen that is the PAGE ITSELF rather than a list of rows, every
yes/no row answered, the roof/other block, and Champion Rep coming off the
ROW instead of whoever is signed in.

**Shipped 2026-09-21:** the ENGINEERING LIMITS -- the mount height, the
wall heights and the sliding window/door widths engineering will actually
build, red on the field as the rep types and, for all but the two the user
made overridable, refused at Generate (see "ENGINEERING LIMITS" below);
the contract's electrical package going manual on
an under-existing or roof-only job (and MANUAL_ROWS becoming per-design to
carry it); under-existing answering both roofing rows NO and writing N/A for
the mount height, with MANUAL_GROUPS deleted so the Attaches-to-house boxes
are plain optional marks; every typed value printing where the review
screen shows it, centred in its rule; the Champion WORKSHEET as a fifth
contract page --
its header filled from page 1, and the CONFIGURATOR'S OWN wall canvases
rasterized into its big box, A B C left to right. `WallCanvas` and
`ScreenWallCanvas` came out of their builders to make that one drawing
rather than two. See "PAGE 5: THE ROOM LAYOUT WORKSHEET" below.

**Shipped 2026-09-29:** KEEP regions and the Existing unit, so an
under-existing room can be built around a stone column or chimney that ships
as photographed. See "KEEP REGIONS AND THE EXISTING UNIT" below.

**Shipped 2026-10-15:** LIVE SESSIONS (a manager watches an appointment as
it happens), MANAGER CHAT behind a silent bell, EXTRA PHOTOS with Save to
device, and PRINT ALL on the session summary. See "LIVE SESSIONS, CHAT, EXTRA
PHOTOS, PRINT ALL" below.

**Shipped 2026-10-05:** EXAMPLE PHOTOS, an Examples button in the flow
header that shows up to 20 past jobs matching the design on screen. ~1,155
labeled photos from the owner's own folders. See "EXAMPLE PHOTOS" below.

### THE NATIVE iPAD APP: first build set up (2026-11-02)

The user may move reps from the web app to a real iPad app. Same codebase
(Expo), so this is a port, not a rewrite. What exists:

- **`npm run ipad`** (`scripts/ipad.js`): runs the app in **Expo Go** on an
  iPad on the same Wi-Fi, against the LIVE api. No Apple account needed.
  EXPO_PUBLIC_* must be set or the bundle points at localhost, same trap as the
  web export; the values are in that script AND `eas.json`'s `base` profile.
- **`eas.json`** (preview = internal install, production = App Store/TestFlight).
  EAS builds from a git archive, so the gitignored `services/config.ts` is
  missing there: `scripts/eas-config.js` runs as `eas-build-pre-install` and
  writes it from three EAS environment variables (SUPABASE_URL,
  SUPABASE_ANON_KEY, API_KEY). Not yet run: needs `eas init` and an Apple
  Developer account (company account needs a D-U-N-S number).
- **app.json**: name "Sunroom", bundle id `com.sightline.sunroom` (a
  placeholder until the company is decided; it cannot change after the first
  store upload), any orientation (iPads are held landscape), and permission
  strings for camera / photos / saving photos.
- `npx expo export -p ios` bundles clean (1426 modules), so nothing web-only is
  imported where native cannot resolve it. NOT yet run on a real iPad.
- Fixed for native: the camera read the photo's size with `window.Image`,
  which does not exist there; it uses RN `Image.getSize` (same naturalWidth on
  web).

**Ported to native the same day** (all as platform twins, so no native module
reaches the web bundle and the web code is the same code, moved):

- **3D viewer**: `components/SceneFrame.tsx` (WebView) / `.web.tsx` (the
  srcDoc iframe). In a WebView the page is the TOP frame, so scene.html's
  `parent.postMessage` lands on itself; an injected listener forwards "ready".
  The r186 bundle is fetched from the web host (no origin on native), and
  `canRunViewerFx` assumes yes there (scene.html's own probe still falls back).
- **Watch read-only**: the root screen body has
  `onStartShouldSetResponderCapture` -> `watchReadOnly()` on native. START
  only, so native scrolling still works. Limits: `WATCH_ALLOW` (step rail,
  wall tabs, free looks) is a DOM attribute and does nothing natively, so a
  read-only manager cannot step through without Override; and a native
  TextInput can still take focus (configure refuses the save anyway).
- **Screen captures**: `services/contract/rasterize.ts` (view-shot +
  image-manipulator crop) / `.web.ts` (html-to-image, and now also the DOM
  clone `shotOfNode` that `utils/captureShot` used to own). Native capture is
  started before Confirm's `router.replace`; if the camera unmounts first, Print
  all falls back to the drawn points.
- **Thank-you letter**: `services/thankYouIO.ts` (image-manipulator + Mail
  with the customer IN To and the PDF attached; share sheet if no Mail
  account) / `.web.ts` (canvas + share sheet). The button now shows natively.

**Still web-only**: siding match (canvas pixels), drag to swap units, the
print window's page-fitting, Sentry (native stub; needs @sentry/react-native),
the demo switch. Session recovery on native uses AsyncStorage with the photo's
file:// uri, which is small, so it works. **None of the native paths has run on
a real iPad yet.**

**Shipping changes once there is an app:** JS changes can go out instantly via
EAS Update; native-module changes need a new build and Apple review. Old app
versions stay in reps' hands, so the backend must keep answering the previous
version. Surface Pro reps cannot run an iPad app and stay on the web.

**AR "See it in the yard" (2026-12-10).** `utils/arCapture.ts` `designShapes`
draws the configured design in ARKit as fills and tubes
(`modules/sightline-ar/ios/SightlineArView.swift`), matched to the 3D view:
every unit's kneewall, transom and opening, the gable or wings where
scene.html puts them, its shingle roof, fascia, overhangs and default pitches.
The AR view draws unlit, so the light is baked into each face's colour
(`shadeHex`). A fill marked `solid` hides what is behind it (builds from
2026-12-10; older ones draw every fill see-through). The browser's fake AR
draws nothing, so to SEE it: `node scripts/ar-design-preview.mjs <outdir>
[case,...] --ref` renders the drawing the way the native view does, and with
`--ref` the 3D view from the same spots, for every room type.
Doors follow scene.html too: a door runs from the floor up to its transom
(or the header), never a 6'8" door with a band of its own under the transom.
In a screen room a door is 7 ft (`DOOR_MAX_IN`) whatever the transom toggle
says, the wall above it its own transom, and on the wall carrying the gable
or a wing the room transom is that shape's flat base (`screenGableFlatIn`):
the gable or wing comes down past the eave, five-sided, with its rail at the
units' top and no header at the eave (`ArDesignWall.flatFt`).
`arDesignFrom` inlines those rules because the file imports nothing: change
them in useConfigureState and here together (user, 2026-12-10, a thin band
under the regular one over a door).

**Tap to open, in the yard (2026-12-11).** `designParts` returns the
drawing plus `motions`: each door leaf and operable sash is drawn as a `part`
(fixed half and moving half apart, as scene.html cuts the fixed pane), and
its motion is scene.html's: a slider's leaf slides 0.92 of its half (0.46 of
the door), a window's sash 0.86 of its half, toward the fixed half; a swing
door turns 1.45 rad on its hinge, entry and French in, storm and screen doors
out, a French door's two leaves together (`ArDesignUnit.swing` / `pair`). The
native view groups each part under a node it turns or slides in 0.52 s
(`toggle`), and reports a tap as a ray (`onTap`); `pickMotion` finds the unit
it lands on, through glass. `ar-design-preview.mjs --open` draws every unit
opened. "Spin it" in AR is the rep walking round it.

**AR progress is kept (2026-12-11, `services/arProgress.ts`).** The steps and
points per design (local id and draft id) in AsyncStorage, and the place
ARKit mapped as an ARWorldMap file in the native view (`saveWorldMap` /
`loadWorldMap`, Application Support, out of backups, 3 weeks). Points only
mean something in the world they were set in: each session has a frame id,
new when it starts fresh, the saved one when `status.map` reports "found",
and only points set in the saved map's frame are given back. The photo step
offers "Pick up where I left off"; See it in the yard finds the place by
itself and puts the design where the room was measured (`resumeYardRoom`).
Never save the map while looking for one (`relocate`): it would save the
half-found session over the good map.

**Native features are asked for, not assumed.** Over-the-air JS reaches
builds made before a native feature, so the module answers `features()`
(`parts`, `tap`, `worldMap`, `walls`) and `arHas()` gates every use; the wrapper
leaves off props an older view doesn't have. A new native feature adds its
name there.

**Measured with AR, on the photo step.** A capture with `wall_corners._ar`
opens with its points free to move, like hand-placed ones (owner,
2026-12-13; the earlier "Adjust points" lock is gone). AR's sizes are a
guide: the rep is responsible for checking them on Configure. The 3D view
always builds from the points. Once a point moves, the `_ar` block is dropped
(the pose no longer matches the points). Nothing reads `_ar` but the photo
step itself.

**AR corner (2-wall) placement holds the two ends.** While the rep aims the
corner, `cornerRoomAimed` keeps the corner on the half circle through the two
tapped ends (where the new walls meet square; drawn dashed,
`cornerArcShapes`) and lets it leave that curve toward the aim only as far as
the ends can give (`CORNER_GIVE`, ~1.5 ft), fading to none as the aim goes
further off. `cornerSide` holds which side of the ends the room is on until
the aim is well over the line. Don't put the corner straight on the aim
(`cornerRoomThrough` alone): aimed anywhere but the right spot, the ends flew
feet from the taps and the room spun round (user, 2026-12-10).

**An update only reaches builds with the same native code.** The runtime
version is a fingerprint of the native project, the AR module's Swift
included, so `npm run update` after a Swift change publishes to a runtime no
installed build has. To get JS to an older build, publish with that build's
Swift: `git checkout <build commit> -- modules/sightline-ar/ios`, `npm run
update`, `git checkout HEAD -- modules/sightline-ar/ios`. Check first that
`npx @expo/fingerprint fingerprint:generate --platform ios` gives the same
hash with the old Swift as it does at the build commit itself, computed the
same way in the same checkout: the hash depends on the machine's node_modules
(a worktree with node_modules symlinked gives another number), so compare,
don't trust a number written down. The JS must then only read what the old
native side has (optional fields, as `localAim`).

### AR, 2026-12-14: slides, heights, accuracy, and updates that arrive

**A slider's handle is opposite its travel, in the yard as in the wall
visualizer.** `unitSlideDirs` is the direction the sash TRAVELS (the arrow);
`ArDesignUnit.slide` is the side it SITS on (`arDesignFrom` maps "right" to
"left"). The pull is on the sash's outer stile, away from the travel: two
windows with arrows pointing out have their pulls together in the middle.
Hinged doors keep `unitHandleSides`. `tests/ar_capture.test.mjs` ("pullAt").

**Under an existing roof, the TRACE is the height** (user, 2026-12-13/14: a
studio-cover job gave a plain box with empty wings; the rep had typed the
wall height and left Configure on "Walls only"). The AR screen hides the
height stepper and, once the roof is traced, `existingRoofFrom` reads the
eave (the trace's lowest point: the walls' height), the roof's highest
(Configure's `mountHeight`) and the shape: under 4 in of rise is level,
otherwise gable when an interior peak beats the wall-to-wall slope, else
studio. `tracedWallShapes` draws the walls up to the eave and, above it,
glass to the roof ("Glass in the wings/gable" switch, on by default; off =
walls only, the roofline dashed). A level trace sets the height too. The
photo carries `{H: eave, mount, shape, fill}` in `ar_dims`, and Configure
sets the walls to the eave, the mount height, `underExistingShape`, and
`includeGableWings` unless the switch was off. The yard view draws the
wings or gable up to `mountHeight` (`ArDesign.existingFill`).
Configure says the same in words where the height is TYPED: under an
existing roof both builders show "Height: floor to the existing roof's
lowest edge over this wall. Anything above that is the gable or wings."
(`heightNote`), the Gable / Wing Area hint explains the two answers, and
under "Add gable or wing" the wings' top / gable's peak is its own field
(`mountHeight`, optional). Configure's default stays "Walls only" (the
owner's 2026-10-28 rule); AR turns it on from the trace.

**A new roof's mount height is aimed at, not guessed.** Flat and corner new
roofs have a "mount" phase: aim at the house where the roof will meet it
(`mountTap`: the ray against the house plane, or a corner room's two end
verticals), sent as `ar_dims.mount`. A patio cover's own height stays the
height AT THE HOUSE (the renderer reads its house points as the ledger), and
"Beam height at the front" is a separate stepper sent as `ar_dims.H` (the
roof-only wall height, `roofOnlyWallHeightIn`).

**Accuracy: the over-measure had causes, and each has a fix** (user: most
walls an inch or two long, one 3 in, on a non-LiDAR iPhone). A point is the
aim ray meeting the ground. (1) Where the ground there is higher than the
level the ray is cut at, the point lands PAST the spot; the shallower the
look, the further. Points are now set only from within 7 ft and at least
30 degrees down (`AIM_MAX_FT`, `AIM_MIN_STEEP`, `closeEnough`; See it in the
yard keeps the old soft rule), and the native view reports ARKit's
estimated plane right at the aim (`estAim`, used when within 0.15 m of the
ground level). (2) Aimed at the foot of the house wall, the ray carried on
under the house: the view now finds VERTICAL planes too (`wallAim`) and
`groundPoint` stops the point at the wall. (3) A shaking hand: the point is
the median of five aims over 0.2 s (`medianPoint`). The 3-wall front step
draws the front line through the circle, with plumb lines where the ground
there is higher or lower than the ends, so a circle off a corner reads as
the line moving, not the room missing it (`frontLineShapes`). The steadied
aim (`steadyPoint`) stops the room being rebuilt eight times a second.
Vertical planes, `estAim` and `wallAim` are Swift: builds before this one
send neither field (both optional, so the JS falls back to the old path) and
answer `features()` without "walls".

**An update is asked for on every return to the app** (`hooks/useAppUpdate`,
user 2026-12-14: a fix published days before was missing on a phone that
never swiped the app away). ON_LOAD alone only checks at a cold start. On
each return to the front (at most every 15 min) it checks and downloads;
the home screen then shows "An app update is ready. Restart to use it."
Nothing reloads by itself. `tests/app_update.test.mjs`.

**Builds made on the Windows PC hashed CRLF files** (found 2026-12-14,
publishing from the Mac). With each build's Swift checked out, the Mac still
computed another runtime; `eas fingerprint:compare --build-id <id>` named
`.gitignore`, `eas.json`, `modules/sightline-ar/ios` and a `new directory:
ios`. The first three were the same text with CRLF endings (sha1 of the
CRLF form = the build's hash); `ios` was a local `expo prebuild` (gitignored,
but the fingerprint still reads it). What reached the 69cbd78 and 0c040be
builds: move `ios/` out of the folder, `git checkout <build> --
modules/sightline-ar/ios`, rewrite those five files (`.gitignore`,
`eas.json`, the podspec, both Swift files) with CRLF, check that
`npx @expo/fingerprint fingerprint:generate --platform ios` equals the
build's `runtime.version` from `eas build:list --json`, publish, then `git
checkout HEAD -- .gitignore eas.json modules/sightline-ar/ios` and put `ios/`
back. A build made from the Mac hashes LF, so this applies only to builds
from Windows. **`npm run update` NOW DOES ALL OF THIS ITSELF** (2026-12-15):
for every runtime on the channel it puts the fingerprinted files
(`.gitignore`, `eas.json`, `modules/sightline-ar/ios`) back as they were at
that build's commit, in LF then CRLF, until the fingerprint matches, then
publishes this folder's JS to it and restores the files
(`scripts/update-runtimes.mjs`). Nothing is published until every runtime is
found; `--dry-run` stops there, `--only <prefixes>` narrows it. Measured on
Linux: HEAD in LF = 144fd727 (Dad's iPad, Mac build), 69cbd78 in CRLF =
7c918adf, 0c040be in CRLF = 818da553. A future build needs nothing: its
commit is read from `eas build:list`. A runtime no swap reaches (a dependency
or app.json changed) is named, not published to. `ios/` is set aside while
it runs. `tests/publish_update.test.mjs`. `npm run update` now computes the fingerprint and REFUSES a
runtime no finished build on the channel has (`--any-runtime` overrides):
EAS publishes to any runtime without a word, and phones never see it. It
also passes `--clear-cache` and falls back to `npx eas-cli` when there is
no global `eas`.

**Simulator builds on the Mac (Xcode 27).** `npx expo prebuild` rewrites
package.json's `ios`/`android` scripts: revert package.json at once (its
scripts feed the fingerprint). CocoaPods is user-level:
`/Users/fosternelson/.local/bin/pod` (conda Ruby; the system Ruby 2.6 is
too old). Xcode 27 rejects pod targets below iOS 15 (RNSVG, AsyncStorage,
SDWebImage, ReachabilitySwift resource bundles), so a local build passes
`IPHONEOS_DEPLOYMENT_TARGET=15.1` to xcodebuild (EAS builds use their own
Xcode). A Release build bundles with `--reset-cache` already
(react-native-xcode.sh), so EXPO_PUBLIC_* set on xcodebuild are what ship.
On the Mac, export the web with the VS Code task's env AND `--clear`
(the task's `verify-web.ps1` is PowerShell; verify with curl as below).

### QA PASS 2026-10-29: 17 bugs fixed, and the rules they leave behind

Full write-up, with repro steps and line refs: `docs/QA_ADVERSARIAL_2026-10-29.md`.
Browser repros ran puppeteer against a mock build (`scripts/mock-api.mjs`, now
merges `draft_patch`). All fixed and deployed (web, api + worker) the same day.
The rules, each the reason something now looks the way it does:

- **AN AUTO-SAVE SENDS ONLY WHAT CHANGED.** `PATCH /sessions/draft/save/{id}`
  takes `draft_patch` (top-level keys) and merges it into the row's own
  `draft_state`; configure's auto-save sends it, diffed against `rowSavedRef`
  (the draft it loaded, adopted or last wrote). A whole `draft_state` from a
  second tab or a manager on Override rolled back fields it never touched
  (reproduced: tab B's email save put tab A's old name back). Explicit Save,
  Discard and the offline replay still send the whole state. When adopting an
  override, the rep's pending edit is saved FIRST. update_draft now checks
  ownership before its guards. **Patch saves need the screen to know the row:**
  configure stays mounted under the editor, where a version can be restored,
  so on FOCUS it reloads a row that differs from `rowSavedRef` (found reviewing
  the fix: restore then Back made the row a mix of two versions; checked in a
  browser). Compare with `sameJson`, never plain `JSON.stringify`: jsonb
  re-orders keys, so every row reads as changed.
- **A good save drops the design's parked offline copy** (`dropParkedDraft`),
  or the flusher replayed the older one over it (reproduced).
- **Offline queue entries carry `owner`**; the flusher replays only the
  signed-in user's (plus legacy entries with none). Same for the design
  snapshot: `RecoverySnapshot.owner`, and another user's is not restored. Auth
  clears contract drafts, the snapshot and the watch on ANY user change in
  `onAuthStateChange`, not only the Sign out button: an expired login skipped it.
- **One render at a time per design.** The claim stamps `generating_since`
  (column added); `/generate/` answers 409 while a claim is under 15 minutes
  old (older = a dead worker, let through). Queueing it anyway meant the claim
  dropped the new job as a duplicate and the OLD picture came back.
- **A checkpoint holds the design as it was when the job CLAIMED the row**
  (`design_snapshot` -> `_append_checkpoint(snapshot=)`), not at completion: an
  edit during the ~2 min run was filed with the render. Checkpoints also store
  `house_photo_url` and `activate_patch` restores it (`photo_of` falls back to
  `_meta.photoUri`); the editor takes it into the session and clears the
  capture. A touch-up is appended to the version it STARTED on and only moves
  the row's live columns if that version is still active.
- **`isScreenRoomLine` is false on a patio cover.** A screen room switched to
  Roof Only billed its screen walls and handrail. The contract gets no wall type
  name on a cover (it crossed Single pane YES).
- **Changing the wall count or combo clears `wallAddOns`**: walls come back
  fresh and inherited the removed wall's transom glass. **Leaving Under
  Existing clears `frameKeep`**: a keep gap kept billing the wall short.
  **Quantities drop minus signs** (`nonNegative`).
- **The flow menu names no render for Design or Quote**; both open on the row's
  `render_url`. `lastRender.renderUrls[0]` is the OLDEST, and it reached the
  quote and the proposal.
- Smaller: the camera deletes a live row that lands after its design was left;
  the preview's Generate clears `liveAuto`; the Photos sheet refuses a
  read-only watcher and re-reads the list before appending; the quote sends
  the last discount on leaving, but never before the row's values have loaded
  (the first version wrote empty fields over the saved discounts when a rep left
  a slow-loading quote); Discard restores `capture_image_url`; the
  generate screen cancels (rolls back the price) when it gives up, and no longer
  pretends to cancel on unmount.

Not fixed, listed as risks in the report: no upper bound on a wall width (a
1440 for 144 typo prices about 10x).

`tests/stale_billing.test.mjs` (real hook), `tests/qa_fixes.test.mjs`,
`sunroom-backend/tests/test_checkpoint_photo.py`, the `draft_patch` block in
`tests/test_wall_guard.py`, and new asserts in `test_job_claim.py` and
`test_refine_source.py`.

### KEVIN'S SURFACE APPOINTMENT, AND THE EXISTING ROOF ON STEP 5 (2026-10-28)

**The existing roof's shape is asked on the WALLS step, not the camera**
(user). Under Existing, Step 5 shows "Walls only" (left, THE DEFAULT:
`setRoofStyle("under_existing")` sets `includeGableWings: false`) and "Add
gable or wing"; only the second shows "Existing roof shape" as a `Segmented`
switch (Studio: wings on A and C | Gable: gable over B, defaulting to studio),
in an indented sub-panel under the Add tile. **Not two more OptionChips**: the
first build used four identical tiles and read as one choice of four (user,
same day). `setUnderExistingShape` clears panes the
new shape does not carry, or a wing left on A/C under a gable is drawn
nowhere and still billed. The camera no longer has `existingRoof` or sends
`preset_existing_roof`, and `applyCapturePresets` no longer reads it: a
re-plot would put a stale value over the Step 5 answer. Old drafts keep their
stored `underExistingShape`/`includeGableWings`. The trace banner is GENERIC:
"Top A → trace the line your new walls will go up to → Top C" (user, 2026-11-04:
not every job traces a peak, and a solid gable already there is not traced;
training covers which). It names no roof shape, and the test fails if it
does. `tests/existing_roof_step5.test.mjs`.

A bad appointment (Kevin, Surface Pro, Chrome 155, 12:39-13:30 UTC). Read it
from the HTTP logs (`railway logs --http --json --filter "@srcIp:<ip>"`, which
carry status, UA and duration per request) and Supabase's `edge_logs` for
storage; the app log is drowned by the 3s pollers. Four findings:

- **(a) A retaken photo never replaced the first, and (b) the watch lagged:
  ONE CAUSE.** Callers uploaded under a fixed `draft-<localId>.jpg`; the bucket
  has no UPDATE policy, so every PUT after the first answered **400** (34 times
  on 27b12e8c in four minutes). The retake's upload failed, so the row kept the
  first photo. And the configurator only remembers a SUCCESSFUL upload, so it
  re-sent the photo before every auto-save: each 400 carried the full
  **7,919,969 bytes** (an iPhone original), ~270MB up a driveway connection,
  which is what held his saves and presence back (POST /live up to 7s).
  `uploadHousePhoto` now gives every upload its own name and memoizes by
  (caller's name, local photo), so the live row and the configurator share one
  upload and a retake gets its own object. Not Surface-specific: every live
  design paid it; the 7.9MB photo made it visible. `tests/photo_upload.test.mjs`.
- **(c) "Generate 404 at Saving the design", "Save made it disappear".** The
  Surface itself DELETEd 27b12e8c at 13:20:35 (the Home dialog's discard path
  for an unsaved live row; which button was pressed is not in any log). He came
  back to the design with the id still in the URL, and every save after that
  404'd: auto-saves parked a dead id, generate's `updateSession` 404'd, and
  Save draft queued it and sent him Home with nothing there (the flusher
  re-created it as bed997d3 at 13:26:40). A 404 is now FINAL: `isRowGone` in
  api.ts, configure's `forgetDeadRow` drops the id (load or save), Save draft
  and Generate create a new row instead. Not built: a test of that path.
- **(d) Preview rotated 90 degrees.** Not the points and not the Surface: the
  photo was an iPhone 17 Pro Max ORIGINAL, pixels stored 5712x4284 with EXIF
  Orientation 6. The browser honours the tag (the rep plots on the upright
  photo); Pillow did not, so the composite photo came out sideways. Foster's
  copy of the same picture had been re-saved upright with no tag, which is why
  the same points rendered fine for him. `_fetch_photo` now runs
  `ImageOps.exif_transpose`; a tag-less photo is byte-identical.
  `tests/test_prepare_photo.py` section 3d (mutation-tested).
- **52 x 500 in 30h were `httpx.RemoteProtocolError: Server disconnected`**:
  postgrest-py's long-lived HTTP/2 connection, closed by Supabase while idle.
  Mostly the live heartbeat, once a draft save (13:26:14). Its own retry
  covers only 503/520 responses. `app/database.py` swaps in an HTTP/1.1 httpx
  client (same base URL, headers, timeout), where a server-closed pooled
  connection is dropped before reuse. `tests/test_db_http1.py` (mutation-tested).

Seen and NOT fixed: `_meta.photoUri` can be a `data:` URI (sessionRecovery's
blob conversion), which made Foster's 7c68aa9c a 4.3MB draft_state (statement
timeouts, 6-33s live posts); and `warmLooks` ran three /generate/preview and
/scene calls in parallel on the slow Surface (19s each).

### LIVE SESSIONS, CHAT, EXTRA PHOTOS, PRINT ALL (2026-10-15)

The user asked for a sales manager to watch a rep's appointment live, message
them without anything popping up in front of the customer, see the extra
photos a rep takes, and print everything afterwards. Migration
`migrations/2026-10-15_live_sessions.sql` (applied): `configurations.auto_created`,
`.live`, `.extra_photos`, and table `session_messages` (RLS on, no policies).

**A ROW FROM THE FIRST PHOTO, AND THAT REVERSES THE 2026-09-01 RULE** ("a
draft row is only ever created on purpose"). The camera calls
`startLiveSession` (services/livePresence.ts) when the MAIN photo is taken on
a design with no row: photo uploaded as `draft-<localId>`, row created with
`auto_created: true` and a `_meta`-only draft_state. Kept honest by:

- **It is not a save the rep asked for.** `DesignSession.liveAuto` tracks it
  (restored with the refresh snapshot, set from `auto_created` on reopen).
  ExitToHome counts the design as UNSAVED, so Home still says "Leave without
  saving?", and Discard & leave DELETES the row (user: "it should also just go
  away"). Cleared by an explicit Save (`updateDraft(..., confirm: true)`) or a
  generate (generate.py clears it server-side before queueing).
- **Home hides an auto row that never got past the photo** (`live.furthest <
  1`) from the rep's own "mine" list. Managers still see it.
- **configure does NOT hydrate a `_meta`-only row**: `hydrateFromDraft` reads
  missing keys as "an old draft" (pier footings OFF), which would silently
  change a new design's defaults. It also skips the Discard baseline for an
  auto row, or the rep's first change would never be saved.
- **A row that lands late is adopted**: configure copies DesignSession's
  draftId into its own when it arrives after the rep already confirmed points.
- **No signal = no row**, and the design carries on exactly as before.
- The configurator's server save debounce is now **1.5s** (was 3s) so the
  mirror keeps up.
- **A PATIO COVER AUTO-SAVES NOW.** `looksEmptyConfig` (the guard that stops
  a blank state overwriting a row) treated every roof-only design as empty --
  no product line, no walls -- so a cover was never auto-saved at all (user:
  "it makes no sense"). `roofStyle === "roof_only"` counts as a design.

**PRESENCE IS A SEPARATE COLUMN, NOT draft_state** (the auto-save rewrites
that wholesale). `<LivePresence/>` in the root layout POSTs
`/sessions/{id}/live` ({screen, step, furthest, wall, capture}) ~0.7s after a
change and every 15s otherwise, flow screens only. Screens contribute through
`publishLive`: configure its step and wall tab, the camera its points MID-PLOT
in 0-1 photo space. **The server ignores anyone but the session's OWNER**, or
an admin opening a rep's design would overwrite where the rep is. "Live" =
heartbeat in the last 60s (`isLiveNow`) AND not `screen: "left"`.
**Leaving a design ends Live AT ONCE** (user, 2026-10-20: Home still said
"Live · configuring" for up to a minute after the rep came back). LivePresence
sends `{screen: LEFT_SCREEN}` the moment the device goes off the flow screens
or switches design; the 60s is only the fallback for a closed tab or no signal.

**WATCHING IS THE REP'S REAL SCREENS, NOT A MIRROR** (user, 2026-10-17: "no
reason to have its own custom layout for the watching. It should be the exact
same layout"). This REPLACES the 2026-10-15 mirror screen, whose camera pane
was red dots with no guide lines. `app/watch/[id].tsx` is now only an entry:
it loads the row (`GET /sessions/{id}/watch`, admin only), `enterSavedSession`
s it, turns `liveAuto` OFF (on the manager's device the rep's live flag would
make Home offer to DELETE the row), `startWatch`es and replaces itself with the
rep's screen (`watchTarget`: camera, configure, editor or quote; preview and
generating map to configure). Reached from Home (an admin tapping someone
else's LIVE card) or the summary page's Watch button.

- **`services/watchMode.ts` is the one switch.** `useWatch()` = `{id,
  override, follow, changed, row}`. `components/WatchBar.tsx` sits above the
  Stack in the root layout: Live pill, where the rep is, Follow rep,
  Override/Done, Message, Stop. It polls the watch row every 3s plus pings
  (`setWatchRow`) and, while following, `router.replace`s to the rep's screen.
  Configure follows the rep's step and wall tab from `row.live`; the camera
  shows the rep's points from `row.live.capture` mid-plot, else
  `_meta.wall_corners`, on its own overlay (same markers, same lines).
- **READ-ONLY IS ONE CAPTURE LISTENER, not a prop in every screen.** The Stack's
  `screenLayout` marks each screen BODY `data-watch-guard`; while watching
  without Override, document-level capture listeners stop presses, clicks
  and typing there before React sees them. Pointer/touch START is stopped but
  never `preventDefault`ed, because that is what scrolling is made of.
  `data-watch-allow` (StepRail's phone strip AND its tablet sidebar, which were missing it until 2026-10-20 so an iPad manager could not step through without Override; WallTabs) stays live so the manager can look
  around; headers, dialogs and the chat are outside the guard. Configure ALSO
  refuses to write while read-only (`watchReadOnly` in autoSaveDraft and the
  save effect): the flow menu's jump calls the save directly.
- **Navigating away yourself stops following** (user, 2026-10-20). The bar
  used to `router.replace` the manager straight back to the rep's screen on
  ANY path change, so on a completed design (rep on Design or Quote) the flow
  menu went nowhere. Now leaving the rep's screen (`prevPath === target`)
  calls `setFollow(false)` and Follow rep brings them back; a rep moving still
  pulls a FOLLOWING manager along. Home also shows **Watch** on a live
  COMPLETED card, not only a live draft.
- **The free looks work READ-ONLY** (user, 2026-10-30): "See it on the
  photo now", "See in 3D" (every step and the last), and on the preview
  screen Rotate in 3D, Try again and Edit config carry `WATCH_ALLOW`
  (watchMode.ts). They write nothing; configure's save already refuses for
  a read-only watcher. The preview's Generate stays guarded. Opening one
  leaves the rep's screen, so following stops; Follow rep brings it back.
- **An Override that only LOOKS is not a change** (same day). Stepping
  through moves `_meta.step`, which used to save, ping the rep and make Done
  open "I changed your design". `autoSaveDraft` now skips the save under
  Override unless the patch touches a config key or `_meta.wall_corners`
  (`designChanged`).
- **Override** stops following (the manager drives) and Done resumes it. Under
  Override every screen works as the rep's does: configure's own auto-save
  writes, stamps `_meta.overrideAt`, pings **`override`** and marks a change;
  camera edits land through the normal Confirm. Done runs the registered
  flushes (`onOverrideFlush`: configure's pending 0.8s save) BEFORE going
  read-only, then opens the chat with "I changed your design: " if anything
  changed. Home (button, X, or arriving there any other way) ends the watch.
- **The rep picks it up on an `override` ping OR a 3s poll**, on configure
  AND the camera. **The ping alone shipped first and the rep saw nothing until
  a refresh** (user, 2026-10-17; the API log showed the manager's PATCH and no
  `draft/load` after it). `GET /sessions/{id}/override` returns just
  `override_at:draft_state->_meta->>overrideAt`, so the poll costs bytes; the
  rep's own saves rebuild `_meta` and drop the stamp, which reads as null and
  is ignored. Configure's 500ms `adoptUntilRef` window stops the adopted state
  being saved back as the rep's; it also takes the new `wall_corners` and
  updates the session capture, so the camera restores the manager's points.
- **Re-plotted points save at once now** (`savedCornersRef` in configure):
  Confirm arrives with `params.wall_corners` and an unchanged config, so the
  change-driven save never fired and the row kept the old points until the
  next edit. And under Override the watch feed must NOT put the row's
  corners back over the ones just confirmed: that shipped for one run and
  saved the OLD points with a fresh override stamp.
- **The Design screen follows the watched row's renders** (user, 2026-10-29:
  a rep's new version showed on Home and the quote, but Design kept the old
  one). The editor takes its renders from its nav params, which on the
  manager's device are whatever the rep had when the watch began; it now
  adopts `render_urls`/`render_url` from `useWatch().row` and reloads the
  CheckpointStrip on the same key. **The quote does the same** (same day:
  Design showed the newest render, Quote snapped back to the first): its
  picture is the watched row's `render_url` first. And the flow menu's Quote
  jump no longer passes `lastRender.renderUrls[0]`, which is the OLDEST render
  and beat the row's pick for reps too; with no param the quote shows the
  row's own `render_url`. `tests/watch_mode.test.mjs`. Not checked in a
  browser: the mock cannot sign in as an admin.
- **A watching manager's quote writes no recomputed total** (`getWatch()` in
  quote.tsx) and their camera never opens their own camera ("Waiting for the
  rep to take the photo").
- **Known limits, accepted:** last write wins if both change the same thing in
  the same second; a rep sitting on the QUOTE sees a new price only when it
  reloads; editing points under Override reaches the rep at Confirm, not
  mid-drag. Verified with two browser pages against the mock (no Realtime):
  following camera -> configure -> step, a read-only tap writes nothing, an
  Override roof pick and an Override point drag both reached the rep with no
  refresh. `node tests/watch_mode.test.mjs` runs the real store and guard
  against a fake document (mutation-tested).

**CHAT** (`app/routers/messages.py`, `ChatPanel`, `NotificationBell`,
`app/messages.tsx`). Since 2026-12-15 it is **ONE CONVERSATION PER REP**, like
iMessage (user: "a way to pick through all the salesmen that are messaging
you ... the conversations get saved"). `session_messages.rep_id` is the
conversation; `session_id` only says which design a message was sent from
(shown as "About: <customer>"), and is null from Home or the inbox. Deleting
a design keeps its messages (FK ON DELETE SET NULL, migration
`2026-12-15_conversations_push.sql`). `to_rep` = sent by someone other than
the rep; sender from the token. A rep reaches only their own conversation; a
manager (any admin) reaches all.
- Routes: `GET /messages/people` (the inbox: a manager gets a row per rep,
  newest first, then reps not yet written to; a rep gets one row, "Your
  manager"), `GET/POST /messages/people/{rep_id}`, `POST
  /messages/people/{rep_id}/read` (marks only what was sent TO ME). The old
  per-design routes (`/messages/unread`, `/messages/{session_id}`) stay for an
  app that has not taken the update; `/unread` skips session-less rows.
- The bell (every flow screen, Home, session detail) counts every
  conversation's unread and opens `ChatPanel`: a rep goes straight into their
  conversation; a manager gets the list, or the full Messages screen (the
  expand button; two columns on an iPad, list then thread on a phone). The
  watch bar's chat opens the watched rep's conversation.
- **THE OPEN CONVERSATION IS PICKED ONCE, WHEN THE PANEL OPENS**
  (`utils/chat.ts pickOnOpen`), and after that only by the user. The bug
  (2026-12-15): the panel re-picked from the UNREAD list on every refresh, so
  reading Dad's message emptied it to "No messages". Never derive the open
  thread from unread state again.
- The rep's bell is **SILENT on purpose (user)**: a sound or a popup reaches
  the customer. One `read_at`, so one admin reading clears it for all admins.

**MESSAGE NOTIFICATIONS, MANAGERS ONLY** (user, 2026-12-15: a manager "should
get like a notification bar on his phone ... so that he can click into it
right away"). A rep's message pushes to every device registered to an admin
except the sender's (`_notify_managers`, `app/push.py push_to`, after the
response). **Nothing is ever pushed to a rep** (the customer is looking at
their screen). Devices: table `push_tokens` (token PK, RLS on, no policies);
`services/pushRegistration.ts` registers on sign-in (a manager's device asks
for permission; anyone else's registers only if already allowed, which takes
a shared iPad over from the last account) and unregisters on sign-out BEFORE
the session ends. A token Expo calls DeviceNotRegistered is deleted. Tapping
the notification opens `/messages?rep=<id>` (`components/MessagePush.tsx`,
`onMessageTap` in `services/notify.ts`; it waits for the navigator on a cold
start). No banner while the app is open: the bell has it. The builds carry
expo-notifications and the push entitlement, so this ships by OTA; the APNs
key lives in the EAS credentials.

**EXTRA PHOTOS** (`PhotosSheet`): a floating "+ Add photos" pill on the
camera once the points are placed (styled like Upload and sharing the keep-chip
bar, NOT a footer button: as one it read as a step, user 2026-10-15), and an image button in every flow header. Stored on the row as
`extra_photos: [{url, at}]` (the whole list PATCHed; only the rep's device
writes it). **Save to device**: a browser cannot write into the iPad's Photos
app, so it is ONE share sheet with every photo ("Save N Images"), or
downloads where there is no file sharing. The files are fetched when the
sheet OPENS, because Safari drops `navigator.share` once the tap's activation
expires.

**PRINT ALL** (session summary): the quote, then a SCREENSHOT of the camera
screen as the rep left it at Confirm, then each extra photo a page each.

- **A screenshot, not a re-drawing** (user, 2026-10-15: the first version drew
  red dots on the photo and lost the guide lines, the keep objects and the
  roofline). `utils/captureShot.ts` rasterizes the camera's photo area (photo
  + overlay) with the contract's `nodeToPng` and crops it to `photoBox`, so it
  can never drift from the overlay. Stored as `configurations.capture_image_url`
  (`house-photos/capture-<id>-...jpg`). **Confirm does NOT wait for it**
  (user, 2026-10-30: the awaited 1-4s rasterize read as a frozen screen).
  `shotOfCapture` CLONES the photo area synchronously into a fixed-size
  off-screen box before Confirm navigates, then rasterizes the clone in the
  background: RNW's classes stay in the stylesheet, so the clone renders
  pixel-identical to the original even after the camera unmounts (measured
  in puppeteer, mean diff 0). The overlay is Views, no canvas, which is what
  makes `cloneNode` enough. A row that does not exist yet gets it from
  `flushCaptureShot` when the id lands; `currentId` covers the row landing
  while the shot is still being taken. Sessions plotted before this fall back
  to `utils/pointsImage.ts`'s drawn dots. The plain before photo is left OUT (user). The print
window must open INSIDE the tap or it is a blocked popup, but the quote HTML
is built by the quote screen, so the summary page opens the window, parks it
(`setPendingPrint`, utils/printWindow.ts, which now also owns
`openProposalWindow`/`printHtmlWeb`) and navigates to the quote, which claims
it once its price is ready. The rep ends up on the quote screen.

**INSTANT UPDATES: A PING, NOT A POLL** (user, same day: "things need to
refresh basically on every state change ANYWHERE"). `services/livePing.ts`:
after any write a watcher cares about -- presence, a design auto-save (now
0.8s after an edit), a message, a photo, a new or discarded live row -- the
device sends `{id, kind}` on a PRIVATE Supabase Realtime broadcast channel
"live", and the watch view, Home, the bell and an open chat refetch through
the API on hearing it. Sent AFTER the write lands, so the refetch sees it.
The payload is never data; rows still come through the backend.
Policies on `realtime.messages` (migration `live_ping_channel`) let any
signed-in user listen and send on that topic only. Polling stays as the
FALLBACK (watch 4s, Home 10s admin / 20s rep, bell 15s), because the socket
is absent with no signal or with auth off in development. A new screen that
shows live data needs an `onLivePing` listener or it is back to the timer.
**The socket never echoes a ping to its sender** (`self:false`), so
`pingLive` also calls this device's own listeners. Without that a rep who
discarded a live design kept seeing it on their own Home until a refresh:
Home refetched on focus BEFORE the delete landed, and the "it's gone" ping
only reached other devices. That alone still FLASHED the card: the focus
refetch answered with the row before the delete landed. ExitToHome now calls
`markDiscarded(id)` before navigating and Home filters `isDiscarded`, so the
card is never drawn (a module Set; a reload clears it, by which time the row
is gone).

Other fixes from the first live test (user): an admin's **Continue** on
someone else's live card reads **Watch** (it used to open the rep's design
for EDITING, with the manager's auto-save fighting the rep's on one row, and
that is how a manager met the Save/Discard dialog); the watch screen has a
plain Home that just goes home; a live card shows ONLY the Live pill (no
"Saved Draft"), and an unsaved auto row that is not live says "Not saved";
the header Photos button is an outlined camera + "Photos" pill, because a
bare picture icon read as the solid Examples pill beside it.

**Not verified in a browser end to end** (sign-in gate): the watch mirror
and Print all. Checks: `node tests/live_sessions.test.mjs`
(mutation-tested), `node tests/messages_inbox.test.mjs` (mutation-tested:
picked once, unread direction, about labels, push wiring),
`./venv/Scripts/python.exe tests/test_messages.py` and
`tests/test_conversations.py` (mutation-tested: direction, rep isolation,
read only my side, push to managers but never the sender or a rep, dead
tokens dropped). `scripts/mock-api.mjs` serves the conversation routes.

### EXAMPLE PHOTOS: past jobs like the one on screen (2026-10-05)

The owner shows customers photos of finished jobs so they can picture it on
their house. ~4,000 files in `C:\Users\fnels\Pictures`, roughly sorted into
folders. The Examples button (FlowNav, every flow screen) opens a sheet of the
best matches for the current design, 20 at a time with "Show N more" below,
plus one dropdown per category and a full-size viewer.

**EVERY CATEGORY IS A DROPDOWN OF ALL ITS VALUES, opening on the design's own
answer** (user, 2026-10-05: on/off chips meant a bronze design could only show
bronze or nothing, never white). `FILTERS` in exampleMatch.ts is the list; the
design's value is marked "this design" in the menu, "Any" is always first, and
"Reset to this design" undoes the rep's changes. A category that cannot apply
to the chosen roof (a wing on a gable) is hidden AND ignored, even if a value
was left in it. The test reads `gallery_rubric.json` and fails on any dropdown
value no photo could be labeled with, because that option would silently
return nothing.

**THE SHEET IS SET LARGE ON PURPOSE** (user, 2026-10-05: "easier to see for
people that have trouble seeing"). No text below `FontSize.small` (14), hint
text in `text.primary` not the grey secondary, unselected pills outlined in
`text.tertiary` instead of the near-invisible hairline, 44pt minimum pill
height, and the viewer's counter on a dark backing. In a filter pill the
CATEGORY name is the bold one and the value is regular weight (user: "the
labels are more important to see"). The customer reads this
screen across a table; do not tidy it back down to the app's default scale.

**THERE IS NO "EXISTING ROOF" DROPDOWN, ON PURPOSE** (user, 2026-10-05: "that's
just confusing"). Photos still carry `existing_roof_shape` and the configurator
still asks for it; the sheet neither offers it nor filters on it. Do not add it
back without asking.

**A CATEGORY CAN BE STARRED "IMPORTANT"** (user, 2026-10-28: mark tan as
important and see tan jobs first, "but tan ones that are close"). The top
row of each soft category's menu; the pill then shows a star. In
`rankExamples` an important feature weighs `2n + 1`, n being the ordinary
features: they swing from +n to -n together, so with `n + 1` a close photo
of UNKNOWN colour beat a far tan one (the test caught it). So every tan
photo leads, the closest tan first, then unknown, then the wrong colour.
Hard categories (roof style, room type) cannot be starred: they already
exclude. Reset clears the stars. `tests/example_match.test.mjs`
(mutation-tested).

**The button is a SOLID ACCENT pill the size of the step trigger beside it.**
The first version was white text on a white hairline, drawn for a dark header
this app does not have, and it was invisible (user, 2026-10-05). Its badge is
the TOTAL matching (`rankExamples(...).total`), never one page: a badge that
always reads 20 says nothing. Paging is safe because the ranking order is
stable, so page 2 continues page 1 and never reshuffles it (pinned in the test).

| Piece | What |
| --- | --- |
| `tools/gallery_prep.py` | Resize, dedupe (dHash), strip EXIF. Output to `C:\Users\fnels\sunroom-gallery`, OUTSIDE the repo |
| `tools/gallery_rubric.json` | THE tag definitions. Labelers, calibration and the app filter all read it |
| `tools/gallery_label_prompt.md` | What each labeling agent was told, including the folder facts |
| `tools/gallery_calibrate.py` | Calibration page + scoring; `apply_folder` lives here |
| `tools/gallery_merge.py` -> `gallery_upload.py` | One `gallery.json`, then WebP into the private bucket |
| `gallery_photos` table, `gallery` bucket | RLS on, no policies; bucket PRIVATE, signed URLs for 1h |
| `app/routers/gallery.py` | `/gallery/index`, `/gallery/urls`, admin `PATCH /gallery/{id}` |
| `utils/exampleMatch.ts` | design -> tags, and the ranking. Pure, tested |
| `components/ExamplesSheet.tsx` | the button, the sheet, the viewer, and the live-design store |

**FOLDERS THAT ARE NOT SUNROOM WORK ARE EXCLUDED IN THE PREP SCRIPT, and two
of them were found the hard way.** `zzFamily` is family photos. `xJOYCEx` is a
COMPETITOR's photos (user, 2026-10-03: never include anywhere); prep drops any
dHash near-copy of them too. `jethoverboard` looked like a customer surname and
is personal hoverboard photos. Ask about an unfamiliar folder name before
treating it as a job.

**THE FOLDER BEATS THE PHOTO** (user, 2026-10-03). Blind, the agents called
only 6 of 15 UE-folder photos under_existing, because a finished room under a
gable porch roof looks exactly like a gable build. `apply_folder` makes the
filed folder authoritative for roof style, screen room and interior view, and
moves what the agent saw on a UE photo into `existing_roof_shape` instead of
throwing it away.

**ONLY usable, roof_style AND room_type EXCLUDE A PHOTO; EVERY OTHER TAG ONLY
RANKS.** Calibration (59 photos the user checked by hand) measured the fine
tags (transom, wing, doors, frame colour) changing between two runs of the SAME
rubric on 10-20% of photos. As a hard filter that hides good examples at
random; as a rank (+1 match, 0 unknown, -1 contradiction, then quality), a
wrong tag only moves a photo up or down. The STRICT usable definition is the
one that earned its place: pass 2 kept 35 photos and the user rejected none.

**"2 STORIES" MEANS THE SUNROOM IS ON THE SECOND STORY**, not that the house
has two (user, 2026-10-03). Tag `second_story`; a room a few steps up is
`raised`, a separate tag.

**THE LIVE DESIGN REACHES THE HEADER THROUGH A STORE, NOT A PROP.** FlowNav is
set in the navigation header once per step, so a prop would be the first
render's state, the stale-closure trap that destroyed two saved sessions.
configure.tsx calls `publishExampleDesign(localId, state)` on every change, and
the button only uses it when the localId matches, so a design opened next can
never be filtered by the previous one. Off the configurator it falls back to
`DesignSession.draftState`, which `enterSavedSession` now SEEDS from the
row's `draft_state` (user, 2026-10-25: session -> View quote opened
unfiltered until a trip through the configurator). It used to clear it.
Home's list carries no draft_state, so the quote's and editor's own row
fetch fill it in for the same design. Only a row-less design is ever
hydrated from that copy, so seeding it cannot override a row load.

**THE VIEWER HAS NO HIDE BUTTON, for anyone** (user, 2026-10-25: reps must
not have it). `PATCH /gallery/{id}` is still admin-only on the server. And
**stepping through is immediate**: the grid's already-loaded thumbnail shows
at once under the full photo, and the viewer signs and `Image.prefetch`es
two behind and three ahead, each once. It used to fetch only +/-1 URL and
download nothing, so every step was a black wait.

**STORAGE IS THE CONSTRAINT, AND THE FREE PLAN IS NOT SUSTAINABLE EVEN WITHOUT
THE GALLERY** (measured 2026-10-04). The user chose to stay on Supabase free
(1GB). After `tools/prune_renders.py --apply` (keeps only files active,
non-archived sessions use; debug composites matched to them by checkpoint time)
the bucket was 676MB. The gallery is WebP at 1280px/q80 plus 400px thumbs,
~190MB, against 451MB as the 1600px JPEGs. Live sessions alone added ~470MB in
30 days (render ~2.1MB, raw model output ~1.6MB, house photo ~2MB each). So
either `prune_renders.py` runs regularly, or the plan is upgraded. Do not
"solve" it by shrinking renders or debug output without asking: both are
things the user said must not regress.

**Not built yet:** editing a photo's tags or hiding one in the app,
and a "hipped" roof style (the rubric has none; those photos read unknown).
Labeling cost ~10k tokens per photo through agents; there is no API key.

`node tests/example_match.test.mjs` (mutation-tested 2/2: the contradiction
penalty, the usable filter), `./venv/Scripts/python.exe tests/test_gallery.py`
(mutation-tested: a client-supplied path reaching the signer).

**Shipped 2026-09-20:** a gable's pane count is even and never under two, with
+/- buttons that carry the step (a ±1 step against a round-up rule left the
minus button dead at every value it could reach); every manual spot on the
contract highlighted red until answered; and a narrower inches box.

**BUILT AND REMOVED THE SAME DAY, both on the user's instruction:** automatic
gutter/downspout pricing, and skylights drawn on the roof. Each has a section
below saying it is gone and why — **do not rebuild either without asking.**
The lessons kept out of them (two quantity maps; a direct-call unit test
proves the rule and not the path; build the basis when you know all three
axes; glass is always glass over an opaque dark interior) are the parts worth
reading.

**Open, in the order it matters:**

1. **COMMITTED AND PUSHED, as of `d117d2a` (2026-09-20).** This item used to
   read "NOTHING IS COMMITTED, 50+ files live only on this workstation" and
   that is no longer true: `main` is level with `origin/main` on GitHub. What
   is still uncommitted is 13 source files (today's contract work) plus the
   `dist-web` build output. Never `git checkout`/restore here regardless.
   **A "where things stand" list is the first thing the next session reads and
   the first thing to go stale — check it against `git status` before
   believing it.**
2. **A migration the user has not run yet:**
   `ALTER TABLE configurations ADD COLUMN salesperson_name text;` then
   `python tools/backfill_rep_names.py --apply`. The contract is correct
   with or without it — `repNameFor` falls back — but until it runs, a
   session opened by anyone other than its owner leaves the rep line blank.
3. ~~Per-gap POST WIDTH inputs are NOT BUILT~~ BUILT 2026-10-08 as FRAME
   WIDTHS, glass rooms only. See "FRAME WIDTHS" below.
4. ~~**Three things are UNMEASURED against gpt-image-2.**~~ ALL THREE NOW
   MEASURED AND HOLDING (user, 2026-09-21): the screen-room wing clause, the
   glass-kneewall sentence and the solid-kneewall lap-siding wording were each
   generated against gpt-image-2 after the fix and all three came out right.
   One confirmed generation each, which by this file's own standard is
   EVIDENCE, not proof -- but they are no longer guesses, and nobody needs to
   go re-test them. If one ever regresses, the move is still GEOMETRY, not a
   longer sentence.

### What changed on 2026-09-18 — the index

All deployed and verified LIVE. The detail for each is written in place below,
under the section it belongs to; this is the list to read first.

| What | Where the detail is |
| --- | --- |
| An under-existing 3D view was two thin lines in an empty sky: the clip plane shipped UPSIDE DOWN | "THE PLANE SHIPPED UPSIDE DOWN", below |
| ...and once the room came back, the top frame faded out towards wall B: `solvedHeight` answers two questions after `wallsToRoofEdge` | "`solvedHeight` ANSWERS TWO QUESTIONS", below |
| The viewer draws its own HEAD MEMBER on the cut, and is deliberately OPEN at the top | those same two sections |
| The prompt claimed SOLID kneewalls on a room whose kneewalls are glass, and the model painted them | "THE PANEL TYPE SAYS A SECTION EXISTS", under AI models |
| Home went "back a page", or into the config screen: `goHome` asked whether the stack was DEEP, not whether home was IN it | "THE HOME BUTTON ASKS WHETHER HOME IS IN THE STACK" |
| The session-scope picker reset to "My sessions" on every reload | "THE SESSION SCOPE SURVIVES A RELOAD" |
| The camera's point numbers highlighted under the finger on iPad Safari | "NOTHING IN THE CAMERA OVERLAY IS SELECTABLE" |
| The Champion CONTRACT went from 12 to 50 mapped boxes, 48 reachable | "The Champion CONTRACT", and the by-hand list under it |

**FOUR of these were tests that COULD NOT FAIL**, and they are worth reading as
a group, because the pattern is identical every time: the test encoded the SAME
wrong belief as the code, so it could only ever confirm it.

- `test_clip_plane.js` commented "Negative = the half-space THREE.Plane keeps"
  and asserted the floor scored negative. The convention was RECALLED rather
  than measured; one 20-line probe against r128 settled it.
- `test_viewer.js` asserted only that the cut REMOVED something. An inverted
  plane removes strictly more, so it sailed through. The bound is on how much is
  KEPT now, which is the thing the feature is actually for.
- `tests/go_home.test.mjs` asserted `dismissAll` was CALLED for the normal case --
  the same belief that shipped the bug. It drives the real StackRouter and
  asserts which route the rep LANDS on now.
- `test_gpt_prompt.py`'s fixtures omitted `unitMaterials`, which was harmless
  precisely BECAUSE the prompt read the panel type alone. `walls_json()` fills
  them in the way a real payload always does.

Two rules out of that: **assert on the thing the feature is FOR**, and
**measure a convention rather than recalling it**. Each cost a shipped bug here.

### KEEP REGIONS AND THE EXISTING UNIT: building around a stone column (2026-09-29)

Under an existing roof the job often has something already standing in the
wall line (a stone-clad column, a chimney) that the room is built AROUND, with
glass on either side of it. Before this the composite drew frames straight
over it and the re-lock could never bring it back, because it sat inside the
structure mask. Two pieces fix the two halves, and a design without a trace is
byte-identical to before.

| Piece | What |
| --- | --- |
| Camera: **Keep object** | Under-existing only, once the capture is finished. The rep taps as many points as needed around each object, any number of objects, and drags or removes them afterwards. Stored as `_keep` in `wall_corners` (0-1 photo space), a list of polygons |
| `paste_keep` (replicate_service) | The photo back inside each polygon. On the composite BEFORE the model sees it (so it builds around stone it can see), on the free preview, and on every refine |
| `subtract_keep` | Cuts the polygons out of the re-lock mask, so step 8 ships the photo's own pixels there |
| **KEEP gap** (was the Existing unit) | A frame box's label toggles Frame/End <-> Keep, offered only under an existing roof AND once `hasKeepRegions(wallCorners)`. The width box is the object's width. Nothing built there, $0, comes off the wall's sq ft. See "KEEP IS A FRAME TYPE" below |

**KEEP IS A FRAME TYPE, NOT A UNIT (user, 2026-10-20).** The Existing unit
added units the rep never counted ("expecting 4 units on the wall"), so a keep
object now lives in a GAP: `WallSelection.frameKeep` (same indexing as
`frameWidths`), toggled by `toggleWallFrameKeep` from the frame box's label.
The 2D wall draws a hatched `KeepBlock` over that gap's frame pixels (never
moving a unit), `billedWallWidthIn` subtracts `keepInOf`, and the >3 ft frame
flag skips keep gaps. **The renderer payload turns each keep gap into an
`existing` unit** (`keepGapsToUnits` in wallDataForBackend), so scene.html,
`snapExistingToKeep`, the corner-pillar rule and the prompt needed no change
and draw exactly what the Existing unit drew. The picker no longer OFFERS
Existing; a unit already set to it (old drafts) still shows and still works.
`node tests/keep_frames.test.mjs`.

**THE CUT GOES IN AFTER THE GROW AND THE SHADOW UNION, AND THAT IS THE WHOLE
BUG TO AVOID.** `prepare_render_mask` grows the structure 64px. A polygon cut
before that is grown straight back over and the model's repaint of the stone
ships, while every helper-level test still passes. `tests/test_keep_regions.py`
measures the premise (an early cut IS regrown) and pins the order in
`generate_sunroom` structurally.

**Why this and not "trace where the panes go"** (the user's first idea, and it
was worth asking): traced panes live only in the photo, so the picture, the
quote, the contract and the 3D viewer stop agreeing, and it needs a second 2D
renderer that is not perspective-true. The config has to know about the gap,
and the Existing unit is that knowledge. The trace only supplies the pixels.

**Holds with the re-lock OFF.** Production runs `BACKGROUND_RELOCK=generate`,
so refines are not re-locked; `refine_render` pastes the keep regions back
unconditionally, and a generate whose re-lock did not run pastes them in its
own branch. A traced object is a promise to the rep, not a tuning knob.

The Existing bay, everywhere it has to be:

- **scene.html** draws no panel in it. The between-unit posts either side are
  its jambs, the kneewall run and screen horizontals break across it, and the
  bottom perimeter and top rail are SPLIT around it (a sill or header across a
  stone column stands in front of the thing being kept). Without a trace the
  gap shows the interior occluder; that is why the unit is only offered once
  something is traced.
- **server.js `doorSpots`** skips it, or the instruction's "N panel bays in
  view" counts a bay nothing drew.
- **prompt_builder**: `_visible_bays` skips it (every "every bay" claim is
  about what we build) and `_threshold_drawn` mirrors `hasNonDoor`, which also
  skips it.
- **Pricing is every unit that is NOT existing, added up, then rounded up to
  feet** (user, 2026-10-17). ONE `billedWallWidthIn(wall)` = wall less the
  existing bays, with widths from `builtUnitWidthsIn` (the drawing's own
  answer; typed frames are built and still bill). It feeds the wall line, the
  transom/kneewall add-on area and the underbuild charge. The quote line SHOWS
  the sum: `36″ + 36″ = 72″ (60″ existing not billed) × 96″ → 6 × 8 ft`.
  Checked on every saved design with an Existing bay: the totals were already
  this; only the wording and the frame case changed. **Its parameter type is on one line on
  purpose**: the pricing tests lift functions by matching to the first `}` at
  column 0, and a multi-line object type ends the match inside the signature.
- **A CORNER PILLAR is two existing bays that meet** (user, 2026-09-29): wall
  A's last unit and the front wall's first (or wall C's last and the front's
  last). `buildWall`'s `pillarEnds` then draws NO corner post there, in the
  composite and the viewer alike -- the pillar IS the corner. The rep traces
  the pillar once; each wall's bay snaps to its own face of the same trace.
- **EVERY horizontal breaks across an existing bay through ONE
  `runsOutside(wallW, existingSpansFt(wall))`**: sill, top rail, the
  under-existing eave beam, and the glass/solid fill above the header. The
  first pass split only the rails, and off `unitSpans` -- which start one fw
  in from the wall end -- so a pillar corner kept a 2in stub of sill and rail
  plus the eave beam running straight into it (user screenshot, 2026-09-29).
  `existingSpansFt` runs an end bay out to the corner. No existing bay gives
  one run `[0, wallW]`, so every other wall is drawn exactly as before.
- **The viewer's head bars** (`dims.heads`, built at the `startViewer` call)
  go on each wall that EXISTS and break across its existing bays via
  `existingSpansFt` / `runsOutside`. They used to be a fixed three, so a
  two-wall under-existing room showed a bar across the top of a third wall
  nobody configured.

What it does not do, deliberately:

- **Everything traced is drawn IN FRONT of the room.** Right for columns and
  chimneys in the wall line; wrong for a chimney INSIDE the new room behind the
  glass. Not built until a rep needs it.
- **The 3D viewer does not show the stone.** The trace is photo-space only; an
  Existing bay rotates as an empty gap.
- **Glass rooms only.** ScreenRoomBuilder has its own unit types and was not
  touched.
- **The rep sizes the Existing unit by hand** (user, 2026-09-29: "I would like
  the salesman to have to put in the width themselves"). Those widths are the
  PRICE and never change.

**THE BAY IS DRAWN ON THE TRACE, NOT WHERE THE TYPED WIDTHS PUT IT**
(`snapExistingToKeep`, server.js, 2026-09-29). Two answers to "where is the
stone" -- the typed unit widths and the trace -- with nothing making them
agree meant the photo pasted inside the trace covered the neighbouring units'
jamb posts: glass ran straight into the stone with no frame (50ed8f3e, a
36/60/36 wall, the trace sat over BOTH posts). Now `solveScene` back-projects
each trace through the solved camera onto the wall's PLANE (the plane the
frames are drawn in, so that extent is exactly what the picture sees), draws
the existing bay from the trace's left edge to its right edge plus ONE FRAME
WIDTH each side (the jamb posts straddle the divider), and rescales the units
between anchors to fill what is left in the rep's own proportions.

- **Drawing only.** Nothing reaches the price or `wallData`; `keepRegions`
  rides in the renderer payload (`_render_payload`, every caller) and nowhere
  else.
- **After wall C's unit reversal**, so every wall is in its own local-x order.
  Along-wall axis is world z for A and C, world x for the front wall -- the
  same slots `doorSpots` uses.
- **Fails soft per wall**: no trace, a trace behind the camera, or a neighbour
  that would end up under 12in -> the wall is drawn exactly as typed.
- **An existing bay at a wall END** stretches to that end rather than leaving
  a hole.

`node tests/test_existing_snap.js` builds its traces by PROJECTING known world
points through a known camera, so the expected extent is exact. Mutation-tested:
dropping the frame-width padding fails it. Verified on 50ed8f3e by a free local
render: both jamb posts clear the stone.

Measured free on session 50ed8f3e with a hand-traced polygon through
`comp_harness`: the stone shows in the composite, is black in the lock mask,
and an Existing bay on wall A's front unit leaves a pane on one side and the
front wall on the other. No paid render has been run yet.

`./venv/Scripts/python.exe tests/test_keep_regions.py`,
`node tests/keep_existing.test.mjs`.

### WHICH WAY A WINDOW OR DOOR SLIDES (2026-09-19)

The rep picks, per unit, which way each operable window and sliding door opens,
and can tap it in the 3D viewer to show the customer. Before this every sash was
drawn on the left with no way to choose.

| Piece | What |
| --- | --- |
| `SlideDir`, `DEFAULT_SLIDE_DIR`, `operableSideFor`, `unitSlides` | `useConfigureState.ts`. The type, the default, the ONE inversion, and which panel types even have a direction |
| `unitSlideDirs` on a wall, `toggleUnitSlideDir` | per-unit state and its setter. No catalog, no width change, so unlike the door style it cannot restructure a wall |
| `unitSlideSides` in the payload | the SIDE, resolved by the app so the renderer owns no second copy of the inversion |
| `slide_side` per unit (server.js) | absent resolves to `"left"`, which is what every wall saved before this drew |
| `xRight` (scene.html) | which local-x direction is the VIEWER'S right, per wall slot |
| `markSlider` / `SLIDE_UNITS` | bookkeeping only. Registers what can open; adds no geometry |

**TRAVEL IS STORED, SIDE IS SENT, AND THEY ARE OPPOSITE.** A sash sitting on the
left can only open by running right. The app stores TRAVEL because that is what
the rep says out loud ("this one slides left") and what the animation shows; the
renderer is sent the SIDE because that is what it draws. `operableSideFor` is
the only place that inversion exists, and picking the wrong one of the two to
store is the kind of thing that reads correctly in every review and comes out
mirrored on the glass.

**`xRight` IS THE THIRD MEMBER OF THE `outwardZ` / `houseAtLocalZero` FAMILY,
and it exists for the same reason.** `mirrored` does not answer "which way is
the viewer's right" either. Composing each transform:

| slot | transform | local +x maps to | outside | viewer's right | xRight |
| --- | --- | --- | --- | --- | --- |
| bSpec (wall A) | `rot.y=-PI/2` | world +z | -x | +z | **+1** |
| cSpec (front) | `rot.y=PI`, `scale.x=-1` | world +x | +z | +x | **+1** |
| dSpec (wall C) | `rot.y=PI/2`, `scale.x=-1` | world +z | +x | -z | **-1** |

So the FRONT wall is +1 despite being `mirrored`, and the far side wall is -1.
Independently confirmed by the units-reversed fix: `test_wall_c_order.js` puts
wall C's leftmost-drawn door at t>0.66, i.e. HIGH local x — which can only be
true at the same time as "the rep drew it leftmost" if local +x runs leftward
there. Told to each slot explicitly, never inferred.

**THE DEFAULT ON WALLS A AND B IS BYTE-IDENTICAL. WALL C DELIBERATELY IS NOT.**
Measured by dumping every mesh's world matrix from the current scene.html and
from a pre-change copy: with no `slide_side` anywhere, the only meshes that move
are at wall C, 30 of 154, and a wall with no operables is identical everywhere.
That is the CORRECTION, not a regression — wall C's sashes were previously drawn
on the opposite side from A and B, because every wall hardcoded the sash at low
local x. Same family as its door handle facing into the room and its units
reading backwards. An existing design with operables on wall C will render those
sashes on the other half from now on.

**THE VIEWER BUILDS THE DOOR LEAF; THE COMPOSITE DOES NOT.** Tapping an operable
or a sliding door runs its panel open and LEAVES it open; the next tap shuts
it (520ms, easeInOutQuad, user 2026-09-19). It used to open, hold and close
itself, which had the customer looking at a shut door again before anyone
could say a word about it. The viewer also cuts the unit's ONE main glass box
back to the fixed half first: the composite draws a single pane across the
whole opening because nothing in a still image slides, so the sash ran aside
and revealed glass that had never moved. An operable's sash is real geometry in
both, so the viewer just moves it. A sliding door has NO proud leaf in the gpt
composite — it is two panes, a centre stile and a pull, and that geometry has
been the hardest thing in this pipeline to get the model to draw at all. Adding
a leaf so the viewer could animate it would be paying for the viewer with the
render, so `markSlider` DESCRIBES the leaf and `startViewer` CONSTRUCTS it.
That also keeps the viewer's parity rule intact: no `if (VIEWER)` in the build
phase, which `test_viewer.js` enforces.

**AND THE PULL HAS TO GO WITH THE LEAF** (user, 2026-09-19: "the door handle
stays attached to the frame, not the one sliding"). A direct consequence of
the paragraph above: because the gpt door has no proud leaf, `buildPanel`
draws the C-pull onto the PANEL group, and `startViewer` then builds the leaf
as a NEW group — so the door slid open and left its handle floating on the
jamb. At rest it looks perfect, which is why it survived the first build; only
the animation exposes the parenting.

The handle is REPARENTED, not rebuilt: `markSlider` returns its entry so the
door can hang `pull` on it, and the viewer does `grp.add(e.pull)` one line
after `e.moving = grp`. That is exact rather than approximately right — both
were children of the same panel and `grp` sits at the origin with no rotation
or scale, so the handle's local transform is already its transform inside the
leaf. Building a second handle on the leaf and hiding the first would double
geometry the composite is tuned around, for nothing. Composite unchanged: the
build phase adds no mesh, only a field on the SLIDE_UNITS entry.

**The pull sits ON the moving leaf's outer stile, proud of the leaf** (user,
2026-10-20: pulls "go into other frames"). It was 2.2 fw from the wall edge
at `tube + 0.03` deep: the 1.4 fw-wide C sank into the jamb (which runs to
sfw, ~2 fw), and the viewer's leaf frame (face at D/2 + 0.11) swallowed it.
Now `sfw + 0.9fw + 0.1fw` in from the jamb at `D/2 + 0.11 + tube`, and the C
is mirrored on a right-hand pull so it opens toward the jamb on both.

**SUPERSEDED 2026-10-28: THE COMPOSITE NOW DRAWS THE LEAF STILE AND THE PULL
IS CENTRED ON IT** (user screenshot: a black pull "directly on the glass").
The 0.9 fw stile above existed only in the VIEWER's leaf, so in the composite
(and the AI render) the pull floated over bare glass. Now: a `SLIDE_STILE`
(2 fw, ~4in) frame-coloured stile beside the jamb on the moving side, the C
narrowed to 0.6 of its width and its drawn ARC centred on the stile (a C's
stroke sits off its own centre), and standing just proud of the stile
(`0.012 + 0.8D + tube`): further out, a wall seen at an angle slid it off the
stile in the picture. The viewer moves that same stile into its leaf
(`e.stile`, drawing no second outer stile) and the pull out to `e.pullZ`, the
leaf's face. Checked with a magenta probe on 27237039 (pull inside the stile)
and pinned in `test_slide_dir.js` on all 3 walls both ways (mutation-tested:
`SLIDE_STILE = 0.5` fails). The prompt now says "a small dark C-shaped pull on
the frame at the sliding panel's outer edge" (was "on the left panel", wrong
for a right-sitting leaf and pointing at the glass); unmeasured against
gpt-image-2.

`test_slide_dir.js` pins it both ways, because either alone passes with the bug
half-present: STRUCTURALLY that the pull hangs off `e.moving`, and
BEHAVIOURALLY that after a real tap it has moved by the same DELTA as the leaf.
Deltas on both sides — a world position carries the wall's own transform and
two of the three slots are drawn with `scale.x = -1`, so absolute positions are
not comparable. Comparing one against the other is how that assertion was
first written, and it failed against a correct fix. Mutation-tested 2/2.

Three smaller things that are load-bearing:

- **The tap is what is left over after orbiting.** One pointer, moved under 8px,
  released within 500ms. Anything else is a drag or a pinch.
- **A tap PICKS THE UNIT, not the mesh.** The raycast walks UP from whatever
  rail or pane it hit to the panel group, because a rep aiming at a window lands
  on its FIXED half about half the time and nothing would happen.
- **A second tap mid-travel is ignored, not restarted.** Re-triggering makes the
  panel jump back to closed, which reads as a glitch at the exact moment the
  customer is watching it.

In the configurator the arrow sits ON the unit in the wall drawing and flips on
tap, with the non-moving pane dimmed. It is the ONLY control: the per-unit
editor's two-button "Which way it slides" row was removed (user, 2026-10-20).
The editor's door styles sit in ONE row (3 on a 4", 4 with French on a 6")
and no longer carry a "split" badge. The arrow is absolutely positioned so it cannot push
the panel sections around — that canvas is a scale drawing and a control that
changed the layout would make it lie.

**The prompt says NOTHING about slide direction, on purpose.** The composite
draws it and the rest of this file's hard-won rule is that naming a thing in the
instruction is how it gets invented or moved. Nothing here needs the model's
help.

Checks: `node tests/test_slide_dir.js` stands a camera square-on OUTSIDE each of
the three walls and measures which side of its own unit the sash projects to,
for both directions and both unit types, plus that an absent `slide_side` draws
exactly what "left" draws. Mutation-tested 4/4, including removing wall C's -1.
It also pins the two things the rep reported on the first build: the kept
glass is half-width and sits on the side the sash travels TOWARD (measured in
panel-local x, so no handedness comes into it), and a real tap through
`__playSliderAt` leaves the panel at full travel once the slide has finished,
with the next tap back at 0.
`node tests/slide_dir.test.mjs` covers the app half.

### The 3D VIEWER (2026-09-16) — the big one

The rep can rotate the configured structure in 3D, full screen, straight from
the configurator ("See in 3D") or from the composite preview ("Rotate in 3D").
Drag to orbit, pinch/scroll to zoom, and **Reset view**.

**THE "INSIDE" BUTTON IS GONE** (user, 2026-09-22: "its not needed"). It put the
camera at the house wall looking out through the front. The drag already takes
the customer round and into the room, and it was a third control on a bar the
rep is reading mid-sentence. **scene.html still answers `{sunroom:"inside"}`**,
tuning and all, so this is one `<Button>` in SceneViewer away if it is ever
wanted back — which is why the handler was left rather than deleted for the sake
of a renderer deploy. It exists because the composite shows the room from exactly one
place — wherever the rep stood — so the third wall and the inside can never
appear in it.

**It is the SAME `scene.html` the composite renders through.** That is the whole
design, and it must not change: one geometry, one set of build functions, no
second sunroom to keep in step.

| Piece | What |
| --- | --- |
| `solveScene()` (server.js) | Split out of `render3D`. Parse config, solve the camera, auto-fit the footprint, rescale the wall specs, build the payload. Milliseconds, NO browser. Both `/render` and `/scene` call it |
| `POST /scene` (renderer) | The viewer's payload: same solve, photo stripped, `viewer: true`, plus `clipPlane`. No Puppeteer, no queue — safe to call on every open |
| `GET /scene.html` (renderer) | The page itself, served not copied. A copy in the web bundle would be a second geometry |
| `POST /generate/scene`, `GET /generate/scene.html` (API) | Authenticated relays, so the renderer stays OFF the public network — it has no auth of its own and `/render` spawns a browser for anyone who asks |
| `components/SceneViewer.tsx` | Fetches both, injects the payload into a sandboxed `srcDoc` iframe, drives it by `postMessage`. WEB ONLY (reps are on the web app; native would need `react-native-webview`) |
| `startViewer()` / `viewerLook()` (scene.html) | Orbit, snap-back, and the look pass. Runs AFTER the structure is built and returns before any export pass |

Rules that keep it safe, all of them load-bearing:

- **The composite is byte-identical.** Verified across three scene
  configurations — composite and all three masks — after every change in this
  work. `tests/test_clip_plane.js` pins that `render3D` never reads `clipPlane`
  or `viewer`, and that both routes go through the one solve.
- **Snap back is EXACT**, not an approximation: the solved camera is in the
  payload, so Reset restores the viewpoint the composite was rendered from.
- **Every VIEWER branch in the BUILD phase only ever skips work** — no photo, no
  interior occluder, no mask passes, no 2D roofline clip. `tests/test_viewer.js`
  fails if one starts changing what is built. The look pass is separate and runs
  after the build, where changing materials is fine.
- **Horizontal drag GRABS the room** (user, 2026-09-17): drag right and the near
  corner follows your finger. Vertical is unchanged.

**TWO FREE LOOKS, AND THE REP PICKS ON THE CONFIGURATOR (user, 2026-09-22).**
**Both are on EVERY step since 2026-10-22** (user): "See in 3D" sits beside
"See it on the photo now" in the footer's small row, web only; the last step
keeps its own pair of tinted buttons.
The viewer used to be reachable only THROUGH the composite: render the photo
composite first, then press Rotate in 3D. So the quick look cost a Puppeteer
render nobody had asked for. The last step now offers both, side by side in
their own row, under one line saying which answers what — the whole point is
that a rep glancing at the footer can tell them apart.

- **They are ONE screen.** `handleGenerate` takes a destination
  (`"preview" | "scene" | "generate"`) and the 3D one pushes `/preview` with
  `view=3d`. That screen already owns the photo upload, the param -> config
  mapping and the viewer; a second host would be a second answer to "which
  config is being shown", which is the drift this file collects everywhere
  else.
- **`view=3d` SKIPS the composite rather than hiding it.** BOTH ways into
  `previewComposite` — the module cache and the fresh render — return early, so
  the 3D look is one photo upload plus the millisecond scene solve. That is the
  entire difference between the two buttons, and it is the thing that fails
  silently: hide the composite instead of skipping it and the button still
  works, just slowly. `tests/session_revisit.test.mjs` pins it structurally.
- **It still uploads the photo.** `render_scene_payload` needs the photo's
  DIMENSIONS, because the camera solve is in photo pixels. Not skippable.
- **Done goes BACK to the configurator** on the 3D route. The preview screen
  underneath has no composite on it there, so closing onto it would leave the
  rep on an empty page with a blocked Generate button.
- **Only `"generate"` creates a session row**, unchanged: both free looks pass
  `create: false`, which is what keeps an "Untitled Configuration" out of the
  list.
- **Web only**, gated exactly as SceneViewer is.

**BOTH FREE LOOKS ARE WARMED WHILE THE REP CONFIGURES** (user, 2026-10-26:
"make these instant ... like switching tabs and it was already ready").
Measured first: `POST /generate/scene` 2.2s and `/generate/preview` 3.1s in
the production HTTP log, and 1.2s of the scene's was `prepare_photo`
re-downloading and re-encoding the house photo on EVERY open. Two halves:

- **Server: `prepare_photo` is `lru_cache`d by URL** (16 entries, per
  process). Photo URLs never change content (each upload has its own name;
  the draft-<localId> overwrite has never actually replaced its object).
  `tests/test_prepare_photo.py` pins one fetch for two opens.
- **Client: `services/previewWarm.ts`** holds ONE cache each for the uploaded
  photo, the composite (latest design only), the solved scene, scene.html and
  the r186 bundle (`viewerThree` moved here from SceneViewer). configure.tsx
  calls `warmLooks` 1.5s after the design stops changing, web only, focused
  only, and only once `canPreview` passes, with the SAME params the buttons
  send (`buildGenerateParams` + the capture, through `lookConfig`, which
  preview.tsx now uses too, so the keys match). preview.tsx and SceneViewer
  read through `durablePhoto` / `compositeFor` / `sceneFor` / `viewerPage`.
  Every key is the full payload, so a change misses; failures are never
  cached; "Try again" passes `fresh`. `tests/preview_warm.test.mjs`
  (mutation-tested).
- **The composite warm is a real Puppeteer render per pause** (free, no AI),
  which is why it waits for 1.5s of stillness and holds only the latest one.
- **NOT instant: the iframe build, and that is now a DECISION.** Opening
  still parses the 1MB r186 bundle inside a fresh srcDoc iframe and builds
  the scene. **A prebuilt, hidden viewer was BUILT AND REMOVED the same day**
  (user, 2026-10-26: "go entirely back to how it was"). A srcDoc frame shares
  the page's thread (iPad Safari has no out-of-process frames), so building
  it in the background froze the configurator: measured on an Intel Iris Xe,
  1.6-4s for the first build and 0.35-0.7s per rebuild, even after waiting
  for a quiet screen, a non-blocking compileAsync and swapping designs into
  one live frame. **Do not rebuild it without asking**; the only real fix is
  OffscreenCanvas in a worker, a large refactor of scene.html. One finding
  worth keeping: the AO path's doubled shadow puddle uses `o.clone()`, which
  deep-copies userData through JSON and PNG-encodes the mask material's
  canvas texture, about 1.4s of every viewer open (reverted with the rest;
  a shallow copy fixes it). And headless Chrome on the real GPU
  (`--use-angle=d3d11`) drops the AO chain even on a plain build, so it
  cannot judge AO; SwiftShader can.

**Under-existing works in 3D, and the trace alone could not have done it.** Those
walls are built deliberately TOO TALL and `applyUnderExisting` hides the excess
by painting the photo back over it — exact for one camera, meaningless for any
other. THE TRACE CARRIES NO DEPTH: every plane that misses the camera centre
meets all those rays in exactly one point each, and those points are always
coplanar, so least squares over back-projected vertices fits ANY plane you hand
it. (Written that way first; the round trip caught it.) What pins it needs no
fitting at all: the walls were BUILT to a height, and the cut is that height,
LEVEL — `camParams.solvedHeight`, handed to the viewer as one `THREE.Plane`.
A two-height version that sloped from the header up to the roof edge shipped
first and tapered the side walls; see below. `underExistingClipPlane` in
server.js; `node tests/test_clip_plane.js`.

**THE PLANE SHIPPED UPSIDE DOWN AND THE ROOM WAS THE PART BEING CLIPPED**
(user, 2026-09-18: an under-existing session's 3D view was two thin dark lines
in an empty sky). THREE.Plane clips away the half-space where the signed
distance is NEGATIVE and keeps the positive one, so the plane has to be written
with the ROOM on its positive side — normal pointing DOWN, `[0, -1, 0]` with a
POSITIVE constant. It was written the other way up, which keeps the sky and
throws the sunroom away; all that survived was the top strip of the over-tall
build, which is exactly the L of thin lines the rep saw.

Two things let it through, and both are worth remembering:

- **The convention was recalled, not measured, and it was recalled backwards
  into the test as well** — `test_clip_plane.js` literally commented "Negative =
  the half-space THREE.Plane keeps" and asserted the floor scored negative. A
  test that encodes the same wrong belief as the code passes forever. Probe it:
  a box spanning y 0..10 clipped by normal `(0,1,0)` constant `-5` keeps its TOP
  half under r128.
- **`test_viewer.js` only asserted the cut REMOVED something** (`after < before`,
  plus a 2% floor). An inverted plane removes strictly more, so it sailed
  through. The bound is now on how much is KEPT (`after > before * 0.5`,
  measured 83.6% -> 62.9%), which is the thing the feature is actually for.

**THE CUT IS ONE LEVEL HEIGHT: THE HEIGHT THE WALLS WERE BUILT TO** (user,
2026-09-19: "the top walls go from taller at the B wall side to shorter going
back along the A or C walls -- it should be the same height everywhere"). This
supersedes the 2026-09-18 version below, which made the plane SLOPE and is what
the rep was looking at.

`underExistingClipPlane` is now four lines: level, at `camParams.solvedHeight`.
That is the wall height in BOTH under-existing paths, by construction, and
nothing has to be re-derived:

| | `solvedHeight` is | the walls | the cut |
| --- | --- | --- | --- |
| no usable roof-edge clicks | the HEADER | carry a full extra storey (`UE_FILL`) | removes it |
| clicks accepted | the ROOF EDGE (`wallsToRoofEdge` raised it) | stop exactly there, no fill | has nothing left to take |

**Why the slope was wrong, and it is the SAME bug as 2026-09-02 one dimension
over.** On the roof-edge path the walls are LEVEL at the roof edge, so a plane
running back down to the header cuts a WEDGE off each side wall that widens all
the way to the house. That is verbatim the earlier report on the 2D clip ("top
corner of wall C cut off, going diagonal up into the existing roofline"), whose
fix is the rule to reuse: **AN EAVE IS LEVEL**, so the roof edge above a house
corner IS the drawn top corner. The 2D clip has used the drawn corner since
then; the 3D plane re-introduced the taper by keying its house end on the
header.

It also closes a hole the sloped version had: it re-derived the edge height
from `roofPts` INDEPENDENTLY of whether `wallsToRoofEdge` had accepted those
same clicks, so a mis-click rejected as "not a roof" (outside the
`h > solved && h < solved * 1.5` window) still tilted the cut up to a height
nothing was ever built to. One number, one decision.

**EXCEPT A WING ROOM, WHERE THE CUT FOLLOWS THE ROOF** (user, 2026-10-19,
session b19fc1b5: solid wings on A and C showed as an empty grey gap in the
composite and were missing from the 3D view). Two causes, one per view:

- **Composite: the wing fill is drawn ONLY under `UE_FILL`, and noise was
  switching it off.** Since roofFit (2026-10-05) the roof-edge taps are fitted
  LEVEL with the house tops, so they always read back within a few hundredths
  of the header (7.02 vs 7.00 here). `h > solved` treated that as a real raise,
  set `wallsToRoofEdge`, and UE_FILL went off, so whether a capture drew its
  wings was a coin flip on the noise. The raise now needs `h > solved * 1.03`,
  the mirror of the 3% agreement band already below the header. 50ed8f3e
  (9.14 vs 9.00) flips too and renders the same, because its roofline sits on
  the wall tops.
- **3D: when the walls stay at the header and the trace is higher at the
  house, the cut slopes** from that height at z=0 to the header at the front
  (`camParams.houseRoofHeight`, set in solveScene only when NOT
  `wallsToRoofEdge`, from `threeWallTrace`'s `houseTops`: the tap nearest Top
  A/Top C that is not a front corner). That is not the 2026-09-19 taper: there
  the walls were built level to the roof edge, here they stop at the header
  and the wedge above it IS the wing. startViewer's head bars already follow a
  slope. A gable-shaped existing roof (wing on the front wall) is still level.

`node tests/test_clip_plane.js`, `node tests/test_three_wall_trace.js`
(b19fc1b5's real trace), mutation-tested 2/2.

**`camParams.headerHeight` IS GONE.** It existed only to feed the sloped
plane's house end; with the cut level, nothing read it and it was write-only
state riding out to the browser in the payload. The ordering guard that pinned
the stash before the raise went with it — there is no ordering left to get
wrong.

**A member centred on the cut is still half above it**, and on the roof-edge
path the cut lands exactly on the wall tops, so the slim eave beam
(`box(wallW, fw * 0.6, ..., y = wallH)`) and the units' top rail are halved.
That is NOT what the slope was for and lowering one end of the cut is not how
to fix it: the head member below covers it, in the same section
(`dims.headT` is that beam's own `fw * 0.6`) and drawn proud of the glass, so
the top of the room reads as a header beam.

**The viewer needs its own HEAD MEMBER, because a 3D one cannot be built with
the wall.** The walls run PAST the roofline on purpose, so anything at the top
of them is above the line and goes with the excess -- which is why
`applyUnderExisting` strokes one in 2D along the traced line, and why the
frames read as "sagging" before it did (2026-09-02). The viewer runs no 2D
pass, so the top of the room was raw glass and sliced framing. `startViewer`
builds three real bars ON the plane, hung a hair under the cut so the clip
keeps them, and the HOUSE side gets none -- the room meets the siding there and
that edge is not a roofline, which is exactly where the 2D stroke stops too.
It still handles an arbitrary SLOPE even though the server now only sends level
planes: that is three lines, it is tested, and a traced roofline is exactly the
kind of thing that could legitimately slope later.

`node tests/test_clip_plane.js` pins one level height at all four corners,
that the normal has no x AND no z component (the taper is a z component, and
no behavioural check on a single wall would catch it), the sign, and
STRUCTURALLY that the function never reads `headerHeight`, `heightAtPlaneZ` or
`roofPts` again. Mutation-tested 5/5. `test_viewer.js` still checks the head
members against a LEVEL and a SLOPED cut -- a level cut cannot catch a flipped
rotation, because a horizontal bar is the same either way up.

**An under-existing viewer is OPEN AT THE TOP, and that is a DECISION**
(user, 2026-09-18). `buildRoof` is gated on `!underExisting`, because the
customer's own roof is already in the photo, so `viewerLook`'s clone-the-roof
ceiling finds nothing to clone and the room has no ceiling. A white slab on the
clip plane was built and REJECTED: the cut IS the customer's existing roofline,
and drawing a surface on it puts a roof in the picture that nobody is building.
Do not re-add it.

**The viewer surfaced four modelling bugs that the single composite angle hid**,
three of which affect renders — see "Members and the roof" below.

### Renderer realism (2026-09-17)

The viewer inherited the COMPOSITE's materials, which are tuned to be legible to
an image model rather than to look like a sunroom. That is why it read as
painted. `viewerLook()` fixes it **viewer-only**:

- A real environment with a SUN DISC, used as `scene.environment` only — the
  backdrop stays plain on purpose (user: no world, no scenery). The composite's
  env is a 64x512 gradient with no sun, so glass had nothing to make a highlight
  from and every pane returned the same wash.
- A directional key with soft shadows replacing the composite's flood (which
  exists to keep white frames white for the tone-match, and is what removes every
  shading cue). A modest ambient stays: surfaces the key cannot reach render
  BLACK without it, which is what turned the eave overhang into a black wedge.
- Glass gets a tight specular. **Do NOT touch its colour** — the panes are built
  at `0x2b4754`, a dark teal, which is what makes them sit below the white
  frames. Overriding it with a "nicer" pale blue took glass from ~120 to ~185
  luma and turned every pane frosted; three rounds of tuning exposure and opacity
  after that were only compensating for that one mistake. Turning
  `envMapIntensity` up to 1.0 then washed them out again — the SAME failure
  AGENTS.md already records from the Canny era, reproduced from scratch.
- **The roof is LIT here.** In the composite it is `MeshBasicMaterial` — unlit —
  because the warm rig washed real asphalt to a light tan and the eave became a
  bright tan line that read as trim. An unlit surface has no shading at all, so a
  hip, a slope and a ridge all return one colour, which is most of "the roof
  looks flat". The viewer has no tone-match to protect.

**THE REALISM PASS (user, 2026-10-20: "I just really want a realistic
sunroom", not a better sky or ground).** Before it the glass was a pale sheet
you could not see into and every face of a white frame was the same value.
All of it lives in `viewerFinish` (one object's finish, called on the built
room AND on the sliding-door leaves startViewer builds later, which were
otherwise opaque teal among clear panes), `glassFresnel` and `viewerShingles`.
The composite's only change is an inert `userData.isFrame` tag on frameMat.

- **Glass is Fresnel.** Opacity 0.5 head-on rising towards 1 as the view
  grazes the pane (a shader patch before `output_fragment`), env 0.95, and the
  DIFFUSE part of its lighting cut to 0.4. That last one is not touching the
  colour: the tint stays, it just stops being lit like paint, which is what
  washed panes pale. One fixed opacity can only be see-through OR reflective.
- **Frames are painted aluminium**: dielectric, roughness 0.38, env 0.6, so the
  top, face and return of a mullion take three values. Hemisphere 0.55 -> 0.3
  and ambient 0.22 -> 0.08 (key 1.5 -> 1.7): with the old fills the wall in
  shade came out as white as the wall in sun. **Bronze is lit at `0x0d0b09`,
  roughness 0.3, env 1.1**, because r128 reads hex as LINEAR (`0x2a2420`
  rendered greige at 158) AND because a dark surface gets its shape from
  REFLECTION, not shading: at `0x090807`/rough 0.45 every face was the same
  near-black (user, 2026-10-20: "a bronze build, everything just looks dark
  all the way across").
- **The sun is `(-12, 30, 34)`: the front wall square-on, wall A raking, wall
  C in shade** (user, same day: white "screaming at you"). At `(-22, 30, 26)`
  the side and front walls took it at nearly the same angle, so the two walls
  the viewer opens on came out the same white (p99 232, ACES's shoulder) and
  the room read flat. The env sun disc (`sx`, `sy` in the viewer sky) moved
  with it; change one, move the other.
- **Every opaque standard-material mesh casts and receives**, and the key light
  is aimed at the room with its shadow box fitted to it (it was a fixed 80 ft
  square, a quarter of the map for a 20 ft room). Transparent and unlit meshes
  are skipped: the contact-shadow puddle took shadow acne as a moire square.
- **Viewer shingles**: dimensional tabs, per-tab tone, granules, a course
  shadow and a bump map, same 7-course tile so the source map's repeat carries
  over. The composite keeps its plain courses (tab joints there made the AI
  paint "crimpled" shingles).

There is no house behind a 3-wall room, so you see the backdrop through the
glass. **That is a decision** (user, 2026-10-20: "No house wall"; confirmed
2026-10-21, since a generic house would not be the customer's). Judged by
rendering scene.html in puppeteer with a viewer payload and reading the frames,
before and after.

**THE BACKDROP IS A STUDIO, NOT A WORLD** (user, 2026-10-21: the flat blue and
flat green plane looked "completely basic"; keep it simple, focus on the room).
In `startViewer`: the SKY is a CSS `linear-gradient` on the canvas (deeper blue
overhead, haze low), the canvas clears transparent on both paths; the GROUND is
a lawn disc (faint patches + fine grain, no dots: bigger dots read as polka
dots) whose alpha fades from ~1.2x the room's span out to 8x, so there is no
plane edge or horizon line (a short fade read as a hilltop). **The AO canvas is
`premultipliedAlpha: false`** (`fxCanRun`, same half-float test): postprocessing
hands over straight alpha, and on a premultiplied canvas the fade's faint pixels
were ADDED to the sky as a white band. The plain path stays premultiplied.
Judge it with `page.screenshot`, not `__snap`: the snapshot has no CSS sky.
**THE TRANSPARENT GROUND DRAWS BEFORE THE GLASS** (user, 2026-10-26: some
panes "go fully solid blue" at certain angles, snapping, worst from behind).
The lawn is transparent (its fade), so three sorted it among the panes by
OBJECT CENTRE distance; from the house side the room's centre is nearer than
the far wall, the pane drew first and wrote depth, the lawn behind failed the
depth test, and the pane showed its tint over an empty canvas. The sort flips
in one frame, hence the snap. `ground.renderOrder = -2` and the shadow
puddle -1 (it is 1 in the composite, which here hid it behind every pane);
viewer only. Anything new that is transparent and sits BEHIND glass needs a
negative renderOrder too. Reproduced and checked by orbiting the real viewer
in puppeteer; `test_viewer.js` pins it (mutation-tested).

**THE VIEWER RUNS three.js r186 WITH AMBIENT OCCLUSION; THE COMPOSITE STAYS ON
r128 (2026-10-20, Phase 2 of `docs/3D_VIEWER_REALISM_PLAN.md`).** AO (N8AO,
half-res "Medium", radius 1 ft, intensity 2.5) is the soft darkening at every
joint, and it needs r137+, while the AI pipeline is tuned on r128 to the pixel.
So scene.html still loads r128, and ONLY the viewer swaps it:

| Piece | What |
| --- | --- |
| `sunroom-app/scripts/build-viewer-three.mjs` | esbuild: three 0.186.1 + postprocessing 6.39.5 + n8ao 2.0.1 (pinned devDependencies) into ONE classic script, `public/viewer/three-viewer.js`, that sets `window.THREE` and `window.VIEWER_FX`. r186 ships ES modules only, and a module script runs after the inline classic one, so it cannot just be imported. Rebuild after changing any of the three versions |
| `SceneViewer.tsx` `withViewerThree` | fetches that file from the app's own origin and INLINES it in place of the r128 tag (the frame is a null-origin srcDoc). Only when the page contains `VIEWER_FX`, so an older renderer is never handed r186. A failed fetch keeps r128: same viewer, no AO |
| `startViewer` | `EffectComposer` -> RenderPass -> N8AO -> SMAA + ACES tone mapping, behind `window.VIEWER_FX`; a composer that throws is dropped for good and the plain render carries on |

Five things it needed to look the same on r186, each of which fails silently:

- **`ColorManagement.enabled = false`** (in the bundle). r128 read a hex as
  LINEAR; r152+ reads it as sRGB, and every tuned material would shift.
- **`LS` = PI on r155+** multiplies every viewer light: r155 dropped the legacy
  PI scaling. The bounce light gets decay 0 there, which is what r128 gave a
  distance-0 point light.
- **`srgbTex()`** sets `.colorSpace` as well as `.encoding`; on r128 the second
  line does nothing, so the composite is unchanged.
- **The Fresnel glass hooks `opaque_fragment` OR `output_fragment`** (renamed in
  r154). Hook the old name only and the glass silently goes back to a flat sheet.
- **The SKY stays out of the tone mapper**: in the AO path the canvas clears to
  transparent and its CSS background is the sky. A colour background is never
  tone mapped on the normal path; through the chain ACES turned it lavender grey.
  And the contact-shadow puddle is drawn TWICE there: it blends in linear light
  before tone mapping, where a 50% overlay barely shows (229 -> 216 against
  229 -> 169).

**A GPU THAT CANNOT RENDER TO HALF-FLOAT TARGETS SHOWED ONLY THE SKY** (user,
2026-10-21: the owner's Surface; his iPad and the dev machine were fine). The
AO chain renders into `HalfFloatType` targets, which need
`EXT_color_buffer_float` or `_half_float`. Without them nothing throws: the
framebuffer is incomplete ("Attachment is not renderable" in the console), the
canvas stays TRANSPARENT, and since the sky is the canvas's CSS background,
the rep sees an empty blue screen. Ctrl-Shift-R cannot fix it. Two guards:
`canRunViewerFx()` in SceneViewer keeps such a device on r128 (no AO, same
viewer), and inside scene.html `floatOk` skips the chain while a first-frame
pixel probe (5x5 readPixels, all alpha 0 = drew nothing) drops it for any
other silent failure and restores the opaque sky. Reproduced and tested by
hiding those extensions in puppeteer (`test_viewer_r186.js`, both the honest
and the lying GPU; mutation-tested on the probe).

`node tests/test_viewer_r186.js` serves the bundle in place of cdnjs and checks
r186 is running, AO is on, the sky is exact, the Fresnel hook matched, a door
swings and a slider slides on a real tap, the under-existing head bars draw,
and that scene.html still contains SceneViewer's `R128_TAG` verbatim (change
the tag and the swap stops with nothing on screen). Mutation-tested 3/3. It
FAILS if the bundle is missing. Every other renderer test still runs r128.

**A Python patch that opens scene.html with the default encoding and then
fails mid-write TRUNCATES IT TO ZERO BYTES** (2026-10-20, recovered from Codex
Code's file-history checkpoint). The Windows default is cp1252; the first
non-cp1252 character in new text throws inside `write` after `open(..., "w")`
has already emptied the file. Read and write with `encoding="utf-8"`, write to
a `.tmp` and `os.replace` it.
- **A ceiling and a floor**, neither of which the composite ever needed. The
  ceiling is a CLONE of the roof's own geometry (re-deriving the slope would
  repeat buildRoof's studio/gable and alongX decisions, and one backwards puts
  the ceiling through the roof) at `DoubleSide` — a gable's two slopes wind
  opposite ways, so `BackSide` gave one white panel and one bare shingle
  underside split at the ridge. The floor exists so glass has a room behind it
  instead of a void.
- The gable backing plate is TAGGED and dropped in the viewer, same as the
  interior occluder: it stops sky bleeding through the gable glass into the AI's
  input and only works from the composite's one viewpoint.

### Members and the roof — geometry fixed (2026-09-17)

All of these change the COMPOSITE and were measured on it.

- **The roof has THICKNESS.** Ridge, eaves and rakes on all three branches, via
  `edgeBar()` + `roofEdgeMat()`. The bars are UNLIT and DARK, and that is the
  entire safety argument: the "tan line outlining the roof" that deleted the
  studio's front fascia over three rounds in 2026-07-21 was a WHITE board the
  warm rig washed light. Measured: AB 1403 px changed (0.23% of frame, 64%
  darker, mean 124.4 -> 112.6), BC 2369 px (0.39%, 51% darker, 117.2 -> 114.4),
  biggest single brightening +67 — nothing reaching the 200s the old strip hit.
  NO bar where the studio meets the house; the roof dies into the wall there.
- **The king post stands under the RIDGE.** It was whichever pane divider fell
  nearest the peak, promoted to king width — and the mullions sit on the unit
  dividers, so with an odd unit count none lands at centre and the beefy post sat
  off to one side with the rake boards meeting above nothing.
- **The gable rake boards sit BELOW the roof, not through it.** They were centred
  with their midline on the slope line, which is where the roof surface is, so
  half of each board's height stood proud. Offset along the slope's NORMAL, so
  the board stays parallel and its top edge lands on the line. 1285 px changed,
  87% lighter — the board moving off the shingles and onto the gable glass, where
  a real frieze belongs.
- **A wing's HOUSE END carries the wall's end post up to the roof** (user,
  2026-10-28: a screen room's side wall showed its end post stopping at the
  wall top under a framed wing, in the 3D viewer and the preview). buildWing's
  `endPost` = `{w: endFw[house end], y0}`: the post's own width, starting
  where it stops (`cornerH`, or `wallH` above a pentagon flat base) so the two
  share no volume, up to just under the roof. Glass and screen alike; changes
  the composite at the house end of every studio wing.
  `node tests/test_wing_end_post.js` (both side walls, mutation-tested).
- **No member stands PROUD of the slope it meets.** A member with a sloped top
  has WIDTH and the roof falls away across it; sized from its centreline, its
  downhill top corner ends up above the shingles. Worst at the king post and peak
  cap, which sit on the apex with the roof dropping on BOTH sides. One rule in
  three places — gable mullions, peak cap, studio wing verticals — take the roof
  height at the member's LOWER edge.
- **The kneewall band butts the corner post.** Units already start at
  `curX = fw` and the run added `sfw` on top, and the two insets STACK: measured
  with the colour probe at post inner face 2.00in, band start 6.00in, a 4in gap
  of bare frame at every outer corner. Ending at `structFw` is NOT the old
  flush-at-zero that let the repaint carry siding round the corner — it stops ON
  the post, which is still drawn proud of the band.

### What else changed 2026-09-14 → 17

- **ONE DESIGN = ONE ROW, and three buttons could each mint a second one.** A
  rep's iPad came back from an appointment with two identical sessions a minute
  apart (user, 2026-09-17). Nothing creating a `configurations` row was guarded
  against a second tap, and every one of them stays live for the whole round
  trip while saying nothing — on a driveway connection that reads as a missed
  tap. `handleGenerate` awaits `autoSaveDraft({create:true})`, which reads
  `draftId` out of STATE, so two concurrent calls both see null and both POST
  `/sessions/draft/save`. Worse on the preview route: each `router.push` MOUNTS
  a generate screen and that screen's first act is the insert, so two pushes are
  two rows with no shared state between them to notice. Guarded at all four
  entries — configure's handler (ref + a disabled/`loading` button, the same
  pattern `handleSaveDraft` already used), preview's push (a ref, re-armed on
  FOCUS so Cancel does not leave a dead button), generate's mount effect (an
  empty dep array still runs twice under StrictMode), and Retry plus
  `parkForLater`, which both read `params.draftId` — EMPTY on the preview route,
  where this screen is the thing that inserted the row, so a parked generation
  made the flusher insert a second one. `rowIdRef` is the one answer to "does
  this design have a row yet" inside that screen.
  `node tests/no_duplicate_session.test.mjs`, mutation-tested.

- **...AND THE SERVER MINTED TWELVE MORE, BECAUSE A FAILED INSERT STILL
  INSERTS** (found 2026-09-21, live, mid-appointment). A rep's design came back
  as two identical complete sessions plus TEN nameless `status: "draft"` rows,
  all inside three minutes, every one carrying a byte-identical `draft_state`.
  Nothing on the client was at fault: the guards above all held.

  `create_session` called `_insert_configuration({...}).execute()`. That helper
  ALREADY executes -- it has to, because its whole job is catching a failed
  insert and retrying without `salesperson_name` -- so it returns an
  `APIResponse`, and the extra call raised `'APIResponse' object has no
  attribute 'execute'` AFTER the row was written. Every `POST /sessions/`
  therefore wrote its row and then answered 500. Introduced by `d117d2a`, which
  converted both call sites to the new helper and removed the trailing
  `.execute()` from only one of them.

  **The 500 is a PARKABLE error, which is what turned one bug into twelve
  rows.** `isNetworkError` counts any 5xx as "just as un-fixable from a
  driveway", so generate.tsx parked the run and showed "offline" instead of
  failing; `rowIdRef` is only set AFTER `createSession` RETURNS, so it was still
  null on the next attempt. Each retry inserted another orphan, and the flusher
  then replayed the parked entries through `saveDraft` -- which is why the two
  rows that DID complete are the only ones with a name, and why there are two.
  A write that succeeds while its response fails defeats every dedupe guard
  downstream of it, because none of them ever learns the row exists.

  **Every test passed throughout, and the shape is the one this file already
  collects five instances of.** `tests/test_salesperson_name.py` drove
  `_insert_configuration` directly and only GREPPED `create_session` for the
  string `"salesperson_name"`. A helper that already executes can only be
  checked by calling what calls it, so that file now runs BOTH create routes
  through the fake and asserts each returns its row and writes exactly one.
  Mutation-tested: putting the `.execute()` back reproduces production's error
  message verbatim.

  **The server log is what settled it in one read** -- `railway logs`, or
  `get-logs` over the incident window. The rows alone could not say whether
  the client retried or the server double-wrote; twelve `POST /sessions/ 500`
  lines beside twelve inserted rows said both at once. Reach for the log before
  reasoning about the client.

- **A sliding door goes back to auto width.** `relayoutGlassWidths` returned the
  widths untouched when no unit was a fixed-width door, so removing the LAST
  entry/storm door left that unit stuck at 36in. It now takes the wall's previous
  state; `setWallPanelType` had the same bug.
- **Side walls A and C may be DIFFERENT lengths, and then THE HOUSE WALL JOGS**
  (user, 2026-10-20, superseding the 09-15 "one rectangle" rule). The front
  wall stays parallel to the house with square front corners; the room is the
  DEEPER run, and the shorter side's house end sits forward of the house plane
  by the difference (a bump-out). Normalizing both sides to the deeper run
  stretched 5d4f7c79's 29in wall A to 65in and its 8in keep bay to ~18in, the
  "random big gap" at the AB corner. Now: server.js puts `jogAr`/`jogCr` (the
  jog as a FRACTION of depth, so auto-fit's depth scan keeps it in proportion)
  on the 3-wall dims and rescales each side by its own length;
  `solveCameraThreeWall` places that side's two HOUSE clicks at the jog, which
  is where the rep plotted them; scene.html sets each side wall back by
  `jogFt(spec)`; head bars, `doorSpots` and `snapExistingToKeep` measure from
  the wall's own start. Equal sides = jog 0 = byte-identical. Roofs (studio,
  gable) still cover the full rectangle, over the bump-out.
  `sizeFields()`/`dimensions_of()` keep the deeper side. A true TRAPEZOID
  (angled front wall) is still parked in `docs/TODO.md`.
  `node tests/test_uneven_sides.js` drives the real solveScene on a jogged
  capture (mutation-tested: dropping the jog fails it).
  **BUT A SHORT SIDE IS NOT ALWAYS A BUMP-OUT, AND THE CLICKS DECIDE**
  (2026-11-03, d1ad538b: wall B tilted off the traced line). It can also be
  a STRAIGHT house wall where part of that side is something existing (a
  column, a post, the house corner): the rep tapes only the new wall and
  still plots the house corner ON the house. Read as a bump-out, that click
  is 4 ft from where it was plotted, and auto-fit stretched the room
  (19x15 -> 26.6x12) to cope. Of the 9 unequal-sided sessions, 7 fit far
  better straight (e8f6e090 55.8 -> 5.5px, e472d07c 43.8 -> 7.5, 50ed8f3e
  22 -> 3.3, d1ad538b 9.8 -> 7.0) and 2 better stepped (069494ca, 5d4f7c79).
  So solveScene solves BOTH and keeps the lower score; only the house
  clicks' correspondence changes, the short wall is still drawn its tape
  length from the front corner. Replay: 7 of 107 changed, all improved, all
  checked as images. **The tape was never wrong; the reading of it was.**
  `node tests/test_under_the_line.js` (both sessions, mutation-tested).
  **The shorter side's STUDIO WING follows the full roof** (user, 2026-10-20,
  "Hailey draft": wall C's wing rose to full mount height over 8 ft and stuck
  out of a roof falling over 12). `ROOF_DEPTH` (the deeper side) is the slope's
  run; buildWing scales its rise by `wallW / depth`, so it is the long side's
  wing cut off where the wall ends. `test_eave_clear.js` runs a jogged C.
- **A NEW STUDIO OR GABLE HAS ONE WALL HEIGHT** (user, 2026-11-05, cb14c8bc).
  `setWallDimension` puts a height typed on any wall on EVERY wall when
  `sharesPlateHeight(roofStyle)` (studio, gable); under an existing roof each
  wall keeps its own. Heights were per wall, so a gable at 8 ft switched by
  Tweak to a studio with only B retyped to 7 ft kept A/C at 8: the renderer
  logged `side slot=A flat=15.4in` (the 1 ft difference, fit-scaled) and the
  wing drew as a trapezoid. Nothing was "saved from the gable"; the side
  walls were simply never changed. `tests/plate_height.test.mjs`
  (mutation-tested).
- **Mount height wears the required treatment**, matching the panel heights.
- **`components/configure/WallTabs.tsx`** is THE wall A/B/C picker; WallBuilder
  and ScreenRoomBuilder each had a byte-identical copy. A wall with no width or
  height is marked (alert border, tint, dot) — the same `!widthIn || !heightIn`
  test that blocks generation, so a tab goes quiet the moment that wall stops
  holding up the render.
- **Base wall types are GROUPED by glass system**, colour variants together. Six
  chips in one wrapping row split the pairs across the wrap. **The family is
  the HEADING and has to look like one** (user, 2026-09-21: "the wall names
  should pop out more since that's the important part"): it shipped at
  `FontSize.small` in text.SECONDARY while each chip's colour word sat at the
  same size in text.PRIMARY, so the VARIANT outranked the thing being chosen
  between. Single Pane vs G1 Insulated is the decision; white vs tan is which
  one of it. Now `subhead`/primary for the family and `small`/secondary for
  the colour, which also buys the selected state -- the chosen chip is the only
  primary-coloured word in its group. **The uppercase BASE WALL TYPE above was
  left alone**: it reads as the category tag it always was the moment something
  outranks it, and `sectionLabel` is shared by every block in that card.
  **And the two gaps are four times apart** (4 inside a group, 16 between): a
  heading must bind to its own chips harder than to the group above, and at
  8/12 they were within 4px, which went soft as soon as the headings grew.
  Judged by rendering the block before and after side by side at the real
  token values -- the configurator itself is behind the sign-in gate.
- **The preview no longer says "No signal" when the server answered.** A 5xx is
  parkable but it is NOT the driveway's fault, and that wording hid a renderer
  crash for a whole session.
- **The gable/wing accent is NAMED in the gpt instruction** — see the AI models
  section.

### Traps found this session, all of which will bite again

- **`railway domain` CREATES a domain; it does not report one.** Running it to
  check whether the renderer had a public URL gave it one. The renderer has no
  auth and `/render` spawns a browser for anyone who asks.
- **A function split leaves ORPHANS that `node --check` cannot see.** Splitting
  `render3D` into `solveScene` + the Puppeteer half left `configuredDims` behind
  — declared in one, read in the other. Valid JS, all 18 renderer tests passed
  (none of them call `render3D`; they render scene.html directly), and EVERY
  PREVIEW IN PRODUCTION returned 502. `tests/test_clip_plane.js` now compares
  what `render3D` destructures against what `solveScene` returns.
- **A literal BACKSPACE (0x08) where `\b` belonged** disabled
  `/\btan\b/i.test(roofType.name)` in `useConfigureState.ts`, so every patio
  cover with a Tan roof shipped a WHITE ceiling. Pre-existing and committed; the
  source looks right in every editor and diff. `tests/roof_only.test.mjs` now fails
  on any control character in that file.
- **Measure with an instrument you have checked.** A glass-tuning sweep excluded
  "sky" as blue > red — which threw away the dark teal glass and reported frames
  and floor instead. Several conclusions were drawn from it before that was
  noticed.
- **A `replace()` that does not match fails SILENTLY.** Two mutation tests
  reported PASS because the mutation never applied (CRLF, or an unquoted heredoc
  eating the escapes). Always print the match count.
- **`scene.html` and `prompt_builder.py` are CRLF on this workstation.** Any
  patch script must normalize on read and restore on write.

## Previous handoff — 2026-09-13

This section records the latest working-tree changes and supersedes older UI
descriptions below where they disagree. Implemented does not mean deployed,
committed, or fully verified on iPad. Preserve existing uncommitted work.
The active roadmap is at the top of `docs/TODO.md`.

### What changed on 2026-09-12/13

All deployed. Detail in the linked sections below.

- **A 401 now REPLAYS the request.** The interceptor refreshed the token and
  rejected anyway, so a rep's first request after an expiry always failed and
  only the second worked — which is why the camera showed a live viewfinder over
  an existing design and then loaded fine "the second time".
- **Camera restore reads what is already in memory FIRST**, so a slow or failed
  fetch cannot present a blank camera. `reportError` gained its first call site;
  it had none, so every caught error was invisible in Sentry.
- **The permission button and the camera overlay chips are legible.** The button
  was a hand-rolled Pressable wearing a `{flex:1}` layout style — white text on a
  light background with no surface. The chips are one `overCamera` recipe now,
  dark scrim instead of translucent white.
- **A studio roof seen from at or below its own plane draws a fascia and
  soffit.** Previously nothing, so the composite handed the model a two-pixel
  line and it painted one. A studio is grazing from any normal standing position
  inside ~2x the room's depth.
- **`outwardZ` replaced `mirrored` for "which face is outward".** Wall C's door
  pull, threshold, operable sash and wing backing plate were being drawn inside
  the room.
- **The door threshold is skipped on an all-door wall**, in the geometry AND in
  the words — six in a row read as a plinth and the model painted one.
- **One prediction now gets five minutes, then it is cancelled and retried.**
  Was ten, against a ~99s healthy run.

Added 2026-09-14:

- **Entry doors bill the Cambridge Single.** `syncDoorStyleAddOns` is the ONE
  place door styles turn into money; entry was simply missing from it.
- **Door add-ons are RE-DERIVED on hydrate**, so a saved design gains the line
  without the rep re-picking the style on every door.
- **`GET /sessions/draft/load` returns the render columns** plus a derived
  `active_render_key`, and drops the 326KB checkpoints array.
- **A recomputed quote total is persisted** to the row and the active version.
- **One prediction gets five minutes**, then it is cancelled and retried.

Traps found this session, all of which will bite again:

- **The colour-probe technique writes into the shipping `scene.html`.** A magenta
  threshold survived several probe rounds and was one command from production.
  Audit `git diff` before every renderer deploy.
- **`mirrored` answers THREE different questions** and only one of them is
  handedness. See the mirrored-wall trap.
- **Measure what the model DREW against what it was GIVEN** before writing
  another prompt clause. The threshold-as-plinth was invisible until the
  composite and the raw output were profiled column by column.
- **`npm run export:web` from a bare shell TOOK THE SITE DOWN.** `EXPO_PUBLIC_*`
  are inlined at build time and live only in the VS Code task's `env`; without
  them the bundle bakes `http://localhost:8000`. Metro then CACHED the bad
  bundle, so the first fix rebuilt byte-identically — `--clear` is mandatory.
- **Grep CASE-INSENSITIVELY before concluding a rule does not exist.** A
  case-sensitive search for `Cambridge` missed `syncDoorStyleAddOns` (which
  matches on the lowercased name), so a parallel pricing path was written and
  double-billed storm doors for one deploy.
- **An UNSELECTED column is `undefined`, not an error.** The configurator's
  flow re-seed read `render_urls` off `draft/load`, which never selected it, and
  silently never ran. Read the endpoint; do not assume it returns the row.
- **`tests/test_checkpoints.py` ends with `sys.exit(0)`.** Text appended after
  it is DEAD CODE that reports PASS. Same family as the renderer tests that
  cannot fail without a guard — check your assertions actually execute.
- **A shell cleanup step that does not run leaves mutations STACKED.** A
  mutation run whose `cp` restore silently failed produced four meaningless
  "caught" results and left `scene.html` mangled. Verify the restore.

### What changed on 2026-09-08

All deployed unless noted. Detail lives in the linked sections below.

- **Doors: the far-away door is fixed**, confirmed by two generations in a row
  on `2e71aae7`. The instruction now states the bay GRID, the FLOOR CONTRAST,
  an ORDINAL and the door's drawn WIDTH; `scene.html` draws a THRESHOLD in every
  pixel-reading mode. The width fact is the one that worked. See "PLACING THE
  DOOR" under the AI models section, including the twelve-session sweep proving
  the wording is derived rather than tuned to one config.
- **The roof is no longer named when the composite has none.** `roofVisible()`
  in server.js answers it from the solved camera, and the shingle sentence is
  dropped on False. Fixes a screened porch on a raised deck where the model
  invented a hipped roof and ate a solid wing to make room.
- **The `/render` client timeout was BELOW the renderer's own retry budget.**
  One `RENDER_TIMEOUT = 120` constant now, guarded by a check that reads both
  files as text so the two numbers cannot drift in different languages.
- **`/health` reports the browser**, not just the process, so "up" and "up and
  failing every render" are distinguishable.
- **The dialog presenter no longer dies on a fast refresh.** It lives on
  `globalThis` and `DialogHost` re-registers every render. This is why the Home
  button silently did nothing mid-session: the presenter went stale, React 18
  dropped the state update, and the promise never settled. Development-only;
  reps were never exposed.
- **The all-season wall type no longer offers Bronze.** One `frameColorsFor()`
  replaced three copies of `/tan|bronze/i`, all of which matched
  `6" Tan All-Season Vinyl` on "tan". Also stops a Bronze room switched to
  all-season keeping a colour that is not for sale.
- **The camera flip is one front and one back.** iOS Safari enumerates about
  seven video inputs; flipping now goes through `facingMode` where the device
  reports one, and the deviceId list is capped at one per side.
- **Deploying is now VS Code tasks**, and the deploy rule above replaced the
  restart rule. `Deploy: WEB` ends by comparing the local bundle hash against
  the live one, because a green Vercel status does not mean the site changed.

Two traps found this session that will bite again if forgotten:

- **A renderer test that `require`s server.js CANNOT FAIL without a guard** (the
  import installs `uncaughtException` handlers). Found by mutation testing.
- **A property hung off an ARRAY is dropped by `JSON.stringify`.** Nearly
  shipped that with `doorSpots.runs`; it is on each spot instead.

### Product direction and explicit user decisions

- Make this a complete, attractive, reliable sales app suitable for a Champion
  or Great Day Improvements team. Protect existing functionality, especially
  pricing, session identity, saved designs and capture geometry.
- Work in meaningful milestones. Bundle minor reliability and accessibility
  fixes instead of treating each one as a separate product milestone.
- **Installation-handoff was added and then rejected/reverted. Do not restore
  it or put it back on the active roadmap.**
- Screen-room handrails, chairrails and kneewalls support per-wall selection.
  Deselection must agree between pricing and the visualizer; preserve empty and
  legacy selections. Per-wall transom screen selection was explicitly reverted:
  keep the existing room-wide transom behavior.
- Before/after comparison belongs inside **Present**, not a second button on
  the Design screen. The divider starts at the far LEFT with the FULL BEFORE
  photo visible. Dragging RIGHT reveals AFTER. This behavior is the controlling
  user decision; do not reset it to a half-and-half opening.

### Presentation, editor and saved versions

- `sunroom-app/components/DesignPresentation.tsx` is the full-screen presentation
  modal. It uses the existing source images, a fractional divider position and
  full-sized contained images under clipping, so resizing does not stretch one
  side of the comparison. It supports render variations, retry and Done.
  Labels and the drag affordance are non-selectable on web.
- `app/editor.tsx` opens Present, retains gallery selection on return, and keeps
  touch-up text when its panel collapses. Thumbnails expose selected state.
  Preserve Tweak's existing session identity and access back to Design/Quote;
  opening or saving a tweak must not create a duplicate draft row.
- **Compare shows every render of each version** (user, 2026-11-09): a
  touch-up is appended to the version it started on, so one version can hold
  several pictures at one price. Each side of the compare modal has a
  thumbnail row of that version's `render_urls` when there is more than one;
  picking a version resets that side to its own `render_url`. Read-only, like
  the rest of the modal. **The two sides are never the same version**: picking
  the version the other side shows SWAPS them (pickLeft/pickRight), so with
  two versions picking one puts the other opposite.
- `components/CheckpointStrip.tsx` shows the first saved version, identifies the
  current version, supports naming and retries failed history loads. A failed
  rename restores the previous label and reports the failure.
- `utils/designComparison.ts` formats saved prices without treating zero as
  missing, explains price differences, and derives configuration highlights from
  the two saved snapshots. Missing values remain unavailable, not inferred.
  Comparisons are read-only; they do not activate a checkpoint. `Checkpoint` in
  `services/api.ts` now includes optional `draft_state` for those highlights.
- `utils/renderStatus.ts` and the configurator use the existing render key to
  explain whether the saved image matches current render-affecting choices.
  The notice waits for draft hydration and is informational, not a new gate.

### Draft saves and the home list

- `components/configure/SaveDraftModal.tsx` locks dismissal, name editing and
  submission while saving. Configure also has a ref guard against duplicate
  saves in the same tick. Offline save copy explains that work is queued locally.
- Home has **Sync now**, progress, remaining queue counts and retry feedback.
  An empty queue is not proof every item uploaded: existing queue policy can
  discard permanent failures. Do not change that wording to “everything saved.”
- A failed home refresh retains previously loaded designs only for the same
  representative scope, with an out-of-date notice and inline Retry. Initial
  failures still have a dedicated error screen and a visible retry loading state.
- `listRequest` in `app/(tabs)/index.tsx` ignores older list successes, failures
  and loading completions after a newer request starts. `loadedScope` records
  the view the list actually came from. Scope changes show loading.

### Quote loading, saving, sharing and output

- Saved-session loading now has Retry/Back and ignores obsolete responses.
  Catalog pricing reconstruction waits for usable options; failures or an empty
  catalog show Retry instead of exposing an incomplete proposal for output.
  Supplied line-item params and legacy rows without a draft retain their paths.
- Discounts and deposits remain in `quote_inputs`, not `draft_state`. The UI
  shows saving/saved/error and Retry save without discarding typed values.
  `inputSavePending` serializes writes; superseded queued edits are skipped.
  Returning to the original value while a different value is in flight must
  still write the original AFTER that request. `lastSavedInputs` alone cannot
  identify that case. Stale completions must not update the current save status.
  This is an in-screen ordering guarantee, not durable offline queuing or a
  cross-device concurrency solution.
- Discount/deposit fields have explicit accessibility labels/hints and decimal
  input modes. Scrolling dismisses the keyboard; handled taps remain usable.
- Share cancellation exits quietly. Web sharing falls back to clipboard, and
  “Link copied” appears only after a successful write. If copying fails, the
  existing notice displays the ready URL. Share and revoke share a ref guard;
  revocation shows progress and failure feedback while retaining the token for
  retry. These handlers do not automatically send messages to customers.
- `utils/escapeHtml.ts` escapes dynamic proposal HTML text and attribute values.
  Notes preserve line breaks. Proposal images use contain rather than crop, and
  original-photo-only proposals retain their photo without inventing an AI image.
- Print/Export share an overlap guard and surface errors. On web,
  `openProposalWindow()` runs synchronously during the click BEFORE image
  preparation to preserve popup activation. Both handlers await `printHtmlWeb`.
  It waits for image decoding (20-second limit), reports missing/stalled images,
  checks for a closed window, and prints the dedicated proposal. Failures close
  that window; never fall back to printing the live app page on popup failure.
  Native output still uses Expo Print/Sharing. Financing constants are unchanged.
- **Page 1 never spills a sliver onto its own page** (user, 2026-10-11: a
  13-item quote printed the disclaimer alone on page 2, a blank rest of page,
  then financing). `fitProposalPages` (utils/proposalPages.ts) runs in the
  print window before `print()`: fits = nothing; up to ~18% over = page 1 is
  CSS-`zoom`ed to fit (never below 0.85, about 8pt text); longer = the line
  items continue on a new page via a `.page-cont` spacer (the 28px top margin
  `@page margin 0` gives no page but the first) with the column heads cloned.
  It works because the body is fixed at 210mm, so the window's layout IS the
  print layout. Financing always starts its own page. Web only; native
  expo-print still flows naturally. `npm run smoke:web` prints the REAL
  template through Chrome at 5/13/30 items and counts pages (mutation-tested).
- Quote photo failures have Retry photo/Retry render; failure state resets when
  the source URL changes. These actions do not generate a new AI render.

### Verification status and commands

From `sunroom-app/`, run `node scripts/check.mjs` (also package script `check`).
It runs every `tests/*.test.mjs` (cwd = the app root), then
TypeScript. Direct typecheck: `node node_modules/typescript/bin/tsc --noEmit`.
Avoid the broken global npx path on this workstation.

**Backend tests need the venv interpreter explicitly.** Bare `python` on this
workstation is the system install and has no `jwt`, `supabase` or `dotenv`, so
most of the backend tests die on `ModuleNotFoundError` and look like real
failures. From `sunroom-backend/`: `./venv/Scripts/python.exe tests/<name>.py`.
Same class as the uvicorn wrong-interpreter gotcha below.

**Full free baseline, run 2026-09-21: 43 frontend checks + TypeScript, 15/15
backend, 23/23 renderer — all passed**, plus `npm run smoke:web` on all 7
screens. (`test_gpt_ratio.py` is the 16th backend file and is skipped: it is
the one check that needs the network.) See the milestone 1 results table in
`docs/TODO.md` for what that does and does not cover.

**`npm run smoke:web` is a SEPARATE gate and it is not optional.** The frontend
checks, TypeScript and a clean `expo export` were ALL green while the quote
screen was a white page in production. It serves `dist-web`, loads it in a real
browser and requires each screen's module out of Metro's registry, so a
module-eval throw is caught before the upload rather than by a rep. Run it after
every web export, before `vercel deploy --prod`.

Added 2026-09-14 → 17: `test_clip_plane.js`, `test_viewer.js`,
`test_roof_edges.js`, `test_kneewall_run.js`, `test_uneven_sides.js`,
`tests/wall_tabs.test.mjs`, `test_draft_load_columns.py`, plus new
sections in `test_gable_dividers.js` (king post, rake boards),
`test_gpt_prompt.py` (the wing clause), `tests/blockers.test.mjs` (unequal sides),
`tests/frame_colors.test.mjs` (wall-type grouping), `tests/roof_only.test.mjs` (the tan
ceiling, and no control characters in the hook) and `tests/units.test.mjs`
(door width reverting to auto).

**A SIZE SHOWN IS THE ACTUAL MEASUREMENT** (user, 2026-10-20: an 8 ft 4 in room
read "9 ft"). The columns below are CEILED feet because pricing bills whole
feet; the session page and the quote's Project Specs (screen and PDF) show
`actualSizeIn(draft_state)` (utils/designSize.ts: same picks, no rounding,
falls back to the column). Home's card still prints the columns: the list
query carries no draft_state. `tests/actual_size_live.test.mjs`.

**The size columns are LIVE columns, like the price.** `width_ft` / `depth_ft` /
`height_ft` are read by Home, session detail, the quote's PROJECT SPECS and the
customer's share page, and they have now been wrong in two separate ways. A
patio cover wrote them as NULL, because both `generate.tsx` write sites derived
them from `wallB`/`sideWall` and a cover has no walls — its footprint is
`roofOnlyWidthIn`/`DepthIn`/`WallHeightIn`. And a checkpoint switch did not move
them at all, so a restored version printed the PREVIOUS one's dimensions above
line items priced from the restored one. Two writers now agree on one rule:
`checkpoints.dimensions_of()` (backend, on activate) and `sizeFields()`
(`generate.tsx`, on generate), both in CEILED feet via `inToCeilFt`, both
falling back to the roof-only fields when there are no walls, and both OMITTING
a dimension they cannot derive rather than writing null. Add a size surface and
it reads these columns; change one writer and change the other.

**The WALLED roof bills through `walledRoofBilled()` — one definition, three
callers.** Exactly the rule `roofOnlyBilled` already carried, added after the
walled path proved it needed it too: `getRoofCost`, `calculateTotal` and
`buildPriceBreakdown` each had their own copy and their guards drifted.
`calculateTotal` required a positive width AND depth; the other two only checked
the cost was positive. A 1-wall nook has no projection, so depth is 0, and
session 2c2233c7's quote printed four lines summing to $51,072 above an
Estimated Total of $46,464 — the difference being a phantom `(22+2) x (0+1) ft`
roof line. A room with no width, or no depth, has no roof to bill.
`node tests/roof_billing.test.mjs`.

**Error reporting: `app/observability.py` (backend) and
`services/observability{,.web}.ts` (frontend).** Both are OFF unless a DSN is
set (`SENTRY_DSN` / `EXPO_PUBLIC_SENTRY_DSN`), so dev and the test suite are
untouched. Four things about them that are deliberate:

- **The backend announces via `print()`, not `logger`.** `init_sentry` runs at
  IMPORT time, before uvicorn and Celery install their log config, so
  `logger.info` is swallowed. The first version shipped that way and the one
  line telling you whether reporting was on was invisible in production —
  exactly the gap the module exists to close. `tests/test_observability.py`
  pins that it never goes back through logging.
- **Failures carry the session id** (`note_session` in `generate_sunroom`).
  "Generation failed" is noise; "generation failed for 322b6521" is
  reproducible, because the row holds the photo, capture and exact config.
- **No PII, no tracing, no Session Replay.** `send_default_pii=False` on both
  sides and query strings stripped from URLs, because a rep's screen carries the
  customer's name, their house photo and the price. Replay would record all
  three. Tracing is off because the slowest span is a two-minute AI call.
- **The web SDK costs ~1.2MB** (bundle 1.7 -> 2.9MB). Named imports do NOT help:
  Metro is a CJS bundler and does not tree-shake, so the dead Replay code stays
  in. Accepted because it is a PWA — once per app update, not per appointment.
  Do not "fix" it by hand-rolling a reporter; stack parsing, unhandled
  rejections and dedup are what a bespoke one gets wrong.

**ONE PREDICTION GETS FIVE MINUTES, THEN IT IS CANCELLED** (`MAX_WAIT = 300`,
user 2026-09-13). It was 600 — a ceiling nobody meant to reach. A healthy
gpt-image-2 edit lands in about 99s, so ten minutes is not patience, it is a rep
watching a spinner while a stalled provider call goes nowhere, and with
`max_retries=2` the worst case was near thirty minutes. The case: a prediction
ran 363s and came back `failed: ReadTimeout` from Replicate's own call into
OpenAI; the retry after it took 99s and succeeded.

Three things about it:

- **It CANCELS before giving up.** Without that the abandoned prediction keeps
  running on Replicate while the retry starts a second one beside it — two
  charges and two GPUs for one render the rep sees once. `_cancel_prediction`
  never raises: it runs on the failure path, and a failing cancel must not
  replace the timeout with a less useful error.
- **`canceled` is its own branch now.** It matched no arm, so a cancelled
  prediction fell through and got re-polled until MAX_WAIT — the whole budget
  spent on a settled answer.
- **The timeout is a PLAIN Exception, never `PermanentUpstreamError`.** A stall
  is exactly what the retry exists FOR. Marking it permanent would turn a
  transient provider wobble into a dead end the rep cannot get past.

The number is a WAIT BUDGET, not an estimate of model speed. Raise it only if a
real, SUCCEEDING prediction is measured above it: a cap that fires on healthy
work turns one slow render into three, which is strictly worse than waiting.
`python tests/test_poll_timeout.py`, mutation-tested 5/5.

**EVERY HINGED DOOR IS A PRICED CATALOG ITEM, and `syncDoorStyleAddOns` is the
ONE place door styles turn into money.** storm -> "storm door", french ->
"cambridge double door", entry -> "cambridge door single". A SLIDING door bills
nothing: it is glass in the same frame and the wall's per-sq-ft price carries it.

Two things went wrong here on 2026-09-13 and both are worth remembering:

- **entry was simply missing**, so a $6,487 Full View 21-LE Cambridge door added
  nothing to the quote. The option was in the catalog the whole time; nothing
  billed it.
- **A PARALLEL pricing path double-billed storm doors for one deploy.** The fix
  was first written as a new `doorLinesFor` helper because a case-sensitive grep
  for `Cambridge` missed `syncDoorStyleAddOns`, which matches on the LOWERCASED
  name. Grep case-insensitively before concluding a rule does not exist, and
  never add a second place that prices the same thing.

**The counts are RE-DERIVED in `hydrateFromDraft`, not trusted from the row.**
The sync only ever ran from `setUnitDoorStyle` / `setWallPanelType`, so a saved
design kept whatever was stored and never gained the line — the rep had to
re-pick the style on every door to make the quote move. Same rule the gable pane
count follows: a stored copy of a DERIVED value is always either redundant or
stale, and that is the trap that undercharged 14 drafts by $42,920.

**In quote.tsx the hydrate must run AFTER the catalog resolves.** That effect
calls `setAllOptions([])` three lines earlier, so the `allOptions` in scope is
the empty array from the current render and the re-derive silently does nothing.
`node tests/door_pricing.test.mjs`, which tests both catalog orders because `find`
returns the first match and a loosened needle bills the DOUBLE.

**A RECOMPUTED TOTAL IS PERSISTED, row AND active version.** The quote screen
rebuilds the price from the row's own `draft_state` rather than trusting the
stored one, because a stored total can predate a pricing fix. It showed the
corrected figure and never wrote it back, so the home card, the session list and
the PDF kept printing the old one — the rep saw the new price on the quote and
the old price the moment they pressed Home (user, 2026-09-13, right after the
entry door's Cambridge line started billing).

`updateSession` now takes `total_price`, and `cp.reprice_patch` lands it on the
ACTIVE CHECKPOINT as well as the row — the same rule, and the same failure, as
`select_render_patch` for a picked render: the row's live columns mirror the
active version, and switching away and back is a copy BACK onto them. Only the
active entry moves; the others keep the price their own design was quoted at.

The write is guarded three ways, all of which matter: only when the price was
genuinely REBUILT on that screen (never a nav param, never the 0 that means
"catalog still loading"), only when it DIFFERS from what is stored, and ONCE per
session id via a ref — that component re-renders on every keystroke in the
discount fields. A failure is logged and swallowed; the figure on screen is
already right, this only stops the LIST disagreeing with it.

**A SAVED VERSION KEEPS THE PRICE ITS OWN DESIGN WAS QUOTED AT — that is a
DECISION, not a gap** (user, 2026-09-14). `CheckpointStrip` renders
`cp.total_price` straight off each stored checkpoint and `designComparison`
compares the same field, so a version generated before a catalog change shows a
total missing the new line. That is correct: the number is what the customer was
quoted for THAT design, and a version whose price silently moved would not be
worth restoring.

It only looks wrong in the one-off case where a price is added to the catalog
AFTER a session is already complete — which is what the entry door's Cambridge
line did to session 78c4c853 on 2026-09-13. A normal run-through never sees it.

Repricing them would need `calculateTotal` to run on an arbitrary snapshot, and
it closes over the hook's `state` along with `activeWalls`,
`getUnderbuildCharge` and `getSidingCharge`; extracting a pure
`totalForState(state, allOptions)` was started and REVERTED rather than
half-landed. **Do not pick that back up** without a new reason — the live quote
and the home card already recompute, which is where a stale price would actually
cost money.

**A JOB CAN VANISH BETWEEN REDIS AND THE WORKER, AND CANCEL NEVER WORKED**
(session 5bb85c0e, 2026-09-29; fixed 2026-10-01). The rep pressed Generate,
`/generate/` answered 200, and the worker's Redis connection dropped at the
same second it was taking the job (`Connection to broker lost`, in kombu's
`_brpop_read` -> `qos.append`). Kombu's Redis transport POPS a message and THEN
records it as unacked in a second command; the socket died between the two, so
the job was neither queued nor in flight and nothing could restore it.
`visibility_timeout` and `acks_late` do not cover that window. The worker
logged no `received` for it, Redis itself never restarted, and the rep watched
"queued" for 7 minutes. It is the only broker drop in the logs available.

Then **Cancel 500'd**, which is why the row sat at `queued` for two days:
`configurations_status_check` allowed draft/queued/generating/complete/failed/
saved_draft and NOT `cancelled`, while `/generate/cancel` writes it and the
worker checks for it at seven points. So no Cancel ever succeeded in
production, and a cancelled job that was really running kept spending. The
constraint now allows `cancelled` (migration `allow_cancelled_status`), and
home renders it as a neutral "Cancelled" pill.

The fix is RECOVERY, because the blip cannot be prevented from here:

- **generate.tsx re-sends ONCE after 45s at `queued`** (`QUEUE_RESEND_MS`), with
  the exact payload of the first send, and gives up honestly at 3 minutes
  (`QUEUE_GIVE_UP_MS`) instead of spinning. A healthy pickup is about 1s.
- **The worker CLAIMS the row**: `queued -> generating` as ONE conditional
  update. A copy that finds it already claimed returns `{"status":
  "duplicate"}` before spending anything. That is the only thing making the
  re-send safe. A Celery RETRY (`self.request.retries > 0`) skips the condition,
  because the failure path has already set the row to `failed`.
- **`/generate/` never resets a `generating` row to `queued`** (`.neq`), and
  leaves its `task_id` alone. Otherwise a re-send landing just after the
  original claimed the row would reset it, the copy would claim it too, and the
  customer pays for two renders.

`./venv/Scripts/python.exe tests/test_job_claim.py` runs the REAL task body
against a fake table (mutation-tested 2/2: dropping the claim condition, and
dropping the `.neq`). `node tests/lost_job.test.mjs` pins the screen half.

**A generate retry re-runs EVERYTHING, so it must not fire on a dead end.**
`generate_sunroom` has `max_retries=2` and used to retry on any exception. A
revoked Replicate token therefore returned 401 four times, re-rendering the 3D
composite on each attempt before failing identically (production, 2026-09-07).
No AI credits — Replicate never ran the model — but four renderer runs bought
for nothing. `PermanentUpstreamError` (`replicate_service.py`) now marks what a
retry cannot fix: 401, 402, 422 and a missing `OPENAI_API_KEY`. 429 and 5xx stay
retryable, because those are what the retry is FOR. The permanence has to
survive the collapse into "all variations failed" — otherwise the task sees an
opaque `Exception` and retries anyway — and the guard must sit BEFORE
`self.retry`. `python tests/test_retry_policy.py` pins all three, and was
mutation-tested against both the class change and the ordering.

**THE `renders` BUCKET WAS ANONYMOUSLY LISTABLE, AND THE NOTE THAT SAID
OTHERWISE WAS THE WHOLE PROBLEM** (verified against the live project,
2026-09-21). This section used to read "the bucket is not anonymously listable
(list returns 400), so names cannot be enumerated wholesale" -- which is why
`photoUploadName()` exists and why unguessable names were treated as the
protection. It was FALSE: a list call with the ANON KEY, which ships inside the
public web bundle, returned every object under `house-photos` by exact
filename. Each one then fetched 200 with NO credentials -- confirmed with a
deliberately invalid api key, which also proves the public object path never
consults RLS. ~200 customer house photos, enumerable and downloadable by
anyone, and the 41 bits of randomness in the filename bought nothing:
**listing requires guessing nothing.**

The cause was two storage policies on `storage.objects` granted to the **anon**
role -- SELECT over the whole bucket, and INSERT with no path restriction.

**THE ONE-LINE FIX BROKE PHOTO UPLOAD, AND THAT IS THE LESSON HERE.** Dropping
the anon SELECT policy looked free, and the reasoning about READS was right --
public-path reads bypass RLS, so no image anywhere would break. It was never
tested against WRITES. Measured:

| | anon creates a new object |
| --- | --- |
| anon SELECT present | 200 OK |
| anon SELECT dropped | 403, new row violates row-level security |

The Storage API evaluates SELECT while completing an INSERT, so that read
policy is load-bearing for `uploadHousePhoto` -- the FIRST step of every
appointment. Restored within minutes and re-verified. **A policy is not only
what it grants; it is what every other operation quietly depends on.**

Where it landed, in the order it has to happen:

1. `uploadHousePhoto` sends the rep's SESSION TOKEN instead of the anon key,
   falling back to anon when there is no session (AUTH_ENABLED=false in local
   development). `apikey` stays the anon key either way -- that header is the
   project identifier; it is `Authorization` that decides the role.
2. `authenticated` SELECT + INSERT policies added ALONGSIDE the anon ones, so
   nothing that worked could stop working. INSERT is path-restricted to
   `house-photos/%`, which is every path the one client-side writer builds.
3. **DONE -- both `anon` policies dropped** (2026-09-21), after a real photo
   upload from the app came back carrying an `owner_id`, i.e. it went up as
   AUTHENTICATED. That is better evidence than a test would have been: RLS
   evaluates policies PER ROLE, so a request arriving as `authenticated` never
   consults the anon policies at all -- the rep's upload had already proved the
   new path end to end before the old one was removed.

Verified after the drop: anon enumerate -> 0 entries, anon upload -> blocked,
service key (the backend) -> unaffected, and a public image URL with NO
credentials -> still 200. So the app, the share page, Celery and Replicate are
all untouched, because every one of them reads through the public object path,
which never consults RLS.

**WHAT IS AND IS NOT FIXED.** The bucket is still PUBLIC, so anyone holding a
URL can still fetch that object -- what is gone is the ability to DISCOVER
urls, which was the whole exposure. Unguessable names are now doing the job
AGENTS.md always claimed they were doing. A fully private bucket with signed
URLs is still the end state and is still worth doing; it is no longer urgent.

**"AUTHENTICATED" DOES NOT MEAN "ONE OF OUR REPS" WHILE PUBLIC SIGNUP IS ON**
(security audit, 2026-10-05, `docs/SECURITY_AUDIT.md` at the repo root). The live
project answers `disable_signup: false`, and the anon key is in the public
bundle, so a stranger can register, confirm an email they control, and hold an
`authenticated` token -- which the bucket-wide authenticated SELECT policy above
lets list every house photo. The app never calls `signUp`, so turning signup off
in the dashboard (Authentication -> Sign In / Providers) costs nothing; reps are
added with "Invite user". Check `/auth/v1/settings` before trusting any policy
granted to `authenticated`.

**SECURITY HARDENING FROM THAT AUDIT (2026-10-05)** -- each of these looks like
an arbitrary restriction to whoever reads the code next:

- **`_fetch_photo` (replicate_service.py) is the ONLY way a house photo is
  fetched, and it refuses anything outside `{SUPABASE_URL}/storage/v1/object/
  public/renders/`.** The URL comes from the client and the fetch runs inside
  Railway's private network next to the auth-less renderer and Redis (SSRF).
  Checked at FETCH time, never at save time: a draft save that refused an odd
  URL would lose the rep's work. 94/94 stored photo URLs were under the prefix
  when it shipped. Image.open is limited to JPEG/PNG/WEBP; **do not add "MPO"**
  -- an iPhone multi-picture JPEG opens through the JPEG plugin, and "MPO" is
  not a registered opener, so listing it raises KeyError for EVERY file.
  `tests/test_prepare_photo.py`, mutation-tested.
- **A deployed API refuses to start with auth off, and hides /docs,
  /redoc and /openapi.json.** "Deployed" = `RAILWAY_ENVIRONMENT_ID` (or
  `RAILWAY_ENVIRONMENT`) is set, which never happens on the workstation. The
  guard is in `main.py`, NOT config.py, because the worker imports config and
  never authenticates anyone. `tests/test_deploy_guard.py`.
- **Signing out deletes the contract drafts** (`clearContractDrafts`), which
  hold the customer's name, address, phone and GreenSky id on a shared iPad.
  It must NOT touch the offline queue: that can hold a render not yet uploaded.
- **The web host sends nosniff, X-Frame-Options DENY, a referrer policy and a
  Permissions-Policy** (`web-host/vercel.json`; why there is no CSP yet is in
  `web-host/README.md`). `camera=(self)` is load-bearing for the capture screen.
- PyJWT 2.15 and Pillow 12.3 (pip-audit clean on that date); axios 1.20.

**SECURITY HARDENING, SECOND PASS (2026-11-12, `docs/SECURITY_AUDIT_2026-11.md`).**
Deployed web, api and worker. Each item looks arbitrary without its reason:

- **DAILY RENDER CAPS ARE THE MONEY CEILING** (`charge_daily`, rate_limit.py).
  Generate and refine share one count: `AI_DAILY_PER_USER` 40 and
  `AI_DAILY_GLOBAL` 150 per UTC day; previews 400/1500. Charged only AFTER a
  request is accepted, and a refused one is taken back. Half the company cap
  logs an ERROR once, which is the Sentry alert. Real use was 24 renders in 30
  days. Raise them on Railway (both api vars), never by removing the call.
- **EVERY PER-MINUTE LIMIT HAS ITS OWN KEY** (`rate_limit(max, window, name)`).
  They all shared `rl:user:<id>`, so the warmed previews spent Generate's 10.
- **THE APP USES THE `sb_publishable_` KEY**, not the legacy anon JWT, so the
  legacy keys can be disabled: the old `service_role` JWT still worked on
  2026-11-11 and six copies sat in `.env.backups/`. It is NOT a JWT, so
  `uploadHousePhoto` sends no `Authorization` without a session (a publishable
  key as a bearer is refused by storage). EAS's `SUPABASE_ANON_KEY` variable
  must be the publishable key too.
- **`API_KEY` IS A COMMA LIST** (`API_KEYS`, config.py). Production is
  `<new>,dev-key-123` since 2026-11-12; drop `dev-key-123` from the api's
  Railway variable once iPads have reloaded (a week). Still not a secret.
- **Refine only edits a render in our bucket** (`PHOTO_URL_PREFIX` in
  `refine_render`), and `select_render_patch` refuses ANY url on a session with
  no renders. Together those were a way around `_fetch_photo`'s SSRF guard.
- **The feedback prompt starts EMPTY**; the dashboard cannot approve until the
  owner writes one (or presses "Use the rep's words"), and the api refuses an
  approve with no prompt. Approved text goes to an agent with build access.
- **8MB body limit** (`MAX_BODY_BYTES`, main.py, registered before CORS so the
  413 is readable); `status` is no longer writable through
  `PATCH /sessions/{id}`; `/generate/status` and `/cancel` return fixed text.
- Pillow 13.0, plus floors for starlette, cryptography, urllib3, h2, anyio in
  requirements.txt.
- **The Supabase org is on PRO now**, so daily database backups (7 days) exist;
  storage objects are not in them. Notes below that say "free plan" are stale.

There is no UPDATE policy, so an upsert over an EXISTING object fails (400,
for the rep's authenticated role too). **Every house-photo upload is a NEW
object now** (2026-10-28, see "KEVIN'S SURFACE APPOINTMENT"): the old
`draft-<localId>.jpg` overwrite failed every time and cost a retake its photo.

The DATABASE was never the exposure: the advisor reports RLS enabled with NO
policies on `configurations`, `options`, `product_lines` and `dimensions`, so
the anon key cannot read a single row. Fail-closed, and correct -- everything
goes through the backend on the service key, which bypasses RLS.

**THE CUSTOMER SHARE LINK IS GONE (user, 2026-10-22), replaced by the
THANK-YOU LETTER below.** `routers/share.py`, the `/sessions/{id}/share`
routes, the list's `shared` flag and Home's "Link live" chip were all
deleted. The 5 links already sent now 404. The `share_token` column is left
in place, unused. Do not rebuild a public page without asking.

**A capture and a wall count that disagree now BLOCK generation.**
`captureWallCount()` reads the shape off the key the capture was stored under
(`B`/`_5pt`/`_6pt`) — the same mapping the camera and `_parse_capture` use — and
`generateBlockers` refuses when it disagrees with the configured wall count. A
`_5pt` capture under a 3-wall config made `_parse_capture` report
`three_wall=False`, so the renderer drew the B/C pair while the quote charged
for A, B and C: session fce21e3d billed wall A at $18,576 plus its transom and
kneewall for a wall the customer never sees. Roof-only is exempt, and a row with
no capture is never blocked. `generateBlockers` and `canGenerate` both take the
capture so the greyed button and its reason cannot drift.

**THE REP CAN HIDE EVERY PRICE FROM THE CUSTOMER (user, 2026-09-19).** A
running total that climbs while the rep is still configuring scares people
before there is anything to explain, so the number has to be blankable
mid-appointment and restorable at the moment they present.
`components/ui/Money.tsx` is the whole feature: the store, the mask and the
gesture in one file. Every on-screen price goes through `<Money text={...} />`.

Six things about it, each of which is the reason something is written the way it
is:

- **THE GESTURE IS A HELD PRESS ON A PRICE, and there is no button.** A button
  is a thing the customer sees and asks about, and it would need a home on every
  screen. The mask stays in the same spot, so it is still the target on the way
  back.
- **NOT `onLongPress`.** react-native-web's `Text` wires `onPress` and the
  RESPONDER props and DROPS everything else -- no error, no warning. The first
  version used `onLongPress` and was silently dead on the web app, which is the
  only place reps actually run this. It is built on
  `onStartShouldSetResponder` + `onResponderGrant`/`Release`/`Terminate` with a
  500ms timer. A scroll that starts on a price TERMINATES the responder, so
  dragging the page never toggles, and a tap never does either.
- **`userSelect: "none"` on the price.** iOS reads a held press over text as
  "select this" and pops its own callout -- the same collision just taken OFF
  the camera overlay, arriving one screen over.
- **`Money` takes an ALREADY-FORMATTED STRING, not a number.** Every call site
  keeps the rounding and separators it had, and a minus sign or a `/mo` suffix
  rides along in the same string. The component owns no formatting, so adding it
  cannot change a displayed figure.
- **THE MASK IS `$ - - -`, never `$0` and never empty.** A zero is a price, and
  a customer reads it as one. This reads as "not worked out yet" and keeps the
  row's shape so nothing re-flows.
- **ONE GLOBAL KEY, deliberately not per-account like the rep scope.** That one
  is keyed by email because showing the wrong rep's SESSIONS is a
  data-visibility problem; this is a display preference whose worst case on a
  shared iPad is inheriting HIDDEN, which errs safe.
- **THE TOTAL AND EACH LINE ALSO HIDE ON THEIR OWN** (user, 2026-10-14). A
  `<Money hideKey>` hides by that key alone. `"total"` is shared by every
  place the SUM shows (configurator footer, summary, quote, session detail),
  so one press hides it everywhere. Every option's price shares `"lines"`,
  so holding ANY option hides ALL of them and leaves the total (user,
  2026-10-14, correcting a first build that hid only the line pressed). Unkeyed prices are the old whole-screen switch, and it still
  masks keyed ones. A press flips what is under the finger: on a price masked
  by the whole-screen switch it turns that switch off. "total" also covers every
  figure that IS the total under another name (user, 2026-10-14: "anywhere
  that sum total shows up"): the quote's investment lines and amount financed
  (equal to the total whenever no discount is typed, so a live one prints the
  hidden number a row down), the home cards, and the editor's saved-version
  prices and their difference, which printed raw with no switch at all. The
  monthly payments hide with it too (payment x term gives the total away);
  only the discount amounts stay on the whole-screen switch. Both keys persist
  (`sunroom.hiddenPrices`).

**The PDF, the proposal HTML and the share page are UNTOUCHED.** Those are
deliverables the rep hands over knowingly, and they are built as HTML STRINGS,
so they cannot reach `<Money>` even by accident. `tests/hide_prices.test.mjs` pins
that the printed quote still prints the real total.

**The real risk is a NEW price that does not go through `<Money>`** -- it
renders a live number while everything around it is masked, so the rep believes
the screen is blank and it is not. The test SWEEPS the screens for a raw
`$...toLocaleString()` or `money()` sitting in a `<Text>` rather than trusting
whoever adds the next one to remember. Mutation-tested 6/6. `admin.tsx` is
deliberately OUT of scope: it is a back-office dashboard, not on the
appointment path.

**A PINCH MUST NOT PLOT A POINT (user, 2026-09-19).** The overlay places a
point on the FIRST touch deliberately, so that tapping roughly and then sliding
onto the exact corner is ONE gesture. The cost is that the opening finger of a
pinch is indistinguishable from a tap, so on an iPad or a Surface the rep zooms
in to aim and lands a point they never asked for.

The point is taken BACK rather than prevented, because the one-gesture
behaviour is worth keeping. `isPinchGesture` (module scope, exported for the
test) reads `nativeEvent.touches`, which react-native-web builds from the DOM's
own list, and the second finger reaches the element that is ALREADY the
responder as `onResponderStart` -- the earliest this can be known.

Three things about it:

- **`beforeGesture` is a SNAPSHOT of both arrays, not "pop the last point".**
  A tap in the trace phase can TRUNCATE the roof trace at an existing point, and
  a pop cannot put that back. Restoring `points` and `roofTrace` whole covers
  every branch in the handler, including whatever is added to it next.
- **The snapshot must be taken BEFORE the handler mutates anything**, which is
  how this fails silently: taken after, the rollback restores the state that
  already contains the unwanted point and every other check still passes. Same
  family as the `solvedHeight` ordering bug. `tests/camera_overlay.test.mjs` reads
  the grant handler AS TEXT and pins that the snapshot precedes every setter.
- **The pinch LATCHES for the whole gesture.** Lifting one finger while the
  other keeps moving would otherwise resume plotting mid-zoom.

`onResponderMove` carries the same test as a backstop. Mutation-tested 6/6.

**THE MAGNIFIER IS GONE (user, 2026-09-19).** A 190px lens used to follow the
point being plotted, added 2026-09-17 because iOS Safari's own selection loupe
was doing it by accident on the iPad and Chrome/Edge had none. The rep asked for
it removed; `loupeLayout`, the `Loupe` component and its three styles came out
of `camera.tsx` with it, and `tests/loupe.test.mjs` became
`tests/camera_overlay.test.mjs`, keeping only the selection rule below.

The ACCURACY argument that justified it still stands and is why this is written
down rather than just deleted: a fingertip covers the pixel being aimed at, and
marker accuracy feeds the camera solve directly (`test_pnp_synth.js` measures
+/-3px of click noise at ~1.5px of corner error; session `fa592874` is the case
where ONE ground flag about 55px out cost 2.2ft of solved camera height). If
mis-clicked corners start showing up again, that is the trade being paid, and
the lens is the thing to reach for -- `git log` has it.

**NOTHING IN THE CAMERA OVERLAY IS SELECTABLE** (user, 2026-09-18: the point
numbers highlighting on the iPad). Plotting a point is a LONG-PRESS DRAG OVER
TEXT, which is the same gesture iOS Safari reads as "select this" -- the number
under the finger goes blue, the OS takes the touch, and the drag the rep meant
fights a selection they never asked for. This overlay's core gesture is exactly what
iOS reserves for text.

`userSelect: "none"` on `styles.overlay`, the CONTAINER, not on each label.
`user-select` INHERITS, and RNW 0.21 only emits a rule of its own when the
DEPRECATED `selectable` prop is passed, so a bare `<Text>` inherits it -- one
property covers the markers, their numbers and the crosshair, and cannot be
forgotten on whatever is added there next.

**ZOOMED IN, ONE FINGER STILL MOVES A POINT** (user, 2026-11-05): with the
page pinch-zoomed, a one-finger drag on a placed point panned the page and the
point stopped after a few pixels, because the browser claims the touch and
cancels ours. `touchAction: "pinch-zoom"` on the same `styles.overlay`: one
finger belongs to the points, two fingers still pan and zoom around the photo.
Never `none`, which would take away moving around while zoomed. Not tried on
a real Surface or iPad yet; the test pins that RNW emits `touch-action`.

**`pointerEvents="none"` does NOT cover this.** Every overlay child already has
it, and it made no difference: iOS selection runs BELOW React's event system and
still finds the text under the finger. The two rules solve different problems --
`pointerEvents` stops `locationX` going relative to a child, `userSelect` stops
the OS claiming the gesture.

`node tests/camera_overlay.test.mjs` pins it, and pins the part that would fail
silently: RNW
must compile that key to `-webkit-user-select`, because iOS needs the prefix and
a style key the library DROPPED as unknown leaves no error, no warning and no
trace -- the numbers just highlight again on the next iPad.

**CAPTURE ASSIST: A LIVE ROOM OUTLINE ON THE CAMERA SCREEN -- LIVE
2026-11-14.** Behind `EXPO_PUBLIC_CAPTURE_ASSIST=1`, set by BOTH
`scripts/preview-build.mjs` and production's `_web: export bundle` task (the
test requires the latter). Removing that line from tasks.json is how to switch
it off for reps. One "Outline" switch on the camera screen, on by default.

- `utils/captureAssist.ts` `roomOutline`, drawn by
  `components/camera/RoomOutline.tsx` in place of GuideLines once a wall can
  be drawn. It needs NO dimensions and no camera solve, which is why it works
  at capture time before anything is typed: the unclicked corners come from
  vanishing points of the clicked ones. Exact (<1px) against a projected box
  for 3-wall, level or tilted. The 2-wall near-corner top uses "the horizon is
  square to the line from the photo CENTRE to the vertical vanishing point";
  using the local vertical instead was 106px off on a tilted camera. It draws
  the BOX, not the roof: the roof shape is not known on the camera screen.
  It also names two mistakes (ground points swapped, house corners leaning).
- **UNDER AN EXISTING ROOF THE OUTLINE FOLLOWS THE ORANGE TRACE** (user,
  2026-11-14; LIVE in production the same day). Each wall stops at
  the traced line instead of its own box top: under a gable the front wall
  grows a peak, under a shed roof the side walls slope, walls-only stays
  flat, and the bay lines run up to the line too. Built that way round on
  purpose: the trace is the one measurement of the existing roof, so
  snapping TAPS to the outline was rejected (it would flatten gables and
  wings toward a level-eave guess). No dimensions needed: each wall's two
  upright edges meet the trace, and the stretch between is its top
  (`faceOf`, `Outline.faces`; `walls` stays the plain box). Same rule as the
  renderer's 2D cut, so it previews the render's shape. Two rules that each
  failed a test first:
  - **A tap within 12px of a corner's upright counts as meeting it**
    (`NEAR_PX`). From the yard Top A/C sit INSIDE the front corners, so the
    trace runs out to each corner and turns back: it TOUCHES the upright
    without crossing it, and a crossing test alone lost every gable peak.
  - **A wall's bay lines only look at that wall's own stretch of the trace.**
    The side wall's roofline (Top A -> front corner) also crosses the front
    wall's bay lines and is nearer; without the span limit the middle bay
    stopped there.
  - **THE TAP NEAREST EACH FRONT CORNER IS THAT CORNER** (`adoptCorner`; user
    screenshot, 2026-11-14: the gable never closed). The outline's front
    corners are a GUESS from six points and lean; on that job the guessed
    corner sat 13px off a well-placed tap, past `NEAR_PX`. It now takes the
    tap nearest in x to each front ground corner, within 8% of the photo
    width, and runs the wall to it: the SAME rule the renderer uses
    (`threeWallTrace`/`roofFit` put those taps into the camera fit). Top A and
    Top C (the trace's two ends) are never adopted.
  - **IT CONNECTS AS THE REP GOES** (user: reps will not know to finish the
    trace first). With one end met, a wall follows the taps over it and closes
    to its box corner, so the gable shows once the peak is tapped. **On a
    3-wall only the FRONT wall does this**: the side walls overlap the front
    in the picture (seen through the glass), and wall C grabbed the peak when
    allowed to. 2-wall walls do not overlap, so both may.
  Example sheets: `docs/outline_follows_roofline.png` (roof shapes) and
  `docs/outline_trace_stages.png` (the screenshot's job, three stages).
- The outline is inside the photo area, so it appears in the Print-all capture
  screenshot, where it replaces the guide lines that were there before.
- `tests/capture_assist.test.mjs` (the trace rules mutation-tested). Not yet
  tried on a real iPad or Surface.

**SNAPPING POINTS TO THE PHOTO WAS BUILT, MEASURED AND REMOVED (user,
2026-11-14: "completely get rid of all snap logic"). Do not rebuild it without
asking.** What the measurement found is the reason, and worth keeping: on 114
real captures (652 rep-placed points), reps often put a point on plain siding
or grass ON PURPOSE (the room is not built yet), and real photos are texture
everywhere. "Snap to the strongest corner/edge within 12px" dragged 75% of
reps' careful points more than 3px and made a nudged point worse as often as
better (40% / 42%). Requiring a corner to beat every rival nearby by 2.2x,
dropping edge snapping (it mostly pulled points onto the NEXT siding line) and
a 6px reach got that to 3% moved and 1% worse / 2% better, and a
train/test sweep found no setting that beat no snapping on closeness to the
rep's own point. Small help, real risk of fighting; the outline was the part
worth keeping. The test fails if `utils/edgeSnap.ts` or a Snap switch returns.

**`onLayout` is not a reliable measurement on web — do not gate anything on it
alone.** The camera's saved-capture restore waits for the overlay's measured
size, which came only from that View's `onLayout`. On web it does NOT fire on a
cold page load; it DOES fire after a fast-refresh remount, so the restore
appeared to work in development and failed for a rep opening the screen for
real, showing the photo with "0 of 6 points" and no error. A real viewport
resize did not produce a measurement either. `camera.tsx` now measures the node
directly through a ref as a fallback, polling briefly and bounded to two
seconds. If you add anything that waits on `onLayout`, give it the same
fallback, and test it on a COLD load rather than after an edit.

**The before photo must fall back to the ROW, not just the session context.**
`photoUri` is only populated on the way through the flow, so a reload or deep
link onto a screen leaves it empty. `editor.tsx` took its before image from
`photoUri` alone and Present then silently dropped the before/after comparison,
showing the render alone captioned "Proposed design" — the comparison is the
whole point of that screen. `quote.tsx` had always used
`photoUri || session?.house_photo_url`; the editor now does too. Any new surface
that shows the "before" needs the same fallback.

**The camera permission gate belongs to capture mode only.** It used to return
before everything else, so reopening a saved design to re-plot points demanded a
camera permission the screen never uses, and a rep who had denied it could not
reach their own capture. Guarded on `mode === "camera"`.

**NOTHING THAT IS NOT AN IMAGE GOES INTO THE BUCKET, and the bytes are the
only thing that can tell you** (found in Sentry, 2026-09-21). Twenty
`/generate/preview` failures over eight days -- `cannot identify image file
<_io.BytesIO object>` -- all from one rep on an iPhone, all on the FREE
preview, which is the screen that exists so nobody spends a credit on a bad
setup.

The cause, measured by reading the first bytes of the 60 most recent house
photos: **56 were JPEG and 4 began `3c21444f43545950`, which is `<!DOCTYP`.**
Four objects named `.jpg`, served as `image/jpeg`, that are this web app's own
index.html.

**THE SPA REWRITE IS WHAT MAKES IT SILENT**, and it is not a bug in the
rewrite:

```json
{ "src": "/(.*)", "dest": "/index.html" }
```

That is correct single-page-app routing and it means a path on our own origin
NEVER 404s. So when `photoUri` goes bad -- a dead `blob:` after iOS Safari
evicts the tab, an app-origin path after a state round trip -- `fetch()`
returns **200 with a web page**, `.blob()` hands it over, and the upload
labelled it `image/jpeg` and stored it. Supabase does not validate. It serves
200. The rep finds out two screens later when the renderer 502s with a message
about a BytesIO object.

**A LABEL CANNOT CATCH THIS AND NEITHER CAN A STATUS CODE.** The response was
200 and `blob.type` is only ever what the server said. `sniffImage` reads the
first twelve bytes and `uploadHousePhoto` refuses anything that is not a format
Pillow can open -- because Pillow is the thing that has to read it. HEIC is
named rather than lumped into "unknown": iOS shoots it, the library picker can
hand one over, `pillow-heif` is NOT in requirements, and it would fail
server-side in exactly the same confusing way.

The win is WHERE it fails. A stored non-image poisons that design permanently
-- every preview and every generation for it fails until someone re-takes the
photo -- so this throws while the rep is still holding the camera, with a
sentence they can act on.

Two things found beside it and deliberately NOT changed:

- **`configure.tsx`'s `ensurePhotoUploaded` returns any `^https?:` uri
  untouched as "already durable"**, which includes a url on our own origin. It
  short-circuits before `uploadHousePhoto` is even called, so the guard above
  does not cover that path. It has not produced a bad object (all four are
  `preview-*`), so it is written down rather than changed.
- The four objects are ORPHANS -- no `configurations` row references any of
  them, because preview uploads under a fresh timestamped name and only caches
  it in memory. Left in place: inert now the bucket is not enumerable, and
  deleting data is not something to do unasked.

`node tests/photo_upload.test.mjs`, mutation-tested 5/5. **The old test could not
have caught this**: its fetch stub returned the STRING "blob", which has
`.slice` but no `.arrayBuffer`, so the sniff skipped itself and every case
passed without running. The stub hands over real bytes now.

**`uploadHousePhoto` must not re-upload a photo that is already in the bucket.**
A reopened design's `photoUri` IS its stored URL, and generate used to re-upload
it under `temp-${Date.now()}`, repointing `house_photo_url`. `photoUri` is the
FIRST field of the render key, so that silently invalidated the `render_key` of
every checkpoint on the row: the design compared as CHANGED for ever, Regenerate
offered "this replaces your current design render" after the rep had changed
nothing, and the bucket gained a duplicate photo per generation. The guard lives
in the shared function, so preview and the offline flusher are covered too.
`node tests/photo_upload.test.mjs`.

Latest complete run: **29 checks plus TypeScript passed** (2026-09-08).
The subsequent session-list request test passed with manual-sync and TypeScript
checks; a complete run including that new test has not yet been recorded.
Recent coverage includes presentation/editor flow, checkpoint failures and
comparison, draft-save locking, render status, manual sync, proposal output,
quote loading/catalog failures, sharing/revocation, serialized quote-input saves,
and stale home-list requests. Tests include source-extracted handlers and React
test-renderer components with mocked platform/API dependencies. Expected failure
logs and react-test-renderer deprecation warnings are not test failures.

These checks do **not** establish a regression-free real appointment. Full
authenticated browser flow, final native iPad behavior, live PDF layout/printing,
real sharing and a complete capture-to-reopen matrix remain unverified. Earlier
browser work used an isolated presentation fixture; the full app hit its sign-in
gate. Do not bypass auth or claim that fixture verified the full app. Use free
composites for renderer checks before deciding paid AI runs are needed.

The latest reliability/polish work was frontend-only. Documentation edits need
no restart; frontend changes normally apply through Expo fast-refresh. Follow
the existing process-specific restart table below for future backend edits.

## Monorepo Structure

This repo has three sub-projects:

- **`sunroom-app/`** — React Native / Expo mobile + web frontend
- **`sunroom-backend/`** — FastAPI backend with Celery async task queue
- **`sunroom-backend/sunroom-3d/`** — Node.js / Express headless renderer (Three.js via Puppeteer, port 3001)

Inside `sunroom-backend/` (tidied 2026-08-27 — the root was 72 entries, mostly
one-off debug logs and A/B output from the render saga; all of it is still in
git history):

```
app/          the service — routers, tasks, prompt builder, auth
sunroom-3d/   the renderer, with its own tests/
tests/        runnable checks (no framework, no credits, plain asserts)
tools/        measurement + A/B scripts
```

`tests/` and `tools/` put the repo root on `sys.path` themselves, so run them
from `sunroom-backend/`: `python tests/test_auth.py`, `python tools/comp_only.py`.
`sunroom-backend/README.md` has the per-file table.

**Tidied again 2026-10-05** (user: "test files and other stuff everywhere"):

- **Every frontend check is `sunroom-app/tests/<name>.test.mjs`**, fixtures in
  `tests/fixtures/`. There are NO tests in the app root, `hooks/` or
  `components/` any more. Each test resolves paths from `APP_ROOT`, the app
  root, so a path in a test reads exactly as it would from `sunroom-app/`. Run
  one with `node tests/<name>.test.mjs` from `sunroom-app/`. A new test needs no
  registration: `scripts/check.mjs` runs every `tests/*.test.mjs`.
  `animation.test.mjs` is the one that walks up from its own folder instead,
  which lands on the same root.
- **Working notes live in `docs/`** (TODO, DEPLOYMENT, HANDOFF, SECURITY_AUDIT),
  gitignored as a folder. AGENTS.md and README stay at the root, and
  so do DESIGN.md and PRODUCT.md, because the design skill looks for them there.
- **The contract tool writes to `tools/contract_output/`** by default, not the
  current directory, which is how its PNGs ended up in the repo root.
- **`.env` backups go in `sunroom-backend/.env.backups/`**, which `.env.*`
  keeps out of git AND out of the Docker upload.

## Dev Commands

Four processes run in separate terminals: API, Celery worker, 3D renderer, Expo.
Redis runs as an automatic Windows **service** (not a terminal).

### Frontend (`sunroom-app/`)

```bash
npm start          # Expo dev server
npm run android    # Android emulator
npm run ios        # iOS simulator
npm run web        # Web browser
```

### Backend (`sunroom-backend/`)

```bash
# API server
python -m uvicorn app.main:app --reload

# Celery worker (required for AI generation)
# NOTE: on Windows use --pool=solo (prefork doesn't work); the module is
# app.worker.celery_app. Celery does NOT autoreload — restart it after editing
# tasks.py / prompt_builder.py / routers.
celery -A app.worker.celery_app worker --loglevel=info --pool=solo

# 3D renderer service — run from sunroom-backend/sunroom-3d/
node ./server.js
```

> **The renderer is NOT run with `--watch`.** It used to be; it isn't any more.
> Never assume a `server.js` edit has taken effect — it is loaded once at process
> start and the user restarts it by hand.

### CI runs the free checks; there is NO CD, and that is deliberate

`.github/workflows/checks.yml`, added 2026-09-20 (user asked for it). Four jobs
on every push to main and every pull request: the 42 frontend checks +
TypeScript, all 23 renderer checks, the 15 free backend checks, and a real
`expo export` followed by `smoke:web`. Free — no AI credits, no Supabase, no
network past the package installs.

It exists because deploying is three hand-run tasks from one workstation, and
the only thing between a broken bundle and a rep in a driveway is whoever is at
the keyboard remembering to run `check.mjs`. That works with one developer. It
stops working the first time it is somebody else, or the same person in a hurry.

**WHY NO CD, and this is the part to re-read before adding one: THE WORKING
TREE LEADS THE REPO HERE.** Work is deployed from the workstation and committed
afterwards, sometimes days later — that is how this project has always run, and
it is why the commit backlog got to 50 files. Anything auto-deploying from
`main` would therefore ship a version BEHIND production, and a docs-only commit
would roll reps back. The fix is not a smarter workflow; it is committing and
deploying in the same motion, and until that is the habit, CD is a loaded gun.

The other half: there is no staging. `Deploy: WEB` and `railway up` go straight
to the people using it, and `verify-web.ps1` — the thing that actually proves a
deploy landed — is a human reading one line. A CD pipeline would need somewhere
to land that is not production before any of that is worth automating.

Four things in the workflow that are load-bearing:

- **`SUPABASE_URL` points at `https://ci.invalid`.** `database.py` builds the
  client AT IMPORT, so the tests need the variable to exist even though not one
  of them makes a call. Unroutable on purpose: production and development share
  one project (see above), so a check that CAN reach it is a check that can
  write to live customer rows.
- **`test_gpt_ratio.py` is skipped BY NAME.** It is the one backend check that
  needs the network, and a suite that needs the network is a suite that goes red
  for reasons nobody caused.
- **The bundle job asserts puppeteer resolves before running `smoke:web`.**
  That script EXITS 0 WITH A "SKIP" when it cannot find one, which is right on a
  workstation and would be a check that cannot fail in CI — the exact pattern
  this file already collects five instances of.
- **EVERY JOB CARRIES A `timeout-minutes`, and that is not boilerplate.** On
  2026-09-21 the bundle job's renderer `npm ci` printed puppeteer's deprecation
  warning and then produced NOTHING for six hours, until GitHub's own ceiling
  killed it: **~360 of the 2,000 free monthly minutes in one step.** An
  unbounded job turns a stall into six hours of billed runner, and the three
  jobs that finished in under a minute each proved nothing about the one that
  did not.
- **THAT STALL WAS NEVER TRANSIENT, AND THIS FILE SAID IT WAS FOR THREE DAYS**
  (user, 2026-09-27: "the web bundle loads check never finishes"). The entry
  above used to end "the renderer job ran the identical install in the same run
  and passed, so the stall was TRANSIENT" — one run's worth of reasoning,
  written down as a fact. `gh run list` is what settled it: EVERY run that
  reached that step has been killed by its own ceiling — 6h1m7s, then 30m25s,
  then 30m21s once the timeouts existed. The log is identical each time
  (deprecation warning, nothing for the whole budget, `Terminate orphan
  process: sh` / `node` at the end, which is the postinstall still running).
  **One green run beside one red one is not evidence of flakiness; the run
  LIST is.**

  What that postinstall does is fetch TWO builds from Google — chrome and
  chrome-headless-shell, ~250MB — and the renderer job's copy of the same
  install takes **5 minutes** when it works at all (02:49:22 -> 02:54:06 on the
  last green one).

  **THE BUNDLE JOB NOW DOWNLOADS NO BROWSER.** `PUPPETEER_SKIP_DOWNLOAD=true`
  on that `npm ci`, and `PUPPETEER_EXECUTABLE_PATH` pointed at the Chrome the
  runner image already ships (153 on ubuntu-24.04). It needs a browser only to
  LOAD A PAGE. Measured before shipping, not assumed: that variable is read in
  puppeteer 21's own `getConfiguration.js`, `smoke:web` passes 7/7 against a
  system Chrome 133 through it, and pointing it at a path that does not exist
  fails with "Tried to find the browser at the configured path" — which is what
  proves the variable, and not the bundled download, is choosing the browser.
  The path is asked of the image with `which` rather than hardcoded: a runner
  image moves things, and an assignment from a failed `which` takes the step
  down with the reason on screen.

  **THE RENDERER JOB KEEPS ITS DOWNLOAD, DELIBERATELY.** Its checks measure
  rendered PIXELS, so the build puppeteer 21 pins is part of what they assert;
  swapping it for whatever Chrome the image ships this month would change the
  thing under test.

  **AND IT STALLED ON THE VERY NEXT RUN, WHICH IS THE REAL SHAPE OF THIS.**
  The bundle job went green in 1m51s (`Google Chrome 153.0.8010.52`, 7/7
  screens) and the renderer job hung on the identical postinstall for its whole
  30 minutes. Counted across every run of the workflow, the download is a coin
  flip:

  | run | renderer | bundle |
  | --- | --- | --- |
  | 09-21 a | ok 12m4s | **6h0m46s** |
  | 09-21 b | **30m19s** | ok 7m28s |
  | 09-24 | ok 12m14s | **30m18s** |
  | 09-28 | **30m14s** | ok 1m51s (no download) |

  **4 of 7 attempts hung** — and exactly one job stalled per run until the last
  one, where the renderer stalled with NO other download running anywhere. That
  is what rules out the two jobs competing for the same egress, which is the
  obvious theory and is wrong.

  So the renderer job CACHES `~/.cache/puppeteer` on the lockfile hash (a
  puppeteer bump misses the key and re-downloads, which is right), and its
  `npm ci` runs in a `timeout 300` loop, five attempts. On a hit the postinstall
  finds both builds and touches the network not at all; the loop is for the
  fill, where one 30-minute stall becomes five 5-minute attempts. `npm ci`
  itself is **3 seconds** here — all of the time is the browser — so a retry
  costs nothing but the download.
- **There is no explicit `npx puppeteer browsers install chrome`, and there
  must not be.** It was in both node jobs and it was a SECOND download of a
  browser `npm ci` had already fetched — puppeteer 21's `postinstall` runs
  `node install.mjs`, which provisions the build it pins. Verified rather than
  assumed: with only `npm ci`, `puppeteer.launch()` comes up on Chrome
  121.0.6167.85. So the extra step bought nothing and doubled the chance of
  exactly the stall above. It was also the riskier half — with no version
  pinned it fetches latest stable, which need not be the build puppeteer 21
  expects.
- **The export uses the same `EXPO_PUBLIC_API_URL` the deploy task inlines.**
  A bundle built without it bakes `http://localhost:8000`, which is how the site
  went down on 2026-09-13; building it the other way in CI would prove nothing
  about the bundle that actually ships. Nothing there is a secret and the job
  never deploys what it builds.

Every exit code was verified by MUTATION rather than assumed, because a green
pipeline that cannot go red is worse than none: `check.mjs` (sets
`process.exitCode`), a renderer test, and `smoke:web` all return 1 on a forced
failure.

**ITS FIRST REAL RUN FOUND SOMETHING, AND IT IS THE THING CI IS FOR: this
project does not build on a machine that has never seen it.**
`sunroom-app/services/config.ts` is GITIGNORED -- it holds the Supabase url,
the anon key and the api key -- so a fresh clone has no such file, TypeScript
cannot resolve `@/services/config`, and `expo export` dies on the same import.
Two of the four jobs failed for that one reason. Nothing was wrong with the
code; the repo simply was not self-sufficient, and no amount of local testing
could ever have shown it.

The workflow writes the file from `config.example.ts` with values that are
deliberately UNROUTABLE, exactly as the backend job does. Two things about
those values:

- **Nothing in CI talks to Supabase.** The frontend checks are offline by
  design and `smoke:web` requires screen modules out of Metro's registry
  rather than navigating to them. A real url would only buy a check that CAN
  reach production.
- **It must still LOOK like a url.** supabase-js throws "supabase_url is
  required" AT IMPORT when it is empty, which would take every screen down in
  the bundle job for a reason that has nothing to do with the code under test.

**THE TRAP WHEN REPRODUCING THIS LOCALLY**, which very nearly shipped: proving
the fix means deleting your own `config.ts`, writing the CI one, and running
`export:web` -- and that leaves `dist-web` holding a bundle baked against
`https://ci.invalid`. One `vercel deploy --prod` away from the 2026-09-13
outage, by a different route. Restore the real config and REBUILD before going
anywhere near a deploy, then grep the entry bundle for the placeholder.

### Doc rule — Codex UPDATES THIS FILE, ALWAYS, WITHOUT BEING ASKED

**User, 2026-09-20: "I want AGENTS.md updated as we create new features or
anything important. So if you make a change and think it would go in
AGENTS.md, add it automatically after you make the change without me
asking."** Standing authorization, the same shape as the deploy rule below.
Do not ask whether to write it up, do not offer to, and do not end a response
with "want me to document this?" — make the change, write it up, then deploy.
The write-up is part of the change, not a follow-up task.

**The test is simple: would the next session get this wrong without it?** If
yes it goes in. That covers a new feature, a rule the user states, a decision
about what NOT to build, a trap that cost a cycle, a measurement worth not
repeating, and a feature REMOVED — a thing torn out on purpose looks exactly
like an oversight to whoever reads the code next, which is why the gutter
pricing and the skylights each have a section saying they are gone and why.

Four things about how to write it, all of them learned from this file being
wrong:

- **WRITE THE REASON, NOT THE BEHAVIOUR.** The code already says what it
  does. What is not recoverable from the code is why the obvious alternative
  is wrong, and that is the whole value here. "The pane is dark" is worthless;
  "a lit panel washes to a pale patch, which is the 2026-07-21 tan-strip
  failure one surface over" is why nobody re-lights it.
- **MEASURE, AND PUT THE NUMBER IN.** "The skylight was crooked" cost a
  session; "18.4 deg on a BC studio, 0 on an ABC studio" says immediately why
  it passed review. A claim with no number in it is the kind that gets
  re-litigated.
- **EDIT IN PLACE, DO NOT APPEND.** A new section that contradicts an older
  one leaves two answers and no way to tell which is current. Find the section
  that owns the subject and change it; if it is superseded, say so in place.
  This file already carries "supersedes older descriptions below where they
  disagree" for exactly that reason.
- **A COMMENT AT THE CALL SITE IS NOT A SUBSTITUTE, AND IT CAN LIE.** The
  Champion Rep bug shipped under a comment that stated the wrong behaviour as
  a decision. Write the rule where the next session will read it BEFORE
  opening the file.

Do NOT write up: a typo, a rename, a formatting pass, or a restatement of
something already in here. Length has a cost — this file is loaded into every
session — so an entry that tells the next session nothing is worse than no
entry.

### Deploy rule — Codex DEPLOYS, ALWAYS, WITHOUT BEING ASKED

**Updated 2026-09-19 (user): "from now on, YOU will always be the one to deploy.
Just deploy automatically after changes are made."** This is standing
authorization. Do not ask whether to deploy, do not offer the commands, do not
end a response with "run this when you're ready" — finish the change, run the
deploy for every service the table below names, and report what landed. The
2026-09-13 version of this rule said the same thing more weakly and it still
got handed back, which is what prompted the stronger wording.

Deploy only work that is FINISHED and CHECKED: the relevant test suites pass
and, for a renderer change, `git diff` has been audited for probe colours (see
the audit note below). A deploy is how the change reaches reps, not a way to
find out whether it works.

The exact commands live in `.vscode/tasks.json` — READ THEM FROM THERE rather
than retyping. The project id and `--path-as-root` both matter, and the absence
of the latter is not a no-op (see the trap note in that file). Afterwards run
`railway logs --service <name>` and quote the startup line; that is the proof it
landed, and a "Deploy complete" on its own is not.

**IF THE HARNESS BLOCKS THE COMMAND, THAT IS NOT THIS RULE FAILING AND WRITING
IT DOWN HARDER DOES NOT FIX IT.** `railway up` against production is refused by
Codex's auto-mode classifier ("Production Deploy") regardless of what
this file says, because the permission check sits outside the project. When
that happens, say so in one line, give the exact commands, and name the fix:
the user adds a Bash allow rule for `railway up` in their Codex settings
(the Code tab's own settings UI, or `.Codex/settings.json`). Do not attempt to
route around the refusal.

**This supersedes the restart rule below (user, 2026-09-08).** The app is
deployed, so "restart the Celery worker" answers a question nobody is asking.

| Edited | Task (Ctrl+Shift+P -> Tasks: Run Task) |
| --- | --- |
| `sunroom-app/**` | **Deploy: WEB** |
| `sunroom-backend/app/**` | **Deploy: BACKEND (api + worker)** |
| `sunroom-backend/sunroom-3d/**` | **Deploy: renderer (Railway)** |
| docs, `tests/`, `.vscode/`, `scripts/` | nothing |

Three things this rule carries, each of which has already cost a cycle:

- **`api` and `worker` are ONE image with two start commands, so an `app/**`
  change needs BOTH.** Deploying only the api leaves every Celery task running
  the old code, silently — which is the stale-worker failure of the restart
  table, moved into production where there is no terminal to notice it in. It
  happened on 2026-09-08: `RENDER_TIMEOUT` shipped to the api while the worker,
  the only process that runs `generate_sunroom`, kept the old value. Name the
  combined task, never "Deploy: api".
- **A green Vercel status does not mean the site changed.** An Instant Rollback
  pins the production domain and later deploys do not reclaim it. `Deploy: WEB`
  ends with `Deploy: verify web`, which compares the bundle hash in the local
  `dist-web/index.html` against the one the live page serves. Tell the user to
  read that last line; LIVE means it landed, STALE means promote the deployment.
  **Wait ~20s and re-run it before promoting anything**: right after "Aliased"
  the domain can still serve the previous bundle (2026-09-30 and 2026-10-01,
  STALE twice, then LIVE with no action taken).
- **`git push` deploys nothing, anywhere.** Both Railway services build from an
  uploaded image and the web bundle is built locally and uploaded. Connecting
  the repo to Vercel is what 404'd the live site on 2026-09-07.
- **NEVER run `npm run export:web` from a bare shell.** `EXPO_PUBLIC_*` are
  inlined at BUILD time, and the values live in the VS Code task's `env`, not in
  a `.env` file — there is none. A build without them bakes
  `http://localhost:8000` (api.ts's fallback) into the bundle, and the deployed
  site answers every request with "can't reach the server". That shipped to
  production on 2026-09-13. Export with the env set AND `--clear`: Metro caches
  the bundle, so a second build with the right env silently re-serves the wrong
  one — the first fix attempt looked identical to the bug.
  **`npm run export:web -- --clear` does NOT clear anything**: that script is
  `expo export ... && node -e "<copy host config>"`, so npm appends the flag
  to the NODE step, which dies on `bad option: --clear` -- no vercel.json, no
  `.vercel` link copied, and an uncleared bundle. Run `npx expo export -p web
  --output-dir dist-web --clear`, then the script's node step on its own.
  Verify by grepping the LIVE bundle, not the local one:
  `curl -s https://sunroom-henna.vercel.app/_expo/static/js/web/<entry>.js | grep -c railway.app`
  (the localhost literal is always present as the `||` fallback, so its presence
  proves nothing — the railway URL's ABSENCE is the failure).
- **AUDIT `git diff` BEFORE ANY RENDERER DEPLOY.** The colour-probe method below
  tags geometry `0xff00ff` inside the SHIPPING `scene.html`, and the restore is a
  separate shell step that can silently not run — a rejected tool call, an
  interrupted command, a `&&` that short-circuits. On 2026-09-13 a magenta
  threshold survived several probe rounds and was one command from production;
  only reading the diff caught it. `grep -c "0xff00ff\|0x00ffff" scene.html`
  must be 0, and every non-comment `+`/`-` line should be one you meant.

The table below is now LOCAL-DEVELOPMENT ONLY. It still describes what the four
dev terminals need when iterating on this workstation; it is no longer what to
end a response with.

### Restart rule (local development only — superseded above)

After making changes, **end the response with an explicit restart line** naming
every process that must be restarted for those edits to take effect, or state
plainly that nothing needs restarting. Do not leave the user to work it out, and
do not say "restart the services" — name them. Getting this wrong silently
produces a render from stale code, which reads as "the fix didn't work" and
costs a whole debugging round trip.

| Edited                                                                                                       | Restart                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sunroom-3d/scene.html`                                                                                      | **Nothing.** Re-read from disk on every render (`setCacheEnabled(false)`), so edits apply to the next generate.                                                               |
| `sunroom-3d/server.js`, `pnp.js`                                                                             | **3D renderer** (`node ./server.js`). Loaded once at process start. A stale `server.js` makes the PnP camera and the drawn geometry disagree — the structure tilts/misaligns. It also DROPS anything new the response carries (`visibleWalls`, `doorSpots`), and those degrade silently, so the only symptom is a prompt identical to the one before the feature existed. |
| `app/tasks.py`, `app/prompt_builder.py`, `app/judge.py`, `app/replicate_service.py`, anything Celery imports | **Celery worker.** It does NOT autoreload.                                                                                                                                    |
| `app/routers/*`, `app/main.py`, `app/database.py`, `app/auth.py`                                             | **API server** (uvicorn `--reload` picks these up on its own) **and the Celery worker** if the worker imports the same module.                                                |
| `sunroom-backend/.env`                                                                                       | **API server AND Celery worker** — both read it at startup. See the env trap below; a restart is necessary but not always sufficient.                                          |
| `app/auth.py`, `app/config.py`                                                                               | **API server AND Celery worker.** `AUTH_ENABLED` is read at import; the worker imports config through `tasks.py`.                                                             |
| `sunroom-app/**`                                                                                             | **Nothing.** Expo fast-refresh. A state-shape change may need the configurator screen reopened so hooks re-initialize.                                                        |

> **A feature that "did not show up" is stale-process OR dropped-field, and the
> logs now say which.** Every render prints
> `[render] visible walls: B+C | door spots: B@0.041` on the renderer side, and
> Celery prints `renderer reported: visibleWalls=[...] doorSpots=[...]` right
> before it builds the instruction. No renderer line at all = it never
> restarted; spots present but no position sentence = Celery is stale; spots
> absent from a restarted renderer = the field is being dropped on the way out.

> **Scope traps in `server.js` / `scene.html` (2026-09-01).** Both files are one
> long module, and a `const` added near a related line is easy to put in the
> wrong function or below its first use. Two `ReferenceError`s in one session
> came from exactly that: `roofOnly` declared inside `parseConfig` but read in
> the render handler, then declared below the roof-rise block that reads it. The
> renderer only fails when a render runs, so `node --check` will not catch it.
> When you add a `const` to either file, confirm the declaration and every use
> sit in the same function, with the declaration first.
>
> **It happened a third time (2026-09-03), to a FUNCTION.** `function
> visibleWalls` went in at column 0 — so it looked module-level — but landed
> between `function parseConfig` and that function's closing brace, which scopes
> it to `parseConfig`. JS ignores indentation. The render drew the whole
> composite and then threw `[render] error: visibleWalls is not defined`.
> Indentation is not scope in this file: check which braces you are actually
> inside, and note that a hand-listed pass-through (see the `/render` response
> note in the test list) is the same class of "looks fine, silently drops
> something" bug. `node tests/test_visible_walls.js` now guards both.

> **`.env` TRAP — cost a whole session of mis-attributed bugs (2026-08-23).**
> `FLUX_REPAINT_MODE` is a module-level constant read once at import
> (`app/tasks.py:58`), and `load_dotenv()` (`app/config.py:13`) is called WITHOUT
> `override=True` — so a real environment variable beats `.env` forever. A server
> launched from a shell that exports `FLUX_REPAINT_MODE` will never pick up the
> `.env` value, no matter how many times it restarts.
>
> A stale server was found sending `kontext` while `.env` said `gpt`: composites
> drew the old door hardware and glass, the repaint ran FLUX Kontext instead of
> gpt-image-2, and `build_gpt_instruction()` was never called at all. **Verify the
> mode the SERVER is using, not the one `.env` claims** — render a session through
> `/generate/preview` and through `tools/comp_only.py` and compare glass tone; they must
> match.

No formal test suite, but there are real runnable checks — no AI credits, and only
`tests/test_gpt_ratio.py` needs the network:

```bash
# Backend — run from sunroom-backend/ (they add the repo root to sys.path themselves)
python tests/test_auth.py               # identity, roles, ownership isolation
python tests/test_checkpoints.py        # restore points: pairing + copy-back
python tests/test_gpt_prompt.py         # gpt prompt: colour, kneewall, door, door_t,
                                        # two doors of one style saying only what
                                        # is true of both, the glass-to-the-floor
                                        # claim, and ONE noun for the structure
python tests/test_prompt_builder.py     # the older long-prompt builder
python tests/test_restore_unchanged.py  # refine edits stay where asked
python tests/test_mask_opacity.py       # the re-lock may never blend a drawn pixel,
                                        # and must hold a member the model misplaces
python tests/test_gpt_ratio.py          # gpt-image-2 still takes our ratios (NEEDS NETWORK)
python tests/test_prepare_photo.py      # the house photo is resized IN MEMORY, and
                                        # its bytes are byte-identical to what the
                                        # old upload+download path produced
python tests/test_draft_load_columns.py # /sessions/draft/load's column list is
                                        # load-bearing: it feeds the flow re-seed
python tests/test_salesperson_name.py   # the contract names WHO DID the session:
                                        # stamped at CREATE only, and a database
                                        # without the column still creates one
python tests/test_job_claim.py          # a generate job sent twice runs ONCE:
                                        # the worker claims queued->generating
python tests/test_poll_timeout.py       # one prediction gets 5 minutes, then it is
                                        # CANCELLED and retried; a cancelled one
                                        # stops the loop instead of re-polling
python tests/test_render_timeout.py     # STRUCTURAL: the /render client timeout must
                                        # outwait server.js's own relaunch-and-retry,
                                        # or that retry is dead code
python tests/test_keep_regions.py       # a traced KEEP object ships as photographed:
                                        # cut from the re-lock AFTER the 64px grow
python tests/test_gallery.py            # example photos: no client path reaches
                                        # the signer, notes never ship, admin-only edits
python tests/test_contract_boxes.py     # the checkbox detector: pages 1 and 3 have
                                        # NO boxes, so every detection there is a
                                        # false positive and the score is objective

# 3D renderer — run from sunroom-backend/sunroom-3d/
# (all of them: `for t in tests/*.js; do node "$t"; done`)
node tests/test_header_align.js
node tests/test_pnp_synth.js            # every camera solver, synthetic truth
node tests/test_clip_plane.js           # the 3D viewer's under-existing cut, and
                                        # TWO structural guards: the composite
                                        # path never reads clipPlane/viewer, and
                                        # render3D gets everything it reads back
                                        # from solveScene (see the orphan trap)
node tests/test_viewer.js               # the viewer DRAWS, reset is exact, the
                                        # under-existing cut fires, and every
                                        # VIEWER build branch only skips work;
                                        # head bars only on real walls, broken at
                                        # existing bays; no post at a pillar corner
node tests/test_roof_edges.js           # roof thickness: the bars are UNLIT and
                                        # dark (a lit board is the 2026-07-21 tan
                                        # strip), and no member stands proud of
                                        # the slope it meets
node tests/test_kneewall_run.js         # the band butts the corner post at a
                                        # wall's outer end, keeps the frame inset
                                        # at an internal one
node tests/test_uneven_sides.js         # side walls of different lengths draw as
                                        # one rectangle at the deeper run
node tests/test_corner_overlap.js       # ONE post per corner: the two posts touch
                                        # face to face and share ZERO volume, and
                                        # the old bug must still overlap, so this
                                        # cannot pass vacuously
node tests/test_plumb.js                # the house corners are plumb lines: the
                                        # drawn ones lean as the clicked ones do
node tests/test_roof_edge_fit.js        # under-existing roof-edge clicks are FIT as
                                        # the front wall's top corners; 19ac65d7's
                                        # real capture: no wedge, no pinned lens
node tests/test_existing_snap.js        # an Existing bay is DRAWN on the keep trace,
                                        # neighbours keep the rep's proportions
node tests/test_slide_dir.js            # which way each operable slides, measured
                                        # from OUTSIDE each of the three walls;
                                        # wall C's local +x runs LEFTWARD, and a
                                        # tap TOGGLES onto an opening that is a hole
node tests/test_eave_clear.js           # a studio roof CLEARS the top of the wall
                                        # it lands on, and the wing still reaches
                                        # it: the two halves of one fix
node tests/test_wall_c_order.js         # wall C's panels MIRROR wall A's: the rep
                                        # reads each wall the way they walk up to it
node tests/test_render_speed.js         # the render path does not wait on the
                                        # network for what it has on disk, and
                                        # scene.html's CDN tag stays put for the
                                        # VIEWER's srcDoc iframe
node tests/test_visible_walls.js        # what the prompt is allowed to describe:
                                        # back-facing walls, door positions, the
                                        # wall partition, and TWO structural
                                        # guards on server.js itself (see below)
node tests/test_roof_visible.js         # whether the prompt may talk about the
                                        # roof at all — plus a STRUCTURAL guard
                                        # that the call site passes
                                        # spec.roof.style, a field that exists
node tests/test_roof_edge_height.js     # under-existing: build to the taller
                                        # click; the clip line's house-side end
                                        # is the drawn top corner, not the header
node tests/test_studio_wing.js          # renders scene.html in Puppeteer
node tests/test_cover_siding.js         # roof only: a vinyl/hardieboard wing shows
                                        # horizontal lap courses, not a blank sheet
node tests/test_roof_grazing.js         # a studio roof seen from at or below its
                                        # own plane: the eave draws a fascia +
                                        # soffit, and still NOTHING when the
                                        # roof plane is actually in view
node tests/test_cover_posts.js          # roof only: the posts the camera SEES,
                                        # for the prompt's post count; e4f77f4d's
                                        # real geometry reads six of seven
node tests/test_cover_edges.js          # roof only: studio rake boards and their
                                        # slope, the rise going DOWN for a studio and
                                        # UP for a gable, and a solid gable being one
                                        # unbroken sheet

# Frontend — run from sunroom-app/
node tests/units.test.mjs
node tests/unit_lock.test.mjs          # a pinned unit width can be handed back:
                                        # "" = auto, one share helper, and the
                                        # lock is a real button in BOTH builders
node tests/animation.test.mjs
node tests/blockers.test.mjs                # generate/preview gating rules
node tests/pricing_labels.test.mjs          # gable pricing + camera point labels
node tests/session_revisit.test.mjs         # reopening a saved design seeds the flow
node tests/rep_stats.test.mjs               # admin dashboard: undecided deals are not losses
node tests/offline_queue.test.mjs           # offline drafts: dedupe + permanent vs retryable
node tests/door_pricing.test.mjs            # hinged doors bill; sliding does not; the
                                        # counts are re-derived on hydrate
node tests/ftin.test.mjs                    # feet+inches inputs: inches default 0, exact round trip
node tests/capture_restore.test.mjs         # reopening a capture: exact round trip, shapes distinct
node tests/wall_tabs.test.mjs     # unfilled walls are marked; both builders
                                        # share ONE tab row
node tests/door_hardware.test.mjs # RENDERS WallCanvas: a hinged door draws
                                        # a leaf and a handle, sliding keeps its
                                        # arrow, and no other unit grows hardware
node tests/auth_retry.test.mjs              # a 401 replays the request once
node tests/photo_upload.test.mjs            # never re-upload a photo already in the bucket
node tests/roof_only.test.mjs               # patio cover: post count + spacing (studio
                                        # off the width, gable off the projection),
                                        # billed roof area, solid panel counts
node tests/no_duplicate_session.test.mjs    # ONE design = ONE row: all four entries that
                                        # could mint a second one are guarded
node tests/camera_overlay.test.mjs          # nothing in the camera overlay can be
                                        # text-selected mid-drag
node tests/hide_prices.test.mjs             # the customer-facing price switch: a HELD
                                        # press masks every price, a tap or a scroll
                                        # does not, and no screen may bypass <Money>
node tests/go_home.test.mjs                 # drives the REAL StackRouter: every stack
                                        # shape lands on home, walked or reloaded
node tests/rep_scope.test.mjs               # the session scope is remembered per
                                        # account, admins only, never fatal
node tests/contract.test.mjs                # LIFTS fillContract out of the TypeScript,
                                        # sweeps every reachable id against the map,
                                        # pins the rows in FORM order, and pins that
                                        # the worksheet box carries the CONFIGURATOR'S
                                        # own canvas -- one component, two callers
node tests/slide_dir.test.mjs               # travel and side stay opposite, the default
                                        # is the old drawing, only sliders get it
node tests/roof_style_keep.test.mjs         # re-picking the same roof style keeps the
                                        # cover's shape; a cover's Setup shows the chips only
node tests/roof_billing.test.mjs            # a room with no width, or no depth, has no
                                        # roof to bill
node tests/keep_existing.test.mjs           # the Existing unit: offered only when traced
                                        # under an existing roof, and it bills $0
node tests/delete_all.test.mjs              # Delete all: Archived view only, what is
                                        # SHOWN only, behind a confirm
node tests/example_match.test.mjs           # example photos: design -> tags, and only
                                        # usable/roof/room type ever exclude a photo
node tests/lost_job.test.mjs                # a job stuck at "queued" is re-sent once
                                        # (45s), then given up on (3 min)
node tests/engineering_limits.test.mjs      # the sizes engineering will BUILD: mount
                                        # height, wall heights and sliding widths.
                                        # LIFTS the rule out of the hook; pins that
                                        # the two overridable limits never block

npm run smoke:web                       # NOT one of the 38. Serves dist-web, loads
                                        # it in a real browser and requires each
                                        # screen's module out of Metro's registry.
                                        # Run after EVERY export, before deploying

npm run contract:edit                   # NOT a test. Writes contract-editor.html:
                                        # the contract page with every tap target
                                        # and input box on it, draggable. Paste
                                        # what Copy gives you into contractMap.ts
```

> **Two of those checks are STRUCTURAL, not behavioural** — they read `server.js`
> as text, because the bugs they catch cannot be caught any other way:
>
> - `visibleWalls()` must be at MODULE scope. The first version went in at column
>   0, so it LOOKED top-level, but landed between `function parseConfig` and that
>   function's closing brace. JS ignores indentation, `node --check` passes, and
>   the renderer only throws once a render actually runs — after the composite is
>   already drawn. That is the third instance of this class in this file.
> - The `/render` response must FORWARD the whole result object. It used to
>   hand-list its fields in three places (two destructures plus `res.json`), so
>   `doorSpots` was added to `render3D`'s return and reached the backend from
>   none of them. The renderer computed the door position correctly on every
>   render and dropped it, and because a missing field degrades silently the only
>   symptom was a prompt identical to the one before the feature existed. Two
>   restarts and a direct-call harness all missed it.
>
> Both were mutation-tested: put the bug back and the check fails while
> `node --check` still passes.

**RUN THE REPLAY CHECK BEFORE EVERY RENDERER OR CAMERA CHANGE SHIPS**
(2026-11-03, user: "how can we stop all of these one-off things"). Almost every
bug reps found had one shape: a rule checked against one or two sessions, then
a photo from an angle nobody had tried. `tools/replay_check.py` runs EVERY
saved capture (107 on that date) through the real `solveScene` and trace, no
browser, ~1 min cached, and flags ERROR / FIT >8px / STRETCH >30% / DIP /
CORNERS (`fov` is a note). The part that matters is the BASELINE DIFF: `--save`
records today, and a plain run lists every session whose flags, error or clip
line changed. Proven on its own bug: putting the old trace code back showed
exactly one changed session of 107, d1ad538b, new DIP. `--render DIR` twice
plus `--diff A B` gives a before/after page of every composite that moved
(needs the local renderer). Not covered yet: the prompt (prompt_sweep.py is
synthetic) and the AI's own output. The 16 sessions it flags today are a
BACKLOG of bad captures (STRETCH = the points do not describe the typed room),
not regressions. Output is `tools/replay_output/`, gitignored (customer photos).

**THE PLOTTED POINTS CANNOT MEASURE A ROOM: MEASURED 2026-11-13, do not
build "dimensions from the photo" on them.** The user asked whether one known
measurement plus the points could fill in the rest.
`tools/replay_check/measure_from_photo.js` holds one typed number fixed on
every saved 2/3-wall capture (109) and grid-searches the others for the lowest
reprojection score. Against what reps typed: front fixed -> depth median 11%
off (1.3 ft), within 6 in on 28%, within 1 ft on 45%; wall height median 9%.
3-wall is better (depth 6%, 0.8 ft) than 2-wall (20%, 2.5 ft). Even on 3-wall
captures whose typed dims already fit under 8px (20 of them, a flattering
subset) depth is within 6 in on only 60%. No bias either way, so it is noise
in the clicks, not a fixable offset. Good enough for a "your points say ~15 ft,
you typed 11" typo warning on 3-wall at a wide threshold (10% of them disagree
by over a third); not good enough to prefill a field. Real measuring needs
depth from the device (ARKit in the native app) or a Bluetooth laser. Typed
values are not ground truth and the set includes test sessions.

**`comp_harness` honours EXIF rotation now** (`ImageOps.exif_transpose`, like
`_fetch_photo`). It did not, so an iPhone original (stored 5712x4284 with
Orientation 6) solved against a SIDEWAYS photo: d1ad538b read 38x18 ft locally
against production's 26.6x12. Any harness number from before this is suspect
on iPhone photos.

Measurement tools, not tests — all free, no AI credits (2026-08-24/25):

```bash
# From sunroom-backend/
python tools/replay_check.py              # EVERY real session through the solve;
                                          # --save baseline, then diff. Run it
                                          # before any renderer/camera deploy
python tools/comp_only.py <sid> out.jpg   # ONE composite, no AI — the workhorse
python tools/backfill_rep_names.py        # one-off: name the rep on sessions
                                          # created before the row recorded one
                                          # (run the migration first; --apply)
python tools/prompt_sweep.py [filter]     # the gpt instruction for ~38 config x
                                          # camera combinations, through the REAL
                                          # solveScene/visibleWalls/doorSpots.
                                          # RUN IT after any prompt change
python tools/measure_kneewall.py          # how much kneewall each render kept
python tools/measure_overshoot.py         # how far past the DRAWN structure the
                                          # model built, per direction. Answers
                                          # "it went outside my points" for free
python tools/ab_fidelity.py <sid> <model> # A/B repaint models (COSTS CREDITS)

powershell -NoProfile -File scripts/ports.ps1   # what's running; -Kill to stop it
```

`tools/comp_harness.py` holds the ONE renderer-payload builder every harness imports.
Do not hand-copy it again — AGENTS.md documents three separate bugs caused by a
harness getting that payload slightly wrong (mountHeight units, solid styles,
repaintMode).

`.vscode/tasks.json` starts all four processes ("Start all", Ctrl+Shift+B).

Manual API testing hits `http://localhost:8000` directly.

## Environment Setup

> **Codex may read and edit `sunroom-backend/.env` directly** (user-granted,
> 2026-08-20). It holds the model/pipeline switches that most tuning work needs —
> `FLUX_*`, `REGIONAL_GLASS`, `NUM_VARIATIONS`, `OVERGEN_*`. Back up ONLY the
> non-secret switches first (`.env.backups/.env.bak-<date>`, every `*_KEY`/`*_TOKEN`
> line removed: six full copies of the file kept a revoked-in-name but still
> working `service_role` key on disk for months, security audit 2026-11),
> change only the keys in question, and never echo the secret
> values (`SUPABASE_SERVICE_KEY`, `REPLICATE_API_TOKEN`) into the transcript.
> Both the **API server and the Celery worker** read it at startup — an `.env`
> edit does nothing until both are restarted.

**Backend** — create `sunroom-backend/.env`:

```
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
REPLICATE_API_TOKEN=
REDIS_URL=redis://127.0.0.1:6379
API_KEY=dev-key-123
# Auth (docs/DEPLOYMENT.md §1). false = every request is "dev-salesperson-1"; true =
# real Supabase accounts. Ownership filtering runs the SAME either way — only the
# identity source changes — so dev exercises the isolation logic daily. Auth on
# without SUPABASE_URL REFUSES TO START (fail closed). Read at startup by BOTH
# the API server and the Celery worker.
#
# NO JWT SECRET. This project signs with an ECC P-256 key (Settings → JWT Keys →
# CURRENT KEY) — ES256, asymmetric — so tokens are verified against the public
# keys at {SUPABASE_URL}/auth/v1/.well-known/jwks.json, derived not configured.
# The "Legacy HS256 (Shared Secret)" under "Previously used keys" is the
# PRE-ROTATION key; configuring it would verify nothing new sign-ins produce.
AUTH_ENABLED=false
LORA_SCALE=0.85
RENDERER_3D_URL=http://localhost:3001
NUM_VARIATIONS=1   # 1 = single render (default, no extra credits); set e.g. 5 for parallel variations
# AI repaint mode — "kontext" (2026-07-13, CURRENT DEFAULT): FLUX Kontext EDITS
# the 3D composite as an actual image. Material identity (glass/solid/transom/
# door) survives because the model sees it in pixels, instead of being re-guessed
# from text through a canny edge map — this replaced controlnet as the primary
# config-fidelity mechanism (A/B on a real composite: 6/6 kontext seeds held vs
# ~1-in-4 for canny). "controlnet" (flux-canny-dev) is kept as a fallback; "full"
# (flux-fill inpaint) disregards the composite — do not use for config fidelity.
# ACTIVE (2026-08-20): "gpt" — OpenAI gpt-image-2 edits the 3D composite. Chosen
# after a measured head-to-head: it held the drawn layout where EVERY FLUX
# Kontext variant (dev/max/pro) regularized a
# whole-wall door into windows. Needs OPENAI_API_KEY (Replicate proxies it).
# The prompt for this mode is SHORT on purpose — build_gpt_instruction(), ~270
# chars. The 1900-char Kontext instruction measurably HURT it in an A/B: that
# text is accumulated prohibitions from arguing with FLUX, and a model that
# follows literally spends attention on the constraints instead of the image.
FLUX_REPAINT_MODE=gpt
OPENAI_API_KEY=            # platform.openai.com — API billing is SEPARATE from ChatGPT Plus
GPT_IMAGE_MODEL=openai/gpt-image-2
GPT_IMAGE_QUALITY=high
# gpt-image-2 emits the source's own aspect ratio — `aspect_ratio` accepts 4:3,
# 3:4, 16:9 and explicit sizes, NOT just 1:1/3:2/2:3 (verified live 2026-08-21).
# run_gpt_image() therefore sends the source URL untouched, asks for its nearest
# ratio (GPT_IMAGE_RATIOS) and returns PNG — no letterbox, no crop, no JPEG
# round-trip. That was most of the chained-refinement ghosting. Check the
# assumption with `python tests/test_gpt_ratio.py` (no credits).
# Previous architecture, still selectable — KEEP THESE COMMENTED. In a .env the
# LAST assignment wins, so an uncommented line here silently overrides the gpt
# setting above and the whole pipeline runs the old model.
# FLUX_REPAINT_MODE=kontext
# FLUX_REPAINT_MODE=controlnet
FLUX_KONTEXT_MODEL=black-forest-labs/flux-kontext-pro
FLUX_CONTROL_USE_LORA=true
FLUX_CONTROL_LORA_SCALE=0.6
FLUX_CONTROL_GUIDANCE=40        # canny-mode only; raised from 30 (2026-07-13)
# Over-generate + fail-safe VLM filter (app/judge.py). Judge error/too-few →
# shows unfiltered. Judge model resolution was broken until 2026-07-13 (llava-13b
# 404s on the named Replicate endpoint; needs the versioned endpoint) — see
# app/judge.py _run_judge().
OVERGEN_FILTER=true
OVERGEN_POOL=8
# JUDGE_MODEL, OVERGEN_POOL — see app/tasks.py + app/judge.py
```

**Frontend** — copy `sunroom-app/services/config.example.ts` → `sunroom-app/services/config.ts` and fill in:

```
SUPABASE_URL=
SUPABASE_ANON_KEY=
API_KEY=dev-key-123
```

## Architecture

### Data Flow (Happy Path)

1. User photographs their house and taps perspective markers in `camera.tsx`.
   The point set depends on the wall count — see "Camera capture shapes" below.
2. Photo uploads directly to Supabase Storage (bypasses backend)
3. Multi-step configurator (`configure.tsx`) collects wall system, dimensions, materials, roof style, doors, options
4. `POST /generate/` enqueues a Celery task and returns immediately
5. Celery task calls the 3D renderer service → gets a preview composite + structure mask → runs the AI repaint (FLUX). The shared setup (prompt, resize, composite, mask) runs once, then the AI repaint is **fanned out into `NUM_VARIATIONS` parallel passes** (distinct seeds) → stores the list in `configurations.render_urls` (and the first in `render_url`)
6. Frontend polls `GET /generate/status/{session_id}` every 4 seconds (`generate.tsx`); status returns `render_urls`
7. Completed renders shown in `editor.tsx` as a swipe + thumbnail gallery (the selected one flows to the quote); pricing summary in `quote.tsx`

> **Checkpoints — restore points inside one session (2026-08-26).** Every
> completed generation appends an entry to `configurations.checkpoints` (jsonb)
> holding `{id, label, created_at, draft_state, render_urls, render_url,
> total_price, render_key}`, and `active_checkpoint` names the live one. The
> row's live columns ALWAYS mirror the active checkpoint, which is what keeps
> this small: quote, session detail, the PDF, the configurator and refine all
> keep reading `render_url` / `draft_state` / `total_price` and never learn
> checkpoints exist. Switching (`POST /sessions/{id}/checkpoints/{cid}/activate`)
> is a copy back onto those columns. One-time migration:
> `ALTER TABLE configurations ADD COLUMN checkpoints jsonb, ADD COLUMN active_checkpoint text;`
> — everything degrades to the old single-design behaviour without it.
>
> **The snapshot happens at generation COMPLETION, never before the next one
> starts.** `autoSaveDraft` fires on every flow-menu jump, so by the time the
> user presses Generate the row's `draft_state` is usually ALREADY the tweaked
> config — snapshotting there files the NEW configuration against the OLD render,
> and a checkpoint whose picture and price disagree is worse than no checkpoint.
> At completion the pairing is correct by construction. Same reason sessions that
> predate the feature are seeded on editor LOAD (`POST .../checkpoints`, idempotent):
> that is the last moment their render and config are still known to belong
> together. All the pure logic is in `app/checkpoints.py`; check with
> `python tests/test_checkpoints.py` (no DB, no credits).
>
> **Parallel variations:** `NUM_VARIATIONS` (backend `.env`, default `1`) is both the feature flag and the count — `1` = single render / no extra credits, `5` = five variations in parallel (~5× inference credits, ≈ same wall-clock). Requires a one-time migration: `ALTER TABLE configurations ADD COLUMN render_urls jsonb;` (the code degrades gracefully to single-render if the column is missing).

### Camera capture shapes (which points, and why)

Three capture geometries, each with its own solver in `pnp.js` and its own key in
`wall_corners` so they can never be read as one another:

| walls | key | points | solver |
| --- | --- | --- | --- |
| 1 (recessed nook) | `B` | 4 opening corners, coplanar | `solveCameraFlatAutoHeight` |
| 2 (L in a house corner) | `_5pt` | 4 wall corners + the near ground corner (+ optional 6th, the corner post TOP) | `solveCameraAutoFit` |
| 3 (flat house wall) | `_6pt` | 4 tracing the square where the room meets the house, then 2 ground flags | `solveCameraThreeWallAutoFit` |

**3-wall capture order** (user-specified 2026-08-25) — the first four match the
1-wall nook, so it is the same muscle memory:
top-left, top-right, bottom-right, bottom-left on the house; then the ground flag
where B meets C (right), then where A meets B (left). A = left side wall,
B = front (parallel to the house), C = right side.

**The two ground flags are not optional and cannot be derived** from the
configured depth. The four house points are COPLANAR and a 3-wall capture is
taken standing square-on to that plane — the near-fronto-parallel case, where
tilt and depth are ill-conditioned. Measured in `tests/test_pnp_synth.js`: dropping the
flags costs ~40x the corner error square-on (25px vs 1.7px at ±3px click noise).
1-wall gets away with four coplanar points only because a nook is drawn FLAT with
no depth; a 3-wall room's depth IS the structure. With the flags, 6 points solve
*better* than the shipping 2-wall L.

**Auto-fit is what stops it leaning.** The flags are ground truth for how far the
room projects; a depth typed into the form that disagrees with them has nowhere
to go but the camera. First real capture: 11ft typed vs ~15ft flagged, 15.2px
mean reprojection → 5.3px once the drawn footprint followed the flags.

The auto-fit's candidates must be scored the same way as the base (fixed
2026-09-01). `solveCameraThreeWallAutoFit` compared a height-swept base against
candidate footprints scored at one fixed height. That handicap is biased in the
worst direction, because a deeper room needs a taller, further camera, so at the
typed height every deep candidate scores badly. It shortlisted a mediocre
footprint, the refined error missed the `0.6 x base` gate, and auto-fit fell back
to the typed dimensions, so the function failed closed on the exact case it
exists for. Measured on a real capture (12x10ft typed, flags implying about
10x17ft): 10.35px became 1.80px, and the camera moved from 22ft outside the
room's left wall to a sensible position. It now scans two heights (the base's
solved height, and 1.35x that) on a coarser grid and gives only the top 3 a full
height sweep. That is 60 solver calls against the old 65, so it is cheaper as
well as more accurate.

A solve pinned to the end of the fov sweep means the clicked points do not
describe a rectangle in this photo. `plausibilityPenalty` cannot catch it,
because it starts at `fovY < 35` while the candidate list bottoms out at 40, so a
pose that wants a telephoto lens scores zero penalty and looks healthy. server.js
now warns about it. Read that line before blaming the geometry.

The AB/BC combo is guidance only on a 3-wall capture (user, 2026-08-31). All
three walls are drawn whatever it says, because from a yard position every one of
them is in front of the camera. It only picks which ground flag the labels call
the near one. It must not touch the tap order: `solveCameraThreeWall` maps each
index to a fixed world point, so reordering taps to suit the viewpoint would
mirror the whole footprint while every reprojection still looked correct.
`tests/pricing_labels.test.mjs` pins that.

Points are placed and dragged. A tap drops a point and hands it to the finger in
the same gesture, and touching a placed marker adjusts it. It used to run
`points.slice(0, i)`, which deleted that point and every one after it, so fixing
point 1 meant re-tapping all six. A crosshair spans the photo through the dragged
point, because a fingertip covers the pixel being aimed at and marker accuracy
feeds the solve directly (`test_pnp_synth.js`: 3px of click noise costs about
1.5px of corner error). Markers, guide lines and trace lines are all
`pointerEvents="none"` so the overlay stays the touch target. A child that
captured a touch would make `locationX` relative to itself, and the point would
jump.

**A 3-wall room is a rectangle**, so walls A and C are the same run.
`generateBlockers` refuses unequal ones (the first capture had 132in vs 144in,
which draws wall C a foot past the front wall and reads as detached walls), and
the auto-fit rescale sets both side walls to the fitted depth.

**THE HOUSE CORNERS ARE PLUMB LINES, AND THE 3-WALL FIT SCORES THEM**
(2026-10-07, session e4f77f4d). Every post on a roof-only gable leaned 2-3deg
while the photo's windows and door were dead vertical: the solve rolled 2.5deg.
Six clicks rarely describe a perfectly square-cornered footprint (here: tape
corners on grass), the fit spends its error wherever it is cheapest, and with
the house tops at weight 3 it was cheapest to LEAN. The existing leveling step
could not catch it: its gate rejected the level pose (13.8px on the flags vs
4.7 + 4 allowed), and forcing level is WRONG -- on 484490d0 the house edges
show the phone really was tilted 2.7deg, and leveling made the verticals 3.5deg
worse.

So the evidence decides: `pushVerticalEdges` (pnp.js) adds one residual per
house corner, the angle between the drawn vertical and the CLICKED bottom->top
line, at `weights.vertK = 40` per degree. Measured on all 39 real 3-wall
captures: total plumb error 63 -> 43 (about the click-noise floor), ground
flags +0.9px on average; 6cf59b6b and e4f77f4d go from 2.2/2.5deg of roll to
level, and dfca7c7c gains 1.4deg because its photo IS tilted. The 3-wall
auto-fit's acceptance cap went 10 -> 15px for the same reason (e4f77f4d's
plumb answer scores 12.5px and was being thrown away for the typed footprint
at 28px). The cost is visible on e4f77f4d: its post bases now land up to ~1%
of the frame off the tape corners, because those clicks are not square.

**It is OFF when the under-existing roof-edge clicks are in the fit**
(8 points): those already pin the side walls' tops and a strong plumb term
pulls against them (19ac65d7's wall A slope: 9.8px off the clicked roofline at
0, 16px at 40). `node tests/test_plumb.js` (e4f77f4d's real clicks; vertK=0
fails it at 1.1deg), `node tests/test_roof_edge_fit.js`.

**A KNOWN LENS FROM EXIF WAS TRIED AND DOES NOT HELP -- do not re-try it
without a new reason.** The photos carry EXIF (iPhone 14 Pro 24mm = 56.8deg,
iPad Pro 28mm = 49.7deg; the Surface reports a bogus 5mm) and e4f77f4d solved
at 48.3deg, which looked like the cause. Holding fov at the EXIF value raised
mean error on 9 of 17 EXIF captures, ground error +32px total, and left
e4f77f4d rolled 2.1deg. The inconsistency is in the clicks, not the lens.

`solvePose()` is the shared LM pipeline behind all three solvers. There used to be
two near-identical copies and a third would have made it worse; `tests/test_pnp_synth.js`
pins it by requiring every solver to recover a noiseless capture EXACTLY (0.0px),
which is what makes it safe to refactor.

### Backend Routers (`sunroom-backend/app/routers/`)

| Router        | Prefix      | Responsibility                                 |
| ------------- | ----------- | ---------------------------------------------- |
| `catalog.py`  | `/catalog`  | Product lines, options, dimensions (read-only) |
| `sessions.py` | `/sessions` | CRUD sessions and drafts; `/mine` + `/all` (admin) session lists; checkpoint create/activate/rename |
| `generate.py` | `/generate` | Start generation, poll status, cancel; `/preview` (free 3D composite, no AI); `/refine` + `/refine/status` (follow-up edits); `/scene` + `/scene.html` (the 3D VIEWER — the solved scene with no image, and the page, both relayed from the renderer so it stays off the public network) |

Key services:

- `tasks.py` — Celery task `generate_sunroom` orchestrates the full pipeline
- `replicate_service.py` — model API wrappers (gpt-image-2, FLUX fallbacks)
- `prompt_builder.py` — Converts selected product options → AI prompt fragments
- `database.py` — Supabase client singleton
- `auth.py` — identity, roles and ownership. `require_identity` (used on EVERY
  route, it subsumes the old `require_api_key`) resolves to the dev id or a
  verified Supabase JWT depending on `AUTH_ENABLED`; `load_owned_session` is the
  ONE ownership check both routers go through. See docs/DEPLOYMENT.md §1.
- `checkpoints.py` — pure helpers for restore points (no DB, no I/O)
- `push.py` — one Expo push, fire-and-forget. No device registry: the token
  rides the generate request through to the task that finishes that render,
  because the only render anyone wants notifying about is the one they just
  asked for. Silent no-op without a token (see the EAS note in docs/TODO.md)

### Frontend Routing (`sunroom-app/app/`)

File-based routing via Expo Router v6. Key screens:

| File               | Purpose                                   |
| ------------------ | ----------------------------------------- |
| `(tabs)/index.tsx` | Session list / home                       |
| `camera.tsx`       | Capture house photo + perspective markers |
| `configure.tsx`    | 9-step product configurator               |
| `generate.tsx`     | Polling screen during AI generation       |
| `editor.tsx`       | View and share renders                    |
| `quote.tsx`        | Final pricing quote                       |
| `preview.tsx`      | Free 3D composite check before generating |
| `session/[id].tsx` | Session detail                            |
| `admin.tsx`        | Team stats (admin only): designs, quoted value, won value, win rate per rep. Aggregated client-side from `/sessions/all` — a stats endpoint would be a second definition of "what counts as a win" |
| `login.tsx`        | Sign in. Rendered by the gate in `_layout.tsx`, never navigated to, so there is no route around it. Only appears when the BACKEND says `auth_required` |

State for the configurator lives in the `useConfigureState` hook (multi-step form managing wall systems A/B/C, roof style, materials, doors, line items).

#### State rules learned the hard way (2026-08-24/25)

**An auto-save must never be able to overwrite a saved config with an empty
one.** `autoSaveDraft` is wired to `FlowNav`, which lives in the NAVIGATION
HEADER and is set once per `[navigation, currentStep]` — so it froze the FIRST
render's closure, whose `configure.state` is the empty default because the draft
has not hydrated yet. Opening a saved session and jumping via the flow menu
serialized an empty config over the row and DESTROYED it. Two completed sessions
were lost this way (`8b59c26f`, `89f67fd9`: renders and a five-figure total
intact, `draft_state` reduced to `_meta` plus defaults, named "Untitled
Configuration" because `sessionName` was still `""` at first render). Fixed twice
over: the handler reads the latest function from a ref, AND `autoSaveDraft`
refuses to overwrite an existing row with a config that has no product line and
no walls. Keep both — the guard is not redundant, it is the thing that makes the
next stale closure survivable.

**Never store only a DERIVED value when the raw input can't be recovered from
it.** `LineItemRow`'s sq_ft/lin_ft boxes kept width/length in LOCAL state and
persisted only the computed total, so leaving the step unmounted the row and the
numbers vanished while the checkmark and price survived. 12 sq ft is 3x4 or 2x6
or 1x12 — not invertible. Raw dims now live in `lineItemDims`, keyed by scope
(`<optId>`, `roof:<optId>`, `wall:<wallId>:<optId>`); all three call sites had
the identical bug.

**One source of truth for anything priced.** Gable/wing pricing is DERIVED at
pricing time from `walls[].gableGlass` (`gableLineFor`), not stored in
`wallAddOns`. The count used to live in two places and four setters had to keep
them in sync; `setWallUnits` didn't. A scan of 55 saved drafts found **14
undercharged by $42,920 total**, some by 4 and 6 panes, plus solid wings priced
at $0. Stored gable entries are now skipped, which auto-corrects old drafts.

**Disabled controls explain themselves.** `generateBlockers()` returns the
reasons; `canGenerate()` is derived from it so the two can't drift.
`components/ui/BlockedNote.tsx` renders them. Rewriting that boolean into a list
is exactly where behaviour changes by accident — `tests/blockers.test.mjs` runs both
implementations across 720 states and asserts they agree.

**The flow context is filled going FORWARD; re-entry has to fill it too**
(2026-08-26). `DesignSession` (draftId, lastRender, furthestStep, photoUri) was
only ever populated screen by screen on the way OUT to a render, so opening a
saved session left it empty: FlowNav locked Design and Quote behind
`!lastRender`, its Configure jump carried `draftId: ""` (blank configurator, plus
a stray "Untitled Configuration" row from auto-save), and its Photo jump hit
camera's "no draftId = brand new capture" branch and called `resetSession` —
the reported "I can't go back to anything". One seeder, `enterSavedSession`,
is called at all three re-entry points (home's continue-draft, session detail's
two buttons, quote's own fetch). It ASSIGNS rather than merges, so opening a
render-less draft after a completed one cannot leave the previous design's
render behind the Design step, and it no-ops when the row is already active so
it can never overwrite a real `renderKey` mid-flow.
`node sunroom-app/tests/session_revisit.test.mjs`.

**`GET /sessions/draft/load` feeds the CONFIGURATOR'S FLOW RE-SEED, so its
column list is load-bearing.** DesignSession is in-memory only: a browser
refresh on /configure wipes draftId, lastRender and furthestStep, the config
rehydrates from draft_state, and nothing tells the context a render EXISTS —
so FlowNav greys out Design and Quote and the rep is stranded (user,
2026-09-13). configure.tsx seeds from this response, which means it must select
`render_url, render_urls, house_photo_url, active_checkpoint`. It selected none
of them, so the frontend fix read `undefined` and SILENTLY never ran: an
unselected column is not an error, it is just missing.

The `checkpoints` ARRAY is popped before the response leaves and replaced with a
derived `active_render_key`. The array is 326KB on session 78c4c853 — both its
render_keys embed a base64 data-uri photo — on top of a 159KB draft_state, and
the configurator fetches this on every open. Seeding the key as `""` instead is
not an option: it makes the design compare as CHANGED for ever, which is the
misread the two Regenerate wordings exist to prevent.
`./venv/Scripts/python.exe tests/test_draft_load_columns.py`.

**Anything the quote prints must be derivable from the ROW, not only from nav
params.** The quote's line items came solely from a `priceBreakdown` param, so
arriving from a saved session showed one generic "Sunroom Installation" row
under a real total — the config was on the row the whole time in `draft_state`.
It now rebuilds with the SAME `buildPriceBreakdown` the configurator and PDF use
(no migration, old sessions work), and recomputes the TOTAL alongside it: a
stored `total_price` can predate a pricing fix (the gable undercharge
auto-corrects on load) and a total that disagrees with the rows above it is
worse than either. Same reason the editor stops forwarding its `totalPrice` /
`priceBreakdown` params once a checkpoint has been restored — they are the price
of whichever design it ARRIVED with.

**THE BREAKDOWN READS IN STEP ORDER** (user, 2026-09-30): demo, concrete,
deck, walls, roof, electrical, misc. Every line in `buildPriceBreakdown` is
tagged with the step it was chosen on (catalog category for line items; walls,
wall add-ons, gable glass, underbuild and siding are 5; the roof, the cover's
solid panels, pier footings and roof add-ons are 6) and the list is stably
sorted on the way out. ONE place, so the summary, the quote and the PDF all
moved together. Pinned in `tests/pricing_agreement.test.mjs`, mutation-tested.
**The step rail's figures are the same lines** (user, 2026-10-26: walls showed
no figure, so the steps did not add up to the summary). `stepTotals(options)`
sums `pricedLines` by step and configure's `summaryFor` reads every step from
it, roof included (it used to show `getRoofCost()` alone, missing roof add-ons
and pier footings). The agreement test requires the steps to sum to the total.

**THE HOME BUTTON ASKS WHETHER HOME IS IN THE STACK, NOT WHETHER THE STACK IS
DEEP** (user, 2026-09-18: "I hit the home button and it just goes back a page or
back to the config screen"). `goHome()` is ONE line -- `router.dismissTo("/")`
-- and both previous versions asked the wrong question.

`dismissAll()` dispatches POP_TO_TOP, which pops to the BOTTOM of the stack,
whatever that is; `canDismiss()` only reports that some stack holds more than
one route. Neither knows anything about home, so `canDismiss() ? dismissAll() :
replace("/")` is correct only while `(tabs)` is the bottom route. Measured
against the real `@react-navigation` StackRouter:

```
[(tabs), camera, configure]  POP_TO_TOP -> [(tabs)]     correct
[configure, preview]         POP_TO_TOP -> [configure]  the CONFIG SCREEN
[editor, quote]              POP_TO_TOP -> [editor]     "it went back a page"
```

**A WEB DEPLOY IS THE TRIGGER, and the user's hunch was right.** It reloads the
PWA on whatever URL the rep is on, the navigator is rebuilt from that URL, and
there is no `unstable_settings.initialRouteName` in `app/_layout.tsx` -- so
nothing backfills `(tabs)` under a directly-loaded /configure or /editor and
that route becomes the bottom. One `router.push` later (configure -> preview,
editor -> quote) the stack is two deep with the wrong route underneath,
`canDismiss()` says true, and Home drops the rep back into their own design.

`dismissTo` dispatches POP_TO, which pops back to home when it is in the stack
and REPLACES the current route with it when it is not -- the same two behaviours
that were hand-rolled, keyed on the right fact. The good case is unchanged: a
walked flow still pops back to the already-mounted home screen, keeping its
search and filter, instead of remounting it.

**The old test passed all the way through this**, and why is the part worth
keeping. It asserted `dismissAll` was CALLED for the normal case -- the same
wrong belief the code held -- so it could only ever confirm it.
`tests/go_home.test.mjs` now drives the real StackRouter and asserts which route the
rep LANDS on, across walked and reloaded stacks. Mutation-tested: both previous
implementations fail it.

**HOME NEVER SHOWS A BACK ARROW** (user, 2026-10-30). Home lives in the
`(tabs)` group's own stack, and a nested stack's header inherits `back` from
the root stack, so after `dismissTo` REPLACED a reloaded flow screen with home
the root still held the old route under it and AppHeader drew an arrow back
into the design. `(tabs)/_layout.tsx` pins `headerLeft: () => null` on index;
`tests/go_home.test.mjs` checks it.

**Home refetches on FOCUS, not mount.** It's a tab, so it stays mounted; a
mount-only effect fetched once at launch and never saw a completed generation.
The callback must be memoised or `useFocusEffect` loops.

**THE DESIGN IN PROGRESS SURVIVES A REFRESH** (user, 2026-10-08: "if you
refresh, everything goes away"). Two halves:

- **On the device, for a design with no row.** `services/sessionRecovery.ts`
  keeps ONE snapshot of DesignSession (photo, capture, config, step, progress,
  price) -- IndexedDB on web because a photo is a multi-MB data: URI and
  localStorage's ~5MB origin quota would fail on exactly the write that matters;
  a `blob:` photo is converted to data: first because it dies on reload.
  DesignSession RESTORES BEFORE ANY SCREEN MOUNTS (children wait, capped at
  1.5s, cleared in `finally`): the camera decides "brand-new capture, wipe" on
  mount, so a late restore would arrive after the wipe. It saves 0.5s after any
  change and CLEARS when the session is emptied, so New design, Discard & leave
  (which now calls resetSession) and sign-out (Auth) throw it away. Not a server
  row on purpose: rows come only from Save or Generate. Measured in a real
  browser: a 3MB snapshot reloads in 1.8s and is still there afterwards.
- **To the row, for a design with one.** The configurator now saves as the rep
  edits, through the same autoSaveDraft (3s debounce for the server, 0.6s for
  the device), ONLY while it is the focused screen (it stays mounted under the
  editor and quote; a restored checkpoint there must not be overwritten), and a
  row's loaded state is the baseline, not a save.
- **NOTHING AUTO-SAVES UNTIL `startReady`** -- and the first shipped version
  lost a refresh on the Setup step because of it (user, 2026-10-08). On mount
  the camera presets apply at once and give the config walls, so it stops
  looking empty, while the memory restore waits for the catalog; the save
  effect published that preset-only state over the copy about to be restored.
  `startReady` opens after the memory restore (or when there is none) and after
  a SUCCESSFUL row load -- never a failed one, where saving the presets would
  blank a real design. Verified in a browser against a local build: Screen
  Room, Studio and an 11 ft mount survive a refresh, and so does the step.
  To reproduce locally: AUTH_ENABLED=false uvicorn, an `expo export
  --output-dir <scratchpad> --clear` with EXPO_PUBLIC_API_URL=localhost:8000,
  a static server with SPA fallback, and plant the camera's post-Confirm state
  in IndexedDB. **Then re-export production with `--clear`**: the local build
  leaves Metro's cache baked against localhost.

- **ONE COPY PER TAB, AND NEVER ANOTHER DESIGN'S** (user, 2026-10-20:
  5d4f7c79 kept its points and showed Demo test's house). The copy was ONE
  slot per origin and was restored whatever design the URL named, so with
  two sessions in two tabs a refresh restored the other tab's design; the
  configurator only fills the photo in when there is none, kept the wrong
  one, and the auto-save wrote it onto the row. Now: the key carries a
  per-tab id from sessionStorage (old tabs' copies pruned after a week), a
  copy whose draftId differs from the URL's `draftId` is not restored, and
  configure's row load calls `enterSavedSession(row)` whenever the context
  names a DIFFERENT row. **AND THE SERVER REFUSES IT** (`_keep_own_photo`,
  sessions.py): the repaired row was overwritten AGAIN a minute later by a
  tab still running the old bundle with the wrong design in memory, and five
  client paths send the photo (auto-save, generate, offline queue, discard,
  the live row). A photo url another row already uses is dropped from the
  draft save and the session update (and from `_meta.photoUri`, put back to
  the row's own); the rest of the save lands. Every upload has its own file
  name, so the only legitimate shared pair is the Sep-2 duplicate
  627dff5b/291abf0f, same capture, where refusing is a no-op.
  `tests/test_photo_guard.py`, mutation-tested. Fixed rows: 5d4f7c79 (and e1598166, same picture)
  put back to the photo their own checkpoints recorded -- the checkpoints'
  `_meta.photoUri` and render_key are where a row's real photo survives.
  `tests/session_recovery.test.mjs`.
- **A SAVE MAY NOT BLANK EVERY WALL** (`_keep_dimensioned_walls`,
  sessions.py; user, 2026-10-20: "a lot of sessions where the walls info just
  got completely wiped"). Dixon (008c1793) and meaders (69240b9b) had every
  wall reset; restored from their active checkpoints. Cause not reproduced
  (best lead: the same stale-tab/shared-copy class as the photo swap). The
  draft save keeps the row's own walls when the new walls (and screenRoom
  walls) carry no width, the old ones did, the wall count and ids are
  unchanged and it is not a patio cover, and logs `kept walls on <id>: a save
  would have blanked every wall (step N)`. Grep the API log for that line if it
  is reported again. `tests/test_wall_guard.py`, mutation-tested.

The camera puts the photo into the session when it is TAKEN (and drops the
previous photo's points); the configurator's step rides in `_meta.step`.
Points mid-plot, before Confirm, are NOT kept. `tests/session_recovery.test.mjs`.

**THE HOME BUTTON SAYS EXACTLY WHAT LEAVING COSTS, AND SAVES FIRST ON THE
CONFIGURATOR** (user, 2026-10-08: "Anything you've changed since your last
render will be lost" was false and scared reps). `leaveCopy(screen, saved,
hasRender)` in ExitToHome.tsx; each flow screen passes its name from
`_layout.tsx`. No row = the red "Leave without saving?" warning, which is the
one true loss; on the configurator that dialog's MAIN button is "Save & exit",
which opens the footer's own SaveDraftModal (`openSaveDraft`, registered by
configure.tsx), with Stay and Discard & leave beneath it. ConfirmModal takes an
optional third action for this (`altLabel`/`onAlt`; `confirmLeave`'s `alt`,
resolved as `"alt"`) -- stacked, because three in a row truncate at 380px. Do
not go back to telling the rep to "tap Save draft first": that button does not
exist under that name. A row = "Go to home?" with no loss claimed. On the configurator,
Home awaits `saveBeforeLeaving()` (utils/leaveSaver.ts, registered by
configure.tsx) because that screen only saves on a flow jump or Generate, so an
edit followed straight by Home used to be lost. **ONLY the configure screen may
call it**: the configurator stays mounted under the editor and quote, and a
checkpoint restored there would be overwritten by its older state. The
first-step Back no longer warns at all: it saves and goes back, and the
memory-hydrate effect restores the work. `tests/leave_copy.test.mjs`.

**A SAVED DESIGN THAT CHANGED OFFERS SAVE / DISCARD / STAY** (user,
2026-10-11: "discard all changes and go home ... I just want to discard the new
stuff, not the entire session"). The three buttons are "Save changes & go
home", "Discard changes & go home" and "Stay on this page". ConfirmModal now
STACKS all three full width when there is a third action, Stay last: side by
side the lower two get ~13 characters each, so the unsaved dialog stacks too.

- **Discard has to WRITE, because the configurator saves to the row 3s after
  every edit.** By the time Home is pressed the changes are already on the row,
  so "don't save" is not an option. DesignSession's `baseline` is the row as
  the rep opened it; discard writes it back (`discardToBaseline`).
- **The copy is taken on the configurator's FIRST state after the row loads**
  (the `savedJsonRef === null` branch), not in fetchDraft: the "changed?"
  check compares the HYDRATED serialization, because hydrating fills in defaults
  an older draft lacks and those are not the rep's changes. The RAW row is what
  gets written back. `rememberBaseline` keeps the FIRST copy per row: Tweak and
  the flow menu remount configure with `router.replace`, and that second load
  already holds the edits. Home clears it on focus, or the next visit to a
  design still active in the session would discard back past changes the rep
  chose to save. It rides in the refresh snapshot, so a deploy reload mid-visit
  does not reset it.
- **Changed = the configuration, the plotted points, or a NEW RENDER.** Read
  live on the configurator (`designNow`, registered like the saver), elsewhere
  from the copy the configurator published on its way out. A new render shares
  NO url with the opened set: a generation or a switched-to version. A touch-up
  appends and a picked variation only moves render_url, so neither counts.
- **Undoing a new render = switching back to the version that was showing**,
  FIRST, then writing the opened config over it (the version's own config can
  predate edits from an earlier visit), then the total (`total_price` was added
  to `GET /sessions/draft/load` for this; the quote persists a recomputed total
  that follows the config being thrown away). The new render stays in the saved
  versions and the dialog says so. With no version to switch back to, Discard
  is not offered: a new render over the opened config is a mismatched pair.
- **Auto-save is HELD during the restore** (`holdAutoSave`, released by the
  next configure mount), a parked offline draft for the design is dropped
  (`dropParkedDraft`, never a parked render), and the session is reset so
  reopening seeds from the restored row. A failed restore stays on the page
  and says the changes are still saved.
- **Not covered, on purpose:** the quote's discount fields (they save as typed
  with their own Saved indicator and are not the design), a design created in
  this visit (no earlier saved state), and the generate screen (the render
  landing later would undo a discard).
- **"CHANGED" MEANS CHANGED IN THIS VISIT, AND IT WAS LYING ON EVERY SAVED
  DESIGN** (user, 2026-10-28: "Save your changes?" came up when nothing had
  been touched). Reproduced in a local build on real drafts: quote -> Edit
  configuration -> back -> Home warned on 6 of 6. Two causes, both a
  like-with-unlike compare. `hydrateFromDraft` spreads the row's `_meta`
  into state, so the configurator's snapshot carried `_meta` while
  `nowFromDraftState` strips it; `serializeForDraft` now leaves `_meta` out.
  And off the configurator `now` was the RAW row (enterSavedSession seeds
  it) against the HYDRATED baseline, and hydrating adds default keys to 54 of
  60 real drafts; the configurator now publishes its hydrated copy when it
  records the baseline. A typed edit still warns (checked).
  `tests/leave_copy.test.mjs` pins both (mutation-tested).

**A draft row is only ever created on purpose** (user, 2026-09-01).
**SUPERSEDED 2026-10-15 for the camera only**: the main photo now creates an
`auto_created` live row so a manager can watch (see LIVE SESSIONS above).
Everything below still holds for every other path.
`autoSaveDraft` has two jobs and they are separate: keep the work, which it does
always by publishing to `DesignSession.draftState`, and write a row, which it now
does only when asked through a `create` flag. The flow menu was wired to the
second, so stepping back to the photo minted an "Untitled Configuration" nobody
asked for. Previewing did the same, because `handleGenerate` passed `create:
true` on both its branches instead of `create: direct`. Rows now come from an
explicit Save draft, or from Generate, which needs one to hang the render on. A
design that already has a row still gets updated on flow jumps, because dropping
that would silently lose edits made after a render on the way to Design or Quote.

A consequence: arriving at `generate.tsx` with no draft row is now the normal
path, so `createSession` carries `draft_state`. Without it the finished session
reopens blank, which is the failure the comment above that branch already warned
about.

**The capture belongs to the design, not to the camera screen.**
`DesignSession.capture` holds the plotted points and the settings they were
placed under: `wallCount`, `wallCombo`, `buildType` (`existingRoof` is gone
from the camera since 2026-10-28; Step 5 asks it as `underExistingShape`). The points
were always saved, in `_meta.wall_corners`, which is what generation reads.
Nothing ever put them back on screen, so reopening a design showed a bare photo
and the rep re-tapped every corner. Three rules, each learned from a break:

- The presets travel with the points. They decide how many points the capture has
  and which guide lines get drawn between them. Restoring six 3-wall points under
  a `wallCount` still at its default of 2 drew the 2-wall pattern over them, so
  lines `0-5` and `1-5` cut diagonally across the photo and the capture looked
  scrambled. The wall count is also derived from the capture's own key (`_6pt`,
  `_5pt` or `B`, the same mapping `_parse_capture` uses), and that outranks the
  stored preset. They are two records of one fact and only one can be wrong.
- A fresh capture's presets must survive draft hydration. The mount effect
  applies them, but `fetchDraft` is async and lands after it, so
  `hydrateFromDraft` put the row's older wall count back. A 3-wall capture then
  reached the renderer beside a 2-wall `wallData`, where scene.html's index
  fallback aliased two slots to the same spec and drew one wall twice, meeting
  itself at a corner. `applyCapturePresets()` now runs after both hydration
  paths.
- Only "New design" may wipe a design in flight. The camera's reset branch needs
  positive evidence: no row, and no photo in the session. It used to fire on a
  falsy `params.draftId`, and FlowNav sends `""` on a design's first jump because
  its row id did not exist when FlowNav read the context. FlowNav now navigates
  with the id the auto-save returned. Being too shy is also a bug: after a draft
  save the session still holds that design, so Home clears it at the source
  rather than the camera trying to infer it. `tests/session_revisit.test.mjs` pins
  both directions.

**A saved draft stores the photo, not a path to one.** The draft endpoints take
`house_photo_url`, and `configure.tsx` uploads once per photo, keyed by
`localId` so re-plotting overwrites rather than littering the bucket.
`_meta.photoUri` was never enough, because it is the capturing device's local
uri: a draft opened by a second rep showed no photo at all, and the OS empties
that cache under the first rep too. A failed upload never blocks the save, and
the backend only writes the column when the value is truthy, so an offline save
cannot blank a url an earlier one managed to store.

**`RENDER_KEY_FIELDS` decides whether anything has changed.** A field that
changes the picture belongs in it, and one that only changes the quote must stay
out. Two bugs compounded here: the roof-only footprint was missing, so nudging a
dimension produced an identical key, and Preview shared Generate's reuse branch,
so it returned the rep to the render they already had.

NOTHING reuses a render any more (see below), so the key no longer gates
navigation at all. It still has to be right: it rides onto the checkpoint, and it
decides which spend confirmation the rep sees. `roofOnlyOpts` is in it, so
toggling a solid gable or changing the post count invalidates the render.

**Generate always generates; nothing reuses a render** (user, 2026-09-02). An
unchanged `renderKey` used to short-circuit to the editor, so Generate doubled as
"take me back to my design" — and that cost the rep the one thing they sometimes
need, a second draw of the SAME configuration. gpt-image-2 is stochastic, a
render can come out wrong in a way no refine can talk it out of, and the only
workaround was nudging a dimension and putting it back to make the key move.

The button now reads **Regenerate** once a render exists, and the key survives
for two other jobs: it rides onto the checkpoint, and it picks the CONFIRMATION
wording ("Nothing has changed since your last render. Draw this same design
again?" vs "This replaces your current design render."). That modal is now the
only thing between a double-tap and a charge, which is why the unchanged case
gets its own sentence — a rep who sees "replaces your render" after changing
nothing reads it as a misfire and taps through.

Getting back to a render is NAVIGATION, and navigation is the flow menu's Design
step — one way to do it, not two. A footer "back to render" button would be a
second copy of FlowNav's editor jump (which awaits the autosave and carries the
right params), and it would only be honest while the key matches: the moment the
rep edits a dimension it means "back to a render of a different config".
`tests/session_revisit.test.mjs` pins that the destination depends only on which
button was pressed.

**Camera point labels are SHORT** (user, 2026-09-02). Reps know the terms, so a
point is named by the corner it IS, not described: `Top A`, `Bottom C`,
`Bottom AB`. A 3-wall capture reads Top A / Top C / Bottom C / Bottom A /
Bottom BC / Bottom AB, then under-existing a roofline trace (below). Two
things kept a qualifier and each has a documented mis-click behind it: the
near/far tag on the 2-wall ground flags, and the optional corner-post hint.

**THE UNDER-EXISTING ROOF TRACE IS REQUIRED** (user, 2026-10-20: skipping it
"completely skews" the 3D preview). "Done tracing" stays grey until the eave
has at least one tap (two on a 3-wall capture, one over each front corner,
which is what `threeWallTrace` reads), and Confirm checks the same
`traceEnough`, so an old capture saved with an empty trace says "Edit trace".
**Trace points drag** like the corner points (same day): a touch on one picks
it up (`dragTrace`) where it used to CUT the trace back to it, and a new tap
hands the finger its point. Undo removes the last tap.

**A 3-WALL UNDER-EXISTING CAPTURE TRACES THE ROOFLINE LIKE A 2-WALL ONE**
(user, 2026-10-17). Points 7-8 ("Roof edge BC/AB", two fixed taps) are gone:
after the six points the rep traces the eave with as many taps as it takes,
so a studio wing or a gable over a side wall can be followed. Same phase,
same "Top A → along the eave → Top C" banner, same `_roofline =
[Top A, ...taps, Top C]` storage. Nothing writes `_roofpts` any more.
`threeWallTrace` (server.js, top of `solveScene`) reads the trace for what
the two taps used to give: the clip chain sorted left to right (from the
yard the house tops sit INSIDE the front corners, so the raw chain doubles
back; a house top is kept only where it extends an end, which is exactly
what `upperSilhouette` did), and `roofPts` = the tap nearest in x to each
ground flag (within 0.08, the 2-wall corner-top rule), so the roofFit below
still runs. An old row with `_roofpts` renders as before, and reopens with
those two taps as its trace. `node tests/test_three_wall_trace.js` re-traces
19ac65d7 and gets the old clip line exactly.
**Only the OUTERMOST house top on each side joins the chain** (d1ad538b,
2026-11-03: a dip in the head line over wall C). Shot from off a front
corner, BOTH house tops can land past the same end of the taps; the inner
one is the far side wall's top, hidden behind the near wall, and joining it
pulled the clip line down to it and back up. Mutation-tested.

**1- AND 2-WALL OUTER POINTS ARE NAMED BY THE HOUSE CORNER THEY SIT ON**
(user, 2026-10-08). On a BC build the far-left top is the end of wall B, which
is the AB corner whether or not an A wall is built, so BC reads Top AB / Top C /
Bottom C / Bottom AB / Bottom BC; AB reads Top A / Top BC / Bottom BC / Bottom A
/ Bottom AB; a nook reads Top AB / Top BC / Bottom BC / Bottom AB.
`cornerNames()` (InstructionBanner.tsx) is the one mapping, and the
under-existing trace line uses it too ("Top AB → along the eave → Top C"), with
its old "Trace the roof underside:" lead-in removed. Words only: tap order and
solver untouched. `tests/pricing_labels.test.mjs` lifts the real functions.

A ROOF-ONLY capture's first two points are `Roof attachment point A` and
`Roof attachment point C` (user, 2026-09-30), replacing "Ledger left/right".
Same indices, same solver; only the words moved.

**A 3-wall capture has NO AB/BC combo** (user, 2026-09-02). server.js forces
`combo = "ABC"` on a `threeWall` payload and never reads `wallCombo`, so all
three walls were drawn whatever the rep picked — the question had no consequence,
and Step 1's hint had to spend two lines apologising for it. The picker is now
2-wall only, in both camera.tsx and Step1Setup. The near/far tag went with it;
"Bottom BC" identifies a flag from anywhere the rep is standing, which is more
than near/far managed. `tests/pricing_labels.test.mjs` asserts the 3-wall labels are
combo-INDEPENDENT — the function takes the combo and ignores it, and re-adding a
viewpoint branch fails the test.

**Home's session scope is a PICKER, not a toggle** (user, 2026-09-04).
`components/RepFilterSheet.tsx`: a search box, then All sessions and My sessions
(always visible, never filtered out by the query — they are the way back to a
whole view), then every salesperson from `/sessions/reps`. The old two-state
switch could only ever say "mine" or "everyone", so reaching one person's work
meant reading every row, and it changed the list the instant it was pressed.
"mine" still uses `/sessions/mine` (which takes no id and derives the owner from
the verified identity); anything else fetches `/sessions/all` and a specific rep
is filtered CLIENT-side on `salesperson_id` — the same field `admin.tsx` already
groups by, and for the same reason a stats endpoint was rejected there: a
`/sessions/by-rep/{id}` route would be a second definition of "whose session is
this". It is a `Modal`, not an OS picker, for the reason in the dialog rule above.

**THE SESSION SCOPE SURVIVES A RELOAD, and it is keyed by ACCOUNT** (user,
2026-09-18: "every time I reload it goes back to my sessions"). An admin
reviewing one rep's work was put back on their own list by every refresh -- and
a PWA reloads on its own whenever a deploy lands mid-session, so this fires
without anyone pressing anything. `loadRepScope` / `saveRepScope` live beside
`RepScope` in `RepFilterSheet.tsx`; the picker goes through one `chooseRepScope`
so the stored value cannot drift from what is on screen.

Four things it holds to:

- **Per ACCOUNT.** "Whose sessions am I looking at" belongs to whoever chose it,
  and a sign-out is not guaranteed to run -- a token can simply expire. The key
  carries the lower-cased email, for the same reason the catalog cache is
  brand-scoped.
- **ADMINS ONLY**, the same test the picker is behind. A non-admin has no scope
  but their own, and restoring one would point them at `/sessions/all`.
- **RESTORED, not seeded.** `useState` takes no async initialiser, so the list
  fetches once as "mine" and again when storage answers. That costs one request
  on a screen that already refetches on every focus, and `listRequest` makes the
  out-of-order answer safe. Holding the first fetch until storage replies would
  put a gate in front of the whole home screen, and this file already records
  what a gate that fails to clear does here.
- **A storage failure is never fatal.** AsyncStorage is localStorage on web and
  throws outright in a private window with site data blocked. A scope that
  cannot be remembered stays "mine".

`node tests/rep_scope.test.mjs`, which LIFTS the helpers out of the .tsx rather than
mirroring them, plus structural guards on the screen (the isAdmin gate, and the
picker being wired to the persisting setter -- rewire it to the bare `setState`
and the choice works for exactly as long as the tab stays open, which is the bug
this fixes). Mutation-tested 5/5.

**NEVER use a browser/OS dialog for anything the app depends on** (2026-08-29).
`window.confirm`, `window.alert` and `Alert.alert` are all banned; everything
goes through `utils/confirm.ts` → `DialogHost` (mounted once in `_layout`) →
`ConfirmModal`. The reason is not styling: Chrome's dialogs carry a "prevent
this page from creating additional dialogs" checkbox, and ticking it ONCE makes
`window.confirm` return false forever without showing anything. That silently
killed the Exit button, and there was no way back to the home screen. A control
the user can permanently disable is not a control the app can depend on.
`notice()` replaces `alert()` for the same reason — a rep who ticked that box
would stop being told when a save failed.

**Anything gating the whole app must clear its flag on EVERY path** (2026-08-29).
`AuthProvider`'s bootstrap sets `loading`, and `AuthGate` renders a full-screen
spinner until it clears. It used to end with a bare `setLoading(false)` after two
un-timed network calls, so any throw rejected the async IIFE and the app spun
forever with only an unhandled rejection to show for it. Now: `try/finally`, a
6s `AbortController` deadline on the auth probe, and an 8s cap on
`getSession()` (which refreshes over the network and inherits every stall).
Worst case is a login screen, which is recoverable.

**A 401 must REPLAY the request, not just apologise** (2026-09-12). The response
interceptor refreshed the token and then rejected anyway with "try again", so the
refresh only ever helped the NEXT request the rep happened to make. Every screen
that catches its own failure quietly showed an empty state and came good only
after navigating away and back. The camera's re-plot load is the sharp one: a
swallowed 401 there shows a LIVE CAMERA over an existing design, which reads as
"start a new capture" and invites the rep to re-tap six points over a good one.
`onResponseError` now retries once, marked by `__retried401` on the request
config so one bad token costs one extra round trip and cannot loop.
`node tests/auth_retry.test.mjs`.

Same report, second half: `camera.tsx` restored from the row's fetch ONLY and
ignored the photo `enterSavedSession` had already seeded into context from the
list row. The in-memory restore now runs FIRST and the fetch merely refines it,
so a slow or failed load cannot present a blank camera. A genuine failure now
calls `reportError` (which had ZERO call sites, so every caught error was
invisible in Sentry) and says so on screen.

**401 and 503 need OPPOSITE responses and must not be collapsed** (2026-08-29).
401 = bad credentials, sign in again. 503 = the SERVER cannot verify right now,
the session is fine, and sending the rep to the login screen means they sign in
successfully and still see nothing. `services/api.ts` maps them separately, and
home shows the real message instead of a hardcoded "Is the backend running?" —
which was wrong in the exact case that mattered, a backend that was running and
answering. On a 401 it attempts ONE `refreshSession()`, and that helper is
**single-flight and never signs anyone out**: home fires several requests at
once, so one bad token produced several concurrent refreshes all contending for
supabase-js's auth lock, which hung the Sign in button. An interceptor that can
end the session can also bounce a rep out immediately after a successful login.

#### Design system (UI overhaul, 2026-08-23) — read before restyling anything

`DESIGN.md` is the written spec and is current. The code source of truth:

| File | Owns |
| --- | --- |
| `constants/Colors.ts` | Champion palette (UNCHANGED by the overhaul) |
| `constants/Typography.ts` | `FontSize`, `LineHeight`, `Overline`, `Numeric` (tabular figures) |
| `constants/Theme.ts` | `Space`, `Radius`, `Hairline`, `Shadow`, `Motion`, `Layout` |
| `components/ui/Button.tsx` | THE button (5 variants + `IconButton`, `onDark`) |
| `components/ui/Icon.tsx` | THE icon family (Feather via `@expo/vector-icons`) |
| `components/ui/Layout.tsx` | `Column` (820px cap), `StickyFooter`, `Divider` |
| `components/ui/Skeleton.tsx` | loading placeholders shaped like their content |
| `components/ui/FtInInput.tsx` | THE feet+inches field for anything stored in inches |
| `hooks/usePressScale.ts`, `hooks/useReducedMotion.ts` | motion primitives |

Screens must not hand-roll buttons, radii, spacing or icons. Before the overhaul
twelve screens each had their own button block with radii drifted to 8/10/12, and
~40 icons were text glyphs.

**Measurements are entered in feet and inches, stored in inches** (user,
2026-08-31). `FtInInput` takes and emits the same inch string every call site
already used, so no pricing, state shape or renderer payload sees feet. It uses
two boxes rather than one split box, because two inputs sharing a frame read as
one field with a stray line through it, and the pair is width-capped, because a
two-digit number stretched across a full-width field ends up far from its unit.
Inches show a real `0` once feet has a value. That zero is display only, so
backspacing it cannot store `"0"` and make an empty required field read as
answered.

It is used for wall width and height, the roof-only footprint, mount height, and
the line-item sq_ft and lin_ft boxes. It is deliberately not used for kneewall,
transom and chairrail heights, which are quoted in inches in the trade (user), or
for the per-unit width row, where up to twelve 52px boxes would double into a
mess.

**Web reality (both measured in the running app, 2026-08-23):**
- RN `Animated` on web is `requestAnimationFrame` on the JS thread. Anything that
  must move for MINUTES uses a platform animation instead — that is why the
  generate screen's spinner is an `ActivityIndicator` (CSS `@keyframes`) and not
  the hand-rolled ring it briefly had. See DESIGN.md's rAF Rule.
- `value.interpolate({...})` in a render body builds a new animated node each
  render and strands the running animation. Guarded by
  `node sunroom-app/tests/animation.test.mjs`.
- `Image` `resizeMode` + a FIXED height crops hard: a 4:3 render in a wide short
  box lost ~82% of the picture on the session screen. Size images by
  `aspectRatio`, and read the real ratio with `Image.getSize` (RNW's `onLoad`
  payload does NOT carry `source.width/height`) — renders come back at the source
  photo's ratio, which is 16:9 as often as 4:3.

### Sales-app features added 2026-08-27 (one migration)

Search + filter/sort chips and Archive on home, persisted quote discounts, the
Present's before/after slider (moved from the editor toggle in September), deal status + private note, the customer share
link, checkpoint compare, completion notifications, the admin dashboard, and the
offline draft queue. Every one degrades to its old behaviour without the columns
below, so the migration is not urgent — but nothing is persisted until it runs:

```sql
ALTER TABLE configurations
  ADD COLUMN archived boolean DEFAULT false,
  ADD COLUMN deal_status text,
  ADD COLUMN deal_note text,
  ADD COLUMN quote_inputs jsonb,
  ADD COLUMN share_token text;
CREATE UNIQUE INDEX IF NOT EXISTS configurations_share_token_key
  ON configurations (share_token) WHERE share_token IS NOT NULL;
```

Two rules these follow, both learned the hard way and both worth keeping:

- **`status` is the GENERATION state machine** (draft → queued → generating →
  complete). `archived` and `deal_status` are separate columns because a lost
  deal and an unfinished draft are different facts, and a session can be both
  complete and lost.
- **Nothing new goes in `draft_state`.** The configurator's auto-save rewrites
  that object wholesale, which has already destroyed two sessions — so the
  quote's discounts (`quote_inputs`) and the rep's private note (`deal_note`)
  get their own columns. `deal_note` is also NOT `notes`: that one prints on the
  customer's PDF.
- **Permanent delete lives ONLY behind Archive**, and that includes **Delete
  all** (user, 2026-10-01): a button at the top of the Archived view that
  deletes exactly the archived rows that view is SHOWING, so the search box and
  the rep picker narrow it. It snapshots the list at the confirm, re-checks
  `archived` on every row, and deletes one at a time so one failure costs one
  row. "All" meaning rows the rep cannot see would be a permanent delete of
  work nobody looked at. `node tests/delete_all.test.mjs`.

See docs/TODO.md "Product feature backlog" for what each one does and what was left
out. Two items are deliberately part-done and say so there: remote push needs
`npx eas init`, and offline capture covers drafts but not yet the photo upload.

### Small changes — 2026-09-19

**THE CUSTOMER'S PHONE NUMBER IS ON THE SUMMARY STEP** (user), beside the name
and email, and it prints on the quote and its PDF and shows on session detail.

**It has NO COLUMN, deliberately, and that is the whole design decision here.**
`customer_name` and `customer_email` have one because they predate
`draft_state` being readable everywhere; the phone rides in `draft_state`
alongside them, and `serializeForDraft` is a whole-state JSON round trip, so an
old draft simply has no `customerPhone` and hydrates to `""`. No migration, and
nothing to keep in step.

That does not contradict "nothing new goes in `draft_state`". That rule exists
because the auto-save rewrites the object wholesale, so anything with an
INDEPENDENT lifecycle needs its own column — the quote's discounts, the rep's
private note. The phone is typed on the same step, by the same form the
auto-save serializes: it has exactly `customerName`'s lifecycle, and it belongs
where `customerName` already is.

Both surfaces that show it ALREADY load `draft_state` — the quote to rebuild
the price, session detail to hand the whole row to `hydrateFromDraft`. **Add a
column the day a surface that does NOT reads it**: the home list or the share
page. Until then a column would be a mirror with nothing to mirror for.

Two things it is NOT in, and both would be bugs:

- **`RENDER_KEY_FIELDS`.** That list is an allowlist and its comment already
  states the rule: a field that changes the picture belongs in it, one that
  only changes the quote or the customer info must not, or typing a phone
  number invalidates a render the rep already paid for.
- **`buildGenerateParams`.** It was put there first, out of symmetry with the
  email, and taken back out: nothing reads it, the phone already reaches the
  row inside `draft_state` on every path to `createSession`, and a field
  nothing reads is the kind that later gets mistaken for load-bearing.

**"DEMO WOOD WALLS OR WOOD ROOF" IS NOW TWO CATALOG ROWS** (user). Both
`sq_ft` at the same $32 the combined row carried, so no saved quote moves.

**The existing row was RENAMED, not replaced**, and that is the part to copy if
another option ever needs splitting. `options.id` is what a saved design stores
in `draft_state.lineItems`, so deleting it would orphan every draft that picked
it — the same reason `tools/copy_catalog.py` preserves ids across projects. The
old id `7f6f6653-…` is now **Demo Wood Walls**; **Demo Wood Roof** is the new
`bf97a5fb-…`. A draft that picked the combined row and meant the ROOF now
prints "Walls" at the same price; that is the one visible cost of keeping the
id, and it is cheaper than a dangling reference.

`sort_order` has NO tiebreaker — `catalog.py` orders by `category` then
`sort_order` — so giving the new row the same 5 would have left the two wood
rows swapping places between fetches. The eleven rows below shifted down one
instead, applied bottom-up so no two rows ever hold the same value even
mid-run.

`tests/fixtures/catalog.json` was updated to match: its whole point is REAL option
names, because the pricing code matches by name, and a stale one stops
mirroring the catalog it is standing in for.

It does not change the CONTRACT fill. `floor.tearout` matches `/^demo /`, which
both halves still satisfy, and the form's six tear-out sub-boxes
(slab/deck/roof/rails/screen/walls) are not mapped at all — this is what makes
question 7 in the by-hand list below answerable, not what answers it.

### Small changes — 2026-09-20

Five of a batch of six. The sixth (per-gap POST WIDTH inputs) is NOT built and
is written up at the end, because it cannot be done honestly without a
decision about the frame geometry.

**A GABLE'S PANE COUNT IS EVEN, AND NEVER UNDER TWO** (user). This reads like
taste and is geometry. `gablePaneDividers` puts a mullion at
`wallW / paneCount * i`, so an EVEN count lands one exactly on the centre line
for the KING POST to continue into; an ODD count puts a PANE there and the
beefy post stands beside glass with the rake boards meeting above nothing.
That is the same failure this file already records under "the king post stands
under the RIDGE", reached from the other end — that fix chose the right
divider, this one stops the COUNT from removing it. One pane has no mullion at
all, which is why two is the floor.

**AND THE GABLE WALL'S UNITS ARE EVEN TOO** (user, 2026-10-17: a 144in screen
gable wall auto-laid 3 units under 4 gable panes, "it makes it look extremely
weird"). Even panes over odd units puts the mullions BETWEEN the posts below.
`evenUnitsWall(w)` (B carrying gable infill) makes `unitCountFor` round its
auto count up to even (144in screen: 4 x 36in), and the gable follows
(`gablePaneCount(units)` = units). Screen rooms: width, door, count and the
gable being turned on all re-lay through it, and a draft saved odd re-lays on
open unless the rep pinned a width or typed a count. Glass rooms: the units
stepper moves 2 at a time on the gable wall (`withUnits`, floored at 2, the
minus greyed there), and turning the gable on evens an odd wall. **The screen room's
+/- step 2 from the count BUILT, down to 2** (user, same day: they stepped 1,
stored the odd number, and the wall rounded it up, so 4 -> 5 (built 6) -> 7
and minus from 4 asked for 3 and stayed on 4). A typed odd count is built
even and the box snaps to the built count on blur (rounding every keystroke
would make "12" untypable). Off the gable wall both still step 1.
`node tests/gable_even_units.test.mjs` drives the real hook (mutation-tested).

**AND THE +/- BUTTONS HAVE TO CARRY THE STEP** (user, same day: "when i press
the plus to go up from 2 to 4 or 4 to 6, it doesn't let me go back down").
Stepping by 1 and normalising afterwards CANNOT work against a rule that
rounds UP -- 4 - 1 = 3 rounds straight back to 4, so the minus button was dead
at every value it could reach. The step is part of the rule now
(`stepGablePaneCount`): 2 on a gable, 1 on a wing. The UI also asks that same
function whether a button should be GREYED, by checking whether pressing it
would move the number at all, so the limits cannot drift from the stepping --
which is how a button ended up looking enabled and doing nothing.

The property that would have caught it, and the one the test leads with: from
every value the + button can reach, the - button must return you to the one
before it. Mutation-tested 4/4 including putting the ±1 step back.

`gablePaneCount(raw, wallId)` in `useConfigureState.ts`, applied at all FIVE
writers (a width change, a screen relayout, a unit-count change, and both
gable-glass setters). It rounds UP, never down: rounding down makes every pane
wider than the units below it, and a gable's glass lining up with the wall's is
most of why the two read as one structure. A WING (walls A and C) is left
alone — a trapezoid has no centre member to line up with.

**GUTTER AND DOWNSPOUT: AUTOMATIC PRICING WAS BUILT AND REMOVED THE SAME DAY**
(user, 2026-09-20: "remove all automatic pricing logic that we just did for
gutters and downspouts"). The rule was `w + 2 + 13` for a studio's front run
and `(a+1) + (c+1) + 26` for a gable's two sides; `git log` has it if it is
ever wanted back. **Do not rebuild it without asking** -- what sank it was not
the arithmetic, which was right and tested, but that nobody had agreed what
"automatic" meant for an OPTIONAL line.

Three things from it are worth keeping, because the next derived charge will
hit all three:

- **There are TWO quantity maps.** `lineItems` and `roofAddOns` are separate
  because the roof step and the line-item steps are separate SCREENS, not
  because the rules differ. The gutter is a ROOF ADD-ON. The first build wired
  the derive to `lineItems` alone, so the whole feature did nothing and the
  rep found the row unpriced on a finished job. Anything that derives a
  quantity has to know about both.
- **The unit test passed the entire time**, because it called the rule
  DIRECTLY and proved the arithmetic while nothing was wired to the path --
  the same shape as the four "tests that could not fail" indexed at the top of
  this file, arriving as a gap between a correct rule and its call sites. A
  derived charge needs a check that the SCREEN and the TOTAL read it, not just
  that the formula is right.
- **An OPTIONAL line is not the underbuild charge.** `getUnderbuildCharge` is
  automatic because it ALWAYS applies to an under-existing 4"/6" room. A
  gutter is a thing the customer may or may not buy, so "automatic" could mean
  the quantity fills itself once ticked, or the row disappears and every job
  is billed, or it arrives pre-ticked and removable. Those bill differently.
  Settle that BEFORE writing the rule.

**The renderer's `gutter` FLAG keeps its fix and is unrelated to any of this.**
It decides whether a gutter is DRAWN, and it only ever looked in `lineItems` --
so a gutter bought on the roof step was never in the picture the customer was
shown. That predates this work and reads both maps now.

**SKYLIGHTS WERE DRAWN, AND THE WHOLE FEATURE WAS SCRAPPED THE SAME DAY**
(user, 2026-09-20: "just scrap everything for the skylights that we just
did"). `addSkylights` put a 22x46 panel on the roof by raycasting onto the
slopes buildRoof had just built; `git log` has all of it. **Do not rebuild it
without asking** — this is the second feature from that batch to come back
out, after the gutter pricing, and in both cases what sank it was not the
code.

The catalog still SELLS both skylight rows and they still price normally, and
the CONTRACT still fills its skylight row and quantity — none of that was
touched. What is gone is only the drawing, so we are back to the customer
buying a hole in their roof and being shown a photo without one. That is a
deliberate state, not an oversight.

Two things out of it are worth keeping, because the next thing placed on a
roof will hit both:

- **WHEN YOU KNOW ALL THREE AXES, BUILD THE BASIS.** The panel was oriented
  with `setFromUnitVectors(+Z, normal)` plus an `atan2` spin, which leaves a
  residual equal to the ROOF PITCH on any slope that falls along x: measured
  18.4 deg on a BC studio, 17.8 and 20.9 on a gable, and **0 on an ABC
  studio**, which is the one case it was first looked at in. It shipped, and
  the rep's screenshot was a skylight lying diagonally across the shingle
  courses. A shortest-arc rotation is for when you only know ONE axis; with
  all three, `makeBasis` has no freedom left in it to get wrong.
- **GLASS IN THIS SCENE IS ALWAYS GLASS OVER AN OPAQUE DARK INTERIOR.** The
  occluder box behind every wall, `buildGable`'s backing plate behind a
  gable. The skylight first shipped as an unlit dark rectangle on the
  `roofEdgeMat` argument — the material a solid MEMBER gets — and read as a
  grey patch stuck onto the shingles. Using `glassMat` needed a dark plate
  under it, because the roof is ONE UNBROKEN SHEET and glass over shingle
  just tints the shingle brown. A literal hole through the roof is geometry
  surgery across all three `buildRoof` branches and was never attempted.

**EVERY MANUAL SPOT ON THE CONTRACT IS RED UNTIL IT IS ANSWERED** (user).
MANUAL_ROWS exists because a default NO on "Pour new concrete slab with
footers" is a wrong answer the rep has to notice and undo, not a helpful guess
— but "deliberately blank" and "we forgot" look identical across 152 boxes,
at a customer's table. Red says: yours, and not done. It clears on the MARK,
so the screen empties itself as he works down it, and the header counts what is
left.

TWO kinds of gap, and the second is the one worth stating: a MANUAL yes/no
row with neither box crossed, and **any ruled line with nothing typed on
it**. An empty LINE is red whatever else is filled in, because a blank line
on this form is always something somebody still has to write — unlike a blank
checkbox, which is usually just "no". The test checks that the manual list
points at real coordinates AND that nothing the rules derive appears in it —
a row painted red that the app has already answered is worse than no
highlight at all.

There was a THIRD kind until 2026-09-21: `MANUAL_GROUPS`, a pick-one group
with none of its boxes crossed, which held only the Attaches-to-house trio.
It is deleted — see "AND `MANUAL_GROUPS` IS GONE" below.

**THE INCHES BOX IS NARROWER THAN FEET** (user: the pair "looks confusing and
ugly"). Two identical boxes read as two equal fields, which is what this
control is not: feet is the measurement, inches is a remainder of 0-11. Both
`flex` AND `minWidth` had to come down — minWidth was 58 on both and is what
decides the width in a narrow column, so changing the flex alone would have
done nothing where these actually sit.

Checks: `node tests/pricing_labels.test.mjs` (the gable rule, on the rep's own
numbers), `node tests/contract.test.mjs` (the manual lists).
Mutation-tested 11/12, with one INERT and worth recording: removing the
`Math.max(2, ...)` from `gablePaneCount` changes nothing, because the
`Math.max(1, ...)` floor above it plus the round-up-to-even already produce 2.
It is belt and braces, not a second rule.

#### FRAME WIDTHS: built 2026-10-08 (supersedes the "not built" note below)

The rep can type the frame at each wall END and BETWEEN every pair of units,
in the per-unit width row (frame boxes interleaved with unit boxes, narrower and
dashed). BOTH builders, through ONE `components/configure/FrameWidthBox.tsx`.
On a screen wall a frame edit re-shares the panels but NEVER changes the panel
count (the rep is typing into a box whose position depends on it); doors keep
their 36in leaf; a wall-width or count change lays out in what the frames
leave and keeps the two ends.

**NOTHING JUDGES A UNIT BY ITS STORED WIDTH -- `builtUnitWidthsIn(w)` IS THE
ONE ANSWER** (user, 2026-10-08). Two reports in one session, same bug:
dropping a 96-pinned + 11 wall to one unit showed 107in and did not flag, and
clearing a 7in frame showed 103in and did not flag. The screen, the drawing and
the render all showed the real width; engineeringFlags read `unitWidths[i]`,
which still held the PINNED 96 the app had since re-laid around. Every width
the APP sets (unit count, frames, door leaves) is exactly that kind of change.
`builtUnitWidthsIn` (one unit = what the frames leave; otherwise stored widths,
blanks as the even share, scaled to fill that space) now feeds the check, both
2D canvases, both renderer payloads and the screen builder's over-48in note.
setWallUnits also unpins a lone unit and stores it at the full space, so the
state itself is not stale. Pricing still normalizes onto the WALL width, on
purpose. `tests/frame_widths.test.mjs` replays both reports through the real
setters and a stale-pinned draft directly; mutation-tested (putting the raw
read back fails it).

- **Zero is the default and changes nothing anywhere.** `frameWidths?: string[]`
  on WallSelection, length units + 1; absent, "" and "0" are all zero, so old
  drafts and untouched walls draw, share and render byte-for-byte as before.
  The payload only carries `frameWidths` when one is non-zero.
- **A typed frame is pinned by being typed; the unlocked units re-share
  `unitSpaceIn(w)`** (the wall less every frame), through the same
  `evenUnlockedWidth` the unit boxes use. The lock pill on a set frame resets it
  to 0. One-unit walls now show the row too: the unit box is read-only there
  and shows what the frames leave, which is how an 8 ft 11 in single slider
  with 11 in of frame becomes 8 ft and its flag clears (engineeringFlags reads
  `unitSpaceIn` for the share).
- **Over 3 ft flags, HARD** (`FRAME_WIDTH_MAX_IN`, field `frameWidth` with a
  `frameIndex`). The user said "flag", not override.
- **Pricing does not move.** sidingSqFt and billedWallWidthIn normalize unit
  widths back onto the WALL width, so frames only change proportions.
- **2D:** frames take pixels at the same inches-to-pixels scale as the units,
  drawn as frame colour (wider dividers, padded ends).
- **3D:** a typed between-frame is a real post filling the gap plus each unit's
  own side frame (so the band = sideFw + typed + sideFw: a unit's width includes
  its own frame); a typed END frame replaces the corner post's width. Wall C's
  frames are reversed with its units on ABC. snapExistingToKeep skips a wall
  with typed frames: the rep measured it, so it is drawn as typed.
- `tests/frame_widths.test.mjs` drives the real hook;
  `sunroom-3d/tests/test_narrow_unit.js` the renderer layout.

#### A NARROW UNIT USED TO DRAW AS SOLID FRAME (fixed 2026-10-08, session 1118cc83)

An 11 in fixed pane beside a 96 in operable at the house end of wall C showed
ONE INCH of glass in the composite and vanished from the render. Two stacked
causes, both in scene.html:

1. **Every unit lost a fixed 4 in side frame per side** (`fw * SIDE_FW`),
   whatever its width. `sideFw(fw, w)` caps it at a fifth of the unit; every
   unit 20 in or wider is unchanged.
2. **Units started at x = fw while summing to the wall**, so the last unit ran
   2 in past the wall end and its glass went under the corner post. Units now
   lay out from x = 0 through ONE `unitLayoutFt(wall)`, shared by buildWall and
   existingSpansFt (server.js's snap and doorSpots follow the same layout). This
   moves every wall's units 2 in left, which also puts them where the 2D canvas
   and doorSpots already assumed they were. The divider post spans exactly
   [x1 - sideFw, next x0 + sideFw], which is postW centred for ordinary units.

Measured on 1118cc83's own composite: the 11 in pane now keeps 4.8 in of glass
(~12 px at that angle). Mutation-tested: putting the flat side frame back fails
the test at 3.0 in. The kneewall-run and corner tests' structural regexes now
read `endFw` / `sfwOf`.

#### (superseded) NOT BUILT: per-gap POST WIDTH inputs

The sixth item was "inputs for post width in between [the] place where you can
change unit width", and it is not in. The reason is a decision about the
composite that should not be made quietly.

**A typed post width has to shrink the FRAMES, not just the post.** What you
see between two units is NOT the post — this file already says so under
`SIDE_FW`: it is the two neighbouring panels' own side frames meeting edge to
edge, `fw * SIDE_FW * 2`, and the post is drawn inside that band and is
invisible unless it is wider. On the shipping values that band is about EIGHT
INCHES on a 4" system.

A rep typing real measurements will type 2, 3 or 4 inches. Every one of those
is NARROWER than the band, so the post stays hidden and the drawing does not
move — the input would look broken. Clamping to the band is worse: it silently
ignores the number he measured.

So the honest build makes the per-gap width drive the band, which means
`buildPanel` taking a side-frame width per edge instead of computing
`fw * SIDE_FW` in three places. That is tractable, and it carries a real risk
this file is emphatic about: a 3" member seen at a grazing angle is close to
the 3-pixel mullion that no vertical member could fix on `2e71aae7`. A rep
entering TRUE measurements could make the render worse, and `SIDE_FW` is a
taste knob calibrated against renders for exactly that reason.

What settles it is one free composite: draw a wall at the shipping band and the
same wall at a 3in band through `tools/comp_only.py`, and see whether the
narrow post still reads. If it does, build it as above. If it does not, the
input should set the post's own width with the band left alone, and say in one
line that posts draw no thinner than the frames — which is a different
feature and worth agreeing on first.

### The Champion CONTRACT, filled from the design (2026-09-17)

Champion has one contract and it must be THEIR pdf — we may not rebuild it
(user). Filling it by hand takes about 30 minutes at the appointment. "Export
contract" on the quote screen does the checkbox and value work from the config.

**The form is a flat SCAN and that decides the whole architecture.** `pypdf`
reports 0 AcroForm fields and 0 extractable characters on all five pages, so
there is nothing to fill BY NAME — no field map, no text anchors. Every mark is
drawn at an absolute coordinate on top of the original page, which pdf-lib
leaves byte for byte intact underneath.

| Piece | What |
| --- | --- |
| `tools/contract_boxes.py` | Finds every checkbox by looking for the little hollow squares, and writes a NUMBERED overlay PNG plus a JSON of centres already in PDF points. This is the tool, not the code — it is how a coordinate gets into the map without anyone measuring |
| `services/contract/contractPdf.ts` | The blank contract, base64. GENERATED by `tools/embed_contract.py` |
| `services/contract/contractMap.ts` | id -> {page, x, y}. The only place coordinates live |
| `services/contract/contractFill.ts` | The RULES: design -> which ids to cross. Pure, so the test needs no PDF, browser or network |
| `services/contract/exportContract.ts` | pdf-lib: draws the marks, returns bytes |
| `services/savePdf{,.web}.ts` | Platform twins — a `Platform.OS` check does not keep `expo-file-system` out of the web bundle, only a platform FILE does |

Five things that are load-bearing:

- **COORDINATES ARE PDF POINTS WITH A BOTTOM-LEFT ORIGIN.** That is the
  conversion that silently puts every mark upside down. Page 0 and 1 are
  612x1008pt; pages 2-3 are 612x792pt. The test pins that the studio row's y is
  LARGER than the gable row's, because those two swapping records every roof as
  the other kind while still looking filled in.
- **THE DETECTOR IS FOUR MEASURED RULES, and pages 1 and 3 are the ground
  truth.** Neither of those pages has a checkbox on it — page 1 is the
  acknowledgment, page 3 the Notice of Cancellation — so every detection there
  is a false positive and the score is objective. Page 2 DOES have them (the
  Lead Safe addendum); I assumed it did not, looked, and was wrong.

  | | page 0 (the form) | page 1 | page 3 |
  | --- | --- | --- | --- |
  | first version | 144 | 10 | **146 letters** |
  | now | **166** | **0** | **2** |

  The 146 were O, D, C, G and the bowl of R. Four things fixed it, each chosen
  from measurement rather than taste, and all four pinned by
  `tests/test_contract_boxes.py` (mutation-tested 3/3):

  - **`DARK = 190` — ink, not black.** The misses were never a density problem.
    A real box renders one edge ANTI-ALIASED GREY, in the 140–190 band, and at
    `DARK=140` that edge read as blank paper. Straight off the render, `+` being
    grey: `PanelLoc C` top edge `....+++++##+.+....` with its other three edges
    at 1.00.
  - **Edge MEAN with a floor on the worst**, not all four above a bar. A scanned
    box genuinely has one weak side; demanding four strong ones is what dropped
    them.
  - **The RING just inside the border** — the one feature that separates a box
    from a letter. A box border is thin so the ring behind it is blank; a
    letter's stroke is still there. Page 0 p50 0.15 against page 3's 0.25, the
    best of SEVEN features tried. `cornersWithInk` was measured and is
    WORTHLESS — both populations score 4/4 — so do not reach for it again.
  - **ALIGNMENT, because some real boxes score like letters.** Seven of them are
    printed with a 2px border on one side and 1px on the other, which puts the
    box's own frame inside the ring (measured 0.29–0.43). Loosening the ring to
    admit them brings 25–85 letters back. So the rescue is STRUCTURAL: a form
    lines its checkboxes up in columns, body text does not. A relaxed candidate
    is kept only if it sits in a column of ≥3 confirmed boxes, or shares a row
    with a same-sized box that is itself in one. The row test ALONE is not
    enough — any two letters on a text line rescue each other, measured at 21
    letters back on page 3.

  One more thing that cost ten boxes on its own: **NMS must prefer the confident
  candidate.** Sorting purely by score let a weak candidate suppress a box that
  had passed the ring gate outright, and then fail the rescue itself.

  The NUMBERS on the overlay are positional and change whenever the detector
  does. `contractMap.ts` stores COORDINATES, so it was unaffected — all twelve
  shipped entries still land on a detected box — but a number written down from
  an older run is stale.
- **STATIC imports, deliberately.** A dynamic `import()` made Metro split
  pdf-lib and the embedded contract into a 746KB lazy chunk, and this deployment
  has NO service worker — so that chunk is a live network fetch at the moment
  the button is pressed. The appointment has no signal. Bundle 2.97 -> 3.71MB,
  accepted for the same reason AGENTS.md already accepts Sentry's 1.2MB: once
  per app update, not per appointment.
- **NOTHING IS GUESSED, and the fill SAYS what it skipped.** An unknown colour
  leaves those boxes blank rather than defaulting to white. White is the common
  answer, and a default that is usually right is the one nobody checks — an
  unticked box gets noticed at the table, a wrong one does not. The button then
  lists every row still to complete by hand, because a partial fill that keeps
  quiet stops the rep re-reading the rows the app claims to have done.
- **An unknown id THROWS.** `buildContractPdf` refuses rather than skipping a
  mark the rep believes is crossed. `tests/contract.test.mjs` sweeps every id the
  rules can emit against the map so that throw cannot reach a signing table.

**SCOPE: 172 boxes and 117 lines mapped across ALL FIVE PAGES, 66 reachable
by a rule** (2026-09-21).
The map is now the WHOLE of page 1 — see "EVERY BOX AND EVERY LINE ON PAGE 1
IS MAPPED" below. The rule for what a RULE may derive is unchanged and is ONE
line: the app must derive it WITHOUT guessing. Anything the
form asks that the configurator does not model is left blank and NAMED in
`skipped`, because an unticked box gets noticed at the signing table and a
wrongly ticked one does not.

What that covers: the product line, the studio/gable roof row, under-existing
yes/no, wall colour, glazing, the vinyl kneewall row, gable/wing infill, storm
and entry doors WITH their wall, and the catalog options that map to exactly one
row (gutter, shingles, rolled roof, skylights, tie-in, cap posts, tear-out,
existing-slab footers, PTCAC, electrical package, ceiling fan).

Three mappings that are only safe because the catalog says so outright, and
would be guesses otherwise:

- **The product line.** The catalog's names match the form's rows word for word
  — "All-Season Room" is the 6in row, "3-Season Room" the 4in, "Screen Room" the
  2in, and a **CONVERTIBLE Screen Room wall type is the form's CONVERTED
  Screen Room row** (user, 2026-09-21). That last one was guessed the other way
  for two days — "a conversion JOB we do not model, never crossed" — which is
  worth remembering as the shape of the mistake: a plausible reading of a form
  row, written down as a fact, when one question to the person who sells it
  settled it in a sentence.
- **Glazing** comes off the base wall type's NAME (`Single Pane` / `G1`). A 6in
  All-Season and a 2in screen wall claim NEITHER row rather than being assumed
  into one.
- **A skylight.** The catalog's "Sky Light Fixed" is the form's "Non-Vented".

**EVERY YES/NO ROW ON PAGE 0 COMES OUT MARKED (user, 2026-09-19).** Not just
"if it is not yes it is no" -- a row that nothing in the app decides is crossed
NO as well. All 42 rows on that page carry both boxes under a "YES  NO" header,
the rep was ticking the leftovers by hand on every contract, and a form with 42
questions and 22 answers is one they still have to read line by line.

This REPLACES the older "nothing is guessed, leave it blank and name it in
`skipped`" rule FOR THESE ROWS. That rule was written on the reasoning that an
unticked box gets noticed at the signing table and a wrongly ticked one does
not; the rep's answer is that a page full of unticked boxes is the thing they
are trying to stop doing. The standard still holds everywhere else in this
file, including every value written on a ruled line.

How it works, in one place:

- `contractMap.ts` now maps all 42 rows, including the 20 the configurator does
  NOT model -- key lock, skirting, a landing, re-support existing deck. Their
  `.yes` coordinates are mapped too, unused, so the pairing stays checkable.
- `contractFill.ts` runs its real rules first, then a final pass crosses `.no`
  on any row nothing answered. **The rules always win**; the default only fills
  what was left. Mutating the pass to run first, or to overwrite, makes every
  contract read NO to everything while still looking completely filled in --
  which is why the test pins it.
- `YES_NO_ROWS` is DERIVED from the map (`.yes` whose `.no` also exists), so
  adding a pair to the map answers it from the next fill with nothing to keep
  in step. There is no second list.
- `answer(row, yes)` lost its `known` argument. With a default pass behind it,
  "leave it blank because we do not know" could no longer change any outcome,
  and a parameter that looks load-bearing and is not is worse than none.

**The patio cover's roof shape is passed in now**, and that is the shape of the
right fix when a default would be WRONG rather than merely unknown. A cover
genuinely has a studio or a gable roof; `roofStyle` is spent on `"roof_only"`,
so without `roofOnlySubStyle` the contract would have crossed NO on both roof
rows. Deriving beats defaulting -- reach for this before accepting a bad
default. `walls.underexisting` is NO for a cover, correctly: it carries its own
roof.

**Two defaults are assumptions worth knowing about**, both flagged to the user
rather than buried:

- A 6in All-Season or a 2in screen wall names NEITHER glazing row, so both are
  crossed NO. Right for a screen room. If a 6in room should claim G1, the fix
  is to key it off the PRODUCT LINE, not the wall type's name.
- Everything the app does not model reads NO, so a job that genuinely wants
  skirting or a landing needs the rep to change it at the table. `skipped` says
  so in as many words.

`node tests/contract.test.mjs` sweeps six real configurations and requires that
EVERY mapped row is answered in each, that no row is answered twice, and
structurally that each `.no` sits on its `.yes`'s row and to the right of it --
swap a pair and every answer is recorded as its opposite while still looking
filled in. Mutation-tested 5/6 with one inert (all 42 rows currently have both
boxes mapped, so the guard against a half-mapped row cannot yet fire).
Verified by RENDERING a filled contract and reading page 1.

**`walls.underexisting.no` is crossed on purpose.** A studio or a gable IS a new
roof, so that row is genuinely answered rather than blank. roof_only crosses
neither — a cover carries its own roof and the question does not apply.

Adding a field is: run `contract_boxes.py`, read the number off the PNG, paste
`{page, x, y}` into `contractMap.ts`, give it a label in `contractRows.ts`
(that is where the review screen's targets get their accessible name), add the
rule to `contractFill.ts`, and feed it from quote.tsx. A TEXT field also needs
`w`, the width of its ruled line, out of `contract-rules.json` — without it
the review screen has no box to put a caret in. `node tests/contract.test.mjs` — which LIFTS `fillContract`
out of the TypeScript and transpiles it rather than mirroring it, sweeps every
reachable id against the map, and pins that the rows are in FORM order (studio
above gable, product lines down the page, door locations A-B-C left to right).
Mutation-tested 6/6, including a swapped product row, a flipped under-existing,
a vented/non-vented swap and a 10pt coordinate shift.

**The option NAMES are resolved in quote.tsx, not in the rules.** `contractFill`
takes `selectedOptionNames`, so it stays pure and a catalog ID change cannot
quietly alter what gets crossed on a contract. Matching is case-INSENSITIVE, the
lesson from the storm-door double-bill.

**Re-run BOTH generators together if Champion reissues the form** —
`embed_contract.py` (which now emits the PDF and the review screen's page
image in ONE pass, so those two can never disagree) and `contract_boxes.py`.
A new revision moves every coordinate, and the marks would land on the old
positions in silence.

#### The 2026-09-19 pass: the rest of page 1, and a REVIEW SCREEN

The rep sent 26 numbered rows and what each should do. Those numbers are the
YES box of a row on `tools/contract_output/contract-boxes-p0.png`, and all 26 landed on entries the
map already had -- the detector is unchanged (166/0/7/2 boxes, same as the
shipped run), so a number read off that PNG is still good.

**EVERY AUTOMATIC IS NOW A DEFAULT, NOT AN ANSWER.**
`components/ContractReview.tsx` opens before anything is drawn, with what the
rules derived already filled in, and the rep has the last word on every mark.
Export draws exactly what the screen holds.

That screen is why the two halves of the instruction are both satisfiable. On
paper a rep can ADD a mark but never take one away, so "anything automatic
should allow manual override" and "manual rows print blank for the salesman"
are only true together if the marks are editable first.

**IT IS THE PAGE ITSELF, NOT A LIST OF ROWS** (user, 2026-09-19: "I was
thinking more like we can click directly on the pdf ... it's much easier to
navigate the contract as it is since that's what salesmen have gotten used
to"). The first version WAS a list -- every row in form order with a label and
a control -- and it was correct and unusable. A rep checking a contract is not
reading a list: he is looking at the sheet he has hand-filled a hundred times
and going straight to the row he wants. A list makes him translate our wording
back onto the paper 184 times. Read that as the general rule, because it is
one: **when the paper form IS the interface the user already knows, the screen
copies the paper.** The whole reason this feature exists is that we may not
rebuild Champion's contract; the same argument applies to the screen in front
of it.

So the screen shows page 1 as an image and lays a tap target over every
coordinate in contractMap. Tapping a box crosses or clears it; tapping YES
clears NO, because that is what those boxes mean and a rep correcting an
answer taps the right one rather than un-ticking first. Lines are real inputs
sitting on the printed rule, in the export's own ink and at the size that will
print. Nothing else changed: `fillContract` still produces the defaults, and
the props `quote.tsx` passes are the same ones as before.

Five things in there that are load-bearing:

- **THE TAP TARGET IS 14 x 7pt AND THAT IS THE FORM'S NUMBER, NOT A TASTE
  KNOB.** Two targets overlapping means one box can never be crossed -- the
  view that paints last wins the touch and the other is simply dead, with
  nothing on screen to say so. Measured over all 149 coordinates, the closest
  pair is 7.7pt apart vertically (yes/no rows run at an 8.5pt pitch) and
  14.5pt horizontally (the storm-door A/B/C locations). `tests/contract.test.mjs`
  RE-MEASURES it and prints the headroom rather than trusting the constant,
  because adding one coordinate near an existing one can quietly invalidate
  it. Mutation-tested: widening either dimension by 1pt fails.
- **A target that small is smaller than a finger, which is why the screen
  ZOOMS.** Growing the target is not the fix available here; the page is.
  **It opens with about HALF A PAGE on screen, centred** (user, 2026-10-21,
  reversing a floor of 1.7 px/pt that opened "super zoomed in"; a whole page
  fitted was then too small): `2 * (window height - 140) / page height`,
  never wider than the window, so an iPad and a desktop open alike. The rep
  zooms in to tap a small box. **That height is the TALLEST page's (1008pt)
  on every page** (user, 2026-10-25): sized off each page's own height, the
  792pt pages 3-5 opened 27% more zoomed in than pages 1-2. And
  **every page opens at its top**: page 2 used to open where page 1 had been
  scrolled to (both scrollers reset on `page`).
- **THE PAGE IMAGE IS 1-BIT, AND THE 5x SAVING WAS MEASURED.** The form is a
  SCAN, so grey speckle is what a compressor spends everything on: the same
  page at 2.5x is 909KB as JPEG q82, 531KB as greyscale PNG, and 104KB
  thresholded. There is no tone in a photocopied form worth keeping. 142KB of
  base64 in the bundle, on the same "once per app update, not per appointment"
  reasoning that already bought Sentry's 1.2MB and pdf-lib's 746KB.
- **ONE GENERATOR WRITES THE IMAGE AND THE PDF**, and both carry the same sha.
  An image from a different revision of the form than the coordinates puts
  every target subtly in the wrong place and looks entirely normal -- which is
  exactly the failure the "re-run BOTH generators together" note above warns
  about, now impossible to reach by accident. `embed_contract.py` emits
  contractPdf.ts and contractPage.ts in one pass; the component throws on a
  mismatch and the test asserts it.
- **LINES ARE PAINTED BEFORE BOXES.** They meet in exactly one place -- the
  cap-post colour note is written in the blank strip under its row and its box
  grazes the Extrusion checkbox above it -- and a checkbox that cannot be
  crossed is worse than an input with a small dead spot. Paint order is the
  whole fix.

**WHAT IS TYPED IS WHAT PRINTS, AND THE EXPORT HAD TO BE MOVED TO MATCH THE
SCREEN** (user, 2026-09-21: "as soon as you export the final document, all
inputs shift up from where they were typed and it looks poor"). The screen
is the contract -- that is the whole argument for it being the page itself --
so the sheet's promise is broken the moment the paper disagrees with it.

`TEXT_FIELDS.y` is documented as the BASELINE, and `drawText` was given it
directly, which sounds right and is not: the review screen hangs an input
from `y + size * 0.9` at `size * 1.35` tall and the browser centres the text
inside that box, which lands the baseline **0.1217 of the size LOWER** --
1.1pt on a 9pt line. Small, and on a photocopied form with the printed rule
right beside it, plainly wrong. `BASELINE_IN_BOX` in exportContract carries
the number and the derivation.

**MEASURED, NOT RECALLED, AND THE MEASUREMENT IS THE CHEAP PART.** Arial
(metrically identical to the Helvetica pdf-lib draws) reports line-height
`normal` at 1.1556em with a 0.9244em ascent, and an input centres that line
box in its own height: (1.35 - 1.1556) / 2 + 0.9244 = 1.0217 of the size
below the box top. Read out of a real browser with `getBoundingClientRect` on
a zero-height inline-block after the text, then CONFIRMED by ruling the
predicted baseline across a 90px-tall input and screenshotting it -- the
glyph feet sat on the line. Two minutes, against a constant that would
otherwise be somebody's third guess. The test recomputes it from those two
font numbers rather than trusting the literal.

**AND EVERY VALUE IS CENTRED IN ITS RULE** (user, same message), on both
sides. That is why `styles.line` now PINS `fontFamily` instead of inheriting
the UI font: the export centres by measuring the string in Helvetica, so a
screen drawing it in Segoe UI would centre the same value somewhere else. A
value wider than its rule falls back to the left end -- the rule's left is
where the printed form expects writing to start, so overflowing right is the
readable failure.

`node tests/contract.test.mjs`, mutation-tested 6/6, including drawing on the
bare coordinate again, drifting the constant, and un-centring either side.
That last pair is the one worth having: a bare search for
`textAlign: "center"` in the screen passes on the CROSS mark's style while
the inputs are left-aligned, which is how the first version of the guard
came back MISSED. It reads the `line` style itself now. Verified by building
a filled contract and laying the review screen's own boxes over the exported
page at the same scale -- every value sits centred inside the box it was
typed in.

**`TEXT_FIELDS` CARRIES `w`, THE WIDTH OF THE RULE.** An input needs a box
to put the caret in, and a box that does not match the printed line lands the
caret somewhere the rep did not point at. 31 of the 35 came straight out of
`contract-rules.json`; header.to and header.email are the skewed pair the
detector cannot see and were measured off the same render; the cap-post colour
has no rule at all. Verified by drawing every target and every input box onto
the page image and LOOKING at it, then by typing into the real thing in a
browser -- the baseline offset (0.9 of the font size above the box bottom) was
picked from a three-way comparison at 3x, not derived.

**`contractRows.ts` IS NOW THE LABEL SOURCE, and that is all it is.** Every
coordinate is reachable by construction once the screen draws a target per map
entry, so the old "a coordinate with no row is a mark the rep can never
correct" guard lost its subject. What replaced it is narrower and still real:
the page is an IMAGE, so a screen reader gets nothing from it, and each
target's label comes from that list. The test still checks both directions --
an unlabelled control, and a label for a mark that does not exist.

**FOURTEEN ROWS ARE `MANUAL_ROWS` and print completely blank** --
on-existing-slab, footer for existing slab, both pour-new-slab rows, cap
bottom, leave existing siding, both kneewall SKIN rows, key lock, and five
added in the roof/other pass below: shingles, rolled roofing, interior vinyl
ceiling bead board, additional devices and the ceiling fan. (SHINGLES and
ROLLED ROOFING are manual on every build EXCEPT under-existing, where they
are answered NO -- see the under-existing block below. The electrical
package is the mirror image: automatic except under-existing and roof-only.)
This is a deliberate exception to
"every yes/no row comes out marked" and the two do not actually conflict: that
rule exists because a page of unticked boxes is what the rep was hand-filling,
and these are rows where the app has no business having an opinion. A default
NO on "Pour new concrete slab with footers" is not a helpful default, it is a
wrong answer he has to notice and undo. The test reads the exported Set, so the
two lists provably partition the form.

**RULED LINES ARE DETECTED NOW, so TEXT_FIELDS is measured like everything
else.** `contract_boxes.py` gained `find_rules` -- an unbroken horizontal run
of ink, far longer than a glyph and only a pixel or two thick -- and writes
`contract-rules.json` beside the box json, with the line numbered `L0, L1...`
in cyan on the same overlay. The header used to tell the reader to "read it off
the numbered PNG with any image viewer", which is the one method AGENTS.md
records failing repeatedly and fails contractMap's own standard.

**TWO lines are not detected, and the reason matters: the top of the scan is
SKEWED.** The To/Email row drifts about 4pt across the page (ink at x31 on the
row for y913.5, at x546 for y910.0), so it never fits inside the thickness
window. Both were measured off that same scan by hand, and the gap between the
two segments at y911.5 -- ink to x302, nothing until x339 -- is the "Email"
label, which is what fixes their ends. Under 2pt of drift over the To line, so
invisible at 8pt text.

**`walls.cappost.color` is the ONLY coordinate in the file not taken from a
detected feature**, because the cap-post row ends at "Extrusion" with nowhere
to write one. It goes in the gap below PVC/Composite (user: "people usually
just write the color as a quick note under it").

What became automatic: the whole header except address/city/state/zip/estimate
date (the rep's); the product row's own A x B x C from the WALL WIDTHS, only
for walls that exist, and Width/Projection for a cover; which things are torn
out; steps, railing, skirting, insulate, sub floor, landing, room deck,
re-support and open deck off their priced options, with quantities and
materials; the glass-kneewall and transom LOCATIONS per wall; and OSLI on every
door we supply.

Five rules in there worth keeping:

- **ONE PHONE FILLS BOTH boxes.** The app asks for one number, so writing it in
  Home Phone and leaving Cell/Other blank would imply it knows which kind it is.
- **`materialOf` REFUSES an ambiguous name.** "Railing Vinyl or Composite" and
  "Vinyl or Wood Lattice Skirting" are single catalog rows covering two
  materials; taking the first match would put a coin-flip on a contract and
  look exactly like a derived answer. Two material words -> the rep writes it.
- **Skirting's quantity is NOT written.** The form wants LIN FT and all three
  options are priced by SQ FT. The row is still crossed; the footage is his
  (user, 2026-09-19).
- **"Demo Metal Screen Walls" is the SCREEN box, though it ends in WALLS.**
  The one pair where reading the last noun off the option name gets the
  wrong box, which is why none of them are inferred. It shipped as `walls`
  and the rep corrected it the same day -- worth knowing that the mapping
  is his to state, not something to reason out from the catalog.
- **The kneewall/transom section lists come from `PANEL_TYPE_FEATURE_MAP`**, the
  map the configurator already drives its own controls from -- not a second
  copy of "which panel types have a kneewall". The TYPE says the section
  exists, `unitMaterials` says what it is made of, exactly as the prompt
  builder learned on a0729f07.

**Glazing is settled: single pane is 3-SEASON-ONLY, and ALL-SEASON VINYL claims
the G1 row** alongside 4" G1 Insulated (user). That answers the open question
this file recorded -- yes, a 6" room claims G1, keyed off the wall type's own
name like its sibling rather than off the product line.

**CHAMPION REP IS WHO DID THE SESSION, NOT WHO IS LOOKING AT IT** (user,
2026-09-19: "the champion rep shouldn't be pulled from who's currently logged
in, its who the session belongs to and who did the session").

It shipped reading `displayName` straight off the Auth context, and the
comment at the call site said "Whoever is SIGNED IN, not anything on the
design" -- written down as a decision, and it was the bug. An admin reviewing
a rep's design, or anyone opening a session that is not theirs, printed their
own name on that customer's contract. Nothing on screen would look wrong.

**The row remembers.** `configurations.salesperson_name` is stamped at INSERT
from the verified token (`Identity.display_name`, out of the JWT's
`user_metadata`), in `_insert_configuration` -- the one helper both create
paths go through. NO update path writes it, which is what makes it a record
rather than a lookup: it survives a rename, an account transfer and the rep
leaving, and a contract for last year's job still names who sold it.

`repNameFor` (contractFill.ts) is the rule, in three lines and in this order:

1. **The row's stored name wins**, always, including on your own session.
2. **No stored name and it is MINE** -> my display name. That covers every
   design saved before this shipped, and a new one with no row yet.
3. **Otherwise blank**, and `skipped` says so. Someone else's session with no
   stored name is one where nothing here knows who did it, and a blank line
   the rep fills in beats a wrong name he will not notice.

So the bug is fixed with or without the migration: without it, rule 2 keeps a
rep's own contracts right and rule 3 keeps everyone else's honest.

Migration (`salesperson_name` is newer than the table, and
`_insert_configuration` RETRIES WITHOUT IT rather than 500ing -- this is the
app's front door, and losing the insert costs the appointment while losing the
name costs a line the rep fills in):

```sql
ALTER TABLE configurations ADD COLUMN salesperson_name text;
```

Then `python tools/backfill_rep_names.py --apply` names the rows that predate
it, from the accounts themselves. It fills nulls only, and never falls back to
the email for the same reason the token reader does not.

**`user_metadata` for the NAME, `app_metadata` for the ROLE, and the contrast
is the point.** `user_metadata` is writable by the signed-in user, so the
worst a rep can do here is misspell their own name on their own contract; a
ROLE from the same place is a role anyone can grant themselves.
`tests/test_auth.py` pins both halves in one place, including that a token
carrying `user_metadata.role: admin` alongside a valid display name gets the
name and not the role.

Both accounts were given display names on 2026-09-19 (knelson -> Kevin Nelson,
fnelson -> Foster Nelson); **a signed-in session keeps its cached user object,
so it takes a refresh or a new sign-in before a rep's own name appears.**

`node tests/contract.test.mjs` (mutation-tested 4/4, including reverting the call
site to `displayName`) and
`./venv/Scripts/python.exe tests/test_salesperson_name.py` (5/5, including
dropping the stamp from just one of the two create paths).

Verified by RENDERING a filled contract for a dense 3-wall job and reading all
three blocks of page 1: 52 boxes and 24 written values, every one on its own
line and in its own box.

#### The roof block and OTHER, and a date (2026-09-19)

A second numbered list from the rep, same shape as the first: box numbers off
`tools/contract_output/contract-boxes-p0.png` and what each should do. Fifteen rows, and only three
of the numbers were not already in the map.

What became automatic:

| Row | Rule |
| --- | --- |
| Gutter and downspout (119) | unchanged — the rep was confirming it |
| Fixed glass gable/wing (129) | the box follows the ROOF SHAPE, gable end or wings, and **Number of pieces is the PANES totalled across every wall that has them** |
| Wing panel (136) | a solid wing OR a solid gable |
| Skylights (138) | Fixed -> Non-Vented, Vented -> Vented, and the Qty is the two rows ADDED |
| Gable/studio tie-in (142) | the OVER-BUILD option only |
| Heat/cool (149) | unchanged: PTCAC 14,000 BTU |
| Electrical package (153) | YES on a 3-season or all-season room **with a NEW studio or gable roof**, whatever is on the quote. Under-existing and roof-only are the rep's — see below |
| Interior roof slopes to approx. | the WALL HEIGHTS |
| Approx. mounting height | the mount height, or **N/A under an existing roof** |
| Custom glass to take approx. | `8-20` |
| Estimate date | TODAY |

And five rows came OUT of the automatic set into `MANUAL_ROWS`: shingles
(127), rolled roofing (134), interior vinyl ceiling bead board (144),
additional devices (151) and the ceiling fan (155), plus the three
Attaches-to-house boxes (146-148), which are mapped so the rep can tap them
and derived by nothing.

**AND `MANUAL_GROUPS` IS GONE** (user, 2026-09-21: those three "can just be
left blank ... None of them HAVE to be checked so they can be blue and
unchecked as default"). It existed for exactly one thing -- the
Attaches-to-house trio, one question spread across three boxes with no
yes/no pairing, so nothing else could tell "not decided yet" from "none of
them". The rep's answer is that NONE of them IS a legitimate answer, so
there is no gap to paint red and the mechanism had no subject left.

DELETED rather than emptied, with the test asserting the export is ABSENT:
an empty list is a thing the next reader refills. The three boxes stay
MAPPED and tappable, just never highlighted. That also retires AGENTS.md's
by-hand question 4 as a UI question -- whether "Over-Build Tie-In" implies
Overbuild is still unanswered, but it no longer costs the rep a red row.

**TAKING SHINGLES BACK FIXED A BUG NOBODY HAD REPORTED.** The rule was
`picked(/shingle/i)`, and the catalog contains "Dimensional Shingles for House
Roof (**not part of sunroom roof**)", "Architectural Shingle for House Roof"
and "Sky Light Fixed 22x46 (min pitch 3x12 **shingle** roof)". So buying a
SKYLIGHT crossed the sunroom's roofing row. The test asserted the house-roof
option crossed it, which is the "test encodes the same wrong belief" pattern
this file already collects four instances of. Same shape one row over:
`/tie-?in/i` matched the Flat Wall tie-in and "Cricket (multi-level roof tie
in)" as well as the Over-Build one the rep named.

Four things in this pass worth keeping:

- **"NUMBER OF PIECES" IS ONE NUMBER FOR THE WHOLE ROOM** (user: "even studio,
  if there is two walls that both have wings, it should be the total number of
  panes between the two walls"). The form asks the row once, so two wings are
  one total. Read off `gableGlass.count` at the call site and never stored a
  second time, which is the rule `gableLineFor` already follows and the trap
  that undercharged 14 drafts by $42,920.
- **THE ESTIMATE DATE IS FORMATTED BY HAND, not `toLocaleDateString`.** This
  runs on whatever iPad the rep is holding, and a device set to en-GB prints
  19/09/2026 on a US contract. It is also LOCAL time: `toISOString` is UTC and
  would file an evening appointment under tomorrow. `fillContract` takes an
  optional `today` so the test asserts a fixed string instead of
  re-implementing the formatter and passing against its own bug.
- **THE LEAD TIME IS `8-20`, NOT "8-20 days".** The form already prints the
  word after the blank, so the other version reads "8-20 days days after
  structure completed" — and at 8pt it does not fit the 25pt rule anyway.
- **A row with two different wall heights writes BOTH**, joined by a slash,
  rather than picking one. The form is asking about the slope and half an
  answer reads exactly like the whole one.

**THE ELECTRICAL PACKAGE IS AUTOMATIC ONLY ON A NEW BUILD** (user,
2026-09-21). It was YES on every 4in/6in room. Now it is YES on a NEW studio
or gable room, and on UNDER-EXISTING or ROOF-ONLY it goes to the rep — blank,
neither box, red on the review screen. He is working around wiring that is
already there and the app cannot see it, and a default either way on a CODE
row is exactly the wrong answer `MANUAL_ROWS` exists to stop. A studio or
gable SCREEN room still answers off the priced option, which is what it did
before. The socket and switch COUNTS were already his on every build and
still are: they are TEXT fields and nothing has ever written them.

**MANUAL IS NOW PER DESIGN, and that is the change worth knowing about.**
`MANUAL_ROWS` was a static Set read in two places — the default-NO pass and
the review screen's red highlight — and only ONE of them has the config. So
`manualRowsFor(input)` computes the set, `FillResult.manual` carries it, and
the screen reads THAT instead of importing the static list. A second copy on
the screen would be a rule that can disagree with the paper: it would paint
the electrical row answered on an under-existing job and red on a new build.
The static list stays as the always-manual base and the test requires every
member of it to appear in every fill's `manual`.

**"NEW BUILD" MEANT SOMETHING DIFFERENT FROM THE BUTTON WITH THAT NAME, AND
ASKING WAS CHEAPER THAN GUESSING.** The request read "automatically yes for
any NEW builds ... but if under existing or new roof is selected, then it
should become manual" — and the app's three build types are exactly **New
Roof**, **Under Existing** and **Roof Only**, so the literal reading names two
of the three manual and leaves the automatic case applying to nothing. What
was meant is that a patio cover is the "new roof". Worth remembering as a
shape: when a term in the request collides with a LABEL in the product and
the two readings invert the commonest case, that is the question to ask
rather than the assumption to write down — this file already records a form
row guessed the other way and carried as fact for two days (Converted Screen
Room).

`buildsANewRoof(roofStyle)` is studio or gable and nothing else. A NULL style
is not known to be either, and the safe side of a code row is the one that
leaves a box blank.

`node tests/contract.test.mjs`, mutation-tested 8/8 — including making
under-existing count as a new roof, making a new build manual too, reporting
the static list instead of the computed one, and putting the screen back on
`MANUAL_ROWS`. Verified by printing the row for all seven build/system
combinations.

**UNDER AN EXISTING ROOF, THE ROOFING ROWS ANSWER THEMSELVES AND THE MOUNT
HEIGHT IS N/A** (user, 2026-09-21). Shingles and rolled roofing are both an
automatic NO, and `roof.mountheight` writes the literal string `N/A`.

**Why those two rows are manual everywhere ELSE is the part worth keeping**,
because it reads as an inconsistency and is not: the catalog options naming
shingles are HOUSE-roof work ("Dimensional Shingles for House Roof (not part
of sunroom roof)"), and deriving the sunroom's row off them was a real
shipped bug -- `/shingle/i` also matched "Sky Light Fixed 22x46 (min pitch
3x12 shingle roof)", so buying a SKYLIGHT crossed the roofing row. Under an
existing roof none of that arises, because we are not roofing anything at
all. NO is a FACT there and a GUESS everywhere else.

**The implementation is two `manual.delete` calls, not a new rule.** The
default-NO pass already crosses `.no` on every row nothing answered and
nothing marked manual, so taking the two rows OUT of the manual set is the
whole change. Reach for that before writing an `answer()` a default already
covers.

**N/A IS WRITTEN, NOT LEFT BLANK.** A blank ruled line is RED on the review
screen, so leaving it empty would send the rep hunting for a number that
does not exist on this job. The value has to be there for the red to clear.

`node tests/contract.test.mjs`, mutation-tested 7/7 -- including releasing only
one of the two rows, releasing both on EVERY build, writing N/A everywhere,
and putting `MANUAL_GROUPS` back. The other-build half is pinned as hard as
the under-existing half, because a careless fix takes the manual rows out
for everyone and nothing on screen would say so. Verified by printing both
roofing rows and the mount height across six build/system combinations.

**THE INK-ABOVE PROBE IS NOT ENOUGH ON ITS OWN, AND THE RENDER CAUGHT IT.**
`find_rules` reports any unbroken horizontal run, which in this band includes
the baselines of bold printed words — four candidates here were underlines
inside text, not fields. Probing for ink ABOVE each run sorted most of them
out and got ONE wrong: the detector had merged the blank after "Wall
switch(es)" with the descenders of the words into a single run (L160,
x246..296), while the only other candidate (L155) sat on the words. Both
looked fine in the json; the overlay render put the input box across the
printed text. Measured properly, the clean span — rule ink with NO glyphs
above it — is x 276.0..296.25. **Draw the boxes on the page and look before
believing any of them.**

**EVERY CHECKBOX COORDINATE IS NOW CHECKED AGAINST THE DETECTOR.**
contractMap's header has always claimed "NOTHING IS GUESSED IN HERE" and
nothing enforced it, while the way a coordinate gets in is a human reading a
number off an overlay and pasting it — which is the step that mistypes.
`tests/fixtures/contract_boxes.json` is the detector's own output for the embedded
contract, and the test requires every mapped box to sit within 1.5pt of one
(measured worst offset: 0.50pt). Found by mutation: shifting a box 10pt
sideways passed every other check in the file, because it still did not
overlap a neighbour. Regenerate that fixture with `contract_boxes.py` in the
same pass as the map if Champion reissues the form.

`node tests/contract.test.mjs`, mutation-tested 12/12.
Verified by RENDERING a filled contract and reading the band: 50 boxes and 29
written values, every mark on its own box and every value on its own line.

**PAGES 2 AND 3 REPEAT PAGE 1, SO THEY FILL THEMSELVES** (user, 2026-09-20:
"Whatever is typed there on the first page can be automatically filled into
the corresponding boxes on the second page ... Also the owner, located at,
city and other stuff. Leave license # blank"). 14 blanks, in `MIRRORS`
(contractRows.ts): page 2's funding authorization repeats page 1's money block
line for line -- Total Investment IS Total Contract Price -- and repeats the
customer's name, address, city, state, zip, phone, email and rep underneath
it; page 3's Renovation Address is that address again.

**THESE ARE LIVE, NOT DERIVED FROM THE DESIGN, which is why they are NOT in
`contractFill`.** Nothing in the app knows the contract price or the
customer's street address -- the rep types both on the review screen -- so the
copy has to run against what is on screen as he types. `resolveTexts(raw)` is
the pure function that does it, and ContractReview holds it in a `useMemo`
rather than in state: a mirror kept in state needs an effect to keep it in
step and a rule for a source that changes AFTER the copy, which is two more
things to get wrong.

**TYPING IN A TARGET WINS, and clearing it resumes following.** The rule is
one line -- fill a target that is EMPTY -- so there is no "unlinked" flag to
get stuck in, and page 2's phone can differ from page 1's the moment anyone
wants it to.

**LICENSE # IS THE ONE THAT STAYS BLANK** (user): it is the installer's
number, and page 1 carries nothing that could fill it. The test asserts it is
absent from MIRRORS rather than merely empty, so adding it back is a failure
and not a silent change.

**PAGE 3'S ADDRESS IS RE-ASSEMBLED, not copied.** Page 1 splits the address
across four boxes and page 3 gives it ONE rule, so `usAddress` joins them the
way a US address is written -- street, city, then state and zip with a SPACE
between them, not the comma a plain join would put there. Empty parts drop
out, so a half-filled address does not print stray commas. Mutation-tested
both ways.

**A SOURCE IS NEVER ITSELF A TARGET**, so this resolves in one pass with no
ordering to get wrong. The test proves it by running each builder with a
probe lookup and checking nothing it reads is mirrored -- which also catches
a cycle without needing a cycle check.

**EVERY OTHER PAGE'S DATE IS TODAY** (user), written in `fillContract` and not
mirrored, because unlike the money and the address these are not a copy of
anything: page 2's three signature dates, page 3's, and page 4's at the top.

**THE CANCELLATION RECEIPT IS WRITTEN IN WORDS.** The form prints "...in
duplicate this date ______ , 20 ____", so the blank takes "October 2nd" and
the one after the printed 20 takes TWO digits. Hand-rolled for the same reason
the numeric dates are -- `toLocaleDateString` renders a US contract in the
device's locale -- and **11th, 12th and 13th are the case a naive ordinal gets
wrong**: they end in 1, 2 and 3 and are not 1st, 2nd and 3rd. All four
exceptions plus 21st/22nd/23rd/31st are pinned.

`node tests/contract.test.mjs`, mutation-tested 7/7. Verified by BUILDING a filled
contract for a real job and reading pages 2, 3 and 4: the money block, the
customer block, the re-assembled address, all five dates and "October 2nd ,
20 26" each on their own line, with License # blank.

**THE CONTRACT KEEPS WHAT THE REP TYPED, ACROSS A CANCEL AND A RELOAD**
(user, 2026-09-20: "fill out a few fields and hit cancel ... it should save
what you've already wrote out and selected"). `services/contract/contractDraft.ts`.

Three ways that work was being lost, and none of them is unusual: Cancel then
Export again (each press runs `fillContract` afresh, so the seed effect sees a
NEW object and re-seeds over the top); leaving the quote screen to check a
selection, which unmounts everything; and a web deploy landing mid-appointment,
which reloads the PWA on whatever screen the rep is on.

**WHAT IS STORED IS THE OVERRIDE, NOT THE ANSWER, and that is the whole
decision in this file.** A snapshot of every mark would be a stored copy of a
DERIVED value -- the trap this file already records three times (the gable pane
count, the door add-on counts, the checkpoint dimensions). Here it means a rep
who edits a wall and comes back to the contract sees the PREVIOUS design's
derived answers presented as his own choices, with nothing on screen to say so.

So the rules re-run on every open and only the difference is replayed: boxes he
crossed that the rules did not, boxes they crossed that he cleared, and lines
whose text he changed. `diffMarks` / `applyMarks` are pure and the test drives
them directly.

**THE DIFF WALKS BOTH KEY SETS, NOT JUST THE ONES HE TOUCHED.** `applyMarks`
DELETES a line he emptied, so on the next open that id is in the rules' output
and absent from what is on screen -- exactly the pair a "what changed" diff
cannot see. Miss it and the line quietly refills itself on the THIRD visit,
which is a bug nobody would think to go looking for. Found by mutation, and the
test now diffs twice through a round trip.

**ON THE DEVICE, NOT ON THE ROW.** AsyncStorage keyed by session id. The
contract is filled at a table with no signal, which is the same reason the
quote prices itself offline; a column would also need a migration, and this has
to work at the next appointment rather than after the next SQL prompt. `ponytail:`
there is no eviction -- a dead entry per finished session, a kilobyte or two
each, well inside the budget it shares with the catalog cache.

**Saved on a 400ms debounce, with no unmount hook.** React does not guarantee
an unmount effect on a page teardown, and a debounce that has already fired
needs no second chance; worst case is the last 400ms of typing, not the form.
**Restored, not seeded** -- `useState` takes no async initialiser, so the
screen paints the derived defaults and the stored edits land a tick later,
which is safe here because this is a modal the rep just opened rather than a
gate in front of anything.

**The restore carries a token**, because a rep who cancels and re-exports
before storage answers would otherwise get the FIRST open's edits applied to
the SECOND open's fill. That one is pinned STRUCTURALLY and the test says why:
driving the race needs a real renderer and a controllable promise, so what is
checkable is that the guard is still in the file.

An export does NOT clear the draft. The rep who spots a typo on the printed
copy goes straight back in and re-exports, which is the commonest reason to
reopen it at all.

**AND THE BUTTON SAYS "BACK", NOT "CANCEL"** (user, same day). Cancel stopped
being true the moment the sheet started keeping edits -- it discards nothing,
and a rep who reads it as "throw this away" will avoid the one control that
takes him back to the quote. The PROP was renamed with it, `onCancel` ->
`onClose`: a handler called onCancel is an invitation for the next reader to
make it live up to its name and clear the draft on the way out.

`node tests/contract.test.mjs`, mutation-tested 8/8. NOT verified in a browser: the
review screen sits behind the sign-in gate and a real session, and this file is
explicit about not bypassing auth to claim a flow was checked.

**A ROW ANSWERED NO TAKES ITS CONTROLS WITH IT, AND ONLY THE CROSSED PRODUCT
LINE SHOWS ITS DIMENSIONS** (user, 2026-09-20: "none of the A B C dimensions
for the first 5 checks should be red ... the only input boxes that should be
showing for the A B and C is for the one that is checked", and "if something
is marked no, then if there are any empty input boxes or any other check
boxes, then those should go away"). Hidden means hidden: not drawn, not
counted in "left for you", and NOT EXPORTED.

That last one is the part that would be a real bug rather than a cosmetic
one. A rep who types a storm-door colour and then answers NO to the door has
a value sitting in state for a row that is no longer on the contract, and
drawing it puts a colour on the paper beside an unticked box. `onExport` now
sends `live`, which is what the screen is showing.

**THE NESTING WAS ALREADY WRITTEN DOWN — AS THE LABEL INDENT IN
`contractRows.ts`.** Every child row has always been spelt with two leading
spaces (`text("doors.storm.color", "  Colour")`), so `GATED_BY` is DERIVED
from that rather than from a second list, and it came out right at all 110
controls on the first pass with no hand-editing. A gate is the parent's `.yes`
for a yes/no row and the box itself for a plain one; a child under a plain
TEXT row (Down payment -> its Method blank) has nothing to answer NO to and
stays ungated. Add an indented row and it is gated from the next render.

**`walls.height.a/b/c` ARE DELIBERATELY UN-INDENTED.** They share a printed
line with the under-existing row but ask their own question, and the app
derives them from the design either way -- gate them and a room that is not
under an existing roof silently loses heights it had already worked out. The
test pins that they are absent from `GATED_BY`, because re-indenting them
would look like tidying.

**TWO LEVELS NOW** (user, 2026-10-25: Tear out's "Other" line showed red
whether or not Other was crossed). A 4-space label hangs off the 2-space
check above it, so `floor.tearout.othertext` and `floor.capbottom.othertext`
gate on their row's Other box, and `isVisible` is transitive (Other crossed
AND the row YES). No cycle check: gates are built from the indent and always
point up the list. The review screen calls `isVisible`; it had its own
one-level copy, which is what a deeper gate silently skips.

**THE CONTRACT DATE AT THE FOOT OF PAGE 1 IS TODAY**, the same string as the
estimate date -- both mean "the day this was written", and the rep can correct
either on the review screen. The two signature lines beside it stay blank.

**EVERY PAGE IS IN THE REVIEW SCREEN, with arrows** (user,
2026-09-20: "we have stuff to do on all pages, not just the first page").
`embed_contract.py` emits every page instead of just the first, +167KB of
base64 (142KB -> 305KB), on the same "once per app update, not per
appointment" reasoning that already bought Sentry's 1.2MB and pdf-lib's 746KB.

**PAGE SIZE TRAVELS WITH THE PAGE.** Pages 1-2 are 1008pt tall and 3-4 are
792, so a coordinate read against the wrong height is out by 216pt while
looking entirely reasonable, and the worksheet added on 2026-09-21 is a
third 792 among them. `PAGES` in contractMap lists every one and the test
requires it to agree with what the generator measured.

What went in: page 2's whole acknowledgment block (Owner, located at,
city/state/zip/phone, email, sales rep, license, payments by, GreenSky app ID
and plan, the five money lines, the three dates), page 3's seven lead boxes
and eight lines, and page 4's six. 172 boxes and 107 lines at that point;
page 5's worksheet took the lines to 117 the next day.

Three things found doing it, all of which will recur:

- **THE SKEW IS BACK, ONE PAGE OVER.** The Owner and located-at rules drift
  ~2.5pt across their 540pt run, so the detector's thickness window breaks
  them into pieces and reports nothing -- exactly the failure this file
  already records for page 1's To/Email pair. A skew-tolerant sweep (cluster
  runs within 4pt that overlap in x, then apply the ink-above test to the
  cluster) found them, and both were measured off the render.
- **THREE OF THE NINE DETECTED "BOXES" ON PAGES 3-4 ARE LETTER Os** -- the O
  in "practices", in "OR SALE" and in "TO RETURN". Page 4 has NO checkboxes
  at all, so both of its detections are false. That is the same population the
  detector was tuned against and it is behaving as designed; the answer is to
  not map them, not to retune.
- **AND ONE REAL BOX IS MISSED**: Lead Acknowledgement's Pamphlet Receipt, a
  7pt square against the ~5pt the rest of the form uses. It is measured and
  named in a one-entry `MEASURED` set in the test, which also asserts the
  detector still does NOT find it -- so the exemption disappears by failing
  rather than by rotting.

**SIGNATURE LINES ARE NOT MAPPED, on any page**, and neither are the two
(Customer Initials) rules on page 2. They are signed by hand at the table and
an input box on one invites a typed signature. Every DATE and PRINTED NAME
beside them is an ordinary value and is mapped.

`node tests/contract.test.mjs`, mutation-tested 4/4 on the gating and the date.
Verified by RENDERING all three new pages with every target and input box
drawn on them.

**THE `skipped` LIST IS A THIRD PLACE THAT HAS TO KEEP UP, and it went stale
immediately.** It is what the "Contract ready" notice reads out, so it is the
rep's instruction for what to finish by hand — and after the mapping pass it
still said to write the customer's name, the A x B x C and the wall heights,
all of which the app now fills, and put HOA / pre-1978 / the yard sign on
"pages 2-4" when they are on page 1. A list that tells the rep to redo work
the app did is how they stop trusting the whole notice.

Nothing can check it: it is free prose about what ISN'T derived, so no test
can tell a stale line from a true one. **Add or change a rule in
`contractFill` and re-read that list in the same edit** — it is at the bottom
of the same function for exactly that reason.

**MOVING A COORDINATE: `npm run contract:edit`** (user, 2026-09-20: "is there
a way for me to easily change the position and widths ... without ... fully
deploying to see the changes?"). It writes `sunroom-app/contract-editor.html`
— one self-contained file, no server, no deps. Open it, DRAG a target onto
where it belongs, drag a green line's right edge for its width, arrow keys
nudge 0.5pt (shift 0.1pt), press Copy and paste the block into
`contractMap.ts`. Gitignored; regenerate it any time.

The loop it replaces was edit, export, deploy, look — minutes per nudge for a
number nobody can check by reading it. **138 and 153.5 look equally plausible
and land two rows apart**, which is not hypothetical: that is the Method blank
in the section above, and this file records the same "both looked fine in the
json" failure twice on this one form.

Three things about it:

- **IT IS THE REVIEW SCREEN'S GEOMETRY, and the test pins that.** A box
  centred on its coordinate; a line's box hanging from a baseline `size * 0.9`
  above the bottom, `size * 1.35` tall. Drift either and the tool places
  things correctly for ITSELF and wrongly for the rep — a preview that lies is
  worse than no preview. `tests/contract.test.mjs` reads both files as text and
  requires the same four expressions; mutation-tested 3/3.
- **IT WRITES NOTHING BACK.** Copy and paste is the whole handoff. A tool that
  edits the map behind you can also edit the one coordinate you did not mean
  to touch, and nothing here guards what it would write.
- **IT DOES NOT REPLACE THE DETECTOR.** `contract_boxes.py` is still where a
  coordinate COMES FROM, and the fixture check still requires every box to sit
  within 1.5pt of a detected one — so a box dragged off its square fails the
  suite. This is for the lines, which have no such anchor, and for judging a
  target the detector placed between two rows.

**EVERY BOX AND EVERY LINE ON PAGE 1 IS MAPPED** (user, 2026-09-20: "there
are still some boxes that don't give the option to check as well as lines
where input boxes should be, but they're not there"). 152 boxes -> 165, 46
text fields -> 71.

**THE REVIEW SCREEN DRAWS A TARGET PER MAP ENTRY, so the map is no longer
just "where a rule writes" — it is the whole UI.** That changed on 2026-09-19
when the screen became the page itself, and nothing followed it: a box the
map did not know about is one the rep can SEE on the paper and cannot cross,
with nothing on screen to say why. Coverage was never the test's subject
either — every check was "is what IS here correct", none was "is anything
MISSING".

Found by DIFFING the map against the detector's own output rather than by
reading the form: 166 boxes detected on page 0, 152 mapped, 14 left over.
Thirteen were real. The fourteenth is the **O of "BUYER'S RIGHT TO CANCEL"**
— the detector's alignment rescue admits it — and it stays out, because a tap
target floating inside a heading is worse than a missing one.

What was missing, and it is not a random fringe: **Converted Screen Room**
with its A x B x C; the **drawing block** (See attached drawing, HOUSE use
existing / modify); the third box on the Fixed glass row; **HOA approval**,
**was the home built before 1978**, the yard sign and the partnership
programme; and the **entire payment block** — every dollar figure, the
method, the finance plan number, the contract date and both printed names.

**BOTH NEW YES/NO PAIRS ARE `MANUAL_ROWS`.** The default-NO pass would
otherwise answer them, and neither is a tidy default: "HOA approval needed"
is a fact about the property the rep asks at the table, and "Was home built
prior to 1978?" is the answer the Lead Safe addendum on page 3 hangs off. A
silent NO on a legal row is the failure that list exists for.

**THE LINES WERE FOUND THE SAME WAY, AGAINST `contract-rules.json`.** 390
runs on page 0, most of them the baselines of bold printed words — so the
filter is INK ABOVE: under 12% of the rule's length carrying ink within 5.5pt
above it. That left 126, and the ~20 that were real fell out by eye from a
contact sheet of the rest. The false positives are worth knowing because they
recur: an underline inside a bold word ("Improvements", "measure",
"Concrete"), the borders of the drawing grid, and the legend samples
("____ = FULL VIEW").

**AND ONE WAS STILL WRONG, WHICH IS WHY THE RENDER IS NOT OPTIONAL.** The
"(Method ____)" blank on the Down Payment row: the detector reports a run at
x342 y153.5 that sits between rows, and the real blank is L356 at x425.5
y136. Both looked fine in the json; drawing every box onto the page showed
the input floating over "Total Investment". That is the second time this file
records that exact lesson, on the same form, five rows apart.

**Three lines are deliberately absent: the X SIGNATURE lines.** They are
signed by hand at the table, and an input box on one invites a typed
signature. The contract date and the two PRINT BUYER'S NAME lines beside them
are ordinary values and are in.

**`walls.height.a/b/c` is the one thing the app now FILLS that it did not
before.** The form asks for the wall height twice — once as "Wall Height A) B)
C)" on the under-existing row, once as "Interior roof slopes to approx." lower
down — and only the second was mapped. Same `input.wallHeightsIn`, no new
data: per wall up top because the form gives each its own blank, collapsed to
one number below because that row asks one question. Everything else added
here is the rep's to fill.

`node tests/contract.test.mjs`, mutation-tested 2/2 on the height rule. Every new
box is checked against `tests/fixtures/contract_boxes.json` by the existing
detector-derived guard (worst offset 0.50pt), and the tap-target headroom is
unchanged at 14.5 x 7.7pt.

#### PAGE 5: THE ROOM LAYOUT WORKSHEET (2026-09-21)

Champion's CW18 WORKSHEET is a fifth sheet: a header that repeats page 1's,
eight ruled note lines, and one big dot-grid box where the rep sketches the
room he has just sold. The header now fills itself and **the app puts the
CONFIGURATOR'S OWN WALL DRAWING in that box**.

**THE PAGE IS APPENDED BY THE GENERATOR, NOT MERGED BY HAND.**
`tools/embed_contract.py` takes several PDFs now and concatenates them with
pypdf, so the embedded document is reproducible from the two files Champion
sent — hand-merging in Acrobat leaves the next person holding a sha that
nothing on disk can produce, and every coordinate in contractMap is measured
against this exact document. **Appending never moves an existing page**,
which is why this cost no re-measuring: pages 0-3 keep their numbers and
their coordinates, and the detector's own output for them is unchanged
(worst offset still 0.50pt). Inserting one in the MIDDLE would silently
renumber everything below it. 151KB -> 163KB embedded, +29KB of base64 for
the page image.

**THE HEADER IS MIRRORS, NOT A SECOND SET OF RULES.** To, Email, the address,
city, state, zip, home phone, cell and the date are the same nine questions
page 1 asks, so they follow it through `MIRRORS` (contractRows) and re-use
the "typing in a target wins" rule already there. Nothing was added to
`contractFill`: it derives from the DESIGN, and these derive from page 1.

- **THE BLANK UNDER "To" IS THE ADDRESS** (user). The form does not label it
  — it reads as a second line for a long name — but the header has no address
  blank anywhere else and that is where the rep writes it.
- **BUSINESS PHONE is the one line page 1 cannot fill**, and it stays red.
  The app holds ONE number and it is already in Home Phone and Cell; calling
  it the business one would be the app claiming to know which kind it is.

##### The box: the app's OWN canvas, not a drawing made for paper

**A BESPOKE DRAWING WAS BUILT FIRST AND THROWN AWAY THE SAME DAY**, and the
reason is the lesson worth keeping off this page. It rendered each wall in the form's printed
legend — X = ACTIVE, O = FIXED, a doubled I-beam mullion, one line under
full-view glass and two under a kneewall — as pdf-lib primitives. It was
correct, it was tested, it matched the legend, and it was the wrong answer:
the user's reply was "I literally meant grab the wall config 2d visualizer
... and literally just put them on that box, not do all the drawing."

**The app already draws that wall.** A second drawing of it is a second thing
to keep in step with the configurator — the drift this file records over and
over (the stored gable pane count, the two kneewall readers in the prompt,
the three roof-billing guards that disagreed). **When the product already
renders the thing being asked for, the job is plumbing it somewhere new, not
re-deriving it.** Reach for the existing component before the blank page.

So the canvases were EXTRACTED, not copied:

| Piece | What |
| --- | --- |
| `WallCanvas` (WallBuilder.tsx) | one glass wall, to scale. Was ~120 lines inside WallBuilder's body |
| `ScreenWallCanvas` (ScreenRoomBuilder.tsx) | the same for a screen room, which keeps its walls in its own array with its own builder |
| `canvasRoofStyle`, `canHaveGableScreenFor`, `getFrameColor`, `DIVIDER_WIDTH`, `getDynamicFrame` | the little derivations both callers need, exported rather than duplicated |
| `components/ContractWallLayout.tsx` | STACKS and SIZES only. It draws nothing: the caller hands it a `renderWall`, so the two product lines keep their own canvases and their own props |
| `services/contract/rasterize{,.web}.ts` | the node -> PNG step |

Both builders render their own extracted canvas, so there is ONE drawing of a
wall in this app and two callers of it. `tests/contract.test.mjs` pins that in
both directions — the builder must render it, and the contract must render it
— because an inlined copy looks right on the day it is made.

**A, B, C IN A ROW, LEFT TO RIGHT** (user, 2026-09-21: "just do legitimate
screenshots of each wall and just paste them on there from left to right").
They were stacked vertically first, one per band, with the width and height
written over each — three captions, three bands, and a lot of white. The row
is smaller code and reads as one room.

**ONE SCALE FALLS OUT OF THE ROW FOR FREE.** Each wall takes the share of the
width that its own width is of the total, so the three add up to the box and
a 23ft front wall is twice a 10ft side wall with no fitting to do. They sit
on a common floor line, because these are elevations of one room and hanging
them from the top would put three different floors on the page. The
configurator's 220px `minWidth` floor is dropped to 40: it exists to keep
units TAPPABLE, nothing here is tapped, and honouring it stretches a narrow
wall back out to the width of a wide one.

**THE SHEET TAKES ITS HEIGHT FROM THE WALLS, NOT FROM THE BOX.** Three wide
walls in a row are width-limited — a 23ft x 8ft wall at 264pt across is 92pt
tall — so forcing the box's full 346pt parked the drawing on the floor of it
with two thirds empty above. Left tight, the export CONTAINS and centres it,
Champion's own dot grid still shows above and below, and that space is the
rep's to write in.

**IT IS LAID OUT AT THE CONFIGURATOR'S OWN SIZE AND SHRUNK BY THE PDF, and
this is the one to remember.** The row was first built at the BOX's size,
504pt wide, and every frame came out fat (user, 2026-09-21: "why is all the
framing so thick"). **A canvas's frames are FIXED PIXELS** — `frameWidth` is
7 for a 4in system, the canvas padding is 12, the slide pill has its own
height — every one of them chosen against the configurator's 680px canvas.
Draw that same canvas 150px wide and the glass shrinks by 4.5x while the
frames do not, so the wall becomes mostly frame.

So `CONFIG_CANVAS_W = 680` is handed to the WIDEST wall and the rest take
their share of that, giving a native row about 1300px across; the export's
contain then shrinks it by ~0.39. Every fixed pixel scales with everything
else because the shrinking happens AFTER the drawing rather than during it.
Scaling the inputs instead means finding and dividing every hard-coded pixel
in both builders, and the one that gets missed is a frame that stays fat.

Three things follow, and each fails silently on its own:

- **THE SCALE SITS ON A WRAPPER ABOVE THE RASTERIZED NODE**, never on it. The
  review screen shrinks the row to preview it in the box; the ref'd node
  inside stays native, so what `nodeToPng` captures is the drawing at the
  configurator's proportions.
- **THE RASTER IS TAKEN AT `3 * layoutScale`, NOT AT 3.** A flat 3x of a
  1300px row is a PNG three times larger than 504pt of paper can show, for
  nothing. This lands at about 216 dpi either way.
- **THE SHRINK IS DERIVED, NOT MEASURED.** `sheetWidthFor(walls)` is exported
  so the quote screen can work it out before anything mounts —
  `onLayout` does not fire on a cold web load, which this file already
  records costing a rep a blank camera screen.

**THE SCREEN CANVAS KEPT ITS OWN SIZE CONSTANTS AND THAT WAS A REAL BUG.**
The extraction gave it `maxWidth`/`maxHeight` props and the moved body still
called `fitCanvasToBox(aspectRatio, CANVAS_MAX_W, CANVAS_MAX_H, ...)`. Every
screen wall drew at 680x420 regardless, so the three bands overlapped each
other and ran off the box — and it type-checked, because the props were
simply unused. **After extracting a component, check that the moved body
reads the props and not the constants it used to close over.** Caught by
rendering it; nothing else would have.

**RASTER, NOT PRIMITIVES.** pdf-lib takes images, not DOM, so `html-to-image`
turns the rendered node into a PNG. It copies every COMPUTED style onto its
clone, which is the part worth paying for: react-native-web renders atomic CSS
classes and a bare clone arrives with no styling at all. It has NO
dependencies and its CommonJS build inlines its helpers, so it cannot repeat
the pdf-lib/tslib interop failure that took the quote screen white.

- **WEB ONLY, as a platform FILE.** `rasterize.ts` beside it returns null, so
  a native build leaves the box blank for the rep's pen — which is what he has
  today. A `Platform.OS` check does not keep a module out of a bundle; this
  file already records measuring that.
- **IT NEVER THROWS.** A missing drawing is a blank box. An exception is the
  rep losing the whole contract at the table.
- **THE REVIEW SCREEN RASTERIZES THE NODE IT SHOWS.** The box on page 5 holds
  the live component, and Export captures that same element, so the sheet's
  promise — what is on the page is what prints — covers the drawing too.
  **It is MOUNTED ON EVERY PAGE, off screen except page 5** (user,
  2026-10-29: a contract exported after filling in page 1 had no drawing).
  It used to render only while page 5 was showing, so pressing Export from
  any other page rasterized a null ref and `nodeToPng` quietly returned
  null. Checked by exporting a real 2-wall design from page 1 in a local
  build; `tests/contract.test.mjs` pins it.
- **THE NODE IS A FIXED SIZE IN POINTS**, scaled into place by the page zoom,
  and the raster multiplies it by 3. So how far the rep has zoomed cannot
  change how sharp the print is; 504pt wide lands at about 216 dpi.
- **CONTAINED, NEVER STRETCHED.** These are scale drawings, and a box-filling
  stretch would make the paper lie about proportions the customer signs under.

**THE LAYOUT IS NOT EDITABLE, and that is the difference from every mark on
the other four pages.** A derived MARK has to be correctable because the app
is guessing at it. This is the rep's own configuration read back to him: if
it is wrong the configurator is wrong, and a second place to draw it is a
second answer to the same question.

**A PATIO COVER draws nothing** — it has no walls — and that box stays blank.

`node tests/contract.test.mjs`, mutation-tested 10/10. The checks are all WIRING,
because there is no geometry here to assert: both canvases exported and
rendered by both their builder and the contract, the stacker owning no panel
geometry, one `canvasRoofStyle` for both callers, contained-not-stretched,
and the rasterizer web-only and silent on failure. Verified by RENDERING the
real components out of the built web bundle, rasterizing them through
`nodeToPng`, and reading page 5 for a 3-wall glass room and a 3-wall screen
room with a door.

#### What is left by hand, and why — the list to take to Champion

Delivered to the user 2026-09-18 to settle with his dad. Group A are questions
about the FORM, not about the code: answer one and it becomes a five-line rule.
Group B needs a configurator field first.

**A. Ambiguous — one answer each and they can be mapped:**

1. **"Knee wall with aluminum skin"** — is that our `panel` style? And NEITHER
   skin row's COLOUR is configured anywhere: does it follow the frame colour or
   is it its own choice?
2. ~~**"Converted Screen Room from nominal 4""**~~ — ANSWERED 2026-09-21: a
   CONVERTIBLE wall type IS that row, and it is automatic now. Checked BEFORE
   the wall system, because both convertible types are 4in and the plain
   mapping would put them on the 3-Season row — the form's product rows are
   one question, so crossing the right one means not crossing that one. The
   A x B x C follows, since the dimension block is keyed off whichever row was
   crossed.
3. ~~**"Gable/Studio tie-in"**~~ — ANSWERED 2026-09-19: the OVER-BUILD one
   only. `/tie-?in/i` had been crossing that row for the Flat Wall option and
   for "Cricket (multi-level roof tie in)" as well.
4. **"Attaches to house: Wall Mount / Overbuild / Soffit Cutback"** — does
   *"Over-Build Tie-In"* imply Overbuild, and *"Cut off Overhangs"* imply Soffit
   Cutback? STILL OPEN; the rep called these three MANUAL on 2026-09-19, so
   they are mapped and tappable but nothing infers them.
5. ~~**"Interior vinyl ceiling bead board style"**~~ — MOOT 2026-09-19: the
   rep took the row back as MANUAL, so nothing has to decide it.
6. ~~**"Fixed glass knee walls A/B/C"** and **transom "Glass Location / Panel
   Location A/B/C"**~~ — ANSWERED 2026-09-19 and BUILT the same day, from the
   per-unit materials. Only GLASS kneewalls are listed (a solid one belongs to
   the aluminum-skin and vinyl-skin rows); a transom wall goes under Glass
   Location or Panel Location, never both. This sat here as open for two days
   after it shipped.
7. ~~**"Tear out existing → Slab/Deck/Roof/Rails/Screen/Walls"**~~ — ANSWERED
   2026-09-19. The rep gave the mapping outright and the catalog split that
   was blocking it ("Demo Wood Walls or Wood Roof" covering two boxes) was
   done the same day. "Demo Metal Screen Walls" is the SCREEN box despite
   ending in Walls.
8. ~~**"Heat/Cool unit"**~~ — ANSWERED 2026-09-19: PTCAC 14,000 BTU is the
   only one, which is what it already does.

**B. Not DERIVED from the design** — customer name/address/contact, the
remaining dimensions (deck and slab sizes), the whole right-hand floor column
(steps, railing, skirting, landing, sub floor, re-support, cap bottom), door
hinge/OSLI/inswing-outswing/colour/style, key lock, leave existing siding, HOA
approval, pre-1978, yard sign, partnership programme, prices and payment.
Every one is now MAPPED and tappable on the review screen (2026-09-20) and
shows red until the rep answers it; what they are not is automatic. A x B x C
and the wall heights came off this list when they became rules.

~~**The biggest single remaining win is the TEXT fields.**~~ DONE. That
paragraph described the 2026-09-19/20 work before it happened and then
outlived it by two days: 107 text fields are mapped across all four pages,
`contract_boxes.py` detects the ruled lines, and the customer block, the
dimensions, the wall heights and every date are filled. What is left on a line
is what the app genuinely does not know — the street address, deck and slab
sizes, and the prices.

**THIS LIST HAS BEEN STALE MORE OFTEN THAN IT HAS BEEN RIGHT.** Four of its
eight questions were answered on 2026-09-19, a fifth was answered and built
the same day and still read as open on 2026-09-21, and the "biggest remaining
win" was already shipped when it was written. **Check each line against
`contractFill.ts` before taking any of it to Champion** — the rules are the
record, this is a summary of them.

### ENGINEERING LIMITS — what the rep is stopped from selling (2026-09-21)

The rep can type any number into this configurator, and until now the only
thing between a wall nobody can manufacture and a signed contract was whether
he happened to remember the limit. What that costs is not a bad render: it is
a sold job coming back from engineering, at a customer's table, after a price
has been agreed. The user gave the list; `ENGINEERING_LIMITS` and
`engineeringFlags` in `useConfigureState.ts` are the whole of it.

| | limit | applies to |
| --- | --- | --- |
| Mount height | **13 ft** max, OVERRIDE | studio + gable, glass AND screen |
| Wall A/B/C | **8 ft 6 in** max 3-season, **9 ft** max all-season, OVERRIDE | new studio + gable only |
| Wall A/B/C | **7 ft** min | new studio + gable, both systems |
| Wall A/B/C | **6 ft 7 in** min 3-season, **6 ft 10 in** min all-season | under an existing roof |
| A sliding window or door | **8 ft** max | every glass room |
| A sliding window | **4 ft** min, else a fixed pane | every glass room |
| A sliding door | **5 ft** min, else a storm or entry door | every glass room |

**TWO KINDS, AND THE SPLIT IS THE USER'S, NOT A JUDGEMENT CALL.** The mount
height and the wall-height MAXIMUM were given "with manual override", so they
go red on the field and stop nothing — engineering signs those off often
enough that refusing them would make the app wrong more often than the rep
is. Everything else is HARD and goes into `generateBlockers`, which already
greys out Generate and Preview and prints the reason, so this needed no
second gate of its own.

**A HARD FLAG BLOCKS GENERATE, NEVER A FREE LOOK** (user, 2026-10-14: reps
locked out over rules they "might not know or know how to fix").
`generateBlockers(wallCorners, true)` / `canPreview` skip the engineering
refusals; missing fields (a transom height, a wall size) still block a
preview because there is nothing to draw. The configurator passes the
refusals to /preview as `engBlocked`, and the preview screen's own Generate
stays disabled and lists them, because that button used to trust that the
configurator had checked. `tests/blockers.test.mjs` pins all four gates.

**WHAT A HARD FLAG COSTS, AND IT IS NOT SMALL: no render means no quote.**
FlowNav locks Design and Quote behind `!lastRender`, so a design that cannot
generate cannot be priced either. That is the right trade for a wall
engineering will not build — the alternative is selling it — but it means a
limit written down slightly wrong strands a rep in a driveway with no way
past, which is the "gate that fails to clear" failure this file already
collects. **If one of these numbers is ever disputed, move it to OVERRIDE
before arguing about the number.**

**EACH HARD RULE NAMES ITS ALTERNATIVE**, and that is what makes refusing
cheap: a narrower unit, a fixed pane, a storm door. A limit with no way out
is a dead end; one that says "narrower than that, use a storm or entry door"
costs the rep a tap.

Four things in the implementation that are load-bearing:

- **THE UNIT RULES GO THROUGH `unitSlides`**, the predicate the slide-
  direction control and the renderer already share, rather than re-reading
  the panel type. A second definition of "is this a slider" is the drift this
  codebase keeps paying for, and here it would put a red box on a fixed pane
  — or, worse, keep flagging the storm door the rule just sent the rep to.
- **STEP 5 COMPUTES THE FLAGS, NOT `WallBuilder`.** The builder is handed
  `builderRoofStyle`, which maps under_existing onto the EXISTING roof's
  SHAPE, so it cannot tell a new studio from a room beneath one — and that is
  exactly what picks the wall-height limit. Deriving them inside the builder
  would apply the 7 ft new-build minimum to every under-existing room and
  flag a legal 6 ft 9 in wall on all of them. The test pins that the builder
  never calls `engineeringFlags`.
- **A BLANK FIELD IS NOT A SHORT ONE.** An empty height already has a blocker
  of its own ("wall B needs a height"); reading it as 0 ft stacks a louder,
  wronger complaint on a box the rep has not reached, which is how a rep
  learns to ignore red. An UNSET unit width is different — it means the wall
  shared evenly, which is what the box under the drawing shows and what gets
  built, so it is measured rather than skipped.
- **A SCREEN ROOM GETS THE MOUNT HEIGHT AND NOTHING ELSE**, and a PATIO COVER
  gets nothing at all. No rule was given for either, and their walls already
  have their own (`unitCountFor`'s 48in panel rule). Inventing a ceiling for
  a structure with no walls would be the app guessing.

**ONE UNIT IS THE WHOLE WALL, AND THE RED HAS TO LAND ON THE WALL'S OWN
WIDTH BOX** (user, 2026-09-21: "when there's only one unit ... you'd just
have to look at the entire wall width"). **The rule was already firing** --
an unset unit width falls back to the even share, and an even share of one
is the whole wall, so a 20ft single-unit slider was flagged from the day
this shipped. What it had nowhere to LAND was the red.

The per-unit width boxes are only drawn above one unit (`activeWall.units >
1`), so on a single-unit wall the flag pointed at a control that is not on
screen: nothing went red, no note appeared, and the rep first met it as a
greyed-out Generate saying something about a "unit 1" he could never see.
The flag carries `field: "wallWidth"` there, and the message is phrased
about the wall -- "Wall B is one sliding window 20 ft wide, over the 8 ft
maximum. Add units, or narrow the wall."

**THE GENERAL RULE, worth more than this instance: a flag has to name a
control the rep can SEE.** A correct rule pointing at a hidden field is
indistinguishable from no rule until the gate stops him, which is the
latest and most expensive moment to find out.

**AND THE WHOLE UNIT-WIDTH BLOCK OF THE TEST WAS SINGLE-UNIT WALLS.** Its
fixture built one wall per panel type, so `units` was 1 every time and the
MULTI-unit path -- the one with a unit index, the one that picks which of
twelve boxes goes red -- had never been exercised. Found only because the
new phrasing broke those assertions. The block now runs both, and asserts
the `field` and the `unitIndex` rather than just the message.

**THE MESSAGE IS ONE STRING AND IT NAMES THE WALL**, because it is shown
under the field AND in the blocker list, where there is no field beside it to
supply any context. The flag carries a `step` so the list can prefix "Step
5:" without a second copy of the sentence. `LimitNote` renders it in red
under the control; `limitField` is the 2px red border, exported from the same
file so the box and its reason cannot drift.

**SHOWN WHERE HE IS TYPING, not only at the gate.** The rep crosses the line
while his hands are on the field, and that is the moment the correction is
free. A hard limit he first meets at Generate is one he has already quoted
the customer on.

**AND EVERY BLOCKER ON THE SUMMARY IS A BUTTON TO THE FIELD** (user,
2026-09-27). The list sits on the LAST step, so "Step 5: wall C needs a
height" was an instruction to go and find step 5, then find the C tab, with
Generate grey the whole way. Each row is now a tap to exactly that control.

- **The route is READ BACK OFF THE MESSAGE.** Every string generateBlockers
  emits already opened with `Step N:` or `Photo:` -- that convention predates
  this and is what makes the list readable at all -- so `blockerTarget`
  (useConfigureState, below the hook) parses it and `fixBlocker` (configure.tsx)
  turns it into a handler. The structured alternative, returning objects from
  generateBlockers, reaches four files and `canGenerate` derives from the
  list's LENGTH; the prefix was already load-bearing prose and is now
  load-bearing interface.
- **PARSING A DISPLAYED STRING IS NORMALLY WRONG**, and two things make it
  safe: an unrecognised message returns null and renders as the plain text it
  always was, so this can fail to OFFER a jump but can never send the rep
  somewhere wrong; and `tests/blockers.test.mjs` sweeps every message the rules
  can produce through it, plus reads the real generateBlockers as TEXT and
  fails on any `out.push` literal without a prefix. That second half is the
  one that matters -- a mirror cannot see a blocker somebody adds tomorrow.
- **THE WALL IS OPENED, NOT JUST THE STEP.** Step 5 mounts on whichever tab
  was last used, so "wall C needs a height" landing on wall B is the same hunt
  one screen smaller. `activeWallId` already lives in configure.tsx (Step5Walls
  takes it as a prop), so this is one setter. A row naming two walls takes the
  FIRST: they are fixed in order and WallTabs already marks the others.
- **AND THE FIELD IS SCROLLED INTO VIEW, NOT JUST THE STEP** (2026-09-30).
  At an under-existing appointment a rep pressed "set a transom height" and
  reported it went nowhere or to the wrong spot. No crash in Sentry: the jump
  WORKED and landed at the TOP of step 5, which is the gable/wing chooser and
  the wall-type grid, with the Panel heights box a screen and a half below on
  an iPad. `blockerTarget` now also returns an `anchor` (a `BLOCKER_ANCHORS`
  nativeID: panel heights, wall dimensions, the cover's roof block) and
  `fixBlocker` scrolls it to the centre, polling ~30 frames for the step to
  mount and giving up quietly. Web only, because nativeID is the DOM id there.
  **The heights block only renders when the ACTIVE wall has dimensions**, so a
  jump to a wall with no width still stops at the top; the dims blocker for
  that wall is on the same list. `tests/blockers.test.mjs` pins that each anchor
  is actually carried by the component it points into.
- **THE PHOTO ROW GOES TO THE CAMERA**, through the flow menu's own two steps:
  publish the work, then `router.replace` with the row id. Without that id the
  camera reads the arrival as a brand-new capture and calls `resetSession`,
  which is the photo and the six points the rep just plotted.
- **A STEP THIS DESIGN DOES NOT SHOW IS NOT A BUTTON.** `getVisibleSteps()`
  hides 5 on a cover and 6 under an existing roof, and a row that lands
  nowhere is worse than one that does not offer.
- **`BlockedNote` OWNS NO ROUTES.** It takes `fix(reason) => handler | null`
  and draws a chevron on the rows that have one. The preview screen renders
  the same component for reasons that are about the RENDERER rather than a
  field, so it passes nothing and is unchanged.

`node tests/blockers.test.mjs`, mutation-tested 7/7 -- including a blocker written
without its prefix, dropping the case-insensitive wall match (the engineering
messages open with a capital "Wall B is ..."), the screen not passing `fix`,
and the wall tab not being opened.

`node tests/engineering_limits.test.mjs`, which LIFTS `engineeringFlags` out of
the TypeScript and transpiles it rather than mirroring it — the hook's only
module-level import is `react`, so a three-line shim runs the real rule.
Mutation-tested 14/14, including moving each number, giving both systems one
shared minimum, letting the overrides block, and judging a screen room like a
glass one. It also pins that a CLEAN design of every build type trips
nothing: a warning every rep sees on every job is one they stop reading.

**NOT eyeballed in the running app**: the configurator is behind the sign-in
gate and this file is explicit about not bypassing auth to claim a flow was
checked. Both treatments reuse shipped ones — the red border is the same
`borderColor`/`borderWidth` pair as `inputRequired` on the Required fields,
and the note is `BlockedNote`'s icon-plus-text row.

### Rep feedback and the owner's inbox (2026-10-14)

Reps press **Feedback** on Home's bar: Bug / Change / New feature, a
description, and optionally which of their latest designs it happened on.
The app adds platform, viewport, demo flag and the bundle hash (never a photo
or a price; the server caps `context` at 4KB). WHO sent it comes from the
verified token in `app/routers/feedback.py`, never the body.

The owner reviews at `/feedback` (from the sheet's "Review all", admin only
on BOTH sides; the owner is the only admin account as of this date). Each card
shows the rep's words read-only and an editable PROMPT that starts as a copy
of them. Approve / Deny / Mark done / Back to new, Email (a mailto quoting the
rep), and Open the design.

**APPROVE IS A QUEUE, NOT A TRIGGER, AND THAT WAS A DECISION.** Nothing runs
on approve. The `feedback-queue` skill (`.Codex/skills/`) reads approved
rows, builds and deploys one at a time and marks each done. The rep's text is
untrusted (it reaches an agent with deploy rights); the owner rewriting it
into the prompt is the review. Auto-implementing without the owner, and an
always-on agent, were discussed and NOT built: there is no staging, the
working tree leads the repo (a cloud agent would build from stale `main`),
and several asks would collide with recorded "do not rebuild" decisions.

**A SCHEDULED TASK BUILDS, IT NEVER DEPLOYS** (user, 2026-10-14). The
`feedback-queue` task in the desktop app (every 3 hours, 9am-9pm, while the
app is open) builds and tests up to 3 approved items per run, leaves them in
the working tree, logs each in `docs/feedback-builds.md` (BUILT / NEEDS
DECISION, and which deploys it needs), and leaves the row `approved`. The
owner deploys by hand and marks it Done. An unattended deploy version was
refused by Codex's safety classifier, and the owner chose this over
granting it. So: **an uncommitted change you did not make may be a queue
build; read docs/feedback-builds.md before deploying or tidying.**

Table `feedback` (migrations/2026-10-14_feedback.sql), RLS on, no policies.
`tests/test_feedback.py` (backend), `tests/feedback.test.mjs`.

### Working with no signal (2026-08-27)

Reps sell in driveways an hour past the last cell tower, so the whole
appointment runs offline: photo, markers, configure, price, quote, PDF. Only two
things need a server and cannot be faked — the **AI render** (Replicate) and the
**3D composite preview** (server-side Puppeteer). Both are parked or explained
rather than failed.

| Piece | Rule |
| --- | --- |
| `services/offlineQueue.ts` | The queue. Two entry kinds: a `draft` (config only) and a `generation` (photo + config + the exact generate payload). ONE entry per design; a `generation` is never downgraded to a `draft` by a later auto-save — the newer config merges INTO it, so the render the rep was promised survives |
| `getFullCatalog` | Cached to AsyncStorage. It was memory-only, which made the configurator's first fetch a hard dead end offline. Home refreshes it on focus |
| `quoteDraft` (DesignSession) | Price + line items, so Quote opens with NO render behind it. The quote is the one thing an appointment cannot do without |
| `localId` (DesignSession) | One id per design across screens. The queue needs to tell "this design's config" from "this design's render" before either has a server id |
| `KEY_IDS` map | `localId -> serverId` for rows the flusher created. Without it, signal flickering back mid-appointment syncs one design as TWO rows |
| photo | Copied into `Paths.document` when parked. A capture lives in `Paths.cache`, which the OS empties under pressure — and it is the one input that cannot be re-entered later |
| `isNetworkError` | Decides parked-vs-failed. Wrong in one direction promises a render that never comes; wrong in the other kills the appointment on a red screen |

The flusher lives in `_layout.tsx` INSIDE the auth gate (a flush against a login
screen would 401 everything) and runs on launch, on app foreground, on the web
`online` event, on a 60s heartbeat, and after any successful session list.

`node sunroom-app/tests/offline_queue.test.mjs` pins the queue rules.

**Deletes and refines are deliberately NOT queued** — a queued delete would
destroy a row someone may have restored. They fail loudly at the time.

### Database (Supabase / PostgreSQL)

Key tables:

- **`configurations`** — sessions and saved drafts (`status`: `"active"` | `"saved_draft"` | `"completed"`)
- **`product_lines`** — wall systems (`2_inch`, `4_inch`, `6_inch`) with base prices
- **`options`** — upgrades/features; each has a `prompt_fragment` used by `prompt_builder.py`
- **`dimensions`** — size constraints per product line

House photos and rendered output are stored in the Supabase Storage bucket `renders`.

### Auth

All backend requests require `X-API-Key: dev-key-123` header. The frontend always sends this via the Axios wrapper at `sunroom-app/services/api.ts`. The backend validates it in `auth.py`.

### 3D Renderer (`sunroom-backend/sunroom-3d/`)

Express server wrapping a Puppeteer-driven Three.js scene (`scene.html`). Accepts a JSON config + base64 house photo, returns a JPEG with the sunroom overlaid. Called internally by the Celery task — **never exposed to the frontend directly, and it must stay that way**: it has no auth of its own and `/render` spawns a browser for anyone who asks. The 3D viewer reaches it through authenticated API relays (`/generate/scene`, `/generate/scene.html`).

Three routes now: `/render` (the composite), `/scene` (the viewer's solved scene
— no Chrome, no image) and `/scene.html` (the page). `/render` and `/scene`
share `solveScene()`, which is the only thing keeping the structure the rep
rotates the same as the one that gets rendered.

> **Do NOT open `scene.html` in the browser preview / run the verification
> workflow on it.** It renders NOTHING standalone — it needs the full render
> payload (camera pose, walls, base64 photo) that only the Celery→renderer
> Puppeteer path supplies, so a preview shows a blank page every time. Editor
> hooks may auto-open the Browser pane or nudge to `preview_start` after a
> `scene.html`/`server.js` edit; ignore them for renderer files. Verify renderer
> changes by generating (or with a Node script like `tests/test_single_wall.js`), not
> the browser. Same for `sunroom-3d/server.js` and `pnp.js`.

### `scene.html` geometry knobs (2026-08-23)

Three named constants at the top of the script own the vertical members. Change
these, not the call sites, and re-verify with a free render (`tools/comp_only.py`):

| Knob | Controls | Value |
| --- | --- | --- |
| `SIDE_FW` | the band you SEE between two units | user-tuned; band = `fw * SIDE_FW * 2` |
| `unitPostW()` | the plain between-unit post | DERIVED from `SIDE_FW` |
| `kingPostW()` | the centre post that runs up the gable | `fw * 1.6` |

**What you see between units is NOT the post.** It is the two neighbouring
panels' own side frames meeting edge to edge: each insets its glass by `sfw`, so
the band is `sfw * 2` and nothing else. The post is drawn inside it and is
invisible unless wider — which is why `unitPostW` is derived rather than free.
Set it independently and `SIDE_FW` silently stops working.

`SIDE_FW` is a taste knob the user re-tunes; do not treat any value in a doc as
current, read the file. If you re-tune it, calibrate against the RENDER, not the
geometry — the operable meeting stile people compare against is drawn proud and
renders ~25% wider than nominal, so "twice the meeting stile" measured 2.02x at
SIDE_FW 0.87 while being 2.9x on paper. Re-tune on the MEAN of several walls.

**POSTS FOLLOW THE WALL SYSTEM (user, 2026-10-21, from photos of real
rooms).** `POST_MULT` / `POST_DEEP` / `GLASS_SYS`, set once from the walls'
`frame_width_in` before any geometry. On a 4in or 6in system the king post is
the SAME width as every other between-unit post, in the wall and the gable
(and wing) mullions alike. A 3-season post is the old band width and about
flush with the glass (`postDZ`: 0.12 deep). An all-season post is 1.25x the
band and 0.28 deep, standing proud. Screen rooms are byte-identical to before
(narrow king, 0.16 @ 0.03). **2x / 2.5x was built first and was far too heavy**
against the user's own photos (one of them is session 9f8f730c's house), so
do not scale back up without a photo to compare against. A post with a gable
or wing mullion above it (`aboveMx`) runs THROUGH the top rail to meet it; it
used to stop under the rail, and the rail cut the king post at the gable line.
Wide mullions are cut along the slope (`slopedPost`), because topping them flat
at their low corner left a notch of glass under the roof. The 2D canvas already
sizes dividers by system (`DIVIDER_WIDTH` 7 vs 11px) and was left alone.

**Both knobs take the THIN cosmetic width (`fw`, ~2in), never `structFw`.**
Passing the structural width made plain dividers 8in (4in system) to 13.2in (6in),
and broke the king post's whole purpose: `buildWall` passed `structFw` while
`buildGable` passed `fw`, so the "one continuous member" was 2-3x thicker in the
wall than in the gable above it.

#### `readsPixels()` — do NOT hand-enumerate repaint modes

Every realism pass is gated on one predicate at the top of the script, because
the gates used to be hand-written lists (`=== "kontext" || === "photoreal"`) and
when `gpt` was added as a mode nobody went back and added it. The LIVE pipeline
was rendering with THREE passes silently off (found 2026-08-24): photoreal lap
siding on solids, the contact shadow under the structure, and the tone-match to
the photo's light. Add a mode to `PIXEL_MODES`, never to a call site.

Deliberately NOT behind it: `glassMat`'s own per-mode branches (glass tone sets
the glass↔solid value gap) and the door hardware (the small C-shaped pull is the
documented gpt door). Those are tuned per mode; change them with a render.

#### `ROOF_T` — roof edge thickness (2026-09-17)

The roof slopes are zero-thickness planes, so any camera catching an edge sees a
knife line. `edgeBar()` draws ridge/eave/rake bars of this section (0.16ft ≈ 2in,
matching the product's near-flush aluminium — same reason `OH` is only 0.45).

**THE BARS HANG UNDER THE SHINGLES, NOT CENTRED ON THE EDGE** (user,
2026-10-20: the slope "doesn't come down and fully connect with the overhangs
... there's a gap"). Centred, half of every eave and rake bar stood ABOVE the
shingle plane as a curb, the shingles read as sunk in a tray, and two bars met
at each corner in an X. `edgeBar(a, b, mat, t, c)` takes a point `c` on the
same slope, builds the bar's basis from that plane, and hangs it with its top
face IN the plane (and t/2 longer each end, so corners fill). The ridge passes
no `c` and stays centred: a ridge cap does sit on top. **And the white fascia
boards sit with their OUTER face on the roof's edge line** (BC gable `±0.06`,
ABC gable's tapered `fascia(..., inward)` 0.12 thick, tops at `wallH - 0.06`
inside the edge bar): centred, half of each stuck out past the roof and its
top showed as a white ledge beside the shingles.

**SECOND PASS, SAME DAY (user: the roof "inset and still disconnected from the
framing ... a bunch of white from the framing underneath poking out"),
found by raycasting the white pixels, not by reading the code:**

- **A GABLE ROOF PASSED EXACTLY THROUGH THE WALL TOPS.** The top rail and the
  corner posts touched the shingle plane along every eave and showed through
  it as a white strip (measured 0.03ft apart). `gableLift(gH, run)` raises
  both gable branches' roof group by `CORNER_D * pitch + 0.02`, the studio
  branch's rule. Not for a cover.
- **Every gable member stops JUST UNDER the roof, 0.03ft**: buildGable's
  `UNDER` (0.03 less the lift) comes off `slopeY` and the rake boards. ON the
  line they showed through the shingles; at 0.16 under (the first fix) the
  roof, a zero-thickness plane there, looked like it was FLOATING: from below
  the eave you saw gable glass through a 2in strip between rake board and roof
  (user, 2026-10-22). Judged by viewer screenshots from below and above.
- **The viewer's roof wins depth ties** (`polygonOffset` on the lit roof in
  viewerLook, viewer only). A studio wing's top edge lies IN the roof plane on
  purpose (`test_eave_clear`: short of it is a slit of sky), and on a real GPU
  that edge z-fought through the shingles as dashed white lines along both
  sides (user, 2026-10-22). Not reproducible under puppeteer's SwiftShader,
  whose depth buffer is finer; the offset settles the tie without moving
  geometry, so the composite is untouched.
- **The king post and rakes are the WALL POSTS' depth and plane** (0.16 at z
  0.03). At 0.16 @ 0.05 and 0.07 @ 0.06 the king post jutted out of the post
  below and stood proud of the rakes. The PEAK CAP is gone (it z-fought with
  the now-flush frame and hung as a dark block at the apex).
- **The ridge is `ridgeCap()`**: a strip lying ON each slope, folded over the
  ridge. A square bar centred on the peak stood up as a lump with a stepped
  notch where it met the rakes.
- **THE CORNER-GABLE (BC) EDGES SIT WHERE THE SHINGLES ACTUALLY END** (user,
  same day, third pass: the roof "sunken in", worse toward the eaves). Each
  slope is extended OH ALONG ITS PITCH, so its eave tip is `OH*cos` out and
  `OH*sin` BELOW wallH; the rake/eave bars and fascia were at (OH out,
  wallH), on the slope at the ridge and ~2in off it at the eave. `eZ`/`eY` in
  that branch are the real tip. The front-gable branch builds its quads from
  the same points as its bars, so it never had this.
- **Gable and wing GLASS gets its own viewer opacity** (`isGableGlass`, 0.74
  vs the walls' 0.5). It looks at the ceiling and sky rather than into the
  room, so at the walls' opacity it read paler and more see-through.

**They are UNLIT and DARK and that is not a style choice.** `roofEdgeMat()` is a
`MeshBasicMaterial` at the shingle texture's own base value, so it renders at its
own tone whatever the lights do. A LIT board at the eave is exactly what washed
to "the tan line outlining the roof" over three rounds in 2026-07-21. Anything
above `0x80` is in the tone curve's shoulder and reads light before the lights
even touch it. `node tests/test_roof_edges.js` pins both.

#### Nothing may stand PROUD of the slope it meets

A member with a sloped top has WIDTH and the roof falls away across it, so a
member sized from its CENTRELINE puts its downhill top corner above the
shingles. This has now bitten three separate members — the gable rake boards
(centred ON the slope line), the king post and the peak cap (on the apex, with
the roof dropping both ways), and the studio wing's verticals. The rule is one
line in each place: take the roof height at the member's LOWER edge.

**THE WALL'S OWN TOP IS THE FOURTH, and there it is the ROOF that has to move**
(user, 2026-09-22: "on studio type roofs I see this happen a lot where the white
frame pokes through a little"). A shed crosses y=wallH at z=depth — which is the
wall's CENTRE plane, not its face — and every member at the top of that wall is
drawn PROUD of that plane. Measured on a 20x12ft studio at 2ft of rise, on the
real transformed vertices:

| member | stands proud by | ends up above the roof |
| --- | --- | --- |
| corner posts (CORNER_D 0.20ft deep) | 0.10ft | **0.0164ft = 0.20in** |
| wall top rail (0.12ft deep) | 0.06ft | **0.0099ft = 0.12in** |

The strip of post-top left exposed past the crossing is only 0.05ft wide in
plan, which is why this reads as a thin white line rather than a step — and why
it appears in PATCHES: at that size the depth test is deciding sub-pixel, so the
frame wins here and the shingle wins there along the same eave.

`sg.position.y = CORNER_D * Math.tan(pAng)` in buildRoof's studio branch is the
whole fix. It moves the y=wallH crossing CORNER_HALF PAST the wall's outer face,
so the clearance is now exactly what the overlap used to be — 0.4in of eave at
2:12, scaling with the pitch because the error does.

**THE WING HAS TO FOLLOW, AND THAT IS HALF THE FIX.** buildWing fills the
triangle between a SIDE wall's top and the roof, and its hypotenuse lies exactly
ON the plane (measured: 0.000). Lift the roof and leave the wing behind and the
white line becomes a SLIT OF SKY the same width — the same bug wearing the other
colour. buildWing computes the same lift from `rise / wallW`, which is the
equality that function already depends on (a side wall's own width IS the roof's
depth), and applies it to both hypotenuse ends and to `slopeY`.

**GABLES NEED NONE OF IT AND GET NONE.** Both gable branches put y=wallH at the
OVERHANG TIP rather than at the wall, so their roof is already above wallH
everywhere over the wall itself. That matches the report, which is studio-only.

**THE BLAST RADIUS WAS MEASURED BY MASK, BECAUSE THE COMPOSITE IS NOT
REPRODUCIBLE ACROSS PROCESSES.** `makeShingleTexture` seeds from `Math.random()`
once per renderer process, so two runs of an UNCHANGED scene.html hash
differently — verified, twice, before drawing any conclusion from a changed
composite. The structure mask has no texture in it and is stable, so it is the
instrument: gable and under-existing masks are BYTE-IDENTICAL before and after
(`484f2e3e5db6cc3e`, `7510690f16487c2e`) and only the studio's moved.

**THE PATIO COVER NO LONGER POKES -- FIXED 2026-10-07 by the cover-frame
rebuild ("THE COVER FRAME IS DERIVED FROM THE ROOF", under Roof only): the
rake boards take the roof's own pitch and hang below it, and a cover's roof
gets NO lift.** The history, kept because the measurement is still right:
buildCover draws its own members and shares buildRoof's studio branch, so the
lift helped it for free: its front posts went 0.0167 -> 0.0008ft and its rake
board 0.0303 -> 0.0144ft (0.17in). What is left is that the rake board's TILT is
`atan2(rise, wallW_B + OH)` while the roof's pitch is `rise / wallW_B`, so the
board is SHALLOWER than the roof it follows and crosses it near one end. No
height offset fixes that — it needs the rotation too, on a member this file
already records being added, removed and re-tuned three times over the tan-line
saga, and it wants a cover render to judge rather than an eyeball.

`node tests/test_eave_clear.js` measures both halves — nothing above the plane,
and the wings still reaching it — on REAL transformed vertices, never bounding
boxes (a wing is a triangle and its bbox corner is empty space that reads as a
poke). Mutation-tested 4/4, including restoring the pre-fix state, which
reproduces the reported 0.20in and 0.12in exactly.

#### LAP SIDING IS REAL BOARDS NOW (`lapBoards`, 2026-10-20)

User: hardieboard and vinyl "overlapped at the bottom of each one and stack on
top of each other", and the textured flat band "looks pretty janky". Every
vinyl/hardieboard surface (kneewall run, solid transom, screen kneewall,
under-existing infill, solid gable, solid wing, patio-cover wing/gable) is one
extruded board per course, tilted so its BUTT stands `LAP_STEP` (0.03ft) +
`LAP_THICK` proud of the board below, over a thin plain core. Equal boards,
the nearest whole number (the 2D canvas's rule). Each board face carries
`lapFaceMat`: a THIN shadow under the butt above it (darken 95, gone by
13% of the board). It was darken 170 fading over a quarter of the board,
which drew a near-black stripe on every course (user, 2026-11-05: "dark
lines, even starting at the top"); the board's tilt and edge carry the
rest. The TOP course gets no butt shadow (no board above it), and the dark
"reveal" strip buildWall draws under the cap rail as an AI cue is skipped
over lap boards (`if (!lapped)`): it read as a black line under every
window. Smooth `panel` keeps it. In the viewer the butt also casts a real
shadow. Composite AND viewer, both modes.

- **Boards go on the OUTSIDE face only**, via the slot's `outwardZ`
  (`mirrored ? -1 : 1` for buildGable). `lapBoards` sets `position.z = z0 *
  out`: a group's own `scale.z = -1` does NOT flip its position, and the first
  version put the front wall's boards inside the room.
- **The kneewall core is 0.08 deep (was 0.16)** so the boards' outer edge
  lands where the band's face was and the corner posts still stand proud of
  it (the termination cue from 2026-08-22).
- `panel` (smooth aluminium) is unchanged. `lapSkirtMat`/`LAP_SHADE` below now
  only serve paths with no board geometry.

#### `LAP_SHADE` — lap-siding course strength (taste knob, currently 1.8)

Vinyl/hardieboard course shading. A TASTE KNOB like `SIDE_FW` — read the file,
don't trust a number in a doc. Calibrate against a RENDER: one 8in hardieboard
course maps 64 texels onto ~8 screen pixels on a 22in kneewall in a 512px
composite, so anything under ~15% of the board is sub-pixel and the mip chain
eats it. At the original strength the band measured DEAD FLAT (luma 209-212
across its whole height, no course visible). The fix was three things, not
"darker": a deepened per-board gradient (low frequency, survives every mip
level), a wider lit-lip/shadow pair, and `anisotropy` on the texture — the wall
is seen at a grazing angle, which is what anisotropic filtering is for.

#### Solid kneewall = ONE box per continuous run

A solid kneewall is drawn in `buildWall`, not `buildPanel`: one box spanning
every adjacent unit that has one. Per-unit boxes butted edge to edge look
continuous in the geometry and are not in the raster — two separately rasterized
boxes sharing an edge do not sum to full coverage, and the dark frame stile
behind bled through as a hairline at some seams and not others.

`frameBorder` also takes `y0`: a unit with a solid kneewall starts its side frames
ABOVE the band and skips its bottom rail. Geometry buried inside a lit box is not
hidden — at ~25ft the depth buffer does not resolve 0.03ft, and the stile punched
through the band. **Don't draw what the band covers.**

Runs break at a door, a glass kneewall, or a change of style/height. The trim
board at a door jamb (the end cap) is what stops the AI carrying the band across
a door — wording failed at that twice, geometry fixed it. Keep it.

#### ONE POST PER CORNER, and every horizontal stops at it (2026-09-17)

Two walls meeting at a corner each ran their own corner mullion to the corner's
CENTRE LINE, so both filled the same 0.1 x 0.1ft cube of it — two slabs
interpenetrating with coplanar faces, which renders as a doubled post with a
z-fighting seam down it. On top of that the SCREEN-ROOM horizontals (skirt, cap
rail, chairrail, handrail) ran to `unitSpans`, which start at `fw` (~2in) while
the post's inner face is at `structFw` (~4in), so every one of them crossed the
post and came out the far side of the corner in front of the next wall. Together
that is "the frames and kneewalls make a cross" (user, circled).

**The corner belongs to ONE wall.** `cornerGrow = [start, end]` on `buildWall`,
in FEET per local-x end: POSITIVE grows that end's post out to the neighbour's
OUTER face so it wraps the corner and is the only thing drawn there; NEGATIVE
pulls it back to the neighbour's INNER face so it butts in instead of entering.
0 is a free end and is the default, so nothing that does not pass it changes.
The FRONT wall owns both corners; the two side walls yield their front end
(local x1 on BOTH of them — see the unit-order note above, they run house ->
front alike). `[bSpec ? CORNER_HALF : 0, dSpec ? CORNER_HALF : 0]` on the front
wall, because in the AB/BC pairs one of its ends is free and must not grow.

Four things this carries:

- **Only the POST moves.** Its INNER faces stay at `structFw` / `wallW -
  structFw`, which is what every horizontal terminates against, so the
  band-butts-the-post rule is untouched and no panel width changes.
- **Touching is the point; shared volume is the bug.** The two posts meet face
  to face. A GAP would be just as wrong — a notch of missing material at the
  outside corner — which is why the owner has to reach the neighbour's outer
  face and not merely stop short of overlapping.
- **The pentagon posts need it too.** On a screen wall with a gable flat base
  those ARE the corner posts, continued up past the transom line, so they cross
  at the same corner for the same reason.
- **It STRENGTHENS the termination cue**, rather than risking it: the corner post
  now wraps, and the skirt stops dead on it instead of running past. That is the
  same cue the 2026-08-22 fix added to stop the repaint carrying siding round
  onto the next wall.

`node tests/test_corner_overlap.js` reconstructs both posts in WORLD space
through the real slot transforms and measures the shared volume, which must be
zero while the faces still touch. It also puts the bug back and fails if that
does NOT overlap, so it cannot pass vacuously. Mutation-tested on both halves.

**This was found with the colour probe, and reasoning about it failed first.**
Four rounds of working out which box was where from the source got nowhere; one
render with the mullions, skirt and cap rail tagged showed four vertical slabs
and a z-fight stripe at one corner immediately. Render it.

#### The mirrored-wall trap — costs an afternoon every time

**Wall C is drawn MIRRORED** (`rotation.y = PI` + `scale.x = -1`), so the camera
sees its local **−z** face while wall B shows **+z**. Anything placed on one face
only, or any box whose depth is asymmetric about z=0, appears on one wall and
vanishes on the other. Two real bugs from this in one day:

- lap courses parked just proud of the band's front face → hardieboard showed on
  B, absent on C;
- the band itself was offset to `knFace - 0.16/2`, spanning −0.105..+0.055, so on
  C its own back face buried its own siding lines.

Rule: **centre on the plane, or draw both faces.** `seamMat` is DoubleSide for
exactly this reason. Verify any solid-material change on BOTH walls.

`mirrored` no longer means "is the front wall" (fixed 2026-09-01). In the AB and
BC pairs those were the same thing, and `buildWing` keyed its tall end on it:
`const hiX = mirrored ? wallW : 0`. A 3-wall room breaks the equivalence, because
wall C is a side wall that is also drawn mirrored. Composing its transform
(`rotation.y=PI/2`, `scale.x=-1`, `position.x=wallW_C`), local `(0,y,0)` maps to
world `(wallW_C, y, 0)`, which is the house end, exactly like wall A. Both side
walls run house to front in local +x and only their handedness differs, so C
inherited the front wall's answer and drew its wing tall at the outside and low
at the house, the reverse of wall A on the same roof.

`buildWall` and `buildWing` now take an explicit `houseAtLocalZero`, defaulting
to `!mirrored` so AB and BC are untouched, and wall C passes `true`. Three things
key off it: `hiX`, the shape's `wallH + rise` vertex, and the lap-siding course
clipping. When you add anything to a mirrored slot, work out which of the
THREE it depends on: handedness, which end meets the house, or which z-face is
outward.

**`outwardZ` is the third one, and it was wrong for two years of wall C
(2026-09-13).** `mirrored` was also being used to answer "which local z-face
points at the camera" — `const camZ = mirrored ? -1 : 1`. Work the slots through:

| slot | transform | local +z maps to | outside | correct camZ |
| --- | --- | --- | --- | --- |
| bSpec (wall A) | `rot.y=-PI/2` | world -x | -x | +1 |
| cSpec (wall B, front) | `rot.y=PI`, `scale.x=-1`, `z=wallW_B` | world -z | +z | -1 |
| dSpec (wall C, far side) | `rot.y=PI/2`, `scale.x=-1`, `x=wallW_C` | world **+x** | **+x** | **+1** |

dSpec is `mirrored` and still faces out on local +z: the `scale.x=-1` flips
handedness WITHOUT flipping which z-face is outward. So everything drawn proud on
one face only was pushed THROUGH wall C into the room — the door pull, the
sliding-door threshold, the operable sash, and `buildWing`'s backing plate. From
outside you saw a door with no handle and no threshold; the user spotted it as
"the doorhandle is on the inside of the wall instead of the outside". 3-wall
only, because dSpec exists nowhere else, which is why it survived every 2-wall
job. `buildWall`/`buildPanel`/`buildWing` now take `outwardZ`, defaulting to
`mirrored ? -1 : 1` so AB/BC are byte-identical, and dSpec passes `1`. Verified
by rendering doors on one wall at a time: walls A and B changed 0 pixels, wall C
changed 7,321.

**`mirrored` answers a FOURTH question, and unit ORDER is it (2026-09-17).**
Both side walls are drawn running house -> front in their own local +x — A is
`rot.y=-PI/2`; C is `rot.y=PI/2` WITH `scale.x=-1`, and the flip cancels the
rotation — so unit 1 sat at the house on BOTH. That was deliberate, on the
reasoning that the two sides should "read in the same direction". They should
not: the rep configures a wall the way they walk up to it, and A and C are
approached from opposite sides of the room. Facing wall A from outside the house
is on your LEFT; facing wall C from outside the FRONT corner is. Same reason the
2D builder carries no orientation label. A door plotted at the far left of wall
C therefore came out at the house end, and wall A was right all along (user,
2026-09-17).

Wall C's units are REVERSED in `solveScene`, gated on `combo === "ABC"` — in the
2-wall BC pair wall C is the FRONT wall (cSpec), a different slot, always
correct. Two things about where that lives:

- **Not in scene.html.** `doorSpots()` walks the same units in the same order to
  place the door in the PROMPT (`along("far", t)` runs t=0 at the house), so a
  flip in the page alone would put the drawn door and the described door at
  opposite ends of one wall. `solveScene` is the one point both read from, and
  `/render` and `/scene` share it, so the composite and the VIEWER cannot
  disagree either.
- **Reversing the array is safe** because every per-unit fact lives inside its
  unit object, and the wall's ENDS do not move — the wing, the roof and the
  kneewall run's outer-corner rule all key off local x extents, not indices.

**The 3D VIEWER is why this surfaced, and it is the fifth bug it has found.**
From the composite's one viewpoint a side wall is a few degrees off edge-on, so
a reversed panel order there is invisible. `node tests/test_wall_c_order.js`
measures the drawn door's position out of solveScene's own output and pins that
A and C MIRROR each other; mutation-tested.

`buildGable`'s backing plate (`mirrored ? 0.25 : -0.25`) has the identical bug
and was left alone ONLY because `dSpec.isGable` is `!gableOnFront`, false for
every 3-wall room, so it is unreachable today. It becomes wrong the moment that
changes.

#### Under-existing: the roofline clip, and what it is allowed to cut (2026-09-02)

The walls are built tall and cut back to the traced roofline in 2D. Two things
that clip is NOT allowed to do, both learned from real renders:

**It must not eat the top rail.** A 3D head member cannot exist — anything at
the top of the fill is above the line and clipped away with it — so
`applyUnderExisting` strokes one in 2D along the line. That stroke was gated on
`UE_FILL`, and `wallsToRoofEdge` turns `UE_FILL` off (the units are built to the
roof edge instead of the header, so the infill panel is gone). The cut is then
DEEPER than it ever was with the fill: the units' own top rail is above the line
along the whole front wall, and on a side wall the line falls away to the header
at the house, taking that wall's top corner with it. Meanwhile the MASK still
stroked its white header, so the mask said "structure" where the composite showed
bare roof. The beam is now drawn wherever the clip runs on a 3-wall capture.
**THE WALLS NEVER BUILD ABOVE THE TRACED LINE, AND WHAT IS LEFT ABOVE THEM
IS FRAME, NEVER GLASS** (user, 2026-11-03, d1ad538b: wall B's transom sliced
by the clip, a glass sliver over wall C's transom). The clip follows the
rep's trace and the walls follow the camera, so any fit error shows up at the
top. Measured over all 31 under-existing sessions: most within 4px, but
d1ad538b +27, 5d4f7c79 +26, 50ed8f3e +44, 19ac65d7 +10 (wall top ABOVE the
line, so the clip ate the units). `traceFloorHeight` (server.js) reads the
line's height along every visible wall (each sample's ray on that wall's own
plane); when a wall top stands more than 6px above it, `solveScene` lowers
`solvedHeight` to the line's lowest point and turns the fill back on. Under
6px is inside the top rail, and lowering there only widened the band on
sessions that looked right. AND the "Walls only" fill above the header is
`fmat` (frame), not glass: as glass it read as a second transom row on every
walls-only job. A "with wings" fill is unchanged. Cost, accepted: on a bad
capture the header band is as thick as the fit is wrong (d1ad538b ~45px at
wall C's house end), because the walls stay level. Checked by rendering all
31 before and after (`replay_check --render/--diff`): 17 changed, every one
glass-strip-to-frame or one of the lowered four. `node
tests/test_under_the_line.js` (d1ad538b's real capture, mutation-tested).

**Its colour is SAMPLED from the frames it caps** (`frameColourUnder`, the
median of structure-not-glass pixels just under the line; 2026-11-03,
d1ad538b). It used the frame ALBEDO, which the lit 3D frames never show: tan
`0xdccfb0` painted flat read as a yellow stripe along the roof (220,205,175
against a post at 172,174,169). The albedo is only the fallback.

**THE REAL CAUSE OF BOTH COMPLAINTS WAS THE CAMERA, AND IT IS FIXED IN THE
SOLVE (2026-10-05, session 19ac65d7).** The clip below follows the clicks
(points 1 -> roof edge AB is a level beam in the photo) while the 3D frames
follow the camera, so whenever the CAMERA is wrong the two disagree: wall A's
transom came out a wedge and the frames "drooped" at the AB corner. On
19ac65d7 the clicks were right and auto-fit was not -- it stretched the typed
18ft front to 21.6ft and pinned the lens at 40deg, drawing the beam's rise as
22px against 57px in the photo, because nothing in the 6-point fit constrains
the side walls' TOP. **Under an existing roof the two roof-edge clicks (points
7-8, BC then AB; since 2026-10-17 read out of the roofline trace by
`threeWallTrace`) now go INTO the fit as the front wall's top corners**
(`roofFit` in server.js, worldPts 7-8 in solveCameraThreeWall), level with the
house-side tops. Measured over all 10 real 3-wall under-existing captures: the
miss between wall A's drawn slope and the clicked roofline went 172px -> 53px
in total, no capture got worse, and 50ed8f3e (the case behind the 09-29
reversal) is unchanged. Rendered before/after on all ten.

**Do not "fix" a wedge by moving the clip endpoints again.** That has been
done twice, in opposite directions (09-02 and 09-29), and each one traded one
session's symptom for another's. If clip and frames disagree, measure the
camera first: `tests/test_roof_edge_fit.js` carries 19ac65d7's real points
and reproduces the old bug before asserting the fix (mutation-tested).

**REVERSED 2026-09-29 -- THE CLIP NOW FOLLOWS THE CLICKED POINTS 1-2** (user,
session 50ed8f3e). The endpoint swap described in the rest of this paragraph
put wall A's top corner a foot ABOVE the rep's own point 1, up in the side
soffit, because the solve's header (9.00ft) and its roof edge (9.96ft) did not
agree -- a mismatch the rep cannot see and cannot fix. A line through the
points he plotted is one he can. The wedge below is what that costs when points
1-2 are clicked LOW, on the ceiling line; the camera labels and hint now say
they go "where the roof's underside meets the house". Compared side by side on
the same capture before choosing, and the user picked the clicks. Do not swap
the endpoint back without asking. What follows is the history:

**Its house-side endpoints must be the drawn wall's own top corner, not the
clicked house top.** The traced line mixes two KINDS of point: the roof's OUTER
edge, which the rep clicks (points 7-8), and the house-side tops (points 1-2),
which sit at the HEADER where the ceiling meets the siding. Those agreed while
the walls were built to the header. `wallsToRoofEdge` builds them to the roof
edge — about a foot higher on a real capture — and the endpoints stayed down at
the header, so the clip sliced a wedge off each SIDE wall that widened all the
way in. That is the "top corner of wall C cut off, going diagonal up into the
existing roofline" report. An eave is level, so the roof edge above a house
corner IS the drawn top corner: project it (`worldToScreen`) and use that. Only
the house-side endpoints move; the front segment stays the clicked roof edge,
which is the one the clip exists to trim to.

Measured in `node tests/test_roof_edge_height.js`: on a 1ft header/roof-edge gap
the header click cuts 18.4px mid-wall and 36.4px at the house, while the drawn
top corner cuts 0. The widening is the signature — a uniform trim would read as a
shorter wall; this reads as a corner sliced off.

#### Colour-probe method (free, and it settles arguments)

Tag the geometry you are arguing about with `MeshBasicMaterial({color: 0xff00ff})`,
render through `tools/comp_only.py`, and count pixels. Eyeballing a JPEG and guessing
crop coordinates both failed repeatedly this session; the probe answered in one
render every time (e.g. "does wall C have courses?" → 4px vs 1253px). Always
restore `scene.html` afterwards.

Also: `makeShingleTexture()` uses `Math.random()` once per renderer PROCESS, so
roof noise differs across renderer restarts. Within one process the renderer is
bit-deterministic (verified: 0px between back-to-back renders). Diffing composites
across a restart will show roof edges that are not your change.

### The re-lock mask — the single biggest source of "transparent" renders (2026-09-06)

**IT IS A THREE-WAY SWITCH NOW, AND PRODUCTION RUNS `generate` (user,
2026-09-21).** `BACKGROUND_RELOCK` (tasks.py) is ONE environment variable
parsed ONCE into `RELOCK_GENERATE` and `RELOCK_REFINE`, which gate the two live
sites. `all` (the default, and what an unset or unrecognised value gives) is
the behaviour everything below describes; `generate` re-locks the first render
and frees touch-ups; `none` frees both. `true`/`false` still mean all/none, so
the value already sitting in Railway kept meaning what it meant across the
change.

**`generate` IS BETTER THAN EITHER EXTREME, NOT A COMPROMISE BETWEEN THEM, and
the reason is which image `restore_unchanged` restores FROM.** It diffs the new
output against the PREVIOUS RENDER, not against the raw model output -- and on
this setting that previous render was re-locked, so it is already photo-exact
outside the structure. A touch-up therefore keeps the photograph's house,
fence, neighbours and sky for free, and takes the model's pixels ONLY where the
edit landed. Turning the re-lock off everywhere instead ships the model's whole
re-render: on the session that prompted this it redrew the fence, moved a
window on the NEIGHBOUR'S house and invented a yellow pipe.

What `generate` costs: the deck survives the first render, so removing it is
always a second call -- about 100s and one more credit per job.

**The one way this setting still ships a whole re-render** is
`restore_unchanged`'s own bail-outs -- a re-frame, a registration failure, no
coherent changed region, or coverage over 60%. Those pass the model's output
through untouched, and with the refine re-lock off nothing catches it
downstream. A big enough removal can reach the 60% gate.

**UNKNOWN VALUES FAIL TOWARDS RE-LOCKING BOTH**, which is why the booleans are
written as `not in` rather than `in`. A typo in the Railway dashboard must
degrade to the conservative behaviour; the other way round, `genrate` would
silently ship the model's re-render of a customer's house with nothing on
screen saying so. A protection gets turned off on purpose or not at all.

**What forced it: the re-lock is what makes a DECK TEAR-OUT impossible to
show.** A rep wants to demo the customer's wooden deck being removed and the
sunroom built in its place. gpt-image-2 does this WELL and unprompted --
measured on a real screened-porch-on-a-raised-deck job: the raw `gptout-`
output had the deck gone, the room standing on grass with its own base, and
the yard clean. The shipped render had the deck back, because the deck is
OUTSIDE the structure mask and step 8 composites the photograph over
everything outside it. No prompt reaches this. The re-lock runs after the
model.

That also means **refine can only ever change pixels INSIDE the structure
mask**, which is the opposite of its stated scope ("what the CONFIG cannot
express -- lighting, surroundings, clutter"). Every "make it evening", "remove
the cars", "tidy the landscaping" was being silently reverted.

**WHAT TURNING IT OFF COSTS, and it is the reason this is a switch rather than
a deletion.** gpt-image-2 re-renders the WHOLE frame. On that same session it
also redrew the fence, moved a window on the NEIGHBOUR'S house, re-rendered
the customer's siding and invented a yellow pipe that is not in the
photograph. The user judged that acceptable on the evidence and asked for it
off to test on real jobs. If it reads wrong at an appointment, the fix is one
variable, and the targeted version is written up under "Renderer realism" as
the deck-mask approach: a solid ground VOLUME over the footprint plus margin,
rendered to its own mask pass and unioned into the lock, gated on the
`Demo Wood Deck` / `Demo Railing` catalog rows. `buildShadow` already does
exactly this for the contact shadow and its comment records the identical bug
("it was being erased by the photo re-lock, leaving the base floating", user
2026-08-15) -- so the mechanism exists and is running.

**Do NOT try to find the deck by diffing the AI against the photo.** Measured
and recorded below: `|AI - photo|` averages 30 across the whole frame with 21%
of pixels over 40 even MORE than 60px from any structure. No threshold
isolates it.

**THE REFINE INSTRUCTION ENUMERATES NOTHING NOW (user, 2026-09-21).** It read

> In this photo of a sunroom: {request}. Change nothing else -- the structure,
> framing, panel layout, doors, roof, house, yard and sky all stay exactly as
> they are.

and it is now

> This is a photograph of a real place, already built. {request}. Everything
> else in it is correct already -- return the photograph unchanged apart from
> that.

Three separate rules of this file were being broken by the old one, and each
has a shipped bug behind it:

- **It named what it wanted left alone**, and THREE of those nouns -- structure,
  framing, panel layout -- are exactly what the model stretched on a real
  touch-up. A noun in the instruction is a noun the model acts on: "not a hinged
  entry door" painted hinged doors, and a door named on a wall the camera could
  not see painted one eight generations running.
- **It was a list of prohibitions.** What replaces them is a REASON the picture
  agrees with -- the thing in the photograph already exists -- which is the move
  that finally placed the far-away door after three rounds of restating the
  instruction had failed.
- **It called every job a sunroom.** Wrong for a screened porch, wronger for an
  open patio cover; the same mislabelling the prompt sweep found inside
  `build_gpt_instruction` on 2026-09-19. `refine_render` has no resolved noun to
  hand it, so the subject is now described by what is TRUE of all three rather
  than by what it is. Moving the reason to the FRONT would have made the old
  mislabel more prominent, which is why this had to be fixed in the same edit.

**IT IS A HYPOTHESIS, NOT A MEASUREMENT, AND THERE IS NO FREE WAY TO TEST IT.**
`comp_only.py` stops before the model, so every comparison on this path is a
paid render. Change one thing at a time here.

**AND THE PROMPT CANNOT STOP THE REDRAW.** gpt-image re-renders the whole frame
on every call -- `restore_unchanged` exists because of that. Wording only moves
how faithfully the untouched parts come back. The bigger instrument is
`input_fidelity` ("how much effort the model will exert to match the style and
features of the input image"), which **gpt-image-1 has and gpt-image-2 does
not** -- verified against both live Replicate schemas, which expose NO mask
input on either model. `run_gpt_image` already takes a `model_slug` and already
sends `input_fidelity` to anything that is not gpt-image-2, so routing only the
REFINE path to gpt-image-1 is about two lines. Not built; the generate path
should keep gpt-image-2, which won the layout head-to-head.

`./venv/Scripts/python.exe tests/test_refine_source.py` pins the RULE rather
than the wording: no structure noun and no product noun in the FIXED text, and
under 400 chars. What the rep types is interpolated at runtime and is theirs --
"make the roof darker" still has to work. Mutation-tested 3/3, including
restating the prohibitions as a differently-worded sentence.

**THE GENERATE PROMPT STILL SAYS IT, DELIBERATELY AND FOR NOW.**
`build_gpt_instruction` ends "Change ONLY the drawn {noun} itself -- the house,
yard, patio, plants and sky stay exactly as they are in the photo", which is
the same contradiction on the other path. It was left alone because its blast
radius is every render rather than only the ones a rep asked to change, and
because the measured A/B this pipeline shipped on included it. If deck removal
is wanted on a straight generate, that clause is the next thing to cut -- and
it needs a paid render to judge, since `comp_only.py` stops before the model.

`./venv/Scripts/python.exe tests/test_background_relock.py` is STRUCTURAL and
says why in its header: what goes wrong here is one of the two call sites not
being gated, which leaves the flag honest on a generate and lying on a
touch-up. Mutation-tested 3/3.


Step 8 composites the model's output over the ORIGINAL photo through
`prepare_render_mask`, so the customer's house, sky and yard stay pixel-exact.
`composite_bytes_masked` blends PER PIXEL: alpha 0.66 literally means 66% model
output and 34% photograph. **Any drawn pixel below 255 ships see-through.** Two
separate bugs lived in that one function and between them they produced every
"the poles are transparent" report on the patio cover.

**1. The feather ramped INWARD.** The mask was blurred in place, so the ramp sat
on both sides of every edge. On a sunroom wall that is a rounding error; on a
cover it is the whole structure. Measured on session 322b6521:

```
a post is 36px wide and only 9-12px of it were fully opaque
alpha across it: 0.66 0.79 0.88 0.94 0.98 1.00 0.98 0.87 0.66

fully opaque within the drawn structure:
  roof only 48.4%   sunroom studio 92.8%   sunroom under-existing 92.9%
```

Two thirds of every post was alpha-blended with the grass behind it before
anyone saw it. It also capped what the pipeline could ship: the best raw
gpt-image-2 output of the day measured 0.675 of the composite's own contrast and
went out at 0.617. **An opaque cover was not reachable at any prompt or seed.**
The fix dilates by `grow + 3*feather` BEFORE blurring and then takes
`ImageChops.lighter(soft, hard)`. A Gaussian is not compactly supported, so the
dilation alone is not proof — the `lighter` is the guarantee. Three feather radii,
not one, because a Gaussian does not return to 1.0 until ~2.5 sigma inside the
step it is blurring: a bare `grow+feather` held only 28 opaque pixels when grow
said 40.

**2. `grow_px` was 3, and the model misplaces members by ~35px.** Opacity was
only half of it. gpt-image-2 also PLACES members tens of pixels off the
composite, worst at the far end where its perspective drifts:

```
              post 1      post 2      post 3      post 4      post 5
composite     63-99      281-306     543-579     686-711     775-795
mask (grow 3) 52-110     270-318     532-590     674-723     765-805
raw AI        98-135     316-329     531-570     684-713     774-799
shipped       98-118       gone      531-570     684-713     774-799
```

The three NEAR posts landed within 3px; the two far ones went 35px right, fell
outside the mask, and the re-lock replaced them with the photograph — leaving a
part-width sliver that reads exactly like a see-through post. Same displacement
measured on 322b6521 (36px). `grow_px` is now **40**, giving 44 opaque pixels
past the drawn edge.

**The obvious alternative does not work and was measured.** Keeping AI pixels
"wherever the AI differs from the photo" cannot separate a displaced post from
ordinary regeneration: `|AI - photo|` averaged 30 with 21% of pixels over 40
even MORE than 60px from any structure. The model re-renders the whole frame.

What 40px costs: a halo that wide around every member ships the model's edit of
that grass instead of the photograph's, feathered into the photo rather than
cut. The house, sky, neighbours and far yard stay exact, which is what the
re-lock is for. `python tests/test_mask_opacity.py` pins both halves — every
drawn pixel at 255, and an opaque reach clearing the measured 35px drift.

Same bug, smaller, has been here before: grow/feather were 4/14 in the canny era
and were cut to 3/8 on 2026-07-13 over a "faded, semi-transparent overhang" at
the roof rake. Halving it moved the threshold instead of removing it. The refine
path fixed the same class properly by going strictly binary.

#### "THE SUNROOM WENT OUTSIDE MY POINTS" — it is the 64px ring, and three fixes died measuring it (2026-09-22)

A rep regenerated and the room's base sat below the points he plotted. He read
it as the re-lock being off. It was not: the worker logged `Masked composite
applied`, and against the original photo that render measured **0.99 mean
difference in the sky and 1.24 in the grass** — those regions ARE the
photograph, pixel for pixel.

What is outside his points is inside the MASK, which means the pixels are the
model's to keep. `prepare_render_mask` holds `grow_px 40 + 3 * feather_px 8` =
**64px opaque past every drawn edge**, and the model uses all of it, in every
direction. Measured outside the drawn structure, as mean |model − composite|:

| | 0-8px | 8-16 | 16-32 | 32-64 | **64-128** | 128-256 |
| --- | --- | --- | --- | --- | --- | --- |
| mean diff | 38.9 | 42.1 | 24.0 | 16.2 | **1.6** | 0.6 |

It stops dead at 64. **The contact-shadow union is NOT the opening** — that
puddle is footprint × 1.7 × 1.9, roughly 150px past each side here, and if it
were contributing the 64-128 band would not read 1.6. That was the first wrong
answer and it was given to the user before the banded measurement came back.

**THREE FIXES WERE PROPOSED AND KILLED BY MEASUREMENT. Do not re-propose them
without new evidence:**

- **Asymmetric dilation** (less room downward, where a foundation gets
  invented). The overshoot is not mainly downward. Over four real generations:
  up 23.5, down 25.7, left 19.0, **right 33.2**. It would have spared the
  largest direction and cut the smallest.
- **Registering the output back onto the composite** with `_global_shift`,
  on the theory that the rightward lean is a systematic translation. Phase
  correlation over the same four: dx 0.0 to +2.5, dy −5.0 to 0.0, no consistent
  direction, whole-frame and structure-only alike. There is no translation to
  undo — the right side is REDRAWN differently, which is the far end of the
  structure where this file already records the model's perspective drifting.
- **Shrinking the ring.** `tests/test_mask_opacity.py` already fails below 35px,
  and it is right to: the ring exists because members land 35-36px off the
  composite and with the old 3px grow they fell outside the mask and came back
  as photograph — the see-through-post bug of 2026-09-06.

**THE RING CANNOT TELL A DRIFTED POST FROM AN INVENTED FOUNDATION**, and no
threshold can; the measurement proving that is below. So this layer is the wrong
place to fix it, and the remaining candidate is upstream: **the composite draws
no floor or base.** The room's floor exists only in the 3D viewer (`viewerLook`,
scene.html), so every generate hands the model a room with nothing underneath
and it fills the gap — which is the geometry-beats-wording move this file proves
everywhere else. UNBUILT: it changes every render and there is no free way to
judge it, since `comp_only.py` stops before the model.

**TRIMMING THE RING TO "WHAT LOOKS LIKE SUNROOM" WAS BUILT AND REMOVED THE
SAME DAY** (user, 2026-11-06: "it does not look good at all ... it was
honestly fine the way it was before"). `trim_ring` kept the model's ring
pixels only where their colour matched the model's own sunroom and sent the
rest (the house's redrawn siding beside the room) back to the photo; on
stored triples it restored ~78% of the ring with no member lost, and on real
renders the user rejected the look. The ring is the plain 64px grow again.
**Do not rebuild it without asking**; the shifted siding next to the room is
an accepted cost.

`./venv/Scripts/python.exe tools/measure_overshoot.py [-n 4]` is the instrument.
It needs no credits, reads the triples every run already stores, and turns
"it went outside my points" into four numbers. Run it BEFORE theorising — the
shadow-union answer above survived one round of reasoning and died in one round
of measuring.

#### Every run stores its own composite, mask and RAW model output — use them

`debug-composites/` in the `renders` bucket holds three files per generate, and
they are what made the above measurable without spending a credit:

| file | what |
| --- | --- |
| `<uuid>.jpg` | the composite that went to the model |
| `<uuid>.png` | the renderer's exact structure mask |
| `gptout-<uuid>.png` | the RAW model output, before Step 8 |

Sort the bucket by `created_at` and the three arrive as a timestamp triple
(mask/composite within a second of each other, `gptout` a couple of minutes
later). **Always check the raw output before blaming the model.** Twice now a
"the AI ghosted it" report turned out to be a solid, correct raw output that the
pipeline then took apart.

The useful score is a least-squares projection of `(render - photo)` onto
`(composite - photo)` inside the structure mask — how much of the drawn
structure's own contrast survived. 1.0 = it carries the structure at full
strength, 0.0 = the photo came back. Roof-only runs measured 0.47-0.68 raw, and
the re-lock now costs **exactly zero** on all seven of them.

### Composite colour — read before touching any hex in `scene.html`

Material hexes are **NOT what you see**. Two things stand between an albedo and
the render, both measured 2026-08-22:

1. **Tone-curve compression.** On frame surfaces: albedo `0x00`→(1,1,1),
   `0x80`→(173,171,159), `0xff`→(208,206,194). The whole top half of the range
   collapses into 35 points — pick colours BELOW `0x80` or the change does nothing.
2. **The tone-match pass** matches the structure's brightest decile to the photo's
   brightest decile, which assumes the brightest surface is white. Fine while the
   panel kneewall is white; it would *cancel* any attempt to make a frame colour
   read DARKER than the photo's whites.

Also: "washed out" usually means unsaturated, not too light — reach for warmth
(R−B) before lightness. A mid-grey tan came back from the model repainted
charcoal, because `build_gpt_instruction` said nothing about colour and the model
took it entirely from the pixels. It now states the frame colour (and, only when
the config uses vinyl/hardieboard, names the material and pins its colour to what
the composite already draws).

That siding clause used to say "match the house's siding, unless the house is
brick". A real brick job (2026-08-23) turned the siding brick-coloured AND bled
that colour onto the gable and transom glass. Asking this model to perceive the
house's material, judge it, and conditionally recolour ONE region is the failure
mode: it cannot segment the region reliably, and perception+condition+negation is
the shape its adherence degrades on. State known values (like the frame colour);
never ask it to derive one from the photo. To genuinely match the house, add a
siding COLOUR to the configurator and draw it into the composite; until then the
rep's follow-up edit on the editor is the right tool.
Check: `python tests/test_gpt_prompt.py`.

So: pick the RENDERED colour you want, read the albedo back off the curve, then
verify with a real render — `python tools/comp_only.py <session_id> out.jpg`, free, no
AI credits. Do not eyeball the hex; that is what the failed "tan ladder" in
HANDOFF was.

**TAN IS A PALE ALMOND, A TOUCH OFF WHITE (user, 2026-10-28: the old tan was
"way too tannish and cartoony ... this would never be on a house").** Measured
off a real tan room's sunlit post: (214,204,199). The target was the 3D
viewer's tan, which the user liked: it renders (228,224,211) beside a neutral
white (231,231,231), so tan sits about 17 points of R-B warmer than white. In
the COMPOSITE the tone-match pins lightness to the photo's whites, so warmth
is the only lever. White renders R-B +10 there, the old `0xd4b270` +36, and
`FRAME_TAN = 0xdccfb0` +18 (white +17 and tan +31 on a warm-white photo, since
the tone-match warms everything by the photo's whites). The first step,
`0xd8c49c` (+23), was still "a little" too tan (user, same day).
**The viewer reads the same albedo**, so `viewerFrameHex` maps FRAME_TAN back
to `VIEWER_TAN` (the old 0xd4b270) in viewerFinish and on the head bars; the
3D view is unchanged. The 2D frame is `#e8e4d8` in BOTH builders (the screen
builder's was a yellow `#e6d8b0`). It is lighter than the 2D white `#d0d0d0`,
as the old tan already was. Measured with a magenta frame probe over a real
tan-room photo (scratch harness, not kept). **The prompt word did NOT
follow, and the render came out cartoonish cream** (user, 2026-11-05,
d1ad538b: posts (200,193,177) beside composite frames at (187,191,190); the
worker log said "The frames and posts are pale almond"). It now says
"warm off-white", kept short because the roof-only prompt sits at its 700
cap. Unmeasured against gpt-image-2; if it comes back pure white, step back
to "almond white" (the ladder is in `_frame_color_word`).

#### SIDING MATCH: kneewall siding in the house's colour — LIVE 2026-10-28

User wants a vinyl/hardieboard kneewall to match the house siding from the
first render, except on brick/stone. **Deployed and switched on for reps
2026-10-28** (user), after a day of free and paid testing. The renderer takes
`sidingHex` ("#RRGGBB", as seen in the photo) in the `/render`
payload replaces both siding defaults in `kneewallHex`. Absent = byte for byte
today, and "panel" stays white regardless.

Measured on saved jobs with `tools/siding_sample.py` (free; `--all`, `--correct
<taps.json>`, `--render <taps.json> ids...`, output in gitignored
`tools/siding_output/`, it embeds customer photos):

- **The app cannot pick the colour or spot brick on its own.** Inside the house
  points is the patio (furniture, doors); strips beside it hit neighbours,
  windows and trim. Brick reads dull grey-brown and no colour rule flagged it.
  So: the rep TAPS a sunlit patch of siding, and on a brick or stone house
  simply does not use it.
- **Shade: divide by the white trim near the tap**, in linear light
  (`shade_correct`). Shade darkens AND blue-casts; trim is in the same light.
  Lifts shaded greys/greiges to their real colour and leaves dark houses dark.
  Auto-finding the trim sometimes grabs the slab, sky or a window; then the
  rep taps another spot. A draggable trim mark was built and REMOVED (user,
  2026-10-27: confusing), so the trim is internal and never shown.
- **The hex must be linearised in scene.html** (done): r128 reads a material
  hex as LINEAR, and #3D4346 landed as #AFB1AC before that.
- **The lighting lifts and warms mid colours (ΔE 12-19 on 4 of 10), and the
  renderer now corrects it in the SAME render** (`correctSiding`, scene.html).
  Siding materials are tagged (`tagSiding`: the core, the lap board faces AND
  their edges, the lap skirt), a fifth mask pass draws only them, and after
  the tone-match their pixels are scaled in linear light by tapped/landed
  (median after dropping the darkest and brightest fifth). Multiplicative, so
  courses and sun/shade survive. Measured on the 8 matched jobs: every one
  within ΔE 0.8 (was 12-19). The gain clamp is 0.15-5: a sunlit cover wing
  needs 0.22 on a dark slate, and the first 0.33 floor left it at ΔE 5.3.
  The edges had to be tagged too, or the probe counted pixels the
  correction skipped. `siding_sample.py --render` now just measures (one
  render); its old second render was this correction done from outside.
- **The siding is OUT of the tone-match's white point** (its `brightStats`
  skips the siding mask): a dark matched kneewall used to drag the
  structure's "white" down and the glass tone moved with it.

**PAID RUN, 10 gpt-image-2 renders (2026-10-27, `siding_sample.py --ai`,
writes no row):** 7 of 8 matched houses came back with the kneewall in the
house's own colour (greys, greige, navy, dark slate, cream); da1d44c0 (greige
house, tan frames, "almond") came back too pale and yellow. Both brick houses,
sent with no colour and today's prompt, kept a white kneewall with no brick
bleed. The prompt has to SAY the colour: `name_siding` swaps the "white" in
`_solid_style_phrase`'s vinyl/hardieboard wording for the tapped colour's
name; that lives only in the tool so far, not in prompt_builder.

**BUILT IN THE APP, BEHIND A FLAG (2026-10-27).** `EXPO_PUBLIC_SIDING_MATCH=1`
turns it on, and production's `_web: export bundle` task SETS it (since
2026-10-28), so removing that line is how to switch it off. Before shipping,
`tools/prompt_sweep.py` was run with the siding naming stubbed out and came
out byte-identical over all its configs (no colour = no change). Try it with the `mock-api` + `web-siding` launch
configs (port 8091). Pieces:

- `utils/sidingColor.ts`: the tap/trim/shade maths, pure.
  `components/configure/SidingMatch.tsx` (web only, glass rooms with any
  vinyl/hardieboard section): a **"Match house siding?" button in its own
  "Siding colour" section under the wall drawing** (WallBuilder's
  `sidingSlot`, styled like Auto-added below it), which
  opens the photo FULL SCREEN for the tap, with the swatch and Clear. It is
  VOLUNTARY and there is NO brick/stone button (user, 2026-10-27: a rep with
  a brick house just doesn't press it). It used to be a card at the bottom of
  Step 5 with an inline photo, Move trim mark and Brick / stone; all gone.
- `state.sidingMatch` (`{tap, hex}` or null) rides in
  draft_state, per DESIGN not per photo (the photo string changes on upload
  and a retake is the same house).
- **The colour rides on EVERY WALL in wallData as `sidingHex`**, so it reaches
  generate, preview, the 3D view, the render key, the renderer (server.js
  reads it off the walls) and `build_gpt_instruction` (which names it via
  `siding_name`/`SIDING_NAMES`) with no new field anywhere. No match or flag
  off sends nothing, which is byte-identical to before.
- **The 2D wall drawing shows it too** (user, 2026-10-27: "it should all
  connect"). `SidingColor` (solids.tsx) is a context `WallCanvas` provides
  from its `sidingHex` prop, and `SolidFill`, the ONE solid drawing both
  builders use, takes it for vinyl/hardieboard (panel stays white, the same
  rule as scene.html's kneewallHex). Step 5 and the contract worksheet both
  pass it, so paper, screen, composite and 3D view agree.
- **TRIM MUST BE LIGHTER THAN THE SIDING** (`minL` = siding L + 8). Without the
  floor a grey wall with no bright trim nearby took ITSELF as the trim and
  corrected to white. Widening the tint limit to catch blue shade (chroma 20)
  was tried and made real photos worse (one house went pink): chroma stays 8.
  This moved several corrected colours a little darker than the paid run used.
- Tests: `tests/siding_color.test.mjs` (mutation-tested on the floor),
  `tests/test_siding_name.py` (mutation-tested on the naming hook).
- Verified in a local flagged build: the button opens the full-screen photo,
  a tap sets the swatch and the mark, Done returns to the step with the
  swatch beside the button, and `sidingHex` goes out on every wall in
  /generate/preview and /generate/scene.

**SCREEN ROOMS AND PATIO COVERS TOO (2026-10-27).** A screen room offers the
button when its kneewall skirt or a solid wing is vinyl/hardieboard (same
section under ITS drawing, `sidingSlot` on ScreenRoomBuilder, and
Step5Walls wraps the builder in `SidingColor.Provider`); its walls carry
`sidingHex` like glass walls. A COVER has no walls and no Step 5, so the
button sits under its Solid Material picker on Step 6 and the colour rides
in `roofOnlyOpts.sidingHex` (`_parse_roof_only_opts` keeps a valid one,
server.js reads it third, and the cover clause says "filled with a solid
panel of <colour> vinyl lap siding"). Not run end to end through a real
screen-room or cover render in the app; the renderer half is
`tests/test_siding_match.js` (a vinyl cover wing in three colours, each
within ΔE 1.3; mutation-tested: correction off = ΔE 20.6).

**PAID RE-RUN, 4 renders on the final trim rule and the in-renderer
correction (2026-10-27):** da1d44c0 (too pale and yellow the first time) now
greige, matching the house; 22dbf9a1 navy and c367a13e greige match.
5e2517df came out darker and BLUER than its grey house, and the cause was
the NAME: #6A7078 is near-neutral (chroma 5) but the list had nothing
between "grey" (L 65) and "charcoal" (L 35), so it was called "slate blue"
and the model painted blue. "dark grey" fills the gap (only that job's name
changed among the tested colours). **Re-run with "dark grey" (1 more
paid render): the blue is gone** (kneewall B-R 18 and 13 against 27 and
27 in the slate-blue run), and it reads grey beside the house. It is still
DARKER than the siding: sunlit front panel rgb(83,91,101), shaded side
(53,58,66), against the tapped #6A7078 and the house wall at about
(135,144,151) in the same picture. The composite landed at the tap (ΔE
0.8), so that darkening is the MODEL's, plus a tap that was itself a shade
dark. Medians over hand-picked boxes, not a probe.

**So a "dark grey" match is now SAID as "grey"** (`siding_name`'s last
line; user, 2026-10-27). A third paid render: front (94,95,100), side
(82,83,86), neutral, and much closer to the house wall (127,135,142) than
"dark grey" got. Only dark grey moves; every other name matched in the
paid run. If another colour comes back dark, give it the same one-step
map rather than changing its hex (the hex is what the tap is matched to).

**A MATCHED SIDING IS TOLD TO COPY THE HOUSE, WITH NO COLOUR OR MATERIAL
NAME** (user, 2026-11-06, wording approved by the user before it went in).
`_name_siding` swaps the kneewall's material sentence for "They are the same
lap siding as the house wall right beside the sunroom: copy the house's siding
exactly, the same colour, the same board height and the same shadow lines, so
the kneewall looks like it was sided at the same time as the house." (`_KNEE_COPY`;
`_ACCENT_COPY` for a solid wing/gable; a clad cover's panels say "of
COPY_HOUSE"). Why: the colour NAME drifted the model ("greige (a warm
grey-beige)" came back beige on 6724f789), "hardieboard"/"vinyl" made it draw
our generic board, and the touch-ups that copied the house perfectly only ever
said "match the house siding". This is NOT the deleted August clause: a match
means the rep confirmed siding, so there is no "unless brick". `siding_name`
and `SIDING_NAMES` now only feed the app's palette and tools. Unmeasured
against gpt-image-2; if it fails, the next lever is geometry (the composite's
course spacing), not more words. `tests/test_siding_name.py` (mutation-tested).

**THE MODEL'S SIDING IS PUT BACK ON THE TAP AFTER THE RENDER** (user,
2026-11-06, 6724f789: "the new wall clearly still does not match the house").
The composite drew the kneewall right ((165,164,159) for tap #A2A29C) and
gpt-image-2 painted it beige (161,149,133) beside house siding at
(174,171,162): it follows the colour WORD ("greige (a warm grey-beige)"),
not the drawn pixels. So no wording is relied on any more. scene.html returns
its siding mask (`sidingMask`, pass 5) and server.js forwards it with
`sidingHex`; after the generate re-lock, `match_siding` (replicate_service)
scales the model's siding in linear light so its median (darkest and
brightest fifth dropped) lands on the tap, the same rule as `correctSiding`.
Reach: the mask grown 12px (the model draws a few px off it) AND within 45
levels of the measured siding colour, so frames and glass in that band are
untouched. Measured on that render: (158,157,150), beside the house. Generate
only, and only with the re-lock on; a refine is not corrected.
`tests/test_match_siding.py` (mutation-tested on the colour gate and the
grown band).

**A MATCHED SIDING THE COLOUR OF THE GLASS MOVED THE DOOR** (2026-11-11,
3294cc1e, in front of a customer). Wall A was a sliding door then an
operable over a kneewall. The unmatched run was right; the matched run put
the door on the right unit and a window on the left. The prompt and the
geometry were both right: the tap #8E9CA6 drew at (143,156,165) and the
door's glass at (141,162,165), 9 levels apart. A door is the only bay whose
glass reaches the floor, and with siding the glass's colour every bay looked
like that, so the model placed the door by its prior. `siding_contrast`
(replicate_service, run in tasks.py right after the render) DARKENS the
siding in the MODEL's composite only (same hue, luma 0.6x the glass's) when
its median is within `SIDING_GLASS_MIN_DIFF` (40, max channel) of the
glass's; `match_siding` already puts the tap back on the output. The free
preview and the 3D view still draw the exact tap (the user's rule). Checked
on 3294cc1e's real composite through the local renderer: the door reads as
the only floor-length bay again. Not re-run through gpt-image-2.
`tests/test_match_siding.py` (mutation-tested on the threshold).

**WARM NEUTRALS HAVE THEIR OWN NAMES, WITH THE UNDERTONE IN WORDS** (user,
2026-10-30, Kevin's 12c9653c). The tap #A9A599 (Lab b +6.7, a greige house)
was nearest plain "grey" because the list had no greige or taupe, and the
render came back with a cool BLUE-grey kneewall beside tan-grey siding. The
list now has beige, khaki, light greige / greige / taupe / dark taupe (each
glossed, e.g. "greige (a warm grey-beige)", because the gloss is what tells
the model which way the grey leans), plus navy blue, olive green, dark green
and pale yellow. Every earlier tested name is unchanged and a true neutral
(#999C9A) is still "grey". Unmeasured against gpt-image-2; the next greige
job is the check.

**AUTO-PICKING THE COLOUR: MEASURED, NOT BUILT** (user, 2026-11-06: a
"house has siding" tickbox that fills the swatch by itself, rep corrects).
`tools/siding_auto.py` (free; sheet in gitignored `tools/siding_output/`)
samples the house wall JUST PAST either end of the room on the room's own
plane (a homography from the unit square onto the first four capture points,
which sit on the house on every shape), 15-85% of the way from the eave line
to the ground: never inside the points, never under a roof. Narrowest clean
strip per side; the cleaner side wins, a clearly sunnier clean side (L +8,
coverage >= 0.65) beats it. Then the tap's trim shade-correction.
**Under an existing roof, the existing SOLID GABLE or WING is the fallback**
(user, same day): a band 8-30% of the room's height ABOVE the traced roofline
(just above it is the white beam, so it starts higher), in the trace's middle
and outer thirds, light/dark trim and shingles thrown out (L 25-85). Used
only when no wall strip is usable at all, or when the wall reads dark (L<35)
AND the gable is within 15 of its hue: dusk shade keeps the hue (d1ad538b,
8.5), a navy house beside a white-trimmed porch gable does not (22dbf9a1,
46). The design's `underExistingShape` was tried for picking the window and
is NOT reliable (d1ad538b says gable, the siding is over the left third).
Result on 2026-11-06: vs the 4 real rep picks dE 1.2 / 4.6 / 8.3 / 5.2
(the last the dusk photo, 43.5 before the gable fallback). By eye: about 20
of 28 siding houses right on the first 36 photos, about 20 of 27 on the 31
under-existing ones. Failures: a strip on a post, a fence or an existing
room's screen/glass, white siding returning nothing, and 2-wall `_5pt`
captures, whose first four points are not all on the house. So: a starting
swatch the rep confirms, never silent.

**THE SIDING TAKES THE PHOTO'S LIGHT, AND THE VIEWER SHOWS THE TAP**
(user, 2026-11-05, d1ad538b at dusk: greige read peach on the photo preview
and near-white in 3D). Two fixes, one per view:

- **Composite: the siding is EXACTLY the swatch hex, no adjustment** (user,
  2026-11-06: "can we seriously not just give it the exact same color that
  I'm picking"). The rep picks it ON this photo and matches the "Drawn as"
  swatch to the house by eye, so that swatch is the answer. Two
  "physically right" versions shipped for one deploy each the same night and
  were reverted: tinting it with the tone-match's colour cast, then dimming
  it with the frames' full gain. Do not re-add either. If a matched siding
  reads too close to tan frames on a dim photo, that is the frames, not the
  siding. `test_siding_match.js` pins target == tap.
- **3D viewer:** it had no correction and its light lifts mid tones hard
  (#B8B1A8 showed as (221,218,213)). `viewerFinish` scales every `isSiding`
  material through the inverse of the viewer's own measured curve (albedo
  grey -> screen grey on the r186 AO path: 30->69, 90->146, 150->204,
  210->230, 240->237). Mid tones land within 6 levels; very dark taps come
  out a little darker. A fixed curve: re-measure if the viewer's lights
  change. The r128 fallback (no AO) is not calibrated.
  `node tests/test_viewer_siding.js` (mutation-tested).

`tools/comp_harness.py` now stamps `sidingHex` from `draft_state.sidingMatch`
like the app does; harness composites were drawn in the default colour.

**DRAG, MAGNIFIER, AND THE REP PICKS FROM THE PALETTE** (user, 2026-11-03,
d1ad538b at dusk: a tap on the gable came back blue-grey, one on the house
wall nearly black). A photo holds colour times light, and in shade the PIXEL
is not the colour: that house wall reads neutral grey `#4D4D4F` and only looks
tan beside the bluer scene, which is what the rep sees standing there. So the
automatic colour is a starting point, not the answer:

- **The circle drags** (responder on the photo, clamped to its edges) with a
  4x magnifier above the finger and the live colour in it; lifting sets it.
- **Then a palette: `SIDING_PALETTE` (sidingColor.ts) IS `SIDING_NAMES`**,
  same order and hexes, and the test reads prompt_builder.py to hold them
  equal. A chip sends its own hex, so the AI is told that chip's name.
  "Closest to your tap" ranks off `SidingMatch.auto` (the tap's colour, kept
  so the list does not reshuffle as the rep picks), then all 29 chips, plus
  Lighter/Darker (linear-light scale, so the hue stays).
- **Blue-tinted white now counts as trim** (`|a| < 6, -25 < b < 0`), in both
  `findTrim` and siding_sample.py: shade only turns white blue, so this keeps
  the pink-house rejection. Replayed on every stored tap: only d1ad538b's
  gable moved (`#8A93A0` -> `#ADA7A4`). Still fails when bright SKY is the
  nearest white (d1ad538b's house tap), which is what the palette is for.

A brick house CAN have a hardieboard kneewall sold (e1598166,
4e32f1c6); there it stays today's colour.

One trick that makes this cheap: tagging a material `0xff00ff` then rendering
gives a pixel-exact mask for whatever surface you want to measure — colour-code
two suspects at once to find which element is actually drawing an artifact.

> **Harness trap (2):** send the LIVE `FLUX_REPAINT_MODE` as `repaintMode`, the way
> `_render_payload` does. `scene.html` is mode-aware — under `kontext` a sliding
> door gets a bold leaf frame and a long bar pull, under the live `gpt` it gets a
> small C-shaped pull — so a harness pinned to the wrong mode shows door hardware
> and glass the app never draws. `tools/comp_only.py` was pinned to `kontext`; fixed.
>
> **Harness trap:** the frontend stamps the structure-wide solid styles
> (`kneewallSolidStyle`, `transomSolidStyle`, gable `solidStyle`) onto every unit
> as it builds `wallDataForBackend` (`useConfigureState` ~L1855). A script reading
> `draft_state` RAW skips that, the renderer falls back to `"panel"`, and you
> verify a plain white skirt for a config that is actually hardieboard.
> `tools/comp_only.py` stamps them; copy that if you write a new harness. Same class as
> the `mountHeight`-in-inches trap.

### AI models

#### THE PROMPT MAY ONLY DESCRIBE WHAT IS IN THE COMPOSITE (2026-09-03)

The single highest-value rule in this file. The door clause is the acute case
because it is the highest-emphasis sentence in the whole instruction — "Pay very
close attention to the door ... exactly as drawn in the composite" — so naming a
door with no pixels is not a *risk* of a hallucination, it is an instruction to
produce one. The model is told to look closely at something that is not there,
and the only way to comply is to invent it.

**Visibility.** `_door_styles` used to scan every wall in the config, including
ones drawn facing AWAY from the camera. Session `eaf356c5`: a 3-wall room, six
units, the only door on wall C; the camera solves to x=-6.37 with wall C at
x=12.00, so C faces away and is occluded by A and B. **Eight generations in a
row painted a door onto a wall that has none**, while every earlier job — door on
a visible wall — was fine. Eight for eight out of a stochastic model is the tell:
it was not guessing, it was obeying.

The renderer is the one thing that knows what it drew, so it says so.
`visibleWalls()` (server.js) tests each wall's outward normal against the solved
camera and returns the ids alongside `combo` — the same contract, for the same
reason. The footprint is a rectangle, so a back-facing side wall is always fully
hidden behind the other two and a plain normal test is exact; no occlusion pass.
`_door_styles(wall_data, visible_walls)` skips the rest. `None` means an older
renderer or a harness and FAILS OPEN — describing a door that IS on screen still
beats describing none. On that session the instruction went from 888 chars
asserting a door with no pixels to 524 with the word "door" nowhere in it.

**Position.** Even in frame, "a door exists" does not place it. Session
`2e71aae7`: front wall 23ft in four equal 69in bays, door in bay 1, camera off
the far RIGHT end at x=36.3. Projected into a 1280px composite those bays measure
**59, 78, 108 and 159px** — the door is the farthest and smallest thing in the
frame at 4.6% of the image width, and the model kept drawing it mid-wall where
the units are big. `doorSpots()` projects each visible door's centre through the
exact render camera and returns its position across the picture (0 = the
structure's leftmost drawn edge, 1 = its rightmost, measured over VISIBLE walls
only so a hidden wall cannot stretch the frame). `_door_position_phrase` turns
that into one short sentence — "It is at the far left end of the sunroom." —
buckets rather than a percentage, because "at 4% from the left" is a number to
reason about and "at the far left end" is a place to look.

It does NOT name the wall, and should not. From outside a rectangular footprint
you see at most two walls, they meet at one corner and neither doubles back in
image-x, so the visible walls PARTITION the picture and a position implies its
wall. Measured on that camera: wall B spans t 0.041..0.467 and wall C spans
0.724..0.921, no overlap. Naming the wall would hand the model a noun it has to
map onto the image itself, and every time this project has done that it drew one.

**"wide" is out of the sliding phrases.** Every bay on that wall was the same
69in, so the word carried nothing from the config — and read against the picture
it points at the biggest bay, which is the near one, which is exactly where the
wrong renders put the door. Pinned in `tests/test_gpt_prompt.py`.

**A guard that asks the model to check does not work.** On 2026-09-02 the door
clause was hand-edited to "(which is ONLY UNITS where the glass pane goes all the
way to the ground, no kneewall. If you don't see something like this, DO NOT
RENDER A DOOR)". It could never help, for three separate reasons and each one is
a rule this file already had:

1. It only exists when `doors` is non-empty — i.e. only when the config HAS a
   door — so it could never suppress the case it was written for.
2. Negation. It puts the words "render a door" in the most-attended sentence of
   a short instruction. Adding "not a hinged entry door" once DOUBLED that noun
   and the model painted hinged doors (2026-07-12).
3. Perception + condition. "If you don't see something like this" is the exact
   shape the siding clause failed on and was deleted for.

It also cost 146 chars, 16% of the whole instruction, in a pipeline where the
long variant measurably LOST a head-to-head. The fault was upstream and belonged
upstream. **Do not re-add it.**

**PLACING THE DOOR: four facts, and the three rounds it took to find the right
one (2026-09-08).** Session `2e71aae7` is the hard case and the one to test
against: a 23ft front wall in four IDENTICAL 69in bays, the door in bay 1, every
other visible bay an `oper_tk` with a transom AND a kneewall, camera off the far
right end. Width and top rail carry no signal, and the wall is seen almost
edge-on.

The instruction now states four things about the door, in this order. Each is a
KNOWN VALUE, each is guarded, and each FAILS OPEN to the previous wording:

1. **The bay GRID, before anything about a single element.** "There are 6 panel
   bays in view: 4 to the left of the outside corner and 2 to the right of it."
   From `doorSpots`' `runs`, grouped in image order. Uses the CORNER, never a
   wall name: the visible walls partition the picture and meet at exactly one
   corner, so that is a feature in the image, while "the front wall" is a noun
   the model has to map onto it, and every time this project handed it one of
   those it drew one. One visible wall gets "There are 3 panel bays in view."
   with no corner clause.
2. **The FLOOR CONTRAST.** "Every other bay stands on a solid kneewall panel, so
   the door is the only bay whose glass runs all the way down to the floor." The
   kneewall clause and the door clause were separate sentences sharing no fact,
   so nothing ever said the door is where the band STOPS. Emitted ONLY when
   literally true of the VISIBLE bays: a `fixed_glass` or `fixed_transom` on
   screen also reaches the floor and makes it false. Affirmative both ways;
   never "the door has no kneewall", which would put `kneewall` inside the
   door's own sentence, the move that doubled `hinged` in 2026-07.
3. **The ORDINAL.** "It is the leftmost of the 6 panel bays across the sunroom,
   at the far left end." A region cannot separate bay 1 from bay 2; an index
   can. The region is kept after it because the two agree and reinforce. **Bays
   are sorted by PROJECTED x, never unit order**: wall C runs house to front, so
   from a camera past that corner its units project in reverse and C's unit 0 is
   the RIGHTMOST bay.
4. **The WIDTH, with its REASON.** "It is the narrowest bay in the whole
   picture, about a third as wide as the widest one, because it is the farthest
   from the camera. Keep it that narrow." **This is the one that worked.**

**Why (4) was the answer, and how to find this class of bug faster.** Measure
the composite against the RAW output bay by bay:

```
composite bays    58   74  102  140 px
model's windows   51   56   71   96 px   <- foreshortening reproduced
model's door                     137 px  <- the widest bay's width
```

The model reproduced the windows' perspective almost exactly. It could see the
grid perfectly well. It was overriding the DOOR'S width with a prior about how
wide a patio door ought to be, then swallowing its neighbour to make room. Facts
(1) to (3) are all about WHERE the door is, and it already knew where it was.
Three rounds answered a question it was not asking. **When the model keeps
"ignoring" an instruction, measure what it actually drew against what it was
given before writing another sentence.**

The reason clause carries real weight. Without it the model is told something
that looks wrong, a patio door narrower than the windows, and its prior wins.
With a cause the picture agrees with, there is nothing left to correct.

Three guards on that claim, because a false one would shrink a door that is
genuinely wide: width comes from **projected edges, never configured inches**
(all four bays are the same 69in, so an inch ratio is 1.0 for every one of them
and the fact could never be stated); only when the door is **uniquely** the
narrowest (square-on, a flat wall has no foreshortening, every bay ties, and the
sentence is withheld); and only under 0.8 of the widest.

**Result: two generations in a row placed and sized the door correctly.**
Attribution is clean, because the threshold geometry below was already deployed
for the run that FAILED, so (4) is the only thing that changed between failure
and success. Two generations is strong evidence, not proof; gpt-image-2 is
stochastic.

**GEOMETRY: the threshold, and the mode gate that hid it.** The wall is seen
almost edge-on, so the axes are not scaled alike: **0.84 px/in across against
3.2 px/in up**. The mullion between the door and the window beside it is THREE
PIXELS, the narrowest member in the picture, and no vertical member can fix that
(widening the jamb by `fw*1.25` buys about 2px). A threshold is HORIZONTAL, so
it is not compressed.

It already existed, gated on `GLASS_STYLE === "kontext"`, the fourth instance of
the hand-enumerated mode gate `readsPixels()` exists to prevent. `gpt` became
the live mode and nobody came back, so the door the product ships had none. It
is now drawn in every pixel-reading mode, with all three properties set by a
**magenta probe** rather than by eye: height `fw*1.5` (the kontext `fw*0.5`
probed at ZERO visible pixels), near-black unlit `0x23272c` (mid grey came back
at luma ~180 against a cream rail at ~195, no contrast, because the tone pass
lifts the structure, the same reason the door hardware is near-black), and proud
at `camZ * fw*0.8` (at `fw*0.3` the bottom rail swallowed three quarters of it).
54px wide at ~112 luma against a 217 kneewall, ending exactly on the boundary.

Unproven on its own, since it was live for both the failure and the successes,
but it is a correct cue, it is the one thing a window cannot have, and turning it
on fixed a real shipped bug. Keep it.

**The 3D VIEWER does NOT draw it** (user, 2026-10-20: "get rid of the dark
blocks at the bottom of the doors"). It is an AI cue, not part of the product:
both builds use `thresholdMat()`, which tags `userData.isThreshold`, and
viewerLook drops those meshes with the occluders. The composite is unchanged;
`test_viewer_r186.js` pins the viewer side (mutation-tested),
`test_door_threshold.js` the composite side.

**Words followed pixels, not the other way round.** `GPT_DOOR_PHRASES` names the
threshold now, which it was previously FORBIDDEN to do: `test_gpt_prompt.py`
listed it as kontext-only hardware and that assertion was correct until the
composite drew one. The suite caught the change and the assertion was updated
with its reason rather than deleted.

**THE THRESHOLD IS SKIPPED WHERE IT DISCRIMINATES NOTHING (2026-09-13).** It is a
DISCRIMINATING cue, not decoration: the horizontal member the grazing angle
cannot compress, and the one thing a window never has. All of that holds while
there is a window to be told apart from. On a wall where EVERY bay is a door the
bars butt into one unbroken dark line at ground level, and that is a strong prior
for something else — a plinth, a base trim, a foundation band. The model draws
the thing it recognises. Measured on the regenerate of `fa592874` (six sliding
doors), composite versus raw model output at matched columns:

```
          composite            model output
  x340    15px luma 120   ->   40px luma  66
  x700    21px luma 120   ->   31px luma 101
  x780    18px luma 119   ->   37px luma  61
```

It did not copy the track, it PROMOTED it — about 2x tall and 40-55 luma darker.
`buildWall` derives `hasNonDoor` once per wall (a panel cannot see its siblings)
and `buildPanel` gates the bar on it. `2e71aae7` is unaffected: three of its four
bays are operables.

**And the words go with it, in BOTH directions.** Gating the geometry and leaving
the sentence shipped a phantom for one afternoon: the instruction still read
"sitting on a low dark threshold track across its floor" inside "Pay very close
attention to the door ... exactly as drawn in the composite", which is precisely
the shape that painted a door onto a bare wall eight generations running
(`eaf356c5`). `_threshold_drawn()` in prompt_builder.py mirrors `hasNonDoor` and
strips `_THRESHOLD_CLAUSE` when the composite drew none. The rule now lives in
two languages, so `tests/test_gpt_prompt.py` reads `scene.html` AS TEXT and fails
if the gate disappears there — same guard as `RENDER_TIMEOUT`.

**The length cap is a runaway guard, not a quality ceiling (user, 2026-09-08).**
780 to 1400. The A/B that LOST was 1900 chars of accumulated PROHIBITIONS; the
roof-only regression at 774 was decorative gutter detail. Neither is evidence
against a clause that buys discrimination. What costs adherence is words that
compete with the image, not words that resolve it. The question for a new clause
is not "is this too long" but "does this tell the model something it cannot see
and is getting wrong". The real instruction for `2e71aae7` is about 1250 chars.

**SWEPT ACROSS REAL CONFIGS, because derived is not the same as sensible.**
Twelve sessions run through renderer + prompt and the output read:

| session | exercises | result |
| --- | --- | --- |
| `eaf356c5` | door on a wall the camera cannot see | no door sentences at all |
| `83d661af`, `a420a8bb` | ONE visible wall | "3 panel bays in view", no corner |
| `291abf0f`, `6cf59b6b` | door mid-wall | "panel bay 2 of the 4 ... in the middle" |
| `5e2517df` | door at 0.85 of the widest | width sentence WITHHELD |
| `da1d44c0` | leftmost but not narrowest | position yes, width no |
| `cff95258` | 3 doors, a `fixed_transom` on screen | floor contrast withheld |
| `819de3bc`, `322b6521` | screen room, patio cover, no doors | nothing emitted |

`6cf59b6b` emits the floor contrast while its config carries a `fixed_glass`,
and that is CORRECT: the fixed_glass is on wall A, which is hidden. Every claim
is scoped to visible bays. On `cff95258`, where the offending panel IS on
screen, it is withheld.

The sweep found two prose bugs that only appear off the tuned session, both
fixed and pinned. `cff95258` said "the door ... it is" and then "There are 3 of
them.": the count now lives in the clause's OPENING where it can agree, and it
comes from `door_spots`, one per door, not the distinct STYLE list, which says
one for two sliders. `291abf0f` read "panel bay number 2 from the left, of 4
across the sunroom", two fragments colliding.

**Still unproven:** the WIDTH sentence has been model-tested on ONE geometry,
because `2e71aae7` is the only session in the sweep where the door is both
uniquely narrowest and under 0.8 of the widest. Correct by construction and
correctly withheld everywhere else, but watch the next far-end-door session.

Checks: `node tests/test_visible_walls.js` (visibility, module scope, ordinals,
runs, widths, the wall partition, the response pass-through),
`node tests/test_door_threshold.js`, `python tests/test_gpt_prompt.py`.


**THE PANEL TYPE SAYS A SECTION EXISTS; THE MATERIAL SAYS WHAT IT IS MADE OF**
(user, 2026-09-18, session a0729f07). Two readers of the config tested
`panelTypes` against `KNEEWALL_PANEL_TYPES` and never looked at
`unitMaterials[i].kneewall`. `oper_tk` means "operable window with a transom and
a kneewall" -- and that kneewall is GLASS unless the material says otherwise.
server.js resolves a missing one to `"glass"` and the frontend's default is
glass, so the composite draws glass and the instruction said:

> Pay very close attention to where there is kneewall: keep the solid kneewall
> sections exactly the height and position they are drawn in the composite.
> ... Every other bay stands on a solid kneewall panel, so the 3 doors are the
> only bays whose glass runs all the way down to the floor.

about sections that are drawn nowhere. The model did as instructed: it gave the
one visible operable window a solid kneewall and invented one under a door too.
This is the door-on-a-hidden-wall failure again, one clause over -- naming what
has no pixels is an instruction to paint it.

`_visible_bays()` is the ONE resolver now, and `_has_solid_kneewall` and
`_door_floor_contrast` both go through it, so a config cannot be solid to one of
them and glass to the other. It is VISIBLE-scoped like everything else here. A
bay needs BOTH facts to count: a type that has the section, and a material that
says solid -- the material alone is not safe either, because the frontend stamps
the structure-wide solid STYLE onto every unit regardless
(`useConfigureState` ~L2814).

Two more found by sweeping for the same shape rather than from a render:

- **A DOOR'S TRANSOM can be solid too.** `door_t` exposes a transom material
  control (`PANEL_TYPE_FEATURE_MAP`) and `buildPanel` draws lap courses there on
  `"solid"`, while `GPT_DOOR_PHRASES["sliding_t"]` said "a separate GLASS
  transom panel". `sliding_ts` is DERIVED from `sliding_t` by replacement so the
  two cannot drift. Falling back to plain `"sliding"` is not the fix: that says
  "two FULL-HEIGHT glass panels", which is how a transom got deleted in
  2026-08-26.
- **"It is the narrowest bay" had no referent with three doors.** The width
  phrase fired after a clause that had just said "the 3 doors are ...", so the
  only reading available was that all three should be that narrow. It now
  withholds itself for more than one visible door, exactly as
  `_door_position_phrase` already did and for the reason that one already gave.

`python tests/test_gpt_prompt.py`, mutation-tested 4/4. Its fixtures go through
`walls_json()`, which fills in the `unitMaterials` a real payload always
carries: omitting them used to be harmless precisely BECAUSE the prompt read the
type alone, so the old fixtures could not have caught this.

**AND SAYING NOTHING IS NOT NEUTRAL: A GLASS KNEEWALL HAS TO BE NAMED TOO**
(user, 2026-09-19, session 47dc11d9). The fix above was only half of it. Four
operable bays, every kneewall glass, and the instruction correctly said nothing
about kneewalls at all -- `_visible_bays` had already stopped it calling them
solid. The model painted a solid white skirt across all four anyway.

The stored debug triple settles where the fault is, and it is worth doing that
BEFORE writing any clause:

| | what it shows |
| --- | --- |
| composite `1bd13b2a` | glass to the floor in every bay, rail crossing near the bottom. CORRECT |
| `gptout-fcf46131` | a solid white skirt across all four bays. So not the re-lock, and not the renderer |
| the logged instruction | the word "kneewall" does not appear in it |

So the model is not missing the pixels, it is OVERRIDING them with a prior:
a sunroom has a solid band at its base. It read the kneewall rail as the top of
a skirt and filled below it. That is the door-WIDTH pattern and the
wing-panel pattern exactly, and both were fixed the same way -- state the fact
the config knows, affirmatively, and the prior has nothing left to correct.

`_all_kneewalls_glass` gates ONE sentence in the `else` of the existing kneewall
clause, so the glass and solid claims can never both fire:

> The low panel at the bottom of every bay is glass, the same as the glass
> above it.

Every rule this file already carries. AFFIRMATIVE: the words "solid" and
"skirt" appear nowhere in it, because the noun in the sentence is the noun the
model draws. KNOWN VALUE, never perception. VISIBLE WALLS ONLY -- which is why
47dc11d9 earns it at all, its one door being on hidden wall A.

**EVERY visible bay has to carry a glass kneewall, not just every kneewall
bay.** A door bay has no kneewall SECTION, so "the low panel at the bottom of
every bay" would be a false claim about the doorway, and a false claim in this
instruction is how a doorway gets filled in. Mixed falls back to silence, which
is today's behaviour and no worse.

`python tests/test_gpt_prompt.py`, mutation-tested 4/4. One of those four was
INERT at first and the reason generalises: a MIXED band never reaches the `else`
at all, because `_has_solid_kneewall` is already true, so no test driving
`build_gpt_instruction` can tell the material check from a check that only asks
whether the section exists. The suite asserts `_all_kneewalls_glass` DIRECTLY
for that one case. When an if/else hides half a helper's contract, test the
helper.

**MEASURED AND IT HOLDS** (user, 2026-09-21): generated after the fix and the
kneewalls came back glass. One generation, so evidence rather than proof, but
the sentence is doing its job and 47dc11d9's white skirt did not return.

The underlying weakness is unchanged and is why this is worth re-checking if
anything near it moves: a glass kneewall's only VISUAL cue is a rail with the
same `glassMat` above and below it -- the same thinness this file records for
transoms. The clause is carrying that, not the geometry. If it ever regresses
the move is GEOMETRY, not a longer sentence.

### THE PROMPT SWEEP, and the four things it found (2026-09-19)

`./venv/Scripts/python.exe tools/prompt_sweep.py` prints the instruction for
~38 config x camera combinations, driving the REAL `solveScene`,
`visibleWalls`, `doorSpots` and `roofVisible` out of server.js. Free, no
network, no Puppeteer. Add a clause, a panel type, a roof style or a camera
rule and RUN IT, then read the output -- the thing to look for is a sentence
that is merely TRUE rather than useful, and a claim that quietly stopped being
either. `tools/prompt_sweep/configs.js` is the grid.

**The camera is half the input.** Most of what this builder does is scoped to
the walls in view, so one room shot from the left corner, the right corner and
square-on is three different instructions -- and two of the four bugs below
needed a particular viewpoint to appear at all. A fixture that fixes the
camera cannot find them.

**1. `roofVisible` WAS BEING CALLED WITH A FIELD THAT DOES NOT EXIST.**
`roofVisible(spec.style, ...)` in render3D, and `parseConfig` returns
`{ walls, roof, ... }` with no top-level `style`. So the first argument was
`undefined`, the GABLE branch was dead, and every roof -- gable included -- was
tested against the STUDIO plane. Measured on a gable room with the camera close
in off one side: `false` where the gable test says `true`, so the shingle
sentence was dropped on a roof in plain view. Every assertion in
`test_roof_visible.js` passed throughout, because they all call the function
directly with a style string. **A unit test cannot see its own call site**, and
that is now a structural guard in that file, with the premise (parseConfig has
no `style`) measured rather than recalled.

**2. TWO DOORS OF ONE STYLE COULD DESCRIBE EACH OTHER OUT OF EXISTENCE.** A
`door_t` on the front wall and a plain `door` on a side wall, both sliding,
both in frame -- an ordinary config. `_door_styles` returned
`["sliding_t", "sliding"]` and the `and` join produced:

> Pay very close attention to the 2 doors: they are a sliding glass patio
> door, two glass panels ... under a separate glass transom panel ... **and** a
> sliding glass patio door, two **FULL-HEIGHT** glass panels ...

The same noun twice, the second description denying the first's transom,
inside the highest-emphasis sentence in the instruction. That is the 2026-08-26
transom deletion exactly -- arriving through the JOIN rather than through the
phrase table, which is why the `_t` variants could not catch it. `_door_phrases`
now collapses a style that is in view under more than one variant to the base
phrase minus "full-height ": what is left is true of both. Two genuinely
different styles (a slider beside french doors) are two different objects and
both are still named. 1292 -> 1010 chars on that config.

**3. SILENCE IS NOT NEUTRAL, ONE STEP MORE GENERAL THAN 47dc11d9.**
`_all_kneewalls_glass` only reaches bays that own a kneewall SECTION, so it is
silent on a wall of `fixed_glass` or a wall of `fixed_transom`. Those said
nothing whatsoever about their base, against the same "a sunroom has a solid
band at the bottom" prior that beat correctly-drawn glass kneewalls.
`_reaches_the_floor` adds

> The glass runs all the way down to the floor in every bay.

One solid band, one `solid_panel` bay, or ONE KNEEWALL BAY OF ANY MATERIAL in
view and it is withheld.

**THAT LAST CONDITION WAS MISSING AND IT ERASED EVERY KNEEWALL ON 069494ca**
(user, 2026-10-26). It shipped also covering "any glass-kneewall room with a
door in view", reasoning that glass reaching the floor is true of a glass
kneewall too. It is not what the composite shows: a kneewall bay is a low
panel UNDER A RAIL, and "glass all the way down to the floor in every bay" is
an instruction to delete the rail. Six oper_tk bays with glass kneewalls and
two french doors came back as floor-to-ceiling glass. The worker log's
`GPT instruction:` line showed it in one read. It looked like a french-door
bug because that job was the first with a door IN VIEW beside glass
kneewalls; any door style did it.

Now `_all_kneewalls_glass` SKIPS door bays rather than failing on them, and
the sentence reads "The low panel at the bottom of every **window** is glass"
when a door is in view ("every bay" otherwise, the measured 47dc11d9
wording), so it is still never a claim about the doorway. The test had pinned
the bug as a feature ("a glass kneewall beside a DOOR now earns it"), one
more test that encoded the wrong belief. Mutation-tested 2/2.

**AN UNSPLIT TRANSOM OVER A SPLIT KNEEWALL IS STATED AS ONE PIECE**
(user, 2026-10-26, session 5d4f7c79). Four oper_tk bays, split kneewall,
unsplit transom: the model ran a mullion up through the transom on two of
them. The composite was RIGHT. An operable's meeting stile sits at mid-width
and the split kneewall's mullion sits under it, so the picture has one
vertical line from the floor to the transom rail, and the instruction said
nothing about splits at all. `_transom_one_piece` (bays now carry
`split_kneewall` / `transom` / `split_transom`) fires only when a visible bay
has a split kneewall under an unsplit transom, and states BOTH: the low panel
is two panes divided in line with the centre stile, while the transom is one
single piece. **The transom half alone shipped first and the regenerate lost
the kneewall split too** (same day): "one piece" read as the rule for the
whole window. A sentence that stops a line in one band has to say where the
line stays. Affirmative, no "divider" in it. If it recurs, the move is
geometry (a bolder transom rail), not more words.

**AND AN UNSPLIT KNEEWALL UNDER A SLIDER IS STATED AS ONE PANE** (user,
2026-11-12, session e940d1c9, the same failure run the other way: the
model ran the meeting stile DOWN through an unsplit glass kneewall). When
every visible non-door bay is an operable over an unsplit glass kneewall
(`_kneewall_one_piece`), the 47dc11d9 sentence "…is glass, the same as the
glass above it" (the glass above is two panes split by the stile) becomes
"is glass: one single pane across the full width of the window, under the
window's two sliding halves", plus "the transom … is one single piece too"
when every one has an unsplit transom. Never co-fires with the 5d4f7c79
clause (that needs a split). A fixed window in view keeps the old sentence.

**DOOR TRANSOMS LINE UP WITH WINDOW TRANSOMS, AND THE PROMPT SAYS SO** (same
session, V2: the model made the door_t doors taller and their transoms
shorter than the oper_tk transoms round the corner; the composite had them
level). `_transoms_line_up` adds "The transom(s) over the door(s) … line up
at one height across the whole sunroom" ONLY when it is true by
construction: a door AND a window with a transom in view, EVERY visible
door has one (a plain door beside a door_t would make it false), one
transom height, one wall height, no screen panels (a screen door's transom
sits lower on purpose), and no window whose transom + kneewall pass 60% of
the wall (buildPanel squeezes both to 25% past 70%, and a door keeps its own).

**How these were checked, and the way to check the next clause:** every
saved design and checkpoint (277) run through `build_gpt_instruction` from
six visible-wall sets, before and after, plus the prompt sweep; every one of
the 429 changed prompts differed ONLY by these sentences. The plain-door
false positive was caught by the old two-doors test, not the replay (no saved
design has that mix), so keep both. Real designs top out
at 1,364 chars (cap 1,400). Both sentences are unmeasured against
gpt-image-2. `tests/test_gpt_prompt.py`, mutation-tested 5/5.

**A SCREENED PORCH SAYS INSECT SCREEN, and needed a new argument to say it
safely.** The screen room's kneewall skirt is solid panel / vinyl /
hardieboard and it lives in `screenOptions`, NOT in `wallData` -- so a reader
given only `wallData` cannot tell a porch that is mesh to the ground from one
with a knee-high band across it. `screen_options` is now passed to
`build_gpt_instruction`, `_screen_kneewall_drawn` mirrors scene.html's
`railOnThisWall` (enabled, and either no `walls` list or this wall in it), and
it FAILS CLOSED: no screenOptions means "a skirt may be drawn", because the
claim it gates is the one that must never be made on a guess.

**4. THE INSTRUCTION CALLED A SCREENED PORCH A SUNROOM IN THE MIDDLE.** It
opened "photorealistic screened porch", closed "Change ONLY the drawn screened
porch", and said "panel bay 3 of the 5 across the **sunroom**" in between --
`_door_position_phrase` had the noun hardcoded. A second noun for the same
object is the thing this builder refuses to do with wall NAMES, for the same
reason: it is a noun the model has to map onto the image. It takes the caller's
noun now. The ROOF sentence's own "sunroom" is left alone deliberately and says
so in place -- that is the wording the measured A/B shipped with.

**AND THE SOLID KNEEWALL BAND IS NAMED WHEN IT IS VINYL OR HARDIEBOARD.** The
kneewall clause was geometry only ("keep the sections exactly the height and
position they are drawn") and said nothing about the SURFACE, which is the
wing clause's situation before 2026-09-17 -- and the wing came back flat on a
correctly drawn composite. The courses are the weaker signal of the two: the
band is seen at a grazing angle, and this file already records it measuring
DEAD FLAT before `LAP_SHADE` was retuned. `_solid_kneewall_phrase` appends
`_solid_style_phrase`'s existing measured wording, visible-scoped, and only
when every visible band agrees. **`panel` earns nothing** -- it is the system's
own always-white aluminium with no courses to describe, and describing it is
what the deleted siding clause got wrong.

**MEASURED AND IT HOLDS** (user, 2026-09-21): generated after the fix and the
courses came through. One generation, so evidence rather than proof -- and of
the three clauses confirmed that day this is the one to re-check FIRST if
anything moves, because it rides on the weakest signal in the picture. The
band is seen at a grazing angle and measured DEAD FLAT (luma 209-212, no
course visible) before `LAP_SHADE` was retuned, so a change to that knob, to
the texture, or to the tone pass can quietly take the cue away again while the
sentence still reads correctly.

That deletion is also now told straight in `build_gpt_instruction`'s
docstring. It claimed a PRESERVE clause had replaced the brick one; what
shipped was the deletion, and `_siding_materials` sat unreferenced for a month
while the docstring said otherwise. `_wing_phrase` and `_solid_kneewall_phrase`
do that job per-region now. **A solid TRANSOM on a non-door bay is the
remaining hole** and is deliberately still unnamed: this file already parks it
pending a measurement, and it is the top candidate for the next one.

All five are in `tests/test_gpt_prompt.py`, mutation-tested 10/10.

**A config where the door is not the odd one out is hard even when visible.**
`eaf356c5` had six units, five of them operable sliders. An `oper` draws a
meeting stile at mid-width plus a proud sash frame, so "two glass panels split by
a central stile" describes all six; the door's only differentiators are a 16in
kneewall gap (19% of an 84in wall), a `fw*1.7` stile against the oper's `fw*0.4`,
and a small C-pull. scene.html already warns about this at the door-handle
comment: geometrically an all-glass slider is two panes and a mullion, i.e.
identical to two fixed windows. The threshold plate this section used to
recommend as the next move is now DRAWN (see above), which removes that
ambiguity at the floor: a window never has one.


**THE ROOF IS THE SAME RULE AS THE DOOR (2026-09-08).** The instruction ended
with "Make sure that the sunroom roof is done with shingles matching the house",
unconditionally, in the LAST position -- the highest-emphasis slot in a short
instruction. Session 819de3bc is a screened porch on a raised DECK: the camera
stands on the lawn well below the eave, so the composite drew the roof exactly
right, which from there means EDGE ON -- a fascia line and no roof surface at
all. You cannot shingle a line, so the model manufactured a surface it could
shingle (a full hipped roof rising into what the composite drew as sky) and
absorbed the adjacent SOLID WING to make room for it. The raw `gptout-` output
confirms the model did this, not the re-lock.

`roofVisible()` (server.js, module scope, beside `visibleWalls`) answers it from
the solved camera, and `build_gpt_instruction` drops the sentence on False.
Four things about it:

- **The test is which SIDE of the roof's plane the camera is on**, not whether
  the eave is above eye level. A studio slopes towards the viewer, so on an
  ordinary ground shot the plane extrapolates below the camera and the roof IS
  visible. Raise the room onto a deck, or onto a second storey, and the same
  plane passes overhead. It follows that a CLOSE ground-level shot also hides
  the roof, correctly: a 12ft-deep studio with a 3ft rise crosses a 5.5ft eye
  10ft in front of the eave.
- **The rise comes from scene.html**, not server.js, because it is fitted
  (`riseScale` / `fitScale`) after the camera solve. scene.html reports
  `roofRise` and `roofDrawn` on `window.__result`.
- **`roofDrawn` is false for under-existing and single-wall nooks**, where
  `buildRoof` is skipped entirely. The prompt demanded shingles on those too.
  under_existing is ALSO decided from the config, so a harness gets it right
  with no renderer.
- **The roof sentence also says the edges overhang** ("Its edges overhang
  past the walls below, as drawn in the composite."; user, 2026-11-05,
  cb14c8bc: gable renders came back with the roof flush on the frame).
  Walled rooms only: a patio cover's prompt is already at the length where
  renders went see-through. Unmeasured against gpt-image-2. If overhangs still
  vanish, the next move is GEOMETRY (`OH` is only 0.45 ft), not more words.
- **It FAILS OPEN.** Only an explicit False drops the sentence; null (older
  renderer, harness, unsolved camera) keeps today's wording. The gable branch
  over-reports deliberately -- which way the ridge runs is scene.html's
  decision and server.js does not know it, so all four slopes are tested.

**THE GABLE/WING ACCENT IS NOW NAMED (2026-09-17).** This was parked above with
"measure whether it survives now" — and it does not. A screen room's wings came
back SOLID on a real generation whose instruction says nothing about them
anywhere; only the patio cover's wings and gable were ever described.

The composite is NOT at fault: `buildWing` fills a screen wing with `screenMat`,
a dark unlit mesh, quite distinct from the lap-coursed panel a solid wing gets.
So the model is not missing the pixels, it is overriding them with a prior about
what sits under a porch roof. Same shape as the door WIDTH bug, same fix — state
the fact the config knows and the prior has nothing left to correct.

`_wing_phrase()` emits ONE affirmative sentence, ~97 chars:

> The accent panel above the wall panels is charcoal insect screen, the same as
> the walls below it.

Every rule this file already carries. KNOWN VALUE (`gableGlass.glassType`, never
perception). AFFIRMATIVE — "not a solid panel" would put `solid panel` in the
sentence, which is how hinged doors got painted over sliding ones. VISIBLE WALLS
ONLY, because naming what has no pixels is an instruction to invent it. NO SHAPE
WORD: triangle vs trapezoid depends on the transom, the composite carries it,
and a noun the model must map onto the image is one it may draw instead. The
right wall: a STUDIO carries it on A/C, a GABLE on B, mirroring scene.html's own
`isGable`/`hasWing` gating.

It is placed BEFORE the kneewall/door pair and never between them — the bay
where the kneewall band stops IS the door's bay, and those two facts identify it
only while adjacent.

**Silent when it cannot say something true of every visible wing**: a hidden
wing, a MIXED room (which would need a wall NAME — forbidden, the visible walls
already partition the picture), or a wall that carries no wing for its roof
style. That is exactly today's behaviour and no worse.

MEASURED AND IT HOLDS (user, 2026-09-21): a screen room generated after the
fix came back with screen wings, not solid ones. One generation, so evidence
rather than proof. If they ever come back solid again the move is GEOMETRY,
not a longer sentence.
`node tests/test_roof_visible.js`, `python tests/test_gpt_prompt.py`.

**A GLASS WING GETS NO SENTENCE, AND A ROOM WITH NO TRANSOM IN VIEW SAYS SO**
(user, 2026-11-05, cb14c8bc). A studio whose front wall was four full-height
sliders came back with a transom row (and split transoms) across it. Nothing
was carried over from the gable version: the composite had none, the door
phrase said "full-height", and the worker log's instruction was right. The
trigger was "The accent panel above the wall panels is glass", which read
without a location is a transom row. Glass is what the composite shows and
what the model draws anyway, so for a GLASS wing the sentence carried no fact
and is gone; screen and solid wings keep theirs (each fixed a measured
failure). And when no visible bay has a transom, the floor sentence becomes
"The glass in every bay is one piece from the floor all the way up to the top
of the wall." Unmeasured against gpt-image-2.

**A STUDIO ROOF IS USUALLY GRAZING, AND THE EAVE HAS TO CARRY IT (2026-09-13).**
A studio slopes TOWARDS the viewer, so its plane passes close to a standing eye.
At 5.4ft you must be roughly **twice the room's DEPTH** back from the house
before any roof surface projects at all:

```
 room depth   min distance from the house wall
    10 ft       20.1 ft   (~2.0x the depth)
    12 ft       22.1 ft   (~1.8x the depth)
    16 ft       26.1 ft   (~1.6x the depth)
```

Inside that line the whole roof IS the eave, seen edge-on — and `buildRoof`'s
studio branch drew NOTHING there, because the 2026-07-21 "tan line" fix deleted
the front fascia on the reasoning that "the unlit dark roof plane and its
overhang already give the eave its edge and depth". Correct whenever there is a
plane to see; it assumed that away. The composite handed gpt-image-2 a two-pixel
white line and it faithfully painted a two-pixel white line.

`camAboveRoofPlane()` (module scope, beside `buildRoof`) answers how far the
camera sits above the plane, and under `ROOF_GRAZING_FT` the branch draws a
vertical fascia band plus a soffit — vertical because grazing compresses depth to
nothing and leaves height alone, and a soffit because `shingleMat` is DoubleSide,
so without one the eave's underside is dark asphalt. Still NO board when the
plane is in view: measured, 0 pixels change on a clear camera, 8,377 on a grazing
one. `node tests/test_roof_grazing.js`.

**Session `fa592874` is the case, and it is a CAPTURE bug, not a config one.**
Same photo, same config, two captures ~55px apart:

```
                  BRASWELL (bad)      braswellsurface (good)
 camera            19.46, 4.25, 20.01  24.66, 6.79, 26.62
 eye height        4.25 ft             6.79 ft
 mean reproj err   4.66 px  <- LOWER   5.54 px
 plausibility      0                   0
 studio roof       1.4 ft UNDER it     2.3 ft above it
```

Three defences all passed it: the BAD solve has the LOWER reprojection error;
`plausibilityPenalty` only guards eye height below **1 ft**, so 4.25 scores zero;
and auto-fit failed closed because the base error was already too low to beat its
`0.6 x base` gate. **The ground flags are the camera height** — moving the single
far-left flag (point 6, "Bottom AB") to the good capture's position accounts for
2.24 ft of the 2.54 ft gap, while all four house corners together move it 0.27 ft.
That flag sits 21.5 ft from the camera against 11.5 ft for the other, so a pixel
there buys twice the world distance. Pinning the height and re-solving shows the
error landscape is nearly FLAT for that capture (4.5ft 14.2px, 5.5ft 18.7px) and
a real bowl for the good one (6.5ft 8.4px) — those clicks simply do not constrain
the vertical. A camera-height control was designed and REJECTED (user: it would
confuse salesmen); the eave fix is what makes the render robust instead.

> **A renderer test that `require`s server.js CANNOT FAIL without a guard.**
> server.js installs `uncaughtException` / `unhandledRejection` handlers AT
> IMPORT so one bad render never kills the renderer. A test inherits them, so a
> failed top-level assert is LOGGED and swallowed: the process exits 0 and the
> runner prints PASS. Found 2026-09-08 by mutation-testing -- two mutations came
> back MISSED against a test that looked fine. `test_roof_visible.js` and
> `test_pose_parity.js` now re-register a handler that calls `process.exit(1)`;
> any new test requiring server.js needs the same. Tests that read server.js as
> TEXT (`test_visible_walls.js`) are unaffected.

- **The gpt instruction is SHORT, and grows only by CONDITIONAL clauses.**
  `build_gpt_instruction()` states KNOWN VALUES from the config; it never asks
  the model to perceive or judge. That distinction is the whole lesson: naming
  the frame colour worked, the old siding clause ("match the house, unless
  brick") failed and was deleted, because perception + condition + negation is
  the shape this model's adherence degrades on.
  - **kneewall clause** (2026-08-25, gated on the config having one) — worked.
  - **door clause** (2026-08-25, gated on the config having one) — names the
    style from `GPT_DOOR_PHRASES`.
  - **`GPT_DOOR_PHRASES` vs `DOOR_STYLE_EMPHASIS`: two tables on purpose.**
    scene.html draws different door hardware per mode, so the words must match
    the pixels the model is actually looking at. Under `gpt` a sliding door gets
    a bold central stile and a small dark C-SHAPED pull; the leaf frame, kick
    rail, threshold and long vertical bar pull are all kontext-only.
    `DOOR_STYLE_EMPHASIS` still describes the kontext composite and is correct
    there. Both are AFFIRMATIVE-ONLY — including "not a hinged entry door" once
    DOUBLED that noun and the model painted hinged doors (2026-07-12).
  - **A door WITH a transom is its OWN phrase, keyed `<style>_t`** (2026-08-26).
    `GPT_DOOR_PHRASES["sliding"]` says "two FULL-HEIGHT glass panels", which is
    affirmatively wrong over a transom — the door's glass stops at its head rail
    — and it arrives under "Pay very close attention to the door", the highest
    -emphasis sentence in the instruction. `_door_styles` used to collapse
    `door` and `door_t` onto the same style key, so on a real tan job the model
    did exactly as told, ran the glass to the top, and DELETED a transom the
    composite had drawn correctly. Only screen doors kept their panel type as
    the key, which is why `screen_door_t` was the one entry in that table that
    mentioned a transom at all.
    The fix is a separate phrase, not the old phrase plus a correction: leaving
    "full-height" in and appending "…but there is a transom" is perception +
    negation, the shape this model degrades on. `_door_styles` falls back to the
    plain style key where no `_t` variant exists, so french/entry/storm keep
    today's wording — their phrases make no claim about panel height, so there
    is nothing for a transom to contradict. `tests/test_gpt_prompt.py` pins that
    `door_t` never emits "full-height" and that plain `door` still does.
    **The transom is "its own ... the same width as the door and framed off
    from the transoms beside it by the posts"** (d1ad538b, 2026-11-03). It
    used to say "spanning the full width", which the model read as the WALL:
    the door's transom and the fixed pane's beside it came back as one long
    pane with the post gone. Not "as wide": "wide" is banned in the sliding
    phrases (2e71aae7). Unmeasured against gpt-image-2 until the next
    `door_t` generate.
  - **Transoms on NON-door units still have no textual anchor**, and their only
    visual one is the divider rail — `fw * 1.3` ≈ 2.6in against the `fw *
    SIDE_FW * 2` ≈ 8in vertical bands beside them, and a glass transom over
    glass is the SAME `glassMat` above and below that rail. That rail's width
    was tuned for Canny, where edge contrast was the whole signal; nobody
    re-checked it after the switch to a model that reads pixels. Unmeasured —
    score it with `tools/comp_only.py` before widening the rail or adding a clause.
  - entry/storm doors have NO door-specific geometry in the composite, so for
    those the text is the only thing carrying the door.
  - `tests/test_gpt_prompt.py` caps the length and pins all of the above. Three bumps
    on 2026-08-25 (480 → 620 → 780). A fourth should trigger re-running the
    short-vs-long A/B, not another bump: the 1900-char Kontext instruction
    measurably LOST that comparison.
- **A 3-wall room needs the `"ABC"` position table** (fixed 2026-09-01).
  `WALL_POSITION_BY_COMBO` had exactly two entries, AB and BC, so a 3-wall room,
  which has all three ids, fell into BC. The prompt came out with wall A dropped
  entirely, B called the left side wall and C called the front wall, both wrong,
  plus a gable sentence saying the ridge ran across the view while `scene.html`
  drew the gable pointing at the camera (`gableOnFront = cSpec.wall_id === "B"`,
  which is true for ABC). The prompt stated the opposite of the pixels.
  - `"ABC"` is only ever explicit, never inferred. The wall set cannot tell a
    3-wall capture from a 3-wall room photographed as a 2-wall L, since both have
    A, B and C but the L renders one pair, so guessing would describe three walls
    over a two-wall composite. The renderer knows which it drew and reports it,
    and `tasks.py`'s combo reconciliation now accepts `"ABC"`. That is what makes
    this robust while the frontend still sends a 2-wall combo for a 3-wall room.
  - ABC follows the AB branch for gable orientation, because for a 3-wall room
    `cSpec` is wall B, so the gable end faces the camera.
  - `python tests/test_prompt_builder.py` pins it. It was mutation-tested:
    reverting `_resolve_combo` makes it fail and print the broken prompt.
- **Roof only gets its own noun and one affirmative clause.** See the roof-only
  section below. It is the one style whose subject is not an enclosed room, so it
  is the one where the model's prior works against the composite. Not measured
  yet, so A/B it with `tools/comp_only.py` before trusting it.
- **ACTIVE MODEL (2026-08-20): `openai/gpt-image-2`** via `FLUX_REPAINT_MODE=gpt`
  → `run_gpt_image()` (`replicate_service.py`) + `build_gpt_instruction()`
  (`prompt_builder.py`). Replaced the whole FLUX Kontext family after a measured
  head-to-head — see `docs/HANDOFF.md` session 8. Everything below about kontext
  is the PREVIOUS architecture, kept as a fallback path.
- **Follow-up edits (`/generate/refine`)**: the salesperson types a change in
  plain words on the editor ("make the kneewall match the house") and the CURRENT
  RENDER is fed back to the model, so only what was asked moves. gpt-image redraws
  the WHOLE frame per call, so `restore_unchanged()` puts every pixel the edit did
  not touch back from the previous render — without it a chain of edits visibly
  softens the parts nobody asked about (that was the "ghosting"; it is the model's
  generation loss, not compression).
  **Its mask is STRICTLY BINARY and must stay that way (2026-08-23).** Every output
  pixel comes wholly from the new render or wholly from the previous one. The earlier
  feathered mask left 6.6-14.3% of every real frame at partial alpha (measured over 12
  refine steps across 4 sessions), and averaging two independent generations of the
  same scene IS the doubled, see-through structure it was meant to prevent — the
  anti-ghosting code was causing the ghosting. It now also bails out (shipping the
  model's output untouched) on an aspect change, a global offset detected by phase
  correlation, no coherent changed region, or >60% coverage: one clean generation
  always beats a blend of two. **And a SCATTERED change** (user, 2026-11-05,
  cb14c8bc: blotchy, jagged siding after every touch-up): the model redraws
  the frame a pixel or two off, so the mask became strips along every siding
  course and window edge, and splicing them gave a striped patchwork. A real
  edit is a SOLID shape, so `solidity` (mask area / its 31px close, on a
  640-wide copy) under 0.8 passes the output through. That session's four
  touch-ups measured 0.53-0.70 (covering 15-37%); a band or a line is ~1.0.
  Cost: a pass-through refine is one full generation deep, so chained
  touch-ups soften again where the change was scattered. A binary mask also makes CHAINING lossless, since
  pixels outside an edit come back bit-identical.
  **Scope:** refine is for what the CONFIG cannot express — lighting, surroundings,
  clutter. For materials, colours, doors or layout, change the config and re-generate
  (the editor's Tweak button): the composite is deterministic and the render stays
  exactly one generation deep, for the same one model call.
  **Refines must keep the RENDER's resolution.** `composite_bytes_masked` takes a
  `reference` argument: the default ("base") scales the top image down to the
  base, which is right for the canny path (the photo is the truth being
  protected) and was silently halving every refined render — the re-lock passes
  the refined render as `top` and the RESIZED HOUSE PHOTO as `base`. Measured on
  session 530bae44: render 1 was 1024x768 (FINAL_UPSCALE), every refine after it
  512x384, and the chain visibly softened — reported as "faint overlaps between
  consecutive generations". The refine now passes `reference="top"`. Note
  restore_unchanged was NOT at fault: renders 2 and 3 were 83.5% bit-identical,
  exactly as a binary mask should give. Note also FINAL_UPSCALE runs on generate
  but not on refine, so a refined render is still native, not 2K.
  Check: `python tests/test_restore_unchanged.py`. Async (Celery
  `refine_render_task` + polling) because the edit takes ~128s and a held-open
  request that long is lost to a phone locking. Results APPEND to `render_urls`;
  every version stays in the gallery. Optional migration:
  `ALTER TABLE configurations ADD COLUMN refine_status text, ADD COLUMN refine_error text;`
  — works without it (completion is detected by the render list growing), but
  failures can't be reported.
- **Active model (2026-07-13): `black-forest-labs/flux-kontext-pro`**, image
  EDITING selected by `FLUX_REPAINT_MODE=kontext`. The 3D composite goes in as
  an actual image; `run_flux_kontext()` (`replicate_service.py`) sends a SHORT
  instruction (`build_kontext_instruction()`, `prompt_builder.py`) because the
  config lives in the composite's pixels, not the text — don't paste the long
  wall-description prompt into it, instruction adherence degrades. `scene.html`
  is mode-aware via `payload.repaintMode` → module var `GLASS_STYLE`: kontext
  gets photoreal reflective glass + white handles; canny fallback keeps the old
  low-reflection glass + dark unlit handles (edge contrast, not realism).
- **Fallback: `flux-canny-dev`** (edge/ControlNet), `FLUX_REPAINT_MODE=controlnet`.
  Canny edges lock geometry but NOT material identity — every seed re-guesses
  glass/solid/transom from global text, which is why canny hit a config-drift
  ceiling no amount of prompt tuning could close.
- **`flux-fill` inpaint**: disregards the composite entirely — never use for
  config fidelity.
> **DROPPED (2026-09-01): model fine-tuning of any kind.** A paired-LoRA plan
> once called for collecting ~50 photographs of real customers' finished jobs as
> training pairs. It is not being pursued and no training data is kept. The
> product does not need it: `gpt-image-2` holds the drawn layout without it, and
> a dataset of customers' homes is a liability nothing here was ever going to
> repay. Do not reintroduce a training corpus built from customer photos.
- **Render consistency** (all variations usable): under canny the levers were
  guidance/scale, prompt/composite clarity, and the over-generate+filter
  (`app/judge.py`, now fixed — see `.env` note). Under the live `gpt` mode the
  composite's own realism (glass tone, geometry) matters more than any prompt
  tuning. The canny/kontext sweep and A/B scripts (`tune_consistency.py`,
  `ab_kontext.py`) were removed 2026-10-29; `git log` has them. Full notes in
  `docs/TODO.md`.

### Screen rooms (`2_inch`)

**SCREEN MESH, 2026-10-28 (user: "black slates", "looks cartoony", walls
"flat" in 3D).** The VIEWER now draws `screenMat` (tagged `isScreen`, inert in
the composite) as lit charcoal `0x0b0c0e` at 0.72 opacity with the glass
Fresnel hook at full diffuse (`glassFresnel(m, 1)`), no depth write: walls at
different angles to the sun now differ and the far walls' posts show through.
0.55 / `0x1a1d21` read as pale glass. The COMPOSITE is unchanged (an opaque
dark screen is what keeps the model drawing a wall); instead the gpt
instruction says "The wall panels are fine charcoal insect screen mesh: thin
and partly see-through, so the inside of the porch shows softly through it"
on every screened porch. **Unmeasured against gpt-image-2**; if a porch
comes back with no screen at all, cut that sentence first.

**A SCREEN POST'S OFFSET GOES TO THE OUTSIDE** (same day: a post ran down
through the kneewall on wall A and stopped behind it on the front wall).
`postDZ` returned a fixed local `+0.03` for screens, outside on some slots and
inside on others (the `outwardZ` trap); it is `out * 0.03` now, and the screen
wing mullion `outwardZ * 0.05`. `node tests/test_screen_post_kneewall.js`
rays at every divider from outside all three walls (mutation-tested: the old
offset fails on the front wall).

**A SCREEN GABLE/WING IS RAISED ONLY BY THE ROOM TRANSOM, NEVER A DOOR'S**
(user, 2026-10-28). The rule: room transom on = the flat base under the
gable/wing (trapezoid/pentagon) is the transom height; off = a triangle,
however tall the wall. scene.html's screen branch read the reference wall's
transom with `wallTransomFt`, which counts `screen_door_t` (the foot left over
above a 7ft door), so an 8ft front wall with a door turned a studio's wings
into trapezoids in the composite and the 3D view while the 2D drew triangles.
Door units are filtered out there now. `node tests/test_screen_door_wing.js`
reads the renderer's own header-align log (mutation-tested).

**THE RAIL UNDER A SCREEN GABLE/WING CAN BE TURNED OFF** (user, 2026-10-28).
`screenRoom.gableRail`, ONE flag for the whole room (user's choice, not per
wall), toggled by "Frame under the wings/gable" in the Gable/Wing Screen panel.
Absent = the rail, so every older draft is unchanged; `screenOptions` carries
`gableRail: false` ONLY when off, so no existing design's render key moves.
Off, each bay's screen runs straight up into the gable/wing as one opening:
scene.html's `openTop` turns the wall's top rail into a strip of `screenMat`
(the panels' mesh stops one frame under `unitH`, so dropping the rail alone
would leave a gap) and runs every post up to `unitH` to meet its mullion; the
2D swaps the top frame strip for mesh, runs the dividers up through it, and
drops the edge lines on both sides of the joint. Screen rooms only (glass
rooms were not asked for), never under a SOLID gable/wing (the toggle hides),
and a wall carrying no gable/wing keeps its rail. **The 2D mesh strip runs 2px
under the units on purpose**: two anti-aliased edges sharing one pixel row let
the frame colour through as a light hairline at 1.25x (measured by painting
the wall body red). Not described to the AI in the prompt; unmeasured against
gpt-image-2. `node tests/screen_gable_rail.test.mjs`,
`node tests/test_screen_open_gable.js` (mutation-tested).

**A SCREEN ROOM CAN HAVE A GLASS STORM DOOR** (user, 2026-11-09).
`ScreenUnitType` is `"screen" | "door" | "storm"`. The tap on a unit still
toggles screen <-> door only; a storm door is RARE, so it is NOT in the tap
(user, 2026-11-09, reversing a same-day three-way cycle): each door on the wall
gets a "Screen door | Storm door" switch under the drawing. Every LAYOUT rule asks `isScreenDoorUnit` (36in
leaf, no kneewall/handrail/chairrail across it, unit count), never `=== "door"`;
only drawing and price tell them apart. **Price: `screenDoorCharges`** -- the
first door is in the room's price, each later one is an Additional Screen Door
($1,402), and a storm door takes its additional charge away and bills Storm
Door ($2,655) instead: additional = doors - 1 - storms. A room whose ONLY door
is a storm door gets no credit for the included screen door. The renderer gets
a storm door as a glass `door`/`door_t` panel with `door_style: "storm"` and a
transom of material `"screen"` (scene.html draws that transom as mesh; no glass
room sends it, so their composite is unchanged). The 2D draws it as glass in a
frame with a short sideways lever. `tests/unit_type_widths.test.mjs`.

**CHANGING A UNIT'S TYPE KEEPS THE PINS, ON BOTH ROOM TYPES** (user,
2026-11-09). A unit that becomes a door (screen), or an entry/storm door
(glass), or stops being one, is UNPINNED and takes its 36in or the share;
every other pinned width stays and the unpinned units share the rest. Screen:
`setScreenUnitType` + `shareScreenWidths` (a 60/8 wall whose 60 went to a door
used to read 36/8, 44in of 68). Glass: `relayoutGlassWidths` now returns
widths AND locks and is the one path for all six callers (it re-split the
whole wall evenly whenever the wall had an entry/storm door, so any type
change threw every typed width away; typing a width also gave the door a
share). A pin keeps its own STRING, so "" mid-delete stays "". Mutation-tested.

**A door does not consume the ≤48in panel rule — it changes the unit COUNT**
(user rule, 2026-08-31). A screen door is a fixed 36in leaf, so only what is
LEFT of the wall gets divided into panels. Counting units as `ceil(width / 48)`
before knowing about doors made a 96in wall with one door come out `[36, 60]`:
two units, one a foot over the maximum. It must be `[36, 30, 30]`.
`unitCountFor()` + `relayoutScreenUnits()` in `useConfigureState.ts` are THE one
implementation, used both when the width changes and when a unit is toggled into
a door, because those two disagreeing about the same wall is exactly the drift
this replaced. **A door keeps its position along the WALL, not its index**: the
first version appended the new panel at the end, so a door on the right of a
two-unit wall became the middle of three. Each door's index is rescaled to the
new unit count, so an edge door stays on its edge. Hand-locked widths still win: restructuring only happens in
auto-divide mode. `node tests/units.test.mjs` sweeps 40-400in against 0/1/2
doors and asserts doors are exactly 36, no panel exceeds 48, and the widths sum
to the wall.

**THE PANEL COUNT IS AUTO BY DEFAULT AND THE REP MAY OVERRIDE IT** (user,
2026-09-17). `ceil(remaining / 48in)` is right nearly always, but how a porch is
divided is also a LOOK — matching the screen bays to the house's windows, or to
the room next door — and the rep is standing in front of it. `unitCountFor` takes
an optional override with the SAME shape as `roofOnlyPostCountFor`: a string on
the wall (`unitCount`), EMPTY means auto, and anything that is not a positive
number falls back to auto, so a half-typed or cleared box can never silently
restructure a wall.

Four things it deliberately does NOT do:

- **It does not opt out of the door rules.** The override only picks the COUNT;
  the wall still goes through `relayoutScreenUnits`, so doors keep their fixed
  36in leaf and their position along the wall. Choosing how the glass is divided
  is a different question from where the doorway is.
- **It never drops below the door count**, because a door IS a unit and a lower
  number would delete one the rep placed. Floored at `max(asked, doors, 1)`.
- **It ALLOWS panels over 48in** — that is the point — and says so in one line
  under the stepper. It is the one consequence the rep cannot see by looking at
  the drawing.
- **It survives a width edit.** `applyScreenDim` passes `w.unitCount`, so
  re-measuring a wall re-shares the widths and KEEPS the chosen count.

Locks are dropped when the count changes: `unitLocked` pins widths to unit
INDICES, and changing the count is exactly when those indices stop meaning what
they meant. Nothing else needed a migration — `serializeForDraft` is a whole
-state JSON round trip, so an old draft simply has no `unitCount` and reads as
auto. `node tests/units.test.mjs`, which also carries a STRUCTURAL guard: the
way this breaks is a NEW caller of `relayoutScreenUnits`/`recalcScreenUnits`
that forgets the third argument, silently putting that path back on auto while
the rep's number sits in the state doing nothing. The check reads the hook as
text and fails if any call site passes fewer than three arguments;
mutation-tested.

### THE 2D WALL DRAWINGS LINE UP (audit, 2026-10-15)

**THE LOOK: an architectural elevation, second pass (2026-10-15).** A first
restyle (reflection streaks, textured mesh, gradient frames) was REJECTED
("stick with what we have"). The user then asked for another pass that is
"presentable" but "doesn't have to be that advanced": that is
`components/configure/canvasLook.ts` + `RakeFrame.tsx`. Flat frames with a
1px edge line round every opening, quiet glass (one tint, slightly lighter at
the head, no streaks), WARM-WHITE solids (`look.SOLID`, user: "more white like
we end up having in most sunrooms", replacing tan), plain charcoal screen, a
square outer frame with an outline ring and a soft shadow. **Surfaces only:**
every size is computed exactly as before, and the edge lines are BORDERS
(inside the box in RN layout, so nothing moves, and pixel-snapped).

- **THE GABLE/WING FRAME MATCHES THE WALL FRAME** (user: it read thinner).
  The wall's VISIBLE frame is more than its divider: every glass unit has a
  3px transparent border (`UNIT_BORDER`) the frame shows through, so a divider
  reads `frameWidth + 6` and the perimeter `CANVAS_PADDING + 3`. Gable
  mullions are drawn at that width (+2 for their edge lines), and the rake
  (`RakeFrame`, an SVG polyline along every edge but the bottom) at the
  perimeter's. Screen rooms have no unit border: perimeter `PADDING_PX`,
  mullion `DIVIDER_PX`, each +edge lines.
- **THE GABLE'S VERTICAL SIDE MEMBERS ARE CSS BOXES, NOT SVG STROKES**
  (user, 2026-10-20: the right side sat a pixel or two off the wall below).
  A stroke centred on the edge anti-aliases at an in-between zoom (90%, 110%,
  125%) while the wall frame is a box that snaps to device pixels; measured 1
  device px apart at 0.9 and 1.1. RakeFrame now draws each vertical as a
  `member`-wide box, outline outside and edge line inside, like the wall's.
  **The sides have their OWN clip, the shape's polygon with its vertical
  edges pushed 8px out** (user, same day: the dark outline ran up the left
  side of the gable and stopped short on the right). The shape clip is
  anti-aliased and the wall's frame is not, so on a half pixel it shaved the
  side's 1px outline: measured 163 left vs 192 right at 90% zoom, now equal
  to the wall's outline at every zoom and offset swept (0.9-1.5x, 4 widths).
  **A typed END frame widens the gable's side** (`ends` / `endExtraPx`, both
  builders), as a typed between-frame already widened its mullion.
  **The WHOLE gable remounts when anything in it changes** (a JSON key on
  GableGlassShape's root, both builders): a thin light line in a pane that
  "comes and goes on its own" (reported twice) is a stale clip-path paint.
  Neither headless Chrome nor the GPU browser pane reproduced it, including
  mid-drag; keying only the glass layer on pane positions (the first fix) did
  not end it. If it is reported again, get the browser zoom and what was just
  changed, and consider drawing the gable interior as one SVG.
- **The rake must be clipped to the SAME polygon as the shape**, not just its
  SVG rectangle: a stroke of 2w centred on the edge shows w inside only if the
  outer half is cut by the slope. Clipped to the rectangle, the frame spilled
  outside the gable and the outline ran down the middle of the member (seen
  on the first render). One point list (`look.gablePoints` -> `look.polygon`)
  feeds both the clipPath and the rake.
- **THE WALL AND ITS GABLE ARE ONE FRAME, with no line between them** (user,
  same day). Three things, each of which showed on its own: the wall's
  outline is INSET (inset box-shadows), like the rake's outer line, so the
  sides run straight up (an outer ring left the wall 1px wider each side); the
  outline is OPEN at the top when a gable or wing sits on it
  (`frameBody(color, openTop)`), or it ruled a line across the joint; and the
  glass wall tucks 1px UNDER the gable (`marginTop: -1`, which the screen
  builder always had), because the gable's clip-path softens its own bottom
  row and the page showed through as a white hairline at 2x.
- **A GABLE MULLION RUNS INTO THE RAKE** (user, iPhone screenshot, same day:
  the mullion stopped at a line under the slope). The rake is TWO layers:
  `layer="edge"` (the inner edge line) is drawn UNDER the mullions and the
  band + outline OVER them, so the mullion covers the edge line where it
  crosses and the band covers the mullion's top. The edge line then shows
  only between panes, the way the wall's glass edges do. The test pins the
  draw order.
- **EVERY GABLE MULLION IS THE WIDTH OF THE POST UNDER IT, MEASURED** (user,
  same day: "vertical wall frames should not go up into skinnier/wider gable
  frames"). A pixel audit of 27 gable/wing layouts (fw 4/7/11, typed frames,
  uneven/odd/even units, wings, pentagons, solids, screens, three colours) at
  1.25/1.5/2/3x found and fixed four things, now 0 mismatches at every zoom:
  - **Typed frames did not carry up.** A typed frame widens the wall divider
    (`framePx`) but the gable mullion stayed standard. `dividerExtraPx` passes
    each divider's typed width up, ONLY when the panes sit on the units (the
    same array, `gableDivXPositions === unitDivXPositions`).
  - **Screen mullions were 1px off.** They were CHILDREN of the mesh panel,
    and absolute children sit inside a parent's border; the mesh's 1px outline
    shifted every one. The mesh is a background SIBLING now.
  - **Edge lines drawn as the mullion's own borders rounded differently** from
    the wall's (which are the glass's borders): 1 device px narrower at 1.25x.
    `GableMullion` builds it like the divider: a plain strip, edge lines as
    borders on the glass side.
  - **The wall's right frame was not the padding.** Each unit was rounded on
    its own and the error piled into the right-hand frame (12/13/16px against
    14 on the left), so a gable side, always true, stepped over it.
    `fillPx` (wallCanvasMath) rounds cumulatively so the units fill the row
    exactly. Left and right frames are now identical in all 40 walls.
  Measure from PIXELS, not boxes: what the eye sees includes the unit's
  transparent border and the glass edge lines, and the DOM says neither. And
  check the sampler on raw pixels before believing a constant offset: three
  "mismatches" this round were the measuring script (drop shadow, blended
  outline pixels), not the drawing.
- **ONE GLASS GRADIENT PER WALL, peak to floor** (user, 2026-10-15). Each
  pane used to carry its own light-to-dark, so a transom over a window over a
  kneewall pane restarted three times and read as stripes. Glass from outside
  is a mirror: the head of a wall reflects sky, the bottom yard and shade, and
  every pane in a wall is one plane, so it is one reflection with frames over
  it. `look.glassSlice(t0, t1)` gives a pane exactly its slice (exact colours,
  no background-position, so html-to-image renders it the same); PanelUnit
  gets `glassSpan` and the gable `glassTotalPx` from `gableHeightsPx`, the one
  helper both use for the gable's height. Range widened to #dde9f1 -> #b1c8d8
  because spread over a whole wall the old one barely read. `look.glass` is
  the full gradient, for a pane with no wall around it.
- **THE ROOF MEMBER SITS ON THE SLOPE AND OVERHANGS** (user, 2026-10-17:
  the rake ran down inside a wing and pinched its thin end, and stopped dead
  at the wall corner). `eaveBands` (canvasLook) turns each SLOPED edge of the
  gable/wing outline into a band of the frame's width (measured square to the
  slope) sitting OUTSIDE the panel, carried past the wall's LOW corner by
  `eaveOverhang` (~9in at the drawing's scale, 1.25-2.5 frame widths) with
  plumb cuts. A wing stops at the house; a gable's two bands meet at the peak
  and both low ends overhang. `RakeFrame` still draws the VERTICAL edges inside
  the clip; the band is an unclipped SVG beside it, so the shape's box reserves
  `eaveTop` above it and the overhang hangs past the box's sides. The band's
  underside is the light panel edge over the panel, nothing over a corner
  post or the wall's top frame (it ruled seams there), and the dark outline
  under the overhang. Second pass, same day (user): the band is DROPPED half
  a frame onto the panel, because sitting exactly on the slope it met each
  wall's top corner at a knife point; the shape box is `zIndex: 1` so the band
  laps OVER the wall rather than tucking behind it. And a gable's two slopes
  are drawn as ONE polygon and one outline: two polygons sharing the peak
  edge left an antialiasing sliver of white there. Both builders,
  `tests/wall_canvas_lines.test.mjs`.
- **SCREEN GABLES AND WINGS ARE BUILT THE WAY THE SCREEN WALL IS** (user,
  2026-10-28: "make sure everything's smooth ... all frames going from walls
  to gable or walls to wing line up"). Measured at 1/1.25/1.5/2x over 12
  screen layouts (driven through puppeteer against the mock, crops read pixel
  by pixel). Four fixes:
  - **A grey line across the side posts at the joint.** The shape ends on a
    half pixel inside the wall's top row, and the mesh's bottom border under
    the side bled through the clip (208 -> 170 at 2x). RakeFrame's side clip
    runs 1px past the bottom and a frame-coloured FOOT, drawn behind the side
    from 1px above the bottom, fills that row. Shared, so glass gets it too.
  - **The side's inner line was light** (look.EDGE on the frame-coloured side,
    168) where the wall shows the mesh border (71): a step on both sides.
    Screen rakes pass `look.MESH_EDGE`.
  - **The plumb cut sat half outside the band's end**, faint beside the side's
    crisp CSS outline, so a wing's house end showed a break in the outline.
    Cuts are drawn half a pixel inside. Shared.
  - **Mullions a device pixel narrower than the post below at 1.25x.** NOT
    snapping, and not the clip (both tested): a post's edge on a fractional
    device pixel is antialiased in both, and that partial pixel blends with
    whatever is painted under and after it. The wall is body (frame), pane,
    divider (frame), pane; the gable was one mesh sheet with strips over it.
    `paneRow` is now the wall's exact structure and paint order. Two other
    orders were tried and each left SOME post a pixel off (an empty gap; a
    second post layer on top, which also doubles the edge). Only a SOLID fill
    lays posts over itself (`postRow`). What is left at 1.25x is one partial
    pixel shading 187 vs 198 on some posts, no position or width change.
  `tests/wall_canvas_lines.test.mjs` pins all four (mutation-tested). To
  repeat the measurement, do NOT drive the Expo dev server headless: each
  page loads the unminified bundle and on this workstation 45 minutes gave one
  screenshot. Export against the mock (`EXPO_PUBLIC_API_URL=http://localhost:8000
  npx expo export ... --clear` to the scratchpad), serve it statically with an
  index.html fallback, ~5s a page. Then RE-EXPORT PRODUCTION with `--clear`.
- **EVERY GABLE AND WING SHOWS ITS PANES, SOLID OR GLASS** (user,
  2026-10-19 for wings, 2026-10-20 for gables: "you fixed it for the wing but
  didn't even check gable"). Both 2D builders and the render (`buildGable` now
  takes `if (gableGlass)`, not glass only) draw the pane mullions whatever the
  material. **When a rule is fixed for one shape, check its siblings** (gable,
  wing; glass builder, screen builder; 2D, render) in the same pass.
  Earlier history: the 10-17 audit made a solid gable one sheet and
  generalised it to wings, so the pane stepper changed nothing on screen. Wall B is
  the gable wall, A/C carry wings (`canvasLook.gablePoints` keys on the same).
  `tests/wall_canvas_lines.test.mjs` pins both builders and reads buildWing. Re-audited all 40 canvas
  configurations plus the joint set at 1.25/1.5/2x: every gable and wing frame
  sits on the post below it; the only flagged rows were 3-units-under-4-panes
  (no longer produced) and the sampler clipping a slope.
- **No fine repeating texture anywhere** (a 3px mesh weave was tried and
  removed): a fine pattern renders unevenly at a fractional zoom, the siding
  seams' bug below.
- **The screen builder's white frame is now #d0d0d0**, the glass builder's
  value; it was a darker #b0b0b0, so one room colour looked like two. Its
  empty-wall hint was drawn in the frame's own colour and was invisible.

**STATUS: IN PRODUCTION since 2026-10-17** (user approved after reviewing
the test link), together with the phone layout below and the one-gradient
glass.

What came out of the rejected first restyle was an audit of the original look across 40
configurations (every panel type, door style, solid material, gable and wing,
screen rails, typed frames), rendered through the REAL canvases out of a built
bundle and measured from the DOM. It found four real bugs:

- **The king post shoved everything after it.** It was `round(fw * 1.7)`
  added IN THE FLOW, so every unit right of the peak slid 5px: gable mullions
  past the peak missed their dividers by 4.5px and the right frame came out
  5px thin. `kingPostPx(fw)` (wallCanvasMath) keeps the extra EVEN and takes
  half from each neighbouring unit, so the post widens about its own centre.
  One width for the wall post and the gable mullion (11px at fw 7).
- **Half-pixel mullions.** Divider centres were rounded, then each mullion was
  shifted by `translateX: -w/2`; an odd width put both edges on .5, so it
  rendered blurred and fatter than the divider below. Centres are exact now
  and the mullion's `left` is rounded once. Measured after: 0.0px between
  every gable mullion and its divider when panes == units.
- **Siding slivers.** Seams were counted down from the top in nominal 4"/8"
  courses, leaving a sliver whose seam sat a pixel off the bottom rail and read
  as one thick doubled line. `SolidFill` now draws the nearest whole number of
  EQUAL boards. And a solid gable/wing spaced its boards over the RISE while
  filling the whole shape, so boards stretched whenever the shape had a flat
  base; it passes the full shape height now (both builders).
- **Seams drew thick and thin at random (user's screenshot, same day).** A
  1.5px-tall BOX lands on a different fraction of a device pixel depending on
  where the drawing sits (text above it has fractional line heights) and on
  the zoom (Windows 125%/150%), and rounds to 1 or 2 pixels: measured 0.78 vs
  1.55 for identical seams at 1x. Seams and handrail balusters are BORDERS now
  (`height: 0, borderTopWidth: 1.5`), and a border width snaps to whole device
  pixels, the same for every line. **The first audit missed this because it
  rendered at exactly 2x with whole-pixel offsets**, the one setup where boxes
  cannot disagree; measure at 1, 1.25 and 1.5 with a fractional offset.
- **Screen rails at three weights and the wrong colour.** The transom bar was
  4px and stacked with the door's 3px rail; the chairrail was a 70%-opacity
  fixed grey; handrail rails and balusters were fixed grey in a bronze room.
  All 3px, full strength, the room's frame colour.

**Left alone on purpose, DECIDED by the user (2026-10-15: "leave the door
transom as it is"):** with the screen
transom on, the line over a DOOR sits lower than over the screens, because a
screen door is always 84in and gets only the leftover above it. The 3D render
does the same (`doorTransomIn` in useConfigureState), so lining them up is a
door-height decision, not a drawing fix. Likewise when gable panes != units
the mullions are evenly spaced and do not meet dividers, by design.

`node tests/wall_canvas_lines.test.mjs` (mutation-tested). The audit harness
lives in the scratchpad and is not kept; the way to repeat it is to require
`WallCanvas`/`ScreenWallCanvas` out of Metro's registry (find the module by a
string literal, as smoke-web does), render with react-dom from the registry,
and read `getBoundingClientRect` off every div.

**THE TEST LINK** (`sunroom-redesign.vercel.app`, its own Vercel project,
mock data, never real sessions). `npm run preview:build` (which now passes
`--clear`: without it, a preview built right after a production export came
out pointed at the REAL api, because Metro reused the cached bundle), check
the entry bundle has `"/api"` and no `railway.app`, copy
`sunroom-app/.vercel/output` to the REPO ROOT's `.vercel/output` (the project's
root directory is `sunroom-app` and `--prebuilt` reads the cwd), then from the
repo root `VERCEL_ORG_ID=team_8g9xpHeJvk3rIg4KRsUfecAH
VERCEL_PROJECT_ID=prj_nkjaDYd3pLmR9YExrdlThRMrNU4R vercel deploy --prebuilt
--prod --yes`, and delete the root `.vercel` afterwards.

### DRAG TO SWAP UNITS, and the solid split fix (2026-10-20)

**Hold a unit on the glass wall drawing ~350ms (`HOLD_MS`), then drag it onto
another to swap them** (user). The old slot goes to a dashed empty box; over a
target the canvas draws the SWAPPED wall with both units at half opacity, so
the rep sees the result before letting go. Released anywhere else, or Escape,
nothing changes. A plain tap still opens the unit editor (Pressability skips
onPress after a long press), and moving before the hold fires cancels it, so a
page scroll never picks a unit up.

- **`swapWallUnits` (useConfigureState) is the ONE swap**, used by the
  `swapUnits` setter AND the drag preview, so the preview is the result.
  Everything per-unit moves (type, materials, heights, door style, slide
  direction, width and its lock); typed `frameWidths` stay, because they
  belong to the GAPS. Short arrays are filled with defaults first, or a swap
  past the end leaves holes that JSON writes as null.
- **Hit-testing uses the layout from BEFORE the drag** (`slotsRef`), so a
  preview whose widths differ cannot make the target flicker.
- **TOUCH IS HEARD ON THE ELEMENT THE FINGER LANDED ON, not on document.** A
  touch keeps dispatching to its original target, and the drag unmounts that
  element (it becomes the empty slot, or another unit in the preview); after
  that its events never bubble. Measured in puppeteer: listening on document,
  the ghost never moved. The touchmove listener is non-passive and
  preventDefaults, so the page does not scroll under a drag.
- **Web only, glass walls only.** `onSwapUnits` absent = no drag, which is how
  the contract's worksheet (same `WallCanvas`) stays inert. Screen rooms and a
  native build are not done.

**A SOLID SPLIT TRANSOM/KNEEWALL SITS UNDER THE MEETING STILE now.** Solid
halves take a fixed width and were given half the unit's OUTER width, ignoring
the 3px `UNIT_BORDER` each side and the divider, so the split sat ~6px right
of the operable's stile above it while the flex:1 glass halves were right.
They use `(innerW - frameWidth) / 2` now; the un-split solid uses `innerW`.

`node tests/unit_swap.test.mjs`; `tests/wall_canvas_lines.test.mjs` pins the
inner-width rule (mutation-tested).

### PHONES: everything fits, nothing moves on an iPad (2026-10-15)

Reps rarely use a phone, but it has to be neat (user). **Every phone rule keys
off ONE width, `PHONE_MAX` = 640 in `hooks/useIsPhone.ts`** (the width the
flow tabs already collapsed at; an iPad in portrait is 744 at its narrowest).
Above it every screen renders exactly as before: verified side by side at 820.

- **The 2D wall drawing was the worst of it.** Both builders drew it 680 wide
  whatever the screen, so on a phone it ran off both edges, a 12 ft wall stood
  a screen and a half tall, and the width boxes and hint text centred under it
  were dragged out of the card. `usePhoneCanvasBox()` hands the canvas
  `maxWidth = width - 62` (16px gutter + 1px card border + 14px card padding,
  each side) and `maxHeight 360` on a phone, and `{}` (the 680 default)
  everywhere else. The contract's page 5 passes its own sizes and is untouched.
- **The flow bar** stacked Photos, Examples, the bell and Home on top of each
  other. On a phone the step trigger becomes a menu (three-line icon) that also
  carries **Photos and Examples**, so the bar holds only the bell and Home.
  `FlowTools` in `_layout.tsx` drops the Photos pill on a phone EXCEPT on
  Preview, which has no step menu to carry it.
- **Home's account controls are one menu button at EVERY width** (user,
  2026-10-17: "champion on the left side and then everything else just kind of
  crammed on the right"). The bar is the logo, the bell and the menu. The menu
  holds the email (long-press = demo switch), Team stats (admin), Feedback and
  Sign out. **Whose sessions is the PAGE TITLE**, not a header button: for an
  admin "Your designs ▾" / the rep's name opens the rep picker, because it is
  the list it filters and the title already names the scope.
- **The logo is a home button** on every screen but Home (and Login). On a
  flow screen it runs `useLeaveHome(screen)`, the SAME leave/save/discard
  warning as the house button (AppHeader picks the screen off `route.name`);
  a plain `goHome` there would skip the warning and lose an unsaved capture.
  The logo only shows at 760px+ on flow screens, so the house button stays. **The bell and those controls are drawn with sign-in
  OFF too** (only Sign out needs an account): they used to be gated on
  `authRequired`, so local development and the test link had a blank bar
  (user, 2026-10-15, phone screenshot). The mock answers `/messages/unread`
  and `POST /feedback/` for them.
- **Footers use short labels on a phone** rather than truncating ("Edit
  design", "Generate", "Contract", "PDF"). The quote footer's two groups go
  `display: contents` so six buttons wrap as two lines instead of running off.

**How to look at it**: `node scripts/mock-api.mjs` (port 8000), the `web`
launch config (8090, no API env so it uses localhost:8000, no sign-in), then
puppeteer at 390x844. The built-in browser pane cannot screenshot while it is
hidden. A draft with many units can be planted with a POST to
`/sessions/draft/save/<id>` on the mock (memory only). The account menu and
admin views need a signed-in admin, which the mock cannot give; they were
checked by forcing those two values in a scratch copy, then restored.
`node tests/phone_layout.test.mjs`.

### EVERY DEVICE: iPhone edges, small phones, larger text, and the sweep (2026-12-11)

The user's iPhone and their dad's iPhone (user, 2026-12-11): the 3D view drew
in the top-left corner, the watch bar sat under the Dynamic Island, and on the
dad's phone home's All / Drafts / Complete / Archived and the sort were cut
off. **There is no iOS simulator here (no macOS, no KVM) or on the user's
Windows machine**, so every screen is checked in the web build at each
device's exact size in points, with its safe areas and text size, by
`sunroom-app/scripts/device-sweep.mjs` (how to run it is in its header). It
covers 30 sizes: 320-wide iPhones (an SE, or any small iPhone with Display
Zoom), every current iPhone width, iPhones on their side, every iPad in both
orientations and in Split View, and Android, at text sizes 1, 1.24 and 1.35.
It reports truncated or clipped text, buttons under the island / home bar /
notch side, buttons off screen and buttons on top of each other, and
screenshots each screen with the phone's edges painted red.

- **The 3D view in the app is a WKWebView, and scene.html has no viewport
  tag** (the renderer sizes its page to the photo; do not add one there
  without checking the composite). Without one WebKit lays the page out 980
  wide and the viewer sized its canvas to the phone's real width, so it drew
  in the top-left 40%. `SceneFrame.tsx` (native only) injects one
  (`withViewport`). The web's iframe never showed it.
- **The watch bar is the top of the screen while watching**: it pads itself by
  the top inset, and `AppHeader` drops its own top inset while `useWatch()` is
  set. On a phone it is two lines (who and where, then Follow / Override /
  Message).
- **A full-screen Modal sits over the app bar, so it clears the edges itself**
  with `useSafeAreaInsets()`: Definitions, Examples, Check the contract, Match
  house siding, and the 3D view's buttons. Their titles and Done sat under the
  island. Any new full-screen sheet has to do the same. Drop-down menus (the
  step menu, home's account menu) take `menuEdges(insets)` from ScreenFrame
  and scroll: on a phone on its side they ran under the notch and off the
  bottom.
- **Whether words fit side by side is asked in default-size text**:
  `useTextWidth()` is the usable width over the phone's text size (fontScale).
  A 375 phone at the second-largest text size is a 302 phone. It decides
  configure's "Next: Concrete" (400+) or "Next", the TIGHT footer under 360
  (the total moves down beside Save & exit so Back and Next/Generate get the
  row, and the free looks read "On photo / In 3D / In the yard"), and the
  session footer stacking under 370. **The flow bar too** (`useFlowBar`): at a
  larger text size an iPad's Photos pill ran over Examples and Definitions, so
  the bar's words and tabs are chosen from the text width, not the screen's.
  On the web it reads `?fontScale=` (utils/devInsets.ts), because React Native
  for web always reports 1; the sweep passes it.
- **Home on a phone**: the filter switch runs the full width
  (`Segmented fill`), its counts only from 380 text-width, and the sort sits
  beside the title where a tablet has New design. Names and dates take two
  lines in a phone's list. The search hint is shorter.
- **Small fixes the sweep found**: the photo step's Retake takes its word's
  width and the counter the rest ("0 of 6 poi…" at 320); the Photos sheet's
  buttons wrap; the generate screen scrolls (Go back was under the home bar at
  320); the AR shape picker takes 80% of a phone (Start was a scroll away even
  on a Pro Max); and the wall drawing fits tablet layouts narrower than 680
  plus its eave (`usePhoneCanvasBox`: iPad Split View at 694 and an iPhone on
  its side clipped the drawing and the width boxes on both sides).
- **Larger text on the smallest phones**: option cards are never wider than
  their row (`OptionChip` maxWidth 100%: a long description at a larger size
  ran a card off a 320 phone instead of wrapping), home's row buttons wrap
  (Delete went off the edge), the counter reads "0 of 6" under 300 text-width,
  and the segmented switch shrinks a word slightly before cutting it (iOS
  `adjustsFontSizeToFit`).
- **Final pass fixes**: on a 320 phone at a larger size the configure total
  wraps under Save & exit with the ghost buttons' own left padding (it sat on
  the screen edge); home's search reads "Search designs" under 300
  text-width; an archived card's Restore/Delete row is held to the card
  (`cardActions` flexShrink + maxWidth 100%); the units stepper's − and + do not
  scale (they clipped inside the 42-tall button on an iPad at the largest
  size); the step menu's title shrinks with an ellipsis instead of running into
  the bell, and under 300 text-width drops its ≡ (the ▾ says menu) and half its
  padding, so "Photo & Points" still fits.
- **A phone on its side, Photo & Points** (`app/camera.tsx` `short`, window
  under 500 tall): the instruction card, the photo and the buttons stacked as
  on a portrait screen left the photo about 110 pt tall on an iPhone 15 on its
  side. Short screens get a slim card (no sketch, `InstructionBanner`
  `compact`), a slim button bar (8 above and below) and a photo area from 66
  to 74 from the edges: about 170 pt, the whole photo. The sweep does not flag
  a small photo (nothing is cut off), so look at the landscape shots.
- **The CHAMPION wordmark is a logo, not text** (`allowFontScaling={false}` in
  the app bar, on login and on the quote): at a larger size it read "CHAMP…".
- **There is no global cap on text size.** React Native 0.81's Text is a
  function component and React 19 ignores `defaultProps` on those, so
  `maxFontSizeMultiplier` is set where a control has a fixed shape (the
  segmented switch, the watch bar: 1.3). Everything else follows the phone's
  setting. The sweep's emulation scales every word, so it shows these capped
  and logo texts larger than a phone would.

What the sweep cannot show: anything particular to WebKit in a WKWebView (the
viewport bug above was found from the user's screenshot), native font metrics
(a few pixels), and how a Modal presents on iOS. A real iPhone and iPad are
still the last word. `node tests/phone_layout.test.mjs` pins each fix.

### A HINGED DOOR HAS TO LOOK LIKE A DOOR (2026-09-21)

**SUPERSEDED IN PART 2026-10-20 (user):** a vertical pull is what a SLIDING
door looks like, so the hinged doors no longer share one. A STORM door has a
short SIDEWAYS lever, half the old pull's length; an ENTRY door has an OVAL
knob (9x12, taller than wide) under a small round deadbolt (user, 2026-10-26:
the two French knobs came out different sizes and the knob sat off its
deadbolt). **The pair is ONE SVG (`DoorKnobSet`), not two rounded boxes**:
the browser snaps each box's edges to device pixels separately, so at a
zoomed-out drawing (~0.67) one 9px knob rendered 6px and its twin 7px, and
each drifted off the shared centre. An odd-width fix was tried first and did
not survive the user's zoom; measured after the SVG change, at 0.67-1.5 every
copy matches and the centres agree within 0.05 device px. The 3D knob is the
same oval (`tall` on the cylinder). The leaf's frame round the glass
is AT SCALE: 6in on an entry door, 4in on a storm door, all four sides, from
the canvas's px per inch (canvas height over wall height), and flush with the
opening (no inset, which left a line of glass against the wall frame).
The hardware sits ON that frame, centred in the latch-side stile, in
`hardwareColorFor(frame)`: matte black on white/tan, satin nickel on bronze.
**The rep picks the hardware side** with an arrow pill on the door, like the
slide arrow (`unitHandleSides`, default right, `toggleUnitHandleSide`); the
hinges are the other side. **scene.html matches all of it** (same frame inches,
hardware, colour via `hardwareHexFor`, side via `handle_side` + xRight), hangs
the leaf on a pivot at the hinge edge (identity transforms, so the composite is
unchanged by the pivot) and `markSwing` registers it: a tap in the 3D viewer
swings an ENTRY door IN and a STORM door OUT, the next tap shuts it. Hardware is
on the OUTSIDE face only: an inside knob showed through the glass as a ghost dot.
The leaf is `D * 1.4` deep, the SAME as the frame round it: at `D * 1.6` it
stood a hair proud and drew a seam down the latch side (user, 2026-10-20).
`node tests/test_door_swing.js` (15 cases, all 3 walls; mutation-tested). `door_hardware.test.mjs` pins all of
it.

**A SCREEN DOOR SWINGS IN, AND ITS LEVER IS OUTSIDE** (user, 2026-10-28).
The screen door's lever sat at a fixed local `+0.09`, which is the INSIDE
face on every `outwardZ = -1` wall (the `mirrored` trap again); it is
`outwardZ * 0.09` now. The leaf (stiles, rails, lever and the screen) hangs on
a pivot at the hinge stile like the glass hinged doors, identity transforms so
the composite is unchanged apart from the lever's face, and `markSwing` swings
it IN on a viewer tap. Hinge at local x0; there is no handle-side choice for
screen doors. `test_door_swing.js` covers all three walls (mutation-tested).

**A FRENCH DOOR IS TWO ENTRY DOORS** (user, 2026-10-26: "basically exactly
the same as ... entry door ... just with two doors"). 2D, composite and viewer
alike: two leaves in the entry door's 6in frame, hinged at the jambs, each
with a knob and deadbolt on the stile where they MEET (so no handle side to
pick; `unitHinged` still excludes french). Both swing IN, and ONE tap opens
both: scene.html registers two `markSwing` entries on one panel and
`playSlider` plays every swing entry on the tapped panel. The old centre bar
pull and the shared glass split are gone; the threshold is drawn as for any
hinged door. The gpt phrase says knob + deadbolt + threshold, and the ENTRY
phrase was corrected from "lever" (stale since 10-20, when its drawing became
a knob). Both prompt changes are unmeasured against gpt-image-2.
**The "Full View 21-LE Cambridge Double Door" is never an Additional option**:
picking a French door prices it (`syncDoorStyleAddOns`), so
`VISUALLY_HANDLED_KEYWORDS` carries "Cambridge Double Door" (and the demo's
"Premium Double Door"); "Cambridge Door" never matched it. Everything below about the leaf outline and its colour still holds.

An entry or storm door draws no split -- it is ONE leaf -- and every glazed
unit in the 2D wall shares one glass tint by rule ("the unit type is
communicated by its frame/sash lines, not by tint"). So a hinged door was
pixel for pixel a fixed pane: picking "Entry Door" in the unit editor
answered a question and then showed the rep the same picture (user: "an
entry and storm door just look like a fixed pane rn tbh").

It gets a LEAF OUTLINE inset in its opening, plus a handle at mid-height.

**THE RECIPE IS THE SCREEN BUILDER'S, NOT A NEW ONE.** ScreenRoomBuilder has
drawn its door as rails + stiles + a handle at 42% height since it was
written. A glass door inventing its own language would leave the two
builders disagreeing about what a door looks like, in an app where a rep
sees both. One `borderWidth` replaces its four bars -- same two rails and
two stiles, a quarter of the JSX.

**Only the handle COLOUR differs, and it has to.** `#999` reads on that
builder's dark grey mesh and nearly disappears on this one's `#b8d9f0`
glass; `#46505c` is `130 luma below the pane instead of `57.

**THE LEAF TAKES THE WALL'S OWN FRAME COLOUR**, which is the bug the screen
builder's own comment records fixing: its door frame was a hardcoded grey,
so a tan or bronze room had one grey door standing in it.

**SLIDING IS DELIBERATELY LEFT ALONE.** It already splits into two panes AND
carries the slide arrow over them, so it never read as a pane -- and a pull
at the meeting stile would sit under that arrow. A FRENCH door gets two
handles flanking the divider the split has already drawn: a split ALONE is
what an operable window looks like.

**THE HANDLE IS ALWAYS ON THE RIGHT.** Which side the latch is on depends on
the hinge, and nothing in this app models it -- the contract asks for the
hinge and leaves it to the rep. Drawn consistently it reads as a convention;
derived from nothing it would be wrong half the time and look deliberate.

**THE COMPOSITE IS A SEPARATE, BIGGER JOB and was NOT touched.** This file
already records that entry/storm doors have no door-specific geometry in the
3D composite and that the TEXT is what carries them there. Adding hardware
to `scene.html` means a renderer deploy and a measured render, not a style
edit -- see the door-threshold work for what that costs.

`node tests/door_hardware.test.mjs`, mutation-tested 7/7. It RENDERS
the real `WallCanvas` and looks for the hardware in the tree, rather than
grepping for a JSX fragment: the question is "does an entry door draw a
handle", and only a render answers it. The hook, the canvas maths and the
palette are the REAL modules; only the leaves (Icon, SolidFill,
react-native) are stubbed.

Two traps in writing that harness, both of which will recur:

- **A style ARRAY has to be merged the way react-native merges it.**
  Collecting each member separately looks equivalent and is not: the leaf's
  `borderWidth` is in the StyleSheet and its `borderColor` is in the inline
  object beside it, so no single member carries both and the assertion found
  nothing.
- **`react_1.default.Fragment`.** TypeScript's interop reaches for a
  `default` that an ESM namespace object does not have, so the react stub is
  `{ ...React, default: React }`.

And one the MUTATION found: the sweep proving nothing else grows hardware
originally set every fixture's door style to "sliding", so dropping the
`isDoor` test changed nothing and came back MISSED. `unitDoorStyles` is per
unit and is NOT cleared when the panel type changes, so a bay switched from
an entry door back to fixed glass still reads "entry" there -- which is the
case that would have shipped a handle on a pane. The sweep runs every
leftover style now.

### A PINNED UNIT WIDTH CAN BE HANDED BACK (2026-09-21)

Typing a width into a per-unit box PINS that unit and the rest of the wall
shares what is left. Nothing ever cleared the pin: **one typed number froze
that unit for the rest of the appointment** (user: "once you change a width,
you can't go back to the default").

**NULL MEANS AUTO, and the FIRST ATTEMPT USED `""`, WHICH IS THE LESSON
HERE.** `""` looked free -- it is the convention `unitCount` already uses for
the screen room's panel count, it needed no new setter and no new prop, and
it also fixed the old "clearing the box pins the unit at ZERO" bug. It
shipped, and it was unusable within a minute of the rep touching it (user,
2026-09-21: "when i try to delete all of it, it only lets me get down to one
digit then switches between locked and unlocked with each press of delete").

**"" IS ALSO WHAT THE BOX HOLDS HALFWAY THROUGH A DELETE.** Backspacing to
empty unlocked the unit, the share instantly refilled the box with a number,
the next backspace pinned it again, and the field could never be cleared --
the lock flickering on and off the whole time. A sentinel for "give this
back" has to be something a KEYBOARD CANNOT PRODUCE, which is why it is
`null` on a `string | null` parameter. `unitCount` gets away with `""`
because nothing there is typed character by character.

An empty box is now just an empty box: still pinned, still the rep's, waiting
for the rest of the number.

**THE NUMBER IS SELECTED ON FOCUS** (user, same message: "i want it to
highlight the entire number so i can just start typing my new number if i
want or click right arrow and change something small"). Two or three digits
in a 52px box are a worse caret target than the box is a tap target.
**`utils/selectAll.ts`, NOT `selectTextOnFocus`, on the web** (user,
2026-10-20: dragging across a width "just moves the cursor, it doesn't
highlight"). RN's prop calls `select()` a tick after focus, which on a mouse
press lands inside the drag. selectAll waits for the mouse's release: a plain
click (nothing selected) selects all, a drag keeps what it covered, tab and
touch select at once. Every number box uses it (unit widths, frame boxes,
FtInInput, version rename); native keeps the RN prop. Not reproduced headless
(drags selected fine there), so it removes the mechanism rather than a
measured failure. `node tests/select_all.test.mjs`, mutation-tested.

**THE LOCK IS THE BUTTON, and it had to start looking like one.** It was an
11pt tertiary glyph beside the `U1` label -- the quietest mark on the screen,
for the only control that can undo a pin. It is a `Pressable` now: tinted
pill, brand-coloured lock at 13pt, the label going bold, which is the same
selected-state recipe the wall-type chips use. `hitSlop={8}` rather than a
bigger pill, because the row sits over a 52px input and growing it would
push the boxes out of line. An UNPINNED label is `disabled`, or every unit
would look live.

**BOTH BUILDERS, because they draw the identical control.** A glass wall and
a screen room have separate setters and separate JSX, so fixing one leaves
the other rep with exactly the reported dead end -- the same reason
`sidingSqFt` had to learn about `screenRoom.walls`.

**`evenUnlockedWidth` IS THE SHARE, ONCE.** The arithmetic was written out
three times (a wall-width edit, a unit-width edit, and now the unlock) and
the copies had ALREADY drifted: two of them leave the unlocked widths alone
when the pins overrun the wall, the third resets them to an even split of the
whole thing. The helper owns the share and returns `null` when there is
nothing to share; each caller keeps its own answer to that case, so the
refactor changed no behaviour. **`null` rather than 0**, because a number
there would lay a unit out at zero width.

**The released box is never left blank.** If the OTHER pins already spend the
wall there is no share to give, and the naive version empties the box the rep
just released -- which reads as a field he now has to fill in, the opposite
of what he asked for. It falls back to the even split of the whole wall,
which is what a wall-width edit lands on in the same situation.

`node tests/unit_lock.test.mjs`, mutation-tested 11/11. It DRIVES THE REAL
SETTERS: the hook makes one `useState` call and uses no other React API, so
six lines of fake React (one cell, re-read on each render) runs the shipping
code instead of a copy of it. Reach for that before mirroring a setter --
`tests/units.test.mjs` next door is a mirror and says in its own header
that it has to be kept in step by hand. The structural half matters as much:
a correct rule with no call site is this codebase's most repeated failure, so
the test reads both builders and requires each to send `null`, to select
the number on focus, and to draw the lock as a real, visible,
disabled-when-unpinned control.

**The mutation that matters most is the one that puts `""` back**, because
that bug type-checks, passes every behavioural assertion about unlocking,
and only shows itself to a thumb on a keyboard.

**THE SOLID WING / GABLE PANEL, SIDING AND UNDERBUILD SHOW AS AUTO-ADDED PILLS** on the glass
wall step (user, 2026-10-21 / 10-22), beside the transom glass and the other
wall add-ons. Both are priced room-wide (`getSidingCharge`,
`getUnderbuildCharge`), so Step5Walls builds `autoChargesByWall` by running the
SAME rules on each wall alone (`sidingSqFt`, `underbuildApplies` +
`underbuildSqFt`, exported so the price and the pill share them; the solid
panel through the exported `gableLineFor`, named "x2" on a gable) and
WallBuilder draws a pill where the wall bills one. No second rule. The screen builder has no Auto-added row
and was not given one. `tests/auto_added_siding.test.mjs`.

**WHAT THE REP TICKS IS "MANUALLY ADDED", NEVER "AUTO-ADDED"** (user,
2026-10-26). `wallAddOns` holds both the app's own entries (transom/kneewall
glass) and the Additional options the rep ticks, and every key used to land
under Auto-added. `isManualWallAddOn` (WallBuilder) is the ONE test: it picks
the Additional options list AND the split, so the two cannot disagree. Manual
pills sit in their own row below, neutral and outlined with a pencil and the
quantity; not the accent, which is red and reads as an error here.

**THE DEFINITIONS SHEET** (user, same day). Champion's 7-page "Sunroom
Definitions" PDF (03.10.25) was a blurry scan; it is TYPED OUT in
`constants/definitions.ts` (sheet wording, scan typos fixed) rather than
upscaled, so it is sharp at any zoom and searchable. `DefinitionsSheet`:
search (every word must match, comments included), a tab per section. The
tabs are a WRAPPING ROW, not a horizontal ScrollView: on web that collapsed to
a few pixels high and cut every tab off (user's screenshot). Header, search,
tabs and cards share one 860px column. A
"Definitions" button beside Examples in the flow header, and a row in the
phone menu. Hidden in demo mode (Champion's sheet). Re-type rows if Champion
reissues it. `tests/definitions.test.mjs`.

**THE THANK-YOU LETTER (user, 2026-10-22) replaced the quote's Share button.**
Once a job is sold the rep presses "Before & after" ("Thank you" on a phone)
and gets one landscape page for the customer's fridge: before and after side
by side, the user's note VERBATIM (`thankYouMessage`, "Champion" swapped out
in demo mode), "Sincerely," and the rep's name, phone and email.
`services/thankYou.ts` draws it with pdf-lib (the UMD build, same tslib trap
as the contract); both images go through a canvas so any format comes out as
JPEG cropped to the AFTER's ratio.

- **It is the SIGNED-IN rep, not the session owner**, unlike the contract's
  Champion Rep: the letter goes out from their email and says "call me". The
  input field is `name`, not `repName`, because contract.test forbids
  `repName: displayName` for the contract's sake.
- **The phone is `user_metadata.phone`** (Auth context `phone`), set by SQL on
  `auth.users.raw_user_meta_data`: Kevin 704-707-6576, Foster 704-425-0976.
  A new rep needs the same, or the letter prints only their email.
- **The PDF is built BEFORE the dialog, and "Email to customer" shares it from
  that tap**: Safari drops `navigator.share` once a click's activation has
  expired (the PhotosSheet lesson). A share sheet CANNOT fill in To, so the
  customer's email goes on the clipboard to paste. The share sheet is TRIED on
  every device (Windows has one that reaches Mail/Outlook), not gated on
  `canShare`; if it is missing or fails, the PDF downloads and a notice says
  where it went. **NO `mailto:` fallback** (user, 2026-10-22): on a laptop it
  opened a new Chrome tab (Gmail) with nothing attached. Sending from the
  server was offered and not chosen. Nothing is ever sent automatically. Web
  only. `tests/thank_you.test.mjs` (mutation-tested on the canShare gate).

**THE SESSION PAGE SHOWS BEFORE AND AFTER SIDE BY SIDE** (user, 2026-10-22),
not the 2026-10 redesign's Before/After switch.

**A SCREEN ROOM BILLS ITS SOLID MATERIAL, same as a sunroom** (user,
2026-09-17). `sidingSqFt` walked `state.walls` only, and a screen room keeps its
config in `state.screenRoom.walls` — `activeWalls()` is the usual guard and this
was the ONE priced path that never went through it. So a vinyl kneewall and a
hardieboard wing billed ZERO sq ft of Bead Board / Soffit / Vinyl Siding.

Confirmed rather than assumed before changing anything: `setScreenGableGlass`
writes ONLY to the screen array, and the screen builder never touches
`state.walls[].unitMaterials`, so every test in the glass loop is false for a
screen room whatever the rep picks.

The Solid Wing Panel LINE was never part of this — `gableLineFor` already prices
both room types (see its `priceGlass` note). Only the clad material under it was
missing. Fixed inside `sidingSqFt`, so `getSidingCharge`, `calculateTotal` and
`buildPriceBreakdown` all pick it up with no second definition.

Three rules it follows, two of them user calls:

- **A DOOR removes its 36in leaf from the kneewall run** (user's call). Same
  rule `handrailLinFt` already carries, and the same thing the drawing does —
  scene.html breaks every horizontal at a door bay, so there is no skirt across
  a doorway to bill for.
- **Per-wall through `railOnWall`**, the same helper the price and the drawing
  share: a MISSING `walls` key is an old draft and means every wall, an EMPTY
  list is the rep unselecting them all and means none.
- **The wing's clad test reads `gableGlass.solidStyle`, NOT
  `state.solidStyles.wing`.** The screen UI never writes the latter — which is
  why `wallDataForBackend` passes `gableGlass` through raw — so reading the
  glass path's field would price every screen wing at zero and LOOK right.

**The UNDERBUILD up-charge stays 4"/6" only** (user, 2026-09-17, asked
explicitly): it is a glass-wall product and does not apply to a 2" screen room,
even though the roof-style picker offers Under Existing to both.

`node tests/pricing_labels.test.mjs`, mutation-tested 6/6.

> **That test now LIFTS `sidingSqFt` out of the hook and transpiles it, rather
> than mirroring it.** A mirror cannot fail when the hook changes: the first
> mutation run came back MISSED on a change that made the screen kneewall bill
> nothing, because the assertions were grading the hand copy. Two traps in
> writing the lifter, both already in this file: a heredoc ate the backslash of
> `` and left a literal BACKSPACE that matched nothing (the tan-ceiling bug,
> reproduced from scratch), and brace-matching from the first `{` after the name
> lands inside a TypeScript PARAMETER TYPE — `railOnWall` takes
> `{ enabled: boolean; walls?: string[] }` — so it lifted a truncated fragment.
> Step over the parameter list by matching PARENS first.

Full path through the same pipeline: `useConfigureState` maps `screenRoom` state →
`wallData` (screen panel types + `screenOptions` for kneewall/chairrail/handrail),
`scene.html` draws screen mesh / doors / rails, `prompt_builder.py` describes screen
(not glass). Composite screen is a dark unlit `screenMat`. See `docs/TODO.md` for rough edges.

### Roof only: an attached patio cover (2026-09-01, built out 2026-09-04)

A ledger on the house, posts along the front, a roof, and nothing else.
Before this it had a configurator and a price but no picture. The renderer had no
`roof_only` branch at all, so with `walls: []` every slot resolved to undefined
and the roof was drawn at a hardcoded 18x10ft fallback.

It reuses the 3-wall capture and solver unchanged. An attached cover projects
from a flat run of house wall, which is the same rectangle a 3-wall room has, so
it is captured with the same six points under the same `_6pt` key. That key is
what routes the backend to `solveCameraThreeWallAutoFit`. The camera pins
`wallCount` to 3 and hides the selector. There is no new PnP code for this style,
and it inherits the auto-fit fix above.

server.js synthesizes the A/B/C wall specs from the roof-only dimensions rather
than teaching the renderer a second geometry path. The footprint, the 3-wall
dimensions, the auto-fit rescale and scene.html's `bSpec`/`cSpec`/`dSpec` slots
then all work unchanged. The specs carry no units so nothing draws them, and a
`roofOnly` flag routes the drawing to `buildCover`.

| Trap | Why |
| --- | --- |
| The synthesized height is the LEDGER, not the posts | It is the vertical reference the solve puts the clicked house-side points at, and what the rep clicks there is where the roof meets the house, the high end of the slope. Handing it the post height told the solver a 7ft ledger was 6ft. It fitted the ledger anyway, the scene read that as the eave, and the posts came out ledger-tall with the roof overshooting on top: every vertical about 17% oversized. The post height travels separately as `roofOnlyPostFt`, and the scene sets `wallH = fittedLedger - ROOF_RISE`. |
| `"roof_only"` is a product, not a shape | `buildRoof` only understands gable and studio. `roofOnlyRoof` carries the sub-style, and everything that branches on `roofStyle` has to see a shape. |
| The interior occluder must be skipped | It exists so see-through glass reveals a dark room instead of the real house. A cover has no glass, and the house, patio and yard are supposed to show through. Drawing it filled the space between the posts with a solid slab that reads as a wall. **The consequence is the ceiling below.** |
| The footprint travels on its own | `walls` is empty, so unlike every other style it cannot be read back out of `wall_data`. `roofOnlyWidthIn`, `roofOnlyDepthIn`, `roofOnlyWallHeightIn` and `roofOnlyOpts` go through `buildGenerateParams`, `GenerateRequest` and `_render_payload`. They are also in `RENDER_KEY_FIELDS`, or editing a dimension does not invalidate the render. |
| No product line | The product line is the wall system, and a cover has no walls. Step 1 hides the picker and `generateBlockers` stops requiring it. The two `selectedProductLine.wall_system` dereferences are optional-chained rather than reordered, because hoisting the roof-only branch above the screen-room branch is what broke this function once before. See the header of `tests/blockers.test.mjs`. |

Blockers require all four dimensions and the shape. They are the geometry for
this style, and blank ones used to render that 18x10ft box at a guessed height,
which looks like a real answer.

#### `buildCover()` — everything under the roof (2026-09-04)

`buildRoof` draws the roof surface; `buildCover` owns everything you see UNDER
it, which is most of what the customer looks at because there are no walls in
the way. The world frame is the one every other style uses (house at z=0, front
at z=wallW_B, x runs 0..wallW_C, `wallH` is the FRONT eave), so:

- **studio** high at the house, falling to `wallH` at the front — `buildRoof`'s
  `alongX = false` branch, which is the one roof-only always gets because
  `gableOnFront` is true for ABC.
- **gable** ridge along Z at `x = wallW_C/2`, peak `wallH + rise`, both slopes
  falling to `wallH` at x=0 and x=wallW_C.

Get either backwards and the ceiling floats through the roof.

| Piece | Note |
| --- | --- |
| **Ceiling** | The largest bright surface in a real cover and previously a HOLE — the occluder is skipped, so renders showed grass through the roof. One panel for a studio, two meeting at the ridge for a gable, hung 0.06ft under the roof plane. Colour follows the ROOF (the catalog sells White and Tan roofs), read from the roof option's NAME since the renderer never sees the catalog. |
| **Posts** | Count arrives already resolved from `roofOnlyPostCountFor` — the renderer never re-derives it, so the number in the picture is the number the quote was built against. Evenly spaced, corners included. |
| **Beam** | Deepened from `postW * 0.6` (~3in) to 0.7ft. It is the horizontal line the eye follows across the front, and on a gable it IS the member across the gable end. |
| **King post** | Front beam up to the peak, gable only. |
| **Fascia** | 0.55ft band along the eave, plus rake boards down both gable slopes. See the warning below. |
| **Solid wing / gable** | Set `postW * 0.7` BEHIND the beam so the posts still read in front of it (user: the posts stay visible). `panel` uses `kneewallHex`; vinyl and hardieboard use `kneewallMat` so they get the real lap texture. |
| **Gutter + downspouts** | Only when `Gutter and Downspout` is on the quote. Two side gutters on a gable ("gables have two"), one across the front on a studio, downspouts on the outer posts. |

> **The fascia is the one to score first.** `buildRoof`'s studio branch
> deliberately draws NO front fascia — that board was the "tan line outlining the
> roof" over three rounds (2026-07-21). That finding was on a WALLED room, where
> the board sits directly above the wall tops and the warm rig washed it to a
> strip a different colour from the frames right beneath it. On a cover its
> neighbours are sky above and a white ceiling below, so the comparison that made
> it read wrong is not there. If it comes back as a stripe, the fix is
> `buildCover`'s band and not `buildRoof`'s.

**Post count** (`roofOnlyPostCountFor`, user 2026-09-04): `ceil(widthFt / 8) + 1`,
floored at 2. A beam spans up to 8ft and N posts make N-1 bays, so 8ft is 2 posts
and one 8ft bay, 8.1ft is 3, 16ft is 3, 24ft is 4. A GABLE is forced ODD and
floored at 3, because its middle post carries the peak and an even count puts a
gap exactly there — that is what reconciles the span rule with "a gable always
has three posts": three is its minimum, not its maximum. A 20ft gable comes out
at 5. The rep's own number overrides either, under the same floors and the same
odd rule. Mirrored in `_draft_post_count` (tasks.py) for the draft preview only;
change one, change both, and `node tests/roof_only.test.mjs` catches you.

**Roof pricing** (`roofOnlyBilled`, user 2026-09-04):
`(post width + 2) x (post projection + 1)`, ceiled to feet BEFORE the overhang is
added. The same allowance a walled room's roof already carries, because it is
the same roof — the panels run past the posts and that material is real. ONE
exported helper with four callers (step 6's live subtotal, `calculateTotal`,
`buildPriceBreakdown`, and step 1's own box), because three of those already
drifted once on the walled path, which is why `getRoofCost` exists at all.
Zero until both dimensions are entered, so a half-filled form cannot bill the
bare 2 x 1 overhang.

**A COVER'S SETUP STEP SHOWS THE ROOF-STYLE CHIPS WITH "ROOF ONLY" PICKED AND
NOTHING UNDER THEM** (user, 2026-10-08, reversing the 2026-10-07 change that
hid step 1 for a cover: with Setup gone the rep could not switch away from
Roof Only). `getVisibleSteps` hides only step 5 for `roof_only`; Step1Setup
hides the product line picker, mount height and wall count for it, so picking
Roof Only shows nothing below, unlike the other choices.
The product line is still NOT required for a cover (`generateBlockers`). The
Roof Shape chips sit at the top of Step 6 above Roof Type, with everything
else a cover needs (dimensions, wall and mount height, posts, footings, solid
infill) under them in `RoofOnlyDetails`. Both the shape and dimension blockers
say `Step 6:`.

**`setRoofStyle` IS A NO-OP FOR THE STYLE ALREADY SET** (user, 2026-10-07).
It resets the style's dependants (the roof shape, the walls), and
`applyCapturePresets` re-applies the camera's build type after EVERY
hydration -- so going back to the photo to nudge points and coming forward
again silently deselected a cover's roof shape, and Generate went red with
nothing changed. The guard is in the setter, so every caller gets it.
`node tests/roof_style_keep.test.mjs` drives the real hook; mutation-tested.

**PIER FOOTINGS** sit beside the post count: a checkbox, ON for a new design,
pricing the deck step's own `Concrete Piers` row once per post the cover STANDS
on. `roofOnlyTotalPosts` is that count: a studio's `n`, a gable's `2n + 1`
(both side runs plus the centre post, scene.html's `postSpots`; change one,
change the other). `roofOnlyPierLine` derives the line at pricing time and is
NOT written into `lineItems`, so a post-count change can never strand a stale
quantity, and the deck row stays on the deck step and bills independently if
the rep ticks it there too. **A draft saved before this hydrates with footings
OFF**, deliberately: the quote screen persists a recomputed total, so defaulting
old drafts ON would silently add up to seven piers to every stored cover quote
the moment it was opened.

That roof block shows the billed area, the two dimension pairs and the price together.
The rep has to answer "why is it 286 sq ft when I measured 20 x 12" in front of
the customer, and the quote line carries both numbers for the same reason:
`20 x 12 ft posts -> billed 22 x 13 ft (286 sq ft) at $165/sq ft`. Saying only
"22 x 13" over a cover the customer measured reads as a mistake.

**Solid wings and gables** are priced off the SAME `Solid Wing Panel (per wall)`
option and the same counts as a walled room (`gableLineFor`): 2 for a gable, 1
per wing, derived at pricing time by `roofOnlySolidPanels` and never stored —
the lesson from the 14 saved drafts a stored gable count undercharged by $42,920.
`sidingSqFt` gained a roof-only branch so vinyl and hardieboard also bill
`Bead Board, Soffit or Vinyl Siding` at the same 2/3-of-the-bounding-box rule.
A wing is STUDIO-only and a solid gable GABLE-only, so a toggle left over from
the other sub-style can never bill for a panel that is not drawn.

**The inputs are POST PROJECTION then POST WIDTH** (user, 2026-09-04) — the
order the rep measures in, and the words they use: the projection is how far it
comes off the house, the width is the run along it. The blocker messages say the
same thing.

#### THE COVER FRAME IS DERIVED FROM THE ROOF (2026-10-07)

User report: roof-only frames "sticking out in random places", "blocky",
"incomplete", on session e4f77f4d. Zoomed 3x on the composite, every one was
three pieces of code drawing the same eave without agreeing:

- **buildRoof's walled gable TAPERED the side overhang** (x=0 at the house,
  -OH at the front) and added its own diagonal 0.4ft "fascia" boxes along the
  taper. Right for a room with walls; on a cover the eave is diagonal in plan.
  `buildRoof(..., roofOnly)` now runs a cover's eaves STRAIGHT the full depth
  and leaves the boards to buildCover.
- **buildCover then hung a second, straight 0.45ft-wide solid block** under the
  same eave, plus side beams only 60% of the post width -- so every post stood
  proud of its beam on both faces, and the gap between block and beam showed
  shingle texture (no soffit).
- **Beams, ledger and king post overlapped at the corners with coplanar faces**
  (z-fight seams).
- **Rake boards were centred ON the slope line** (half of each above the roof),
  and a studio's were tilted at `atan2(rise, depth + OH)` while the roof is
  `atan2(rise, depth)` -- the "still pokes" item in the eave-clear section.

The rebuild, all in buildCover against ONE `roofY()` that matches buildRoof:
posts stop UNDER the beam; beams are the POST's width so faces run flush; the
front beam runs outer face to outer face and side beams BUTT into it and the
ledger, never sharing volume; the king post runs beam top to the CEILING at its
lower edge; fascia and rake boards hang with their TOP edge on the roof edge at
the roof's own pitch; the gable's rake laps the side fascia's end 0.04ft proud
(coplanar faces z-fight, and 0.03ft is below what the depth buffer resolves at
25ft); ONE ceiling covers the whole underside, overhangs included. The gutter
hangs OUTSIDE the fascia with downspouts down the corner posts and a short
elbow. A cover's studio roof gets NO eave-clearance lift -- that lift is for a
wall top, and a cover has none.

**THE CEILING DROP MUST EXCEED HALF `ROOF_T`.** The dark roof edge bars are
centred on the roof edges, so they hang `ROOF_T/2` = 0.08ft below it; the
ceiling at 0.06 let the ridge bar show through as a black seam down the
middle. `DROP = ROOF_T / 2 + 0.03`.

**THE 3D VIEWER SKIPS ITS CLONED CEILING ON A COVER** (`userData.isCover`).
viewerLook clones the roof 0.08ft under itself as a ceiling; with the cover's
own at 0.11 that is two surfaces 0.03ft apart, blotching across the underside.

Verified by rendering all eight real roof-only sessions through the local
renderer and by zoomed joint renders of synthetic gable and studio covers.
`test_cover_edges.js`'s solid-gable sweep now samples +/-0.5 of the half-width,
not 0.75: the outer quarter is rake trim in FRONT of the panel now, which is
correct; a king post down the middle still fails it (mutation-tested).

#### What moved in `buildCover` on 2026-09-06 (all user-driven)

Several rows of this table are superseded by the 2026-10-07 rebuild above (the
side eave members, the rake geometry); the decisions themselves -- where posts
stand, no rake on a wing side, the solid gable at the front face with no king
post -- all still hold.

A day of "that looks wrong" on real renders. Each of these is small, and each
one was verified against a render, not reasoned about:

| Change | Why |
| --- | --- |
| **Studio rake boards** down both side edges | A gable got side eaves and rake boards; a studio got one board along the front eave only, so its two house-to-front edges ended as a bare cut through the roof slab. The right-hand one lands edge-on against the siding and reads as the roof being sliced off. It was NOT a mask: the composite, the structure mask and the raw model output all stopped at x≈795 together. |
| ...but **NOT on a side that has a wing** | The wing already terminates that edge, and the board sits ~0.45ft outboard of it while hanging below the roof plane, so from any viewpoint off to that side it projects across the top of the wing and slices it. `test_cover_siding.js` catches it — the lap-course probe reads the board instead of the panel and the within-a-height variance more than doubles. |
| **Wing flush with the outer face**, `wallW_C + postW/2` | It was inset `postW * 0.7`, which is the solid GABLE's rule (the panel has to sit behind the beam and king post). A studio side wing has nothing to sit behind — it occupies the band from the beam up to the roof and the posts stop AT the beam, so the two never overlap vertically. The inset opened 0.74ft of soffit between the panel and the roof edge. |
| **Wing runs past the house plane**, `z = -postW*0.8` | Its house-side edge ended at z=0, and near the house the camera looks along the panel at a shallow enough angle to see past that edge onto the siding — which reads as the wing stopping short. The top edge still lands on the roof plane within ~0.07ft at z=0, so it cannot poke above the roofline (`buildRoof` uses z0=0, no rear tuck). |
| **Gable posts run the PROJECTION** | A gable's eaves are the two side runs, house to front, so that is where its posts stand — not across the gable end. Same `ceil(run/8)+1` rule applied to the projection, on both sides, corners included at BOTH ends, PLUS a centre post at the gable end under the peak. So a gable draws 2n+1 and always fronts on three. |
| **Gable ledger drops to the EAVE** | It is drawn at the high end of the slope, which is right for a studio. A gable has no high end at the house, so the ledger was floating at peak height as a bare white bar clear of the structure. |
| **Gable rise grows UP from the clicked line** | `wallH` arriving at the roofOnly block is the fitted height of the line the rep CLICKED. For a studio that line is the LEDGER, so the eave drops one rise below it. For a gable the eave is level all round and what meets the house at those points IS the eave — so leave `wallH` alone and let the peak grow up. Subtracting there dropped the whole frame a rise below the clicks and put only the ridge back on them. `test_cover_edges.js` pins the direction. |
| **Solid gable at the FRONT face**, and no king post | Reverses the 2026-09-02 "the king post and the cross beam stay drawn in front of it": the post ran floor-to-peak down the middle and split the solid material in two. The panel now sits on the outer face — but that put its front face on exactly the post's front plane, and coplanar surfaces z-fight, which showed as faint vertical streaks of the post through the panel. The post is skipped entirely when the gable is filled. Same rule as the solid kneewall's buried stiles: don't draw what the panel covers. |

**Post count is now shape-dependent, and it lives in three places.**
`roofOnlyPostCountFor(widthIn, depthIn, subStyle, override)` — a studio follows
the WIDTH (one run across the front), a gable follows the PROJECTION and the
number is PER SIDE. Neither is forced odd any more: that rule existed to put a
post under the peak when the count laid posts across the gable END, and a side
run has no peak to carry (the centre post does, and it is unconditional). Both
floor at 2. Mirrored in `_draft_post_count` (tasks.py) and in
`tests/roof_only.test.mjs`, which also pins that the two dimensions cannot be
swapped — a 40x10 gable takes 3 from the shallow side.

#### `roofOnlyOpts` — one JSON field, not seven

Post count, solid style, wing/gable flags, ceiling colour and the gutter flag
travel as ONE json string, the way `wallData` already does. Seven flat fields
would each need adding to `buildGenerateParams`, generate.tsx, preview.tsx,
`GenerateRequest`, `_render_payload`, server.js and `RENDER_KEY_FIELDS` — forty
edit sites instead of six, and one render-key entry instead of seven.
`_parse_roof_only_opts` (tasks.py) validates and defaults every key, so a
malformed blob draws the old two-post cover rather than 500ing a render someone
is waiting on.

#### The prompt clause

Not measured yet. `build_gpt_instruction` swaps the noun to "open patio cover"
and drops the shared opening's "wall design" and "panel layout", which are
phantom nouns on a structure that has neither.

A solid wing or gable makes "open on every side" affirmatively WRONG, and that
sentence sits high in a short instruction — so a filled cover gets a DIFFERENT
sentence, never the open one plus a correction. "Open on every side, except the
left" is perception + condition + negation, the shape this model degrades on,
and the same failure that deleted a transom when `sliding` promised "full-height
glass panels" over one. Written as one LIST rather than a clause per panel:
per-panel clauses put the both-wings prompt at 730 chars, over the 700 cap, and
AGENTS.md is explicit that a fourth length bump should trigger re-running the
short-vs-long A/B instead. Worst case (all three filled) is now 667.

Score it before trusting it: `python tools/comp_only.py <sid> out.jpg` is free,
so A/B the clause in and out on the same composite. If the model still walls the
cover in, the next move is the composite rather than a longer sentence, because
geometry has beaten wording every time in this codebase.
`python tests/test_gpt_prompt.py` pins the clauses, and pins that the walled
prompt is byte-identical.

**An OPEN gable end gets its own clause, and it is the one place here where
wording is the only lever** (2026-09-06):

> The gable end is an open triangle: inside it is the white underside of the
> roof, running back to the house.

The composite cannot express the difference. The gable triangle is filled by the
white ceiling behind it, framed by the cross beam, the rake boards and the
centre post — pixel-for-pixel what a solid gable panel with trim looks like — so
the model painted a solid panel on a config with `gableSolid` false. **Geometry
was tried first and failed:** shading the ceiling from luma 228 to 168, well
clear of the frames at 210, produced the same solid panel a shade darker. It was
reverted, because a real cover's ceiling is white and the value gap turned out
not to be the cue. Do not re-darken the ceiling.

The sentence names the SURFACE, never the absence — "not filled in" would put
`filled in` in the highest-attention position, the shape that painted hinged
doors over sliding ones and deleted a transom. "running back to the house" is
the depth cue in words, since a flat panel does not recede. It says nothing
about what shows THROUGH the cover, which is what produced two see-through
renders on 2026-09-05 and is still forbidden by the test. **Unmeasured.**

**A gutter clause was written and REVERTED the same day, and the reason is the
length ceiling.** A detailed one (profile, colour, where it runs, where it drops)
took the roof-only prompt to 774 chars and the render came back transparent and
blurry — the same direction as the original short-vs-long A/B. 586 renders fine.
That is now three data points on length in this pipeline. `scene.html` still
draws a gutter band and two downspouts when the option is on; the prompt says
nothing about them.

**THE POST COUNT IS STATED, because without it the model draws its prior**
(user, 2026-10-07, session e4f77f4d). A 12x12 gable cover, three posts per side
plus the centre post, six of the seven in view. The composite was right; the
raw `gptout-` was not: four posts, one per corner, and the centre post cut down
to a king-post stub above the beam -- the four-post-plus-truss porch the model
has seen a thousand times. The instruction's only post fact was "slim solid
posts AT THE FRONT", which is not even where a gable's posts stand. Kevin's two
refines ("add post to middle of each wall") could not fix it.

Same move as the door WIDTH: state the known value and the prior has nothing
to correct. `_cover_posts_phrase` says "The roof rests on 6 slim solid posts"
and, when the gable's centre post is in view, "One stands in the middle of the
gable end and runs from the ground straight up to the peak" (open gable; a
SOLID gable has no king post, so there it only stands "directly under the
peak"). A gable never says "at the front" now, counted or not.

**THE COUNT IS POSTS THE CAMERA SEES, NOT THE CONFIG'S TOTAL.** It comes from
`coverPostsInView` (scene.html) as `coverPosts` on the render result, through
server.js and `render_data` to the prompt. A post counts when 4 of 5 points
across its width are visible at 2 of 3 heights. On e4f77f4d the seventh post
stands behind the centre post with only its FOOT showing (it is further back,
so its base sits higher in the frame); it reads as one fat post, and "7" would
invite a stray one. "Visible at any height" counted it -- measured 5/5 at a
quarter height, hidden at mid.

**IT RUNS BEFORE THE FIRST RENDER, SO IT UPDATES THE WHOLE TREE'S MATRICES
FIRST.** The first version updated each post alone, so every post was ray-tested
against neighbours still sitting at identity and EVERY post read as clear --
and the synthetic test passed, because its "clear view" camera happened to hide
one post too. Found only by dumping each post's world position against what
the ray hit. A raycast before `renderer.render` needs `updateMatrixWorld` on
the root, every time.

Fails open: no `coverPosts` (older renderer, harness) keeps the uncounted
wording. Unmeasured against gpt-image-2 until the next roof-only generate --
if it still drops posts, the next move is geometry, not a longer sentence. The
counted prompt is ~775 chars; the gutter clause's 774 is the data point to
watch, so read the next render for see-through posts first.
`node tests/test_cover_posts.js` (mutation-tested: the stale-matrix bug and an
occlusion-blind count both fail it), `python tests/test_gpt_prompt.py`.

### Render speed: what was measured, and what is NOT worth trying (2026-09-22)

A full generation is **123.2s** (session 50ed8f3e, worker log) and **96s of it is
gpt-image-2**. Topaz adds 6s, the composite 2.3s, and about 19s was everything
else. Only that last slice is ours, so that is where this looked.

**THE COMPOSITE RENDER IS 2.3s AND IT BARELY MOVES** -- 2248-2331ms across seven
production renders of different configs. Do not go looking for a slow branch in
scene.html; there isn't one.

Three things landed, all of them invisible in the output:

- **`waitUntil: "domcontentloaded"`, not `networkidle0`.** The real gate is the
  `waitForFunction` on `window.__result` on the next line; networkidle0 ALSO
  waits out a 500ms quiet window that guards nothing. Measured over 7 loads of
  one page: **561ms median vs 18ms**, with `THREE` defined at return in BOTH --
  a classic blocking `<script src>` has executed by DOMContentLoaded, so nothing
  downstream can tell. Connection-independent, so it transfers to Railway.
- **three.js is served from DISK** (`vendor-three.min.js`, r128, verified by
  loading it and reading `THREE.REVISION`). scene.html pulls 589KB from cdnjs and
  `setCacheEnabled(false)` -- which exists so a scene.html edit always lands --
  took the CDN asset's cache with it, so every render re-fetched it from a
  datacenter. The bigger win is that cdnjs is no longer in the render path at
  all.
- **`prepare_photo()` replaces `prepare_and_mask` at four of its five callers.**
  That function UPLOADED the resized JPEG and a bounding-box mask to Supabase and
  returned URLs -- and every caller then downloaded the photo straight back:

      resized_url, _ = prepare_and_mask(...)
      photo_bytes = client.get(resized_url).content

  Two uploads and a download per preview, per 3D-viewer solve, per refine and per
  generate, for bytes already in memory, plus an `inpaint-<uuid>.jpg` left in the
  bucket that nothing ever reads. The URL was used for NOTHING else at any call
  site. The mask is read on ONE fallback branch, which still calls the old
  function.

**THE INTERCEPTION IS NOT AN EDIT TO scene.html's SCRIPT TAG, and that is the
trap.** The same file is served to the 3D viewer through `GET /scene.html`, and
`SceneViewer` injects it with **`srcDoc`** -- so the iframe has no URL of its
own and a relative path resolves against the WEB APP's origin, where Vercel's SPA
rewrite answers every unknown path with index.html. The viewer would load the web
app's HTML as a script and die. `page.setRequestInterception` leaves the tag
alone, so the viewer is untouched. It FAILS OPEN: no vendored file means the
request goes to the network, which is today's behaviour.

**PROVEN NO VISUAL CHANGE, which is the only regression that mattered.** One
fixed payload POSTed to the local renderer before and after: composite, mask,
glassMask and shadowMask all **byte-identical** (`9b3d91eb99731ae7`,
`1bf903b4b7e93c20`, `a942dec5af3095ca`, `bc96820429316b40`). `prepare_photo` is
pinned the same way -- its bytes are compared against what `prepare_and_mask`
uploaded, because the composite, the camera solve and the structure mask are all
built from them.

**DO NOT TRY TO A/B RENDER TIMING ON THIS WORKSTATION.** It has no GPU and runs
software WebGL, and it degrades badly as Chrome instances accumulate: the
UNMODIFIED renderer measured 6.7s median early on and **11s to 130s** on the same
payload a couple of hours later. A "my change is 3x slower" reading came out of
exactly that and was wrong. Production numbers come from `railway logs`
(`[render] completed in ...`); isolated page-load timings like the 561/18ms above
are the kind that survive the move.

**The renderer no longer dumps the whole camera solve.** It was pretty-printed
JSON, several hundred lines per render, which is what you page through during an
incident to reach the one line you wanted. A one-line summary carries what is
read; `RENDER_LOG_CAMERA=true` restores the dump.

**NO TEST ACTUALLY CALLS `render3D`** -- test_clip_plane, test_roof_visible and
test_visible_walls all read it as TEXT. So the whole Puppeteer path is untested
behaviourally, which is the same hole that let a function split orphan
`configuredDims` and 502 every preview in production. Changing it means rendering
a real payload, not running the suite.

`node tests/test_render_speed.js` (mutation-tested 4/4, including localising the
script tag) and
`./venv/Scripts/python.exe tests/test_prepare_photo.py` (5/5).

**`test_slide_dir.js` WAS FLAKY AND IT WAS NOT THE RENDERER.** It slept a fixed
900ms after a tap and asserted the panel had landed EXACTLY on 0 travel; the
slide is a 520ms requestAnimationFrame animation, and under software WebGL with
the suite running, rAF stalls -- it failed at 0.0168 of travel, 98% shut and
still moving, on the UNMODIFIED file. `window.__slidesRunning()` exposes the
`running` array's length (spliced the instant a panel lands), so the test waits
on the real signal instead of a duration. 6/6 under load afterwards.

**NOT DONE: reusing the preview's composite for the generate.** A rep who
previews and then generates renders the identical payload twice. It needs a
cache keyed on the whole payload and an invalidation story, and the render key
is the right key for it -- but it is the one item here that can ship a STALE
structure, so it wants its own pass rather than riding along with changes that
are provably output-identical.

### Docs

`README.md` (the repo's public face — what the product is, how to run it),
`docs/HANDOFF.md` (AB-wall render saga), `docs/TODO.md` (running work + consistency +
screen-room follow-ups), `docs/DEPLOYMENT.md` (auth/multi-user/deploy checklist — last steps).

**Start at the top of `docs/TODO.md`** for the active milestone roadmap. The historical kneewall-height item carries the
measured baseline, the four hypotheses already ruled out (with evidence), and the
tooling to score any new attempt. Do not re-run those experiments.

### Gotcha: the quote screen and its PDF drift, and inline styles are how

The PDF in `quote.tsx` is hand-synced with the on-screen quote (its stylesheet
says so). On 2026-08-31 the Details column printed grey while the screen showed
it black: the stylesheet rule `tbody td { color: #1b232e }` was correct, but the
cell was emitted with `style="color:#8a8880"` and an inline style always wins.
When the two disagree, check for an inline override on the element before
touching the stylesheet.

### Gotcha: `Hairline` and `Shadow` are OBJECTS, and a bad style value breaks a whole StyleSheet

`constants/Theme.ts` exports `Hairline = {thin, base, thick}` and
`Shadow = {ambient, lift, modal}` — not a number and not a single style. Writing
`borderWidth: Hairline` or `...Shadow.lg` type-checks *nowhere useful*: the entry
becomes an invalid `ViewStyle`, `StyleSheet.create` falls back to its untyped
overload, and **every key in that sheet comes back as
`ViewStyle | TextStyle | ImageStyle`**. The error then lands on a completely
different line — a conditional `style={({pressed}) => [styles.a, cond && styles.b]}`
array that was fine — with a message about `RecursiveArray` that says nothing
about the real cause.

Two rules that follow:

- Read the **tail** of `tsc` output, not the head. The genuine error
  (`Property 'lg' does not exist on type ...`) was the LAST line while the
  cascade filled the first twenty. Chasing the first error cost two wrong
  theories (the `...Shadow` spread, then mixing Text and View styles in one
  sheet — neither was it; FlowNav does both and compiles).
- `Space`, `Radius`, `Hairline`, `Shadow` and `FontSize` are all fixed scales.
  `FontSize` has no `footnote` or `headline`; the ladder is micro / tiny /
  caption / small / body / callout / label / subhead / heading / title.

### Gotcha: the root `.gitignore` was ignoring ITSELF (fixed 2026-09-04)

Line 15 of the root `.gitignore` was `.gitignore`, so the file was never
committed and existed only on one machine. Every rule in it was unenforced on
anyone else's clone — which is the whole mechanism behind "why does that file
show up for him and not for me". Most rules were harmless duplicates (`venv/`,
`node_modules/`, `*.pyc`, `.env` all repeat in the three tracked sub-gitignores),
but `.Codex/`, `.impeccable/` and the doc files existed nowhere else.

Second half of the same report: `npm install` run from `/sunroom` or
`/sunroom-backend` walks up, finds no `package.json` (neither directory has one —
the only node projects are `sunroom-app/` and `sunroom-backend/sunroom-3d/`), and
drops a fresh `package-lock.json` and `node_modules/` right there. Nothing
ignored them, so they looked like real new files, got committed, and conflicted
on the next pull. Both paths are now ignored explicitly; the two REAL lock files
stay tracked and are in sync with their `package.json`.

If a real lock file ever churns instead, the cause is npm versions differing
between machines (a different major writes a different `lockfileVersion` and
rewrites the whole file). The fix is `npm ci`, not `npm install`, for anyone who
is not deliberately changing dependencies.

### Which vendor bills what (checked against the live API, 2026-09-03)

Every model call goes to `api.replicate.com` — there is no `openai` import and no
call to `api.openai.com` anywhere in this repo. The split people notice is caused
by ONE model being a bring-your-own-key proxy:

| Call | Per generate | Billed by |
| --- | --- | --- |
| `openai/gpt-image-2` (`quality=high`) | 1 | **OpenAI**, via the `openai_api_key` in the prediction input |
| `topazlabs/image-upscale` 2x, per render | 1 when `FINAL_UPSCALE=true` | **Replicate** |
| `yorickvp/llava-13b` judge | 0 unless `OVERGEN_FILTER=true` | Replicate |
| FLUX Kontext / canny / fill / polish, nano-banana | 0 at `FLUX_REPAINT_MODE=gpt` | Replicate |

Replicate's schema for that model describes the key as "optional - uses proxy if
not provided", and `run_gpt_image` raises without one, so the proxy is never
used. The metrics confirm it: `topazlabs` predictions carry
`unspecified_billing_metric`, and none of the `openai/gpt-image-2` ones do.

So Topaz is the Replicate spend — `FINAL_UPSCALE=false` turns it off at the cost
of shipping the 1280px render instead of 2K — and `GPT_IMAGE_QUALITY` is the one
knob on the OpenAI side. A refine is 1 gpt-image-2 call and NO upscale, which is
why the two dashboards show different counts.

### Gotcha: frontend typecheck

`npx tsc` grabs the wrong package. Use: `cd sunroom-app && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`

### Demo mode: a generic, non-Champion version of the SAME app (2026-10-09)

`constants/Brand.ts` decides which. `IS_DEMO` is true when either the build
flag `EXPO_PUBLIC_BRAND=demo` is set (`npm run demo`, `npm run demo:export`)
OR the device has the hidden switch on. **The hidden switch is the one to use**
(user, 2026-10-09: "a button or some kind of quick hidden feature"): PRESS AND
HOLD (1.5s) the brand wordmark on the login screen, or the account email on
Home, confirm, and the app reloads as the demo. Same gesture to switch back.
Web only.

**It is a localStorage flag read ONCE AT IMPORT, then a full reload**, because
the palette is baked into every StyleSheet when Colors.ts loads and the catalog
cache key depends on it. A React state toggle could reach neither. `DEMO_KEY`
is declared ABOVE `IS_DEMO` on purpose: reading it first is a TDZ throw, which
the try/catch would silently report as "not demo". The switch also clears the
in-progress design snapshot, so a real customer's photo cannot restore into
the demo. The prompt's wording never says "Champion", because it is reachable
from inside the demo.

What demo mode changes, each for the reason given:

| | |
| --- | --- |
| Name, promo/finance wording, payment factors, palette | `Brand` (DEMO spec). Reaches login, quote, proposal PDF. Named SIGHTLINE (the LLC) with the navy `#0B2142` frame Champion wore for a day, a `#28579A` blue and copper accent (user, 2026-10-11: the teal was ugly). `Brand.chrome` is per-brand for that; Champion's equals its primary. The PDF's CSS reads `Brand` colours and `Brand.tagline` (it hard-coded Champion's) |
| Every price | `demoPrices()` (api.ts) at the ONE point the catalog enters the app. Authored round numbers, nothing scaled from a real price |
| Champion PRODUCT names | `demoName()`: "21-LE Cambridge" -> "Premium", "G1" dropped. **Every name matcher accepts both**: the door sync is `/(cambridge\|premium) door single/`, `FEATURE_OPTION_KEYWORDS` and `VISUALLY_HANDLED_KEYWORDS` carry demo twins, the gable-glass lookup matches "Glass Comfort". Rename a word and grep for its twin, or the demo quote silently drops the door |
| Export contract | Hidden. It is Champion's own form |
| Examples button | Hidden. Real customers' finished jobs |
| Admin | `isAdmin` is false: no Stats (every rep's real won/quoted value), no rep picker, list pinned to the signed-in account's OWN sessions |
| Quote's recomputed-total write-back | Skipped. A placeholder total must never land on a real row |

**USE A SEPARATE DEMO ACCOUNT.** Demo mode cannot hide what the signed-in
account owns: its own sessions still list with real customer names and their
STORED totals. And production and development share one Supabase project, so
demo sessions are real rows.

Still in the bundle, just unreachable: the embedded contract PDF. The build
flag version has the same property; neither is a clean-room build.
`node tests/demo_mode.test.mjs` lifts `demoName` and runs the fixture catalog
through it (no brand word survives, the matchers still find the renamed rows),
and pins each gate above.

### Gotcha: a `Platform.OS` check does NOT keep a module out of the bundle

Only a platform FILE does. `notify.ts`/`notify.web.ts` and
`localFiles.ts`/`localFiles.web.ts` exist for exactly this reason: both wrap a
native-only module (`expo-notifications`, `expo-file-system`) that can do
nothing in a browser.

The first version guarded them at runtime — `if (Platform.OS === "web") return`,
and even a lazy `require()` inside the function. Metro resolves `require()`
statically, so both packages shipped in the WEB bundle anyway, and
expo-notifications did not just sit there: it initialized at startup and logged
its own warning (`[expo-notifications] Listening to push token changes is not
yet fully supported on web`). Measured on a clean dev server: 6.37 MB → 5.94 MB
and DOMContentLoaded 1288ms → 766ms once the platform twins were added.

Check it the same way if you suspect it — fetch the dev bundle and grep:

```bash
curl -s "http://localhost:8081/node_modules/expo-router/entry.bundle?platform=web&dev=true&hot=false&lazy=true&transform.routerRoot=app" | grep -c expo-notifications
```

### Gotcha: a NEW DEPENDENCY can white-screen one route, and nothing catches it

`pdf-lib` took the QUOTE SCREEN white in production (2026-09-17). TypeScript
passed, all 37 checks passed, `expo export` was clean, `Deploy: verify web` said
LIVE. The app was broken.

```
TypeError: Cannot destructure property '__extends' of 'n.default' as it is undefined
```

pdf-lib 1.17.1 declares `tslib: ^1.11.1`, npm hoists tslib **2.8.1**, and Metro
resolves pdf-lib's ESM build (`module: es/index.js`). That build does a DEFAULT
import of tslib; tslib 2's CommonJS has no default export, so Metro's interop
hands it `undefined` and the module throws the moment the route is required.
Only that route dies, so the rest of the app looks fine.

**This is the same family as the `@babel/runtime` trap in metro.config.js** — an
ESM/CJS interop mismatch that builds clean and fails at runtime. Check any new
dependency for a `module`/`main` split and a `tslib`/`@babel/runtime` dep.

The fix is the package's own standalone UMD bundle,
`pdf-lib/dist/pdf-lib.min.js`, which has tslib INLINED and no external deps, so
there is nothing left to mis-resolve. Fixed at the IMPORT, not in
metro.config.js: that file is one line for a reason.

**`node scripts/smoke-web.mjs` now enforces it** (`npm run smoke:web`). It
serves `dist-web`, loads it in a real browser and requires each screen's module
straight out of Metro's registry, so a module-eval throw is caught before the
upload. AGENTS.md already said "a bundle succeeding does not mean the app runs —
load the page"; nothing enforced it. Run it after every web export.

It needs no credentials, because it requires the route modules directly rather
than navigating to them — which is also why it is NOT a substitute for using the
app. It uses the RENDERER's puppeteer (resolved by path) rather than adding a
second copy to `sunroom-app`. Markers are one distinctive string literal per
screen; a screen that gets rewritten reports STALE rather than passing silently.

Mutation-tested: put the bare `pdf-lib` import back and it prints
`FAIL quote: Cannot destructure property '__extends'`.

> **The mutation run itself nearly reported a false PASS**, and the reason is
> already in this file twice: a static server left running on `dist-web` made
> `expo export` fail with `EBUSY: rmdir`, so the smoke test graded the PREVIOUS
> bundle and printed all-ok. Read the export's own output before believing the
> check that follows it.

### Gotcha: Metro's cache after new dependencies — `Server Error: Got unexpected undefined`

Adding a package (or a new platform twin like `notify.web.ts`) can leave a
RUNNING Metro in a half-stale state: the app loads slowly, some chunks 500, and
the browser shows an undismissable "Server Error / Got unexpected undefined"
with a `processTicksAndRejections` stack. It is not app code. Restart the Expo
terminal with `npx expo start --clear`. A new file that should WIN resolution
over an existing one (`foo.web.ts` beside `foo.ts`) will not be picked up
without it.

### Gotcha: `metro.config.js` exists for ONE line — don't "tidy" it

`config.resolver.unstable_conditionNames = ["require"]`, added 2026-08-27 so
`@supabase/supabase-js` resolves (it ships entry points only through a
package.json `exports` map, and Expo's default leaves `unstable_conditionNames`
EMPTY, so on web nothing matches and the bundler dies on the `module` field:
"could not be resolved (dist/index.mjs)"). Two traps, both hit for real:

- **Do NOT add `"import"`.** The list is a SET, not a priority order — the
  PACKAGE's map order decides. `@babel/runtime` lists its helpers as
  `{node, import, default}`, so `import` hands a CJS `require()` the ESM
  namespace and the app dies at RUNTIME, not at build time, with
  `_objectWithoutPropertiesLoose is not a function` out of ExpoRoot. Metro is a
  CJS bundler; let it ask for CJS.
- **Do NOT add `"react-native"` / `"browser"`.** Expo already sets
  `unstable_conditionsByPlatform`; a static entry would switch on `react-native`
  while bundling for web.

`unstable_enablePackageExports = false` is the workaround you will find online.
It works by making Metro ignore EVERY package's exports map, and breaks later,
somewhere unrelated. Metro reads this file only at startup — `expo start --clear`
after touching it.

**A bundle succeeding does not mean the app runs.** The `"import"` version above
exported cleanly (829 modules, every route) and still crashed on load. For
resolver or root-layout changes, load the page.

### Gotcha: the JWKS fetch is a single point of failure — treat it as one

With `AUTH_ENABLED=true` every authenticated request needs the project's public
keys from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`. On 2026-08-29 a flaky
connection made that fetch time out and the whole app went down: every route
answered 503, the frontend still looked signed in (the Supabase session is
local), and the home screen showed no designs.

```
auth: could not resolve a signing key (Fail to fetch data from the url, err: "The read operation timed out")
INFO: "GET /sessions/mine HTTP/1.1" 503 Service Unavailable
```

BOTH PyJWT defaults are wrong here and `app/auth.py` now overrides them:

| Default | Why it hurt | Now |
| --- | --- | --- |
| `timeout=30` | One unreachable fetch stalls a request for 30s, and every concurrent request stalls with it. Reads as "the app is hung", not "auth is broken" | `5` |
| `lifespan=300` | A healthy server re-fetches every 5 minutes, i.e. a fresh chance to fail every 5 minutes. Signing keys rotate on the order of YEARS | `3600` |

**The endpoint can be up and still unreachable from Python.** Measured the same
day: a browser fetched that URL instantly while urllib, curl and httpx ALL
stalled on it, at any HTTP version and with a browser user agent. `/rest/v1/`
and `/auth/v1/health` on the same host answered in under 0.1s throughout, and
`/auth/v1/.well-known/openid-configuration` hung the same way — so Cloudflare is
treating `.well-known/*` differently by TLS fingerprint, and no retry or timeout
tuning fixes it. Do not debug this as a network fault; check whether a browser
can load the URL before touching anything else.

That is what `sunroom-backend/.jwks-cache.json` is for. `warm_jwks()` tries the
network, then falls back to that file, so verification works with the endpoint
blocked or with no network at all. Refresh it by opening the JWKS URL in a
browser and saving the JSON. It is gitignored (a cache, not config) and holds
only PUBLIC keys.

Three more things carry it through an outage:

- **`_key_cache` serves the last known good key per `kid`** when the endpoint is
  unreachable. These are PUBLIC keys, so this is safe, and the blast radius is
  bounded by token expiry: a cached key only ever verifies a token that is still
  within its own lifetime, and a token signed by a NEW key still misses and
  fails closed with a 503.
- **`warm_jwks()` runs at API startup** (`app/main.py`), so the first signed-in
  request does not pay for the fetch and the fallback has something to fall back
  to. Never fatal.

`jwt.decode` also takes `leeway=60` for clock skew, or a laptop running slightly
fast reports "session expired" seconds after a successful sign-in.

**Keep 401 and 503 apart on both sides.** 401 means the credentials are bad and
the rep must sign in again; 503 means the SERVER cannot verify right now and the
rep must NOT be sent to the login screen, where they would sign in successfully
and still see nothing. `services/api.ts` maps them to different messages, and on
a 401 it attempts ONE `refreshSession()` before giving up, because the backend
can reject a token supabase-js still considers current.

`python tests/test_auth.py` pins all of it, including that an expired token is
still 401 even when its key is cached.

### Gotcha: uvicorn --reload can end up on the WRONG interpreter

Seen 2026-08-27: the reloader parent was `venv\Scripts\python.exe -m uvicorn`
but the serving child was the SYSTEM `Python312\python.exe`, which has no
`jwt` — so every reload after `app/auth.py` gained `import jwt` failed on import
and uvicorn thrashed, holding port 8000 without answering (7,150s of CPU, curl
timing out while `Get-NetTCPConnection` still showed it bound).

A hung API that still holds its port looks like a code bug and is not one. Check
the process tree before debugging the app:

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Select-Object ProcessId,ParentProcessId,CommandLine
```

If the child is not the venv interpreter, restart the API terminal.

Don't default to the safe, additive fix.
