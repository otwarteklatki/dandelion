export type WindowKind = 'rolling' | 'weekly' | 'other';

export type Driver = 'claude' | 'codex' | 'agy' | 'kimi' | 'grok' | 'cursor' | 'junie' | 'hermes' | 'kilo';

export type AccountConfig = {
  id: string;
  driver: Driver;
  home?: string;
  limit?: number;
  swarm?: boolean;
};

type RoutableWindow = { label: string; kind: WindowKind; usedPct: number; resetsAt?: string };

type RoutableUsage = { id: string; status: string; windows: RoutableWindow[]; balance?: { amount: number; currency: string } };

type RouteEntry = { standard: string; max: string };

export type HeadlessTemplate = { before: string[]; after: string[]; stdin: boolean };

type Counts = Partial<Record<string, number>>;

type SwarmSection = { trip?: number; minLeft?: number; cap?: Counts; burnPerSeatHour?: Counts };

export type RouteLines = {
  accounts: AccountConfig[];
  route: Record<string, RouteEntry>;
  high: Record<string, string>;
  swarm?: SwarmSection;
  lab?: Record<string, string>;
  headless?: Partial<Record<string, HeadlessTemplate>>;
};

export type Limits = Partial<Record<string, number>>;

export type RoutesFault = { path: string; problem: string };

export type Routes = { lines: RouteLines; fault?: undefined } | { lines?: undefined; fault: RoutesFault };

export interface RoutesFile {
  read(path: string): string;
}

const DRIVERS: readonly Driver[] = ['claude', 'codex', 'agy', 'kimi', 'grok', 'cursor', 'junie', 'hermes', 'kilo'];

function commandOf(driver: Driver): string {
  return driver === 'cursor' ? 'cursor-agent' : driver;
}

const HEADLESS_COMMANDS = DRIVERS.map(commandOf);
export const NO_ROUTE = 'none';
const UNTOUCHED_LEFT = 97;
const FULL_LEFT = 100;
const TRIP_PCT = 90;
const MIN_SWARM_TRIP = 50;
const MAX_CAP = 20;
const DEFAULT_KEY = 'default';
const DEFAULT_SWARM_TRIP = 80;
const DEFAULT_MIN_LEFT = 5;
const DEFAULT_CAP = 2;
const DEFAULT_KILO_CAP = 1;
const DEFAULT_BURN = 10;
const KILO_MINIMUM_BALANCE = 10;
const OFF_ROUTE_LABELS: Partial<Record<Driver, readonly string[]>> = { cursor: ['api'] };
const CREDIT_DRIVERS: ReadonlySet<Driver> = new Set(['junie', 'hermes']);
const HOME_DRIVERS: ReadonlySet<Driver> = new Set(['claude', 'codex']);

export function expandHome(path: string, homeDir: string): string {
  return path.startsWith('~/') ? `${homeDir.replace(/\/+$/, '')}${path.slice(1)}` : path;
}

type Candidate = { id: string; driver: Driver; limit?: number; windows: RoutableWindow[] };

type Blocked = { id: string; until: string };

type Off = { ineligible: string[]; blocked: Blocked[] };

type Pick = { id: string | undefined; score: number };

export type Tonight = { nowMs: number; midnightMs: number };

export function isRoutable(usage: RoutableUsage | undefined): usage is RoutableUsage {
  return usage?.status === 'ok' && usage.windows.length > 0;
}

function eligibleUsages(usages: RoutableUsage[], ineligible: string[]): RoutableUsage[] {
  return usages.filter((usage) => !ineligible.includes(usage.id));
}

function offOf(ineligible: string[], blocked: Blocked[], ids: readonly string[]): Off {
  return {
    ineligible: ids.flatMap((id) => (ineligible.includes(id) ? [id] : [])),
    blocked: ids.flatMap((id) => (ineligible.includes(id) ? [] : blocked.filter((each) => each.id === id)))
  };
}

function offIds({ ineligible, blocked }: Off): string[] {
  return [...ineligible, ...blocked.map(({ id }) => id)];
}

export function trips(usedPct: number): boolean {
  return usedPct >= TRIP_PCT;
}

function onAccount(line: string, id: string): string {
  return `${line} ${id}`;
}

function onRoute(driver: Driver, windows: RoutableWindow[]): RoutableWindow[] {
  const offRoute = OFF_ROUTE_LABELS[driver] ?? [];
  return windows.filter((window) => !offRoute.includes(window.label));
}

function candidateOf(account: AccountConfig, usages: RoutableUsage[]): Candidate[] {
  const usage = usages.find((each) => each.id === account.id);
  const windows = isRoutable(usage) ? onRoute(account.driver, usage.windows) : [];
  return windows.length > 0 ? [{ id: account.id, driver: account.driver, limit: account.limit, windows }] : [];
}

function candidatesOf(accounts: readonly AccountConfig[], usages: RoutableUsage[]): Candidate[] {
  return accounts.filter((account) => account.driver !== 'kilo').flatMap((account) => candidateOf(account, usages));
}

function mostUsedFirst(a: RoutableWindow, b: RoutableWindow): number {
  return b.usedPct - a.usedPct;
}

function trippingWindows({ windows }: { windows: RoutableWindow[] }): RoutableWindow[] {
  return windows.filter((window) => window.kind === 'rolling' && trips(window.usedPct)).sort(mostUsedFirst);
}

function isUntripped(candidate: Candidate): boolean {
  return trippingWindows(candidate).length === 0;
}

function hasCreditHeadroom(candidate: Candidate): boolean {
  return !CREDIT_DRIVERS.has(candidate.driver) || bindingLeft(candidate.windows) > 0;
}

function leftOf(window: RoutableWindow): number {
  return FULL_LEFT - window.usedPct;
}

function resetsTonight(window: RoutableWindow, tonight: Tonight): boolean {
  const resetMs = Date.parse(String(window.resetsAt));
  return resetMs > tonight.nowMs && resetMs < tonight.midnightMs;
}

export function evaporates(window: RoutableWindow, tonight: Tonight): boolean {
  return window.kind === 'weekly' && leftOf(window) < UNTOUCHED_LEFT && leftOf(window) > 0 && resetsTonight(window, tonight);
}

function bindingLeft(windows: RoutableWindow[]): number {
  return Math.min(FULL_LEFT, ...windows.filter((window) => window.kind !== 'other').map(leftOf));
}

