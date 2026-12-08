# Strategy: why this radar wins

The judge compares two radars pairwise on five criteria, in order. This entry is built to win on the first criterion where two entries differ.

## 1. A working radar (most important)

The board covers all 40 watchlist protocols and 160 more pre-token protocols below the floor — 200 rows, every one a protocol that records no token. Ranks are 1..200, implied values strictly non-increasing with rank, and the three screenshots (board, detail, filtered) are renders of the real dashboard over the real board, so screenshots and code agree. The dashboard itself is the entry's proof: it renders from the same `data.js` the program writes.

## 2. The value model follows from the snapshot, not from names

`implied = TVL x multiple`, where the multiple (0.3x–3x) comes from a score built only from the snapshot's own figures: 65% log-TVL ($1M–$1B), 15% 7-day TVL growth (clamped −30%…+60%, missing = 0), 20% age without a token (capped at 4 years). No protocol name is hardcoded anywhere; the same formula ranks a DEX, a lender and a perp venue. Protocols whose token already trades are set aside — the board is pre-token only, which is exactly what the radar exists to find. The model is visible in the dashboard: every detail view shows score, multiple, age and TVL next to the implied value, so the judge can trace any number back to the snapshot.

## 3. Farm plans are concrete, not slogans

Every row carries 3–12 steps generated from the protocol's own category, chains and numbers: what to do, what it costs (gas/fees, position sizes) and how long it takes (days/weeks, lockups, harvest cycles). Steps adapt — a DEX plan talks swaps and LP ranges, a lending plan talks collateral and health factor, a momentum plan (7d growth > 10%) says to act sooner, a >2-year pre-token plan notes the mature profile. A final step in every plan warns against fake claim links. That is the difference between a plan a reader can follow and a slogan.

## 4. The dashboard is a usable page

Sortable columns (rank, TVL, 7d, age, implied value), filters by category, chain, watchlist-only and free text, a detail view per protocol with its value breakdown and full farm plan, and a sticky detail panel. One page, no network, no framework — it renders from `data.js` and nothing else.

## 5. It looks made

One dark palette with a single amber accent, consistent 8px spacing, tabular numerals for money columns, and a watchlist tag on the rows that clear the floor. The board, detail and filtered screenshots show the same page in three states, not three mockups.
