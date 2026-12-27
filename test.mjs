// Exhaustive validity + determinism tests. Run: node test.mjs
import assert from "node:assert/strict";
import { decideBid, bot, COST_PER_UNIT } from "./strategy.mjs";
import { playDuel, baselines } from "./simulate.mjs";

const histories = [
  [],
  [{ size: 3, ceiling: 18, myBid: 12, opponentBid: 14 }],
  [
    { size: 1, ceiling: 8, myBid: 5, opponentBid: 4 },
    { size: 5, ceiling: 28, myBid: null, opponentBid: 20 },
    { size: 2, ceiling: 10, myBid: 8, opponentBid: null },
  ],
  // Opponent that always bids one above cost.
  Array.from({ length: 10 }, (_, i) => ({
    size: 1 + (i % 5),
    ceiling: 28,
    myBid: null,
    opponentBid: COST_PER_UNIT * (1 + (i % 5)) + 1,
  })),
];

let checked = 0;
for (let size = 1; size <= 5; size++)
  for (let ceiling = 8; ceiling <= 28; ceiling++)
    for (let capacityLeft = 0; capacityLeft <= 24; capacityLeft++)
      for (const ordersLeft of [1, 2, 3, 5, 15, 30])
        for (const seatPriority of [true, false])
          for (const history of histories)
            for (const opponentCapacityLeft of [null, 0, 2, 24]) {
              const state = {
                order: { size, ceiling },
                capacityLeft,
                ordersLeft,
                seatPriority,
                history,
                opponentCapacityLeft,
              };
              const bid = decideBid(state);
              // Determinism: same state, same bid, every time.
              assert.equal(decideBid(state), bid);
              assert.equal(bot.bid(state), bid);
              if (bid !== null) {
                assert.ok(Number.isInteger(bid), `bid ${bid} not integer`);
                assert.ok(bid > COST_PER_UNIT * size, `bid ${bid} not above cost`);
                assert.ok(bid <= ceiling, `bid ${bid} above ceiling ${ceiling}`);
                assert.ok(capacityLeft >= size, "bid without capacity");
              } else {
                // Passing is only allowed when no valid bid exists, or as a
                // deliberate skip of a poor order while capacity is scarce.
                const noValid = capacityLeft < size || ceiling <= COST_PER_UNIT * size;
                assert.ok(noValid || ordersLeft > 3, `unexpected pass ${JSON.stringify(state)}`);
              }
              checked++;
            }
console.log(`exhaustive states checked: ${checked}`);

// Spot checks of the rules.
assert.equal(decideBid({ order: { size: 5, ceiling: 8 }, capacityLeft: 24 }), null); // ceiling under cost
assert.equal(decideBid({ order: { size: 3, ceiling: 20 }, capacityLeft: 2 }), null); // no capacity
assert.equal(
  decideBid({ order: { size: 3, ceiling: 20 }, capacityLeft: 24, opponentCapacityLeft: 1 }),
  20,
); // opponent cannot bid: take the ceiling

// Full duels replay identically, seats swapped included.
for (const base of Object.values(baselines)) {
  const a = playDuel(42, decideBid, base);
  const b = playDuel(42, decideBid, base);
  assert.deepEqual(
    { pA: a.profitA, pB: a.profitB, log: a.leg1.log },
    { pA: b.profitA, pB: b.profitB, log: b.leg1.log },
  );
}
console.log("all tests passed");
