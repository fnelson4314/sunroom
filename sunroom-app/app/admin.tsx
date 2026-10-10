import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { getAllSessions, getRepEmails } from "@/services/api";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

type Row = {
  salesperson_id?: string | null;
  total_price?: number | null;
  deal_status?: string | null;
};

export type RepStat = {
  id: string;
  sessions: number;
  quotedValue: number;
  won: number;
  lost: number;
  wonValue: number;
  /** null when nothing has been decided yet — 0% would be a lie. */
  winRate: number | null;
};

/**
 * Aggregate the session list into one row per rep.
 *
 * Pure, and computed on the CLIENT from `/sessions/all`, which the admin toggle
 * already fetches — a stats endpoint would be a second implementation of "what
 * counts as a win" living a service away from the badge that displays it.
 *
 * Mirrored by `node tests/rep_stats.test.mjs`; change one, change the other.
 */
export function repStats(rows: Row[]): RepStat[] {
  const by = new Map<string, RepStat>();
  for (const r of rows) {
    const id = r.salesperson_id || "unassigned";
    const stat =
      by.get(id) ??
      ({
        id,
        sessions: 0,
        quotedValue: 0,
        won: 0,
        lost: 0,
        wonValue: 0,
        winRate: null,
      } as RepStat);
    const price = Number(r.total_price) || 0;
    stat.sessions += 1;
    stat.quotedValue += price;
    if (r.deal_status === "won") {
      stat.won += 1;
      stat.wonValue += price;
    } else if (r.deal_status === "lost") {
      stat.lost += 1;
    }
    by.set(id, stat);
  }
  for (const stat of by.values()) {
    const decided = stat.won + stat.lost;
    // Undecided deals are not losses. A rep with 10 open quotes and no answers
    // yet has no win rate, and showing 0% would read as ten losses.
    stat.winRate = decided > 0 ? stat.won / decided : null;
  }
  return [...by.values()].sort(
    (a, b) => b.wonValue - a.wonValue || b.sessions - a.sessions,
  );
}

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** Sessions per rep, average quote, win rate. Admin only. */
export default function AdminScreen() {
  const { isAdmin } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  const [stats, setStats] = useState<RepStat[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const rows = await getAllSessions();
      setStats(repStats(Array.isArray(rows) ? rows : []));
      // Names are a nicety, not the feature — a failure here still leaves a
      // usable scoreboard keyed by a short id.
      getRepEmails()
        .then(setEmails)
        .catch(() => {});
    } catch (e) {
      setError("Could not load sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!isAdmin) {
    return (
      <View style={styles.centered}>
        <Icon name="lock" size="xl" color={Colors.text.tertiary} />
        <Text style={styles.errorText}>This page is for admins.</Text>
        <Button
          label="Go back"
          icon="arrow-left"
          variant="secondary"
          onPress={() => router.back()}
        />
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.container}>
        <Column>
          <SkeletonList />
        </Column>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.centered}>
        <Icon name="wifi-off" size="xl" color={Colors.status.failed} />
        <Text style={styles.errorText}>{error}</Text>
        <Button label="Try again" icon="refresh-cw" onPress={load} />
      </View>
    );
  }

  const all = stats.reduce(
    (acc, s) => ({
      sessions: acc.sessions + s.sessions,
      quotedValue: acc.quotedValue + s.quotedValue,
      won: acc.won + s.won,
      lost: acc.lost + s.lost,
      wonValue: acc.wonValue + s.wonValue,
    }),
    { sessions: 0, quotedValue: 0, won: 0, lost: 0, wonValue: 0 },
  );
  const decided = all.won + all.lost;

  const nameOf = (id: string) =>
    id === "unassigned"
      ? "Unassigned"
      : emails[id] || `Rep ${id.slice(0, 8).toUpperCase()}`;

  // 2026-10 redesign: a REPORT, not a stack of cards. The team's totals are
  // one strip of four figures, and the reps are rows of one table ranked by
  // what they have won, so "who is closing" reads down a single column instead
  // of across a card per person with a bordered box around every number.
  const ranked = [...stats].sort((a, b) => b.wonValue - a.wonValue || b.sessions - a.sessions);
  const rate = (won: number, lost: number) =>
    won + lost > 0 ? `${Math.round((won / (won + lost)) * 100)}%` : "-";

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Column style={styles.column}>
          <View>
            <Text style={styles.pageTitle}>Team</Text>
            <Text style={styles.pageSub}>Every rep's designs, quotes and closed deals</Text>
          </View>

          <View style={styles.strip}>
            <Figure value={String(all.sessions)} label="Designs" rule={wide} />
            <Figure value={money(all.quotedValue)} label="Quoted" rule={wide} />
            <Figure value={money(all.wonValue)} label="Won" rule={wide} />
            <Figure value={rate(all.won, all.lost)} label="Win rate" />
          </View>
          {decided === 0 ? (
            <Text style={styles.hint}>
              Win rate appears once designs are marked Won or Lost on the
              session screen.
            </Text>
          ) : null}

          {ranked.length > 0 ? (
            <View style={styles.table}>
              {wide ? (
                <View style={[styles.row, styles.headRow]}>
                  <Text style={[styles.head, styles.cName]}>Rep</Text>
                  <Text style={[styles.head, styles.cNum]}>Designs</Text>
                  <Text style={[styles.head, styles.cNum]}>Avg quote</Text>
                  <Text style={[styles.head, styles.cNum]}>Won</Text>
                  <Text style={[styles.head, styles.cNum]}>Win rate</Text>
                </View>
              ) : null}
              {ranked.map((s) =>
                wide ? (
                  <View key={s.id} style={styles.row}>
                    <Text style={[styles.repName, styles.cName]} numberOfLines={1}>
                      {nameOf(s.id)}
                    </Text>
                    <Text style={[styles.cell, styles.cNum]}>{s.sessions}</Text>
                    <Text style={[styles.cell, styles.cNum]}>
                      {money(s.sessions ? s.quotedValue / s.sessions : 0)}
                    </Text>
                    <Text style={[styles.cell, styles.cellStrong, styles.cNum]}>{money(s.wonValue)}</Text>
                    <Text style={[styles.cell, styles.cNum]}>
                      {rate(s.won, s.lost)}
                      <Text style={styles.cellSub}>{`  ${s.won}/${s.won + s.lost}`}</Text>
                    </Text>
                  </View>
                ) : (
                  <View key={s.id} style={styles.rowStacked}>
                    <Text style={styles.repName} numberOfLines={1}>
                      {nameOf(s.id)}
                    </Text>
                    <View style={styles.miniFigures}>
                      <Mini value={String(s.sessions)} label="Designs" />
                      <Mini value={money(s.sessions ? s.quotedValue / s.sessions : 0)} label="Avg quote" />
                      <Mini value={money(s.wonValue)} label="Won" />
                      <Mini value={rate(s.won, s.lost)} label={`Win rate ${s.won}/${s.won + s.lost}`} />
                    </View>
                  </View>
                ),
              )}
            </View>
          ) : (
            <Text style={styles.hint}>No sessions yet.</Text>
          )}
        </Column>
      </ScrollView>
    </View>
  );
}

