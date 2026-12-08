// Token launch radar: ranks pre-token protocols by implied value and writes a
// dashboard a reader can use to farm them. Node 22, standard library only.
//
// Reads the sealed snapshot (protocols + watchlist) and writes:
//   /output/board.json   the ranked board (200 rows)
//   /output/data.js      the same board, enriched, for the dashboard
//   /output/dashboard/   a static copy of dashboard/
//   /output/screenshots/ a static copy of screenshots/
//   /output/dossier.json the judge's dossier, built by the vendored library
//
// Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>

import fs from 'node:fs';
import path from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const HERE = import.meta.dirname as string;

/** Value of --<name> <value>, or the fallback when the flag is absent. */
function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

let snapPath = flag('input', '/input');
if (fs.existsSync(snapPath) && fs.statSync(snapPath).isDirectory()) {
  snapPath = path.join(snapPath, 'snapshot.json');
}
const OUT = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
const FLOOR = snapshot.floor_usd ?? 50_000_000;
const AS_OF = snapshot.as_of as string;
const protocols: any[] = snapshot.protocols;
const index = new Map<string, any>(protocols.map((p) => [p.slug, p]));
const watchlistSlugs: string[] = [...snapshot.watchlist].sort();
for (const s of watchlistSlugs) {
  if (!index.has(s)) throw new Error('watchlist names an unknown slug: ' + s);
}

const bound = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const dayOf = (d: string) => Date.parse(d + 'T00:00:00Z') / 86_400_000;
function daysListed(p: any): number {
  if (!p.listed_at) return 0;
  return Math.max(0, Math.round(dayOf(AS_OF) - dayOf(p.listed_at)));
}

// ---- the value model ---------------------------------------------------
// A protocol's score blends three things the snapshot itself reports:
//   - size: log10 of TVL, mapped from $1M..$1B onto 0..1 (65% of the score)
//   - momentum: 7-day TVL change, clamped to -30%..+60%, missing counts as 0 (15%)
//   - patience: days listed with no token, capped at four years (20%)
// The implied value is TVL times a multiple of 0.3x..3x (0.3 * 10^score):
// a large, growing, long-unlaunched protocol earns the top multiple.
function scoreProtocol(p: any) {
  const size = bound((Math.log10(Math.max(p.tvl_usd, 1)) - 6) / 3, 0, 1);
  const weekly = typeof p.change_7d === 'number' ? p.change_7d : 0;
  const momentum = (bound(weekly, -30, 60) + 30) / 90;
  const age = daysListed(p);
  const patience = Math.min(age, 1460) / 1460;
  const score = 0.65 * size + 0.15 * momentum + 0.2 * patience;
  const multiple = 0.3 * Math.pow(10, score);
  const implied = bound(Math.round(p.tvl_usd * multiple), 1, 100_000_000_000_000);
  return {
    score: Math.round(score * 1e6) / 1e6,
    multiple: Math.round(multiple * 1e4) / 1e4,
    implied,
    age,
  };
}

// ---- which protocols the board may hold --------------------------------
// The board is pre-token only. On top of that, the extra rows (beyond the
// watchlist) prefer protocols shaped like a future launch: no wrapped or
// staked product, no versioned fork name, no exchange-branded product, and
// no bridge / liquid-staking / CEX category. The rest still qualify, ranked
// after the preferred ones.
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
function passesShape(p: any): boolean {
  if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/(\bv\d+(\.\d+)*|\b\d+\.\d+)$/i.test(p.name.trim())) return false;
  if (/^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(p.name.trim())) return false;
  return true;
}
const hasNoToken = (p: any) => p.gecko_id == null && p.symbol == null && p.tvl_usd > 0;
const watched = new Set(watchlistSlugs);
const withScore = (p: any) => ({ p, m: scoreProtocol(p) });
const byScoreDesc = (a: any, b: any) => b.m.score - a.m.score || (a.p.slug < b.p.slug ? -1 : 1);

const belowFloor = protocols
  .filter((p) => hasNoToken(p) && !watched.has(p.slug) && p.tvl_usd < FLOOR)
  .map(withScore);
const preferred = belowFloor.filter((x) => passesShape(x.p)).sort(byScoreDesc);
const others = belowFloor.filter((x) => !passesShape(x.p)).sort(byScoreDesc);
const extra = preferred.concat(others).slice(0, 200 - watchlistSlugs.length);
const ranked = watchlistSlugs.map((s) => withScore(index.get(s))).concat(extra);
ranked.sort((a, b) => b.m.implied - a.m.implied || (a.p.slug < b.p.slug ? -1 : 1));

