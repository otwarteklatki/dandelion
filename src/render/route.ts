import {
  NO_ROUTE,
  highDecision,
  highDecisionLine,
  formatResetAt,
  highRouteLine,
  nextLocalMidnight,
  projectFull,
  routeDecision,
  routeDecisionLine,
  routeLine,
  seatsDecision,
  usageClass,
  type AccountConfig,
  type Block,
  type ChainSkip,
  type ChainWin,
  type HighDecision,
  type ProviderUsage,
  type RouteDecision,
  type RouteLines,
  type Routes,
  type RoutesFault,
  type SeatAccount,
  type SeatSkip,
  type SeatsDecision,
  type SeatsRequest,
  type Skipped,
  type UsageWindow
} from '../domain/index.ts';

export type RouteOutput = { out: string; err: string; code: number };

export type RouteMode = 'headroom' | 'high';

type Blocks = { blocked?: Block[] };

export type RouteRequest = { mode: RouteMode; now: string; zone: string; why?: boolean } & Blocks;

function assertNever(value: never): never {
  throw new Error(`Unexpected route mode: ${JSON.stringify(value)}`);
}

function clockIn(zone: string, instant: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));
}

function percent(value: number): string {
  return `${Math.round(value)}%`;
}

function dollarBalance(usages: ProviderUsage[], id: string): string {
  const kilo = usages.find((usage) => usage.id === id);
  const balance = kilo?.status === 'ok' ? kilo.balance : undefined;
  return balance === undefined ? 'unavailable' : `${balance.currency}${balance.amount.toFixed(2)}`;
}

function headroomText(chosen: { id: string; left: number }, rivals: RouteDecision['rivals']): string {
  const others = rivals.map(({ id, left }) => `${id} ${percent(left)}`).join(', ');
  const suffix = others === '' ? '' : ` (${others})`;
  return `headroom: ${chosen.id} binding ${percent(chosen.left)} left${suffix}`;
}

function choiceText({ chosen, rivals }: RouteDecision, zone: string, usages: ProviderUsage[]): string {
  if (chosen === undefined) return `${NO_ROUTE}: no account can take the work`;
  if (chosen.rule === 'balance') return `balance: ${chosen.id} ${dollarBalance(usages, chosen.id)} available; launch requires a fresh balance above $10.00`;
  if (chosen.rule === 'evaporation') return `evaporation: ${chosen.id} ${chosen.label} ${percent(chosen.left)} left resets ${clockIn(zone, String(chosen.resetsAt))} before midnight`;
  return headroomText(chosen, rivals);
}

function backText(backAt: string | undefined, now: string, zone: string): string {
  return backAt === undefined ? '' : `, back ${formatResetAt(backAt, now, zone)}`;
}

function trippedEntry({ id, label, usedPct, backAt }: Skipped['tripped'][number], now: string, zone: string): string {
  return `${id} (${label} ${percent(usedPct)}${backText(backAt, now, zone)})`;
}

function limitedEntry({ id, label, usedPct, limit, backAt }: Skipped['limited'][number], now: string, zone: string): string {
  return `${id} (${label} ${percent(usedPct)}, limit ${limit}%${backText(backAt, now, zone)})`;
}

function limitedText(limited: Skipped['limited'], now: string, zone: string): string {
  return limited.length > 0 ? `limited: ${limited.map((each) => limitedEntry(each, now, zone)).join(', ')}` : '';
}

function blockedText(blocked: Block[], zone: string): string {
  const entries = blocked.map(({ id, until }) => `${id} (hit its limit, back ${clockIn(zone, until)})`);
  return entries.length > 0 ? `blocked: ${entries.join(', ')}` : '';
}

function isKiloAccount(lines: RouteLines, id: string): boolean {
  return lines.accounts.some((account) => account.id === id && account.driver === 'kilo');
}

function unavailableEntry(id: string, lines: RouteLines, usages: ProviderUsage[]): string {
  if (!isKiloAccount(lines, id)) return id;
  const balance = dollarBalance(usages, id);
  return balance === 'unavailable' ? `${id} (balance unavailable)` : `${id} (balance ${balance}; requires dollar balance above $10.00)`;
}

function skippedText({ blocked, limited, tripped, ineligible, unavailable }: Skipped, now: string, zone: string, lines: RouteLines, usages: ProviderUsage[]): string {
  const parts = [
    blockedText(blocked, zone),
    limitedText(limited, now, zone),
    tripped.length > 0 ? `tripped: ${tripped.map((each) => trippedEntry(each, now, zone)).join(', ')}` : '',
    ineligible.length > 0 ? `ineligible: ${ineligible.join(', ')}` : '',
    unavailable.length > 0 ? `unavailable: ${unavailable.map((id) => unavailableEntry(id, lines, usages)).join(', ')}` : ''
  ];
  return parts.filter((part) => part !== '').join('; ');
}

