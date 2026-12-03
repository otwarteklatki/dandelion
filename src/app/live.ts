import type { ProviderProbe } from '../probes/index.ts';
import { NO_ROUTE, ROUTE_FLASH, currentRouteLines, dueReprobes, passedResets, resetKey, isRoutable, nextLocalMidnight, nextSortOrder, notificationEvents, notifyThresholds, orderPanels, renderLiveFrame, renderRoute, type AccountConfig, type SortOrder, type ClaudeStatus, type Eligibility, type Fix, type Flash, type Hidden, type History, type LiveSlot, type LiveView, type Notification, type Routes, type Snapshot, type View } from '../render/index.ts';

export interface Screen {
  write(text: string): unknown;
  rows?: number;
  columns?: number;
  on?(event: 'resize', listener: () => void): unknown;
}

export interface Notifier {
  notify(text: string): unknown;
}

type Launch = { command: string; args: string[]; env: Record<string, string> };

type SignalName = 'SIGINT' | 'SIGTERM' | 'SIGHUP';

export interface FixRunner {
  spawn(launch: Launch): Promise<number | 'missing'>;
  terminate(signal: SignalName): Promise<void>;
}

export type CopyResult = 'command' | 'terminal' | 'failed';

export interface Clipboard {
  copy(text: string): Promise<CopyResult>;
}

interface Signals {
  on(event: SignalName, listener: () => void): unknown;
  off(event: SignalName, listener: () => void): unknown;
}

export interface Keyboard {
  setRawMode(raw: boolean): unknown;
  setEncoding(encoding: 'utf8'): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  pause(): unknown;
  resume(): unknown;
}

type LiveOptions = {
  probes: ProviderProbe[];
  env: Record<string, string | undefined>;
  launchOf(routeLine: string): Launch;
  screen: Screen;
  keyboard: Keyboard;
  signals: Signals;
  stopChildren(): Promise<void>;
  eligibility: Eligibility;
  hidden: Hidden;
  view: View;
  history: History;
  snapshot: Snapshot<NonNullable<LiveSlot['usage']>>;
  routes: Routes;
  zone: string;
  notifier: Notifier;
  clipboard: Clipboard;
  spawner: FixRunner;
  statusProbe?: () => Promise<ClaudeStatus | undefined>;
  providerStatusProbes?: Record<string, () => Promise<ClaudeStatus | undefined>>;
  freshKiloBalance?: () => Promise<number | undefined>;
  clock?: () => string;
};

type Timer = ReturnType<typeof setTimeout>;

type SettledRound = NonNullable<LiveSlot['usage']>[];

type Session = LiveOptions & {
  clock: () => string;
  results: LiveSlot['usage'][];
  lastGood: LiveSlot['lastGood'][];
  seeded: LiveSlot['seeded'][];
  baseline: LiveSlot['lastGood'][];
  inFlight: Set<number>;
  reprobes: Map<number, Promise<unknown>>;
  settled: SettledRound | undefined;
  noColor: boolean;
  refreshMs: number;
  hotMs: number;
  spinner: number;
  footer: boolean;
  showHidden: boolean;
  absoluteResets: boolean;
  sort: SortOrder;
  order: number[];
  compact: boolean;
  why: boolean;
  running?: boolean;
  rounds: number;
  endedAt: number;
  quitting: boolean;
  suspended: boolean;
  launching: boolean;
  selected: number;
  graphing: boolean;
  notified: Set<string>;
  reprobed: Set<string>;
  status?: ClaudeStatus;
  providerStatus: Record<string, ClaudeStatus | undefined>;
  flash?: Flash;
  frameTimer?: Timer;
  refreshTimer?: Timer;
  flashTimer?: Timer;
  done(code: number): void;
  terminators: [SignalName, () => void][];
};

function wallClock(): string {
  return new Date().toISOString();
}

const ENTER_ALTERNATE = '\x1b[?1049h\x1b[?25l';
const CLEAR = '\x1b[H\x1b[2J\x1b[0m';
const LEAVE_ALTERNATE = '\x1b[?25h\x1b[?1049l';
const PENDING_TICK_MS = 100;
const SETTLED_TICK_MS = 1000;
const FLASH_MS = 2000;
const DEFAULT_REFRESH_SECONDS = 300;
const MAX_REFRESH_SECONDS = 2147483;
const HOT_PCT = 80;
const DIGITS_ONLY = /^\d+$/;
const NOT_ROUTABLE = 'not routable (no usage windows)';
const NOT_SAVED = 'routing state not saved';
const HIDDEN_NOT_SAVED = 'hidden state not saved';
const VIEW_NOT_SAVED = 'view state not saved';
const NOTHING_TO_COPY = 'nothing to copy';
const COPY_FAILED = 'copy failed';
const NOTHING_TO_LAUNCH = 'nothing to launch';
const NO_FIX = 'no fix for this panel';

