/**
 * THE CONTRACT ITSELF, TAPPABLE — the rep's last word before anything is drawn.
 *
 * `fillContract` produces defaults; this is where they become the answer. The
 * rep can flip anything the app derived and fill anything it deliberately left
 * alone (user, 2026-09-19: "anything automatic should allow manual override,
 * it's just the automatics will be the default").
 *
 * WHY A SCREEN AND NOT JUST PEN ON THE PRINTOUT. The other half of the same
 * instruction is that MANUAL rows print blank for the salesman to fill in. On
 * paper he can add a mark but he cannot take one away, so a wrong automatic
 * would be permanent — and the rows most likely to be wrong are exactly the
 * ones the app is guessing hardest at. Both halves are only true if the marks
 * are editable before they are drawn.
 *
 * WHY IT IS THE PAGE AND NOT A LIST OF ROWS (user, 2026-09-19: "I was thinking
 * more like we can click directly on the pdf ... it's much easier to navigate
 * the contract as it is since that's what salesmen have gotten used to"). The
 * first version was a form: every row, in form order, with a label and a
 * control. It was correct and nobody could use it, because a rep checking a
 * contract is not reading a list — he is looking at the sheet he has filled in
 * by hand a hundred times and going straight to the row he wants. A list makes
 * him translate our wording back onto the paper for all 184 marks. Here there
 * is nothing to translate: the thing on screen IS the contract, and Export
 * draws exactly what it shows.
 *
 * THE PAGE IMAGE AND THE COORDINATES MUST BE THE SAME REVISION. Both come out
 * of one run of `tools/embed_contract.py`, and both carry the same sha, which
 * this file asserts on mount — a page image from a different revision of the
 * form puts every target quietly in the wrong place and looks entirely normal.
 *
 * ROW LABELS still come from `contractRows.ts`. They are not drawn — the page
 * carries the words — but a screen reader gets nothing at all from an image,
 * so each target is labelled from the list the test already keeps honest.
 */
import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import Button, { IconButton } from "@/components/ui/Button";
import {
  CHECKBOXES,
  PAGES,
  TARGET_H,
  TARGET_W,
  TEXT_FIELDS,
  type CheckboxId,
  type TextFieldId,
} from "@/services/contract/contractMap";
import { CONTRACT_PAGES, CONTRACT_PAGE_SHA } from "@/services/contract/contractPage";
import { CONTRACT_SHA } from "@/services/contract/contractPdf";
import {
  MANUAL_GROUPS,
  MANUAL_ROWS,
  type FillResult,
} from "@/services/contract/contractFill";
import { GATED_BY, SECTIONS, resolveTexts } from "@/services/contract/contractRows";
import {
  applyMarks,
  diffMarks,
  loadContractDraft,
  saveContractDraft,
} from "@/services/contract/contractDraft";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";

/** The export's ink, so the screen shows the colour the paper will carry. */
const INK = "#12268C";
const PAGE_URI = CONTRACT_PAGES.map((p) => `data:image/png;base64,${p.png}`);
/** What each page IS, for the header and the screen reader. */
const PAGE_NAME = [
  "Sunroom contract",
  "Contract acknowledgment",
  "Lead Safe addendum",
  "Notice of cancellation",
];

/**
 * Tapping YES clears NO and the other way round, because that is what the
 * boxes MEAN — and a rep who spots a wrong answer taps the right one rather
 * than un-ticking first. Derived from the map exactly as contractFill derives
 * `YES_NO_ROWS`, so a pair added there is paired here with nothing to update.
 */
const SIBLING: Record<string, string> = {};
for (const id of Object.keys(CHECKBOXES)) {
  const m = /^(.*)\.(yes|no)$/.exec(id);
  if (!m) continue;
  const other = `${m[1]}.${m[2] === "yes" ? "no" : "yes"}`;
  if (other in CHECKBOXES) SIBLING[id] = other;
}

