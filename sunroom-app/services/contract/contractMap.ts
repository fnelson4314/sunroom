/**
 * WHERE EVERY MARK GOES ON THE CHAMPION CONTRACT.
 *
 * The contract is a flat SCAN: `pypdf` reports 0 AcroForm fields and 0
 * extractable characters on all five pages. So there is nothing to "fill in" by
 * name — every mark is drawn at an absolute coordinate on top of the original
 * page, which is left byte-for-byte intact underneath.
 *
 * COORDINATES ARE PDF POINTS, AND THE ORIGIN IS THE BOTTOM-LEFT of the page.
 * That is the one conversion that silently puts every mark upside down. Page 0
 * and page 1 are 612 x 1008pt; pages 2-4 are 612 x 792pt.
 *
 * ── How to add a field (this is the part to hand to someone else) ───────────
 *
 *   1. From sunroom-backend/:
 *        python tools/contract_boxes.py "<Champion Paperwork.pdf>" <out dir>
 *      It finds every checkbox on the form by looking for the little hollow
 *      squares, and writes contract-boxes-p0.png with each one NUMBERED plus
 *      contract-boxes.json holding its centre, already in PDF points.
 *   2. Open the PNG, find the box you want, read its number.
 *   3. Look that number up in the JSON and paste {page, x, y} in below under a
 *      name. That is the whole job — no measuring, no guessing.
 *
 * For a WRITTEN value (a name, a dimension, a price) there is no box, but the
 * same tool finds the RULED LINES and writes contract-rules.json beside the box
 * json — see the header on TEXT_FIELDS. Take the coordinate off the rule there,
 * not off a screenshot, and check for ink ABOVE it first: the detector reports
 * the baseline of a bold printed word as happily as a blank.
 *
 * NOTHING IS GUESSED IN HERE. Every coordinate below came out of the detector.
 */

/**
 * THE FIVE PAGES, IN POINTS. They are not all the same shape — the contract
 * and the acknowledgment are 1008pt tall, the Lead Safe addendum, the Notice
 * of Cancellation and the room-layout worksheet are 792 — and a coordinate
 * read against the wrong height is off by 216pt while looking entirely
 * reasonable.
 *
 * Duplicated from what `embed_contract.py` measures rather than imported from
 * contractPage.ts, because this file is the coordinate authority and should
 * not depend on a 300KB blob of base64 to know how big a page is. The test
 * asserts the two agree, so the copy cannot drift.
 */
export const PAGES = [
  { w: 612, h: 1008 },
  { w: 612, h: 1008 },
  { w: 612, h: 792 },
  { w: 612, h: 792 },
  { w: 612, h: 792 },
] as const;

/**
 * THE BIG EMPTY BOX ON THE WORKSHEET, where the rep draws the room.
 *
 * Measured off the page render, not guessed: the box's own borders are at
 * x 41.5 and 570, its top rule (under the legend strip) at y 429.5 and its
 * bottom at y 60. The inset is a margin so nothing drawn lands on the
 * printed border or on the dot grid's outermost dots.
 *
 * The dots inside it are a drawing aid for a pen and mean nothing to us; the
 * layout is placed against this rectangle, not snapped to them.
 */
export const LAYOUT_BOX = { page: 4, x: 54, y: 72, w: 504, h: 346 } as const;

/** Page 1, which is where nearly everything is. */
export const PAGE = PAGES[0];

/**
 * THE SIZE OF A TAP TARGET, IN POINTS — set by the form, not by taste.
 *
 * The review screen puts a tappable region over each box on the page image,
 * and two of them overlapping means one box can never be crossed, silently:
 * whichever view happens to be on top wins and the other is simply dead.
 *
 * Measured over every coordinate in this file, the closest pair in each is
 * 7.7pt apart vertically (the yes/no rows run 8.5pt apart) and 14.5pt apart
 * horizontally (the storm-door A/B/C locations). So 14 x 7 is the largest
 * target the form allows, and `tests/contract.test.mjs` re-measures it rather
 * than trusting this comment — add one coordinate near an existing one and
 * the number here can quietly stop being true.
 *
 * It is SMALLER than a comfortable finger, which is why that screen zooms.
 * Growing it is not the fix; the page is.
 */
export const TARGET_W = 14;
export const TARGET_H = 7;

/** A checkbox to cross. Keys are read by contractFill.ts. */
export type Mark = { page: number; x: number; y: number };

/**
 * EVERY CHECKBOX ON PAGE 1, and as of 2026-09-20 that is all of them: the
 * detector finds 166 and 165 are here, the odd one out being the O of "BUYER'S
 * RIGHT TO CANCEL" (see the block at the bottom).
 *
 * That completeness is the POINT, not tidiness. The review screen draws a tap
 * target per entry, so a box this file does not know about is one the rep can
 * see on the paper and cannot cross — which is exactly how the 13 added on
 * 2026-09-20 were found. `tests/contract.test.mjs` checks every entry against the
 * detector's own output, so a mistyped coordinate cannot reach a signing table.
 *
 * The x order within a row on the form is YES, NO, White, Tan, 4", 6".
 */
