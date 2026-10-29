/**
 * EVERY ROW OF THE CONTRACT, IN FORM ORDER — what each mark on the page is
 * CALLED.
 *
 * This was the review screen's row list. The screen is now the page itself
 * (user, 2026-09-19: "click directly on the pdf"), so the rep never reads
 * these words — the printed form carries them. A SCREEN READER does not:
 * the page is an image, so without this every one of the 184 controls on that
 * screen would announce as nothing at all. Each target takes its
 * accessibilityLabel from here.
 *
 * Kept OUT of the component for the same reason as before, which still holds:
 * `tests/contract.test.mjs` has to load it without a React renderer to check it
 * against contractMap both ways. A coordinate with no row is an unlabelled
 * control; a row with no coordinate is a label for a mark that does not
 * exist. Neither looks wrong from one file alone.
 *
 * FORM ORDER is kept even though nothing renders in order any more. It is how
 * the list stays checkable against the paper, and it is what makes adding a
 * row next to its neighbours obvious rather than a search.
 */
/** A YES/NO row is Yes, No, or left blank for the rep to write on the page. */
export type Tri = "yes" | "no" | null;

export type Row =
  | { kind: "yesno"; row: string; label: string }
  | { kind: "check"; id: string; label: string }
  | { kind: "text"; id: string; label: string };

const yesno = (row: string, label: string): Row => ({ kind: "yesno", row, label });
const check = (id: string, label: string): Row => ({ kind: "check", id, label });
const text = (id: string, label: string): Row => ({ kind: "text", id, label });

/**
 * Every row on page 1 of the contract, IN FORM ORDER — so this list can be
 * read against the paper a row at a time.
 */
