// BotArena sealed-bid delivery duel — deterministic bidding strategy.
//
// Duel rules (from the bounty brief):
//   * 30 delivery orders; each needs 1..5 capacity units and has a price
//     ceiling of 8..28 points.
//   * Each bot starts with 24 capacity units. Cost is 3 points per unit.
//   * A valid bid is an integer strictly above cost (3 * size), at most the
//     ceiling, and the bot must still hold enough capacity.
//   * The lowest valid bid wins the order; on a tie a fixed seat priority
//     decides. The same orders are replayed with the seats swapped.
//
// How this bot chooses a bid (the short note the brief asks for):
//   1. It never bids when no valid bid exists (capacity short, or the
//      ceiling does not clear cost) — it passes instead.
//   2. Capacity is the scarce resource: 30 orders want ~90 units but the two
//      bots hold 48 between them. So every unit carries a "shadow price"
//      that rises while capacity is tight relative to the orders left, and
//      falls to zero near the end of the duel (use it or lose it). The bot
//      only spends capacity on an order when the margin per unit beats that
//      shadow price, which keeps units in reserve for richer orders.
//   3. It models the opponent from revealed history: the opponent's past
//      bids per unit, split by order richness (ceiling per unit), give a
//      predicted opponent bid for this order. It then bids just under that
//      prediction — matching it when it holds seat priority (a tie already
//      wins), undercutting by one point when it does not.
//   4. With no history yet it shades by richness: rich orders (high ceiling
//      per unit) are contested harder, poor orders are taken only cheaply.
//   5. Everything is a pure function of the inputs. There is no randomness
//      and no clock anywhere in the decision path, so the same duel state
//      always produces the same bid — replaying a duel reproduces it exactly.

export const COST_PER_UNIT = 3;
export const START_CAPACITY = 24;
export const ORDERS_PER_DUEL = 30;

// Tunable constants, swept against the local harness in simulate.mjs over
// 200 seeds x 2 legs. Exported so a harness can inspect them; the decision
// path only reads them.
export const TUNING = {
  shadowBase: 0.8, // margin/unit asked when capacity is plentiful
  shadowSpan: 2.2, // extra margin/unit asked when capacity is very tight
  shadowMidpoint: 1.6, // scarcity ratio where the ramp is half-way up
  skipFraction: 0.55, // skip orders whose best margin is under this x shadow
  shadeIntercept: 0.85, // no-history shade: cost + (ceiling-cost) * shade
  shadeSlope: 0.035, // richer orders are shaded harder (lower shade)
  shadeMin: 0.42,
  shadeMax: 0.72,
  recencyDecay: 0.6, // opponent-model weight decay per older order
};

// --- input normalisation -------------------------------------------------
// Accept the field spellings a harness might use, so the strategy drops into
// any BotArena runner without an adapter.
function pick(obj, names, fallback) {
  for (const name of names) {
    if (obj && obj[name] !== undefined && obj[name] !== null) return obj[name];
  }
  return fallback;
}

export function normaliseState(input = {}) {
  const order = input.order ?? input;
  const size = Math.trunc(pick(order, ["size", "units", "capacity", "need"], 0));
  const ceiling = Math.trunc(
    pick(order, ["ceiling", "priceCeiling", "maxPrice", "price", "cap"], 0),
  );
  const capacityLeft = Math.trunc(
    pick(input, ["capacityLeft", "capacity", "remainingCapacity", "unitsLeft"], START_CAPACITY),
  );
  const ordersLeft = Math.max(
    1,
    Math.trunc(pick(input, ["ordersLeft", "remainingOrders", "ordersRemaining"], ORDERS_PER_DUEL)),
  );
  const seatPriority = Boolean(
    pick(input, ["seatPriority", "hasPriority", "priority", "winsTies"], false),
  );
  const history = Array.isArray(input.history) ? input.history : [];
  const opponentCapacityLeft = pick(
    input,
    ["opponentCapacityLeft", "oppCapacityLeft", "theirCapacityLeft"],
    null,
  );
  return {
    size,
    ceiling,
    capacityLeft,
    ordersLeft,
    seatPriority,
    history,
    opponentCapacityLeft:
      opponentCapacityLeft === null ? null : Math.trunc(opponentCapacityLeft),
  };
}

// --- opponent model ------------------------------------------------------
// Past opponent bids, as points per capacity unit, weighted toward recent
// orders and toward orders of similar richness. Returns null with no data.
function predictOpponentPerUnit(history, richness) {
  let weightSum = 0;
  let valueSum = 0;
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const oppBid = pick(h, ["opponentBid", "oppBid", "theirBid", "rivalBid"], null);
    const hSize = Math.trunc(pick(h, ["size", "units", "capacity"], 0));
    const hCeiling = Math.trunc(pick(h, ["ceiling", "priceCeiling", "maxPrice"], 0));
    if (!Number.isFinite(oppBid) || oppBid <= 0 || hSize <= 0) continue;
    const hRichness = hCeiling > 0 ? hCeiling / hSize : richness;
    const recency = TUNING.recencyDecay ** (history.length - 1 - i); // newer bids count more
    const similarity = 1 / (1 + Math.abs(hRichness - richness));
    const w = recency * similarity;
    weightSum += w;
    valueSum += w * (oppBid / hSize);
  }
  if (weightSum === 0) return null;
  return valueSum / weightSum;
}

