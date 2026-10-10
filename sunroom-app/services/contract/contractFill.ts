/**
 * WHICH boxes to cross, given a design. The rules — and nothing else.
 *
 * Split from the drawing on purpose: this file is the part that grows to cover
 * the whole contract, and it is pure, so `tests/contract.test.mjs` can run every
 * rule without a PDF, a browser or a network.
 *
 * ONE STANDARD FOR WHAT GOES IN HERE: the app must be able to derive the answer
 * WITHOUT guessing. A row where the form asks something the configurator does
 * not model is left blank and named in `skipped`, because an unticked box gets
 * noticed at the signing table and a wrongly ticked one does not. The list at
 * the bottom of fillContract is what that leaves for the rep.
 */
import { CHECKBOXES, type CheckboxId, type TextFieldId } from "./contractMap";

/**
 * Every YES/NO row on the form, derived from the map rather than listed again
 * here. A row is one whose `.yes` and `.no` are both mapped; add a pair to
 * contractMap and it is answered from the next fill onwards, with nothing to
 * keep in step.
 */
const YES_NO_ROWS: string[] = Object.keys(CHECKBOXES)
  .filter((id) => id.endsWith(".yes"))
  .map((id) => id.slice(0, -".yes".length))
  .filter((row) => (row + ".no") in CHECKBOXES);

/**
 * Rows the rep answers HIMSELF, left completely blank (user, 2026-09-19).
 *
 * This is a deliberate exception to "every yes/no row comes out marked", and
 * the two rules do not actually conflict: that one exists because a page of
 * unticked boxes is what the rep was trying to stop hand-filling, and these
 * are the rows where the app has no business having an opinion at all. A
 * default NO on "Pour new concrete slab with footers" is not a helpful
 * default, it is a wrong answer the rep now has to notice and undo.
 *
 * Their boxes are still MAPPED, because the review screen offers every row and
 * the rep ticks these there. Blank here means blank by default, not unreachable.
 */
export const MANUAL_ROWS = new Set([
  "floor.onexisting",
  "floor.footer.existing",
  "floor.newslab.footers",
  "floor.newslab.nofooters",
  "floor.capbottom",
  "walls.leavesiding",
  "walls.kneewall.aluminum",
  "walls.kneewall.vinyl",
  "walls.keylock",
  // The roof/other pass, same day. Shingles and rolled roofing WERE derived
  // from the catalog and the rep took them back: the options that name them
  // are house-roof work ("Dimensional Shingles for House Roof (not part of
  // sunroom roof)"), which is not what this row asks. The other three have
  // no catalog row that answers them at all.
  "roof.shingles",
  "roof.rolled",
  "roof.ceilingbead",
  "other.additionaldevices",
  "other.ceilingfan",
  // Added 2026-09-20 with the rest of the band under the roof block. Neither
  // is a tidy default: "HOA approval needed" is a fact about the property the
  // rep asks at the table, and "Was home built prior to 1978?" is the answer
  // the Lead Safe addendum on page 3 hangs off. A silent NO on either is a
  // wrong answer on a legal row, which is exactly what this list is for.
  "terms.hoa",
  "terms.pre1978",
]);

/**
 * Rows that are manual for THIS DESIGN ONLY -- the static list above plus
 * whatever the config makes the rep's problem.
 *
 * `other.electrical` is the only one so far (user, 2026-09-21): a new
 * studio or gable room is wired to code, so that row answers itself, but
 * UNDER AN EXISTING ROOF or on a ROOF-ONLY cover the rep is working around
 * wiring that is already there and the app has no idea what it will find.
 *
 * It is computed HERE and returned on the fill, because two places need the
 * same answer and only one of them has the design: the default-NO pass below,
 * and the review screen's red highlight. A second copy on the screen would be
 * a rule that can disagree with the paper.
 */
export function manualRowsFor(input: ContractInput): Set<string> {
  const manual = new Set<string>(MANUAL_ROWS);
  if (!buildsANewRoof(input.roofStyle)) manual.add("other.electrical");
  // UNDER AN EXISTING ROOF, THE ROOFING ROWS ANSWER THEMSELVES (user,
  // 2026-09-21). They are manual everywhere else because the catalog options
  // that name shingles are HOUSE-roof work and crossing the sunroom's row off
  // them was a real bug -- but under an existing roof we are not roofing
  // anything at all, so NO is the fact rather than a guess. Dropping them
  // from the manual set is all it takes: the default-NO pass at the bottom
  // picks up every row a rule did not answer.
  if (input.roofStyle === "under_existing") {
    manual.delete("roof.shingles");
    manual.delete("roof.rolled");
  }
  return manual;
}

/**
 * Is this a NEW build -- a room getting its own new roof?
 *
 * Studio and gable only. `under_existing` builds beneath the customer's roof
 * and `roof_only` is a patio cover; a null style is not known to be either,
 * and the safe side of this question is the one that leaves a box blank.
 */
export function buildsANewRoof(roofStyle: string | null | undefined): boolean {
  return roofStyle === "studio" || roofStyle === "gable";
}

/** A door the rep placed, and which wall it is on. */
export type ContractDoor = { wall: string; style: string };

