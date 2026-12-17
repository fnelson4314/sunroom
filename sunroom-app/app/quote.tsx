import { SIDING_MATCH } from "@/utils/sidingColor";
import { SidingColor } from "@/components/configure/solids";
import Money from "@/components/ui/Money";
import RatioImage from "@/components/ui/RatioImage";
import { escapeHtml } from "@/utils/escapeHtml";
import { openProposalWindow, printHtmlWeb, takePendingPrint } from "@/utils/printWindow";
import { photoWithPoints } from "@/utils/pointsImage";
import { pointsFromCorners } from "@/components/PointsPhoto";
import FlowNav from "@/components/FlowNav";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column, StickyFooter } from "@/components/ui/Layout";
import { SkeletonBlock } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { goHome } from "@/utils/goHome";
import { Hairline, Radius, Space } from "@/constants/Theme";
import {
  FontSize,
  LineHeight,
  Numeric,
  Overline,
  leading,
} from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import type { Option } from "@/hooks/useConfigureState";
import { useConfigureState, PANEL_TYPE_FEATURE_MAP, isScreenRoomLine } from "@/hooks/useConfigureState";
import { useAuth } from "@/contexts/Auth";
import { useIsPhone, useUsableWidth } from "@/hooks/useIsPhone";
import {
  getFullCatalog,
  getSession,
  updateSession,
} from "@/services/api";
import { Brand, IS_DEMO } from "@/constants/Brand";
import { getWatch, useWatch } from "@/services/watchMode";
// STATIC imports, and that is the whole point. A dynamic import() makes Metro
// split these into a lazy chunk — measured at 746KB — and there is NO service
// worker on this deployment, so that chunk is a live network fetch at the
// moment the button is pressed. The appointment happens with no signal. A
// contract that needs the internet to print is not a contract, so it rides in
// the main bundle like everything else the driveway depends on.
import ContractReview from "@/components/ContractReview";
import {
  fillContract,
  repNameFor,
  type FillResult,
} from "@/services/contract/contractFill";
import { buildContractPdf } from "@/services/contract/exportContract";
import ContractWallLayout, { sheetWidthFor } from "@/components/ContractWallLayout";
import {
  canvasRoofStyle,
  DIVIDER_WIDTH,
  getFrameColor,
  WallCanvas,
} from "@/components/configure/WallBuilder";
import {
  canHaveGableScreenFor,
  getDynamicFrame,
  ScreenWallCanvas,
} from "@/components/configure/ScreenRoomBuilder";

import { LAYOUT_BOX } from "@/services/contract/contractMap";
import type {
  CheckboxId as ContractCheckId,
  TextFieldId as ContractTextId,
} from "@/services/contract/contractMap";
import { savePdf } from "@/services/savePdf";
import { buildThankYouPdf, emailThankYou, thankYouFilename } from "@/services/thankYou";
import { reportError } from "@/services/observability";
import { confirmLeave, notice } from "@/utils/confirm";
import { localImageDataUri } from "@/services/localFiles";
import * as Print from "expo-print";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import * as Sharing from "expo-sharing";
import { actualSizeIn, sizeLabel } from "@/utils/designSize";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

type LineItem = { name: string; amount: number; detail: string };

// Convert any image URI (local file, blob, or remote URL) to a base64 data URI
// so it embeds reliably in PDF HTML across native and web.
async function toBase64DataUri(uri: string): Promise<string> {
  if (!uri) return "";
  try {
    if (uri.startsWith("data:")) return uri;
    // On Expo web, blob: URIs need special handling
    if (uri.startsWith("blob:")) {
      const res = await fetch(uri);
      const blob = await res.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve(""); // fail gracefully
        reader.readAsDataURL(blob);
      });
    }
    // Remote URLs
    if (uri.startsWith("http://") || uri.startsWith("https://")) {
      const res = await fetch(uri);
      if (!res.ok) return "";
      const blob = await res.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve("");
        reader.readAsDataURL(blob);
      });
    }
    // Local file URI on native. Read it through the file system rather than
    // fetch: this is the ONLY image an offline quote has, so it cannot depend on
    // fetch() being willing to open a file:// URL - and on the offline path the
    // PDF is the entire deliverable.
    const local = await localImageDataUri(uri);
    if (local) return local;
    const res = await fetch(uri);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    console.warn("toBase64DataUri failed:", e);
    return "";
  }
}