/** id -> the words on the paper, for the screen reader only. */
const LABELS: Record<string, string> = {};
for (const s of SECTIONS) {
  for (const r of s.rows) {
    const where = `${s.title}: ${r.label.trim()}`;
    if (r.kind === "yesno") {
      LABELS[`${r.row}.yes`] = `${where} — yes`;
      LABELS[`${r.row}.no`] = `${where} — no`;
    } else LABELS[r.id] = where;
  }
}

/**
 * WHICH ROW A BOX BELONGS TO, for the manual highlight. `walls.keylock.yes`
 * -> `walls.keylock`; a plain box is its own id and matches no row.
 */
const rowOf = (id: string) => id.replace(/\.(yes|no)$/, "");

/** Every box that is part of a pick-one manual group, to its whole group. */
const GROUP_OF: Record<string, readonly string[]> = {};
for (const group of MANUAL_GROUPS) for (const id of group) GROUP_OF[id] = group;

const BOXES = Object.entries(CHECKBOXES) as [
  CheckboxId,
  { page: number; x: number; y: number },
][];
const LINES = Object.entries(TEXT_FIELDS) as [
  TextFieldId,
  { page: number; x: number; y: number; w: number; size?: number },
][];

/** Everything on one page, so the render walks a short list instead of all 236. */
const byPage = <E extends [unknown, { page: number }]>(all: E[]): E[][] =>
  PAGES.map((_, i) => all.filter(([, m]) => m.page === i));
const BOXES_ON = byPage(BOXES);
const LINES_ON = byPage(LINES);

type Props = {
  visible: boolean;
  fill: FillResult | null;
  /** Which design's contract this is — the key the rep's edits are kept under. */
  sessionId?: string | null;
  /**
   * Leave the sheet. NOT "cancel" -- since 2026-09-20 the rep's marks are kept
   * (see contractDraft), so nothing is discarded here and a name that says
   * otherwise is an invitation for someone to make it true.
   */
  onClose: () => void;
  onExport: (marks: {
    checks: CheckboxId[];
    text: Partial<Record<TextFieldId, string>>;
  }) => void;
  busy?: boolean;
};