function highest(candidates: Candidate[], score: (windows: RoutableWindow[]) => number): Pick {
  return candidates.reduce<Pick>((best, { id, windows }) => {
    const value = score(windows);
    return value > best.score ? { id, score: value } : best;
  }, { id: undefined, score: -Infinity });
}

type Tripped = { id: string; label: string; usedPct: number; backAt?: string };

type Limited = Tripped & { limit: number };

export type Skipped = { blocked: Blocked[]; limited: Limited[]; tripped: Tripped[]; ineligible: string[]; unavailable: string[] };

type WindowChosen = { rule: 'evaporation' | 'headroom'; id: string; left: number; label?: string; resetsAt?: string };

type Chosen = WindowChosen | { rule: 'balance'; id: string };

type Rival = { id: string; left: number };

export type RouteDecision = { chosen: Chosen | undefined; rivals: Rival[]; skipped: Skipped };

function backAtOf(windows: RoutableWindow[], nowMs: number): string | undefined {
  const resets = windows.map((window) => Date.parse(String(window.resetsAt)));
  const known = resets.every((resetMs) => !Number.isNaN(resetMs));
  const latest = Math.max(...resets);
  return known && latest > nowMs ? new Date(latest).toISOString() : undefined;
}

function heldBack(id: string, windows: RoutableWindow[], nowMs: number): Tripped[] {
  const [worst] = windows;
  if (worst === undefined) return [];
  const backAt = backAtOf(windows, nowMs);
  return [{ id, label: worst.label, usedPct: worst.usedPct, ...(backAt === undefined ? {} : { backAt }) }];
}

function trippedOf(candidates: Candidate[], nowMs: number): Tripped[] {
  return candidates.flatMap((candidate) => heldBack(candidate.id, trippingWindows(candidate), nowMs));
}

function windowsAtLimit({ windows }: { windows: RoutableWindow[] }, limit: number): RoutableWindow[] {
  return windows.filter((window) => window.kind !== 'other' && window.usedPct >= limit).sort(mostUsedFirst);
}

function limitedOf(candidates: Candidate[], nowMs: number): Limited[] {
  return candidates.flatMap((candidate) => {
    const limit = candidate.limit ?? Infinity;
    return heldBack(candidate.id, windowsAtLimit(candidate, limit), nowMs).map((held) => ({ ...held, limit }));
  });
}

function belowLimit<T extends { id: string }>(accounts: T[], limited: Limited[]): T[] {
  return accounts.filter(({ id }) => !limited.some((each) => each.id === id));
}

function ownNumber(counts: Counts, id: string): number | undefined {
  return Object.hasOwn(counts, id) ? counts[id] : undefined;
}

type AccountHold = { kind: 'limited' | 'tripped'; backAt?: string };

function limitHold(id: string, windows: RoutableWindow[], limit: number, nowMs: number): AccountHold | undefined {
  const [held] = heldBack(id, windowsAtLimit({ windows }, limit), nowMs);
  return held === undefined ? undefined : { kind: 'limited', backAt: held.backAt };
}

function tripHold(id: string, windows: RoutableWindow[], nowMs: number): AccountHold | undefined {
  const [held] = heldBack(id, trippingWindows({ windows }), nowMs);
  return held === undefined ? undefined : { kind: 'tripped', backAt: held.backAt };
}

function holdDriver(id: string, driver: Driver | undefined): Driver | undefined {
  if (driver !== undefined) return driver;
  return isDriver(id) ? id : undefined;
}

function holdWindows(usage: RoutableUsage, driver: Driver | undefined): RoutableWindow[] {
  if (driver === 'kilo') return [];
  return driver === undefined ? usage.windows : onRoute(driver, usage.windows);
}

export function accountHold(usage: RoutableUsage, now: string, limits: Limits, driver?: Driver): AccountHold | undefined {
  if (!isRoutable(usage)) return undefined;
  const windows = holdWindows(usage, holdDriver(usage.id, driver));
  const nowMs = Date.parse(now);
  return limitHold(usage.id, windows, ownNumber(limits, usage.id) ?? Infinity, nowMs) ?? tripHold(usage.id, windows, nowMs);
}

function isAvailable(id: string, all: Candidate[], kiloIds: string[]): boolean {
  return all.some((candidate) => candidate.id === id) || kiloIds.includes(id);
}

function skippedOf(ids: readonly string[], all: Candidate[], off: Off, kiloIds: string[], held: { limited: Limited[]; tripped: Tripped[] }): Skipped {
  const skippedIds = offIds(off);
  return {
    blocked: off.blocked,
    ...held,
    ineligible: off.ineligible,
    unavailable: ids.filter((id) => !skippedIds.includes(id) && !isAvailable(id, all, kiloIds))
  };
}

function sharedWindows({ driver, windows }: { driver: Driver; windows: RoutableWindow[] }): RoutableWindow[] {
  const claimed = matchersInChainFor(driver);
  return windows.filter((window) => !claimed.some((matcher) => matches(window, matcher)));
}

function evaporatingOf({ id, windows }: { id: string; windows: RoutableWindow[] }, tonight: Tonight): WindowChosen[] {
  return windows
    .filter((window) => evaporates(window, tonight))
    .map((window) => ({ rule: 'evaporation', id, left: leftOf(window), label: window.label, resetsAt: String(window.resetsAt) }));
}

function evaporationChoice(candidates: Candidate[], tonight: Tonight): WindowChosen | undefined {
  return candidates
    .filter((candidate) => bindingLeft(sharedWindows(candidate)) > 0)
    .flatMap((candidate) => evaporatingOf(candidate, tonight))
    .reduce<WindowChosen | undefined>((best, each) => (best === undefined || each.left > best.left ? each : best), undefined);
}

function headroomChoice(candidates: Candidate[]): WindowChosen | undefined {
  const { id, score } = highest(candidates, bindingLeft);
  return id === undefined ? undefined : { rule: 'headroom', id, left: score };
}

function accountBalance(usages: RoutableUsage[], id: string) {
  const usage = usages.find((each) => each.id === id);
  if (usage?.status !== 'ok') return undefined;
  return usage.balance;
}

function usableKilo(usages: RoutableUsage[], id: string): boolean {
  const balance = accountBalance(usages, id);
  if (balance?.currency !== '$') return false;
  return balance.amount > KILO_MINIMUM_BALANCE;
}

