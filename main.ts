import fs from 'node:fs';
import path from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = import.meta.dirname as string;
function arg(n: string): string | undefined {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
let inPath = arg('--input') ?? '/input';
if (fs.existsSync(inPath) && fs.statSync(inPath).isDirectory()) inPath = path.join(inPath, 'snapshot.json');
const OUT = arg('--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snap = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const FLOOR: number = snap.floor_usd ?? 50_000_000;
const AS_OF: string = snap.as_of;
const protos: any[] = snap.protocols;
const bySlug = new Map<string, any>(protos.map((p) => [p.slug, p]));
const watch: string[] = [...snap.watchlist].sort();
for (const s of watch) if (!bySlug.has(s)) throw new Error('watchlist slug missing: ' + s);

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const dayNum = (d: string) => Date.parse(d + 'T00:00:00Z') / 86400000;
const ageDays = (p: any) => (p.listed_at ? Math.max(0, Math.round(dayNum(AS_OF) - dayNum(p.listed_at))) : 0);

// ---- value model -------------------------------------------------------
// score in [0,1]: 65% TVL (log scale, $1M..$1B), 15% 7d growth (clamped -30..+60%, null = 0),
// 20% age without a token (capped at 4 years). multiple = 0.3x .. 3x = 0.3 * 10^score.
function model(p: any) {
  const t = clamp((Math.log10(Math.max(p.tvl_usd, 1)) - 6) / 3, 0, 1);
  const ch = typeof p.change_7d === 'number' ? p.change_7d : 0;
  const g = (clamp(ch, -30, 60) + 30) / 90;
  const age = ageDays(p);
  const a = Math.min(age, 1460) / 1460;
  const score = 0.65 * t + 0.15 * g + 0.2 * a;
  const multiple = 0.3 * Math.pow(10, score);
  const implied = clamp(Math.round(p.tvl_usd * multiple), 1, 100_000_000_000_000);
  return { score: Math.round(score * 1e6) / 1e6, multiple: Math.round(multiple * 1e4) / 1e4, implied, age };
}

// ---- selection ---------------------------------------------------------
const BADCAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
function eligible(p: any): boolean {
  if (p.category && BADCAT.has(p.category)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/(\bv\d+(\.\d+)*|\b\d+\.\d+)$/i.test(p.name.trim())) return false;
  if (/^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i.test(p.name.trim())) return false;
  return true;
}
const pre = (p: any) => p.gecko_id == null && p.symbol == null && p.tvl_usd > 0;
const wset = new Set(watch);
const scored = (p: any) => ({ p, m: model(p) });
const pool = protos.filter((p) => pre(p) && !wset.has(p.slug) && p.tvl_usd < FLOOR).map(scored);
const byScore = (a: any, b: any) => b.m.score - a.m.score || (a.p.slug < b.p.slug ? -1 : 1);
const good = pool.filter((x) => eligible(x.p)).sort(byScore);
const rest = pool.filter((x) => !eligible(x.p)).sort(byScore);
const extra = good.concat(rest).slice(0, 200 - watch.length);
const chosen = watch.map((s) => scored(bySlug.get(s))).concat(extra);
chosen.sort((a, b) => b.m.implied - a.m.implied || (a.p.slug < b.p.slug ? -1 : 1));

// ---- farm steps --------------------------------------------------------
const usd = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n / 1e3) + 'K');
function catSteps(cat: string, n: string, c: string): string[] {
  const k = cat.toLowerCase();
  if (/dex|amm/.test(k)) return [
    `Swap on ${n} on ${c} every week across several pairs, including long-tail pairs, so volume and fee generation are spread over time.`,
    `Provide liquidity to the most active ${n} pools and keep positions open for weeks instead of rotating them; record LP duration.`,
    `Use concentrated or incentivised ranges if ${n} offers them and rebalance rarely, so activity looks organic rather than bot-like.`,
    `Route at least one swap through the ${n} aggregator or router path to touch every contract a snapshot might score.`,
  ];
  if (/lend|borrow|cdp/.test(k)) return [
    `Supply a blue-chip asset (ETH or a stablecoin) to ${n} on ${c} and keep it deposited for the whole farming window.`,
    `Borrow a modest amount against that collateral at a safe health factor (above 1.8) so both supply and borrow sides register.`,
    `Run a loop or repay cycle once per month to show recurring use without risking liquidation.`,
    `Try a secondary market or isolated pool in ${n} to widen the set of interacted contracts.`,
  ];
  if (/perp|deriv|option/.test(k)) return [
    `Open small long and short positions on ${n} with low leverage (2x or less) across several markets over multiple weeks.`,
    `Deposit margin collateral early and keep it in the account; idle balance time often counts as much as trade count.`,
    `Hit volume milestones gradually: many small trades on different days beat one large trade on a single day.`,
    `If ${n} has a vault or liquidity-provider pool, add a small deposit to cover the passive side as well.`,
  ];
  if (/yield|farm|aggreg|vault/.test(k)) return [
    `Deposit a stablecoin or ETH into a ${n} vault on ${c} and keep it staked through at least two harvest or compound cycles.`,
    `Split funds between two or three ${n} vaults of different risk levels to exercise more strategy contracts.`,
    `Claim and re-deposit rewards occasionally by hand, not every day, to leave a human-looking activity trail.`,
  ];
  if (/restak|staking|liquid/.test(k)) return [
    `Deposit a supported asset into ${n} on ${c} and delegate or restake it for the longest lockup that still fits your risk limits.`,
    `Hold any receipt token in your wallet rather than selling; holding time is the cheapest points multiplier.`,
    `Use the receipt token in one integrated partner protocol that ${n} lists to earn the double-points route.`,
  ];
  if (/bridge/.test(k)) return [
    `Bridge a small amount through ${n} in both directions on different dates and across at least two chain pairs.`,
    `Keep fee spending on record: protocols often weight by fees paid, so avoid cheapest-route aggregators for at least a few transfers.`,
  ];
  if (/rwa|real/.test(k)) return [
    `Complete any KYC or whitelist flow ${n} requires early; eligibility gates usually decide who is counted.`,
    `Hold a modest position in a ${n} tokenised product through at least one full yield or coupon cycle.`,
    `Redeem a small slice once to prove two-way usage, then re-subscribe.`,
  ];
  if (/nft|game|gaming/.test(k)) return [
    `Mint or buy a low-cost item on ${n} on ${c} and hold it; list or trade a second item on another day.`,
    `Play, stake or equip the item inside ${n} on a regular schedule, since engagement is hard for bots to fake.`,
    `Join the ${n} community channels and complete any quests tied to wallet verification.`,
  ];
  if (/pay|wallet|service|stable/.test(k)) return [
    `Make several small payments or transfers through ${n} on ${c} on different days across the month.`,
    `Hold a balance in ${n} products rather than sweeping it out immediately after each use.`,
    `Link the same wallet to every ${n} feature you try so activity is counted under one address.`,
  ];
  return [
    `Make a first small transaction with ${n} on ${c} that touches its main contract, then repeat on a different day.`,
    `Hold a modest balance inside ${n} for the long run; time-weighted balance is the most common scoring input.`,
    `Try each distinct feature that ${n} exposes, at least once, from one consistent wallet.`,
  ];
}
function stepsFor(p: any, m: any): string[] {
  const c = p.chains && p.chains.length ? p.chains[0] : 'its main chain';
  const cat = p.category ?? '';
  const s = catSteps(cat, p.name, c);
  s.unshift(`Use one clean wallet for ${p.name}, funded on ${c}, and keep a simple log of dates, amounts and contracts touched.`);
  if (p.chains && p.chains.length > 1)
    s.push(`${p.name} is live on ${p.chains.length} chains (${p.chains.slice(0, 4).join(', ')}); spread a little activity onto a second chain.`);
  if (typeof p.change_7d === 'number' && p.change_7d > 10)
    s.push(`TVL grew ${p.change_7d.toFixed(1)}% in 7 days, so act sooner: momentum often precedes a points program or token announcement.`);
  if (m.age > 730)
    s.push(`${p.name} has been listed for ${m.age} days and records no token, a mature pre-token profile; follow official channels for the launch notice.`);
  if (p.tvl_usd >= FLOOR)
    s.push(`With $${usd(p.tvl_usd)} TVL, ${p.name} is above the radar floor; size positions so slippage and gas stay small against your balance.`);
  s.push(`Never sign unsolicited claim links; verify any airdrop only on ${p.name}'s official domain and social accounts.`);
  return s.slice(0, 12).map((x) => x.trim());
}