export const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: "Header",
    rows: [
      text("header.to", "To"),
      text("header.email", "Email"),
      text("header.address", "Address"),
      text("header.homephone", "Home phone"),
      text("header.cellphone", "Cell / other"),
      text("header.city", "City"),
      text("header.state", "State"),
      text("header.zip", "Zip"),
      text("header.rep", "Champion rep"),
      text("header.estimatedate", "Estimate date"),
    ],
  },
  {
    title: "Product",
    rows: [
      check("product.allseason6", 'All-Season Vinyl, nominal 6"'),
      text("product.allseason6.a", "  A)"),
      text("product.allseason6.b", "  B)"),
      text("product.allseason6.c", "  C)"),
      check("product.threeseason4", '3-Season Aluminum, nominal 4"'),
      text("product.threeseason4.a", "  A)"),
      text("product.threeseason4.b", "  B)"),
      text("product.threeseason4.c", "  C)"),
      check("product.convertedscreen", 'Converted Screen Room from nominal 4"'),
      text("product.convertedscreen.a", "  A)"),
      text("product.convertedscreen.b", "  B)"),
      text("product.convertedscreen.c", "  C)"),
      check("product.screen2", 'Aluminum Screen Room, nominal 2"'),
      text("product.screen2.a", "  A)"),
      text("product.screen2.b", "  B)"),
      text("product.screen2.c", "  C)"),
      check("product.roofonly", "Roof Only Patio Cover"),
      text("product.roofonly.width", "  Width"),
      text("product.roofonly.projection", "  Projection"),
    ],
  },
  {
    title: "Floor system",
    rows: [
      yesno("floor.onexisting", "On customer's existing"),
      check("floor.onexisting.slab", "  Concrete slab"),
      check("floor.onexisting.deck", "  Deck"),
      yesno("floor.steps", "Steps"),
      text("floor.steps.risers", "  Approx # of risers"),
      check("floor.steps.open", "  Open"),
      check("floor.steps.closed", "  Closed"),
      text("floor.steps.material", "  Material"),
      yesno("floor.tearout", "Tear out existing"),
      check("floor.tearout.slab", "  Slab"),
      check("floor.tearout.deck", "  Deck"),
      check("floor.tearout.roof", "  Roof"),
      check("floor.tearout.rails", "  Rails"),
      check("floor.tearout.screen", "  Screen"),
      check("floor.tearout.walls", "  Walls"),
      check("floor.tearout.other", "  Other"),
      text("floor.tearout.othertext", "    Other — what"),
      yesno("floor.railing", "Railing"),
      text("floor.railing.linft", "  Approx lin ft"),
      text("floor.railing.material", "  Material"),
      yesno("floor.skirting", "Skirting"),
      text("floor.skirting.linft", "  Approx lin ft"),
      text("floor.skirting.material", "  Material"),
      yesno("floor.footer.existing", "Footer for existing slab"),
      yesno("floor.insulate", "Insulate under existing wood floor"),
      yesno("floor.newslab.footers", "Pour new concrete slab WITH footers"),
      text("floor.newslab.footers.w", "  Approx width"),
      text("floor.newslab.footers.l", "  Approx length"),
      yesno("floor.subfloor", '3/4" sub floor'),
      yesno("floor.newslab.nofooters", "Pour new open slab WITHOUT footers"),
      text("floor.newslab.nofooters.w", "  Approx width"),
      text("floor.newslab.nofooters.l", "  Approx length"),
      yesno("floor.landing", "Landing"),
      text("floor.landing.material", "  Material"),
      yesno("floor.roomdeck", "Room deck"),
      text("floor.roomdeck.w", "  Approx width"),
      text("floor.roomdeck.l", "  Approx length"),
      check("floor.roomdeck.framed", "  Framed"),
      check("floor.roomdeck.polydeck", "  Polydeck"),
      yesno("floor.resupport", "Re-support existing deck"),
      yesno("floor.opendeck", "Open deck"),
      text("floor.opendeck.w", "  Approx width"),
      text("floor.opendeck.l", "  Approx length"),
      text("floor.opendeck.material", "  Material"),
      yesno("floor.capbottom", "Cap bottom"),
      check("floor.capbottom.capyes", "  Yes"),
      check("floor.capbottom.capno", "  No"),
      check("floor.capbottom.other", "  Other"),
      text("floor.capbottom.othertext", "    Other — what"),
    ],
  },
  {
    title: "Walls",
    rows: [
      yesno("walls.underexisting", "Under customer's existing roof"),
      // NOT indented, so NOT gated on the under-existing answer: those three
      // blanks share a printed line with that row but ask their own question,
      // and the app fills them from the design either way. Indent them and a
      // room that is not under an existing roof loses heights it derived.
      text("walls.height.a", "Wall height A)"),
      text("walls.height.b", "Wall height B)"),
      text("walls.height.c", "Wall height C)"),
      yesno("walls.color", "Wall colour"),
      check("walls.color.white", "  White"),
      check("walls.color.tan", "  Tan"),
      check("walls.color.bronze", "  Bronze"),
      yesno("walls.leavesiding", "Leave existing siding on back wall"),
      yesno("walls.singlepane", 'Single pane non-insulated glass'),
      yesno("walls.g1", "Double pane insulated, Champion G1"),
      yesno("walls.kneewall.aluminum", "Knee wall with aluminum skin"),
      check("walls.kneewall.aluminum.white", "  White"),
      check("walls.kneewall.aluminum.tan", "  Tan"),
      check("walls.kneewall.aluminum.bronze", "  Bronze"),
      yesno("walls.kneewall.vinyl", "Knee wall with vinyl skin"),
      check("walls.kneewall.vinyl.white", "  White"),
      check("walls.kneewall.vinyl.tan", "  Tan"),
      yesno("walls.fixedglasskneewall", "Fixed glass knee walls"),
      check("walls.fixedglasskneewall.loc.a", "  A"),
      check("walls.fixedglasskneewall.loc.b", "  B"),
      check("walls.fixedglasskneewall.loc.c", "  C"),
      yesno("walls.transom", "Transom glass and/or solid fill"),
      check("walls.transom.glass.a", "  Glass A"),
      check("walls.transom.glass.b", "  Glass B"),
      check("walls.transom.glass.c", "  Glass C"),
      check("walls.transom.panel.a", "  Panel A"),
      check("walls.transom.panel.b", "  Panel B"),
      check("walls.transom.panel.c", "  Panel C"),
      yesno("walls.cappost", "Cap existing posts"),
      check("walls.cappost.pvc", "  PVC / composite"),
      check("walls.cappost.extrusion", "  Extrusion"),
      text("walls.cappost.color", "  Colour"),
      yesno("walls.keylock", "Key lock"),
    ],
  },
  {
    title: "Specialized doors",
    rows: [
      yesno("doors.storm", "Storm / screen: outswing"),
      check("doors.storm.lefthinge", "  Left hinge"),
      check("doors.storm.righthinge", "  Right hinge"),
      check("doors.storm.osli", "  OSLI"),
      text("doors.storm.color", "  Colour"),
      text("doors.storm.style", "  Style"),
      check("doors.storm.loc.a", "  Location A"),
      check("doors.storm.loc.b", "  Location B"),
      check("doors.storm.loc.c", "  Location C"),
      yesno("doors.entry", "Entry"),
      check("doors.entry.inswing", "  Inswing"),
      check("doors.entry.outswing", "  Outswing"),
      check("doors.entry.lefthinge", "  Left hinge"),
      check("doors.entry.righthinge", "  Right hinge"),
      check("doors.entry.osli", "  OSLI"),
      text("doors.entry.color", "  Colour"),
      text("doors.entry.style", "  Style"),
      check("doors.entry.loc.a", "  Location A"),
      check("doors.entry.loc.b", "  Location B"),
      check("doors.entry.loc.c", "  Location C"),
    ],
  },
  {
    title: "Drawing",
    rows: [
      check("drawing.seeattached", "See attached drawing"),
      check("drawing.house.useexisting", "House: use existing"),
      check("drawing.house.modify", "House: modify"),
    ],
  },
  {
    title: "Roof",
    rows: [
      yesno("roof.studio", "Studio roof"),
      check("roof.studio.white", "  White"),
      check("roof.studio.tan", "  Tan"),
      check("roof.studio.4in", '  4"'),
      check("roof.studio.6in", '  6"'),
      yesno("roof.gable", "Gable roof"),
      check("roof.gable.white", "  White"),
      check("roof.gable.tan", "  Tan"),
      check("roof.gable.4in", '  4"'),
      check("roof.gable.6in", '  6"'),
      yesno("roof.fixedglass", "Fixed glass gable / wing"),
      check("roof.fixedglass.gable", "  Gable"),
      check("roof.fixedglass.wing", "  Wing"),
      check("roof.fixedglass.numpieces", "  Number of pieces"),
      text("roof.fixedglass.pieces", "  Number of pieces — how many"),
      yesno("roof.wingpanel", "Solid wing panel"),
      yesno("roof.tiein", "Gable / studio tie-in"),
      yesno("roof.gutter", "Gutter and downspout"),
      yesno("roof.shingles", "Shingles"),
      yesno("roof.rolled", "Rolled roofing"),
      yesno("roof.skylight", "Skylight"),
      check("roof.skylight.vented", "  Vented"),
      check("roof.skylight.nonvented", "  Non-vented"),
      text("roof.skylight.qty", "  Qty"),
      yesno("roof.ceilingbead", "Interior vinyl ceiling bead board"),
      text("roof.ceilingbead.style", "  Style"),
      // Not yes/no rows: three plain boxes on one line, all MANUAL.
      check("roof.attaches.wallmount", "Attaches to house: wall mount"),
      check("roof.attaches.overbuild", "Attaches to house: overbuild"),
      check("roof.attaches.soffitcutback", "Attaches to house: soffit cutback"),
      text("roof.slope", "Interior roof slopes to approx. (ft)"),
      text("roof.mountheight", "Approx. mounting height (ft)"),
      text("roof.customglassdays", "Custom glass to take approx. (days)"),
    ],
  },
  {
    title: "Other",
    rows: [
      yesno("other.heatcool", "Heat / cool unit"),
      text("other.heatcool.what", "  Which unit"),
      yesno("other.electrical", "Electrical package"),
      text("other.electrical.sockets", "  Wall sockets"),
      text("other.electrical.switches", "  Wall switches"),
      yesno("other.additionaldevices", "Additional devices"),
      text("other.additionaldevices.what", "  Which devices"),
      yesno("other.ceilingfan", "Ceiling fan"),
      text("other.ceilingfan.what", "  Fan details"),
    ],
  },
  {
    title: "Approvals",
    rows: [
      check("terms.yardsign", "Champion to display a yard sign"),
      check("terms.partnership", "Customer Partnership Program"),
      yesno("terms.hoa", "HOA approval needed"),
      yesno("terms.pre1978", "Was home built prior to 1978?"),
    ],
  },
  {
    // Two blanks buried in the terms paragraph, below the Approvals band.
    title: "Timing",
    rows: [
      text("installation.start.weeks", "Start installation approximately (weeks)"),
      text("work.completion.estimate", "Work substantially completed in (days)"),
    ],
  },
  {
    title: "Payment",
    rows: [
      text("payment.total", "Total investment"),
      text("payment.down", "Down payment (30%)"),
      text("payment.method", "  Down payment method"),
      text("payment.onorder", "Upon order of manufactured materials (30%)"),
      text("payment.beforestart", "Before the start of installation (30%)"),
      text("payment.final", "At substantial completion (final balance)"),
      check("payment.finance", "Method: finance plan"),
      text("payment.financeplan", "  Finance plan #"),
      check("payment.checkcharge", "Method: check or charge"),
      text("signature.contractdate", "Contract date"),
      text("signature.printbuyer1", "Print buyer's name"),
      text("signature.printbuyer2", "Print buyer's name (second)"),
    ],
  },
  // ══ PAGE 2 — Contract Acknowledgment & Funding Authorization ══
  {
    title: "Acknowledgment (page 2)",
    rows: [
      text("ack.owner", "Owner"),
      text("ack.locatedat", "Located at"),
      text("ack.city", "In the city of"),
      text("ack.state", "State of"),
      text("ack.zip", "Zip"),
      text("ack.phone", "Phone"),
      text("ack.email", "Customer email address"),
      text("ack.rep", "Sales representative"),
      text("ack.license", "License #"),
      text("ack.paymentsby", "Payments by"),
      text("ack.greensky.appid", "GreenSky application ID"),
      text("ack.greensky.plan", "GreenSky plan #"),
      text("ack.total", "Total contract price"),
      text("ack.down", "Down payment (30%)"),
      text("ack.onorder", "Upon order of manufactured material (30%)"),
      text("ack.beforestart", "Before the start of installation (30%)"),
      text("ack.final", "At substantial completion (remainder)"),
      text("ack.date1", "Date beside the first customer signature"),
      text("ack.date2", "Date beside the second customer signature"),
      text("ack.date3", "Date beside the company signature"),
    ],
  },
  // ══ PAGE 3 — Lead Acknowledgement ══
  {
    title: "Lead acknowledgement (page 3)",
    rows: [
      check("lead.pamphletreceipt", "Pamphlet receipt"),
      check("lead.not1978", "Home was NOT built prior to 1978"),
      check("lead.built1978", "Home was built prior to 1978"),
      check("lead.option1", "  Option 1: Champion will test for lead"),
      check("lead.option2", "  Option 2: buyer assumes lead positive"),
      text("lead.renovationaddress", "Renovation address"),
      text("lead.printbuyer", "Print buyer's name"),
      text("lead.date", "Date"),
      check("lead.declined", "Self-certification: occupant declined"),
      check("lead.unavailable", "Self-certification: unavailable for signature"),
      text("lead.pamphlet.address", "Address where pamphlet was left"),
      text("lead.pamphlet.how", "How it was left or delivered"),
      text("lead.pamphlet.printname", "Printed name of person certifying delivery"),
      text("lead.pamphlet.date", "Attempted delivery date"),
      text("lead.pamphlet.where", "Where pamphlet is placed"),
    ],
  },
  // ══ PAGE 4 — Notice of Cancellation ══
  {
    title: "Notice of cancellation (page 4)",
    rows: [
      text("cancel.date", "Date"),
      text("cancel.notlaterthan", "Not later than midnight of"),
      text("cancel.canceldate", "I hereby cancel this transaction — date"),
      text("cancel.printbuyer", "Print buyer's name"),
      text("cancel.receiptdate", "Receipt of cancellation statement — date"),
      text("cancel.receiptyear", "Receipt of cancellation statement — year"),
    ],
  },
  // ══ PAGE 5 — Room layout worksheet ══
  // Its header asks page 1's questions again, so every line here follows page
  // 1 through MIRRORS. The big box below them is not in this list because
  // nothing in it is a control: the layout is DRAWN, from contractLayout.
  {
    title: "Room layout worksheet (page 5)",
    rows: [
      text("ws.date", "Date"),
      text("ws.to", "To"),
      text("ws.email", "E-mail"),
      text("ws.address", "Address"),
      text("ws.homephone", "Home phone"),
      text("ws.cell", "Cell"),
      text("ws.city", "City"),
      text("ws.state", "State"),
      text("ws.zip", "Zip"),
      text("ws.businessphone", "Business phone"),
    ],
  },
];

