// Deterministic local harness for the BotArena bidding duel.
// Orders come from a seeded PRNG (fixed algorithm, no clock, no ambient
// randomness), every duel is played twice with the seats swapped, and the
// whole run is reproducible byte for byte: `node simulate.mjs` twice prints
// identical output.
import { decideBid, COST_PER_UNIT, START_CAPACITY, ORDERS_PER_DUEL } from "./strategy.mjs";

// mulberry32: tiny deterministic PRNG, seeded per duel.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeOrders(seed) {
  const next = rng(seed);
  return Array.from({ length: ORDERS_PER_DUEL }, () => ({
    size: 1 + Math.floor(next() * 5), // 1..5
    ceiling: 8 + Math.floor(next() * 21), // 8..28
  }));
}

function valid(bid, order, capacityLeft) {
  return (
    Number.isInteger(bid) &&
    bid > COST_PER_UNIT * order.size &&
    bid <= order.ceiling &&
    capacityLeft >= order.size
  );
}

// Play one leg. seatPriorityBot is "A" or "B": that bot wins tied bids.
// Each bot sees the revealed history of both bids (sealed per order, open
// afterwards), from its own point of view.
export function playLeg(orders, botA, botB, seatPriorityBot) {
  const state = {
    A: { capacity: START_CAPACITY, profit: 0, won: 0 },
    B: { capacity: START_CAPACITY, profit: 0, won: 0 },
  };
  const log = [];
  orders.forEach((order, i) => {
    const view = (me, them) => ({
      order,
      capacityLeft: state[me].capacity,
      opponentCapacityLeft: state[them].capacity,
      ordersLeft: orders.length - i,
      seatPriority: seatPriorityBot === me,
      history: log.map((h) => ({
        size: h.size,
        ceiling: h.ceiling,
        myBid: me === "A" ? h.bidA : h.bidB,
        opponentBid: me === "A" ? h.bidB : h.bidA,
      })),
    });
    const bidA = botA(view("A", "B"));
    const bidB = botB(view("B", "A"));
    const okA = valid(bidA, order, state.A.capacity);
    const okB = valid(bidB, order, state.B.capacity);
    let winner = null;
    if (okA && okB) winner = bidA < bidB ? "A" : bidB < bidA ? "B" : seatPriorityBot;
    else if (okA) winner = "A";
    else if (okB) winner = "B";
    if (winner) {
      const bid = winner === "A" ? bidA : bidB;
      state[winner].capacity -= order.size;
      state[winner].profit += bid - COST_PER_UNIT * order.size;
      state[winner].won += 1;
    }
    log.push({ ...order, bidA: okA ? bidA : null, bidB: okB ? bidB : null, winner });
  });
  return { state, log };
}

// A full duel: same orders twice, seats (and tie priority) swapped.
export function playDuel(seed, botA, botB) {
  const orders = makeOrders(seed);
  const leg1 = playLeg(orders, botA, botB, "A");
  const leg2 = playLeg(orders, botA, botB, "B");
  const profitA = leg1.state.A.profit + leg2.state.A.profit;
  const profitB = leg1.state.B.profit + leg2.state.B.profit;
  return { profitA, profitB, leg1, leg2 };
}

// --- reference-style baselines, written for this harness ------------------
// Each returns a bid function; all are deterministic.
const pass = (s) =>
  s.capacityLeft >= s.order.size && s.order.ceiling > COST_PER_UNIT * s.order.size;

export const baselines = {
  // Bids one point above cost whenever a valid bid exists.
  costPlusOne: (s) => (pass(s) ? COST_PER_UNIT * s.order.size + 1 : null),
  // Halfway between cost and ceiling.
  halfway: (s) =>
    pass(s)
      ? Math.max(
          COST_PER_UNIT * s.order.size + 1,
          Math.floor((COST_PER_UNIT * s.order.size + s.order.ceiling) / 2),
        )
      : null,
  // Margin per unit grows as its own capacity runs down.
  scarcity: (s) => {
    if (!pass(s)) return null;
    const tight = 1 - s.capacityLeft / START_CAPACITY;
    const bid = Math.ceil(COST_PER_UNIT * s.order.size + (0.5 + 3 * tight) * s.order.size);
    return Math.min(bid, s.order.ceiling);
  },
  // Fixed pseudo-random shade from a hash of the order (deterministic).
  hashShade: (s) => {
    if (!pass(s)) return null;
    const h = ((s.order.size * 2654435761) ^ (s.order.ceiling * 40503) ^ (s.ordersLeft * 97)) >>> 0;
    const frac = 0.15 + (h % 60) / 100;
    const cost = COST_PER_UNIT * s.order.size;
    return Math.max(cost + 1, Math.floor(cost + (s.order.ceiling - cost) * frac));
  },
  // Only contests rich orders, then bids close to cost.
  cherryPicker: (s) => {
    if (!pass(s)) return null;
    if (s.order.ceiling / s.order.size < 7 && s.ordersLeft > 4) return null;
    return Math.min(s.order.ceiling, COST_PER_UNIT * s.order.size + s.order.size);
  },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = Array.from({ length: 200 }, (_, i) => 1000 + i);
  console.log("ShadowPrice vs baselines, 200 seeds x 2 legs (seats swapped)");
  for (const [name, base] of Object.entries(baselines)) {
    let wins = 0, draws = 0, profit = 0, oppProfit = 0;
    for (const seed of seeds) {
      const r = playDuel(seed, decideBid, base);
      if (r.profitA > r.profitB) wins++;
      else if (r.profitA === r.profitB) draws++;
      profit += r.profitA;
      oppProfit += r.profitB;
    }
    console.log(
      `${name.padEnd(14)} wins ${wins}/200 draws ${draws} ` +
        `avg profit ${(profit / seeds.length).toFixed(2)} vs ${(oppProfit / seeds.length).toFixed(2)}`,
    );
  }
  // Mirror match: identical strategy both seats should split by seat only.
  let mirror = 0;
  for (const seed of seeds) mirror += playDuel(seed, decideBid, decideBid).profitA;
  console.log(`mirror avg profit per bot ${(mirror / seeds.length).toFixed(2)}`);
}