function usableKiloIds(accounts: readonly AccountConfig[], usages: RoutableUsage[]): string[] {
  return accounts.filter((account) => account.driver === 'kilo' && usableKilo(usages, account.id)).map(({ id }) => id);
}

function balanceChoice(kiloIds: string[]): Chosen | undefined {
  return kiloIds[0] === undefined ? undefined : { rule: 'balance', id: kiloIds[0] };
}

function rivalsOf(candidates: Candidate[], chosen: Chosen | undefined): Rival[] {
  if (chosen?.rule !== 'headroom') return [];
  return candidates.filter(({ id }) => id !== chosen.id).map(({ id, windows }) => ({ id, left: bindingLeft(windows) }));
}

export function routeDecision(accounts: readonly AccountConfig[], usages: RoutableUsage[], now: string, midnight: string, ineligible: string[], blocked: Blocked[] = []): RouteDecision {
  const ids = accounts.map(({ id }) => id);
  const off = offOf(ineligible, blocked, ids);
  const eligible = eligibleUsages(usages, offIds(off));
  const all = candidatesOf(accounts, eligible);
  const tonight = { nowMs: Date.parse(now), midnightMs: Date.parse(midnight) };
  const limited = limitedOf(all, tonight.nowMs);
  const open = belowLimit(all, limited);
  const candidates = open.filter(isUntripped).filter(hasCreditHeadroom);
  const kiloIds = usableKiloIds(accounts, eligible);
  const chosen = evaporationChoice(candidates, tonight) ?? headroomChoice(candidates) ?? balanceChoice(kiloIds);
  return { chosen, rivals: rivalsOf(candidates, chosen), skipped: skippedOf(ids, all, off, kiloIds, { limited, tripped: trippedOf(open, tonight.nowMs) }) };
}

export function routeDecisionLine(lines: RouteLines, { chosen }: RouteDecision): string {
  if (chosen === undefined) return NO_ROUTE;
  const rule = lines.route[chosen.id];
  return onAccount(chosen.rule === 'evaporation' ? rule.max : rule.standard, chosen.id);
}

function limitEntries(accounts: readonly AccountConfig[]): [string, number][] {
  return accounts.flatMap(({ id, limit }) => (limit === undefined ? [] : [[id, limit]]));
}

export function limitsOf(lines: RouteLines | undefined): Limits {
  return lines === undefined ? {} : Object.fromEntries(limitEntries(lines.accounts));
}

type SwarmSettings = {
  trip: number;
  minLeft: number;
  exclude: string[];
  cap: Counts;
  burnPerSeatHour: Counts;
  lab: Record<string, string>;
  headless: Partial<Record<string, HeadlessTemplate>>;
};

function excludedAccounts(accounts: readonly AccountConfig[]): string[] {
  return accounts.filter((account) => account.swarm === false).map(({ id }) => id);
}

function kiloCaps(accounts: readonly AccountConfig[]): Counts {
  return Object.fromEntries(accounts.filter((account) => account.driver === 'kilo').map(({ id }) => [id, DEFAULT_KILO_CAP]));
}

export function swarmOf(lines: RouteLines): SwarmSettings {
  const swarm = { trip: DEFAULT_SWARM_TRIP, minLeft: DEFAULT_MIN_LEFT, ...lines.swarm };
  return {
    trip: swarm.trip,
    minLeft: swarm.minLeft,
    exclude: excludedAccounts(lines.accounts),
    cap: { [DEFAULT_KEY]: DEFAULT_CAP, ...kiloCaps(lines.accounts), ...swarm.cap },
    burnPerSeatHour: { [DEFAULT_KEY]: DEFAULT_BURN, ...swarm.burnPerSeatHour },
    lab: { ...lines.lab },
    headless: { ...lines.headless }
  };
}

export function routeLine(lines: RouteLines, usages: RoutableUsage[], now: string, midnight: string, ineligible: string[], blocked: Blocked[] = []): string {
  return routeDecisionLine(lines, routeDecision(lines.accounts, usages, now, midnight, ineligible, blocked));
}

type ChainEntry = { rank: number; name: string; driver: Driver; matcher?: string };

export const HIGH_CHAIN: readonly ChainEntry[] = [
  { rank: 1, name: 'fable', driver: 'claude', matcher: 'fable' },
  { rank: 2, name: 'codex', driver: 'codex' },
  { rank: 3, name: 'cursor', driver: 'cursor' },
  { rank: 4, name: 'opus', driver: 'claude' },
  { rank: 5, name: 'grok', driver: 'grok' },
  { rank: 6, name: 'agy', driver: 'agy' }
] satisfies readonly ChainEntry[];

type Account = { id: string; used: number };

type MatcherEntry = ChainEntry & { matcher: string };

function hasMatcher(entry: ChainEntry): entry is MatcherEntry {
  return entry.matcher !== undefined;
}

function matches(window: RoutableWindow, matcher: string): boolean {
  return window.label.toLowerCase().includes(matcher.toLowerCase());
}

function matchersInChainFor(driver: Driver): string[] {
  return HIGH_CHAIN.filter(hasMatcher).filter((entry) => entry.driver === driver).map((entry) => entry.matcher);
}

function isInChain(driver: Driver): boolean {
  return HIGH_CHAIN.some((entry) => entry.driver === driver);
}

function providersOf(entry: ChainEntry, accounts: readonly AccountConfig[]): string[] {
  return accounts.filter((account) => account.driver === entry.driver).map(({ id }) => id);
}

function gatingWindows(entry: ChainEntry, usage: RoutableUsage): RoutableWindow[] {
  if (hasMatcher(entry)) return usage.windows.filter((window) => window.kind === 'rolling' || matches(window, entry.matcher));
  const claimedByOtherEntries = matchersInChainFor(entry.driver);
  return usage.windows.filter((window) => !claimedByOtherEntries.some((other) => matches(window, other)));
}

function highestUsed(windows: RoutableWindow[]): number {
  return Math.max(0, ...windows.map((window) => window.usedPct));
}

function openAccounts(entry: ChainEntry, accounts: readonly AccountConfig[], usages: RoutableUsage[]): Account[] {
  return providersOf(entry, accounts)
    .map((id) => usages.find((each) => each.id === id))
    .filter(isRoutable)
    .map((usage) => ({ id: usage.id, used: highestUsed(gatingWindows(entry, usage)) }))
    .filter((account) => !trips(account.used));
}

export type ChainSkip = { rank: number; name: string; usedPct: number | undefined };

