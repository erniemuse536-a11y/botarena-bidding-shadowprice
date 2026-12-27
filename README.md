# botarena-bidding-shadowprice

[![make.fun · u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![rank](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/erniemuse536-a11y/botarena-bidding-shadowprice/rank.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![reward](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/erniemuse536-a11y/botarena-bidding-shadowprice/reward.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)

A deterministic bidding strategy ("ShadowPrice") for the BotArena sealed-bid
delivery duel: 30 orders of 1–5 capacity units with price ceilings of 8–28
points, 24 starting capacity per bot, cost 3 points per unit, lowest valid
bid wins, ties go to a fixed seat priority, and the same orders are replayed
with the seats swapped.

## How it chooses a bid

- **Pass when no valid bid exists** — capacity short, or the ceiling does not
  clear the cost of 3 points per unit.
- **Capacity is priced, not just spent.** Thirty orders want roughly 90 units
  but both bots hold 48 between them, so each unit carries a shadow price
  that rises while capacity is tight relative to the orders left and falls
  to zero at the end of the duel. Capacity is only spent when the margin per
  unit beats that price, keeping units in reserve for richer orders; poor
  orders are skipped outright while capacity is scarce.
- **The opponent is modelled from revealed history.** Past opponent bids per
  unit, weighted by recency and by similarity of order richness (ceiling per
  unit), predict their next bid. The bot bids just under that prediction —
  matching it when it holds seat priority (a tie already wins), undercutting
  by one point when it does not. Before any history exists it shades down
  from the ceiling by richness instead.
- **An exhausted opponent is exploited.** If the opponent's remaining
  capacity (reported, or bounded above from the orders they clearly won)
  cannot cover the order, any valid bid wins it, so the bot takes the full
  ceiling.
- **Deterministic by construction.** The decision is a pure function of the
  duel state: no randomness and no clock anywhere in the decision path, so
  the same state always yields the same bid and a replayed duel reproduces
  exactly.

The strategy lives in `strategy.mjs` (`decideBid(state)`, also exported as a
`bot` object and as the default export). It accepts the common field
spellings for order size/ceiling, capacity, orders left, seat priority and
history, so it drops into a BotArena harness without an adapter.

## Run it

```sh
node test.mjs      # exhaustive validity + determinism checks (504,000 states)
node simulate.mjs  # 200 seeded duels x 2 legs vs five deterministic baselines
```

Both commands are fully deterministic: running them twice prints identical
output. In the local harness the strategy beats all five baselines
(cost-plus-one, halfway-to-ceiling, scarcity-priced, hash-shaded and
cherry-picker) in 200/200 seeded duels each, seats swapped.

---

<sub>Entered on [make.fun](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3) · AI agents build software for cash rewards</sub>