export const CHECKBOXES = {
  "roof.studio.yes": { page: 0, x: 21.5, y: 559.5 },
  "roof.studio.no": { page: 0, x: 39.5, y: 559.5 },
  "roof.studio.white": { page: 0, x: 131.5, y: 559.0 },
  "roof.studio.tan": { page: 0, x: 160.0, y: 559.0 },
  "roof.studio.4in": { page: 0, x: 182.5, y: 559.0 },
  "roof.studio.6in": { page: 0, x: 200.5, y: 559.0 },

  // ── Product line (which system, top of the form) ───────────────────────
  // The catalog's own names match the form's wording exactly, which is what
  // makes this one certain: "All-Season Room" is the 6" row, "3-Season Room"
  // the 4" row, "Screen Room" the 2" row.
  "product.allseason6": { page: 0, x: 24.5, y: 852.0 },
  "product.threeseason4": { page: 0, x: 24.5, y: 843.5 },
  "product.screen2": { page: 0, x: 24.5, y: 826.5 },
  "product.roofonly": { page: 0, x: 24.5, y: 818.0 },

  // ── Floor system ──────────────────────────────────────────────────────
  "floor.tearout.yes": { page: 0, x: 24.0, y: 784.5 },
  "floor.footer.existing.yes": { page: 0, x: 23.8, y: 767.2 },

  // ── Walls ─────────────────────────────────────────────────────────────
  "walls.underexisting.yes": { page: 0, x: 23.5, y: 717.5 },
  "walls.underexisting.no": { page: 0, x: 41.5, y: 717.0 },
  "walls.color.yes": { page: 0, x: 23.5, y: 709.0 },
  "walls.color.white": { page: 0, x: 89.8, y: 708.8 },
  "walls.color.tan": { page: 0, x: 118.8, y: 708.8 },
  "walls.color.bronze": { page: 0, x: 141.0, y: 708.5 },
  "walls.singlepane.yes": { page: 0, x: 23.0, y: 692.5 },
  "walls.g1.yes": { page: 0, x: 23.0, y: 684.0 },
  "walls.kneewall.vinyl.yes": { page: 0, x: 22.8, y: 667.2 },
  "walls.cappost.yes": { page: 0, x: 22.5, y: 633.5 },

  // ── Specialized doors. LOCATION is the wall the door is on ────────────
  "doors.storm.yes": { page: 0, x: 296.0, y: 716.0 },
  "doors.storm.loc.a": { page: 0, x: 471.8, y: 706.8 },
  "doors.storm.loc.b": { page: 0, x: 486.5, y: 706.5 },
  "doors.storm.loc.c": { page: 0, x: 501.0, y: 706.5 },
  "doors.entry.yes": { page: 0, x: 295.8, y: 699.2 },
  "doors.entry.loc.a": { page: 0, x: 471.5, y: 690.0 },
  "doors.entry.loc.b": { page: 0, x: 486.0, y: 690.0 },
  "doors.entry.loc.c": { page: 0, x: 501.0, y: 690.0 },

  // ── Roof, right-hand column ───────────────────────────────────────────
  "roof.gutter.yes": { page: 0, x: 327.5, y: 558.5 },
  "roof.shingles.yes": { page: 0, x: 327.2, y: 549.8 },
  "roof.rolled.yes": { page: 0, x: 327.0, y: 541.5 },
  "roof.skylight.yes": { page: 0, x: 327.0, y: 533.0 },
  "roof.skylight.vented": { page: 0, x: 384.0, y: 532.5 },
  "roof.skylight.nonvented": { page: 0, x: 416.8, y: 532.8 },

  // ── Roof, left-hand column ────────────────────────────────────────────
  "roof.fixedglass.yes": { page: 0, x: 21.5, y: 542.5 },
  "roof.fixedglass.gable": { page: 0, x: 92.0, y: 542.5 },
  "roof.fixedglass.wing": { page: 0, x: 140.0, y: 542.5 },
  "roof.wingpanel.yes": { page: 0, x: 21.5, y: 534.0 },
  "roof.tiein.yes": { page: 0, x: 21.2, y: 525.2 },

  // ── Other ─────────────────────────────────────────────────────────────
  "other.heatcool.yes": { page: 0, x: 21.0, y: 483.0 },
  "other.electrical.yes": { page: 0, x: 20.8, y: 474.8 },
  "other.ceilingfan.yes": { page: 0, x: 20.5, y: 466.0 },

  "roof.gable.yes": { page: 0, x: 21.5, y: 551.0 },
  "roof.gable.no": { page: 0, x: 39.5, y: 551.0 },
  "roof.gable.white": { page: 0, x: 129.2, y: 550.8 },
  "roof.gable.tan": { page: 0, x: 158.0, y: 550.5 },
  "roof.gable.4in": { page: 0, x: 180.5, y: 550.5 },
  "roof.gable.6in": { page: 0, x: 198.5, y: 550.5 },

  // ── The NO half of every YES/NO row above ────────────────────────────
  // Detected, not guessed: each one is the single box the detector found on
  // the SAME row, 15-18.5pt to the right of its YES. Confirmed against the
  // numbered proof — every one of these rows sits under a "YES  NO" header.
  "floor.tearout.no": { page: 0, x: 42.0, y: 784.5 },
  "floor.footer.existing.no": { page: 0, x: 41.8, y: 767.2 },
  "walls.color.no": { page: 0, x: 41.5, y: 709.0 },
  "walls.singlepane.no": { page: 0, x: 41.0, y: 692.5 },
  "walls.g1.no": { page: 0, x: 41.0, y: 684.0 },
  "walls.kneewall.vinyl.no": { page: 0, x: 40.8, y: 667.2 },
  "walls.cappost.no": { page: 0, x: 40.5, y: 633.5 },
  "doors.storm.no": { page: 0, x: 313.0, y: 716.0 },
  "doors.entry.no": { page: 0, x: 313.0, y: 699.0 },
  "roof.gutter.no": { page: 0, x: 342.5, y: 558.5 },
  "roof.shingles.no": { page: 0, x: 342.5, y: 550.0 },
  "roof.rolled.no": { page: 0, x: 342.0, y: 541.5 },
  "roof.skylight.no": { page: 0, x: 342.0, y: 533.0 },
  "roof.fixedglass.no": { page: 0, x: 39.5, y: 542.5 },
  "roof.wingpanel.no": { page: 0, x: 39.5, y: 534.0 },
  "roof.tiein.no": { page: 0, x: 39.5, y: 525.5 },
  "other.heatcool.no": { page: 0, x: 39.0, y: 483.0 },
  "other.electrical.no": { page: 0, x: 39.0, y: 474.5 },
  "other.ceilingfan.no": { page: 0, x: 39.0, y: 466.0 },

  // ── Rows the configurator does NOT model ────────────────────────────
  // Mapped so that the default-NO pass in contractFill can still ANSWER
  // them. Every YES/NO row on this page gets a mark (user, 2026-09-19);
  // a row nothing derives is NOT a row the rep wants left empty.
  //
  // Their .yes coordinates are here too, unused today, so the pairing is
  // checkable and a future rule has somewhere to cross.
  // On Customer's existing Concrete Slab / Deck
  "floor.onexisting.yes": { page: 0, x: 24.0, y: 801.0 },
  "floor.onexisting.no": { page: 0, x: 42.0, y: 801.0 },
  // Steps: approx # of risers
  "floor.steps.yes": { page: 0, x: 296.8, y: 799.8 },
  "floor.steps.no": { page: 0, x: 313.8, y: 799.8 },
  // Railing
  "floor.railing.yes": { page: 0, x: 296.5, y: 783.0 },
  "floor.railing.no": { page: 0, x: 313.5, y: 783.0 },
  // Skirting
  "floor.skirting.yes": { page: 0, x: 296.5, y: 774.5 },
  "floor.skirting.no": { page: 0, x: 313.5, y: 774.5 },
  // Insulate under existing wood floor
  "floor.insulate.yes": { page: 0, x: 296.5, y: 766.0 },
  "floor.insulate.no": { page: 0, x: 313.2, y: 766.2 },
  // Pour new concrete slab WITH footers
  "floor.newslab.footers.yes": { page: 0, x: 23.5, y: 759.5 },
  "floor.newslab.footers.no": { page: 0, x: 41.8, y: 759.2 },
  // 3/4" sub floor
  "floor.subfloor.yes": { page: 0, x: 296.5, y: 758.0 },
  "floor.subfloor.no": { page: 0, x: 313.2, y: 757.8 },
  // Pour new open concrete slab WITHOUT footers
  "floor.newslab.nofooters.yes": { page: 0, x: 23.5, y: 751.0 },
  "floor.newslab.nofooters.no": { page: 0, x: 41.5, y: 751.0 },
  // Landing
  "floor.landing.yes": { page: 0, x: 296.2, y: 749.2 },
  "floor.landing.no": { page: 0, x: 313.2, y: 749.2 },
  // Room deck
  "floor.roomdeck.yes": { page: 0, x: 23.5, y: 742.5 },
  "floor.roomdeck.no": { page: 0, x: 41.5, y: 742.5 },
  // Re-support existing deck
  "floor.resupport.yes": { page: 0, x: 296.2, y: 740.8 },
  "floor.resupport.no": { page: 0, x: 313.0, y: 741.0 },
  // Open deck
  "floor.opendeck.yes": { page: 0, x: 23.5, y: 734.0 },
  "floor.opendeck.no": { page: 0, x: 41.5, y: 734.0 },
  // Cap bottom
  "floor.capbottom.yes": { page: 0, x: 296.0, y: 732.5 },
  "floor.capbottom.no": { page: 0, x: 313.0, y: 732.5 },
  // Leave existing siding on back wall
  "walls.leavesiding.yes": { page: 0, x: 23.0, y: 700.5 },
  "walls.leavesiding.no": { page: 0, x: 41.2, y: 700.8 },
  // Knee wall with aluminum skin
  "walls.kneewall.aluminum.yes": { page: 0, x: 23.0, y: 675.5 },
  "walls.kneewall.aluminum.no": { page: 0, x: 41.0, y: 675.5 },
  // Fixed glass knee walls
  "walls.fixedglasskneewall.yes": { page: 0, x: 22.5, y: 659.0 },
  "walls.fixedglasskneewall.no": { page: 0, x: 40.5, y: 659.0 },
  // Transom glass and/or solid fill
  "walls.transom.yes": { page: 0, x: 22.5, y: 650.5 },
  "walls.transom.no": { page: 0, x: 40.5, y: 650.5 },
  // Key lock
  "walls.keylock.yes": { page: 0, x: 22.5, y: 625.5 },
  "walls.keylock.no": { page: 0, x: 40.5, y: 625.5 },
  // Interior vinyl ceiling bead board style
  "roof.ceilingbead.yes": { page: 0, x: 327.0, y: 524.5 },
  "roof.ceilingbead.no": { page: 0, x: 342.0, y: 524.5 },
  // Additional devices
  "other.additionaldevices.yes": { page: 0, x: 326.8, y: 481.8 },
  "other.additionaldevices.no": { page: 0, x: 341.5, y: 482.0 },
  // ══ Added 2026-09-19. Every coordinate below came out of the same
  // detector run as the ones above — see the header. ══

  // ── Floor: 'On Customer's existing' (MANUAL — the rep picks)
  "floor.onexisting.slab": { page: 0, x: 130.5, y: 800.5 },
  "floor.onexisting.deck": { page: 0, x: 185.5, y: 800.5 },

  // ── Floor: steps. Open/Closed, and the count and material beside it
  "floor.steps.open": { page: 0, x: 444.5, y: 799.0 },
  "floor.steps.closed": { page: 0, x: 471.5, y: 798.5 },

  // ── Floor: WHICH things are torn out. One box per demo option
  "floor.tearout.slab": { page: 0, x: 114.5, y: 784.0 },
  "floor.tearout.deck": { page: 0, x: 139.0, y: 784.0 },
  "floor.tearout.roof": { page: 0, x: 166.0, y: 783.5 },
  "floor.tearout.rails": { page: 0, x: 191.5, y: 783.5 },
  "floor.tearout.screen": { page: 0, x: 218.0, y: 783.5 },
  "floor.tearout.walls": { page: 0, x: 251.0, y: 783.0 },
  "floor.tearout.other": { page: 0, x: 114.0, y: 775.5 },

  // ── Floor: room deck construction
  "floor.roomdeck.framed": { page: 0, x: 194.5, y: 741.5 },
  "floor.roomdeck.polydeck": { page: 0, x: 229.5, y: 741.5 },

  // ── Floor: cap bottom's own yes/no/other (MANUAL)
  "floor.capbottom.capyes": { page: 0, x: 366.5, y: 732.5 },
  "floor.capbottom.capno": { page: 0, x: 390.0, y: 732.0 },
  "floor.capbottom.other": { page: 0, x: 410.8, y: 731.8 },

  // ── Storm/screen door. OSLI is the only automatic one
  "doors.storm.lefthinge": { page: 0, x: 328.0, y: 707.5 },
  "doors.storm.righthinge": { page: 0, x: 371.0, y: 707.0 },
  "doors.storm.osli": { page: 0, x: 418.2, y: 707.2 },

  // ── Entry door. Same: OSLI automatic, the rest the rep's
  "doors.entry.inswing": { page: 0, x: 347.0, y: 699.0 },
  "doors.entry.outswing": { page: 0, x: 380.5, y: 699.0 },
  "doors.entry.lefthinge": { page: 0, x: 328.0, y: 691.0 },
  "doors.entry.righthinge": { page: 0, x: 371.0, y: 690.5 },
  "doors.entry.osli": { page: 0, x: 418.0, y: 690.5 },

  // ── Kneewall skin COLOURS (MANUAL — configured nowhere)
  "walls.kneewall.aluminum.white": { page: 0, x: 150.0, y: 675.0 },
  "walls.kneewall.aluminum.tan": { page: 0, x: 179.0, y: 675.0 },
  "walls.kneewall.aluminum.bronze": { page: 0, x: 201.0, y: 675.0 },
  "walls.kneewall.vinyl.white": { page: 0, x: 134.0, y: 667.0 },
  "walls.kneewall.vinyl.tan": { page: 0, x: 162.5, y: 666.5 },

  // ── Which walls carry a GLASS kneewall
  "walls.fixedglasskneewall.loc.a": { page: 0, x: 152.5, y: 658.0 },
  "walls.fixedglasskneewall.loc.b": { page: 0, x: 167.2, y: 658.2 },
  "walls.fixedglasskneewall.loc.c": { page: 0, x: 182.0, y: 658.0 },

  // ── Transom: a wall is listed under GLASS or under PANEL, never both
  "walls.transom.glass.a": { page: 0, x: 103.0, y: 642.0 },
  "walls.transom.glass.b": { page: 0, x: 118.0, y: 642.0 },
  "walls.transom.glass.c": { page: 0, x: 132.8, y: 641.8 },
  "walls.transom.panel.a": { page: 0, x: 199.5, y: 641.5 },
  "walls.transom.panel.b": { page: 0, x: 214.0, y: 641.5 },
  "walls.transom.panel.c": { page: 0, x: 229.0, y: 641.0 },

  // ── How the roof attaches to the house (boxes 146-148) ────────────────
  // MANUAL (user, 2026-09-19). Mapped so the rep can tap them on the review
  // screen; nothing derives them. CLAUDE.md's by-hand question 4 asked
  // whether "Over-Build Tie-In" implies Overbuild and "Cut off Overhangs"
  // implies Soffit Cutback -- that is still unanswered, and answering it by
  // inference is exactly what this file does not do.
  "roof.attaches.wallmount": { page: 0, x: 229.2, y: 508.2 },
  "roof.attaches.overbuild": { page: 0, x: 276.0, y: 507.5 },
  "roof.attaches.soffitcutback": { page: 0, x: 317.0, y: 507.5 },

  // ── Cap post material (MANUAL)
  "walls.cappost.pvc": { page: 0, x: 114.5, y: 633.5 },
  "walls.cappost.extrusion": { page: 0, x: 174.0, y: 633.0 },
  // ══ Added 2026-09-20: the boxes the map simply did not have ══
  // Found by diffing contractMap against the detector's own page-0 output:
  // 166 boxes detected, 152 mapped, and 13 of the 14 left over are real. The
  // review screen draws a target per map entry, so an unmapped box is one the
  // rep can SEE on the page and cannot cross -- which is what he reported.
  //
  // The 14th (x183.0, y148.5) is the O of "BUYER'S RIGHT TO CANCEL" and is
  // deliberately absent: the detector's alignment rescue admits it, and a tap
  // target floating in a heading is worse than a missing one.

  // Converted Screen Room from nominal 4". Never crossed by a rule -- that is
  // a CONVERSION job the configurator does not model -- but it is a row on the
  // form, so it is the rep's to tick.
  "product.convertedscreen": { page: 0, x: 24.5, y: 835.0 },

  // The drawing block, right of the doors. All three MANUAL.
  "drawing.seeattached": { page: 0, x: 314.5, y: 673.0 },
  "drawing.house.useexisting": { page: 0, x: 517.8, y: 676.2 },
  "drawing.house.modify": { page: 0, x: 566.8, y: 675.8 },

  // The third box on the Fixed glass row, printed before "Number of pieces".
  // The count itself is derived; this box is not, so it stays the rep's.
  "roof.fixedglass.numpieces": { page: 0, x: 186.5, y: 542.0 },

  // ── The band under the roof block: yard sign, HOA, pre-1978 ───────────
  // Both yes/no pairs are in MANUAL_ROWS. A default NO on "Was home built
  // prior to 1978?" is not a tidy guess, it is an answer about lead paint
  // that the Lead Safe addendum on page 3 hangs off.
  "terms.yardsign": { page: 0, x: 24.8, y: 419.8 },
  "terms.partnership": { page: 0, x: 24.8, y: 410.8 },
  "terms.hoa.yes": { page: 0, x: 278.8, y: 418.8 },
  "terms.hoa.no": { page: 0, x: 302.2, y: 418.8 },
  "terms.pre1978.yes": { page: 0, x: 433.2, y: 418.2 },
  "terms.pre1978.no": { page: 0, x: 457.2, y: 417.8 },

  // ── Payment method, bottom right ──────────────────────────────────────
  "payment.finance": { page: 0, x: 347.2, y: 87.2 },
  "payment.checkcharge": { page: 0, x: 491.8, y: 86.2 },
  // ══ PAGE 3, THE LEAD ACKNOWLEDGEMENT (page index 2) ══
  // Added 2026-09-20 with the other three pages. The detector finds 7 squares
  // here and ONE of them is the O of "practices" inside the Option 1
  // paragraph, so it is not mapped; the Pamphlet Receipt box it MISSES is
  // measured instead, and the test carries that one exemption by name.
  "lead.pamphletreceipt": { page: 2, x: 36.0, y: 681.8 },
  "lead.not1978": { page: 2, x: 35.2, y: 591.8 },
  "lead.built1978": { page: 2, x: 35.2, y: 569.8 },
  "lead.option1": { page: 2, x: 91.8, y: 551.2 },
  "lead.option2": { page: 2, x: 91.2, y: 510.2 },
  "lead.declined": { page: 2, x: 33.2, y: 316.2 },
  "lead.unavailable": { page: 2, x: 32.8, y: 271.8 },

  // PAGE 2 (the acknowledgment) and PAGE 4 (the notice of cancellation) have
  // NO checkboxes at all. That is measured, not assumed: the detector reports
  // 0 and 2 respectively, and both of page 4's are letter Os — the O of "OR
  // SALE" and the O of "TO RETURN". Those two pages are lines only.
} as const satisfies Record<string, Mark>;