export type ChainWin = { rank: number; name: string; id: string; usedPct: number };

export type HighDecision = { winner: ChainWin | undefined; skipped: ChainSkip[]; blocked: Blocked[]; limited: Limited[] };

function leastUsedOpen(entry: ChainEntry, accounts: readonly AccountConfig[], usages: RoutableUsage[]): Account | undefined {
  return openAccounts(entry, accounts, usages).sort((a, b) => a.used - b.used)[0];
}

function lowestUsed(entry: ChainEntry, accounts: readonly AccountConfig[], usages: RoutableUsage[]): number | undefined {
  const used = providersOf(entry, accounts)
    .map((id) => usages.find((each) => each.id === id))
    .filter(isRoutable)
    .map((usage) => highestUsed(gatingWindows(entry, usage)));
  return used.length === 0 ? undefined : Math.min(...used);
}

function skipOf(entry: ChainEntry, accounts: readonly AccountConfig[], usages: RoutableUsage[]): ChainSkip {
  return { rank: entry.rank, name: entry.name, usedPct: lowestUsed(entry, accounts, usages) };
}

function chainCandidateOf(account: AccountConfig, usages: RoutableUsage[]): Candidate[] {
  const usage = usages.find((each) => each.id === account.id);
  return isRoutable(usage) ? [{ id: account.id, driver: account.driver, limit: account.limit, windows: usage.windows }] : [];
}

function chainCandidates(accounts: readonly AccountConfig[], usages: RoutableUsage[]): Candidate[] {
  return accounts.flatMap((account) => chainCandidateOf(account, usages));
}

function chainWalk(accounts: readonly AccountConfig[], usages: RoutableUsage[]): Omit<HighDecision, 'blocked' | 'limited'> {
  const skipped: ChainSkip[] = [];
  for (const entry of HIGH_CHAIN) {
    const open = leastUsedOpen(entry, accounts, usages);
    if (open !== undefined) return { winner: { rank: entry.rank, name: entry.name, id: open.id, usedPct: open.used }, skipped };
    skipped.push(skipOf(entry, accounts, usages));
  }
  return { winner: undefined, skipped };
}

export function highDecision(accounts: readonly AccountConfig[], usages: RoutableUsage[], now: string, ineligible: string[], blocked: Blocked[] = []): HighDecision {
  const chain = accounts.filter((account) => isInChain(account.driver));
  const off = offOf(ineligible, blocked, chain.map(({ id }) => id));
  const eligible = eligibleUsages(usages, offIds(off));
  const limited = limitedOf(chainCandidates(chain, eligible), Date.parse(now));
  return { ...chainWalk(chain, belowLimit(eligible, limited)), blocked: off.blocked, limited };
}

export function highDecisionLine(lines: RouteLines, { winner }: HighDecision): string {
  return winner === undefined ? NO_ROUTE : onAccount(lines.high[winner.name], winner.id);
}

export function highRouteLine(lines: RouteLines, usages: RoutableUsage[], now: string, ineligible: string[], blocked: Blocked[] = []): string {
  return highDecisionLine(lines, highDecision(lines.accounts, usages, now, ineligible, blocked));
}

type SeatsMode = 'pack' | 'spread';

export type SeatsRequest = { mode: SeatsMode; requested: number; held: Counts; include: string[]; exclude: string[]; trip?: number; cap: Counts };

type SkipReason = 'excluded' | 'ineligible' | 'blocked' | 'unavailable' | 'limited' | 'tripped' | 'no-headless' | 'not-in-chain' | 'spent' | 'balance';

export type SeatSkip = { reason: SkipReason; text: string; backAt?: string };

type SeatKind = 'evaporating' | 'headroom' | 'balance' | 'chain';

type Seat = {
  account: string;
  line: string;
  model: string;
  effort: string | null;
  command: string;
  lab: string;
  kind: SeatKind;
  rank: number | null;
  rankName: string | null;
  held: boolean;
};

export type SeatAccount = {
  id: string;
  command: string;
  cap: number;
  held: number;
  target: number;
  score: number | null;
  evaporating: boolean;
  balance: number | null;
  skip: SeatSkip | null;
  windows: RoutableWindow[];
};

export type SeatsDecision = { trip: number; seats: Seat[]; accounts: SeatAccount[] };

type SeatContext = {
  lines: RouteLines;
  usages: RoutableUsage[];
  request: SeatsRequest;
  swarm: SwarmSettings;
  trip: number;
  excluded: string[];
  ineligible: string[];
  blocked: Blocked[];
  tonight: Tonight;
};

type Facts = {
  id: string;
  driver: Driver;
  limit?: number;
  usage: RoutableUsage | undefined;
  windows: RoutableWindow[];
  command: string;
  cap: number;
  burn: number;
  reported: RoutableWindow[];
  binding: number | null;
  evaporation: number | undefined;
  ranks: ChainEntry[];
};

type Seatable = Facts & { skip: SeatSkip | null; allowed: number };

type Allocation = { given: Map<string, number>; turns: Map<string, number>; seats: Seat[] };

function wholePercent(value: number): string {
  return `${Math.round(value)}%`;
}

function countOf(counts: Counts, id: string): number {
  return Number(ownNumber(counts, id) ?? counts[DEFAULT_KEY]);
}

function capOf(id: string, { request, swarm }: SeatContext): number {
  return ownNumber(request.cap, id) ?? countOf(swarm.cap, id);
}

function routedWindows(account: AccountConfig, usage: RoutableUsage | undefined): RoutableWindow[] {
  return account.driver === 'kilo' || !isRoutable(usage) ? [] : onRoute(account.driver, usage.windows);
}

function bindingOf(windows: RoutableWindow[]): number | null {
  return windows.length === 0 ? null : bindingLeft(windows);
}

function evaporationOf(candidate: { id: string; driver: Driver; windows: RoutableWindow[] }, tonight: Tonight): number | undefined {
  if (!(bindingLeft(sharedWindows(candidate)) > 0)) return undefined;
  const lefts = evaporatingOf(candidate, tonight).map((chosen) => chosen.left);
  return lefts.length === 0 ? undefined : Math.max(...lefts);
}

function isRankOpen(entry: ChainEntry, driver: Driver, usage: RoutableUsage, trip: number): boolean {
  return entry.driver === driver && highestUsed(gatingWindows(entry, usage)) < trip;
}