function validSecondsOf(raw: string): number {
  const seconds = DIGITS_ONLY.test(raw) ? Number(raw) : 0;
  return seconds > 0 && seconds <= MAX_REFRESH_SECONDS ? seconds : 0;
}

function refreshSecondsOf(raw: string): number {
  return validSecondsOf(raw) || DEFAULT_REFRESH_SECONDS;
}

function refreshMsOf(env: Record<string, string | undefined>): number {
  return refreshSecondsOf(String(env['DANDELION_REFRESH_SECONDS'])) * 1000;
}

function hotMsOf(env: Record<string, string | undefined>): number {
  const hot = validSecondsOf(String(env['DANDELION_HOT_REFRESH_SECONDS']));
  return Math.min(hot || Infinity, refreshSecondsOf(String(env['DANDELION_REFRESH_SECONDS']))) * 1000;
}

function graphOf(session: Session): NonNullable<LiveView['graph']> {
  const { id } = session.probes[session.selected];
  return { id, samples: session.history.samples(id), usage: session.results[session.selected] };
}

function whyLines(session: Session, settled: SettledRound, lines: NonNullable<Routes['lines']>): [string[], string[]] {
  const now = session.clock();
  const request = { now, zone: session.zone, why: true, blocked: session.eligibility.blocked(now) };
  const [route, high] = (['headroom', 'high'] as const).map((mode) => renderRoute(lines, settled, session.eligibility.ineligible(), { ...request, mode }).out.split('\n').slice(1, -1));
  return [route, high];
}

function whyOf(session: Session): [string[], string[]] | undefined {
  const { lines, fault } = session.routes;
  if (!session.why || session.settled === undefined || fault !== undefined) return undefined;
  return whyLines(session, session.settled, lines);
}

function viewOf(session: Session): LiveView {
  return {
    slots: session.probes.map(({ id }, index) => ({ id, usage: session.results[index], probing: session.inFlight.has(index), seeded: session.seeded[index], lastGood: session.lastGood[index] })),
    spinner: session.spinner,
    refreshing: session.running === true && session.rounds > 1,
    footer: session.footer,
    absoluteResets: session.absoluteResets,
    order: session.order,
    sort: session.sort,
    compact: session.compact,
    why: whyOf(session),
    ineligible: session.eligibility.ineligible(),
    blocked: session.eligibility.blocked(session.clock()),
    hidden: session.hidden.ids(),
    showHidden: session.showHidden,
    zone: session.zone,
    routes: session.routes,
    settled: session.settled,
    selected: session.selected,
    status: session.status,
    providerStatus: session.providerStatus,
    flash: session.flash,
    rows: session.screen.rows,
    columns: session.screen.columns,
    history: session.history,
    graph: session.graphing ? graphOf(session) : undefined
  };
}

function draw(session: Session): void {
  if (session.quitting || session.suspended) return;
  session.screen.write(`${CLEAR}${renderLiveFrame(viewOf(session), session.noColor, session.clock())}`);
}

function redrawOnResize(session: Session): void {
  session.screen.on?.('resize', () => draw(session));
}

function anyPending(session: Session): boolean {
  return session.results.includes(undefined) || session.inFlight.size > 0;
}

function scheduleTick(session: Session): void {
  const delay = anyPending(session) ? PENDING_TICK_MS : SETTLED_TICK_MS;
  session.frameTimer = setTimeout(() => tick(session), delay);
}

function stale(session: Session): boolean {
  return !session.running && Date.parse(session.clock()) - session.endedAt > session.refreshMs;
}

function tick(session: Session): void {
  if (stale(session)) refresh(session);
  session.spinner += 1;
  reprobeAfterReset(session);
  draw(session);
  scheduleTick(session);
}

function notifying(session: Session): boolean {
  return !session.suspended && (session.env['DANDELION_NOTIFY'] ?? '') !== '';
}

function fresh(session: Session, key: string): boolean {
  const isNew = !session.notified.has(key);
  session.notified.add(key);
  return isNew;
}

