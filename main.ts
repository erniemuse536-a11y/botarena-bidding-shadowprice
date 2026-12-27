// ShadowPrice bidding for the BotArena sealed-bid delivery duel.
//
// How a bid is chosen (deterministic: no randomness, no clock):
//   * Capacity carries a shadow price lambda (points per unit). Lambda is
//     high while the remaining capacity is small compared with the orders
//     still to come, and it falls to zero on the last order of the duel,
//     when unused capacity would otherwise be wasted.
//   * An order is skipped when its best possible margin per unit (ceiling
//     per unit minus the 3-point unit cost) does not beat a fraction of
//     lambda: poor orders are not worth scarce capacity that richer orders
//     later in the duel could use.
//   * Otherwise the bid keeps only part of the margin between cost and
//     ceiling. Richer orders (higher ceiling per unit) are shaded further
//     below their ceiling, because there is room to undercut a rival and
//     still profit; scarce capacity shades less (win only at a good price),
//     and late in the duel the bid drops to convert leftover capacity.
//   * Seat 2 loses ties to seat 1, so it bids one point lower whenever that
//     lower bid is still valid. No valid bid (capacity short, or ceiling at
//     or below cost) always means pass.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const UNIT_COST = 3;
const ORDERS_PER_DUEL = 30;

function clamp(value, low, high) {
  if (value < low) return low;
  if (value > high) return high;
  return value;
}

// Shadow price of one capacity unit, in points, for the current state.
// remainingOrders counts the current order. Expected demand ahead is a
// little over two units per remaining order for this bot (orders average
// three units and the rival takes a share), so capacity below that level
// is scarce. The final factor drives lambda to exactly zero on order 30.
function shadowPrice(capacity, remainingOrders) {
  const expectedDemand = 2.2 * remainingOrders;
  const scarcity = clamp(1 - capacity / expectedDemand, 0, 1);
  const timeLeft = (remainingOrders - 1) / (ORDERS_PER_DUEL - 1);
  return 7 * scarcity * timeLeft;
}

function decide(order, size, ceiling, capacity, seat) {
  const cost = UNIT_COST * size;
  const floor = cost + 1; // lowest valid bid: strictly above cost
  if (capacity < size || ceiling < floor) {
    return "pass";
  }

  const remainingOrders = clamp(ORDERS_PER_DUEL - order + 1, 1, ORDERS_PER_DUEL);
  const lambda = shadowPrice(capacity, remainingOrders);

  const ceilingPerUnit = ceiling / size;
  const marginPerUnit = ceilingPerUnit - UNIT_COST;

  // Skip poor orders while capacity is scarce: if even bidding the full
  // ceiling earns less per unit than the shadow value of the capacity,
  // keep the units for later, richer orders.
  if (marginPerUnit <= 0.6 * lambda) {
    return "pass";
  }

  // Fraction of the available margin to keep in the bid. Richer orders
  // shade further below the ceiling; a high shadow price keeps the bid
  // up (only win when well paid); as the duel runs out the bid eases down
  // so leftover capacity still turns into deliveries.
  const progress = (order - 1) / (ORDERS_PER_DUEL - 1);
  const keep = clamp(
    0.85 - 0.03 * ceilingPerUnit + 0.02 * lambda - 0.12 * progress,
    0.28,
    0.78,
  );

  let bid = Math.round(cost + size * marginPerUnit * keep);
  bid = clamp(bid, floor, ceiling);

  // Seat 2 loses ties, so undercut by one point when that stays valid.
  if (seat === 2 && bid - 1 >= floor) {
    bid -= 1;
  }
  return String(bid);
}

function solve(text) {
  const numbers = text
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .map((token) => Number.parseInt(token, 10));
  const n = numbers.length > 0 ? numbers[0] : 0;
  const lines = [];
  for (let i = 0; i < n; i += 1) {
    const base = 1 + i * 5;
    const order = numbers[base];
    const size = numbers[base + 1];
    const ceiling = numbers[base + 2];
    const capacity = numbers[base + 3];
    const seat = numbers[base + 4];
    if ([order, size, ceiling, capacity, seat].some((v) => !Number.isFinite(v))) {
      lines.push("pass");
    } else {
      lines.push(decide(order, size, ceiling, capacity, seat));
    }
  }
  return lines.length > 0 ? lines.join("\n") + "\n" : "";
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

mkdirSync(outputDir, { recursive: true });
const inputs = readdirSync(inputDir)
  .filter((name) => name.endsWith(".in"))
  .sort();
for (const name of inputs) {
  const text = readFileSync(join(inputDir, name), "utf8");
  const outputName = name.slice(0, -".in".length) + ".out";
  writeFileSync(join(outputDir, outputName), solve(text));
}