function ranksOf(driver: Driver, usage: RoutableUsage | undefined, trip: number): ChainEntry[] {
  return isRoutable(usage) ? HIGH_CHAIN.filter((entry) => isRankOpen(entry, driver, usage, trip)) : [];
}

function factsOf(account: AccountConfig, ctx: SeatContext): Facts {
  const { id, driver, limit } = account;
  const usage = ctx.usages.find((each) => each.id === id);
  const windows = routedWindows(account, usage);
  return {
    id,
    driver,
    limit,
    usage,
    windows,
    command: commandOf(driver),
    reported: usage?.windows ?? [],
    cap: capOf(id, ctx),
    burn: countOf(ctx.swarm.burnPerSeatHour, id),
    binding: bindingOf(windows),
    evaporation: evaporationOf({ id, driver, windows }, ctx.tonight),
    ranks: ranksOf(driver, usage, ctx.trip)
  };
}

function skipped(reason: SkipReason, text: string): SeatSkip {
  return { reason, text };
}

function heldText(held: Tripped, text: string): string {
  return `${text} at ${wholePercent(held.usedPct)}`;
}

function backOf(reason: SkipReason, held: Tripped, text: string): SeatSkip {
  return held.backAt === undefined ? skipped(reason, text) : { reason, text, backAt: held.backAt };
}

function excludedSkip({ id }: Facts, { excluded }: SeatContext): SeatSkip | undefined {
  return excluded.includes(id) ? skipped('excluded', 'excluded') : undefined;
}

function ineligibleSkip({ id }: Facts, { ineligible }: SeatContext): SeatSkip | undefined {
  return ineligible.includes(id) ? skipped('ineligible', 'routing off') : undefined;
}

function blockedSkip({ id }: Facts, { blocked }: SeatContext): SeatSkip | undefined {
  const block = blocked.find((each) => each.id === id);
  return block === undefined ? undefined : { reason: 'blocked', text: 'hit its limit', backAt: block.until };
}

function isUnavailable({ driver, usage, windows }: Facts): boolean {
  return driver === 'kilo' ? usage?.status !== 'ok' : windows.length === 0;
}

function unavailableSkip(facts: Facts): SeatSkip | undefined {
  if (!isUnavailable(facts)) return undefined;
  return skipped('unavailable', facts.usage?.status === 'ok' ? 'no usage windows' : 'unavailable');
}

function limitedSkip({ id, limit, windows }: Facts, { tonight }: SeatContext): SeatSkip | undefined {
  const cap = limit ?? Infinity;
  const [held] = heldBack(id, windowsAtLimit({ windows }, cap), tonight.nowMs);
  return held === undefined ? undefined : backOf('limited', held, `${heldText(held, 'limited')} (limit ${cap}%)`);
}

function swarmTripping(windows: RoutableWindow[], trip: number): RoutableWindow[] {
  return windows.filter((window) => window.kind === 'rolling' && window.usedPct >= trip).sort(mostUsedFirst);
}

function trippedSkip({ id, windows }: Facts, { trip, tonight }: SeatContext): SeatSkip | undefined {
  const [held] = heldBack(id, swarmTripping(windows, trip), tonight.nowMs);
  return held === undefined ? undefined : backOf('tripped', held, heldText(held, 'tripped'));
}

function headlessSkip({ command }: Facts, { swarm }: SeatContext): SeatSkip | undefined {
  return Object.hasOwn(swarm.headless, command) ? undefined : skipped('no-headless', `no headless template for ${command}`);
}

function chainText(driver: Driver, trip: number): string {
  return isInChain(driver) ? `no --high rank under ${trip}%` : 'not in the --high chain';
}

function chainSkip({ driver, ranks }: Facts, { request, trip }: SeatContext): SeatSkip | undefined {
  return request.mode === 'spread' && ranks.length === 0 ? skipped('not-in-chain', chainText(driver, trip)) : undefined;
}

function seatsUnder(facts: Facts, minLeft: number): number {
  const binding = Number(facts.binding);
  return Array.from({ length: facts.cap }, (_, index) => index + 1).filter((count) => binding - count * facts.burn >= minLeft).length;
}

function allowedOf(facts: Facts, { swarm }: SeatContext): number {
  return facts.driver === 'kilo' ? facts.cap : seatsUnder(facts, swarm.minLeft);
}

function spentText(facts: Facts, { swarm }: SeatContext): string {
  if (facts.cap === 0) return 'cap 0';
  return `spent: ${wholePercent(Number(facts.binding))} left, one seat needs ${wholePercent(facts.burn + swarm.minLeft)}`;
}

function spentSkip(facts: Facts, ctx: SeatContext): SeatSkip | undefined {
  return allowedOf(facts, ctx) === 0 ? skipped('spent', spentText(facts, ctx)) : undefined;
}

function balanceText(id: string, { usages }: SeatContext): string {
  const balance = accountBalance(usages, id);
  return balance === undefined ? 'balance unavailable' : `balance ${balance.currency}${balance.amount.toFixed(2)}, needs above $${KILO_MINIMUM_BALANCE.toFixed(2)}`;
}

function balanceSkip({ id, driver }: Facts, ctx: SeatContext): SeatSkip | undefined {
  return driver !== 'kilo' || usableKilo(ctx.usages, id) ? undefined : skipped('balance', balanceText(id, ctx));
}

const SKIP_RULES: ((facts: Facts, ctx: SeatContext) => SeatSkip | undefined)[] = [
  excludedSkip,
  ineligibleSkip,
  blockedSkip,
  unavailableSkip,
  limitedSkip,
  trippedSkip,
  headlessSkip,
  chainSkip,
  spentSkip,
  balanceSkip
];

function seatableOf(facts: Facts, ctx: SeatContext): Seatable {
  const skip = SKIP_RULES.reduce<SeatSkip | undefined>((found, rule) => found ?? rule(facts, ctx), undefined) ?? null;
  return { ...facts, skip, allowed: skip === null ? allowedOf(facts, ctx) : 0 };
}

function labOf(lab: Record<string, string>, model: string): string {
  const [prefix] = Object.keys(lab).filter((each) => model.slice(0, each.length) === each).sort((a, b) => b.length - a.length);
  return prefix === undefined ? 'unknown' : lab[prefix];
}

function rankFields(rank: ChainEntry | undefined): { rank: number | null; rankName: string | null } {
  return rank === undefined ? { rank: null, rankName: null } : { rank: rank.rank, rankName: rank.name };
}