function eventsOf(session: Session, previous: LiveSlot['usage'], current: LiveSlot['usage']): Notification[] {
  if (!notifying(session) || previous === undefined || current === undefined) return [];
  const now = session.clock();
  return notificationEvents(previous, current, now, (at) => nextLocalMidnight(session.zone, at), notifyThresholds(session.env['DANDELION_NOTIFY_THRESHOLDS']));
}

function send(session: Session, previous: LiveSlot['usage'], current: LiveSlot['usage']): void {
  for (const { key, text } of eventsOf(session, previous, current)) if (fresh(session, key)) session.notifier.notify(text);
}

function announce(session: Session, index: number, current: LiveSlot['usage']): void {
  if (!notifying(session)) return;
  send(session, session.baseline[index], current);
  if (current?.status === 'ok') session.baseline[index] = current;
}

function announceHeldBack(session: Session): void {
  session.probes.forEach((_, index) => announce(session, index, session.lastGood[index]));
}

function reorder(session: Session): void {
  session.order = orderPanels(session.results, session.sort, session.clock());
}

function settle(session: Session, index: number, usage: LiveSlot['usage']): void {
  announce(session, index, usage);
  session.results[index] = usage;
  if (usage?.status === 'ok') session.lastGood[index] = usage;
  session.inFlight.delete(index);
  reorder(session);
  draw(session);
}

function nearTrip(window: NonNullable<LiveSlot['usage']>['windows'][number]): boolean {
  return window.kind === 'rolling' && window.usedPct >= HOT_PCT && window.usedPct < 100;
}

function hot(session: Session): boolean {
  const ineligible = session.eligibility.ineligible();
  return session.results.some((usage) => usage?.status === 'ok' && !ineligible.includes(usage.id) && usage.windows.some(nearTrip));
}

function endRound(session: Session): void {
  session.running = false;
  session.endedAt = Date.parse(session.clock());
  session.inFlight.clear();
  session.settled = session.results.filter((usage) => usage !== undefined);
  session.history.record(session.settled, session.clock());
  session.snapshot.record(session.settled);
  if (session.quitting) return;
  session.refreshTimer = setTimeout(() => refresh(session), hot(session) ? session.hotMs : session.refreshMs);
  draw(session);
}

function fetchStatus(session: Session): void {
  void session.statusProbe?.().then((status) => {
    session.status = status;
    draw(session);
  });
}

function fetchProviderStatus(session: Session, id: string, probe: () => Promise<ClaudeStatus | undefined>): void {
  void probe().then((status) => {
    session.providerStatus[id] = status;
    draw(session);
  });
}

function startRound(session: Session): void {
  session.eligibility.reload();
  fetchStatus(session);
  Object.entries(session.providerStatusProbes ?? {}).forEach(([id, probe]) => fetchProviderStatus(session, id, probe));
  session.running = true;
  session.rounds += 1;
  const now = session.clock();
  session.probes.forEach((_, index) => session.inFlight.add(index));
  const settling = session.probes.map(({ probe }, index) => session.reprobes.get(index) ?? probe(now).then((usage) => settle(session, index, usage)));
  void Promise.allSettled(settling).then(() => endRound(session));
}

function refresh(session: Session): void {
  if (session.running || session.quitting || session.suspended) return;
  clearTimeout(session.refreshTimer);
  startRound(session);
  draw(session);
}

function settlePanel(session: Session, index: number, usage: LiveSlot['usage']): void {
  session.eligibility.reload();
  settle(session, index, usage);
  session.settled = session.results.filter((result) => result !== undefined);
  session.snapshot.record(session.settled);
  draw(session);
}

function panelBusy(session: Session, index: number): boolean {
  return session.running === true || session.quitting || session.suspended || session.inFlight.has(index);
}

function refreshAt(session: Session, index: number): void {
  if (index < 0 || panelBusy(session, index)) return;
  session.inFlight.add(index);
  const reprobe = session.probes[index].probe(session.clock()).then((usage) => settlePanel(session, index, usage)).finally(() => session.reprobes.delete(index));
  session.reprobes.set(index, reprobe);
  draw(session);
}

function refreshPanel(session: Session): void {
  refreshAt(session, session.selected);
}

function reprobeAfterReset(session: Session): void {
  const now = session.clock();
  for (const index of dueReprobes(session.results, now, session.reprobed)) {
    if (panelBusy(session, index)) continue;
    for (const resetsAt of passedResets(session.results[index], now)) session.reprobed.add(resetKey(index, resetsAt));
    refreshAt(session, index);
  }
}