export default function QuoteScreen() {
  const phone = useIsPhone();
  // Short button labels below this: the full ones ran off an iPad mini in
  // portrait (744 wide).
  const narrow = useUsableWidth() < 900;
  const { sessionId, renderUrl, totalPrice, priceBreakdown } =
    useLocalSearchParams<{
      sessionId: string;
      renderUrl: string;
      totalPrice: string;
      priceBreakdown: string;
    }>();

  const navigation = useNavigation();
  const { reachStep, photoUri, enterSavedSession } = useDesignSession();

  // Only used when this screen is reached WITHOUT a priceBreakdown param — see
  // the rebuild effect below. Mid-flow it stays empty and costs nothing.
  const configure = useConfigureState();
  // The contract's "Champion Rep" line names WHO DID THE SESSION, which is
  // not always who is looking at it (user, 2026-09-19). `userId` is here so
  // the screen can ask "is this mine"; `repNameFor` owns the rule.
  const { displayName, userId, phone: authPhone, email: authEmail } = useAuth();
  const [allOptions, setAllOptions] = useState<Option[]>([]);

  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: () => <FlowNav current={4} /> });
  }, [navigation]);

  useEffect(() => {
    reachStep(4);
  }, []);

  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pricingResult, setPricingResult] = useState<{ session: unknown; error: boolean } | null>(null);
  const [pricingAttempt, setPricingAttempt] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportingContract, setExportingContract] = useState(false);
  // The derived marks, held between "Export contract" and the review
  // sheet's own Export. Null until the rules have run once.
  const [contractFill, setContractFill] = useState<FillResult | null>(null);
  /**
   * The wall visualizer for the worksheet's box on page 5, as a NODE. The
   * review screen renders it in the box and rasterizes that node on export,
   * so the picture is the configurator's own canvas end to end.
   */
  const [contractLayout, setContractLayout] = useState<React.ReactNode>(null);
  /** The box's width over the row's native width — see ContractWallLayout. */
  const [contractLayoutScale, setContractLayoutScale] = useState(1);
  const [contractOpen, setContractOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const outputBusyRef = useRef(false);
  const [beforeErr, setBeforeErr] = useState(false);
  const [afterErr, setAfterErr] = useState(false);

  // Manual sales inputs: the factory-direct discount %, the same-day YES-program
  // discount %, and an optional deposit. These drive the discounted totals +
  // financing on both the screen and the PDF's 2nd page.
  //
  // They persist to the row's `quote_inputs`. They used to be ephemeral, so a
  // rep who reopened a quote lost the deal they had just negotiated in front of
  // the customer — and the printed PDF and the app then disagreed about the
  // price. Deliberately NOT in `draft_state`: that object is rewritten wholesale
  // by the configurator's auto-save, and this repo has already destroyed two
  // sessions with a stale write to it.
  const [fdPctStr, setFdPctStr] = useState("");
  const [yesPctStr, setYesPctStr] = useState("");
  const [depositStr, setDepositStr] = useState("");
  // What the server already holds. Starts null so the debounce below cannot
  // write empty strings over a real discount in the gap before the row loads.
  const lastSavedInputs = useRef<string | null>(null);
  const inputSavePending = useRef<Promise<void> | null>(null);
  const [inputSaveStatus, setInputSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [inputSaveAttempt, setInputSaveAttempt] = useState(0);

  // ─── Thank-you letter (replaced the customer share link, 2026-10-22) ───
  const [thanking, setThanking] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(false);
    setSession(null);
    setBeforeErr(false);
    setAfterErr(false);
    lastSavedInputs.current = null;
    setInputSaveStatus("idle");
    const fetchSession = async () => {
      try {
        if (sessionId) {
          const data = await getSession(sessionId);
          if (!alive) return;
          if (!data) throw new Error("Saved quote unavailable");
          setSession(data);
          const qi = data?.quote_inputs ?? {};
          setFdPctStr(qi.fd_pct ?? "");
          setYesPctStr(qi.yes_pct ?? "");
          setDepositStr(qi.deposit ?? "");
          lastSavedInputs.current = JSON.stringify({
            fd_pct: qi.fd_pct ?? "",
            yes_pct: qi.yes_pct ?? "",
            deposit: qi.deposit ?? "",
          });
          // Re-entering from a saved session (Home → session detail, or a
          // refresh on this URL): the shared design session is empty, so the
          // flow menu would lock Design and Quote and jump to a blank
          // configurator. No-ops when this is already the active design.
          enterSavedSession(data);
        }
      } catch (e) {
        if (!alive) return;
        setLoadError(true);
        console.warn("Could not load session:", e);
      } finally {
        if (alive) setLoading(false);
      }
    };
    fetchSession();
    return () => { alive = false; };
  }, [sessionId, loadAttempt]);

  // Save the sales inputs back to the row. Debounced — they are typed a
  // character at a time — and skipped when nothing actually changed, so opening
  // a quote and leaving it alone writes nothing.
  useEffect(() => {
    if (!sessionId || lastSavedInputs.current === null) return;
    const payload = {
      fd_pct: fdPctStr,
      yes_pct: yesPctStr,
      deposit: depositStr,
    };
    const json = JSON.stringify(payload);
    if (json === lastSavedInputs.current && !inputSavePending.current) {
      setInputSaveStatus("idle");
      return;
    }
    let alive = true;
    setInputSaveStatus("saving");
    const t = setTimeout(() => {
      // Finish any earlier write first, including when the user restores the
      // original value while a different value is still being saved. A write
      // superseded by a newer edit is skipped (`alive`); the one left when the
      // screen closes is sent by the unmount effect below.
      const pending = (inputSavePending.current ?? Promise.resolve())
        .then(async () => {
          if (alive) await updateSession(sessionId, { quote_inputs: payload });
        })
        .then(() => {
          if (alive) {
            lastSavedInputs.current = json;
            setInputSaveStatus("saved");
          }
        })
        .catch((e) => {
          if (alive) setInputSaveStatus("error");
          console.warn("Could not save quote inputs:", e);
        })
        .finally(() => {
          if (inputSavePending.current === pending) inputSavePending.current = null;
        });
      inputSavePending.current = pending;
    }, 800);
    return () => { alive = false; clearTimeout(t); };
  }, [sessionId, fdPctStr, yesPctStr, depositStr, inputSaveAttempt]);

  // Leaving within the 0.8s debounce cleared the timer above and the last
  // typed value was never sent (QA 2026-10-29, finding 9). Send it on the
  // way out, after any write already in flight.
  const latestInputsRef = useRef<{ sessionId: string; json: string; payload: Record<string, string> } | null>(null);
  {
    const payload = { fd_pct: fdPctStr, yes_pct: yesPctStr, deposit: depositStr };
    latestInputsRef.current = sessionId ? { sessionId, json: JSON.stringify(payload), payload } : null;
  }
  useEffect(
    () => () => {
      const l = latestInputsRef.current;
      // NOT before the row's own values have loaded (null): leaving early
      // would write the empty fields over the saved discounts.
      if (!l || lastSavedInputs.current === null || l.json === lastSavedInputs.current) return;
      void (inputSavePending.current ?? Promise.resolve())
        .then(() => updateSession(l.sessionId, { quote_inputs: l.payload }))
        .catch((e) => console.warn("Could not save quote inputs on leaving:", e));
    },
    [],
  );

  // Load the row's own draft_state into the config state, ALWAYS: the
  // contract export reads it (page 5's drawing, the option rows). It used to
  // run only when no priceBreakdown param came with us, so a quote reached
  // straight from the flow exported a contract from the EMPTY default config
  // and page 5's box came out blank (user, 2026-12-16). The pricing is still
  // rebuilt from it only when no priceBreakdown came with us.
  useEffect(() => {
    let alive = true;
    setAllOptions([]);
    setPricingResult(null);
    if (!session?.draft_state) return;
    // Captured before the await so the .then() does not need a non-null
    // assertion — tests/quote_pricing_load.test.mjs runs this block as PLAIN JS and
    // a TS-only `!` is a syntax error there.
    const draftState = session.draft_state;
    getFullCatalog()
      .then((d) => {
        if (!alive) return;
        if (!d.options?.length) throw new Error("Pricing catalog unavailable");
        // Hydrate AFTER the catalog, not before it. hydrateFromDraft re-derives
        // the door add-ons from the unit styles, and it needs the real options
        // to do it — three lines up this effect calls setAllOptions([]), so the
        // `allOptions` in scope here is still the empty array from this render
        // and the re-derive would quietly do nothing. Ordering matters more
        // than it looks: an entry door's $6,487 line is created by this call.
        configure.hydrateFromDraft(draftState, d.options);
        setAllOptions(d.options);
        if (!priceBreakdown) setPricingResult({ session, error: false });
      })
      .catch(() => {
        if (alive && !priceBreakdown) setPricingResult({ session, error: true });
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, priceBreakdown, pricingAttempt]);

  const needsPricing = !priceBreakdown && !!session?.draft_state;
  const pricingPending = needsPricing && pricingResult?.session !== session;
  const pricingError = needsPricing && pricingResult?.session === session && pricingResult?.error;

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const quoteNumber = sessionId
    ? `CW-${sessionId.slice(0, 8).toUpperCase()}`
    : "CW-PREVIEW";

  const customerName = session?.customer_name || "Valued Customer";
  const customerEmail = session?.customer_email || "";
  // The phone has no COLUMN of its own -- it rides in draft_state with the
  // name and email, which this screen already loads to rebuild the price.
  // See the note on ConfigureState.customerPhone.
  const customerPhone =
    ((session?.draft_state as { customerPhone?: string } | undefined)
      ?.customerPhone || "").trim();

  // Price comes from the param (computed at configure time). On the revisit
  // path it is recomputed alongside the line items — a stored total_price can
  // predate a pricing fix (the gable undercharge auto-corrects on load), and a
  // total that disagrees with the rows printed above it is worse than either.
  // The stored total is the last resort, for a row with no usable draft_state.
  const rebuiltTotal =
    allOptions.length > 0 ? configure.calculateTotal(allOptions) : 0;
  const parsedTotal =
    parseFloat(totalPrice || "0") ||
    rebuiltTotal ||
    parseFloat(session?.total_price || "0");
  const totalFormatted =
    parsedTotal > 0 ? `$${parsedTotal.toLocaleString()}` : "TBD";

  // ── Persist a CORRECTED total back onto the row ───────────────────────────
  //
  // The number above is the one the customer is looking at, and until now it
  // lived only on this screen: the quote recomputed the price from the row's own
  // draft_state — a stored total can predate a pricing fix — showed the right
  // figure, and never wrote it back. So the home card, the session list and the
  // PDF all kept printing the old one, and the rep saw the new price on the
  // quote and the old price the moment they pressed Home (user, 2026-09-13,
  // after the entry door's Cambridge line started billing).
  //
  // Guards, each of which matters:
  //   - only when the price was genuinely REBUILT here (allOptions loaded and
  //     calculateTotal returned something), never from a nav param we were
  //     handed, and never the 0 that means "catalog still loading".
  //   - only when it actually DIFFERS from what is stored, so opening a quote
  //     does not write on every render.
  //   - ONCE per session id, via a ref, because this runs in a component that
  //     re-renders on every keystroke in the discount fields.
  // The backend mirrors it onto the active checkpoint (cp.reprice_patch), or
  // switching versions would copy the stale price straight back.
  const repricedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!sessionId || !session) return;
    // A price handed over by the flow is not one rebuilt here.
    if (priceBreakdown) return;
    // Demo prices are placeholders. Writing one onto a row would replace a
    // real customer's quoted total with a made-up number.
    if (IS_DEMO) return;
    // A watching manager only looks: the rep's own quote screen does this.
    if (getWatch()) return;
    if (!(rebuiltTotal > 0)) return;
    const stored = parseFloat(session.total_price || "0");
    if (Math.abs(stored - rebuiltTotal) < 0.5) return;
    if (repricedFor.current === sessionId) return;
    repricedFor.current = sessionId;
    updateSession(sessionId, { total_price: rebuiltTotal }).catch((e) => {
      // Never block the quote on this. The figure on screen is already correct;
      // this only stops the LIST disagreeing with it.
      repricedFor.current = null;
      console.warn("Could not persist the recomputed total:", e);
    });
  }, [sessionId, session, rebuiltTotal, priceBreakdown]);

  // Financing — monthly estimates. Option 1 is deferred (no payment / no interest);
  // options 2 & 3 use the lender's per-dollar payment factors. Keep in sync w/ PDF.
  const fmtMoney = (n: number) =>
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  // PDF page 1 (unchanged) still shows financing on the MSRP.
  const opt2Monthly =
    parsedTotal > 0 ? `$${fmtMoney(parsedTotal * Brand.factorShort)}` : "-";
  const opt3Monthly =
    parsedTotal > 0 ? `$${fmtMoney(parsedTotal * Brand.factorLong)}` : "-";
  const OPT2_FACTOR = Brand.factorShort;
  const OPT3_FACTOR = Brand.factorLong;
  const FIN_FEATS = [
    "Unsecured",
    "No prepayment penalties",
    "No closing costs",
    "No fees",
  ];
  const monthlyFor = (principal: number, factor: number) =>
    principal > 0 ? `$${fmtMoney(principal * factor)}` : "-";

  // ─── Discounts (manual inputs) → discounted totals ───────────────────────────
  const msrp = parsedTotal;
  const money = (n: number) =>
    `$${Math.round(Math.max(0, n)).toLocaleString()}`;
  const fdPct = Math.max(0, Math.min(100, parseFloat(fdPctStr) || 0));
  // Clamp YES% so the two discounts never exceed 100% of MSRP (total ≥ 0).
  const yesPct = Math.max(0, Math.min(100 - fdPct, parseFloat(yesPctStr) || 0));
  const deposit = Math.max(0, parseFloat(depositStr) || 0);
  const fdSavings = (msrp * fdPct) / 100;
  const factoryDirectInvestment = Math.max(0, msrp - fdSavings); // MSRP − factory savings
  const yesSavings = (msrp * yesPct) / 100; // YES discount is on the ORIGINAL MSRP
  const totalInvestment = Math.max(0, msrp - fdSavings - yesSavings); // final price, both discounts
  const amountFinanced = Math.max(0, totalInvestment - deposit); // what actually gets financed

  // Three financing cards for a given principal (reused on-screen twice).
  const renderFinanceCards = (principal: number) => (
    <View style={styles.financeGrid}>
      <View style={styles.financeCard}>
        <Text style={styles.finTerm}>Option 1 · 12 months</Text>
        <Text style={styles.finAmt}>
          $0<Text style={styles.finAmtUnit}> /mo</Text>
        </Text>
        <Text style={styles.finHeadline}>
          No payments and no interest for 12 months
        </Text>
      </View>
      <View style={styles.financeCard}>
        <Text style={styles.finTerm}>Option 2 · 6.99%, 5 years</Text>
        <Text style={styles.finAmt}>
          <Money hideKey="total" text={monthlyFor(principal, OPT2_FACTOR)} />
          <Text style={styles.finAmtUnit}> /mo</Text>
        </Text>
        {FIN_FEATS.map((f) => (
          <View key={f} style={styles.finFeatRow}>
            <Icon name="check" size="xs" color={Colors.status.complete} />
            <Text style={styles.finFeat}>{f}</Text>
          </View>
        ))}
      </View>
      <View style={styles.financeCard}>
        <Text style={styles.finTerm}>Option 3 · 9.99%, 180 months</Text>
        <Text style={styles.finAmt}>
          <Money hideKey="total" text={monthlyFor(principal, OPT3_FACTOR)} />
          <Text style={styles.finAmtUnit}> /mo</Text>
        </Text>
        {FIN_FEATS.map((f) => (
          <View key={f} style={styles.finFeatRow}>
            <Icon name="check" size="xs" color={Colors.status.complete} />
            <Text style={styles.finFeat}>{f}</Text>
          </View>
        ))}
      </View>
    </View>
  );

  const notes = session?.notes || "";
  // The ACTUAL size, "8 ft 4 in", not the ceiled feet pricing bills (user,
  // 2026-10-20). Falls back to the stored column when the design is missing.
  const exact = actualSizeIn(session?.draft_state);
  const widthFt = sizeLabel(exact.width, session?.width_ft);
  const depthFt = sizeLabel(exact.depth, session?.depth_ft);
  const heightFt = sizeLabel(exact.height, session?.height_ft);
  const areaSqFt =
    exact.width && exact.depth
      ? Math.round((exact.width * exact.depth) / 144)
      : session?.width_ft && session?.depth_ft
        ? session.width_ft * session.depth_ft
        : null;

  // The line items are normally handed over as a param by the screen that
  // priced them. Arriving from a SAVED session there is no param, which left
  // the quote showing one generic "Sunroom Installation" row under a real total
  // — the config was on the row all along, in draft_state. Rebuilt with the
  // SAME builder the configurator and the PDF use, so nothing has to be
  // migrated and old sessions work.
  const breakdown: LineItem[] = useMemo(() => {
    if (priceBreakdown) {
      try {
        return JSON.parse(priceBreakdown);
      } catch {
        return [];
      }
    }
    return allOptions.length > 0 ? configure.buildPriceBreakdown(allOptions) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceBreakdown, allOptions, configure.state]);

  // A watching manager follows the rep's row: the render the rep has picked
  // now, not the one this screen was opened with (user, 2026-10-29).
  const watch = useWatch();
  const watchRender = watch && watch.id === sessionId ? watch.row?.render_url : null;
  const afterUrl = watchRender || renderUrl || session?.render_url || "";
  // Fall back to the session's stored house photo when arriving from a saved
  // session (where the local photoUri param isn't present), so "before" loads.
  const beforeUrl = photoUri || session?.house_photo_url || "";
  useEffect(() => { setBeforeErr(false); }, [beforeUrl]);
  useEffect(() => { setAfterErr(false); }, [afterUrl]);

  // ─── PDF ──────────────────────────────────────────────────

  // Three financing cards (HTML) for a given principal — reused on PDF page 2.
  const financeCardsHTML = (principal: number) => `
    <div class="finance-grid">
      <div class="finance-card">
        <div class="fin-term">Option 1 / 12 Months</div>
        <div class="fin-amt">$0<span> /mo</span></div>
        <div class="fin-headline">No Payments &amp; No Interest for 12 months</div>
      </div>
      <div class="finance-card">
        <div class="fin-term">Option 2 / 6.99% / 5 Years</div>
        <div class="fin-amt">${principal > 0 ? "$" + fmtMoney(principal * OPT2_FACTOR) : "-"}<span> /mo</span></div>
        <ul class="fin-feats"><li>Unsecured</li><li>No prepayment penalties</li><li>No closing costs</li><li>No fees</li></ul>
      </div>
      <div class="finance-card">
        <div class="fin-term">Option 3 / 9.99% / 180 Months</div>
        <div class="fin-amt">${principal > 0 ? "$" + fmtMoney(principal * OPT3_FACTOR) : "-"}<span> /mo</span></div>
        <ul class="fin-feats"><li>Unsecured</li><li>No prepayment penalties</li><li>No closing costs</li><li>No fees</li></ul>
      </div>
    </div>`;

  const buildQuoteHTML = (beforeDataUri: string, afterDataUri: string) => {
    const breakdownRows =
      breakdown.length > 0
        ? breakdown
            .map(
              (item) => `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td>${escapeHtml(item.detail)}</td>
            <td>$${item.amount.toLocaleString()}</td>
          </tr>`,
            )
            .join("")
        : `<tr><td colspan="2">Sunroom Installation</td><td>${totalFormatted}</td></tr>`;

    const photosHTML =
      beforeDataUri && afterDataUri
        ? `<div class="photos-grid">
            <div class="photo-card">
              <div class="photo-label">BEFORE</div>
              <img src="${escapeHtml(beforeDataUri)}" />
            </div>
            <div class="photo-card">
              <div class="photo-label after">AFTER (AI VISUALIZATION)</div>
              <img src="${escapeHtml(afterDataUri)}" />
            </div>
          </div>`
        : (afterDataUri || beforeDataUri)
          ? `<div class="photo-card-full">
              <div class="photo-label">${afterDataUri ? "AI DESIGN VISUALIZATION" : "ORIGINAL HOUSE PHOTO"}</div>
              <img src="${escapeHtml(afterDataUri || beforeDataUri)}" style="width:100%;height:260px;object-fit:contain;border-radius:6px;" />
            </div>`
          : "";

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  /* @page margin 0 suppresses the browser's URL/date print headers;
     print-color-adjust forces the brand colors to actually print. Body padding
     supplies the page margins. NOTE: a full-bleed header background + margin:0
     trips a Chromium print bug that pushes the body onto a 2nd page, so the
     header is a rounded card WITHIN the margins instead of bleeding to the edge. */
  @page { margin: 0; size: A4; }
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif;
    color: #1b232e;
    background: #fff;
    font-size: 12.5px;
    line-height: 1.5;
    padding: 28px 34px;
    /* The page's own width, so the print window lays page 1 out exactly as
       the printer will and fitProposalPages can measure it before printing. */
    width: 210mm;
  }
  /* A continuation page made by fitProposalPages: the same top margin page 1
     gets from the body padding, which @page margin 0 gives no other page. */
  .page-cont { break-before: page; page-break-before: always; height: 28px; }
  tr, .footer, .notes-box { break-inside: avoid; page-break-inside: avoid; }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    background: ${Brand.chrome};
    color: #fff;
    border-radius: 10px;
    border-bottom: 4px solid ${Brand.accent};
    padding: 22px 26px;
    margin-bottom: 20px;
  }
  .company { font-size: 30px; font-weight: 800; color: #fff; letter-spacing: 1.5px; }
  .tagline { font-size: 10px; letter-spacing: 2.5px; text-transform: uppercase; color: rgba(255,255,255,0.85); margin-top: 5px; }
  .meta-right { text-align: right; }
  .meta-kicker { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: rgba(255,255,255,0.8); }
  .quote-num { font-size: 16px; font-weight: 700; color: #fff; letter-spacing: 0.5px; margin-top: 2px; }
  .meta-date { font-size: 11px; color: rgba(255,255,255,0.8); margin-top: 1px; }
  .two-col { display: flex; gap: 36px; margin-bottom: 18px; }
  .col { flex: 1; }
  .label { font-size: 10px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: ${Brand.primary}; margin-bottom: 8px; }
  .customer-name { font-size: 19px; font-weight: 700; color: #1b232e; }
  .customer-email { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .specs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; }
  .spec-label { font-size: 9.5px; letter-spacing: 1px; color: #6b7280; text-transform: uppercase; }
  .spec-value { font-size: 13px; font-weight: 600; color: #1b232e; }
  .divider { height: 1px; background: #e5e7eb; margin: 16px 0; }
  .photos-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 4px; }
  .photo-card img { width: 100%; height: 175px; object-fit: contain; border-radius: 8px; border: 1px solid #e5e7eb; display: block; }
  .photo-label { font-size: 9.5px; font-weight: 700; letter-spacing: 1.2px; color: #6b7280; margin-bottom: 6px; text-transform: uppercase; }
  .photo-label.after { color: ${Brand.accent}; }
  table { width: 100%; border-collapse: collapse; }
  thead th {
    font-size: 9.5px; font-weight: 700; letter-spacing: 1px;
    text-transform: uppercase; color: #6b7280;
    padding: 0 0 9px; text-align: left;
    border-bottom: 1.5px solid #e5e7eb;
  }
  thead th:last-child { text-align: right; }
  tbody td {
    padding: 9px 0; font-size: 12.5px; color: #374151;
    border-bottom: 1px solid #f0f2f5;
    vertical-align: top;
  }
  /* Item bold, detail and amount normal weight in the same near-black — kept
     in sync with priceRowName / priceRowDetail / priceRowValue on screen.
     Do NOT put a colour back on the detail cell inline: an inline style beats
     this rule, which is how the PDF ended up printing that column grey while
     the screen showed it black. */
  tbody td { color: #1b232e; }
  tbody td:first-child { font-weight: 700; }
  tbody td:last-child { text-align: right; font-weight: 400; white-space: nowrap; }
  .total-row td {
    border-bottom: none; border-top: 2px solid #1b232e;
    padding-top: 13px; font-weight: 800; font-size: 14px;
    text-transform: uppercase; letter-spacing: 0.4px;
  }
  .total-row td:last-child { font-size: 22px; color: ${Brand.primary}; letter-spacing: 0; }
  .notes-box {
    background: #f6f8fb; border-radius: 8px;
    border-left: 3px solid ${Brand.primary}; padding: 14px 18px; margin-bottom: 24px;
  }
  .notes-box p { color: #4b5563; font-size: 12px; line-height: 1.7; }
  .footer {
    border-top: 1px solid #e5e7eb; padding-top: 18px;
    color: #6b7280; font-size: 10.5px; line-height: 1.7; text-align: center;
  }
  .validity {
    display: inline-block; background: ${Brand.primary}; color: #fff; border-radius: 20px;
    padding: 4px 14px; font-size: 10px; font-weight: 600; letter-spacing: 0.4px; margin-top: 8px;
  }
  .finance-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; margin-bottom: 12px; }
  .finance-card { border: 1px solid #e5e7eb; border-top: 3px solid ${Brand.primary}; border-radius: 8px; padding: 13px 14px; }
  .fin-term { font-size: 10px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; color: ${Brand.primary}; }
  .fin-amt { font-size: 23px; font-weight: 800; color: #1b232e; margin: 7px 0; }
  .fin-amt span { font-size: 11px; font-weight: 600; color: #6b7280; }
  .fin-headline { font-size: 11px; font-weight: 600; color: #1b232e; line-height: 1.5; }
  .fin-feats { list-style: none; }
  .fin-feats li { font-size: 10.5px; color: #4b5563; padding-left: 13px; position: relative; line-height: 1.65; }
  .fin-feats li:before { content: "\\2713"; position: absolute; left: 0; color: ${Brand.primary}; font-weight: 700; }
  .fin-note { font-size: 9px; color: #9ca3af; line-height: 1.5; margin-bottom: 18px; }
  /* ── Page 2: investment detail ── */
  .page2 { page-break-before: always; break-before: page; padding-top: 28px; }
  .msrp-line {
    display: flex; justify-content: space-between; align-items: baseline;
    background: #f6f8fb; border-radius: 10px; padding: 16px 20px; margin-bottom: 4px;
  }
  .msrp-label { font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #6b7280; }
  .msrp-value { font-size: 26px; font-weight: 800; color: #1b232e; }
  .promo-line { display: flex; justify-content: space-between; align-items: center; padding: 7px 2px; font-size: 12.5px; color: #374151; }
  .promo-line .save { font-weight: 700; color: #1C6B45; }
  .invest-line {
    display: flex; justify-content: space-between; align-items: center;
    padding: 11px 2px; border-top: 1px solid #e5e7eb; margin-top: 4px;
  }
  .invest-line span:first-child { font-weight: 600; color: #1b232e; }
  .invest-line .amt { font-size: 17px; font-weight: 800; color: #1b232e; }
  .invest-line.strong {
    border: 1.5px solid ${Brand.primary}; border-radius: 10px; background: #f6f8fb;
    padding: 12px 16px; margin-top: 10px;
  }
  .invest-line.strong span:first-child { color: ${Brand.primary}; font-weight: 800; letter-spacing: 0.4px; text-transform: uppercase; font-size: 13px; }
  .invest-line.strong .amt { font-size: 22px; color: #1C6B45; }
  .fin-basis { font-size: 10.5px; font-weight: 600; color: #6b7280; margin: 12px 0 8px; }
  /* YES! Program — the same-day close, in Champion red and set larger than the
     sections around it. Mirrors styles.yesLabel on screen; page 2 of this
     template and that screen are hand-synced. */
  .label.yes { font-size: 15px; letter-spacing: 0.5px; color: ${Brand.accent}; }
</style>
</head>
<body>
<div class="page1">

<div class="header">
  <div>
    <div class="company">${escapeHtml(Brand.company)}</div>
    <div class="tagline">${escapeHtml(Brand.tagline)}</div>
  </div>
  <div class="meta-right">
    <div class="meta-kicker">Sunroom Proposal</div>
    <div class="quote-num">${escapeHtml(quoteNumber)}</div>
    <div class="meta-date">${escapeHtml(today)}</div>
  </div>
</div>

<div class="two-col">
  <div class="col">
    <div class="label">Prepared For</div>
    <div class="customer-name">${escapeHtml(customerName)}</div>
    ${customerEmail ? `<div class="customer-email">${escapeHtml(customerEmail)}</div>` : ""}
    ${customerPhone ? `<div class="customer-email">${escapeHtml(customerPhone)}</div>` : ""}
  </div>
  ${
    widthFt || depthFt || heightFt
      ? `<div class="col">
      <div class="label">Project Specifications</div>
      <div class="specs-grid">
        ${widthFt ? `<div><div class="spec-label">Front Width</div><div class="spec-value">${escapeHtml(widthFt)}</div></div>` : ""}
        ${depthFt ? `<div><div class="spec-label">Depth</div><div class="spec-value">${escapeHtml(depthFt)}</div></div>` : ""}
        ${heightFt ? `<div><div class="spec-label">Wall Height</div><div class="spec-value">${escapeHtml(heightFt)}</div></div>` : ""}
        ${areaSqFt ? `<div><div class="spec-label">Floor Area</div><div class="spec-value">${areaSqFt} sq ft</div></div>` : ""}
      </div>
    </div>`
      : ""
  }
</div>

${
  photosHTML
    ? `<div class="divider"></div>
       <div class="label" style="margin-bottom:10px">${afterDataUri ? "Design Visualization" : "Project Photo"}</div>
       ${photosHTML}`
    : ""
}

<div class="divider"></div>

<div class="label" style="margin-bottom:12px">Investment Summary</div>
<table>
  <thead>
    <tr>
      <th>Item</th>
      <th>Details</th>
      <th>Amount</th>
    </tr>
  </thead>
  <tbody>
    ${breakdownRows}
    <tr class="total-row">
      <td colspan="2">Estimated Total Investment</td>
      <td>${totalFormatted}</td>
    </tr>
  </tbody>
</table>

${
  notes
    ? `<div class="divider"></div>
       <div class="notes-box">
         <div class="label" style="margin-bottom:6px">Notes &amp; Requirements</div>
         <p>${escapeHtml(notes).replace(/\r?\n/g, "<br/>")}</p>
       </div>`
    : ""
}

<div class="footer">
  This proposal is an estimate based on the selected configuration and is subject to site inspection.<br/>
  Final pricing may vary based on structural requirements, permits, and site conditions.<br/>
  <span class="validity">Valid for 30 days · ${escapeHtml(today)}</span>
</div>
</div>

<div class="page2">
  <div class="header" style="margin-bottom:18px">
    <div>
      <div class="company">${escapeHtml(Brand.company)}</div>
      <div class="tagline">Your Investment &amp; Financing</div>
    </div>
    <div class="meta-right">
      <div class="meta-kicker">Sunroom Proposal</div>
      <div class="quote-num">${escapeHtml(quoteNumber)}</div>
    </div>
  </div>

  <div class="msrp-line">
    <span class="msrp-label">Suggested Retail (MSRP)</span>
    <span class="msrp-value">${totalFormatted}</span>
  </div>

  <div class="divider"></div>
  <div class="label" style="margin-bottom:8px">${escapeHtml(Brand.promoName)}</div>
  <div class="promo-line"><span>${escapeHtml(Brand.promoName)} Savings${fdPct ? " (" + fdPct + "%)" : ""}</span><span class="save">&minus;${money(fdSavings)}</span></div>
  <div class="invest-line"><span>${escapeHtml(Brand.investName)}</span><span class="amt">${money(factoryDirectInvestment)}</span></div>
  <div class="fin-basis">Monthly options based on your ${escapeHtml(Brand.investName)}</div>
  ${financeCardsHTML(factoryDirectInvestment)}

  <div class="divider"></div>
  <div class="label yes" style="margin-bottom:8px">${escapeHtml(Brand.financeName)}</div>
  <div class="promo-line"><span>Additional Savings${yesPct ? " (" + yesPct + "%)" : ""}</span><span class="save">&minus;${money(yesSavings)}</span></div>
  <div class="invest-line strong"><span>Total Investment</span><span class="amt">${money(totalInvestment)}</span></div>
  ${
    deposit > 0
      ? `<div class="promo-line"><span>Deposit</span><span class="save">&minus;${money(deposit)}</span></div>
         <div class="invest-line"><span>Amount Financed</span><span class="amt">${money(amountFinanced)}</span></div>`
      : ""
  }
  <div class="fin-basis">Monthly options based on your Total Investment${deposit > 0 ? " (after deposit)" : ""}</div>
  ${financeCardsHTML(amountFinanced)}

  <div class="fin-note">Estimated monthly payments are subject to credit approval. Financing provided by a third party; actual payment may vary.</div>
</div>

</body>
</html>`;
  };

  // Built first (images fetched and redrawn), then offered in a dialog whose
  // button hands it to the mail app straight from that tap: Safari drops
  // navigator.share once a click's activation has expired.
  const handleThankYou = async () => {
    if (thanking) return;
    setThanking(true);
    try {
      const bytes = await buildThankYouPdf({
        beforeUrl,
        afterUrl,
        name: displayName ?? "",
        phone: authPhone ?? "",
        email: authEmail ?? "",
      });
      const filename = thankYouFilename(session?.customer_name || "");
      confirmLeave(
        Platform.OS !== "web"
          ? customerEmail
            ? `Ready to email to ${customerEmail}.`
            : "Ready. This design has no customer email, so type theirs into To."
          : customerEmail
            ? `Ready to email to ${customerEmail}. Their address is copied, so paste it into To.`
            : "Ready. This design has no customer email, so type theirs into To.",
        async () => {
          const how = await emailThankYou(bytes, filename, customerEmail);
          if (how === "downloaded") {
            notice(
              `The letter is in your Downloads as "${filename}". ` +
                (customerEmail
                  ? `Attach it to an email to ${customerEmail} (their address is copied).`
                  : "Attach it to an email to the customer."),
              "Thank-you letter",
            );
          }
        },
        {
          title: "Thank-you letter",
          confirmText: "Email to customer",
          cancelText: "Close",
          destructive: false,
          alt: { text: "Download", onPress: () => { savePdf(bytes, filename); } },
        },
      );
    } catch (e) {
      reportError(e, "thankYou");
      notice("The thank-you letter could not be made. Check your connection and try again.", "Thank-you letter");
    } finally {
      setThanking(false);
    }
  };

  /**
   * The Champion contract, filled in from this design.
   *
   * SEPARATE from Export PDF and deliberately so: that one produces OUR
   * proposal, which we own and can lay out however we like. This produces
   * CHAMPION'S form — their pages, byte for byte, with marks drawn on top —
   * because the rep has to hand over the company's contract, not a rebuild of
   * it (user, 2026-09-17).
   *
   * Runs entirely on the device. The appointment happens with no signal and the
   * contract is the one artifact that cannot wait for it.
   */
  const handleExportContract = async () => {
    if (outputBusyRef.current) return;
    outputBusyRef.current = true;
    setExportingContract(true);
    try {
      // Everything the rules need, resolved HERE rather than inside them:
      // option NAMES not ids, so contractFill stays pure and a catalog id
      // change cannot quietly alter what gets crossed on a contract.
      const st = configure.state;
      const isScreen = isScreenRoomLine(st);
      const optName = (id: string) =>
        allOptions.find((o) => o.id === id)?.name ?? "";
      const selectedOptionNames = [
        ...Object.keys(st.lineItems),
        ...Object.keys(st.roofAddOns),
        ...Object.values(st.wallAddOns).flatMap((m) => Object.keys(m)),
      ]
        .map(optName)
        .filter(Boolean);

      // Gable/wing infill and doors come off the wall array the ROOM TYPE
      // actually uses — a screen room keeps its own, which is the trap that
      // made sidingSqFt price every screen room at zero.
      const gables = (isScreen ? st.screenRoom.walls : st.walls)
        .filter((w) => w.gableGlass)
        .map((w) => ({
          wall: w.id,
          kind: (w.gableGlass!.glassType === "solid" ? "solid" : "glass") as
            | "solid"
            | "glass",
          // PANES, for the form's "Number of pieces". Read off the config the
          // same way gableLineFor prices it, so the number on the contract and
          // the number on the quote cannot disagree.
          count: w.gableGlass!.count,
        }));
      const doors = isScreen
        ? st.screenRoom.walls.flatMap((w) =>
            w.unitTypes
              .filter((t) => t === "door" || t === "storm")
              .map((t) => ({ wall: w.id, style: t === "storm" ? "storm" : "screen" })),
          )
        : st.walls.flatMap((w) =>
            w.panelTypes.flatMap((pt, i) =>
              String(pt).includes("door")
                ? [{ wall: w.id, style: w.unitDoorStyles[i] ?? "sliding" }]
                : [],
            ),
          );

      // Per-wall KNEEWALL and TRANSOM material, for the two location rows.
      // A screen room's sections are mesh, not glass or a solid panel, so it
      // contributes to neither list -- the form's rows are about glazing.
      // WHICH PANEL TYPES HAVE A SECTION comes from PANEL_TYPE_FEATURE_MAP,
      // the map the configurator already drives its own controls from. A
      // second copy of that list is the drift CLAUDE.md records twice (the
      // stored gable pane count, the two kneewall readers in the prompt).
      //
      // The MATERIAL is the other half: a type says the section EXISTS,
      // unitMaterials says what it is made of, and server.js resolves a
      // missing one to glass exactly as this does.
      const hasSection = (pt: unknown, kind: "kneewall" | "transom") =>
        (PANEL_TYPE_FEATURE_MAP[String(pt)] ?? []).includes(kind);
      const sections = (kind: "kneewall" | "transom") =>
        isScreen
          ? []
          : st.walls.flatMap((w) => {
              const idx = (w.panelTypes ?? [])
                .map((pt, i) => (hasSection(pt, kind) ? i : -1))
                .filter((i) => i >= 0);
              if (!idx.length) return [];
              // ONE entry per wall: the form has a box per wall, not per bay.
              // A wall counts as SOLID the moment any of its sections is,
              // because that is the wall the rep would describe as panelled.
              const solid = idx.some(
                (i) => (w.unitMaterials?.[i]?.[kind] ?? "glass") === "solid",
              );
              return [{ wall: w.id, kind: solid ? ("solid" as const) : ("glass" as const) }];
            });

      // The priced rows, with the quantity and the raw dims the rep typed.
      // contractFill matches them by NAME for the same reason it matches
      // options by name: a catalog id change must not move a mark.
      const lineItems = Object.entries(st.lineItems).map(([id, qty]) => ({
        name: optName(id),
        qty: String(qty ?? ""),
        dims: st.lineItemDims[id],
      }));

      const filled = fillContract({
        wallSystem: st.selectedProductLine?.wall_system ?? null,
        roofStyle: st.roofStyle,
        // A cover has no walls: a wall type left from before Roof Only must
        // not answer the glazing rows (QA 2026-10-29, finding 1).
        wallTypeName: st.roofStyle === "roof_only" ? null : st.wallType?.name ?? null,
        wallColor: st.wallColor,
        roofOptionName: st.roofType?.name ?? null,
        selectedOptionNames,
        gables,
        doors,
        kneewalls: sections("kneewall"),
        transoms: sections("transom"),
        lineItems,
        customerName: st.customerName || customerName,
        customerEmail: st.customerEmail || customerEmail,
        customerPhone: st.customerPhone || customerPhone,
        // WHO DID THE SESSION, not who is looking at it. This was the
        // signed-in rep outright, so an admin reviewing someone else's
        // design put their own name on that customer's contract.
        repName: repNameFor(session, { userId, displayName }),
        // Per-wall widths for the product row's A x B x C. Only the walls
        // that exist are passed, so a 2-wall BC room leaves A empty.
        wallWidthsIn: Object.fromEntries(
          (isScreen ? st.screenRoom.walls : st.walls).map((w) => [w.id, w.widthIn]),
        ),
        // "Interior roof slopes to approx." and "Approx. mounting height",
        // both stored in INCHES like every other measurement in this app.
        wallHeightsIn: Object.fromEntries(
          (isScreen ? st.screenRoom.walls : st.walls).map((w) => [w.id, w.heightIn]),
        ),
        mountHeightIn: st.mountHeight,
        roofOnlyWidthIn: st.roofOnlyWidthIn,
        roofOnlyDepthIn: st.roofOnlyDepthIn,
        kneewallSolidStyle: isScreen
          ? st.screenRoom.kneewall.solidStyle
          : st.solidStyles.kneewall,
        // A patio cover HAS a studio or gable roof; roofStyle is spent on
        // "roof_only", so the shape travels separately or the contract
        // answers NO to both roof rows.
        roofOnlySubStyle: st.roofOnlySubStyle,
      });
      // ── THE ROOM, FOR THE WORKSHEET'S BIG BOX (page 5) ────────────────
      // THE CONFIGURATOR'S OWN CANVAS, not a drawing made for paper (user,
      // 2026-09-21). `WallCanvas` and `ScreenWallCanvas` are the components
      // the rep configured against, moved out of their builders rather than
      // copied; ContractWallLayout only stacks them and shares the width.
      //
      // A patio cover has no walls, so it draws nothing and the box is left
      // for the rep's pen -- which is what he has today.
      const drawWalls = isScreen ? st.screenRoom.walls : st.walls;
      const canvasRoof = canvasRoofStyle(
        st.roofStyle,
        st.includeGableWings,
        st.underExistingShape,
      );
      setContractLayoutScale(LAYOUT_BOX.w / sheetWidthFor(drawWalls));
      setContractLayout(
        !drawWalls.length ? null : (
          <ContractWallLayout
            walls={drawWalls}
            width={LAYOUT_BOX.w}
            renderWall={(i, maxWidth, maxHeight) =>
              isScreen ? (
                <SidingColor.Provider value={SIDING_MATCH ? st.sidingMatch?.hex ?? null : null}>
                <ScreenWallCanvas
                  wall={st.screenRoom.walls[i]}
                  screenRoom={st.screenRoom}
                  roofStyle={canvasRoof}
                  mountHeight={st.mountHeight}
                  frameColor={getDynamicFrame(st.wallColor)}
                  canHaveGableScreen={canHaveGableScreenFor(
                    st.screenRoom.walls[i].id,
                    canvasRoof,
                  )}
                  maxWidth={maxWidth}
                  maxHeight={maxHeight}
                  minWidth={40}
                />
                </SidingColor.Provider>
              ) : (
                <WallCanvas
                  sidingHex={SIDING_MATCH ? st.sidingMatch?.hex ?? null : null}
                  wall={st.walls[i]}
                  frameWidth={
                    DIVIDER_WIDTH[st.selectedProductLine?.wall_system ?? "4_inch"] ?? 7
                  }
                  frameColor={getFrameColor(st.wallColor)}
                  // The SAME shape Step5Walls draws above the wall -- one
                  // helper, so the paper cannot show a different roof than
                  // the screen.
                  roofStyle={canvasRoof}
                  mountHeight={st.mountHeight}
                  defaultTransomHeightIn={st.defaultTransomHeightIn}
                  defaultKneewallHeightIn={st.defaultKneewallHeightIn}
                  transomSolidStyle={st.solidStyles.transom}
                  kneewallSolidStyle={st.solidStyles.kneewall}
                  wingSolidStyle={st.solidStyles.wing}
                  maxWidth={maxWidth}
                  maxHeight={maxHeight}
                  // The configurator's 220 floor keeps units TAPPABLE.
                  // Nothing here is tapped, and honouring it would stretch a
                  // narrow wall back out to the width of a wide one.
                  minWidth={40}
                />
              )
            }
          />
        ),
      );

      // STOP HERE and show it. The rep gets the last word on every mark
      // before any of it is drawn -- see ContractReview.
      setContractFill(filled);
      setContractOpen(true);
    } catch (e: any) {
      reportError(e, "exportContract");
      notice(
        `Could not prepare the contract: ${e?.message ?? "Unknown error"}`,
        "Contract failed",
      );
    } finally {
      setExportingContract(false);
      outputBusyRef.current = false;
    }
  };

  /** The rep pressed Export on the review sheet. Draw exactly what it holds. */
  const handleContractConfirmed = async (marks: {
    checks: ContractCheckId[];
    text: Partial<Record<ContractTextId, string>>;
    layout?: string | null;
  }) => {
    if (outputBusyRef.current) return;
    outputBusyRef.current = true;
    setExportingContract(true);
    try {
      const filled = contractFill;
      const bytes = await buildContractPdf(marks);
      const who = (customerName || "contract")
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-");
      await savePdf(bytes, `Champion-Contract-${who || "contract"}.pdf`);

      // SAY what was left blank. A partial fill that keeps quiet is worse than
      // no fill: the rep stops reading the rows they believe the app did, and
      // an empty box at the signing table is found by the customer.
      const done = marks.checks.length
        ? `${marks.checks.length} box${marks.checks.length === 1 ? "" : "es"}`
        : "nothing";
      const written = Object.keys(marks.text).length;
      notice(
        [
          `Filled in: ${done}${written ? ` and ${written} written value${written === 1 ? "" : "s"}` : ""}.`,
          "",
          "Still to complete by hand:",
          ...(filled?.skipped ?? []).map((row) => `\u2022 ${row}`),
        ].join("\n"),
        "Contract ready",
      );
      setContractOpen(false);
    } catch (e: any) {
      reportError(e, "exportContract");
      notice(
        `Could not build the contract: ${e?.message ?? "Unknown error"}`,
        "Contract failed",
      );
    } finally {
      setExportingContract(false);
      outputBusyRef.current = false;
    }
  };

  const handleExportPDF = async () => {
    if (outputBusyRef.current) return;
    outputBusyRef.current = true;
    setExporting(true);
    let proposalWindow: Window | null = null;
    try {
      // Open during the click, before photo preparation loses browser activation.
      proposalWindow = openProposalWindow();
      // Convert both images to base64 so they embed in the PDF regardless of URI type
      const [beforeB64, afterB64] = await Promise.all([
        toBase64DataUri(beforeUrl),
        toBase64DataUri(afterUrl),
      ]);

      // Prefer embedded base64; fall back to the raw URL (the dedicated print
      // window / native printer can load remote images even if fetch was blocked).
      const html = buildQuoteHTML(beforeB64 || beforeUrl, afterB64 || afterUrl);

      // Web: print a clean dedicated window (use the browser's "Save as PDF").
      if (await printHtmlWeb(html, proposalWindow)) return;

      const { uri } = await Print.printToFileAsync({ html, base64: false });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: `Quote ${quoteNumber}`,
          UTI: "com.adobe.pdf",
        });
      } else {
        notice("PDF sharing is unavailable on this device. Use Print to choose an available output destination.", "PDF sharing unavailable");
      }
    } catch (e: any) {
      proposalWindow?.close();
      console.warn("PDF export failed:", e);
      notice(e?.message || "The proposal could not be exported. Please try again.", "Could not export PDF");
    } finally {
      outputBusyRef.current = false;
      setExporting(false);
    }
  };

  const handlePrint = async () => {
    if (outputBusyRef.current) return;
    outputBusyRef.current = true;
    setPrinting(true);
    let proposalWindow: Window | null = null;
    try {
      proposalWindow = openProposalWindow();
      const [beforeB64, afterB64] = await Promise.all([
        toBase64DataUri(beforeUrl),
        toBase64DataUri(afterUrl),
      ]);
      // Prefer embedded base64; fall back to the raw URL (the dedicated print
      // window / native printer can load remote images even if fetch was blocked).
      const html = buildQuoteHTML(beforeB64 || beforeUrl, afterB64 || afterUrl);
      if (await printHtmlWeb(html, proposalWindow)) return;
      await Print.printAsync({ html });
    } catch (e: any) {
      console.warn("Print failed:", e);
      proposalWindow?.close();
      notice(e?.message || "The proposal could not be printed. Please try again.", "Could not print proposal");
    } finally {
      outputBusyRef.current = false;
      setPrinting(false);
    }
  };

  // ─── Print all (from the session summary page) ───────────────────────────
  // The quote, then the house photo with the rep's final points on it, then
  // every extra photo, one to a page (user, 2026-10-15). The plain before
  // photo is left out on purpose: the pointed copy replaces it. The window
  // was opened by the summary page during its tap (utils/printWindow).
  const handlePrintAll = async (win: Window) => {
    if (outputBusyRef.current) return;
    outputBusyRef.current = true;
    setPrinting(true);
    try {
      const meta = (session?.draft_state?._meta ?? {}) as Record<string, string>;
      const extras = ((session?.extra_photos ?? []) as { url: string }[]).map((p) => p.url);
      const [afterB64, pointed, ...extraB64] = await Promise.all([
        toBase64DataUri(afterUrl),
        // The camera screen as the rep saw it (lines, keep objects, roofline).
        // Sessions plotted before that existed get the points drawn instead.
        session?.capture_image_url
          ? toBase64DataUri(session.capture_image_url)
          : photoWithPoints(beforeUrl, pointsFromCorners(meta.wall_corners)),
        ...extras.map((u) => toBase64DataUri(u)),
      ]);
      const page = (title: string, src: string) =>
        src
          ? `<div class="page-cont"></div><div class="xpage">
  <div class="label" style="margin-bottom:10px">${escapeHtml(title)}</div>
  <img src="${escapeHtml(src)}" style="width:100%;max-height:250mm;object-fit:contain;border-radius:6px;" />
</div>`
          : "";
      const pages =
        page("House photo with plotted points", pointed) +
        extras.map((u, i) => page(`Photo ${i + 1} of ${extras.length}`, extraB64[i] || u)).join("");
      // No plain before photo in this printout: the pointed copy stands in.
      const html = buildQuoteHTML("", afterB64 || afterUrl).replace("</body>", `${pages}
</body>`);
      await printHtmlWeb(html, win);
    } catch (e: any) {
      win.close();
      notice(e?.message || "The printout could not be prepared. Please try again.", "Could not print");
    } finally {
      outputBusyRef.current = false;
      setPrinting(false);
    }
  };

  // Claim a print window the summary page parked, once the price is ready.
  const ready = !loading && !pricingPending && !loadError && !pricingError;
  useEffect(() => {
    if (!ready) return;
    const w = takePendingPrint();
    if (w) void handlePrintAll(w);
  }, [ready]);

  if (loading || pricingPending) {
    return (
      <View style={styles.container}>
        <Column style={styles.loadingWrap}>
          <SkeletonBlock width="100%" height={84} radius={Radius.md} />
          <View style={styles.loadingRow}>
            <SkeletonBlock width="48%" height={64} radius={Radius.sm} />
            <SkeletonBlock width="48%" height={64} radius={Radius.sm} />
          </View>
          <SkeletonBlock width="100%" height={220} radius={Radius.md} />
          <SkeletonBlock width="100%" height={150} radius={Radius.md} />
          <Text style={styles.loadingText}>Preparing quote...</Text>
        </Column>
      </View>
    );
  }

  if (loadError || pricingError) {
    return (
      <View style={styles.container}>
        <Column style={styles.loadingWrap}>
          <Text style={styles.company} accessibilityRole="header">Quote unavailable</Text>
          <Text style={styles.loadingText} accessibilityRole="alert">
            {pricingError
              ? "Could not load pricing details. Check your connection and try again before sharing or printing this quote."
              : "Could not load this saved quote. Check your connection and try again."}
          </Text>
          <Button label="Retry" onPress={() => {
            if (pricingError) {
              setPricingResult(null);
              setPricingAttempt((attempt) => attempt + 1);
            } else setLoadAttempt((attempt) => attempt + 1);
          }} />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Column>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      >
        {/* THE SHEET (2026-10 redesign). The quote is the one screen the
            customer reads as a document, so it is drawn as one: a single page
            on the canvas with a cover band, rather than a column of blue
            boxes, grey boxes and pills floating on the grey. */}
        <View style={styles.sheet}>
        <View style={styles.header}>
          <View>
            <Text style={styles.company} allowFontScaling={false}>{Brand.company}</Text>
            <View style={styles.companyRule} />
            <Text style={styles.tagline}>Sunroom proposal</Text>
          </View>
          <View style={styles.metaRight}>
            <Text style={styles.quoteNumber}>{quoteNumber}</Text>
            <Text style={styles.metaDate}>{today}</Text>
          </View>
        </View>
        <View style={styles.sheetBody}>

        {/* Customer + Specs */}
        <View style={styles.twoCol}>
          <View style={styles.halfCol}>
            <Text style={styles.sectionLabel}>Prepared for</Text>
            <Text style={styles.customerName}>{customerName}</Text>
            {customerEmail ? (
              <Text style={styles.customerEmail}>{customerEmail}</Text>
            ) : null}
            {customerPhone ? (
              <Text style={styles.customerEmail}>{customerPhone}</Text>
            ) : null}
          </View>
          {(widthFt || depthFt || heightFt) && (
            <View style={styles.halfCol}>
              <Text style={styles.sectionLabel}>Project specs</Text>
              <View style={styles.specsGrid}>
                {widthFt ? (
                  <View style={styles.specItem}>
                    <Text style={styles.specLabel}>Front Width</Text>
                    <Text style={styles.specValue}>{widthFt}</Text>
                  </View>
                ) : null}
                {depthFt ? (
                  <View style={styles.specItem}>
                    <Text style={styles.specLabel}>Depth</Text>
                    <Text style={styles.specValue}>{depthFt}</Text>
                  </View>
                ) : null}
                {heightFt ? (
                  <View style={styles.specItem}>
                    <Text style={styles.specLabel}>Wall Height</Text>
                    <Text style={styles.specValue}>{heightFt}</Text>
                  </View>
                ) : null}
                {areaSqFt ? (
                  <View style={styles.specItem}>
                    <Text style={styles.specLabel}>Floor Area</Text>
                    <Text style={styles.specValue}>
                      {areaSqFt} sq ft
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          )}
        </View>

        <View style={styles.divider} />

        {/* Before / After */}
        {!!(beforeUrl || afterUrl) && (
          <>
            <Text style={styles.sectionHead}>Your design</Text>
            <View style={styles.photoRow}>
              {beforeUrl ? (
                <View style={styles.photoCard}>
                  <Text style={styles.photoLabel}>Before</Text>
                  {beforeErr ? (
                    <View style={[styles.photoImage, styles.photoFallback]}>
                      <Text style={styles.photoFallbackText}>
                        Photo unavailable
                      </Text>
                      <Button label="Retry photo" variant="ghost" size="sm"
                        onPress={() => setBeforeErr(false)} />
                    </View>
                  ) : (
                    <RatioImage
                      uri={beforeUrl}
                      accessibilityLabel="Original house photo"
                      style={styles.photoImage}
                      onError={() => setBeforeErr(true)}
                    />
                  )}
                </View>
              ) : null}
              {afterUrl ? (
                <View style={styles.photoCard}>
                  <Text style={[styles.photoLabel, styles.photoLabelAfter]}>
                    With your sunroom
                  </Text>
                  {afterErr ? (
                    <View style={[styles.photoImage, styles.photoFallback]}>
                      <Text style={styles.photoFallbackText}>
                        Render unavailable
                      </Text>
                      <Button label="Retry render" variant="ghost" size="sm"
                        onPress={() => setAfterErr(false)} />
                    </View>
                  ) : (
                    <RatioImage
                      uri={afterUrl}
                      accessibilityLabel="Proposed sunroom design, AI visualization"
                      style={styles.photoImage}
                      onError={() => setAfterErr(true)}
                    />
                  )}
                </View>
              ) : null}
            </View>
            <View style={styles.divider} />
          </>
        )}

        {/* Price breakdown */}
        <Text style={styles.sectionHead}>Investment summary</Text>
        <View style={styles.priceTable}>
          <View style={styles.priceTableHeader}>
            <Text style={[styles.priceHeaderText, { flex: 2 }]}>Item</Text>
            <Text style={[styles.priceHeaderText, { flex: 1 }]}>Details</Text>
            <Text
              style={[
                styles.priceHeaderText,
                { minWidth: 80, textAlign: "right" },
              ]}
            >
              Amount
            </Text>
          </View>

          {breakdown.length > 0 ? (
            breakdown.map((item, i) => (
              <View key={i} style={styles.priceRow}>
                <Text style={[styles.priceRowName, { flex: 2 }]}>
                  {item.name}
                </Text>
                <Text style={[styles.priceRowDetail, { flex: 1 }]}>
                  {item.detail}
                </Text>
                <Text
                  style={[
                    styles.priceRowValue,
                    { minWidth: 80, textAlign: "right" },
                  ]}
                >
                  <Money hideKey="lines" text={`$${item.amount.toLocaleString()}`} />
                </Text>
              </View>
            ))
          ) : (
            <View style={styles.priceRow}>
              <Text style={[styles.priceRowName, { flex: 2 }]}>
                Sunroom Installation
              </Text>
              <Text style={[styles.priceRowDetail, { flex: 1 }]}>
                Materials, labor & installation
              </Text>
              <Text
                style={[
                  styles.priceRowValue,
                  { minWidth: 80, textAlign: "right" },
                ]}
              >
                <Money hideKey="total" text={totalFormatted} />
              </Text>
            </View>
          )}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Estimated Total Investment</Text>
            <Money hideKey="total" style={styles.totalValue} text={totalFormatted} />
          </View>
        </View>
        {/* ─── end "Quote Summary" — everything above mirrors PDF page 1 ─── */}

        {/* "Your Investment & Financing" — mirrors the PDF's page 2, which
            reuses this same header band with a different tagline as its page
            title (see buildQuoteHTML below, ".page2" / "Your Investment &
            Financing"). On-screen this is one continuous scroll rather than an
            actual page break, but the same visual break marks where the
            content, order, and figures below match PDF page 2 one-for-one —
            those stay hand-synced with the PDF template until the two are
            unified into one source of truth (tracked, not started here). */}
        <View style={styles.chapter}>
          <Text style={styles.chapterTitle}>Your investment and financing</Text>
        </View>

        {/* ─── Factory Direct Promotion ─── */}
        {sessionId && inputSaveStatus !== "idle" ? (
          <View style={styles.shareRow}>
            <Text style={styles.shareText} accessibilityLiveRegion="polite">
              {inputSaveStatus === "saving" ? "Saving discounts and deposit…"
                : inputSaveStatus === "saved" ? "Discounts and deposit saved"
                : "Discounts and deposit could not be saved. Keep this quote open and retry."}
            </Text>
            {inputSaveStatus === "error" ? (
              <Button label="Retry save" variant="ghost" size="sm"
                onPress={() => setInputSaveAttempt((attempt) => attempt + 1)} />
            ) : null}
          </View>
        ) : null}
        <Text style={styles.sectionHead}>{Brand.promoName}</Text>
        <View style={styles.promoRow}>
          <View style={styles.pctFieldWrap}>
            <TextInput
              style={styles.pctInput}
              value={fdPctStr}
              accessibilityLabel={`${Brand.promoName} discount percentage`}
              accessibilityHint="Percentage deducted from the original MSRP."
              inputMode="decimal"
              onChangeText={setFdPctStr}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.text.tertiary}
            />
            <Text style={styles.pctSign}>% off MSRP</Text>
          </View>
          <View style={styles.savingsPill}>
            <Text style={styles.savingsPillLabel}>Discount</Text>
            <Money style={styles.savingsPillValue} text={`−${money(fdSavings)}`} />
          </View>
        </View>
        <View style={styles.investRow}>
          <Text style={styles.investLabel}>{Brand.investName}</Text>
          <Money
            hideKey="total"
            style={styles.investValue}
            text={money(factoryDirectInvestment)}
          />
        </View>
        <Text style={styles.finBasis}>
          Monthly options based on your {Brand.investName}
        </Text>
        {renderFinanceCards(factoryDirectInvestment)}

        {/* ─── YES! Program ─── */}
        <View style={styles.divider} />
        <Text style={styles.yesLabel}>{Brand.financeName}</Text>
        <View style={styles.promoRow}>
          <View style={styles.pctFieldWrap}>
            <TextInput
              style={styles.pctInput}
              value={yesPctStr}
              accessibilityLabel={`${Brand.financeName} discount percentage`}
              accessibilityHint="Additional percentage deducted from the original MSRP."
              inputMode="decimal"
              onChangeText={setYesPctStr}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.text.tertiary}
            />
            <Text style={styles.pctSign}>% off MSRP</Text>
          </View>
          <View style={styles.savingsPill}>
            <Text style={styles.savingsPillLabel}>Discount</Text>
            <Money style={styles.savingsPillValue} text={`−${money(yesSavings)}`} />
          </View>
        </View>
        <View style={[styles.investRow, styles.investRowStrong]}>
          <Text style={styles.investLabelStrong}>Total investment</Text>
          <Money hideKey="total" style={styles.investValueStrong} text={money(totalInvestment)} />
        </View>
        <View style={styles.promoRow}>
          <Text style={styles.depositLabel}>Deposit (optional)</Text>
          <View style={styles.moneyField}>
            <Text style={styles.moneySign}>$</Text>
            <TextInput
              style={styles.moneyInput}
              value={depositStr}
              accessibilityLabel="Optional deposit in dollars"
              accessibilityHint="Reduces the amount financed after discounts."
              inputMode="decimal"
              onChangeText={setDepositStr}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.text.tertiary}
            />
          </View>
        </View>
        {deposit > 0 ? (
          <View style={styles.investRow}>
            <Text style={styles.investLabel}>
              Amount financed (after deposit)
            </Text>
            <Money hideKey="total" style={styles.investValue} text={money(amountFinanced)} />
          </View>
        ) : null}
        <Text style={styles.finBasis}>
          Monthly options based on your Total Investment
          {deposit > 0 ? " (after deposit)" : ""}
        </Text>
        {renderFinanceCards(amountFinanced)}
        <Text style={styles.finNote}>
          Estimated monthly payments are subject to credit approval. Financing
          provided by a third party; actual payment may vary.
        </Text>

        {/* Notes */}
        {notes ? (
          <>
            <View style={styles.divider} />
            <Text style={styles.sectionHead}>Notes and requirements</Text>
            <View style={styles.notesBox}>
              <Text style={styles.notesText}>{notes}</Text>
            </View>
          </>
        ) : null}


        {/* Validity */}
        <View style={styles.validityBadge}>
          <Text style={styles.validityText}>Valid for 30 days from {today}</Text>
        </View>
        <Text style={styles.disclaimer}>
          This proposal is an estimate based on the selected configuration and
          is subject to site inspection. Final pricing may vary based on
          structural requirements, permits, and site conditions.
        </Text>
        </View>
        </View>

        <View style={{ height: 48 }} />
      </ScrollView>

      {/* Footer. ONE row where it fits (2026-10 redesign): the way back on
          the left, the things the rep leaves behind on the right with the
          proposal PDF as the primary. It was two rows of equal-weight
          buttons, six boxes the same size. */}
      <StickyFooter innerStyle={styles.footerColumn}>
        {/* On a phone the two groups dissolve into one wrapping row, so six
            buttons sit in two tidy lines instead of four running off the
            right edge (user, 2026-10-15). */}
        <View style={[styles.footerRow, phone && styles.footerRowPhone]}>
          <View style={[styles.footerGroup, phone && styles.footerGroupPhone]}>
            <Button
              size={phone ? "sm" : undefined}
              label="Design"
              icon="arrow-left"
              variant="ghost"
              onPress={() => router.back()}
            />
            <Button
              size={phone ? "sm" : undefined}
              label="New"
              icon="plus"
              variant="ghost"
              onPress={() =>
                confirmLeave(
                  "Start a new design? This design is saved in your sessions, so you can reopen it from the home screen anytime.",
                  goHome,
                  { title: "Start a new design?", confirmText: "New Design" },
                )
              }
            />
          </View>
          <View style={[styles.footerGroup, styles.footerGroupEnd, phone && styles.footerGroupPhone]}>
            {/* Needs the render. Native mails it (services/thankYouIO). */}
            {afterUrl && beforeUrl ? (
              <Button
              size={phone ? "sm" : undefined}
                label="Thank you"
                icon="heart"
                variant="secondary"
                onPress={handleThankYou}
                loading={thanking}
              />
            ) : null}
            <Button size={phone ? "sm" : undefined} label="Print" icon="printer" variant="secondary" onPress={handlePrint} loading={printing} disabled={exporting} />
            {/* Champion's own form, filled from this design. Beside Export PDF
                because they are the two things the rep leaves behind, and one is
                the proposal while the other is the contract. */}
            {/* Not in demo mode: it is Champion's own form, name and all. */}
            {!IS_DEMO && (
              <Button
              size={phone ? "sm" : undefined}
                label={narrow ? "Contract" : "Export contract"}
                icon="file-text"
                variant="secondary"
                onPress={handleExportContract}
                loading={exportingContract}
                disabled={printing || exporting}
              />
            )}
            <Button
              size={phone ? "sm" : undefined}
              label={narrow ? "PDF" : "Export PDF"}
              icon="download"
              onPress={handleExportPDF}
              loading={exporting}
              disabled={printing || exportingContract}
            />
          </View>
        </View>
      </StickyFooter>

      {/* The rep's last word on every mark, before any of it is drawn. */}
      <ContractReview
        visible={contractOpen}
        fill={contractFill}
        layout={contractLayout}
        layoutScale={contractLayoutScale}
        sessionId={sessionId}
        busy={exportingContract}
        onClose={() => setContractOpen(false)}
        onExport={handleContractConfirmed}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // This screen used to run on a second, warm-beige palette (cream surfaces,
  // taupe rules, stone text) that existed nowhere else in the app. It is the
  // one screen a customer actually reads, sitting directly under a CHAMPION
  // wordmark, so it runs on the Champion tokens like everything else.
  //
  // 2026-10 redesign: drawn as a DOCUMENT. One white sheet with a dark cover
  // band, sentence-case section heads instead of tracked capitals over every
  // block, the total investment as the single dark hero, and plain rows where
  // there were tinted boxes and pills.
  container: { flex: 1, backgroundColor: Colors.background },
  loadingWrap: { padding: Space.xl, gap: Space.lg },
  loadingRow: { flexDirection: "row", justifyContent: "space-between" },
  loadingText: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    textAlign: "center",
    marginTop: Space.sm,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingVertical: Space.xl,
    paddingHorizontal: Space.lg,
    width: "100%",
    maxWidth: 940,
    alignSelf: "center",
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    overflow: "hidden",
    shadowColor: "#0B1A30",
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  sheetBody: { padding: Space.xl, paddingTop: Space.xl },

  header: {
    flexDirection: "row",
    // The number and date drop under the wordmark when the sheet is narrow
    // (iPad split screen, a small phone) rather than running off the edge.
    flexWrap: "wrap",
    rowGap: Space.sm,
    justifyContent: "space-between",
    alignItems: "flex-end",
    backgroundColor: Colors.chrome,
    paddingHorizontal: Space.xl,
    paddingTop: Space.xxl,
    paddingBottom: Space.xl,
    // Blue band over a red rule: how Champion's own printed quotes open.
    borderBottomWidth: 4,
    borderBottomColor: Colors.accent,
  },
  company: {
    fontSize: FontSize.display,
    fontWeight: "800",
    fontStyle: "italic",
    color: Colors.white,
    letterSpacing: 2,
  },
  // The slanted rule under the wordmark, the same one the app bar carries.
  companyRule: {
    width: 44,
    height: 4,
    marginTop: 4,
    backgroundColor: Colors.accent,
    transform: [{ skewX: "-20deg" }],
  },
  tagline: {
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: "rgba(255,255,255,0.8)",
    marginTop: Space.md,
  },
  metaRight: { alignItems: "flex-end", gap: 2, marginLeft: "auto" },
  quoteNumber: {
    ...Numeric,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.white,
    letterSpacing: 0.4,
  },
  metaDate: {
    ...Numeric,
    fontSize: FontSize.small,
    color: "rgba(255,255,255,0.75)",
  },

  twoCol: { flexDirection: "row", flexWrap: "wrap", gap: Space.xl, marginBottom: Space.sm },
  halfCol: { flex: 1, minWidth: 240, gap: 6 },

  // The second half of the document starts here; on paper it is page 2.
  chapter: {
    marginTop: Space.xxl,
    marginBottom: Space.lg,
    paddingTop: Space.xl,
    borderTopWidth: 2,
    borderTopColor: Colors.primary,
  },
  chapterTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.primary,
    letterSpacing: -0.3,
  },

  financeGrid: { flexDirection: "row", flexWrap: "wrap", gap: Space.md, marginTop: Space.xs },
  financeCard: {
    flex: 1,
    minWidth: 200,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    padding: Space.lg,
    backgroundColor: Colors.surface,
    gap: Space.xs,
  },
  finTerm: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  finAmt: {
    ...Numeric,
    fontSize: FontSize.largeTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.5,
    marginTop: Space.xs,
    marginBottom: Space.xs,
  },
  finAmtUnit: {
    fontSize: FontSize.small,
    fontWeight: "500",
    color: Colors.text.secondary,
    letterSpacing: 0,
  },
  finHeadline: {
    fontSize: FontSize.small,
    fontWeight: "500",
    color: Colors.text.primary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  finFeatRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  finFeat: {
    flexShrink: 1,
    fontSize: FontSize.small,
    color: Colors.text.secondary,
  },
  finNote: {
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.tiny, LineHeight.body),
    marginTop: Space.md,
  },
  finBasis: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    fontWeight: "500",
    marginTop: Space.xl,
    marginBottom: Space.md,
  },

  // Discount inputs and tiered totals: a % field on the left, the saving it
  // makes on the right, in plain green type rather than a green pill.
  promoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.md,
    marginTop: Space.md,
  },
  pctFieldWrap: { flexDirection: "row", alignItems: "center", gap: Space.md },
  pctInput: {
    ...Numeric,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surface,
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    width: 104,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    textAlign: "center",
  },
  pctSign: {
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: Colors.text.secondary,
  },
  savingsPill: {
    alignItems: "flex-end",
    minWidth: 140,
  },
  savingsPillLabel: {
    fontSize: FontSize.small,
    fontWeight: "500",
    color: Colors.text.secondary,
  },
  savingsPillValue: {
    ...Numeric,
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.status.complete,
    marginTop: 1,
  },
  // Tier totals (Factory Direct Investment, Amount Financed): a ruled row.
  investRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: Space.md,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
    paddingTop: Space.lg,
    marginTop: Space.lg,
  },
  investLabel: {
    flexShrink: 1,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  investValue: {
    ...Numeric,
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  // TOTAL INVESTMENT: the hero of the screen, and the number the whole
  // appointment is aimed at. The only dark block in the body, so it reads as
  // the answer the cover band was the question to.
  investRowStrong: {
    backgroundColor: Colors.chrome,
    borderTopWidth: 0,
    borderRadius: Radius.md,
    paddingHorizontal: Space.xl,
    paddingVertical: Space.xl,
    marginTop: Space.xl,
    marginBottom: Space.lg,
  },
  investLabelStrong: {
    fontSize: FontSize.label,
    fontWeight: "600",
    color: "rgba(255,255,255,0.85)",
  },
  investValueStrong: {
    ...Numeric,
    fontSize: FontSize.display,
    fontWeight: "700",
    color: Colors.white,
    letterSpacing: -1,
  },
  // The same-day close is what the customer reads to decide whether to buy
  // today, so its name is set in Champion red and large enough to outrank the
  // sections around it.
  yesLabel: {
    fontSize: FontSize.heading,
    fontWeight: "800",
    fontStyle: "italic",
    letterSpacing: 0.3,
    color: Colors.accent,
    marginBottom: Space.xs,
  },
  depositLabel: {
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: Colors.text.secondary,
  },
  moneyField: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minWidth: 152,
  },
  moneySign: {
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  moneyInput: {
    ...Numeric,
    flex: 1,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
    paddingVertical: Space.xs,
    textAlign: "right",
  },
  // Small labels over a fact (Prepared for, Project specs).
  sectionLabel: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.tertiary,
    marginBottom: 2,
  },
  // Headings over a block of the document, in the brand's blue: the colour the
  // customer associates with the company, carried down from the cover.
  sectionHead: {
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.primary,
    letterSpacing: -0.2,
    marginBottom: Space.md,
  },
  customerName: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  customerEmail: { fontSize: FontSize.body, color: Colors.text.secondary },
  specsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Space.md },
  specItem: { minWidth: "45%", gap: 1 },
  specLabel: {
    fontSize: FontSize.caption,
    color: Colors.text.tertiary,
  },
  specValue: {
    ...Numeric,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.text.primary,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    marginVertical: Space.xl,
  },

  photoRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.lg,
    marginBottom: Space.xs,
    width: "100%",
    alignSelf: "center",
  },
  photoCard: { flex: 1, minWidth: 260, gap: 6 },
  photoLabel: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  // Sized to the photo's own ratio (RatioImage), so neither picture is
  // letterboxed in a grey band. The fallback box keeps a ratio of its own.
  photoImage: {
    width: "100%",
    aspectRatio: 4 / 3,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceAlt,
  },
  // Ink, not red: red on this sheet is the brand mark and nothing else.
  photoLabelAfter: { color: Colors.text.primary },
  photoFallback: {
    backgroundColor: Colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  photoFallbackText: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    fontWeight: "600",
  },

  priceTable: {
    borderTopWidth: 2,
    borderTopColor: Colors.primary,
  },
  priceTableHeader: {
    flexDirection: "row",
    paddingHorizontal: Space.xs,
    paddingVertical: Space.sm,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  priceHeaderText: {
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.text.tertiary,
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Space.md,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  // Item leads in semibold; detail and amount sit at normal weight, so the eye
  // scans down the item column and the numbers read as plain figures.
  priceRowName: {
    fontSize: FontSize.body,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  priceRowDetail: {
    fontSize: FontSize.small,
    fontWeight: "400",
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  priceRowValue: {
    ...Numeric,
    fontSize: FontSize.body,
    fontWeight: "500",
    color: Colors.text.primary,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: Space.md,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.lg,
  },
  totalLabel: {
    fontSize: FontSize.label,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  totalValue: {
    ...Numeric,
    fontSize: FontSize.sectionTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.5,
  },

  shareRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    marginTop: Space.lg,
    flexWrap: "wrap",
  },
  shareText: { fontSize: FontSize.small, color: Colors.text.secondary, flexShrink: 1 },
  notesBox: {
    backgroundColor: Colors.surfaceAlt,
    borderRadius: Radius.sm,
    padding: Space.lg,
  },
  notesText: {
    fontSize: FontSize.body,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.body, LineHeight.relaxed),
  },

  validityBadge: {
    alignSelf: "center",
    marginTop: Space.xxl,
    marginBottom: Space.sm,
  },
  validityText: {
    fontSize: FontSize.small,
    color: Colors.text.primary,
    fontWeight: "600",
  },
  disclaimer: {
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    textAlign: "center",
    maxWidth: 560,
    alignSelf: "center",
    lineHeight: leading(FontSize.tiny, LineHeight.body),
  },

  // Wraps only when one row does not fit: the leave-behinds take a line of
  // their own under Design / New, and wrap again inside it if they must. At
  // "nowrap" Export PDF ran off an iPad mini at the largest standard text
  // (simulator, 2026-12-14). The group does not shrink: shrinking, it stayed
  // beside Design / New and left PDF alone on a second line.
  footerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.sm,
  },
  // As wide as the sheet above it (scrollContent's 940 less its padding),
  // not the app's usual 820: the footer lines up with the sheet, and on a
  // 13-inch iPad the six buttons keep to one row. At 820 they missed it by a
  // few points on the device and broke onto two (simulator, 2026-12-14).
  footerColumn: { maxWidth: 940 - 2 * Space.lg },
  footerGroup: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  footerGroupEnd: { justifyContent: "flex-end", flexGrow: 1, flexShrink: 0, maxWidth: "100%" },
  footerRowPhone: { justifyContent: "center", flexWrap: "wrap" },
  footerGroupPhone: { display: "contents" } as any,
});