type SeatChoice = { account: Seatable; kind: SeatKind; rank?: ChainEntry };

type RankChoice = SeatChoice & { rank: ChainEntry };

function lineOf({ account, kind, rank }: SeatChoice, lines: RouteLines): string {
  if (rank !== undefined) return lines.high[rank.name];
  return kind === 'evaporating' ? lines.route[account.id].max : lines.route[account.id].standard;
}

function seatOf(choice: SeatChoice, ctx: SeatContext, held: boolean): Seat {
  const line = lineOf(choice, ctx.lines);
  const [model, effort] = line.split(' ');
  const { id, command } = choice.account;
  return { account: id, line: onAccount(line, id), model, effort: effort ?? null, command, lab: labOf(ctx.swarm.lab, model), kind: choice.kind, ...rankFields(choice.rank), held };
}

function givenTo(allocation: Allocation, id: string): number {
  return allocation.given.get(id) ?? 0;
}

function hasRoom(account: Seatable, allocation: Allocation): boolean {
  return givenTo(allocation, account.id) < account.allowed;
}

function nextScore(account: Seatable, seats: number): number {
  return account.binding === null ? -Infinity : account.binding - (seats + 1) * account.burn;
}

function give(allocation: Allocation, choice: SeatChoice, ctx: SeatContext, held: boolean): void {
  allocation.given.set(choice.account.id, givenTo(allocation, choice.account.id) + 1);
  allocation.seats.push(seatOf(choice, ctx, held));
}

function bestBy<T>(items: T[], score: (item: T) => number): T | undefined {
  return items.reduce<T | undefined>((best, item) => (best === undefined || score(item) > score(best) ? item : best), undefined);
}

function packKind(account: Seatable): SeatKind {
  if (account.driver === 'kilo') return 'balance';
  return account.evaporation === undefined ? 'headroom' : 'evaporating';
}

function withRoom(accounts: Seatable[], allocation: Allocation): Seatable[] {
  return accounts.filter((account) => hasRoom(account, allocation));
}

function evaporatingChoice(open: Seatable[]): SeatChoice | undefined {
  const account = bestBy(open.filter((each) => each.evaporation !== undefined), (each) => Number(each.evaporation));
  return account === undefined ? undefined : { account, kind: 'evaporating' };
}

function packHeadroomChoice(open: Seatable[], allocation: Allocation): SeatChoice | undefined {
  const account = bestBy(open.filter((each) => each.driver !== 'kilo'), (each) => nextScore(each, givenTo(allocation, each.id)));
  return account === undefined ? undefined : { account, kind: 'headroom' };
}

function kiloChoice(open: Seatable[]): SeatChoice | undefined {
  const account = open.find((each) => each.driver === 'kilo');
  return account === undefined ? undefined : { account, kind: 'balance' };
}

function nextPackSeat(accounts: Seatable[], allocation: Allocation): SeatChoice | undefined {
  const open = withRoom(accounts, allocation);
  return evaporatingChoice(open) ?? packHeadroomChoice(open, allocation) ?? kiloChoice(open);
}

function turnsOf(allocation: Allocation, entry: ChainEntry): number {
  return allocation.turns.get(entry.name) ?? 0;
}

function rankChoice(entry: ChainEntry, open: Seatable[], allocation: Allocation): RankChoice | undefined {
  const account = bestBy(open.filter((each) => each.ranks.includes(entry)), (each) => nextScore(each, givenTo(allocation, each.id)));
  return account === undefined ? undefined : { account, kind: 'chain', rank: entry };
}

function nextSpreadSeat(accounts: Seatable[], allocation: Allocation): SeatChoice | undefined {
  const open = withRoom(accounts, allocation);
  const choices = HIGH_CHAIN.flatMap((entry) => rankChoice(entry, open, allocation) ?? []);
  return bestBy(choices, (choice) => -turnsOf(allocation, choice.rank));
}

function countTurn(allocation: Allocation, choice: SeatChoice): void {
  if (choice.rank !== undefined) allocation.turns.set(choice.rank.name, turnsOf(allocation, choice.rank) + 1);
}

function keptChoice(account: Seatable, mode: SeatsMode): SeatChoice {
  return mode === 'spread' ? { account, kind: 'chain', rank: account.ranks[0] } : { account, kind: packKind(account) };
}

function heldOn(held: Counts, id: string): number {
  return ownNumber(held, id) ?? 0;
}

function keptCounts(accounts: Seatable[], held: Counts): Map<string, number> {
  return new Map(accounts.map((account) => [account.id, Math.min(heldOn(held, account.id), account.allowed)]));
}

function lastKeptScore(account: Seatable, kept: Map<string, number>): number {
  return -nextScore(account, Number(kept.get(account.id)) - 1);
}

function trimKept(accounts: Seatable[], kept: Map<string, number>, requested: number): Map<string, number> {
  for (let total = [...kept.values()].reduce((sum, count) => sum + count, 0); total > requested; total -= 1) {
    const victim = bestBy([...accounts].reverse().filter((account) => Number(kept.get(account.id)) > 0), (account) => lastKeptScore(account, kept)) as Seatable;
    kept.set(victim.id, Number(kept.get(victim.id)) - 1);
  }
  return kept;
}

function keepHeld(accounts: Seatable[], allocation: Allocation, ctx: SeatContext): void {
  const kept = trimKept(accounts, keptCounts(accounts, ctx.request.held), ctx.request.requested);
  for (const account of accounts) {
    for (let count = 0; count < Number(kept.get(account.id)); count += 1) {
      const choice = keptChoice(account, ctx.request.mode);
      give(allocation, choice, ctx, true);
      countTurn(allocation, choice);
    }
  }
}

function allocate(accounts: Seatable[], ctx: SeatContext): Allocation {
  const allocation: Allocation = { given: new Map(), turns: new Map(), seats: [] };
  keepHeld(accounts, allocation, ctx);
  const next = ctx.request.mode === 'spread' ? nextSpreadSeat : nextPackSeat;
  for (let choice = next(accounts, allocation); choice !== undefined && allocation.seats.length < ctx.request.requested; choice = next(accounts, allocation)) {
    give(allocation, choice, ctx, false);
    countTurn(allocation, choice);
  }
  return allocation;
}