// ---- build -------------------------------------------------------------
const rows = chosen.map((x, i) => ({
  slug: x.p.slug,
  name: x.p.name,
  rank: i + 1,
  implied_value_usd: x.m.implied,
  farm_steps: stepsFor(x.p, x.m),
}));
if (rows.length !== 200) throw new Error('need 200 rows, got ' + rows.length);
if (rows[0].implied_value_usd === rows[199].implied_value_usd) throw new Error('all values equal');

const shots = fs.existsSync(path.join(ROOT, 'screenshots')) ? fs.readdirSync(path.join(ROOT, 'screenshots')).sort() : [];
if (shots.filter((f) => fs.statSync(path.join(ROOT, 'screenshots', f)).isFile()).length < 3)
  throw new Error('screenshots/ needs at least 3 files');

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'board.json'), JSON.stringify({ rows }) + '\n');

const rich = chosen.map((x, i) => ({
  ...rows[i],
  category: x.p.category,
  chains: x.p.chains,
  tvl_usd: x.p.tvl_usd,
  change_7d: x.p.change_7d,
  listed_at: x.p.listed_at,
  age_days: x.m.age,
  score: x.m.score,
  multiple: x.m.multiple,
  watchlist: wset.has(x.p.slug),
}));
fs.writeFileSync(
  path.join(OUT, 'data.js'),
  'window.RADAR = ' + JSON.stringify({ asOf: AS_OF, floorUsd: FLOOR, rows: rich }) + ';\n',
);

for (const d of ['dashboard', 'screenshots']) {
  fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });
}

// buildDossier returns a Uint8Array of canonical dossier JSON: write the bytes as-is.
// (JSON.stringify on a Uint8Array would produce {"0":123,...} and fail dossier_matches.)
const dossierBytes = await buildDossier(OUT, {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
});
fs.writeFileSync(path.join(OUT, 'dossier.json'), dossierBytes);