// --- opponent capacity inference -----------------------------------------
// When the harness does not report the opponent's remaining capacity, bound
// it from history: subtract every order the opponent clearly won (their
// valid bid beat ours, or we passed). Ties are not subtracted, so the result
// is an upper bound — if even that is below this order's size, the opponent
// certainly cannot bid.
function inferOpponentCapacityLeft(history) {
  let spent = 0;
  for (const h of history) {
    const hSize = Math.trunc(pick(h, ["size", "units", "capacity"], 0));
    const hCeiling = Math.trunc(pick(h, ["ceiling", "priceCeiling", "maxPrice"], 0));
    const oppBid = pick(h, ["opponentBid", "oppBid", "theirBid", "rivalBid"], null);
    const myBid = pick(h, ["myBid", "ownBid", "bid"], null);
    if (hSize <= 0 || !Number.isFinite(oppBid)) continue;
    const oppValid = oppBid > COST_PER_UNIT * hSize && (hCeiling === 0 || oppBid <= hCeiling);
    if (!oppValid) continue;
    const myValid =
      Number.isFinite(myBid) && myBid > COST_PER_UNIT * hSize &&
      (hCeiling === 0 || myBid <= hCeiling);
    if (!myValid || oppBid < myBid) spent += hSize;
  }
  return START_CAPACITY - spent;
}

// --- capacity shadow price ----------------------------------------------
// Margin per unit a bid must promise before capacity is worth spending.
// High early when capacity is scarce, easing as the duel runs out.
function shadowMarginPerUnit(capacityLeft, ordersLeft) {
  // Expected future demand if we contested everything: ~3 units an order.
  const demandAhead = 3 * Math.max(0, ordersLeft - 1);
  if (demandAhead === 0) return 0; // last order: spend it or lose it
  const scarcity = demandAhead / Math.max(1, capacityLeft); // >1 means tight
  // Smooth ramp: plentiful capacity asks ~0.4/unit, very tight asks ~2.6.
  return TUNING.shadowBase + TUNING.shadowSpan / (1 + Math.exp(-(scarcity - TUNING.shadowMidpoint)));
}

// --- the decision ---------------------------------------------------------
export function decideBid(input = {}) {
  const {
    size,
    ceiling,
    capacityLeft,
    ordersLeft,
    seatPriority,
    history,
    opponentCapacityLeft,
  } = normaliseState(input);

  const cost = COST_PER_UNIT * size;
  const lowestValid = cost + 1;
  if (size <= 0 || capacityLeft < size || ceiling < lowestValid) return null; // pass

  // Opponent cannot cover this order: any valid bid wins it, so take the
  // full ceiling instead of shading against a bid that cannot come. Uses
  // the reported capacity when present, else the history upper bound.
  const oppCapacity =
    opponentCapacityLeft !== null
      ? opponentCapacityLeft
      : history.length > 0
        ? inferOpponentCapacityLeft(history)
        : null;
  if (oppCapacity !== null && oppCapacity < size) return ceiling;

  const richness = ceiling / size; // ceiling points per unit, 1.6 .. 28
  const shadow = shadowMarginPerUnit(capacityLeft, ordersLeft);

  // Poor order and capacity worth keeping? Skip it and wait for a richer one,
  // unless the duel is nearly over.
  const bestMarginPerUnit = (ceiling - cost) / size;
  if (ordersLeft > 3 && bestMarginPerUnit < shadow * TUNING.skipFraction) return null;

  // Target bid: just under the predicted opponent bid when we have a read on
  // them; otherwise shade down from the ceiling by richness.
  const predictedPerUnit = predictOpponentPerUnit(history, richness);
  let target;
  if (predictedPerUnit !== null) {
    const predicted = predictedPerUnit * size;
    target = seatPriority ? Math.floor(predicted) : Math.ceil(predicted) - 1;
  } else {
    // No history: bid a deterministic fraction of the way from cost to
    // ceiling. Rich orders get contested closer to cost (more rivals want
    // them); poor orders keep more margin.
    const shade = Math.min(TUNING.shadeMax, Math.max(TUNING.shadeMin, TUNING.shadeIntercept - richness * TUNING.shadeSlope));
    target = Math.floor(cost + (ceiling - cost) * shade);
  }

  // Never promise less margin than the shadow price of the capacity, unless
  // this is one of the last orders (then any profit beats idle capacity).
  const floorByShadow =
    ordersLeft <= 2 ? lowestValid : Math.ceil(cost + shadow * size);
  let bid = Math.max(target, Math.min(floorByShadow, ceiling));
  bid = Math.min(bid, ceiling);
  bid = Math.max(bid, lowestValid);
  return bid;
}

// Convenience wrappers for harnesses that expect a named bot object or a
// plain function.
export const bot = {
  name: "ShadowPrice",
  bid: (state) => decideBid(state),
};

export default decideBid;