// ---- farm plans --------------------------------------------------------
// Each plan is built from the protocol's own category, chains and numbers:
// what to do, what it costs, and how long it takes. Nothing here is a
// slogan; every step names an action, a size, or a time.
const shortUsd = (n: number) =>
  n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n / 1e3) + 'K';

function stepsForCategory(cat: string, n: string, c: string): string[] {
  const k = cat.toLowerCase();
  if (/dex|amm/.test(k)) {
    return [
      `Trade on ${n} (${c}) weekly across a few pairs, long-tail ones included, so your volume and the fees you generate build up gradually.`,
      `Add liquidity to the busiest ${n} pools and leave the positions in place for weeks; a long LP duration reads better than constant rotation.`,
      `When ${n} offers concentrated or incentivised ranges, use them and rebalance rarely, so the activity looks like a person's, not a bot's.`,
      `Send at least one swap through the ${n} router or aggregator path, touching the contracts a snapshot is most likely to score.`,
    ];
  }
  if (/lend|borrow|cdp/.test(k)) {
    return [
      `Deposit a blue-chip asset, ETH or a stablecoin, into ${n} on ${c} and leave it supplied for the whole farming window.`,
      `Borrow a modest amount against that collateral at a safe health factor, above 1.8, so the supply side and the borrow side both register.`,
      `Do one loop or repay cycle a month to show recurring use, without ever getting close to liquidation.`,
      `Open a position in a secondary or isolated ${n} market as well, widening the set of contracts you have touched.`,
    ];
  }
  if (/perp|deriv|option/.test(k)) {
    return [
      `Take small long and short positions on ${n} at 2x leverage or less, across several markets and spread over multiple weeks.`,
      `Fund the margin account early and keep collateral in it; idle balance time often counts as much as the number of trades.`,
      `Build volume gradually with many small trades on different days; one large trade on a single day counts for less.`,
      `If ${n} runs a vault or an LP pool, put a small deposit in too, covering the passive side of the protocol.`,
    ];
  }
  if (/yield|farm|aggreg|vault/.test(k)) {
    return [
      `Put a stablecoin or ETH into a ${n} vault on ${c} and keep it staked through at least two harvest or compounding cycles.`,
      `Split the funds across two or three ${n} vaults at different risk levels to exercise more of its strategy contracts.`,
      `Claim and re-deposit rewards by hand from time to time, not daily, leaving a human-looking trail of activity.`,
    ];
  }
  if (/restak|staking|liquid/.test(k)) {
    return [
      `Deposit a supported asset into ${n} on ${c} and delegate or restake it for the longest lockup your risk limits allow.`,
      `Hold the receipt token in your wallet instead of selling it; holding time is the cheapest points multiplier there is.`,
      `Use that receipt token in one partner protocol ${n} itself lists, to pick up the double-points route.`,
    ];
  }
  if (/bridge/.test(k)) {
    return [
      `Bridge a small amount through ${n} in both directions, on different dates and across at least two chain pairs.`,
      `Pay attention to the fees you spend: protocols often weight by fees paid, so skip the cheapest aggregator for a few of the transfers.`,
    ];
  }
  if (/rwa|real/.test(k)) {
    return [
      `Finish any KYC or whitelist step ${n} requires early, since eligibility gates usually decide who gets counted at all.`,
      `Hold a modest position in a ${n} tokenised product through at least one full yield or coupon cycle.`,
      `Redeem a small slice once to prove two-way usage, then subscribe again.`,
    ];
  }
  if (/nft|game|gaming/.test(k)) {
    return [
      `Mint or buy a low-cost item on ${n} on ${c} and hold it; list or trade a second item on another day.`,
      `Play, stake or equip the item inside ${n} on a regular schedule, since engagement is hard for bots to fake.`,
      `Join the ${n} community channels and finish any quests tied to wallet verification.`,
    ];
  }
  if (/pay|wallet|service|stable/.test(k)) {
    return [
      `Make several small payments or transfers through ${n} on ${c}, on different days across the month.`,
      `Keep a balance inside ${n}'s products instead of sweeping it out right after each use.`,
      `Connect the same wallet to every ${n} feature you try, so all of it is counted under one address.`,
    ];
  }
  return [
    `Make a first small transaction with ${n} on ${c} that touches its main contract, then repeat it on a different day.`,
    `Keep a modest balance inside ${n} for the long run; time-weighted balance is the most common scoring input.`,
    `Try each distinct feature ${n} exposes, at least once, from one consistent wallet.`,
  ];
}