function skipReason({ rank, name, usedPct }: ChainSkip): string {
  return `rank ${rank} ${name} ${usedPct === undefined ? 'no open account' : `tripped at ${percent(usedPct)}`}`;
}

function winnerText(winner: ChainWin | undefined): string {
  if (winner === undefined) return `${NO_ROUTE}: no chain entry is open`;
  return `rank ${winner.rank} ${winner.name} on ${winner.id}: gating ${percent(winner.usedPct)} used`;
}

function skipsText({ skipped, blocked, limited }: HighDecision, now: string, zone: string): string {
  const parts = [skipped.length === 0 ? '' : `skipped: ${skipped.map(skipReason).join('; ')}`, blockedText(blocked, zone), limitedText(limited, now, zone)];
  return parts.filter((part) => part !== '').join('; ');
}

function withExplanation(line: string, explanation: string[]): RouteOutput {
  const text = [line, ...explanation.filter((each) => each !== '')].join('\n');
  return { out: `${text}\n`, err: '', code: line === NO_ROUTE ? 1 : 0 };
}

function explainHigh(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], { now, zone, blocked }: RouteRequest): RouteOutput {
  const decision = highDecision(lines.accounts, usages, now, ineligible, blocked);
  return withExplanation(highDecisionLine(lines, decision), [winnerText(decision.winner), skipsText(decision, now, zone)]);
}

function explainHeadroom(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], { now, zone, blocked }: RouteRequest): RouteOutput {
  const decision = routeDecision(lines.accounts, usages, now, nextLocalMidnight(zone, now), ineligible, blocked);
  return withExplanation(routeDecisionLine(lines, decision), [choiceText(decision, zone, usages), skippedText(decision.skipped, now, zone, lines, usages)]);
}

function explained(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], request: RouteRequest): RouteOutput {
  switch (request.mode) {
    case 'high':
      return explainHigh(lines, usages, ineligible, request);
    case 'headroom':
      return explainHeadroom(lines, usages, ineligible, request);
    default:
      return assertNever(request.mode);
  }
}

function headroomLine(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], { now, zone, blocked }: RouteRequest): string {
  return routeLine(lines, usages, now, nextLocalMidnight(zone, now), ineligible, blocked);
}

function lineFor(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], request: RouteRequest): string {
  switch (request.mode) {
    case 'high':
      return highRouteLine(lines, usages, request.now, ineligible, request.blocked);
    case 'headroom':
      return headroomLine(lines, usages, ineligible, request);
    default:
      return assertNever(request.mode);
  }
}

export function renderRoute(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], request: RouteRequest): RouteOutput {
  if (request.why === true) return explained(lines, usages, ineligible, request);
  const line = lineFor(lines, usages, ineligible, request);
  return { out: `${line}\n`, err: '', code: line === NO_ROUTE ? 1 : 0 };
}

export function renderRoutesFault({ path, problem }: RoutesFault): RouteOutput {
  return { out: '', err: `dandelion: routes file ${path}: ${problem}\n`, code: 2 };
}

export type SnapshotRequest = { now: string; zone: string } & Blocks;

function statusFields(usage: ProviderUsage): Record<string, unknown> {
  if (usage.status !== 'ok') return { reason: usage.reason };
  return { balance: usage.balance, snapshotAt: usage.snapshotAt, note: usage.note };
}

function windowEntry(window: UsageWindow, now: string): Record<string, unknown> {
  const { label, kind, usedPct, resetsAt } = window;
  return { label, kind, usedPct: Math.round(usedPct), resetsAt, projectedFullAt: projectFull(window, now) };
}

function providerEntry(usage: ProviderUsage, ineligible: string[], now: string): Record<string, unknown> {
  return {
    id: usage.id,
    displayName: usage.displayName,
    status: usage.status,
    planLabel: usage.planLabel,
    eligible: !ineligible.includes(usage.id),
    windows: usage.windows.map((window) => windowEntry(window, now)),
    ...statusFields(usage),
    fetchedAt: usage.fetchedAt
  };
}

function routeFields(routes: Routes, usages: ProviderUsage[], ineligible: string[], { now, zone, blocked }: SnapshotRequest): Record<string, unknown> {
  const { lines, fault } = routes;
  if (fault !== undefined) return { route: null, routeHigh: null, routesError: `${fault.path}: ${fault.problem}` };
  return { route: routeLine(lines, usages, now, nextLocalMidnight(zone, now), ineligible, blocked), routeHigh: highRouteLine(lines, usages, now, ineligible, blocked) };
}