function dollarsOf(usages: RoutableUsage[], { id, driver }: Seatable): number | null {
  const balance = driver === 'kilo' ? accountBalance(usages, id) : undefined;
  return balance?.currency === '$' ? balance.amount : null;
}

function accountOf(account: Seatable, allocation: Allocation, ctx: SeatContext): SeatAccount {
  return {
    id: account.id,
    command: account.command,
    cap: account.cap,
    held: heldOn(ctx.request.held, account.id),
    target: givenTo(allocation, account.id),
    score: account.binding,
    evaporating: account.evaporation !== undefined,
    balance: dollarsOf(ctx.usages, account),
    skip: account.skip,
    windows: account.reported
  };
}

function excludedOf(swarm: SwarmSettings, request: SeatsRequest): string[] {
  return [...swarm.exclude, ...request.exclude].filter((id) => !request.include.includes(id));
}

function seatContext(lines: RouteLines, usages: RoutableUsage[], request: SeatsRequest, off: Off, tonight: Tonight): SeatContext {
  const swarm = swarmOf(lines);
  return { lines, usages, request, swarm, trip: request.trip ?? swarm.trip, excluded: excludedOf(swarm, request), ...off, tonight };
}

export function seatsDecision(lines: RouteLines, usages: RoutableUsage[], request: SeatsRequest, ineligible: string[], now: string, midnight: string, blocked: Blocked[] = []): SeatsDecision {
  const ctx = seatContext(lines, usages, request, { ineligible, blocked }, { nowMs: Date.parse(now), midnightMs: Date.parse(midnight) });
  const accounts = lines.accounts.map((account) => seatableOf(factsOf(account, ctx), ctx));
  const allocation = allocate(accounts, ctx);
  return { trip: ctx.trip, seats: allocation.seats, accounts: accounts.map((account) => accountOf(account, allocation, ctx)) };
}

type Validator = (value: unknown, at: string) => string | undefined;

type Field = { check: Validator; optional?: boolean };

type Fields = Record<string, Field>;