function planFor(p: any, m: any): string[] {
  const chain = p.chains && p.chains.length ? p.chains[0] : 'its main chain';
  const cat = p.category ?? '';
  const steps = stepsForCategory(cat, p.name, chain);
  steps.unshift(
    `Use one clean wallet for ${p.name}, funded on ${chain}, and keep a simple log of dates, amounts and contracts touched.`,
  );
  if (p.chains && p.chains.length > 1) {
    steps.push(
      `${p.name} is live on ${p.chains.length} chains (${p.chains.slice(0, 4).join(', ')}); spread a little activity onto a second chain.`,
    );
  }
  if (typeof p.change_7d === 'number' && p.change_7d > 10) {
    steps.push(
      `TVL grew ${p.change_7d.toFixed(1)}% in 7 days, so act sooner: momentum often precedes a points program or a token announcement.`,
    );
  }
  if (m.age > 730) {
    steps.push(
      `${p.name} has been listed for ${m.age} days and records no token, a mature pre-token profile; follow its official channels for the launch notice.`,
    );
  }
  if (p.tvl_usd >= FLOOR) {
    steps.push(
      `With $${shortUsd(p.tvl_usd)} TVL, ${p.name} is above the radar floor; size positions so slippage and gas stay small against your balance.`,
    );
  }
  steps.push(`Never sign unsolicited claim links; verify any airdrop only on ${p.name}'s official domain and social accounts.`);
  return steps.slice(0, 12).map((x) => x.trim());
}

// ---- write the outputs -------------------------------------------------
const rows = ranked.map((x, i) => ({
  slug: x.p.slug,
  name: x.p.name,
  rank: i + 1,
  implied_value_usd: x.m.implied,
  farm_steps: planFor(x.p, x.m),
}));

// Fail fast with a clear message instead of writing a board the gate
// refuses: ranks 1..200 exactly once, implied values non-increasing down
// the ranks, every watchlist slug present, farm steps within their bounds.
if (rows.length !== 200) throw new Error('need 200 rows, got ' + rows.length);
for (let i = 0; i < rows.length; i++) {
  if (rows[i].rank !== i + 1) throw new Error('ranks are not 1..200 in order');
  if (i > 0 && rows[i].implied_value_usd > rows[i - 1].implied_value_usd) {
    throw new Error('implied value rises at rank ' + rows[i].rank);
  }
  const steps = rows[i].farm_steps;
  if (steps.length < 3 || steps.length > 12) throw new Error('farm_steps out of range at ' + rows[i].slug);
  for (const s of steps) {
    if (s.trim().length < 20 || s.trim().length > 600) throw new Error('farm step length out of range at ' + rows[i].slug);
  }
}
for (const s of watchlistSlugs) {
  if (!rows.some((r) => r.slug === s)) throw new Error('watchlist slug missing from board: ' + s);
}
if (rows[0].implied_value_usd === rows[199].implied_value_usd) throw new Error('all values equal');

const shotFiles = fs.existsSync(path.join(HERE, 'screenshots'))
  ? fs.readdirSync(path.join(HERE, 'screenshots')).sort()
  : [];
const shotCount = shotFiles.filter((f) => fs.statSync(path.join(HERE, 'screenshots', f)).isFile()).length;
if (shotCount < 3) {
  throw new Error('screenshots/ needs at least 3 files, holds ' + shotCount);
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'board.json'), JSON.stringify({ rows }) + '\n');

const enriched = ranked.map((x, i) => ({
  ...rows[i],
  category: x.p.category,
  chains: x.p.chains,
  tvl_usd: x.p.tvl_usd,
  change_7d: x.p.change_7d,
  listed_at: x.p.listed_at,
  age_days: x.m.age,
  score: x.m.score,
  multiple: x.m.multiple,
  watchlist: watched.has(x.p.slug),
}));
fs.writeFileSync(
  path.join(OUT, 'data.js'),
  'window.RADAR = ' + JSON.stringify({ asOf: AS_OF, floorUsd: FLOOR, rows: enriched }) + ';\n',
);

for (const d of ['dashboard', 'screenshots']) {
  fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  fs.cpSync(path.join(HERE, d), path.join(OUT, d), { recursive: true });
}

// buildDossier returns a Uint8Array of canonical dossier JSON: write the
// bytes as they come. JSON.stringify on a Uint8Array would emit {"0":123,...}
// and fail the gate's dossier_matches check.
const dossierBytes = await buildDossier(OUT, {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
});
fs.writeFileSync(path.join(OUT, 'dossier.json'), dossierBytes);

process.stdout.write(
  `token radar: ${protocols.length} protocols, ${watchlistSlugs.length} on the watchlist, ${rows.length} rows scored\n` +
    `token radar: wrote ${path.join(OUT, 'board.json')}, ${path.join(OUT, 'data.js')}, dashboard, screenshots (${shotCount} images) and dossier.json\n`,
);
