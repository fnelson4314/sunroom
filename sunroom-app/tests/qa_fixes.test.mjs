// The QA pass of 2026-10-29 (docs/QA_ADVERSARIAL_2026-10-29.md): guards for
// the fixes that live in screens and services, where a behavioural test would
// need a browser. Each was reproduced in a browser before and after the fix;
// these keep the code from drifting back. Pricing fixes are tested for real in
// stale_billing.test.mjs.
//   node tests/qa_fixes.test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

const cfg = read("./app/configure.tsx");
// 3: a good save drops the design's older parked copy.
assert.ok(/rowSavedRef\.current = \{ id: activeDraftId, state: draftState \};\s*\/\/[^\n]*\n[^\n]*\n\s*void dropParkedDraft\(/.test(cfg),
  "3: a successful auto-save drops the parked draft");
// 14: auto-save sends only the changed keys, and flushes the rep's own edit
// before adopting a manager's override.
assert.ok(/const patch = base \? changedKeys\(base, draftState\) : null;/.test(cfg) && /draft_patch: patch/.test(cfg), "14: auto-save sends a draft_patch");
assert.ok(/const p = pendingSaveRef\.current;\s*if \(p\) \{[\s\S]{0,200}await autoSaveRef\.current\(\);\s*\}\s*const draft = await loadDraft\(draftId\);/.test(cfg),
  "14: the rep's pending edit lands before an override is adopted");

// 5: the offline queue flushes only the signed-in rep's entries.
const q = read("./services/offlineQueue.ts");
assert.ok(/owner: await currentUserId\(\)/.test(q), "5: entries record their owner");
assert.ok(/const mine = \(e: QueueEntry\) => e\.owner === undefined \|\| e\.owner === me;/.test(q), "5: flush skips other reps' entries");

// 6: read-only watching cannot add photos, and the list is re-read first.
const ps = read("./components/PhotosSheet.tsx");
assert.ok(/if \(watchReadOnly\(sessionId\)\)/.test(ps), "6: read-only watch is refused");
assert.ok(/const current = await getSession\(sessionId\)/.test(ps), "6: appends to the row's list as it is now");

// 7: a live row that lands for a design no longer open is deleted.
const cam = read("./app/camera.tsx");
assert.ok(/if \(now\.localId !== forDesign \|\| now\.draftId\) \{\s*void deleteSession\(id\)/.test(cam), "7: late live row is dropped");

// 9: the last quote input is sent on leaving.
const quote = read("./app/quote.tsx");
assert.ok(/lastSavedInputs\.current === null \|\| l\.json === lastSavedInputs\.current\) return;[\s\S]{0,200}updateSession\(l\.sessionId, \{ quote_inputs: l\.payload \}\)/.test(quote),
  "9: unmount sends the last quote inputs");

// ...but never before the row's own values have loaded: leaving a slow-loading
// quote wrote empty fields over the saved discounts (review of the fix).
assert.ok(/if \(!l \|\| lastSavedInputs\.current === null \|\| l\.json === lastSavedInputs\.current\) return;/.test(quote),
  "9: nothing is sent before the saved inputs loaded");

// 14 (review): coming back to the configurator reloads a row that changed
// under it (a version restored on the Design screen), or the next patch save
// made the row a mix of two versions. Compared ignoring key order: jsonb
// re-orders keys, so a plain stringify calls every row changed.
assert.ok(/navigation\.addListener\("focus"[\s\S]{0,300}sameJson\(draft\.draft_state, seen\.state\)[\s\S]{0,200}configure\.hydrateFromDraft\(draft\.draft_state, allOptions\)/.test(cfg),
  "14: refocus reloads a row that changed underneath");
assert.ok(/if \(!sameJson\(next\[k\], base\[k\]\)\) out\[k\] = next\[k\];/.test(cfg), "14: changed keys ignore key order");

// 10: Generate from the preview clears the live flag.
assert.ok(/setLiveAuto\(false\);\s*if \(pushedRef\.current\) return;/.test(read("./app/preview.tsx")), "10: preview Generate commits the design");

// 11: the flow menu names no render; the editor opens on the row's pick.
const nav = read("./components/FlowNav.tsx");
assert.ok(!/renderUrls\[0\]/.test(nav), "11: FlowNav never passes the oldest render");
assert.ok(/if \(renderUrl \|\| !sessionId\) return;[\s\S]{0,200}urls\.indexOf\(s\.render_url\)/.test(read("./app/editor.tsx")), "11: editor opens on the row's render");

// 12: Discard puts the Print all screenshot back.
assert.ok(/capture_image_url: b\.captureImageUrl \?\? ""/.test(read("./components/ExitToHome.tsx")), "12: discard restores the capture shot");

// 13: a restored version's photo reaches the session.
assert.ok(/if \(photo && photo !== photoUri\) \{\s*setPhotoUri\(photo\);\s*setCapture\(null\);/.test(read("./app/editor.tsx")), "13: editor takes the restored photo");

// 17: any sign-out clears the device copies; a snapshot is the owner's only.
const auth = read("./contexts/Auth.tsx");
assert.ok(/if \(lastUser && user !== lastUser\) \{\s*void clearContractDrafts\(\);\s*void clearRecovery\(\);\s*stopWatch\(\);/.test(auth), "17: expiry clears like Sign out");
assert.ok(/snap0\.owner !== undefined && snap0\.owner !== me \? null : snap0/.test(read("./contexts/DesignSession.tsx")), "17: another user's snapshot is not restored");

console.log("QA 2026-10-29 fixes: parked drafts, patch saves, queue owner, photos, live row, quote inputs, renders, discard, sign-out");