const ACCOUNT_ID = /^[a-z0-9][a-z0-9-]*$/;
const HOME_PATH = /^(\/|~\/.+)/;
const TOP_KEYS = new Set(['accounts', 'route', 'high', 'swarm', 'lab', 'headless']);
const ACCOUNT_KEYS = new Set(['id', 'driver', 'home', 'limit', 'swarm']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function keyPath(at: string, key: string): string {
  return at === '' ? key : `${at}.${key}`;
}

function lineProblem(value: unknown, at: string): string | undefined {
  if (typeof value !== 'string' || value === '') return `${at} is not a non-empty string`;
  return /^\S+( \S+)?$/.test(value) ? undefined : `${at} is not "<model>" or "<model> <effort>"`;
}

function isWholeIn(value: unknown, low: number, high: number): boolean {
  return Number.isInteger(value) && Number(value) >= low && Number(value) <= high;
}

function isNumberIn(value: unknown, low: number, high: number): boolean {
  return Number.isFinite(value) && Number(value) >= low && Number(value) <= high;
}

function limitProblem(value: unknown, at: string): string | undefined {
  return isWholeIn(value, 1, FULL_LEFT) ? undefined : `${at} is not a whole percent from 1 to 100`;
}

function tripProblem(value: unknown, at: string): string | undefined {
  return isWholeIn(value, MIN_SWARM_TRIP, TRIP_PCT) ? undefined : `${at} is not a whole percent from ${MIN_SWARM_TRIP} to ${TRIP_PCT}`;
}

function percentProblem(value: unknown, at: string): string | undefined {
  return isNumberIn(value, 0, FULL_LEFT) ? undefined : `${at} is not a number from 0 to 100`;
}

function capProblem(value: unknown, at: string): string | undefined {
  return isWholeIn(value, 0, MAX_CAP) ? undefined : `${at} is not a whole number from 0 to ${MAX_CAP}`;
}

function isListOf(value: unknown, isItem: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(isItem);
}

function argsProblem(value: unknown, at: string): string | undefined {
  return isListOf(value, (item) => typeof item === 'string') ? undefined : `${at} is not a list of strings`;
}

function flagProblem(value: unknown, at: string): string | undefined {
  return typeof value === 'boolean' ? undefined : `${at} is not true or false`;
}

function labEntryProblem([prefix, name]: [string, unknown], at: string): string | undefined {
  if (prefix === '') return `${at} has an empty model prefix`;
  return typeof name === 'string' && /^[a-z0-9-]+$/.test(name) ? undefined : `${keyPath(at, prefix)} is not a lab name of a-z, 0-9 and -`;
}

function labProblem(value: unknown, at: string): string | undefined {
  if (!isPlainObject(value)) return `${at} is not a JSON object`;
  return Object.entries(value).map((entry) => labEntryProblem(entry, at)).find((problem) => problem !== undefined);
}

function isDriver(value: unknown): value is Driver {
  return typeof value === 'string' && DRIVERS.includes(value as Driver);
}

function isAccountId(value: unknown): value is string {
  return typeof value === 'string' && ACCOUNT_ID.test(value);
}

function idValueProblem(id: unknown, at: string, seen: Set<string>): string | undefined {
  if (!isAccountId(id)) return `${at} is not a valid account id`;
  if (id === DEFAULT_KEY) return `${at} must not be "${DEFAULT_KEY}"`;
  return seen.has(id) ? `${at} is already used` : undefined;
}

function idProblem(entry: Record<string, unknown>, at: string, seen: Set<string>): string | undefined {
  return Object.hasOwn(entry, 'id') ? idValueProblem(entry['id'], `${at}.id`, seen) : `${at}.id is missing`;
}

function driverProblem(entry: Record<string, unknown>, at: string): string | undefined {
  if (!Object.hasOwn(entry, 'driver')) return `${at}.driver is missing`;
  return isDriver(entry['driver']) ? undefined : `${at}.driver is not a known driver`;
}

function isHomePath(value: unknown): boolean {
  return typeof value === 'string' && HOME_PATH.test(value);
}

function homeValueProblem(value: unknown, driver: Driver, at: string): string | undefined {
  if (!HOME_DRIVERS.has(driver)) return `${at} is only allowed on claude and codex accounts`;
  return isHomePath(value) ? undefined : `${at} is not an absolute path or ~/...`;
}

function homeProblem(entry: Record<string, unknown>, driver: Driver, at: string): string | undefined {
  return Object.hasOwn(entry, 'home') ? homeValueProblem(entry['home'], driver, `${at}.home`) : undefined;
}

function accountLimitValueProblem(value: unknown, driver: Driver, at: string): string | undefined {
  if (driver === 'kilo') return `${at} is not allowed on kilo accounts`;
  return limitProblem(value, at);
}

function accountLimitProblem(entry: Record<string, unknown>, driver: Driver, at: string): string | undefined {
  return Object.hasOwn(entry, 'limit') ? accountLimitValueProblem(entry['limit'], driver, `${at}.limit`) : undefined;
}

function accountSwarmProblem(entry: Record<string, unknown>, at: string): string | undefined {
  return Object.hasOwn(entry, 'swarm') ? flagProblem(entry['swarm'], `${at}.swarm`) : undefined;
}

function unknownAccountKey(entry: Record<string, unknown>, at: string): string | undefined {
  const unknown = Object.keys(entry).find((key) => !ACCOUNT_KEYS.has(key));
  return unknown === undefined ? undefined : `unknown key ${keyPath(at, unknown)}`;
}

function optionalAccountProblem(entry: Record<string, unknown>, driver: Driver, at: string): string | undefined {
  return homeProblem(entry, driver, at) ?? accountLimitProblem(entry, driver, at) ?? accountSwarmProblem(entry, at);
}

function accountFieldsProblem(entry: Record<string, unknown>, at: string, seen: Set<string>): string | undefined {
  const required = idProblem(entry, at, seen) ?? driverProblem(entry, at);
  return required ?? optionalAccountProblem(entry, entry['driver'] as Driver, at);
}

function accountEntryProblem(entry: unknown, index: number, seen: Set<string>): string | undefined {
  const at = `accounts[${index}]`;
  if (!isPlainObject(entry)) return `${at} is not a JSON object`;
  const problem = unknownAccountKey(entry, at) ?? accountFieldsProblem(entry, at, seen);
  if (problem === undefined) seen.add(entry['id'] as string);
  return problem;
}

function accountsListProblem(entries: unknown[]): string | undefined {
  const seen = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const problem = accountEntryProblem(entries[index], index, seen);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

function accountsProblem(value: Record<string, unknown>): string | undefined {
  if (!Object.hasOwn(value, 'accounts')) return 'accounts is missing';
  const entries = value['accounts'];
  if (!Array.isArray(entries) || entries.length === 0) return 'accounts is not a non-empty array';
  return accountsListProblem(entries);
}

function unknownKeyProblem(value: Record<string, unknown>, fields: Fields, at: string): string | undefined {
  const unknown = Object.keys(value).find((key) => !Object.hasOwn(fields, key));
  return unknown === undefined ? undefined : `unknown key ${keyPath(at, unknown)}`;
}

function keyProblem(value: Record<string, unknown>, key: string, field: Field, at: string): string | undefined {
  const path = keyPath(at, key);
  if (Object.hasOwn(value, key)) return field.check(value[key], path);
  return field.optional === true ? undefined : `${path} is missing`;
}

function childProblem(value: Record<string, unknown>, fields: Fields, at: string): string | undefined {
  return Object.entries(fields).map(([key, field]) => keyProblem(value, key, field, at)).find((problem) => problem !== undefined);
}

function objectProblem(value: unknown, fields: Fields, at: string): string | undefined {
  if (!isPlainObject(value)) return `${at} is not a JSON object`;
  return unknownKeyProblem(value, fields, at) ?? childProblem(value, fields, at);
}

function required(check: Validator): Field {
  return { check };
}

function optional(check: Validator): Field {
  return { check, optional: true };
}

function keyed(keys: readonly string[], field: Field): Fields {
  return Object.fromEntries(keys.map((key) => [key, field]));
}

function objectOf(fields: Fields): Validator {
  return (value, at) => objectProblem(value, fields, at);
}

const ROUTE_ENTRY = objectOf({ standard: required(lineProblem), max: required(lineProblem) });
const TEMPLATE = objectOf({ before: required(argsProblem), after: required(argsProblem), stdin: required(flagProblem) });
const HIGH_SECTION = objectOf(keyed(HIGH_CHAIN.map((entry) => entry.name), required(lineProblem)));
const HEADLESS_SECTION = objectOf(keyed(HEADLESS_COMMANDS, optional(TEMPLATE)));

function swarmSection(ids: readonly string[]): Validator {
  const keys = [...ids, DEFAULT_KEY];
  return objectOf({
    trip: optional(tripProblem),
    minLeft: optional(percentProblem),
    cap: optional(objectOf(keyed(keys, optional(capProblem)))),
    burnPerSeatHour: optional(objectOf(keyed(keys, optional(percentProblem))))
  });
}

function topFields(ids: readonly string[]): Fields {
  return {
    route: required(objectOf(keyed(ids, required(ROUTE_ENTRY)))),
    high: required(HIGH_SECTION),
    swarm: optional(swarmSection(ids)),
    lab: optional(labProblem),
    headless: optional(HEADLESS_SECTION)
  };
}

function unknownTopKey(value: Record<string, unknown>): string | undefined {
  const unknown = Object.keys(value).find((key) => !TOP_KEYS.has(key));
  return unknown === undefined ? undefined : `unknown key ${unknown}`;
}

function routesProblem(value: unknown): string | undefined {
  if (!isPlainObject(value)) return 'the file is not a JSON object';
  const bad = unknownTopKey(value) ?? accountsProblem(value);
  if (bad !== undefined) return bad;
  const ids = (value['accounts'] as AccountConfig[]).map(({ id }) => id);
  return childProblem(value, topFields(ids), '');
}

function attempted<T>(action: () => T, fault: RoutesFault): { value: T } | { fault: RoutesFault } {
  try {
    return { value: action() };
  } catch {
    return { fault };
  }
}

function routesIn(text: string, path: string): Routes {
  const json = attempted((): unknown => JSON.parse(text), { path, problem: 'is not valid JSON' });
  if ('fault' in json) return json;
  const problem = routesProblem(json.value);
  return problem === undefined ? { lines: json.value as RouteLines } : { fault: { path, problem } };
}

export function openRoutes(env: Record<string, string | undefined>, shippedPath: string, file: RoutesFile): Routes {
  const path = env['DANDELION_ROUTES_FILE'] || shippedPath;
  const text = attempted(() => file.read(path), { path, problem: 'cannot be read' });
  return 'fault' in text ? text : routesIn(text.value, path);
}