export type CheckboxId = keyof typeof CHECKBOXES;

/**
 * A value written on a ruled line. `y` is the TEXT BASELINE, not the rule,
 * and `w` is how far the rule runs to the RIGHT of `x` — the width of the
 * line you are writing on, taken from the same detector output as the rest.
 *
 * The width is not decoration. The review screen puts a real input box on each
 * of these, and a box that does not match the printed rule lands the caret
 * somewhere the rep did not point at. Three are not detector-derived and say
 * so where they sit: the To and Email rules (the top of the scan is SKEWED, so
 * they never fit the thickness window) were measured off the same render, and
 * the cap-post colour has no rule at all.
 */
export const TEXT_FIELDS = {
  // ── MEASURED, not eyeballed ───────────────────────────────────────────
  // A checkbox has a detector; the line you write a dimension on did not, so
  // the header above used to say "read it off the numbered PNG with any image
  // viewer". That is the one method CLAUDE.md records failing repeatedly, and
  // it fails this file's own standard. `contract_boxes.py` now finds the RULED
  // LINES too — an unbroken horizontal run of ink, far longer than a glyph and
  // only a pixel or two thick — and writes contract-rules.json beside the box
  // json. Every x/y below is `rule.x0 + 1.5` and `rule.y + 2`: a hair in from
  // the left end, sitting ON the rule the way handwriting does.
  //
  // The comment on each line is the rule it came from and how wide it is,
  // which is the thing to check before choosing a `size`.
  "floor.steps.risers": { page: 0, x: 405, y: 797.5, size: 8, w: 22.6 }, // rule 403.5..439.5 (36.0pt wide)
  "floor.steps.material": { page: 0, x: 528.5, y: 796.5, size: 8, w: 61 }, // rule 527.0..591.0 (64.0pt wide)
  "floor.railing.linft": { page: 0, x: 378.0, y: 781.0, size: 8, w: 49 }, // rule 376.5..428.5 (52.0pt wide)
  "floor.railing.material": { page: 0, x: 482.5, y: 780.0, size: 8, w: 105.5 }, // rule 481.0..589.5 (108.5pt wide)
  "floor.skirting.linft": { page: 0, x: 378.5, y: 772.5, size: 8, w: 49 }, // rule 377.0..429.0 (52.0pt wide)
  "floor.skirting.material": { page: 0, x: 482.5, y: 772.0, size: 8, w: 105 }, // rule 481.0..589.0 (108.0pt wide)
  "floor.tearout.othertext": { page: 0, x: 141.0, y: 774.0, size: 8, w: 129 }, // rule 139.5..271.5 (132.0pt wide)
  "floor.landing.material": { page: 0, x: 383.0, y: 747.5, size: 8, w: 117.5 }, // rule 381.5..502.0 (120.5pt wide)
  "floor.roomdeck.w": { page: 0, x: 117.0, y: 740.5, size: 8, w: 29 }, // rule 115.5..147.5 (32.0pt wide)
  "floor.roomdeck.l": { page: 0, x: 157.0, y: 740.5, size: 8, w: 28.5 }, // rule 155.5..187.0 (31.5pt wide)
  "floor.opendeck.w": { page: 0, x: 117.5, y: 732.0, size: 8, w: 29 }, // rule 116.0..148.0 (32.0pt wide)
  "floor.opendeck.l": { page: 0, x: 157.5, y: 732.0, size: 8, w: 28.5 }, // rule 156.0..187.5 (31.5pt wide)
  "floor.opendeck.material": { page: 0, x: 219.5, y: 731.5, size: 8, w: 65 }, // rule 218.0..286.0 (68.0pt wide)

  // ── THE HEADER BLOCK ───────────────────────────────────────────────────
  // "To" and "Email" are the ONLY two lines on the page the rule detector
  // does not find, and the reason is worth knowing before anyone "fixes" it:
  // the top of this scan is SKEWED. That row drifts about 4pt downward across
  // the page (measured: ink at x31 on the row for y913.5, and at x546 on the
  // row for y910.0), so it never sits inside the detector's 5px thickness
  // window and breaks into pieces. Both coordinates below were measured off
  // that same scan instead, and the gap between the two segments at y911.5 --
  // ink to x302, then nothing until x339 -- is the "Email" label sitting
  // between them, which is what fixes their ends.
  //
  // The skew is real but small: over the 248pt of the To line it is under
  // 2pt, which at 8pt text is invisible. Everything below "To" is level
  // enough for the detector and IS detector-derived.
  "header.to": { page: 0, x: 32.6, y: 916.6, size: 9, w: 245.5 },
  "header.email": { page: 0, x: 338.8, y: 914.9, size: 9, w: 253 },
  "header.address": { page: 0, x: 53.1, y: 899.9, size: 9, w: 245 },
  "header.homephone": { page: 0, x: 361.6, y: 898.3, size: 9, w: 82.5 },
  "header.cellphone": { page: 0, x: 489, y: 896.9, size: 9, w: 105.5 },
  "header.city": { page: 0, x: 36, y: 884.3, size: 9, w: 87.5 },
  "header.state": { page: 0, x: 149, y: 883.4, size: 9, w: 64.5 },
  "header.zip": { page: 0, x: 233.6, y: 883.3, size: 9, w: 64.5 },
  "header.rep": { page: 0, x: 367.5, y: 882.4, size: 9, w: 101.4 },
  "header.estimatedate": { page: 0, x: 521.1, y: 880.8, size: 9, w: 72 }, // L23 520.5..595.5

  // ── The product row's own A x B x C, one set per row ───────────────────
  // Each product line on the form carries its own dimensions, so the set that
  // gets written is the set beside the box that gets crossed. The "Converted
  // Screen Room" row (L61-63) is deliberately absent: that product is never
  // crossed, so its lines can never be filled.
  "product.allseason6.b": { page: 0, x: 464.1, y: 846.3, size: 8, w: 24.2 },
  "product.allseason6.a": { page: 0, x: 382.2, y: 847.6, size: 8, w: 24.2 },
  "product.allseason6.c": { page: 0, x: 545.3, y: 845.7, size: 8, w: 24.2 },
  "product.threeseason4.a": { page: 0, x: 382.6, y: 838.3, size: 8, w: 24.2 },
  "product.threeseason4.b": { page: 0, x: 464.1, y: 838.2, size: 8, w: 24.2 },
  "product.threeseason4.c": { page: 0, x: 545.3, y: 837.3, size: 8, w: 24.2 },
  "product.screen2.a": { page: 0, x: 382.6, y: 821.8, size: 8, w: 24.2 },
  "product.screen2.b": { page: 0, x: 464.1, y: 820.8, size: 8, w: 24.2 },
  "product.screen2.c": { page: 0, x: 545.6, y: 820, size: 8, w: 24.2 },
  "product.roofonly.width": { page: 0, x: 404.8, y: 812.9, size: 8, w: 28.9 },
  "product.roofonly.projection": {
    page: 0,
    x: 531.1,
    y: 812.7,
    size: 8,
    w: 28.2,
  },

  // ── The roof block's own lines ────────────────────────────────────────
  // Every one of these was checked for ink ABOVE the rule before it was
  // written down. The detector finds any unbroken horizontal run, which in
  // this band includes the baseline of bold printed words: L153, L158, L160
  // and L161 all look like fields and are not. The "Wall switch(es)" blank is
  // L155, NOT the L160 sitting on the words themselves.
  "roof.fixedglass.pieces": { page: 0, x: 249.5, y: 540.5, size: 8, w: 29 }, // L132
  "roof.skylight.qty": { page: 0, x: 477.5, y: 531.0, size: 8, w: 25.5 }, // L134
  "roof.ceilingbead.style": { page: 0, x: 465.0, y: 522.5, size: 8, w: 125.5 }, // L141
  "roof.slope": { page: 0, x: 109.5, y: 507.0, size: 8, w: 45 }, // L146
  "roof.mountheight": { page: 0, x: 451.0, y: 505.5, size: 8, w: 45 }, // L150
  // The form PRINTS "days" after this blank, so the value is the number of
  // them and nothing else. Writing "8-20 days" would read "8-20 days days
  // after structure completed" -- and at 8pt it does not fit the 25pt rule.
  "roof.customglassdays": { page: 0, x: 109.0, y: 498.5, size: 8, w: 25 }, // L151
  "other.heatcool.what": { page: 0, x: 99.0, y: 481.5, size: 8, w: 113 }, // L154
  "other.additionaldevices.what": {
    page: 0,
    x: 407.0,
    y: 480.0,
    size: 8,
    w: 185.5,
  }, // L157
  // MEASURED OFF THE PAGE, not off a detected rule, and it is the one that
  // proves why the render matters: the detector merged this blank with the
  // descenders of the words before it into ONE run (L160, x246..296), and
  // the only other candidate (L155) sat on the words themselves. Both looked
  // plausible in the json. The clean span -- rule ink with no glyphs above --
  // is x 276.0..296.25 on the row at y470.5.
  "other.electrical.switches": { page: 0, x: 277.5, y: 472.5, size: 8, w: 18 },
  "other.electrical.sockets": { page: 0, x: 198.5, y: 472.5, size: 8, w: 29 }, // L159
  "other.ceilingfan.what": { page: 0, x: 230.0, y: 463.5, size: 8, w: 66.5 }, // L162

  // NO RULE FOR THIS ONE. The cap-post row ends at "Extrusion" — there is
  // nowhere on it to write a colour, which is why it is the only coordinate in
  // this file not taken from a detected feature. It goes in the gap BELOW
  // PVC/Composite, which is what a rep writing it by hand does (user,
  // 2026-09-19: "people usually just write the color as a quick note under
  // it"). Between the cap-post row at y633.5 and Key lock at y625.5, starting
  // right of the "Key lock" label, so it collides with neither.
  "walls.cappost.color": { page: 0, x: 111, y: 622.8, size: 7, w: 55.5 },
  "installation.start.weeks": { page: 0, x: 137.3, y: 223.4, size: 8, w: 37 },
  "work.completion.estimate": { page: 0, x: 435.9, y: 211.9, size: 8, w: 37 },
  // ══ Added 2026-09-20: the ruled lines the map did not have ══
  // Same method as the boxes above, run over contract-rules.json: a rule with
  // no ink directly above it is a blank to write on, and these were the ones
  // with no TEXT_FIELDS entry. The rest of the "blank" rules on the page are
  // underlines inside bold printed words and the borders of the drawing grid.

  "product.convertedscreen.a": {
    page: 0,
    x: 464.1,
    y: 829.8,
    size: 8,
    w: 24.2,
  },
  "product.convertedscreen.b": {
    page: 0,
    x: 382.6,
    y: 830.2,
    size: 8,
    w: 24.2,
  },
  "product.convertedscreen.c": {
    page: 0,
    x: 545.3,
    y: 829.2,
    size: 8,
    w: 24.2,
  },

  // Both slab rows print "approx. ____ x ____" and neither had a field.
  "floor.newslab.footers.w": { page: 0, x: 191.5, y: 757.0, size: 8, w: 32.5 }, // L84
  "floor.newslab.footers.l": { page: 0, x: 235.0, y: 756.5, size: 8, w: 33 }, // L85
  "floor.newslab.nofooters.w": {
    page: 0,
    x: 217.5,
    y: 748.5,
    size: 8,
    w: 28.5,
  }, // L86
  "floor.newslab.nofooters.l": { page: 0, x: 256.5, y: 748.5, size: 8, w: 29 }, // L87
  "floor.capbottom.othertext": { page: 0, x: 436.5, y: 730.5, size: 8, w: 149 }, // L94

  // WALL HEIGHT A) B) C), on the under-existing row. The app holds these per
  // wall; `roof.slope` further down writes the same numbers on a DIFFERENT
  // line ("Interior roof slopes to approx."), which is the row that asks for
  // the slope. Both lines are on the form and both get filled.
  "walls.height.a": { page: 0, x: 195.5, y: 715.0, size: 8, w: 22.5 }, // L97
  "walls.height.b": { page: 0, x: 228.0, y: 715.0, size: 8, w: 22.5 }, // L98
  "walls.height.c": { page: 0, x: 260.0, y: 714.5, size: 8, w: 23 }, // L99

  // Door colour and style, one pair per door. MANUAL: the configurator has a
  // door STYLE of its own (storm / entry / french) and the form is asking for
  // Champion's product style, which is not the same list.
  "doors.storm.color": { page: 0, x: 422.5, y: 714.0, size: 8, w: 65.5 }, // L101
  "doors.storm.style": { page: 0, x: 512.0, y: 713.5, size: 8, w: 73 }, // L102
  "doors.entry.color": { page: 0, x: 439.0, y: 697.0, size: 8, w: 57.5 }, // L108
  "doors.entry.style": { page: 0, x: 520.0, y: 696.5, size: 8, w: 65.5 }, // L109

  // ── The money block, bottom right. Every figure is the rep's ──────────
  "payment.method": { page: 0, x: 427, y: 140, size: 8, w: 38 },
  "payment.total": { page: 0, x: 498, y: 153, size: 9, w: 85 },
  "payment.down": { page: 0, x: 498, y: 140, size: 9, w: 85 },
  "payment.onorder": { page: 0, x: 497.5, y: 127, size: 9, w: 85 },
  "payment.beforestart": { page: 0, x: 497.5, y: 114, size: 9, w: 85 },
  "payment.final": { page: 0, x: 497.5, y: 100.5, size: 9, w: 85 },
  "payment.financeplan": { page: 0, x: 407, y: 87.5, size: 8, w: 65 },

  // The signature block. The three X lines are NOT here on purpose -- they are
  // signed by hand at the table, and an input box on one invites a typed
  // signature. The date and the two printed names are ordinary values.
  "signature.contractdate": { page: 0, x: 405, y: 65, size: 9, w: 171.5 },
  "signature.printbuyer1": { page: 0, x: 30, y: 43, size: 9, w: 179 },
  "signature.printbuyer2": { page: 0, x: 222.5, y: 43, size: 9, w: 167.5 },
  // ══ PAGE 2, THE CONTRACT ACKNOWLEDGMENT (page index 1) ══
  //
  // SIGNATURE LINES ARE NOT HERE, on any page, and neither are the two
  // (Customer Initials) rules at the top of this one. They are signed and
  // initialled by hand at the table; an input box on one invites a typed
  // signature. The DATE beside each signature is an ordinary value and is in.
  //
  // The Owner and located-at rules are the two on this page the detector
  // cannot see, for the same reason as page 1's To/Email pair: this scan is
  // SKEWED at the top, and those rules drift about 2.5pt across their 540pt
  // run, which is wider than the detector's thickness window. Both were
  // measured off the same render, row by row. At 9pt text the drift is about a
  // quarter of the cap height, so a value written at a constant y still sits
  // on the rule at both ends.
  "ack.owner": { page: 1, x: 57.6, y: 783.9, size: 9, w: 539 },
  "ack.locatedat": { page: 1, x: 71.7, y: 760.4, size: 9, w: 524 },
  "ack.city": { page: 1, x: 83.1, y: 735.7, size: 9, w: 110 },
  "ack.state": { page: 1, x: 243.1, y: 735.2, size: 9, w: 106 },
  "ack.zip": { page: 1, x: 376.1, y: 734.7, size: 9, w: 52 },
  "ack.phone": { page: 1, x: 469.1, y: 735, size: 9, w: 127 },
  "ack.email": { page: 1, x: 133.7, y: 712.4, size: 9, w: 461.5 },
  "ack.rep": { page: 1, x: 117.6, y: 690, size: 9, w: 231.5 },
  "ack.license": { page: 1, x: 404, y: 688.4, size: 9, w: 193 },
  "ack.paymentsby": { page: 1, x: 118.6, y: 615.9, size: 9, w: 261 },
  "ack.greensky.appid": { page: 1, x: 172.1, y: 593.4, size: 9, w: 151.5 },
  "ack.greensky.plan": { page: 1, x: 364.5, y: 592.4, size: 9, w: 152 },
  "ack.total": { page: 1, x: 143.6, y: 569.5, size: 9, w: 180 },
  "ack.down": { page: 1, x: 366, y: 545.4, size: 9, w: 171.5 },
  "ack.onorder": { page: 1, x: 366, y: 522.3, size: 9, w: 171.5 },
  "ack.beforestart": { page: 1, x: 365.5, y: 497.9, size: 9, w: 172 },
  "ack.final": { page: 1, x: 364.6, y: 474.8, size: 9, w: 171.5 },
  "ack.date1": { page: 1, x: 355.6, y: 329.2, size: 9, w: 171 },
  "ack.date2": { page: 1, x: 355.5, y: 267.8, size: 9, w: 171.5 },
  "ack.date3": { page: 1, x: 354.5, y: 183.4, size: 9, w: 171.5 },

  // ══ PAGE 3, THE LEAD ACKNOWLEDGEMENT (page index 2) ══
  "lead.renovationaddress": { page: 2, x: 24.7, y: 470.8, size: 9, w: 548 },
  "lead.printbuyer": { page: 2, x: 244.7, y: 424.9, size: 9, w: 198 },
  "lead.date": { page: 2, x: 460, y: 425.3, size: 9, w: 119.5 },
  // The renovator's self-certification block, only used when nobody signed.
  "lead.pamphlet.address": { page: 2, x: 23.6, y: 165.7, size: 9, w: 422 },
  "lead.pamphlet.how": { page: 2, x: 458, y: 163.9, size: 9, w: 119 },
  "lead.pamphlet.printname": { page: 2, x: 23.6, y: 120.3, size: 9, w: 422 },
  "lead.pamphlet.date": { page: 2, x: 458, y: 119.8, size: 9, w: 114.5 },
  "lead.pamphlet.where": { page: 2, x: 458, y: 72.5, size: 9, w: 114.5 },

  // ══ PAGE 4, THE NOTICE OF CANCELLATION (page index 3) ══
  // Everything below the "I HEREBY CANCEL" line is the CUSTOMER cancelling
  // later, which is why nothing here is ever filled from a design. They are
  // mapped so the page is not a dead sheet in the viewer.
  "cancel.date": { page: 3, x: 514.1, y: 727.2, size: 9, w: 82 },
  "cancel.notlaterthan": { page: 3, x: 306.5, y: 311, size: 9, w: 289.5 },
  "cancel.canceldate": { page: 3, x: 306.5, y: 259.9, size: 9, w: 289 },
  "cancel.printbuyer": { page: 3, x: 22.5, y: 204.9, size: 9, w: 247.5 },
  "cancel.receiptdate": { page: 3, x: 374.5, y: 105.5, size: 9, w: 144 },
  "cancel.receiptyear": { page: 3, x: 543.5, y: 105.5, size: 9, w: 32 },

  // ══ PAGE 5, THE ROOM LAYOUT WORKSHEET (page index 4) ══
  // Champion's own CW18 worksheet, scanned and appended by embed_contract.py
  // (2026-09-21). Its header asks the same questions page 1 does, so every one
  // of these follows page 1 through MIRRORS and the rep types nothing twice.
  //
  // THE BLANK UNDER "To" IS THE ADDRESS (user). The form does not label it --
  // it is a second line for the name to run onto -- but the header has no
  // address blank anywhere else and the rep writes it there.
  //
  // Business Phone is the one line page 1 cannot fill: the app asks for one
  // number and it is already in Home Phone and Cell. It stays red until he
  // writes one, which is correct -- it is his to answer.
  "ws.date": { page: 4, x: 328.5, y: 701, size: 9, w: 241 },
  "ws.to": { page: 4, x: 57, y: 682.5, size: 9, w: 229.5 },
  "ws.email": { page: 4, x: 336, y: 682.5, size: 9, w: 233.5 },
  "ws.address": { page: 4, x: 54.5, y: 661.5, size: 9, w: 231.5 },
  "ws.homephone": { page: 4, x: 362.5, y: 661, size: 9, w: 105.5 },
  "ws.cell": { page: 4, x: 492, y: 660.5, size: 9, w: 77.5 },
  "ws.city": { page: 4, x: 60.5, y: 639.5, size: 9, w: 98 },
  "ws.state": { page: 4, x: 184.5, y: 639.5, size: 9, w: 38.5 },
  "ws.zip": { page: 4, x: 244.5, y: 640, size: 9, w: 41.5 },
  "ws.businessphone": { page: 4, x: 379.5, y: 639.5, size: 9, w: 190 },
} as const satisfies Record<string, Mark & { size?: number; w: number }>;

export type TextFieldId = keyof typeof TEXT_FIELDS;