/**
 * WHICH MARK SWITCHES A CONTROL ON — child id -> the checkbox that gates it.
 *
 * A row answered NO takes its own sub-boxes and blanks off the screen with it
 * (user, 2026-09-20), and only the product line that is actually CROSSED shows
 * its A x B x C. Hidden means hidden: not drawn, not counted in "left for you",
 * and not exported even if something had been typed there before the answer
 * changed.
 *
 * DERIVED FROM THE INDENT ABOVE, not from a second list. A child row is
 * already written with two leading spaces in its label — that is how this file
 * has always shown what belongs to what — so the nesting is stated once and
 * cannot drift from the thing it is supposed to describe. Add an indented row
 * and it is gated from the next render.
 *
 * ONE LEVEL, on purpose. The form never nests further than this, and a
 * transitive version would need a cycle check for a payoff nothing asks for.
 *
 * A child under a plain TEXT row (Down payment -> its Method blank) has no
 * gating checkbox and always shows: there is nothing there to answer NO to.
 */
export const GATED_BY: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const s of SECTIONS) {
    // gates[d] = what a row indented one level deeper than depth d hangs off.
    const gates: (string | null)[] = [];
    for (const r of s.rows) {
      const d = (r.label.length - r.label.trimStart().length) >> 1;
      const self = r.kind === "yesno" ? r.row + ".yes" : r.id;
      const gate = d > 0 ? gates[d - 1] : null;
      if (gate) out[self] = gate;
      gates.length = d;
      gates[d] = r.kind === "yesno" || r.kind === "check" ? self : null;
    }
  }
  return out;
})();