function Figure({ value, label, rule }: { value: string; label: string; rule?: boolean }) {
  return (
    <View style={[styles.figure, rule && styles.figureRule]}>
      <Text style={styles.figureValue}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

function Mini({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.mini}>
      <Text style={styles.miniValue}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: { padding: Space.lg, paddingTop: Space.xl, gap: Space.md },
  column: { gap: Space.lg },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: Space.xl,
    gap: Space.md,
  },
  errorText: { fontSize: FontSize.callout, color: Colors.text.secondary },
  pageTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  pageSub: { fontSize: FontSize.small, color: Colors.text.secondary, marginTop: 2 },
  strip: {
    flexDirection: "row",
    flexWrap: "wrap",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    paddingVertical: Space.lg,
  },
  figure: { flexGrow: 1, minWidth: 140, flexBasis: 140, paddingHorizontal: Space.lg, paddingVertical: Space.xs, gap: 2 },
  figureRule: { borderRightWidth: Hairline.base, borderRightColor: Colors.border },
  figureValue: {
    ...Numeric,
    fontSize: FontSize.sectionTitle,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.4,
  },
  figureLabel: { fontSize: FontSize.small, color: Colors.text.tertiary },
  table: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headRow: { backgroundColor: Colors.surfaceAlt, paddingVertical: Space.sm },
  head: { fontSize: FontSize.caption, fontWeight: "600", color: Colors.text.tertiary },
  cName: { flex: 2 },
  cNum: { flex: 1, textAlign: "right" },
  repName: {
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  cell: { ...Numeric, fontSize: FontSize.callout, color: Colors.text.primary },
  cellStrong: { fontWeight: "600" },
  cellSub: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  rowStacked: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    gap: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  miniFigures: { flexDirection: "row", flexWrap: "wrap", rowGap: Space.sm },
  mini: { width: "50%", gap: 1 },
  miniValue: { ...Numeric, fontSize: FontSize.label, fontWeight: "600", color: Colors.text.primary },
  hint: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
  },
});
