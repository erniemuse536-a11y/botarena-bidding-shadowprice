// ShadowPrice — deterministic BotArena bidding strategy (entrypoint).
//
// How it chooses a bid (the short note the brief asks for):
//   * Each moment gives order number, size, price ceiling, capacity left
//     and seat. Cost is 3 points per capacity unit. A valid bid is a whole
//     number above cost, at most the ceiling, with enough capacity left;
//     where no valid bid exists the answer is `pass`.
//   * Capacity is the scarce resource: 30 orders want roughly 90 units but
//     both bots hold 48 between them, so each unit carries a shadow price
//     that rises while capacity is tight relative to the orders left and
//     falls to zero near the end of the duel (use it or lose it). Capacity
//     is only spent when the margin per unit beats that price, which keeps
//     units in reserve for richer orders; poor orders are skipped while
//     capacity is scarce, and taken cheaply once it is plentiful.
//   * The bid shades down from the ceiling by order richness (ceiling per
//     unit): rich orders are contested harder, poor orders only taken
//     cheaply. Seat 2, which loses ties to seat 1's priority, bids one
//     point lower than seat 1 would on the same moment.
//   * The decision is a pure function of the moment: no randomness and no
//     clock anywhere, so the same input file always produces the same
//     answer file, byte for byte.
//
// The fuller opponent-modelling version of this strategy, with its local
// duel harness and exhaustive tests, lives in strategy.mjs beside this
// file; this entrypoint applies the same shadow-price and shading rules
// to the single moments the arena shows, which carry no opponent history.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const COST_PER_UNIT = 3;
const ORDERS_PER_DUEL = 30;

// Tunable constants, swept against the local harness in simulate.mjs.
const TUNING = {
  shadowBase: 0.4, // margin/unit asked when capacity is plentiful
  shadowSpan: 2.2, // extra margin/unit asked when capacity is very tight
  shadowMidpoint: 1.6, // scarcity ratio where the ramp is half-way up
  skipFraction: 0.55, // skip orders whose best margin is under this x shadow
  shadeIntercept: 0.85, // shade: cost + (ceiling - cost) * shade
  shadeSlope: 0.055, // richer orders are shaded harder (lower shade)
  shadeMin: 0.18,
  shadeMax: 0.72,
};

// Shadow price of one capacity unit: high while the orders left want far
// more units than remain, fading to zero on the last orders.
function shadowPrice(capacityLeft, ordersLeft) {
  if (ordersLeft <= 3) return 0;
  const expectedDemand = ordersLeft * 3; // average order size is 3 units
  const scarcity = expectedDemand / Math.max(1, capacityLeft);
  const ramp =
    TUNING.shadowBase +
    TUNING.shadowSpan / (1 + Math.exp(-(scarcity - TUNING.shadowMidpoint)));
  const endFade = Math.min(1, (ordersLeft - 3) / 6);
  return ramp * endFade;
}

// Decide one moment: a valid bid (whole number) or null to pass.
function decideBid(order, size, ceiling, capacityLeft, seat) {
  const cost = COST_PER_UNIT * size;
  const lowestValid = cost + 1;
  if (size <= 0 || capacityLeft < size || ceiling < lowestValid) return null;

  const ordersLeft = Math.max(1, ORDERS_PER_DUEL - order + 1);
  const shadow = shadowPrice(capacityLeft, ordersLeft);
  const bestMarginPerUnit = (ceiling - cost) / size;

  // Keep scarce capacity for richer orders still to come.
  if (ordersLeft > 3 && bestMarginPerUnit < shadow * TUNING.skipFraction) {
    return null;
  }

  // Shade down from the ceiling by richness, but never below the margin
  // floor the shadow price asks for.
  const richness = ceiling / size;
  const shade = Math.min(
    TUNING.shadeMax,
    Math.max(TUNING.shadeMin, TUNING.shadeIntercept - richness * TUNING.shadeSlope),
  );
  const shaded = Math.round(cost + (ceiling - cost) * shade);
  const floor = Math.ceil(cost + shadow * size);
  let bid = Math.max(lowestValid, floor, Math.min(ceiling, shaded));

  // Seat 2 loses ties, so it undercuts its own seat-1 bid by one point
  // where that stays valid.
  if (seat === 2 && bid > lowestValid) bid -= 1;

  return Math.min(ceiling, Math.max(lowestValid, bid));
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const files = readdirSync(inputDir).filter((name) => name.endsWith(".in"));
  for (const file of files) {
    const text = readFileSync(`${inputDir}/${file}`, "utf8");
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
    const count = Number.parseInt(lines[0], 10);
    const answers = [];
    for (let i = 0; i < count; i++) {
      const [order, size, ceiling, capacity, seat] = lines[i + 1]
        .trim()
        .split(/\s+/)
        .map((part) => Number.parseInt(part, 10));
      const bid = decideBid(order, size, ceiling, capacity, seat);
      answers.push(bid === null ? "pass" : String(bid));
    }
    const outName = file.replace(/\.in$/, ".out");
    writeFileSync(`${outputDir}/${outName}`, answers.join("\n") + "\n");
  }
}

main();
