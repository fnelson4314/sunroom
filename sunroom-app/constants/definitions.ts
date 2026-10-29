// Champion's "Sunroom Definitions" worksheet (03.10.25), typed out from the
// scanned PDF so it reads sharp at any size and can be searched. Wording is the
// sheet's own; only obvious scan typos were fixed. Re-type a row here when
// Champion reissues the sheet. Shown by components/DefinitionsSheet.tsx.

export type Definition = { name: string; def: string; note?: string };
export type DefinitionSection = { title: string; rows: Definition[] };

export const DEFINITIONS: DefinitionSection[] = [
  {
    title: "Demo",
    rows: [
      {
        name: "Demo Wood Deck (includes disposal)",
        def: "Demo wood deck and railings (includes disposal); include stair sq ft. Additional charge for decks over 4' or 2nd story decks, see deck options. Exterior wood deck only, i.e. tile removal is an additional charge; additional charge for wider steps.",
        note: "Additional charge for removing each existing pier, decks over 4 ft tall and second story demo.",
      },
      { name: "Demo Aluminum Roof (includes disposal)", def: "Demo aluminum roof (includes disposal). Additional charge for second story.", note: "Add charge if a second story." },
      { name: "Demo Screen Walls (includes disposal)", def: "Demo screen walls (includes disposal). Does not include the removal of structural columns.", note: "Add charge if a second story." },
      {
        name: "Demo Aluminum Patio Rooms, wall sq ft (includes disposal)",
        def: "Demo aluminum patio rooms (includes disposal); square footage calculated by wall sq ft. Additional charge for second story or above 4'.",
        note: "Add charge if a second story.",
      },
      {
        name: "Demo Wood Walls or Wood Roof (includes disposal)",
        def: "Demo wood walls or wood roof (includes disposal), based on sq ft of walls and roof. Additional charge for second story or above 4'.",
        note: "Add charge if a second story.",
      },
      { name: "Demo Railing (includes disposal)", def: "Demo railing (includes disposal), per lin ft." },
      { name: "Cut off overhangs: 2 ft or less (includes disposal and blocking)", def: "For an overhang 2 ft or less, cut off overhangs (includes disposal and blocking)." },
      { name: "Cut off overhangs: greater than 2 ft (includes disposal and blocking)", def: "For an overhang greater than 2 ft, cut off overhangs (includes disposal and blocking)." },
      { name: "Demo Deck Boards", def: "Remove deck boards for overlay." },
      {
        name: "Bust out Piers",
        def: "Concrete piers. Includes excavation, haul away overburden, sono tube, and rebar if required per engineering, to a depth to local code.",
        note: "If existing slab, must add saw cuts and concrete removal; if interior will require 4 saw cuts.",
      },
      { name: "Bust out old footers (lin ft)", def: "Demo and removal of existing footings up to 12\" in width, 18\" in depth (see installation manager for sizes beyond)." },
      { name: "Bust out old 4\" slab only (includes haul away)", def: "Bust out old 4\" slab only (includes haul away). Includes demo for a slab only and haul away overburden." },
      { name: "Bust out Concrete Steps", def: "Cost per step (includes haul away)." },
      { name: "Bust out Brick Steps", def: "Cost per step (includes haul away)." },
      { name: "Cut Concrete (saw cuts) / Demo Concrete (includes haul away)", def: "Charge this line item when cutting the concrete slab is needed for footings or piers.", note: "If not at edge, requires additional saw cuts." },
      { name: "Elevated Demo (demo on platform greater than 4' off the ground, sq ft walls & roof)", def: "" },
    ],
  },
  {
    title: "Concrete work",
    rows: [
      { name: "Minimum concrete price", def: "Minimum concrete price. Required for all continuous footings for flat work as a min price. Pier pricing separate, see below." },
      {
        name: "4\" concrete slab up to 6\" above grade for room",
        def: "Includes excavation, gravel base, compaction, wire mesh, 4000 psi concrete, and hard trowel finish up to 6\".",
        note: "Could be overpour, 3\" min depth.",
      },
      {
        name: "Slabs out of ground, per 6\" increments (additional to above)",
        def: "This is required per square foot when the slab is over 6\" out of the ground.",
        note: "This is per 6\" and additional to above.",
      },
      { name: "Footers: 12\" width with new slab (on grade)", def: "Monolithic footing for new slab; this is when pouring a new slab floor for the room." },
      {
        name: "Footers: 12\" width with existing slab (on grade)",
        def: "Adding footer to an existing slab (does not include saw cuts); this is for adding footings for a room using the existing slab.",
        note: "Add for each saw cut (if interior will require 2 cuts).",
      },
      { name: "Footers 12\"-18\" above grade (over 18\" must build deck)", def: "This is foundation wall out of the ground; this is additional to the footing price." },
      {
        name: "Concrete Piers",
        def: "Concrete piers. Includes excavation, haul away overburden, sono tube, and rebar if required per engineering, to a depth to local code.",
        note: "If existing slab, must add saw cuts and concrete removal; if interior will require 4 saw cuts.",
      },
      { name: "Bust out old footers", def: "Demo and removal of existing footings up to 12\" in width, 18\" in depth (see installation manager for sizes beyond)." },
      { name: "Bust out old 4\" slab only (includes haul away)", def: "Includes demo for a slab only and haul away overburden." },
      { name: "Minimum charge to bust out concrete or step", def: "Minimum charge to bust out concrete or step (each). Price to demo and remove each concrete tread; addition charge per step." },
      { name: "Sidewalks and open slab (broom finish)", def: "Concrete outside of the room. Includes excavation, gravel base, compaction, wire mesh, 4000 psi concrete." },
      { name: "Steps (per tread) Build", def: "Includes form, place, and facing (per 4 ft wide)." },
      { name: "Cut Concrete (saw cuts) / Demo Concrete (includes haul away)", def: "Charge this line item when cutting the concrete slab is needed for footings or piers.", note: "If not at edge, requires additional saw cuts." },
      { name: "Concrete Pump (restricted access)", def: "Required for all jobs with restricted access." },
      { name: "Cap Sprinkler Heads", def: "" },
    ],
  },
  {
    title: "Deck",
    rows: [
      {
        name: "Basic deck package for ROOMS (only includes up to 3 stairs)",
        def: "Basic deck package for rooms only; includes 3 steps, posts, piers and subfloor. Excludes insulation (extra charge). Does not include landing.",
        note: "Additional charge for deck insulation; add if over 4 ft tall, if more than 3 steps, if second story or any other deck extras. For a gable, add posts to the A & C walls.",
      },
      {
        name: "Polydeck: min 18\" above grade, includes 3 steps, carriage beam (over 16 ft needs special engineering)",
        def: "Includes 3 steps, 3/4 in plywood, up to 1 beam, posts and piers. Add for decks over 4' in elevation. Does not include landing. Over 12 ft projection, add 1 carriage beam the width of the deck.",
        note: "Add if over 4 ft tall or a second story. Over 16 ft needs special engineering. For a gable, add a post to the A & C walls.",
      },
      {
        name: "Basic beef-up existing deck",
        def: "Includes doubling of rim joists, joist hangers as needed, new posts and piers as needed. Add for handrail throughout, carriage beam and footings for spans over 12', tear up of deck boards (if needed). Add for decks over 4' in elevation; add if more than 3 stairs. Does not include landing.",
        note: "Decks must be in very good shape, and 18 inches from the bottom of the deck to the ground. Exclusion must be by the National Sunroom Operations Manager.",
      },
      { name: "Minimum Deck Beef Up", def: "Includes doubling up all perimeters with new posts and piers for the B wall.", note: "Must still add for A and C wall posts and piers for gable rooms." },
      {
        name: "Open Decking: 5/4\" deck boards, not including railing (includes up to 3 stairs)",
        def: "Open decking, 5/4\" deck boards. Add for railing, footings (if needed). Add for decks over 4' in elevation; add if more than 3 stairs.",
        note: "Add railing, landing, and additional steps.",
      },
      { name: "Cedar Open Decking", def: "Cedar open decking, rail and stairs with green treated framing." },
      { name: "Cedar Step & Rail", def: "" },
      { name: "Composite step and rail", def: "Vinyl steps and rail. Includes standard color offering (see installation manager for colors). Add for each additional tread.", note: "Each step is 8 inches high." },
      {
        name: "Decks over 4' (per foot over)",
        def: "Per ft, round up to the highest foot. If 5 ft 3 in in height, round up to 6 ft (6 ft - 4 ft = 2 times this price).",
        note: "Cost per foot over 4 ft (round up height).",
      },
    ],
  },
  {
    title: "Deck options",
    rows: [
      {
        name: "Insulate under decks or ceilings R30 sq ft (include PT plywood or soffit)",
        def: "Insulate under decks R30. Requires 2x8 joists. Includes un-faced fiberglass insulation and vapor barrier; includes pressure treated plywood or soffit.",
      },
      { name: "3/4\" OSB overlay (includes vapor barrier)", def: "3/4\" OSB overlay (includes vapor barrier).", note: "Also may add removal of deck boards if the sunroom floor will be above threshold." },
      { name: "3/4\" Foamboard under plywood", def: "" },
      {
        name: "PT Plywood under deck or soffit sq ft (excludes insulation)",
        def: "Pressure treated plywood under deck or soffit. Requires 24\" clearance from the bottom of the joist. Excludes insulation, painting or staining.",
        note: "Excludes insulation.",
      },
      { name: "Screen under deck", def: "Deck square foot." },
      { name: "Step greater than 4 ft wide", def: "Per foot of width greater than 4 ft, multiplied by the number of steps." },
      {
        name: "Vinyl skirting (height 2 ft or less at highest point)",
        def: "Vinyl skirting (for calculating sq ft, use 2 ft for height and actual deck width for width). Includes pressure treated framing and standard vinyl color offerings (see installation manager).",
        note: "Height 2 ft or less.",
      },
      {
        name: "Vinyl skirting over 2 ft in height at highest point",
        def: "For height, measure at the highest point and round up to the next foot (e.g. 2 ft 3 in is 3 ft). Includes framing and materials for skirting.",
        note: "Over 2 ft high (round up to the nearest foot).",
      },
      {
        name: "Carriage Beam (includes posts and concrete piers)",
        def: "Carriage beam required for poly decks over 12' in projection, cantilevered floors/bays, homes without plywood sheeting on exterior or brick exterior (check with local sunroom management).",
        note: "Add when attaching deck to house cantilever, or brick (width of room).",
      },
      { name: "Trap/hinged door in deck floor or in skirting", def: "Includes framing, hinges, and latch." },
      { name: "Landing 5/4 Deck Boards", def: "4x4 landing with 5/4 deck boards; includes posts, piers, and railing. Must add for steps.", note: "Must add for concrete landing." },
      { name: "Landing Cedar", def: "4x4 landing with cedar deck boards; includes posts, piers, and railing. Must add for steps.", note: "Must add for concrete landing." },
      { name: "Landing Composite", def: "4x4 landing with composite deck boards; includes posts, piers, and railing. Must add for steps.", note: "Must add for concrete landing." },
      { name: "Railing: wood 2x2 (up to 36\" high, 4\" OC)", def: "Includes wood pickets, four piece rail, and keyhole grab rail. Excludes painting, staining." },
      { name: "Railing: Cedar (up to 36\" high, 4\" OC)", def: "Cedar 2x2. Includes wood pickets, four piece rail, and keyhole grab rail. Excludes painting, staining." },
      { name: "Railing: Vinyl or Composite", def: "Includes standard color offerings (see installation manager), four piece rail and grab rail if required." },
      { name: "Replace existing deck boards", def: "Re-skin open deck, pressure treated (deck boards only). Includes disposal and wood decking screwed down." },
      { name: "Replace existing deck boards with composite deck boards", def: "Re-skin open deck, composite (deck boards only, includes disposal). Includes standard colors (see installation manager)." },
      { name: "Decks within 18\" of ground or lower", def: "Treated floor is required, applying 3/4 treated sub floor." },
      { name: "Composite Skirt board", def: "Covering deck rim with composite 1X." },
      { name: "Vinyl Lattice Skirting", def: "Lattice skirting. Includes white vinyl lattice skirting and pressure treated framing." },
      { name: "Concrete Piers", def: "Concrete piers to support deck posts.", note: "Price per pier." },
    ],
  },
  {
    title: "Wall type",
    rows: [
      { name: "2\" Screen wall (white) with or without kneewall, incl. 1 door", def: "2\" screen wall (white) with or without kneewall. Includes 1 door.", note: "Add if more than 1 screen door." },
      { name: "2\" Screen wall (tan) with or without kneewall, incl. 1 door", def: "2\" screen wall (tan) with or without kneewall. Includes 1 door.", note: "Add if more than 1 screen door." },
      { name: "4\" White Convertible Screen Room", def: "4\" white convertible screen room." },
      { name: "4\" Tan/Bronze Convertible Screen Room", def: "4\" tan convertible screen room." },
      { name: "4\" White (single pane)", def: "4\" white (single pane)." },
      { name: "4\" Tan/Bronze (single pane)", def: "4\" tan (single pane)." },
      { name: "4\" White (G1 Insulated)", def: "4\" white (G1 glass)." },
      { name: "4\" Tan/Bronze (G1 Insulated)", def: "4\" tan (G1 glass)." },
      { name: "6\" White (All-Season Vinyl)", def: "6\" white (All-Season Vinyl)." },
      { name: "6\" Tan (All-Season Vinyl)", def: "6\" tan (All-Season Vinyl)." },
      { name: "Solid Wing Panel (per wall)", def: "Wing fill or wall fill." },
      { name: "Transom Glass (total wall sq ft)", def: "Transom glass, per wall, per wall sq ft." },
      { name: "Kneewall Glass (total wall sq ft)", def: "Kneewall glass, per wall, per wall sq ft." },
      { name: "Gable or Wing Glass, single pane uninsulated (8' max length)", def: "Gable or wing glass, uninsulated SINGLE PANE (8' max length). Priced per piece." },
      { name: "Gable or Wing Glass, Comfort G1 (8' max length)", def: "Gable or wing glass, insulated (8' max length). Priced per piece." },
      { name: "Beaded Porch Ceiling, Vinyl Siding on kneewall", def: "Beaded porch ceiling, vinyl siding on kneewall, or wing panel." },
      { name: "Screen room aluminum handrails", def: "Required in walls of any full view screen room over 4' off the ground." },
      { name: "Additional Screen Door (for screen rooms only)", def: "Additional screen door(s) for screen rooms." },
      { name: "Full View 21-LE Cambridge Door Single", def: "Offered in 4\" room and 6\" room (use sunroom entry door one sheet)." },
      { name: "Full View 21-LE Cambridge Double Door", def: "Offered only in 6\" room (use sunroom entry door one sheet)." },
      { name: "Dog Door (Champion supplied)", def: "Has to be installed in a solid kneewall." },
      { name: "Storm Door", def: "Storm door installed in glass rooms." },
      { name: "Cap Existing posts (underbuilds)", def: "Cap existing posts with PVC coil (underbuild)." },
      { name: "Composite trim wrapped post", def: "Covering existing post with composite 1X material." },
      { name: "Change out post in underbuild", def: "Replace existing post in underbuild wall." },
      { name: "Underbuild Wall Up Charge (4\" & 6\" rooms)", def: "Upcharge for underbuilds." },
      {
        name: "Underbuilds Beam Build Out (beams under width of room)",
        def: "For underbuilds: if the width of an existing beam is less than the width of the sunroom, the beam needs to be built out to the sunroom width (e.g. 4 inches for 3 Season or 6 inches for All Season).",
      },
      { name: "Elevated room install (rooms greater than 4 ft from the ground), per foot over 4 ft", def: "Any room install over 4' off the ground." },
      { name: "Custom Window Up Charge per window (per linear ft)", def: "Per lineal ft, for windows less than 48\" in width and windows less than 60\" in height." },
    ],
  },
  {
    title: "Roof type (add 2' to width and 1' to projection)",
    rows: [
      {
        name: "Patio cover upcharge for header (width of roof); must add piers (max span per engineering), excl. cost of roof",
        def: "Patio cover roof only, upcharge for header (width of roof). Includes cost for hanger, header arm, and posts (must add piers per engineering). Studio: linear ft of B wall. Gable: linear ft of A wall + C wall.",
        note: "If existing slab: must add saw cuts, concrete removal, piers for every post.",
      },
      { name: "Roof 4\" White Studio (rolled roof or shingles)", def: "Add 1 foot roof projection each side of roof (A, B & C).", note: "Add cut off of overhang." },
      { name: "Roof 4\" White Gable (includes shingles and 1 beam)", def: "Add 1 foot roof projection each side of roof (A, B & C).", note: "Add cut off of overhang." },
      { name: "Roof 6\" Tan (rolled roof or shingles)", def: "Add 1 foot roof projection each side of roof (A, B & C).", note: "Add cut off of overhang." },
      { name: "Roof 6\" Tan Gable (includes shingles and 1 beam)", def: "Add 1 foot roof projection each side of roof (A, B & C).", note: "Add cut off of overhang." },
      {
        name: "Extra Gable / Mid Span Beam",
        def: "For beams when rooms are outside of roof panel span (make sure it includes length for gable tie-in and overhang).",
        note: "Add for attaching roof to cantilever, width of room.",
      },
      { name: "Studio or Gable Over-Build Tie-in (includes cut-off of overhang)", def: "Studio or gable tie into roof (over build); includes cut-off of overhang, includes shingles. Flat cost per job." },
      { name: "Cricket (multi-level roof tie-in), each", def: "Tying a valley to a studio roof (2 wall studio or 3 wall studio with a short wall); includes shingles." },
      {
        name: "Fixed Skylight 22 x 46",
        def: "To install skylights, the roof must be at minimum 3/12 pitch, shingled. Only one skylight per panel and it must be a full panel. A full panel must be in between skylights.",
        note: "Velux model FS-C06-2004.",
      },
      {
        name: "Vented Skylight with pole 22 x 46",
        def: "To install skylights, the roof must be at minimum 3/12 pitch, shingled. Only one skylight per panel and it must be a full panel. A full panel must be in between skylights.",
        note: "Velux model VS-C06-2004.",
      },
      { name: "Upgraded/Custom Shingles, close match color (upgrade)", def: "Hail impact shingles or custom shape shingles." },
      { name: "Gutter and downspout (gables have two)", def: "Gutter and downspout (gables have two). Must add roof length plus wall height plus 3'." },
      { name: "Leaf Relief protector", def: "Includes perforated leaf guard and installation." },
    ],
  },
  {
    title: "Electrical / HVAC",
    rows: [
      {
        name: "Base Electrical Package",
        def: "Basic electrical package: 1 dedicated circuit & 2 switches, installation of 1 customer provided ceiling fan, 1 customer provided coach light, GFI outlet and up to 3 other outlets (must be an outlet every 12 feet). All other options must be an additional charge.",
      },
      {
        name: "Additional light fixture, receptacle, or switch",
        def: "Light fixture (customer supplied), receptacle, or switch. Cost to add any of the listed in addition to the basic electrical package.",
        note: "Must add one outlet per wall over 12' in length, includes house wall.",
      },
      { name: "Additional Ceiling Fan (customer to supply fan)", def: "Customer must supply fan. Includes installation of an additional customer provided ceiling fan." },
      { name: "Separate circuit for 220", def: "Includes run to electrical box, and installation of 220 outlet." },
      { name: "Separate circuit for 110v from breaker panel", def: "Includes adding an additional 110v line to the sunroom and an additional outlet." },
      { name: "PTCAC 14,000 BTU in off white only, including electric hook-up", def: "14,000 BTU heat and cool unit." },
      { name: "Wire C/O Smoke Detector", def: "" },
      {
        name: "Move outlet / Disconnect existing electrical",
        def: "Move outlet. Includes the relocation of an existing outlet; may require exposed wire mold/conduit. Or to disconnect power to demo an existing room.",
      },
      {
        name: "Min Electric Charge (screen rooms & patio covers)",
        def: "Min charge for electric (only for screen rooms and patio covers): 3 touches max, light (fan) and one switch. GFCI added to screen rooms only if enclosing an existing GFCI.",
      },
      { name: "Ditching of Conduit", def: "When buried conduit is required to get the home run to the breaker box." },
      { name: "Additional GFCI", def: "Additional exterior outlet to the basic electric package." },
      { name: "Move dryer vent (easy)", def: "This is to extend the dryer vent through the room wall or room deck joists." },
      {
        name: "Electric Panel Upgrades, Sub Panel & Meter Relocations",
        def: "If the sub panel does not have a space for another breaker, the electrical panel will have to be upgraded. This will require a special quote.",
        note: "Take pictures of the outside and inside of the sub panel.",
      },
    ],
  },
  {
    title: "Miscellaneous",
    rows: [
      { name: "Trip Charge Over 70 Miles, PAR less than $15,000", def: "Based on PAR; higher PAR requires more build / travel days." },
      { name: "Trip Charge Over 70 Miles, PAR between $15,000 and $30,000", def: "Based on PAR; higher PAR requires more build / travel days." },
      { name: "Trip Charge Over 70 Miles, PAR over $30,000", def: "Based on PAR; higher PAR requires more build / travel days." },
      { name: "Trip Charge Over 120 Miles", def: "One time charge over 120 miles from the office." },
      { name: "Electrical Trip Charge", def: "If over 70 miles, trip charge cost from the electrician." },
      { name: "Concrete Trip Charge", def: "If over 70 miles, trip charge cost from the concrete sub." },
      { name: "Misc Labor", def: "Charge is required when a line item is not available within the pricing model." },
      { name: "Special Engineering", def: "Cost to provide local engineering." },
      { name: "Plot Plan", def: "Charge when a certified plot plan is required (check with local sunroom management)." },
      { name: "Shore-up existing roof", def: "Temporary supports to support the existing roof to apply new deck or concrete." },
    ],
  },
];

/** Rows whose name, definition or comment contain every word of the query. */
export function searchDefinitions(query: string): DefinitionSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return DEFINITIONS;
  return DEFINITIONS.map((s) => ({
    ...s,
    rows: s.rows.filter((r) => {
      const hay = `${r.name} ${r.def} ${r.note ?? ""} ${s.title}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }),
  })).filter((s) => s.rows.length > 0);
}