function toggleFooter(session: Session): void {
  session.footer = !session.footer;
  draw(session);
}

function isShown(session: Session, index: number): boolean {
  return session.showHidden || !session.hidden.ids().includes(session.probes[index].id);
}

function shownIndexes(session: Session): number[] {
  return session.order.filter((index) => isShown(session, index));
}

function saveView(session: Session): void {
  if (session.view.save({ sort: session.sort, absoluteResets: session.absoluteResets })) return;
  showFlash(session, ROUTE_FLASH, VIEW_NOT_SAVED);
}

function toggleResetTimes(session: Session): void {
  session.absoluteResets = !session.absoluteResets;
  saveView(session);
  draw(session);
}

function cycleSort(session: Session): void {
  session.sort = nextSortOrder(session.sort);
  reorder(session);
  saveView(session);
  draw(session);
}

function toggleCompact(session: Session): void {
  session.compact = !session.compact;
  draw(session);
}

function toggleWhy(session: Session): void {
  session.why = !session.why;
  draw(session);
}

function moveDown(session: Session): void {
  const shown = shownIndexes(session);
  session.selected = shown[shown.indexOf(session.selected) + 1] ?? session.selected;
  draw(session);
}

function moveUp(session: Session): void {
  const shown = shownIndexes(session);
  session.selected = session.selected < 0 ? (shown.at(-1) ?? -1) : (shown[shown.indexOf(session.selected) - 1] ?? session.selected);
  draw(session);
}

function endFlash(session: Session): void {
  session.flash = undefined;
  draw(session);
}

function showFlash(session: Session, index: number, message: string): void {
  clearTimeout(session.flashTimer);
  session.flash = { index, message };
  session.flashTimer = setTimeout(() => endFlash(session), FLASH_MS);
  draw(session);
}

function saveToggle(session: Session, index: number): void {
  if (session.eligibility.toggle(session.probes[index].id)) draw(session);
  else showFlash(session, index, NOT_SAVED);
}

function okBalance(usage: NonNullable<LiveSlot['usage']>) {
  if (usage.status !== 'ok') return undefined;
  return usage.balance;
}

function kiloToggleProblem(usage: NonNullable<LiveSlot['usage']>): string | undefined {
  const balance = okBalance(usage);
  if (balance?.currency !== '$') return 'not routable (Kilo balance unavailable)';
  if (!(balance.amount > 10)) return `not routable (balance $${balance.amount.toFixed(2)}; must be above $10.00)`;
  return undefined;
}

function toggleKilo(session: Session, index: number, usage: NonNullable<LiveSlot['usage']>): void {
  const problem = kiloToggleProblem(usage);
  if (problem === undefined) saveToggle(session, index);
  else showFlash(session, index, problem);
}

function toggleSettled(session: Session, index: number, usage: NonNullable<LiveSlot['usage']>): void {
  if (session.probes[index].id === 'kilo') return toggleKilo(session, index, usage);
  if (isRoutable(usage)) saveToggle(session, index);
  else showFlash(session, index, NOT_ROUTABLE);
}

function toggleSelected(session: Session): void {
  const usage = session.results[session.selected];
  if (usage !== undefined) toggleSettled(session, session.selected, usage);
}

function neighbour(session: Session, shown: number[], from: number): number {
  const at = session.order.indexOf(from);
  return shown.find((index) => session.order.indexOf(index) >= at) ?? shown.at(-1) ?? -1;
}

function reselect(session: Session): void {
  const shown = shownIndexes(session);
  if (session.selected < 0 || shown.includes(session.selected)) return;
  session.selected = neighbour(session, shown, session.selected);
}

function toggleHidden(session: Session): void {
  if (session.selected < 0) return;
  const index = session.selected;
  if (!session.hidden.toggle(session.probes[index].id)) {
    showFlash(session, index, HIDDEN_NOT_SAVED);
    return;
  }
  reselect(session);
  draw(session);
}

function toggleShowHidden(session: Session): void {
  session.showHidden = !session.showHidden;
  reselect(session);
  draw(session);
}

function openGraph(session: Session): void {
  if (session.selected < 0) session.selected = shownIndexes(session)[0] ?? 0;
  session.graphing = true;
  draw(session);
}

function closeGraph(session: Session): void {
  session.graphing = false;
  draw(session);
}

function toggleGraph(session: Session): void {
  if (session.graphing) closeGraph(session);
  else openGraph(session);
}

function leave(session: Session): void {
  if (session.graphing) closeGraph(session);
  else quitCleanly(session);
}