export function renderSnapshot(routes: Routes, usages: ProviderUsage[], ineligible: string[], request: SnapshotRequest): string {
  return JSON.stringify({
    generatedAt: request.now,
    providers: usages.map((usage) => providerEntry(usage, ineligible, request.now)),
    ...routeFields(routes, usages, ineligible, request)
  });
}

const ROUTES_ERROR = 'routes file error';

function listedUsages(usages: ProviderUsage[]): { id: string; worst: number }[] {
  return usages
    .filter((usage) => usage.status === 'ok' && usage.windows.length > 0)
    .map(({ id, windows }) => ({ id, worst: Math.round(Math.max(...windows.map(({ usedPct }) => usedPct))) }));
}

function routePart(routes: Routes, usages: ProviderUsage[], ineligible: string[], request: SnapshotRequest): string {
  const { lines, fault } = routes;
  return fault === undefined ? headroomLine(lines, usages, ineligible, { ...request, mode: 'headroom' }) : ROUTES_ERROR;
}

export function renderLine(routes: Routes, usages: ProviderUsage[], ineligible: string[], request: SnapshotRequest): string {
  const segments = listedUsages(usages).map(({ id, worst }) => `${id} ${percent(worst)}`).join(' · ');
  return `${[segments, `→ ${routePart(routes, usages, ineligible, request)}`].filter((part) => part !== '').join(' ')}\n`;
}

export function renderWaybar(routes: Routes, usages: ProviderUsage[], ineligible: string[], request: SnapshotRequest): string {
  const listed = listedUsages(usages);
  const worst = Math.max(0, ...listed.map((entry) => entry.worst));
  return `${JSON.stringify({
    text: routePart(routes, usages, ineligible, request),
    tooltip: listed.map(({ id, worst: used }) => `${id} ${percent(used)}`).join('\n'),
    class: usageClass(worst),
    percentage: worst
  })}\n`;
}

export type SeatsOutputRequest = SeatsRequest & { now: string; zone: string; json: boolean; why: boolean } & Blocks;

function skipText({ text, backAt }: SeatSkip, now: string, zone: string): string {
  return `${text}${backText(backAt, now, zone)}`;
}

function seatsWindow({ label, kind, usedPct, resetsAt }: UsageWindow): Record<string, unknown> {
  return { label, kind, usedPct: Math.round(usedPct), resetsAt };
}

function skipEntry(skip: SeatSkip | null, now: string, zone: string): Record<string, unknown> | null {
  return skip === null ? null : { reason: skip.reason, text: skipText(skip, now, zone), backAt: skip.backAt ?? null };
}

function seatsAccountEntry(account: SeatAccount, { now, zone }: SeatsOutputRequest): Record<string, unknown> {
  return { ...account, skip: skipEntry(account.skip, now, zone), windows: account.windows.map(seatsWindow) };
}

function seatsJson({ trip, seats, accounts }: SeatsDecision, request: SeatsOutputRequest): string {
  const object = { generatedAt: request.now, mode: request.mode, requested: request.requested, trip, seats, accounts: accounts.map((account) => seatsAccountEntry(account, request)) };
  return `${JSON.stringify(object)}\n`;
}

function skipLines(accounts: SeatAccount[], { why, now, zone }: SeatsOutputRequest): string[] {
  if (!why) return [];
  return accounts.flatMap(({ id, skip }) => (skip === null ? [] : [`# skip ${id}: ${skipText(skip, now, zone)}`]));
}

function seatsText({ seats, accounts }: SeatsDecision, request: SeatsOutputRequest): string {
  const lines = seats.length === 0 ? [NO_ROUTE] : seats.map((seat) => seat.line);
  return `${[...lines, ...skipLines(accounts, request)].join('\n')}\n`;
}

export function renderSeats(lines: RouteLines, usages: ProviderUsage[], ineligible: string[], request: SeatsOutputRequest): RouteOutput {
  const decision = seatsDecision(lines, usages, request, ineligible, request.now, nextLocalMidnight(request.zone, request.now), request.blocked);
  const out = request.json ? seatsJson(decision, request) : seatsText(decision, request);
  return { out, err: '', code: decision.seats.length === 0 ? 1 : 0 };
}

function accountJsonEntry({ id, driver, home, limit, swarm }: AccountConfig): Record<string, unknown> {
  return { id, driver, home: home ?? null, limit: limit ?? null, swarm: swarm ?? true };
}

function accountTextLine({ id, driver, home }: AccountConfig): string {
  return home === undefined ? `${id} ${driver}` : `${id} ${driver} ${home}`;
}

export function renderAccounts(accounts: readonly AccountConfig[], json: boolean): RouteOutput {
  const out = json ? `${JSON.stringify({ accounts: accounts.map(accountJsonEntry) })}\n` : `${accounts.map(accountTextLine).join('\n')}\n`;
  return { out, err: '', code: 0 };
}
