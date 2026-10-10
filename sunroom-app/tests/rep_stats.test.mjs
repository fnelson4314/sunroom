// Runnable check for the admin dashboard's aggregation. Mirrors repStats() in
// app/admin.tsx — if you change a rule there, change it here.
//   node tests/rep_stats.test.mjs
import assert from "node:assert";

const repStats = (rows) => {
  const by = new Map();
  for (const r of rows) {
    const id = r.salesperson_id || "unassigned";
    const stat = by.get(id) ?? {
      id,
      sessions: 0,
      quotedValue: 0,
      won: 0,
      lost: 0,
      wonValue: 0,
      winRate: null,
    };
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
    stat.winRate = decided > 0 ? stat.won / decided : null;
  }
  return [...by.values()].sort(
    (a, b) => b.wonValue - a.wonValue || b.sessions - a.sessions,
  );
};

const rows = [
  { salesperson_id: "a", total_price: 10000, deal_status: "won" },
  { salesperson_id: "a", total_price: 20000, deal_status: "lost" },
  { salesperson_id: "a", total_price: 30000, deal_status: null },
  { salesperson_id: "b", total_price: 50000, deal_status: "won" },
  { salesperson_id: null, total_price: null, deal_status: "quoted" },
];
const [first, second, third] = repStats(rows);

// Ranked by money won, so the leaderboard is a leaderboard.
assert.strictEqual(first.id, "b", "highest won value ranks first");
assert.strictEqual(second.id, "a");

// An UNDECIDED deal is not a loss. A rep with open quotes and no answers has no
// win rate at all — 0% would read as a pile of losses.
assert.strictEqual(first.winRate, 1, "1 won, 0 lost");
assert.strictEqual(second.winRate, 0.5, "1 won of 2 decided");
assert.strictEqual(third.winRate, null, "nothing decided yet");
assert.strictEqual(third.id, "unassigned", "a null owner is still counted");

// Quoted value counts EVERY design; won value counts only the won ones. The
// undecided $30k must not leak into either win figure.
assert.strictEqual(second.quotedValue, 60000);
assert.strictEqual(second.wonValue, 10000);
assert.strictEqual(second.sessions, 3);

// A missing price is zero, never NaN — one bad row would otherwise wipe out the
// whole column it lands in.
assert.strictEqual(third.quotedValue, 0);
assert.ok(!Number.isNaN(third.quotedValue));

// Every row lands somewhere: the counts have to add up to the input.
assert.strictEqual(
  repStats(rows).reduce((n, s) => n + s.sessions, 0),
  rows.length,
);

console.log("rep stats: ranked by won value, undecided deals are not losses");
