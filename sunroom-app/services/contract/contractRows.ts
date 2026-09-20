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
 * `__test_contract.mjs` has to load it without a React renderer to check it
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
      text("floor.tearout.othertext", "  Other — what"),
      yesno("floor.railing", "Railing"),
      text("floor.railing.linft", "  Approx lin ft"),
      text("floor.railing.material", "  Material"),
      yesno("floor.skirting", "Skirting"),
      text("floor.skirting.linft", "  Approx lin ft"),
      text("floor.skirting.material", "  Material"),
      yesno("floor.footer.existing", "Footer for existing slab"),
      yesno("floor.insulate", "Insulate under existing wood floor"),
      yesno("floor.newslab.footers", "Pour new concrete slab WITH footers"),
      yesno("floor.subfloor", '3/4" sub floor'),
      yesno("floor.newslab.nofooters", "Pour new open slab WITHOUT footers"),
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
    ],
  },
  {
    title: "Walls",
    rows: [
      yesno("walls.underexisting", "Under customer's existing roof"),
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
      check("doors.storm.loc.a", "  Location A"),
      check("doors.storm.loc.b", "  Location B"),
      check("doors.storm.loc.c", "  Location C"),
      yesno("doors.entry", "Entry"),
      check("doors.entry.inswing", "  Inswing"),
      check("doors.entry.outswing", "  Outswing"),
      check("doors.entry.lefthinge", "  Left hinge"),
      check("doors.entry.righthinge", "  Right hinge"),
      check("doors.entry.osli", "  OSLI"),
      check("doors.entry.loc.a", "  Location A"),
      check("doors.entry.loc.b", "  Location B"),
      check("doors.entry.loc.c", "  Location C"),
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
      text("roof.fixedglass.pieces", "  Number of pieces"),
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
];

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