export default function ContractReview({
  visible,
  fill,
  sessionId,
  onClose,
  onExport,
  busy,
}: Props) {
  const [checks, setChecks] = useState<Set<string>>(new Set());
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(0);
  const { width } = useWindowDimensions();

  /**
   * RE-SEED FROM THE RULES, THEN LAY THE REP'S OWN EDITS BACK OVER THE TOP.
   *
   * Keyed on the fill OBJECT, and every Export press builds a new one, so this
   * runs on every open. That is what makes the stored overrides worth keeping:
   * the rules re-derive from the CURRENT design each time and only the rep's
   * differences are replayed, so editing a wall and coming back shows the new
   * derived answers with his corrections still on them.
   *
   * RESTORED, NOT SEEDED -- `useState` takes no async initialiser, so the
   * screen paints the derived defaults and the stored edits land a tick later.
   * The same shape as the session scope, and safe for the same reason: this is
   * a modal the rep has just opened, not a gate in front of anything.
   */
  const seeded = useRef(0);
  useEffect(() => {
    if (!fill) return;
    setChecks(new Set(fill.checks as string[]));
    setTexts({ ...(fill.texts as Record<string, string>) });
    setPage(0);
    // A token, because a rep who cancels and re-exports before storage answers
    // would otherwise get the FIRST open's edits applied to the second's fill.
    const token = ++seeded.current;
    void loadContractDraft(sessionId).then((ov) => {
      if (!ov || token !== seeded.current) return;
      const next = applyMarks(fill, ov);
      setChecks(next.checks);
      setTexts(next.texts);
    });
  }, [fill, sessionId]);

  /**
   * KEEP WHAT HE CHANGED, a beat after he stops. Debounced because this fires
   * on every keystroke in a 107-line form; 400ms is under the time it takes to
   * reach for Cancel, which is the case the rep actually reported.
   *
   * There is no save on unmount: React does not guarantee an unmount effect on
   * a page teardown, and a debounce that has already fired needs no second
   * chance. Worst case is the last 400ms of typing, not the form.
   */
  useEffect(() => {
    if (!fill || !sessionId) return;
    const t = setTimeout(() => saveContractDraft(sessionId, diffMarks(fill, checks, texts)), 400);
    return () => clearTimeout(t);
  }, [fill, sessionId, checks, texts]);

  // Fit the width where there is room, but never below the point where a 14 x
  // 7pt target stops being aimable. Below that the rep zooms; a page squeezed
  // onto a phone is legible and untappable, which is the worse failure.
  const PAGE = PAGES[page];
  const base = Math.max((width - Space.lg * 2) / PAGE.w, 1.7);
  const s = base * zoom;
  const pageW = PAGE.w * s;
  const pageH = PAGE.h * s;

  const toggle = (id: string) =>
    setChecks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        const sib = SIBLING[id];
        if (sib) next.delete(sib);
      }
      return next;
    });

  /**
   * IS THIS CONTROL SWITCHED ON RIGHT NOW (user, 2026-09-20)?
   *
   * A row answered NO takes its sub-boxes and blanks away with it, and only
   * the product line actually CROSSED shows its A x B x C. Everything below
   * asks this first: nothing hidden is drawn, counted as outstanding, or
   * exported.
   *
   * The last one is the part that would be a real bug. A rep who fills a
   * storm-door colour and then answers NO to the door has a value sitting in
   * state for a row that is no longer on the contract, and drawing it puts a
   * colour on the paper beside an unticked box. What is on screen is what gets
   * exported, which is this screen's whole promise.
   *
   * The nesting comes from contractRows, where it is already written as the
   * label indent -- see GATED_BY. There is no second list here.
   */
  const on = (id: string) => {
    const gate = GATED_BY[id];
    return !gate || checks.has(gate);
  };

  /**
   * WHAT IS ON THE PAGE: what the rep typed, plus every blank that repeats
   * one he already filled. The contract asks for the money block, the
   * customer's details and the address a second and third time on pages 2-3,
   * and MIRRORS fills those from page 1 as he types -- see contractRows.
   *
   * Derived, never stored. A mirror kept in state needs an effect to keep it
   * in step and a rule for what happens when the source changes AFTER the
   * copy, which is two more things to get wrong; recomputing has neither.
   */
  const shown = useMemo(() => resolveTexts(texts), [texts]);

  /** What will actually be drawn: the marks that are switched on. */
  const live = useMemo(() => {
    const c = [...checks].filter(on);
    const t = Object.entries(shown).filter(([id, v]) => v && v.trim() && on(id));
    return { checks: c, texts: t };
  }, [checks, shown]);

  const count = live.checks.length + live.texts.length;

  /**
   * EVERY MANUAL SPOT IS RED UNTIL IT IS ANSWERED (user, 2026-09-20).
   *
   * The rules deliberately leave these blank -- MANUAL_ROWS exists because a
   * default NO on "Pour new concrete slab with footers" is a wrong answer the
   * rep has to notice and undo, not a helpful guess. But "deliberately blank"
   * and "we forgot" look identical on a page of 152 boxes, and the rep is
   * reading it at a customer's table. Red says: this one is yours, and it is
   * not done.
   *
   * It CLEARS on the mark, not on the row being visited, so the screen is a
   * checklist that empties itself. Three kinds of gap:
   *
   *   a MANUAL yes/no row with neither box crossed
   *   a pick-one group (Attaches to house) with none of its boxes crossed
   *   any ruled line with nothing typed on it
   *
   * An EMPTY LINE is red whatever filled the rest, because a blank line on
   * this form is always something somebody still has to write -- unlike a
   * blank checkbox, which is often just "no".
   */
  const isBlankManual = (id: string) => {
    if (!on(id)) return false;
    const group = GROUP_OF[id];
    if (group) return !group.some((g) => checks.has(g));
    const row = rowOf(id);
    if (!MANUAL_ROWS.has(row)) return false;
    return !checks.has(row + ".yes") && !checks.has(row + ".no");
  };

  const openCount = useMemo(() => {
    const rows = new Set<string>();
    for (const [id] of BOXES)
      if (on(id) && isBlankManual(id)) rows.add(GROUP_OF[id] ? "attaches" : rowOf(id));
    const lines = LINES.filter(([id]) => on(id) && !(shown[id] ?? "").trim()).length;
    return rows.size + lines;
  }, [checks, shown]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.head}>
          <View style={styles.headText}>
            <Text style={styles.title}>Check the contract</Text>
            <Text style={styles.sub}>
              {count} mark{count === 1 ? "" : "s"}. Tap a box to cross or clear
              it; type on any line.
              {openCount > 0 ? (
                <Text style={styles.subOpen}>
                  {" "}
                  {openCount} left for you, in red.
                </Text>
              ) : null}
            </Text>
          </View>
          <View style={styles.zoom}>
            <IconButton
              name="chevron-left"
              accessibilityLabel="Previous page"
              style={page === 0 ? styles.navOff : undefined}
              onPress={() => setPage((p) => Math.max(0, p - 1))}
            />
            <Text style={styles.pageNo} accessibilityLabel={`Page ${page + 1} of ${PAGES.length}`}>
              {page + 1}/{PAGES.length}
            </Text>
            <IconButton
              name="chevron-right"
              accessibilityLabel="Next page"
              style={page === PAGES.length - 1 ? styles.navOff : undefined}
              onPress={() => setPage((p) => Math.min(PAGES.length - 1, p + 1))}
            />
            <IconButton
              name="zoom-out"
              accessibilityLabel="Zoom out"
              onPress={() => setZoom((z) => Math.max(z / 1.3, 0.7))}
            />
            <IconButton
              name="maximize"
              accessibilityLabel="Fit the page"
              onPress={() => setZoom(1)}
            />
            <IconButton
              name="zoom-in"
              accessibilityLabel="Zoom in"
              onPress={() => setZoom((z) => Math.min(z * 1.3, 4))}
            />
          </View>
        </View>

        {/* Two scrollers, because the page pans in both directions once it is
            zoomed past the window. */}
        <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
          <ScrollView horizontal keyboardShouldPersistTaps="handled">
            <View style={[styles.page, { width: pageW, height: pageH }]}>
              <Image
                source={{ uri: PAGE_URI[page] }}
                style={{ width: pageW, height: pageH }}
                // The overlay is positioned from the same page size, so the
                // image has to fill its box exactly rather than fit inside it.
                resizeMode="stretch"
                accessibilityLabel={`Page ${page + 1} of the Champion contract: ${PAGE_NAME[page]}`}
              />

              {/* Lines FIRST, boxes on top. The cap-post colour note is the one
                  place they meet: it is written in the blank strip under the
                  row, and its box grazes the Extrusion checkbox above it. A
                  checkbox that cannot be crossed is worse than an input with a
                  small dead spot, and paint order is what decides it. */}
              {LINES_ON[page].map(([id, f]) => {
                if (!on(id)) return null;
                const size = f.size ?? 9;
                return (
                  <TextInput
                    key={id}
                    value={shown[id] ?? ""}
                    onChangeText={(v) => setTexts((prev) => ({ ...prev, [id]: v }))}
                    style={[
                      styles.line,
                      !(shown[id] ?? "").trim() && styles.lineOpen,
                      {
                        left: f.x * s,
                        top: (PAGE.h - f.y - size * 0.9) * s,
                        width: f.w * s,
                        height: size * 1.35 * s,
                        fontSize: size * s,
                      },
                    ]}
                    accessibilityLabel={LABELS[id] ?? id}
                  />
                );
              })}

              {BOXES_ON[page].map(([id, b]) => {
                if (!on(id)) return null;
                const crossed = checks.has(id);
                return (
                  <Pressable
                    key={id}
                    onPress={() => toggle(id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: crossed }}
                    accessibilityLabel={LABELS[id] ?? id}
                    style={[
                      styles.target,
                      isBlankManual(id) && styles.targetOpen,
                      {
                        left: (b.x - TARGET_W / 2) * s,
                        top: (PAGE.h - b.y - TARGET_H / 2) * s,
                        width: TARGET_W * s,
                        height: TARGET_H * s,
                      },
                    ]}
                  >
                    {crossed ? (
                      <Text
                        style={[
                          styles.cross,
                          { fontSize: TARGET_H * s, lineHeight: TARGET_H * s * 1.05 },
                        ]}
                      >
                        ✕
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
          <View style={{ height: Space.xl }} />
        </ScrollView>

        <View style={styles.foot}>
          <Button label="Back" variant="secondary" onPress={onClose} />
          <Button
            label="Export contract"
            loading={busy}
            onPress={() =>
              onExport({
                // WHAT IS ON SCREEN, not what is in state: a value typed on a
                // row that was later answered NO is switched off and must not
                // reach the paper. See `on` above.
                checks: live.checks as CheckboxId[],
                text: Object.fromEntries(live.texts) as Partial<
                  Record<TextFieldId, string>
                >,
              })
            }
            disabled={busy}
          />
        </View>
      </View>
    </Modal>
  );
}

// The image and the coordinates travel together or every mark is quietly
// misplaced. One generator writes both, so this can only fire if someone has
// regenerated one file by hand.
if (CONTRACT_PAGE_SHA !== CONTRACT_SHA) {
  throw new Error(
    `contract: page image is revision ${CONTRACT_PAGE_SHA} but the form is ${CONTRACT_SHA} — re-run tools/embed_contract.py`,
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headText: { flex: 1 },
  title: { fontSize: FontSize.heading, fontWeight: "700", color: Colors.text.primary },
  sub: { fontSize: FontSize.small, color: Colors.text.secondary, marginTop: 4 },
  subOpen: { color: "#b3261e", fontWeight: "700" },
  zoom: { flexDirection: "row", alignItems: "center", gap: Space.xs },
  // An end arrow is dimmed rather than disabled: IconButton has no disabled
  // prop, and the press is already clamped, so this is the honest half of it.
  navOff: { opacity: 0.3 },
  pageNo: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    minWidth: 30,
    textAlign: "center",
  },
  body: { flex: 1 },
  page: { position: "relative", margin: Space.lg, backgroundColor: "#fff" },
  // A wash rather than an outline: 149 outlined boxes over a printed form is a
  // second grid competing with the one that is already there, and the printed
  // box is what the rep is aiming at.
  target: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,110,255,0.10)",
    borderRadius: 2,
  },
  // A WASH, like the blue one, not an outline: at 2pt these regions are
  // smaller than a border radius and an outlined 14x7pt box over printed text
  // reads as a smudge. The tint is strong enough to find by scanning the page
  // and weak enough to read the form through, which is the whole job.
  targetOpen: { backgroundColor: "rgba(214,45,45,0.22)" },
  lineOpen: { backgroundColor: "rgba(214,45,45,0.14)" },
  cross: { color: INK, fontWeight: "700", textAlign: "center" },
  line: {
    position: "absolute",
    paddingHorizontal: 1,
    paddingVertical: 0,
    color: INK,
    backgroundColor: "rgba(0,110,255,0.10)",
    borderRadius: 2,
  },
  foot: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Space.md,
    padding: Space.lg,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
});