/** Is this control switched on, given what is currently crossed? */
export const isVisible = (id: string, checked: (id: string) => boolean): boolean => {
  const gate = GATED_BY[id];
  // Transitive: "Other — what" needs Other crossed AND Tear out answered YES.
  return !gate || (checked(gate) && isVisible(gate, checked));
};

/**
 * WHERE A BLANK REPEATS A BLANK — target id -> how to build it from the rest.
 *
 * The contract asks for the same things twice. Page 2's funding authorization
 * repeats page 1's money block line for line ("Total Investment" is "Total
 * Contract Price") and repeats the customer's name, address and contact
 * details underneath it; page 3's Renovation Address is the same address
 * again. The rep was typing each of them a second and third time (user,
 * 2026-09-20).
 *
 * THESE ARE LIVE, NOT DERIVED FROM THE DESIGN, which is why they are here and
 * not in contractFill. Nothing in the app knows the contract price or the
 * customer's street address — the rep types those on the review screen — so
 * the copy has to happen as he types, against what is on screen.
 *
 * TYPING IN A TARGET WINS. `resolveTexts` only fills a target that is EMPTY,
 * so page 2's phone can differ from page 1's the moment anyone wants it to,
 * and clearing it again puts it back to following. There is no "unlinked"
 * state to get stuck in.
 *
 * A source is never itself a target — the test pins that — so this resolves in
 * one pass with no ordering to get wrong.
 */