const COPY_FLASHES: Record<CopyResult, (line: string) => string> = {
  command: (line) => `copied: ${line}`,
  terminal: (line) => `sent to terminal: ${line}`,
  failed: () => COPY_FAILED
};

function copyOutcome(session: Session, line: string, result: CopyResult): void {
  if (!session.quitting) showFlash(session, ROUTE_FLASH, COPY_FLASHES[result](line));
}

function copyLine(session: Session, which: 0 | 1): void {
  session.eligibility.reload();
  const line = currentRouteLines(viewOf(session), session.clock())?.[which];
  if (line === undefined || line === NO_ROUTE) showFlash(session, ROUTE_FLASH, NOTHING_TO_COPY);
  else void session.clipboard.copy(line).then((result) => copyOutcome(session, line, result));
}

function copyRoute(session: Session): void {
  copyLine(session, 0);
}

function copyHigh(session: Session): void {
  copyLine(session, 1);
}

function restoreAfterFix(session: Session): void {
  session.suspended = false;
  if (session.quitting) return;
  announceHeldBack(session);
  session.screen.write(ENTER_ALTERNATE);
  session.keyboard.setRawMode(true);
  session.keyboard.resume();
  draw(session);
  refresh(session);
}

function ignoreInterrupt(): void {
  return undefined;
}

async function runForeground(session: Session, launch: Launch): Promise<number | 'missing'> {
  session.suspended = true;
  session.signals.on('SIGINT', ignoreInterrupt);
  session.screen.write(LEAVE_ALTERNATE);
  session.keyboard.setRawMode(false);
  session.keyboard.pause();
  const status = await session.spawner.spawn(launch);
  session.signals.off('SIGINT', ignoreInterrupt);
  restoreAfterFix(session);
  return status;
}

async function runFix(session: Session, fix: Fix): Promise<void> {
  await runForeground(session, { command: fix.command, args: fix.args, env: fix.env ?? {} });
}

async function runLaunch(session: Session, launch: Launch): Promise<void> {
  const status = await runForeground(session, launch);
  if (status === 'missing' && !session.quitting) showFlash(session, ROUTE_FLASH, `${launch.command}: command not found`);
}

function launchableKilo(balance: number | undefined): boolean {
  return balance !== undefined && balance > 10;
}

function routeAccountOf(line: string): string {
  return line.slice(line.lastIndexOf(' ') + 1);
}

function isKiloId(accounts: readonly AccountConfig[], id: string): boolean {
  return accounts.some((account) => account.id === id && account.driver === 'kilo');
}

function fallbackKiloLine(session: Session, accounts: readonly AccountConfig[]): string {
  const settled = session.settled?.filter(({ id }) => !isKiloId(accounts, id));
  return currentRouteLines({ ...viewOf(session), settled }, session.clock())?.[0] ?? NO_ROUTE;
}

async function authorizedKiloLine(session: Session, line: string, accounts: readonly AccountConfig[]): Promise<string> {
  const balance = await session.freshKiloBalance?.().catch(() => undefined);
  if (launchableKilo(balance)) return line;
  return fallbackKiloLine(session, accounts);
}

async function launchKilo(session: Session, line: string, accounts: readonly AccountConfig[]): Promise<void> {
  try {
    const authorized = await authorizedKiloLine(session, line, accounts);
    if (authorized === NO_ROUTE) showFlash(session, ROUTE_FLASH, NOTHING_TO_LAUNCH);
    else await runLaunch(session, session.launchOf(authorized));
  } finally {
    session.launching = false;
  }
}

function launchAuthorized(session: Session, line: string): void {
  session.launching = true;
  const { accounts } = session.routes.lines as NonNullable<Routes['lines']>;
  if (isKiloId(accounts, routeAccountOf(line))) {
    void launchKilo(session, line, accounts);
    return;
  }
  void runLaunch(session, session.launchOf(line)).finally(() => {
    session.launching = false;
  });
}

function launchLine(session: Session, which: 0 | 1): void {
  session.eligibility.reload();
  const line = currentRouteLines(viewOf(session), session.clock())?.[which];
  if (line === undefined || line === NO_ROUTE) showFlash(session, ROUTE_FLASH, NOTHING_TO_LAUNCH);
  else void launchAuthorized(session, line);
}

function launchRoute(session: Session): void {
  launchLine(session, 0);
}

function launchHigh(session: Session): void {
  launchLine(session, 1);
}