/**
 * A wall's gable/wing infill: glass or a solid panel, and how many PANES.
 *
 * The count is what the form's "Number of pieces" asks for, TOTALLED across
 * every wall that carries glass (user, 2026-09-19). It is derived at the
 * call site from `gableGlass.count`, never stored a second time -- the same
 * rule `gableLineFor` follows, for the same reason.
 */
export type ContractGable = { wall: string; kind: "glass" | "solid"; count?: number };

/** A wall's kneewall or transom section, and what it is made of. */
export type ContractSection = { wall: string; kind: "glass" | "solid" };

/**
 * A priced row off the quote, for the form's "approx. ___ lin. ft." and
 * "___ x ___" lines.
 *
 * `dims` is RAW INCHES, exactly as `lineItemDims` stores it (sq_ft rows keep
 * [width, length]), because that is the only form the app has them in and
 * converting at the boundary is how one of the two copies drifts.
 */
export type ContractLineItem = { name: string; qty?: string; dims?: string[] };

/**
 * The slice of the configurator this reads. Deliberately NARROW and already
 * resolved — option NAMES rather than ids, so the rules stay pure and testable
 * and a catalog id change cannot silently alter the contract.
 */
export type ContractInput = {
  /** "2_inch" | "4_inch" | "6_inch" — the product line's wall system. */
  wallSystem?: string | null;
  /** "studio" | "gable" | "under_existing" | "roof_only" */
  roofStyle?: string | null;
  /** The base wall type's catalog name, e.g. `4" White G1 Insulated`. */
  wallTypeName?: string | null;
  /** "white" | "tan" | "bronze" */
  wallColor?: string | null;
  /**
   * The roof OPTION the rep picked, by catalog name, e.g. `Roof 4" White
   * Studio`. Colour and thickness are read out of the NAME because that is
   * where the catalog keeps them — there is no separate column.
   */
  roofOptionName?: string | null;
  /** EVERY catalog option the rep actually selected, by name. */
  selectedOptionNames?: string[];
  /** Gable/wing infill per wall. */
  gables?: ContractGable[];
  /** Hinged/screen doors and the wall each one is on. */
  doors?: ContractDoor[];
  /** "panel" | "vinyl" | "hardieboard" — the solid kneewall's material. */
  kneewallSolidStyle?: string | null;
  /**
   * Per-wall KNEEWALL material. The form's row is "Fixed glass knee walls
   * location A/B/C", so only the GLASS ones are listed there (user,
   * 2026-09-19) — a solid kneewall is what the aluminum-skin and vinyl-skin
   * rows above it are for, and both of those are the rep's to answer.
   */
  kneewalls?: ContractSection[];
  /**
   * Per-wall TRANSOM material. One row, two lists: a wall goes under Glass
   * Location or under Panel Location, never both.
   */
  transoms?: ContractSection[];
  /** Every priced row, by catalog name, with its quantity and raw dims. */
  lineItems?: ContractLineItem[];
  /** The customer, for the header block. */
  customerName?: string | null;
  customerEmail?: string | null;
  /**
   * ONE number fills BOTH Home Phone and Cell/Other (user, 2026-09-19).
   * The app asks for one phone, so writing it twice is honest -- writing it
   * in one box and leaving the other blank would imply the rep knows which
   * kind it is, and he does not.
   */
  customerPhone?: string | null;
  /** The signed-in rep's display name, for "Champion Rep". */
  /** Resolve with `repNameFor`, never straight from the signed-in account. */
  repName?: string | null;
  /** Each wall's WIDTH in inches, keyed A/B/C, for the product row's AxBxC. */
  wallWidthsIn?: Record<string, string | null | undefined>;
  /**
   * Each wall's HEIGHT in inches, keyed A/B/C, for "Interior roof slopes to
   * approx. ___ ft." Distinct values are written as a pair rather than one
   * being picked, because the form asks about the slope and half an answer
   * reads like the whole one.
   */
  wallHeightsIn?: Record<string, string | null | undefined>;
  /** Total ground-to-top height in INCHES, for "Approx. mounting height". */
  mountHeightIn?: string | null;
  /**
   * The estimate date, for tests. Production passes nothing and gets today,
   * which is the point: the contract is written at the appointment.
   */
  today?: Date;
  /** A patio cover's footprint in inches: it has no walls to read. */
  roofOnlyWidthIn?: string | null;
  roofOnlyDepthIn?: string | null;
  /**
   * "studio" | "gable" for a patio cover, whose roofStyle is "roof_only".
   *
   * Without it a cover would fall to the default NO on BOTH roof rows, and a
   * cover genuinely HAS one of the two — the app just was not passing it.
   */
  roofOnlySubStyle?: string | null;
};

/** What a fill produced, and what it deliberately did NOT answer. */
export type FillResult = {
  checks: CheckboxId[];
  /** Values to WRITE on the ruled lines. Only what the app can derive. */
  texts: Partial<Record<TextFieldId, string>>;
  /**
   * Rows this pass does not cover, for the rep to complete by hand. The button
   * says this out loud; a silent partial fill is how a box gets missed.
   */
  skipped: string[];
  /**
   * Every row the REP must answer on this design: MANUAL_ROWS plus the ones
   * his config made manual. The review screen paints these red until they
   * carry a mark -- see manualRowsFor.
   */
  manual: string[];
};