type Lookup = (id: string) => string;
const copy = (from: string) => (get: Lookup) => get(from);

/** "123 Main St, Charlotte, NC 28216" from the four boxes page 1 splits it into. */
const usAddress = (get: Lookup) => {
  const street = get("header.address");
  const city = get("header.city");
  const region = [get("header.state"), get("header.zip")].filter(Boolean).join(" ");
  return [street, city, region].filter(Boolean).join(", ");
};

export const MIRRORS: Record<string, (get: Lookup) => string> = {
  // Page 2's money block IS page 1's, row for row.
  "ack.total": copy("payment.total"),
  "ack.down": copy("payment.down"),
  "ack.onorder": copy("payment.onorder"),
  "ack.beforestart": copy("payment.beforestart"),
  "ack.final": copy("payment.final"),

  // ...and the customer block above it. LICENSE # IS DELIBERATELY ABSENT
  // (user): it is the installer's number, not anything page 1 carries.
  "ack.owner": copy("header.to"),
  "ack.locatedat": copy("header.address"),
  "ack.city": copy("header.city"),
  "ack.state": copy("header.state"),
  "ack.zip": copy("header.zip"),
  "ack.phone": copy("header.homephone"),
  "ack.email": copy("header.email"),
  "ack.rep": copy("header.rep"),

  // Page 3 gives the address ONE long rule instead of four boxes, so the four
  // are put back together rather than the street alone being copied across.
  "lead.renovationaddress": usAddress,

  // Page 5's worksheet header is page 1's header, box for box. BUSINESS PHONE
  // is the one it asks for that page 1 does not: the app holds ONE number and
  // it is already in Home Phone and Cell, so guessing it is the business one
  // would be the app claiming to know which kind it is. It stays the rep's.
  "ws.to": copy("header.to"),
  "ws.email": copy("header.email"),
  "ws.address": copy("header.address"),
  "ws.homephone": copy("header.homephone"),
  "ws.cell": copy("header.cellphone"),
  "ws.city": copy("header.city"),
  "ws.state": copy("header.state"),
  "ws.zip": copy("header.zip"),
  // The worksheet is written at the same table on the same day, so its Date
  // follows the estimate date rather than being a second thing to remember.
  "ws.date": copy("header.estimatedate"),
};

/**
 * The values to SHOW and to DRAW: what the rep typed, plus every mirror that
 * he has left empty. Pure, so the test runs it without a screen.
 */
export function resolveTexts(raw: Record<string, string>): Record<string, string> {
  const get = (id: string) => (raw[id] ?? "").trim();
  const out = { ...raw };
  for (const [target, build] of Object.entries(MIRRORS)) {
    if (get(target)) continue;
    const v = build(get);
    if (v) out[target] = v;
  }
  return out;
}

/**
 * Every id this list names. Exported for the test, which compares it against
 * contractMap so a coordinate cannot exist without a name for it.
 */
export function reviewableIds(): { checks: string[]; texts: string[] } {
  const checks: string[] = [];
  const texts: string[] = [];
  for (const s of SECTIONS) {
    for (const r of s.rows) {
      if (r.kind === "yesno") checks.push(r.row + ".yes", r.row + ".no");
      else if (r.kind === "check") checks.push(r.id);
      else texts.push(r.id);
    }
  }
  return { checks, texts };
}