function fixSelected(session: Session): void {
  const index = session.selected;
  if (index < 0) return;
  const fix = session.results[index]?.fix;
  if (fix === undefined) showFlash(session, index, NO_FIX);
  else void runFix(session, fix);
}

function quitCleanly(session: Session): void {
  void quit(session, 0);
}

async function stopForeground(session: Session, signal: SignalName): Promise<void> {
  if (session.suspended) await session.spawner.terminate(signal);
}

async function quit(session: Session, code: number, signal: SignalName = 'SIGTERM'): Promise<void> {
  if (session.quitting) return;
  session.quitting = true;
  clearTimeout(session.frameTimer);
  clearTimeout(session.refreshTimer);
  clearTimeout(session.flashTimer);
  session.screen.write(LEAVE_ALTERNATE);
  session.keyboard.setRawMode(false);
  session.keyboard.pause();
  await stopForeground(session, signal);
  await session.stopChildren();
  for (const [name, listener] of session.terminators) session.signals.off(name, listener);
  session.done(code);
}

const TERMINATION_CODES: [SignalName, number][] = [['SIGTERM', 143], ['SIGHUP', 129]];

function listenForTermination(session: Session): void {
  session.terminators = TERMINATION_CODES.map(([name, code]) => [name, () => void quit(session, code, name)]);
  for (const [name, listener] of session.terminators) session.signals.on(name, listener);
}

const KEYS = new Map<string, (session: Session) => unknown>([
  ['r', refresh],
  ['R', refreshPanel],
  ['\r', refreshPanel],
  ['s', cycleSort],
  ['t', toggleResetTimes],
  ['v', toggleCompact],
  ['w', toggleWhy],
  ['c', copyRoute],
  ['C', copyHigh],
  ['l', launchRoute],
  ['L', launchHigh],
  ['x', fixSelected],
  ['?', toggleFooter],
  ['q', leave],
  ['\x1b', closeGraph],
  ['g', toggleGraph],
  ['\x03', quitCleanly],
  ['j', moveDown],
  ['\x1b[B', moveDown],
  ['k', moveUp],
  ['\x1b[A', moveUp],
  [' ', toggleSelected],
  ['h', toggleHidden],
  ['H', toggleShowHidden]
]);

const ESC = String.fromCharCode(27);
const TOKEN = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]|${ESC}O[\\s\\S]|${ESC}[^[O${ESC}]|[\\s\\S]`, 'gu');

function keysIgnored(session: Session): boolean {
  return session.suspended || session.launching || session.quitting;
}

function press(session: Session, chunk: string): void {
  for (const [key] of chunk.matchAll(TOKEN)) {
    if (keysIgnored(session)) return;
    KEYS.get(key)?.(session);
  }
}

const SEED_MAX_AGE_SECONDS = 24 * 60 * 60;

function seedsOf(options: LiveOptions, now: string): LiveSlot['seeded'][] {
  const entries = options.snapshot.recent(options.probes.map(({ id }) => id), now, SEED_MAX_AGE_SECONDS);
  return entries.map((entry) => (entry?.status === 'ok' ? entry : undefined));
}

export function startLive(options: LiveOptions): Promise<number> {
  return new Promise((done) => {
    const session: Session = {
      ...options,
      clock: options.clock ?? wallClock,
      results: options.probes.map(() => undefined),
      lastGood: options.probes.map(() => undefined),
      seeded: seedsOf(options, (options.clock ?? wallClock)()),
      baseline: options.probes.map(() => undefined),
      inFlight: new Set(),
      reprobes: new Map(),
      settled: undefined,
      noColor: options.env['NO_COLOR'] !== undefined,
      refreshMs: refreshMsOf(options.env),
      hotMs: hotMsOf(options.env),
      spinner: 0,
      footer: false,
      showHidden: false,
      ...options.view.initial(),
      order: options.probes.map((_, index) => index),
      compact: false,
      why: false,
      rounds: 0,
      endedAt: Number.NaN,
      selected: -1,
      graphing: false,
      notified: new Set(),
      providerStatus: {},
      reprobed: new Set(),
      quitting: false,
      suspended: false,
      launching: false,
      terminators: [],
      done
    };
    listenForTermination(session);
    options.screen.write(ENTER_ALTERNATE);
    options.keyboard.setRawMode(true);
    options.keyboard.setEncoding('utf8');
    options.keyboard.on('data', (chunk) => press(session, chunk));
    redrawOnResize(session);
    draw(session);
    startRound(session);
    scheduleTick(session);
  });
}