const has = (s: string | null | undefined, re: RegExp) => !!s && re.test(s);

/**
 * Colour and thickness off the option NAME. Same rule useConfigureState already
 * applies for the tan ceiling — and the same trap: CLAUDE.md records a literal
 * BACKSPACE where a word boundary belonged disabling /\btan\b/i, which shipped
 * a white ceiling on every tan patio cover. Tested, including that no control
 * character can creep into this file.
 */
export function roofColourOf(name: string | null | undefined) {
  if (has(name, /\bwhite\b/i)) return "white" as const;
  if (has(name, /\btan\b/i)) return "tan" as const;
  if (has(name, /\bbronze\b/i)) return "bronze" as const;
  return null;
}

export function roofThicknessOf(name: string | null | undefined) {
  // 4" / 4in / 4-inch, and the same for 6. The catalog writes it as 4".
  if (has(name, /\b4\s*(?:"|''|in\b|inch)/i)) return "4in" as const;
  if (has(name, /\b6\s*(?:"|''|in\b|inch)/i)) return "6in" as const;
  return null;
}

/** The form's Location boxes are lettered A / B / C, like our wall ids. */
const LOC: Record<string, "a" | "b" | "c"> = { A: "a", B: "b", C: "c" };

/** Trim a stored number for a ruled line: "12.0" -> "12", "" -> null. */
function num(v: string | null | undefined): string | null {
  const n = parseFloat(String(v ?? ""));
  if (!isFinite(n) || n <= 0) return null;
  return String(Math.round(n * 10) / 10);
}

/** Inches (how lineItemDims stores everything) -> feet, for an "approx" line. */
function feet(inches: string | null | undefined): string | null {
  const n = parseFloat(String(inches ?? ""));
  if (!isFinite(n) || n <= 0) return null;
  return String(Math.round((n / 12) * 10) / 10);
}

export function fillContract(input: ContractInput): FillResult {
  const checks: CheckboxId[] = [];
  const texts: Partial<Record<TextFieldId, string>> = {};
  const skipped: string[] = [];
  const add = (id: string) => checks.push(id as CheckboxId);
  const write = (id: string, v: string | null | undefined) => {
    if (v) texts[id as TextFieldId] = v;
  };

  /**
   * A YES/NO row. `false` crosses NO, which is an ANSWER, not a blank.
   *
   * There is no "leave it undecided" case any more: EVERY yes/no row on the
   * form ends up marked (user, 2026-09-19), and the default pass at the bottom
   * catches whatever the rules here did not reach. A rule still runs first and
   * wins, so what it decides is always better than the default -- which is why
   * the rules are worth having at all, and why passing the patio cover's roof
   * shape in was worth doing rather than letting it fall to NO on both rows.
   */
  const answer = (row: string, yes: boolean) => add(row + (yes ? ".yes" : ".no"));

  // Which rows this design leaves to the rep. Needed BEFORE the rules run,
  // because the electrical rule asks whether it is one of them.
  const manual = manualRowsFor(input);

  const opts = input.selectedOptionNames ?? [];
  /**
   * Is an option with this name on the quote? Matched case-INSENSITIVELY,
   * because CLAUDE.md records a case-sensitive grep for "Cambridge" missing
   * syncDoorStyleAddOns and double-billing storm doors for a deploy.
   */
  const picked = (re: RegExp) => opts.some((n) => re.test(n));

  const rows = input.lineItems ?? [];
  /** The first priced row whose name matches, with its quantity and dims. */
  const row = (re: RegExp) => rows.find((r) => re.test(r.name));
  /**
   * The MATERIAL a deck/landing/railing option is made of, off its own name.
   * The catalog writes it there and nowhere else, the same way the roof keeps
   * its colour in the name. "5/4 deck boards" is WOOD (user, 2026-09-19).
   */
  const materialOf = (name: string): string | null => {
    const hit = [
      [/cedar/i, "Cedar"],
      [/composite/i, "Composite"],
      [/\bvinyl/i, "Vinyl"],
      [/5\/4|deck boards|\bwood/i, "Wood"],
    ].filter(([re]) => (re as RegExp).test(name));
    // TWO materials in one name means the catalog row covers both -- "Railing
    // Vinyl or Composite", "Vinyl or Wood Lattice Skirting" -- and it cannot
    // say which was sold. The rep writes it. Taking the first match would put
    // a coin-flip on a contract and look exactly like a derived answer.
    return hit.length === 1 ? (hit[0][1] as string) : null;
  };

  // ── The header block ────────────────────────────────────────────────────
  // Only what the app actually knows. Address, city, state and zip are the
  // rep's and stay blank -- he fills them on the review screen or on paper.
  write("header.to", input.customerName);
  write("header.email", input.customerEmail);
  // The same number in both boxes. See customerPhone on ContractInput.
  write("header.homephone", input.customerPhone);
  write("header.cellphone", input.customerPhone);
  // From whoever is SIGNED IN, not from anything on the design: the contract
  // names the person standing there.
  write("header.rep", input.repName);
  if (!input.repName) skipped.push("Champion Rep - no display name on this account");
  // THE ESTIMATE DATE IS TODAY (user, 2026-09-19). The contract is written
  // at the appointment, so the date it is written is the date it carries.
  //
  // Formatted by hand rather than through toLocaleDateString: this runs on
  // whatever iPad the rep happens to hold, and a device set to en-GB would
  // print 09/19/2026 as 19/09/2026 on a US contract. It is also LOCAL time,
  // not ISO -- toISOString is UTC and would roll the date over during an
  // evening appointment.
  const now = input.today ?? new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const today = `${two(now.getMonth() + 1)}/${two(now.getDate())}/${now.getFullYear()}`;
  write("header.estimatedate", today);
  // The CONTRACT DATE at the foot of the page is the same day (user,
  // 2026-09-20). Both are "the day this was written", and a rep who corrects
  // one on the review screen can correct the other beside it. The two
  // signature lines either side of it are deliberately left alone: those are
  // signed by hand at the table.
  write("signature.contractdate", today);

  // ── The same day, on every other page that asks for it (user, 2026-09-20) ─
  // Pages 2-4 each carry date blanks that mean "the day this was written",
  // which is the same day page 1 means. Written here rather than mirrored,
  // because unlike the money and the address these are not a COPY of anything
  // the rep types -- the app knows the date outright.
  write("ack.date1", today);      // beside the first customer signature
  write("ack.date2", today);      // beside the second
  write("ack.date3", today);      // beside the company representative's
  write("lead.date", today);      // the lead acknowledgement's signature row
  write("cancel.date", today);    // top right of the notice of cancellation

  // THE RECEIPT LINE IS WRITTEN OUT IN WORDS (user): the form prints
  // "...in duplicate this date ______ , 20 ____", so the blank wants
  // "October 2nd" and the one after the printed "20" wants two digits.
  //
  // Hand-rolled for the same reason the numeric date above is: this runs on
  // whatever iPad the rep is holding, and toLocaleDateString on a device set
  // to en-GB would render a US contract in a form nobody here expects.
  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const d = now.getDate();
  // 11th, 12th and 13th are the exception every naive version of this gets
  // wrong -- they end in 1, 2 and 3 and are not 1st, 2nd and 3rd.
  const teen = d % 100 >= 11 && d % 100 <= 13;
  const suffix = teen ? "th" : ["th", "st", "nd", "rd"][d % 10] ?? "th";
  write("cancel.receiptdate", `${MONTHS[now.getMonth()]} ${d}${suffix}`);
  write("cancel.receiptyear", String(now.getFullYear()).slice(-2));

  // ── Product line ────────────────────────────────────────────────────────
  // The catalog's names match the form's rows word for word: "All-Season Room"
  // is the 6in row, "3-Season Room" the 4in row, "Screen Room" the 2in row.
  const system = input.wallSystem ?? null;
  let productRow: string | null = null;
  if (input.roofStyle === "roof_only") productRow = "product.roofonly";
  // A CONVERTIBLE SCREEN ROOM IS THE FORM'S "CONVERTED" ROW (user,
  // 2026-09-21). This file used to say the opposite -- that Converted Screen
  // Room was a conversion JOB the configurator does not model, so the row was
  // never crossed -- and that was a guess left standing as a question for two
  // days. The catalog sells `4" White Convertible Screen Room` and
  // `4" Tan/Bronze Convertible Screen Room`; both are that row.
  //
  // It is checked BEFORE the wall system, and that is the whole point: both
  // convertible types are 4in, so the plain system mapping would put them on
  // the 3-Season row. The form's product rows are one question, so crossing
  // the right one means NOT crossing that one.
  //
  // Nothing else needs changing -- the A x B x C block below writes
  // `productRow + ".a"`, so the dimensions follow the row that got crossed.
  else if (has(input.wallTypeName, /convertible screen room/i))
    productRow = "product.convertedscreen";
  else if (system === "6_inch") productRow = "product.allseason6";
  else if (system === "4_inch") productRow = "product.threeseason4";
  else if (system === "2_inch") productRow = "product.screen2";
  if (productRow) add(productRow);
  else skipped.push("product line");

  // THE DIMENSIONS BESIDE THAT ROW (user, 2026-09-19). Every product line
  // on the form carries its own A x B x C, so the set that gets written is
  // the one beside the box that got crossed -- and only the walls that
  // EXIST are written, so a 2-wall BC room fills B and C and leaves A
  // empty rather than shuffling them up.
  //
  // A patio cover has no walls at all; its row asks for Width and
  // Projection instead, which is the footprint it carries separately.
  if (productRow === "product.roofonly") {
    write("product.roofonly.width", feet(input.roofOnlyWidthIn));
    write("product.roofonly.projection", feet(input.roofOnlyDepthIn));
  } else if (productRow) {
    const widths = input.wallWidthsIn ?? {};
    for (const w of ["a", "b", "c"] as const) {
      write(productRow + "." + w, feet(widths[w.toUpperCase()] ?? widths[w]));
    }
  }

  // ── Roof system: the studio / gable row, its colour and its thickness ───
  const style = input.roofStyle ?? null;
  const colour = roofColourOf(input.roofOptionName);
  const thickness = roofThicknessOf(input.roofOptionName);
  // Both rows are answered together: a studio roof is affirmatively NOT a
  // gable, and a room under the customer's existing roof is neither. roof_only
  // is the one case left blank -- a cover HAS a studio or gable sub-style, but
  // contractFill is never handed it, so saying no to both would be a guess.
  // A patio cover carries a studio or gable roof too; its shape arrives
  // separately because `roofStyle` is spent on "roof_only".
  const shape =
    style === "roof_only" ? (input.roofOnlySubStyle ?? null) : style;
  answer("roof.studio", shape === "studio");
  answer("roof.gable", shape === "gable");
  if (shape === "studio" || shape === "gable") {
    const row = shape === "studio" ? "roof.studio" : "roof.gable";
    if (colour === "white") add(row + ".white");
    else if (colour === "tan") add(row + ".tan");
    else skipped.push(shape + " roof colour");
    if (thickness === "4in") add(row + ".4in");
    else if (thickness === "6in") add(row + ".6in");
    else skipped.push(shape + " roof thickness");
  }

  // ── Under the customer's existing roof ──────────────────────────────────
  // NO is a real answer here, not a blank: a studio or a gable IS a new roof,
  // so the row is genuinely answered. roof_only is left alone - a patio cover
  // carries its own roof and the question does not apply to it.
  answer("walls.underexisting", style === "under_existing");

  // "Wall Height A) B) C)" sits on that same row and is the SAME number the
  // slope line further down gets -- the form asks for it in both places, so
  // both are filled. Per wall here, because the form gives each its own blank;
  // the slope line asks one question and collapses them.
  for (const w of ["a", "b", "c"] as const) {
    write(`walls.height.${w}`, feet(input.wallHeightsIn?.[w.toUpperCase()]));
  }

  // ── Wall colour ─────────────────────────────────────────────────────────
  if (input.wallColor === "white") {
    add("walls.color.yes");
    add("walls.color.white");
  } else if (input.wallColor === "tan") {
    add("walls.color.yes");
    add("walls.color.tan");
  } else if (input.wallColor === "bronze") {
    add("walls.color.yes");
    add("walls.color.bronze");
  } else {
    // Blank, not NO: every walled room HAS a colour, so a missing one means the
    // app does not know it -- not that the customer declined one.
    skipped.push("wall colour");
  }

  // ── Glazing, off the base wall type's own name ──────────────────────────
  // Only the two the catalog states outright. A 6in All-Season or a 2in screen
  // wall says neither, and is left blank rather than assumed into one.
  // SINGLE PANE IS A 3-SEASON-ONLY OPTION (user, 2026-09-19), so whenever
  // that base wall type is picked, row 72 is the answer. ALL-SEASON VINYL
  // claims the G1 row alongside 4" G1 Insulated: it IS the insulated
  // product, and CLAUDE.md's open question was whether a 6" room should
  // claim G1 at all. It should -- keyed off the wall type's own name, like
  // its sibling, rather than off the product line.
  const singlePane = has(input.wallTypeName, /single\s*pane/i);
  const g1 =
    !singlePane &&
    (has(input.wallTypeName, /\bG1\b/i) ||
      has(input.wallTypeName, /all[-\s]?season\s+vinyl/i));
  if (singlePane || g1) {
    // Naming one glazing answers the other: they are two separate rows,
    // and a wall is one or the other, never both.
    answer("walls.singlepane", singlePane);
    answer("walls.g1", g1);
  } else if (input.wallSystem && input.wallSystem !== "2_inch") {
    skipped.push("glass type (single pane vs G1)");
  }

  // ── Kneewall skin: BOTH rows are MANUAL now (user, 2026-09-19) ────────
  // The vinyl row used to be derived from kneewallSolidStyle === "vinyl".
  // Neither row's COLOUR is configured anywhere, and the form's "vinyl
  // skin" is not obviously our vinyl SOLID STYLE, so the rep answers both
  // rows and their colours on the review screen. See MANUAL_ROWS.

  // ── Gable / wing infill ─────────────────────────────────────────────────
  // A GABLE roof carries its infill on the gable end, a STUDIO on its wings -
  // the same rule scene.html gates its own drawing on.
  const gables = input.gables ?? [];
  answer("roof.wingpanel", gables.some((g) => g.kind === "solid"));
  answer("roof.fixedglass", gables.some((g) => g.kind === "glass"));
  const glassGables = gables.filter((g) => g.kind === "glass");
  if (glassGables.length) {
    // A GABLE roof carries the infill on its gable end, a STUDIO on its
    // wings, so the roof SHAPE picks the box and not the wall (user,
    // 2026-09-19). A patio cover's shape arrives as roofOnlySubStyle, which
    // is why `style` is resolved above rather than read raw.
    if (style === "gable") add("roof.fixedglass.gable");
    else if (style === "studio") add("roof.fixedglass.wing");
    // NUMBER OF PIECES IS PANES, TOTALLED ACROSS EVERY WALL THAT HAS ONE
    // (user: "even studio, if there is two walls that both have wings, it
    // should be the total number of panes between the two walls"). The form
    // asks the row one question, so two wings are one number.
    //
    // The count is DERIVED, never stored -- `gableGlass.count` is kept in
    // step with the unit count by the configurator, and this file already
    // records what a second stored copy of that number cost: 14 drafts
    // undercharged by $42,920.
    const panes = glassGables.reduce((n, g) => n + (g.count ?? 0), 0);
    if (panes > 0) write("roof.fixedglass.pieces", String(panes));
    else skipped.push("gable/wing glass - number of pieces");
  }

  // ── Which walls carry a GLASS kneewall ──────────────────────────────────
  // The form's row is "Fixed glass knee walls location A/B/C", so only GLASS
  // ones are listed (user, 2026-09-19). A SOLID kneewall belongs to the
  // aluminum-skin and vinyl-skin rows above, both of which the rep answers.
  const glassKnee = (input.kneewalls ?? []).filter((k) => k.kind === "glass");
  answer("walls.fixedglasskneewall", glassKnee.length > 0);
  for (const wall of new Set(glassKnee.map((k) => LOC[k.wall]).filter(Boolean))) {
    add("walls.fixedglasskneewall.loc." + wall);
  }

  // ── Transom: one row, two lists ─────────────────────────────────────────
  // A wall goes under Glass Location or under Panel Location, never both --
  // the material decides which (user, 2026-09-19).
  const transoms = input.transoms ?? [];
  answer("walls.transom", transoms.length > 0);
  for (const t of transoms) {
    const wall = LOC[t.wall];
    if (wall) add("walls.transom." + (t.kind === "solid" ? "panel" : "glass") + "." + wall);
  }

  // ── Specialized doors, and the WALL each one is on ──────────────────────
  const doors = input.doors ?? [];
  const doorRow = (match: RegExp, row: "storm" | "entry") => {
    const mine = doors.filter((d) => match.test(d.style));
    answer("doors." + row, mine.length > 0);
    if (!mine.length) return;
    const walls = new Set(mine.map((d) => LOC[d.wall]).filter(Boolean));
    for (const wall of walls) add("doors." + row + ".loc." + wall);
    // OSLI IS ALWAYS CHECKED on a door we supply (user, 2026-09-19).
    // Hinge, swing, colour and style stay the rep's: those are per-door
    // choices made at the table and the configurator models none of them.
    add("doors." + row + ".osli");
  };
  // The form pairs storm and screen on ONE row, which is what a screen room's
  // screen door and a glass room's storm door both are.
  doorRow(/storm|screen/i, "storm");
  doorRow(/entry/i, "entry");
  if (doors.some((d) => /french/i.test(d.style))) {
    skipped.push("french / double door - no row for it on this form");
  }

  // ── Catalog options that map to exactly one row each ────────────────────
  answer("roof.gutter", picked(/gutter and downspout/i));
  // roof.shingles and roof.rolled are MANUAL (user, 2026-09-19). Worth
  // knowing why the old rule had to go rather than just being switched off:
  // /shingle/i also matched "Sky Light Fixed 22x46 (min pitch 3x12 shingle
  // roof)" and "Dimensional Shingles for House Roof (NOT part of sunroom
  // roof)", so buying a skylight crossed the shingles row on the contract.
  answer("roof.skylight", picked(/sky\s*light/i));
  if (picked(/sky\s*light/i)) {
    if (picked(/sky\s*light vented/i)) add("roof.skylight.vented");
    // The catalog's "Sky Light Fixed" is this form's "Non-Vented" (user).
    if (picked(/sky\s*light fixed/i)) add("roof.skylight.nonvented");
    // Qty is the two rows added together: the form has ONE quantity line
    // under a row that carries both boxes, so a job with a fixed and a
    // vented light wants the total beside both crosses.
    const lights = rows.filter((r) => /sky\s*light/i.test(r.name));
    const qty = lights.reduce((n, r) => n + (parseFloat(String(r.qty ?? "")) || 0), 0);
    if (qty > 0) write("roof.skylight.qty", String(Math.round(qty * 10) / 10));
  }
  // "Studio or gable over-build tie-in" (user, 2026-09-19), which answers
  // CLAUDE.md's by-hand question 3: NOT one box for both tie-in options.
  // /tie-?in/i also caught "Gable and Studio Flat Wall Tie-In" and "Cricket
  // (multi-level roof tie in)", so two other jobs crossed this row.
  answer("roof.tiein", picked(/over-?build tie-?in/i));
  answer("walls.cappost", picked(/cap existing posts/i));

  // ── The three lines under the roof block (user, 2026-09-19) ────────────
  // "Interior roof slopes to approx. ___ ft." is the WALL HEIGHT, which the
  // configurator holds per wall. Nearly always one number; a room with two
  // different wall heights writes both rather than picking one, because the
  // form asks for the slope and an arbitrary half of the answer is worse
  // than a pair the rep can read.
  const heights = Object.values(input.wallHeightsIn ?? {})
    .map((h) => feet(h))
    .filter((h): h is string => !!h);
  const distinct = [...new Set(heights)];
  if (distinct.length) write("roof.slope", distinct.join(" / "));

  // Mount height is stored in INCHES like every other measurement -- except
  // UNDER AN EXISTING ROOF, where there is nothing to mount at a height and
  // the answer is always N/A (user, 2026-09-21). Written rather than left
  // blank, because a blank ruled line is RED on the review screen and would
  // send the rep looking for a number that does not exist.
  write(
    "roof.mountheight",
    input.roofStyle === "under_existing" ? "N/A" : feet(input.mountHeightIn),
  );

  // The lead time is the same on every job, and the form already prints the
  // word "days" after this blank -- so the value is the number alone.
  write("roof.customglassdays", "8-20");
  const tearout = picked(/^demo |bust out|cut concrete|cut off overhangs/i);
  answer("floor.tearout", tearout);
  // WHICH of them (user, 2026-09-19) -- this is CLAUDE.md's by-hand
  // question 7, answered. The pairs are stated outright rather than
  // inferred from the words in the option name, and one of them is why:
  // "Demo Metal Screen Walls" ends in WALLS and belongs to the SCREEN
  // box. Any rule that reads the last noun gets that one wrong.
  //
  // The regexes are anchored on the option's own wording. "Demo Wood Deck"
  // and "Demo Wood Walls" differ only in the last word, and the two Wood
  // rows only exist separately because the catalog was split on 2026-09-19.
  for (const [re, box] of [
    [/^demo wood deck/i, "deck"],
    [/^demo aluminum roof/i, "roof"],
    [/^demo metal screen walls/i, "screen"],
    [/^demo aluminum patio room walls/i, "walls"],
    [/^demo wood walls/i, "walls"],
    [/^demo wood roof/i, "roof"],
    [/^demo railing/i, "rails"],
    [/^bust out old 4" slab/i, "slab"],
  ] as [RegExp, string][]) {
    if (picked(re)) add("floor.tearout." + box);
  }
  answer("other.heatcool", picked(/ptcac/i));
  // THE ELECTRICAL PACKAGE IS AUTOMATIC ONLY ON A NEW BUILD (user,
  // 2026-09-21). A new studio or gable 3-season or all-season room is wired
  // to code whatever is on the quote, so that row answers itself. UNDER AN
  // EXISTING ROOF, or on a ROOF-ONLY cover, it is the rep's: he is working
  // around wiring that is already there and the app cannot see it, and a
  // default either way on a CODE row is the kind of wrong answer MANUAL_ROWS
  // exists for.
  //
  // A studio or gable SCREEN room keeps answering off the priced option,
  // which is what it did before and what the rep has not asked to change.
  //
  // The socket and switch COUNTS stay his on every build: the catalog prices
  // one package and never says how many of either it contains, so those two
  // are TEXT fields and nothing here has ever written them.
  const wiredRoom = system === "4_inch" || system === "6_inch";
  if (!manual.has("other.electrical")) {
    answer("other.electrical", wiredRoom || picked(/base electrical package/i));
  }
  // roof.ceilingbead, other.additionaldevices and other.ceilingfan are all
  // MANUAL now (user) -- see MANUAL_ROWS. The ceiling-fan row used to be
  // derived from "Additional Ceiling Fan (customer to supply fan)".

  // ── The FLOOR rows, each one off the priced option that implies it ──────
  // (user, 2026-09-19). Everything here follows the same shape: find the row
  // on the quote, cross the form's row, and write the numbers and the
  // material it already knows. A row with no matching option is left to the
  // default NO, except where MANUAL_ROWS says the rep answers it.

  // Steps. Only a STEP AND RAIL package fills this: it is the one that comes
  // with a rail, so the form's Closed box is answered by construction. Cedar
  // is here alongside composite (user) -- same family, same rule.
  const steps = row(/step and rail/i);
  if (steps) {
    answer("floor.steps", true);
    add("floor.steps.closed");
    write("floor.steps.risers", num(steps.qty));
    write("floor.steps.material", materialOf(steps.name));
  }

  // Railing. Wood 2x2 and Cedar name their own material; "Railing Vinyl or
  // Composite" is ONE catalog row covering two materials, so it cannot say
  // which, and the material line is the rep's (user, 2026-09-19).
  const railing = row(/^railing /i);
  if (railing) {
    answer("floor.railing", true);
    write("floor.railing.linft", num(railing.qty));
    write("floor.railing.material", materialOf(railing.name));
  }

  // Skirting. Both vinyl heights and the lattice. The form wants LIN FT and
  // every one of these is priced by SQ FT, so the quantity is NOT written:
  // the app cannot turn an area into a length without guessing which side is
  // the run, and a wrong number on a contract is worse than an empty line
  // (user, 2026-09-19). Material is the rep's for the same reason -- "Vinyl
  // or Wood Lattice Skirting" is one row for two materials.
  if (picked(/vinyl skirting|lattice skirting/i)) answer("floor.skirting", true);

  answer("floor.insulate", picked(/insulate under decks or ceilings/i));
  answer("floor.subfloor", picked(/osb overlay/i));

  // Landing. 5/4 deck boards, cedar or composite -- the name carries which.
  const landing = row(/^landing /i);
  if (landing) {
    answer("floor.landing", true);
    write("floor.landing.material", materialOf(landing.name));
  }

  // Room deck: a Basic Deck Package is FRAMED, Polydeck is POLYDECK, and the
  // room dimensions go on the same line either way.
  const roomdeck = row(/basic deck package|polydeck/i);
  if (roomdeck) {
    answer("floor.roomdeck", true);
    add(/polydeck/i.test(roomdeck.name) ? "floor.roomdeck.polydeck" : "floor.roomdeck.framed");
    write("floor.roomdeck.w", feet(roomdeck.dims?.[0]));
    write("floor.roomdeck.l", feet(roomdeck.dims?.[1]));
  }

  answer("floor.resupport", picked(/beef[- ]?up/i));

  // Open deck. Dimensions come off the option the rep actually picked, so a
  // cedar deck writes cedar's own size and not another row's.
  const opendeck = row(/open decking|cedar open decking/i);
  if (opendeck) {
    answer("floor.opendeck", true);
    write("floor.opendeck.w", feet(opendeck.dims?.[0]));
    write("floor.opendeck.l", feet(opendeck.dims?.[1]));
    write("floor.opendeck.material", materialOf(opendeck.name));
  }

  // ── EVERY YES/NO ROW ENDS UP ANSWERED (user, 2026-09-19) ────────────────
  //
  // Anything the rules above did not cross YES is crossed NO. That includes
  // rows this app does not model at all -- key lock, skirting, a landing -- and
  // that is the point: the rep was ticking those NOs by hand on every contract,
  // and a form with 42 questions and 22 answers is one they still have to read
  // line by line.
  //
  // The rules run FIRST and win, so this only ever fills a row nothing decided.
  // It reads the rows off contractMap, so a pair added there is answered from
  // the next fill with nothing to remember.
  const answered = new Set(
    checks.map((c) => c.replace(/\.(yes|no)$/, "")).filter((r) => r !== ""),
  );
  for (const row of YES_NO_ROWS) {
    if (!answered.has(row) && !manual.has(row)) add(row + ".no");
  }

  // ── Everything this pass still does not attempt ─────────────────────────
  // Listed so the rep is TOLD, rather than finding out at the signing table.
  //
  // Rows that now carry a NO are NOT listed here any more -- they are answered.
  // What is left is the writing: values on ruled lines, and the pages after the
  // first. Anything the rep does want as a YES they change at the table, which
  // is the one thing a wrong default costs them.
  skipped.push(
    "the customer's address, city, state and zip",
    "deck and slab sizes",
    "any row above that should be YES -- everything not derived defaults to NO",
    "measurements and materials beside the floor rows (lin ft, riser count)",
    "kneewall skin colour",
    "door hinge, inswing/outswing, colour and style",
    "how the roof attaches (wall mount / overbuild / soffit cutback)",
    "HOA approval, was the home built before 1978, yard sign, partnership",
    "prices, deposit and payment method",
    // Pages 2-4 fill their DATES from today and repeat page 1's money block,
    // customer details and address on their own -- see MIRRORS in
    // contractRows. What is left there is what page 1 does not carry.
    "page 2: license #, payments by, GreenSky application ID and plan #",
    "page 3: which lead option applies, and the self-certification block",
    "page 4: only the customer fills this in, if they ever cancel",
  );

  return { checks, texts, skipped, manual: [...manual] };
}

/**
 * WHOSE NAME GOES ON THE CHAMPION REP LINE (user, 2026-09-19: "the champion
 * rep shouldn't be pulled from who's currently logged in, its who the session
 * belongs to and who did the session").
 *
 * It read `displayName` straight off the Auth context, which is right for the
 * rep exporting their own work and wrong for everyone else: an admin
 * reviewing a rep's design, or anyone opening a shared session, printed THEIR
 * name on a contract for a job they did not do. The comment at that call site
 * said "Whoever is SIGNED IN, not anything on the design" — it was written
 * down as a decision, and it was the bug.
 *
 * Three rules, in order:
 *
 *  1. THE ROW'S OWN `salesperson_name` WINS, always. The backend stamps it
 *     at create from the verified token and no update path touches it, so it
 *     is a record of who did the session rather than a lookup of whoever is
 *     looking at it. It also survives a rename, an account transfer and the
 *     rep leaving — a contract for last year's job should still name who sold
 *     it.
 *  2. NO STORED NAME, BUT IT IS MY SESSION → my display name. That covers
 *     every design saved before this shipped, and a brand-new one that has no
 *     row yet, which is the common case by a distance.
 *  3. OTHERWISE BLANK. Someone else's session with no stored name is one
 *     where nothing here knows who did it, and `fillContract` already says so
 *     in `skipped`. A blank line the rep fills in beats a wrong name he will
 *     not notice, which is the standard this whole file is held to.
 */
export function repNameFor(
  session: { salesperson_id?: string | null; salesperson_name?: string | null } | null,
  me: { userId?: string | null; displayName?: string | null },
): string | null {
  const stored = session?.salesperson_name;
  if (typeof stored === "string" && stored.trim()) return stored.trim();
  // No row at all is a design that has not been saved yet, so it is mine.
  const mine = !session?.salesperson_id || session.salesperson_id === me.userId;
  return mine ? (me.displayName ?? null) || null : null;
}
