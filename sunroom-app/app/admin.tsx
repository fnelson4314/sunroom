import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric, Overline } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { getAllSessions, getRepEmails } from "@/services/api";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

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

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Column style={styles.column}>
          <Card>
            <Text style={styles.label}>ALL REPS</Text>
            <View style={styles.tiles}>
              <Tile value={String(all.sessions)} label="Designs" />
              <Tile value={money(all.quotedValue)} label="Quoted" />
              <Tile value={money(all.wonValue)} label="Won" />
              <Tile
                value={decided > 0 ? `${Math.round((all.won / decided) * 100)}%` : "-"}
                label="Win rate"
              />
            </View>
            {decided === 0 ? (
              <Text style={styles.hint}>
                Win rate appears once designs are marked Won or Lost on the
                session screen.
              </Text>
            ) : null}
          </Card>

          {stats.map((s) => (
            <Card key={s.id}>
              <Text style={styles.repName} numberOfLines={1}>
                {nameOf(s.id)}
              </Text>
              <View style={styles.tiles}>
                <Tile value={String(s.sessions)} label="Designs" />
                <Tile
                  value={money(s.sessions ? s.quotedValue / s.sessions : 0)}
                  label="Avg quote"
                />
                <Tile value={money(s.wonValue)} label="Won" />
                <Tile
                  value={
                    s.winRate === null ? "-" : `${Math.round(s.winRate * 100)}%`
                  }
                  label={`Win rate (${s.won}/${s.won + s.lost})`}
                />
              </View>
            </Card>
          ))}

          {stats.length === 0 ? (
            <Text style={styles.hint}>No sessions yet.</Text>
          ) : null}
        </Column>
      </ScrollView>
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: { padding: Space.lg, gap: Space.md },
  column: { gap: Space.md },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: Space.xl,
    gap: Space.md,
  },
  errorText: { fontSize: FontSize.callout, color: Colors.text.secondary },
  label: { ...Overline, color: Colors.text.tertiary },
  repName: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Space.md,
    marginTop: Space.sm,
  },
  tile: {
    minWidth: 96,
    flexGrow: 1,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
  },
  tileValue: { ...Numeric, fontSize: FontSize.subhead, fontWeight: "700", color: Colors.text.primary },
  tileLabel: { fontSize: FontSize.tiny, color: Colors.text.tertiary },
  hint: {
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    marginTop: Space.sm,
  },
});
