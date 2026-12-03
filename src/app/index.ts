import { execFile, spawn, type ChildProcess, type ChildProcessByStdio, type ExecException } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { constants as osConstants, homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough, pipeline, type Readable, type Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  probeClaudeStatus,
  probeCursorStatus,
  probeOpenAiStatus,
  freshKiloBalance,
  providerProbes,
  type CommandRunner,
  type CommandRunnerResult,
  type Fetcher,
  type FileReader,
  type LaunchedProcess,
  type Launcher,
  type ProbeIo,
  type ProviderProbe,
  type RpcChild,
  type RpcSpawner,
  type RunFailure
} from '../probes/index.ts';
import {
  limitsOf,
  openEligibility,
  openHidden,
  openHistory,
  openRoutes,
  openUsageSnapshot,
  renderAccounts,
  renderDashboard,
  renderRoute,
  renderRoutesFault,
  renderSeats,
  renderLine,
  renderWaybar,
  renderSnapshot,
  openView,
  swarmOf,
  type AccountConfig,
  type Block,
  type ClaudeStatus,
  type Driver,
  type Eligibility,
  type Hidden,
  type View,
  type History,
  type ProviderUsage,
  type RouteOutput,
  type RouteRequest,
  type Snapshot,
  type SnapshotRequest,
  type Routes,
  type RoutesFault,
  type RoutesFile,
  type StateFile
} from '../render/index.ts';
import { openClipboard, type CommandTry } from './clipboard.ts';
import { accountsRefusing, extraArgs, headlessLaunchOf, launchOf, parseHeadlessArgs, promptProblem, type HeadlessArgs, type HeadlessExit, type HeadlessLaunch, type HeadlessSpawner, type Launch, type Prompt, type RunSpawner } from './launch.ts';
import { hitAccountProblem, parseHitArgs, type HitArgs } from './hit.ts';
import { blockedUntil, reportedUntil } from './limit-hit.ts';
import { parseSeatsArgs, seatsAccountProblem, type SeatsArgs } from './seats.ts';
import { startLive, type FixRunner, type Keyboard, type Notifier, type Screen } from './live.ts';

export type { ProbeIo } from '../probes/index.ts';
export type { RouteMode, RouteOutput } from '../render/index.ts';
export type { Keyboard, Screen } from './live.ts';
export type { HeadlessSpawner, RunSpawner } from './launch.ts';
export { isMaxAge } from './launch.ts';

export type JsonOutput = { out: string; err: string };

type Stop = () => Promise<void>;

const KILL_GRACE_MS = 5000;
const liveStops = new Set<Stop>();
const registry: { closed?: boolean } = {};

function tracked(stop: Stop): Stop {
  const untracked: Stop = () => {
    liveStops.delete(untracked);
    return stop();
  };
  liveStops.add(untracked);
  if (registry.closed) void untracked();
  return untracked;
}

async function stopChildren(): Promise<void> {
  registry.closed = true;
  await Promise.all([...liveStops].map((stop) => stop()));
}

function wasKilledByTimeout(error: ExecException): boolean {
  return error.killed === true;
}

function failureOf(error: ExecException): RunFailure {
  if (error.code === 'ENOENT') return 'missing';
  if (wasKilledByTimeout(error)) return 'timeout';
  return 'exit';
}

function toRunnerResult(error: ExecException | null, stdout: string, stderr: string): CommandRunnerResult {
  if (!error) return { stdout, stderr };
  return { stdout, stderr, failure: failureOf(error) };
}

function settleHard(child: ChildProcess, settle: (result: CommandRunnerResult) => void): void {
  child.kill('SIGKILL');
  child.stdout?.destroy();
  child.stderr?.destroy();
  settle({ stdout: '', stderr: '', failure: 'timeout' });
}

const realCommandRunner: CommandRunner = {
  run(command, args, timeoutMs, env) {
    return new Promise((resolve) => {
      const child = execFile(command, args, { timeout: timeoutMs, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
        clearTimeout(deadline);
        liveStops.delete(stop);
        resolve(toRunnerResult(error, stdout, stderr));
      });
      const deadline = setTimeout(() => settleHard(child, resolve), timeoutMs + KILL_GRACE_MS);
      const exited = exitOf(child);
      const stop = tracked(() => signalUntil(child, exited));
    });
  }
};

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function exitOf(child: ChildProcess): Promise<unknown> {
  return once(child, 'exit').catch(() => undefined);
}

async function signalUntil(child: ChildProcess, exited: Promise<unknown>, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  const escalation = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
  child.kill(signal);
  await exited;
  clearTimeout(escalation);
}

function terminate(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  return hasExited(child) ? Promise.resolve() : signalUntil(child, exitOf(child), signal);
}

function logFileIn(logDir: string): string {
  return join(logDir, 'web.log');
}

function removeLogDir(logDir: string): void {
  rmSync(logDir, { recursive: true, force: true });
}

function readLog(logDir: string): Promise<string> {
  return readFile(logFileIn(logDir), 'utf8').catch(() => '');
}

function launchedProcess(child: ChildProcess, logDir: string): LaunchedProcess {
  return {
    output: () => readLog(logDir),
    hasExited: () => hasExited(child),
    stop: tracked(async () => {
      await terminate(child);
      removeLogDir(logDir);
    })
  };
}

function spawnLoggingTo(logDir: string, command: string, args: string[]): ChildProcess {
  const log = openSync(logFileIn(logDir), 'w');
  const child = spawn(command, args, { stdio: ['ignore', log, log] });
  closeSync(log);
  return child;
}

const realLauncher: Launcher = {
  launch(command, args) {
    const logDir = mkdtempSync(join(tmpdir(), 'dandelion-kimi-'));
    const child = spawnLoggingTo(logDir, command, args);
    const launched = launchedProcess(child, logDir);
    return new Promise((resolve) => {
      child.once('spawn', () => resolve(launched));
      child.on('error', () => {
        removeLogDir(logDir);
        resolve(undefined);
      });
    });
  }
};

function rpcChild(child: ChildProcessByStdio<Writable, Readable, null>): RpcChild {
  const exited = exitOf(child);
  const input = new PassThrough();
  pipeline(input, child.stdin, () => undefined);
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    lines: { [Symbol.asyncIterator]: () => lines },
    send: (message) => input.write(`${message}\n`),
    stop: tracked(async () => {
      if (!hasExited(child)) await signalUntil(child, exited);
    })
  };
}

const realSpawner: RpcSpawner = {
  spawn: (command, args, env) => rpcChild(spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ...env } }))
};

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'TimeoutError';
}

async function fetchWithin(url: string, init: RequestInit, timeoutMs: number): ReturnType<Fetcher['get']> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    return { failure: isTimeout(error) ? 'timeout' : 'network' };
  }
}

const realFetcher: Fetcher = {
  get: (url, headers, timeoutMs) => fetchWithin(url, { headers }, timeoutMs),
  post: (url, headers, body, timeoutMs) => fetchWithin(url, { method: 'POST', headers, body }, timeoutMs)
};

const realReader: FileReader = {
  homeDir: homedir,
  read: (path) => readFile(path, 'utf8').catch(() => undefined),
  isDirectory: (path) => stat(path).then((info) => info.isDirectory(), () => false)
};

export const realIo: ProbeIo = { runner: realCommandRunner, launcher: realLauncher, fetcher: realFetcher, reader: realReader, spawner: realSpawner };

function realPath(path: string): string | undefined {
  return existsSync(path) ? realpathSync(path) : undefined;
}

export function isEntryFile(moduleUrl: string, argv1: string): boolean {
  return realPath(argv1) === realPath(fileURLToPath(moduleUrl));
}

function disabledIds(env: Record<string, string | undefined>): string[] {
  const value = 'DANDELION_DISABLE' in env ? env['DANDELION_DISABLE'] : undefined;
  return (value ?? '').split(',').map((id) => id.trim()).filter((id) => id !== '');
}

function accountsOf(routes: Routes): AccountConfig[] {
  return routes.lines?.accounts ?? [];
}

function enabledAccounts(accounts: readonly AccountConfig[], env: Record<string, string | undefined>): AccountConfig[] {
  const disabled = new Set(disabledIds(env));
  return accounts.filter(({ id }) => !disabled.has(id));
}

function enabledProbes(io: ProbeIo, env: Record<string, string | undefined>, accounts: readonly AccountConfig[]): ProviderProbe[] {
  return providerProbes(io, env, enabledAccounts(accounts, env));
}

export function disableWarning(env: Record<string, string | undefined>): string {
  const requested = disabledIds(env);
  if (requested.length === 0) return '';
  const { lines } = routesOf(env);
  if (lines === undefined) return '';
  const known = new Set(lines.accounts.map(({ id }) => id));
  const unknown = new Set(requested.filter((id) => !known.has(id)));
  return [...unknown].map((id) => `dandelion: DANDELION_DISABLE: unknown provider ${id}\n`).join('');
}

function probeOnce(io: ProbeIo, env: Record<string, string | undefined>, accounts: readonly AccountConfig[], now: string) {
  return Promise.all(enabledProbes(io, env, accounts).map(({ probe }) => probe(now)));
}

function readText(path: string): string {
  return String(readFileSync(path));
}

function renameOver(path: string, text: string): boolean {
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  try {
    writeFileSync(temp, text);
    renameSync(temp, path);
    return true;
  } catch {
    rmSync(temp, { force: true });
    return false;
  }
}

function replaceFile(path: string, text: string): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch {
    return false;
  }
  return renameOver(path, text);
}

const realStateFile: StateFile = { read: readText, replace: replaceFile };

function eligibilityOf(io: ProbeIo, env: Record<string, string | undefined>): Eligibility {
  return openEligibility(env, io.reader.homeDir(), realStateFile);
}

function withBlocks<T extends { now: string }>(request: T, eligibility: Eligibility): T & { blocked: Block[] } {
  return { ...request, blocked: eligibility.blocked(request.now) };
}

function hiddenOf(io: ProbeIo, env: Record<string, string | undefined>): Hidden {
  return openHidden(env, io.reader.homeDir(), realStateFile);
}

function viewOf(io: ProbeIo, env: Record<string, string | undefined>): View {
  return openView(env, io.reader.homeDir(), realStateFile);
}

function historyOf(io: ProbeIo, env: Record<string, string | undefined>): History {
  return openHistory(env, io.reader.homeDir(), realStateFile);
}

function snapshotOf(io: ProbeIo, env: Record<string, string | undefined>): Snapshot<ProviderUsage> {
  return openUsageSnapshot(env, io.reader.homeDir(), realStateFile);
}

const SHIPPED_ROUTES = fileURLToPath(new URL('../../routes.json', import.meta.url));
const realRoutesFile: RoutesFile = { read: readText };

function routesOf(env: Record<string, string | undefined>): Routes {
  return openRoutes(env, SHIPPED_ROUTES, realRoutesFile);
}

export function routesWarning(env: Record<string, string | undefined>): string {
  const { fault } = routesOf(env);
  return fault === undefined ? '' : renderRoutesFault(fault).err;
}

export async function runApp(io: ProbeIo, env: Record<string, string | undefined>, now: string, maxAge?: number): Promise<string> {
  const routes = routesOf(env);
  const usages = await cachedUsages(io, env, accountsOf(routes), { now, maxAge });
  const noColor = env['NO_COLOR'] !== undefined;
  return renderDashboard(usages, noColor, now, eligibilityOf(io, env).ineligible(), processZone(), limitsOf(routes.lines), routes.lines?.accounts);
}

export type CachedRouteRequest = RouteRequest & { maxAge?: number };

function recentUsages(io: ProbeIo, env: Record<string, string | undefined>, accounts: readonly AccountConfig[], request: { now: string; maxAge?: number }): ProviderUsage[] | undefined {
  if (request.maxAge === undefined) return undefined;
  const ids = enabledAccounts(accounts, env).map(({ id }) => id);
  return snapshotOf(io, env).fresh(ids, request.now, request.maxAge);
}

async function cachedUsages(io: ProbeIo, env: Record<string, string | undefined>, accounts: readonly AccountConfig[], request: { now: string; maxAge?: number }): Promise<ProviderUsage[]> {
  if (accounts.length === 0) return [];
  return recentUsages(io, env, accounts, request) ?? (await probeOnce(io, env, accounts, request.now));
}

export async function runRoute(io: ProbeIo, env: Record<string, string | undefined>, request: CachedRouteRequest): Promise<RouteOutput> {
  const { lines, fault } = routesOf(env);
  if (fault !== undefined) return renderRoutesFault(fault);
  const usages = await cachedUsages(io, env, lines.accounts, request);
  const eligibility = eligibilityOf(io, env);
  return renderRoute(lines, usages, eligibility.ineligible(), withBlocks(request, eligibility));
}

export type Clock = { now: string; zone: string };

function seatError(problem: string): RouteOutput {
  return { out: '', err: `dandelion: seats: ${problem}\n`, code: 2 };
}

async function seatedOutput(io: ProbeIo, env: Record<string, string | undefined>, lines: NonNullable<Routes['lines']>, args: SeatsArgs, clock: Clock): Promise<RouteOutput> {
  const problem = seatsAccountProblem(args, lines.accounts.map(({ id }) => id));
  if (problem !== undefined) return seatError(problem);
  const usages = await cachedUsages(io, env, lines.accounts, { now: clock.now, maxAge: args.maxAge });
  const eligibility = eligibilityOf(io, env);
  return renderSeats(lines, usages, eligibility.ineligible(), withBlocks({ ...args, ...clock }, eligibility));
}

export async function runSeats(io: ProbeIo, env: Record<string, string | undefined>, args: string[], clock: Clock): Promise<RouteOutput> {
  const parsed = parseSeatsArgs(args);
  if (parsed.problem !== undefined) return seatError(parsed.problem);
  const { lines, fault } = routesOf(env);
  return fault === undefined ? seatedOutput(io, env, lines, parsed.args, clock) : renderRoutesFault(fault);
}

function sessionOutput(path: string | undefined): string {
  try {
    return path === undefined ? '' : readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function heldOutput(eligibility: Eligibility, account: string, now: string): RouteOutput {
  const held = eligibility.blocked(now).find(({ id }) => id === account) as Block;
  return { out: `${account} hit its limit; not routed until ${held.until}\n`, err: '', code: 0 };
}

function hitError(problem: string): RouteOutput {
  return { out: '', err: `dandelion: hit: ${problem}\n`, code: 2 };
}

function recordHit(io: ProbeIo, env: Record<string, string | undefined>, { account, output }: HitArgs, clock: Clock): RouteOutput {
  const eligibility = eligibilityOf(io, env);
  if (eligibility.block(account, reportedUntil(account, sessionOutput(output), clock), clock.now)) return heldOutput(eligibility, account, clock.now);
  return { out: '', err: `dandelion: hit: cannot save the block for ${account}\n`, code: 1 };
}

function checkedHit(io: ProbeIo, env: Record<string, string | undefined>, lines: NonNullable<Routes['lines']>, args: HitArgs, clock: Clock): RouteOutput {
  const problem = hitAccountProblem(args, lines.accounts.map(({ id }) => id));
  return problem === undefined ? recordHit(io, env, args, clock) : hitError(problem);
}

export function runHit(io: ProbeIo, env: Record<string, string | undefined>, args: string[], clock: Clock): RouteOutput {
  const parsed = parseHitArgs(args);
  if (parsed.problem !== undefined) return hitError(parsed.problem);
  const { lines, fault } = routesOf(env);
  return fault === undefined ? checkedHit(io, env, lines, parsed.args, clock) : renderRoutesFault(fault);
}

function accountArgProblem(arg: string): string | undefined {
  if (arg === '--json') return undefined;
  return arg.startsWith('-') ? `unknown option ${arg}` : `unexpected argument ${arg}`;
}

export function runAccounts(env: Record<string, string | undefined>, args: string[]): RouteOutput {
  const problem = args.map(accountArgProblem).find((each) => each !== undefined);
  if (problem !== undefined) return { out: '', err: `dandelion: accounts: ${problem}\n`, code: 2 };
  const { lines, fault } = routesOf(env);
  return fault === undefined ? renderAccounts(lines.accounts, args.includes('--json')) : renderRoutesFault(fault);
}

type Rendered = (routes: Routes, usages: ProviderUsage[], ineligible: string[], request: SnapshotRequest) => string;

async function runSnapshot(render: Rendered, io: ProbeIo, env: Record<string, string | undefined>, request: SnapshotRequest & { maxAge?: number }): Promise<JsonOutput> {
  const routes = routesOf(env);
  const usages = await cachedUsages(io, env, accountsOf(routes), request);
  const err = routes.fault === undefined ? '' : renderRoutesFault(routes.fault).err;
  const eligibility = eligibilityOf(io, env);
  return { out: render(routes, usages, eligibility.ineligible(), withBlocks(request, eligibility)), err };
}

export function runJson(io: ProbeIo, env: Record<string, string | undefined>, request: SnapshotRequest & { maxAge?: number }): Promise<JsonOutput> {
  return runSnapshot((...args) => `${renderSnapshot(...args)}\n`, io, env, request);
}

export function runLine(io: ProbeIo, env: Record<string, string | undefined>, request: SnapshotRequest & { maxAge?: number }): Promise<JsonOutput> {
  return runSnapshot(renderLine, io, env, request);
}

export function runWaybar(io: ProbeIo, env: Record<string, string | undefined>, request: SnapshotRequest & { maxAge?: number }): Promise<JsonOutput> {
  return runSnapshot(renderWaybar, io, env, request);
}

export const realNotifier: Notifier = {
  notify: (text) => execFile('notify-send', ['--app-name=dandelion', 'dandelion', text], () => undefined)
};

function statusOf(code: number | null, signal: NodeJS.Signals | null): number {
  return code ?? 128 + osConstants.signals[signal as NodeJS.Signals];
}

const foreground: { child?: ChildProcess } = {};

export const realRunSpawner: RunSpawner & FixRunner = {
  spawn({ command, args, env }) {
    return new Promise((resolve) => {
      const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
      foreground.child = child;
      child.once('error', () => resolve('missing'));
      child.once('close', (code, signal) => {
        foreground.child = undefined;
        resolve(statusOf(code, signal));
      });
    });
  },
  terminate(signal) {
    const { child } = foreground;
    return child === undefined ? Promise.resolve() : terminate(child, signal);
  }
};

const FORWARDED: NodeJS.Signals[] = ['SIGTERM', 'SIGHUP'];

function ignoreInterrupt(): void {
  return undefined;
}

function forwarderOf(signal: NodeJS.Signals): () => void {
  return () => {
    foreground.child?.kill(signal);
  };
}

export const realRunLauncher: RunSpawner = {
  async spawn(launch) {
    process.on('SIGINT', ignoreInterrupt);
    const forwarders = FORWARDED.map((signal) => [signal, forwarderOf(signal)] as const);
    forwarders.forEach(([signal, forward]) => process.on(signal, forward));
    try {
      return await realRunSpawner.spawn(launch);
    } finally {
      process.off('SIGINT', ignoreInterrupt);
      forwarders.forEach(([signal, forward]) => process.off(signal, forward));
    }
  }
};

export type RunOutput = { err: string; code: number };

function missingCommand(command: string): RunOutput {
  return { err: `dandelion: ${command}: command not found\n`, code: 127 };
}

const KILO_BALANCE_FLOOR = 10;

function isKiloLaunch(request: CachedRouteRequest, routed: RouteOutput): boolean {
  return request.mode === 'headroom' && routed.code === 0 && routed.out.trimEnd().endsWith(' kilo');
}

function launchableKilo(balance: number | undefined): boolean {
  return balance !== undefined && balance > KILO_BALANCE_FLOOR;
}

async function authorizedRoute(io: ProbeIo, env: Record<string, string | undefined>, request: CachedRouteRequest, lines: NonNullable<Routes['lines']>, usages: ProviderUsage[]): Promise<RouteOutput> {
  const eligibility = eligibilityOf(io, env);
  const ineligible = eligibility.ineligible();
  const blocked = withBlocks(request, eligibility);
  const routed = renderRoute(lines, usages, ineligible, blocked);
  if (!isKiloLaunch(request, routed)) return routed;
  const balance = await freshKiloBalance(io.runner);
  if (launchableKilo(balance)) return routed;
  return renderRoute(lines, usages.filter(({ id }) => id !== 'kilo'), ineligible, blocked);
}

export async function runRun(io: ProbeIo, env: Record<string, string | undefined>, request: CachedRouteRequest, args: string[], spawner: RunSpawner): Promise<RunOutput> {
  const { lines, fault } = routesOf(env);
  if (fault !== undefined) return faultOutput(fault);
  const routed = await authorizedRoute(io, env, request, lines, await cachedUsages(io, env, lines.accounts, request));
  if (routed.code !== 0) return { err: 'none\n', code: routed.code };
  const launch = launchOf(routed.out.trimEnd(), extraArgs(args), env, io.reader.homeDir());
  const status = await spawner.spawn(launch);
  return status === 'missing' ? missingCommand(launch.command) : { err: '', code: status };
}

const HEADLESS_SIGNALS: NodeJS.Signals[] = ['SIGTERM', 'SIGHUP', 'SIGINT'];
const TIMEOUT_STATUS = 124;
const LIMIT_STATUS = 75;
const TAIL_BYTES = 1024 * 1024;
const STREAM_GRACE_MS = 5000;
const RELAYS = [process.stdout, process.stderr];

type Tail = { chunks: Buffer[]; bytes: number };

function stdinOf(path: string | undefined): 'ignore' | number {
  return path === undefined ? 'ignore' : openSync(path, 'r');
}

function closeInput(input: 'ignore' | number): void {
  if (input !== 'ignore') closeSync(input);
}

function deadlineOf(child: ChildProcess, timeoutMs: number | undefined, timer: { timedOut: boolean }): NodeJS.Timeout | undefined {
  if (timeoutMs === undefined) return undefined;
  return setTimeout(() => {
    timer.timedOut = true;
    void terminate(child);
  }, timeoutMs);
}

function supervised(child: ChildProcess, timeoutMs: number | undefined): Promise<number | 'missing' | 'timeout'> {
  const forwarders = HEADLESS_SIGNALS.map((signal) => [signal, () => child.kill(signal)] as const);
  forwarders.forEach(([signal, forward]) => process.on(signal, forward));
  const timer = { timedOut: false };
  const deadline = deadlineOf(child, timeoutMs, timer);
  return new Promise((resolveStatus) => {
    const finish = (status: number | 'missing' | 'timeout') => {
      clearTimeout(deadline);
      forwarders.forEach(([signal, forward]) => process.off(signal, forward));
      resolveStatus(status);
    };
    child.once('error', () => finish('missing'));
    child.once('close', (code, signal) => finish(timer.timedOut ? 'timeout' : statusOf(code, signal)));
  });
}

function dropOldest(tail: Tail): void {
  const [oldest] = tail.chunks;
  tail.chunks.shift();
  tail.bytes -= oldest.length;
}

function keep(tail: Tail, chunk: Buffer): void {
  tail.chunks.push(chunk);
  tail.bytes += chunk.length;
  while (tail.bytes - tail.chunks[0].length >= TAIL_BYTES) dropOldest(tail);
}

function relayed(from: Readable, to: Writable): Tail {
  const tail: Tail = { chunks: [], bytes: 0 };
  const stopReading = () => from.destroy();
  to.once('error', stopReading);
  from.once('close', () => {
    to.off('error', stopReading);
    from.unpipe(to);
  });
  from.on('data', (chunk: Buffer) => keep(tail, chunk));
  from.pipe(to, { end: false });
  return tail;
}

function textOf(tail: Tail): string {
  return Buffer.concat(tail.chunks).toString('utf8');
}

function pipedStreams(child: ChildProcess): Readable[] {
  return [child.stdout, child.stderr].filter((stream): stream is Readable => stream !== null);
}

function releaseAfterExit(child: ChildProcess, streams: Readable[]): void {
  child.once('exit', () => {
    const release = setTimeout(() => streams.forEach((stream) => stream.destroy()), STREAM_GRACE_MS);
    child.once('close', () => clearTimeout(release));
  });
}

export const realHeadlessSpawner: HeadlessSpawner = {
  async spawn({ command, args, env, cwd, stdin, timeoutMs }) {
    const input = stdinOf(stdin);
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: [input, 'pipe', 'pipe'] });
    closeInput(input);
    const streams = pipedStreams(child);
    const [out, err] = streams.map((stream, index) => relayed(stream, RELAYS[index]));
    releaseAfterExit(child, streams);
    const status = await supervised(child, timeoutMs);
    return { status, stdout: textOf(out), stderr: textOf(err), endedAt: new Date().toISOString() };
  }
};

type HeadlessPlan = HeadlessArgs & { lines: NonNullable<Routes['lines']>; prompt: Prompt };

type Prepared = { plan: HeadlessPlan; output?: undefined } | { plan?: undefined; output: RunOutput };

const NOT_ROUTED: RunOutput = { err: 'none\n', code: 1 };
const KILO_REFUSED: RunOutput = { err: `dandelion: kilo balance at or below $${KILO_BALANCE_FLOOR}\n`, code: 1 };

function usageOutput(problem: string): RunOutput {
  return { err: `dandelion: run: ${problem}\n`, code: 2 };
}

function faultOutput(fault: RoutesFault): RunOutput {
  return { err: renderRoutesFault(fault).err, code: 2 };
}

function readPrompt(path: string): Prompt | undefined {
  try {
    const bytes = readFileSync(path);
    return { path: resolve(path), text: bytes.toString('utf8'), bytes: bytes.length };
  } catch {
    return undefined;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function preparedInputs(args: HeadlessArgs, lines: HeadlessPlan['lines']): Prepared {
  const prompt = readPrompt(args.promptFile);
  if (prompt === undefined) return { output: usageOutput(`prompt file ${args.promptFile} cannot be read`) };
  return isDirectory(args.cwd) ? { plan: { ...args, cwd: resolve(args.cwd), lines, prompt } } : { output: usageOutput(`--cwd ${args.cwd} is not a directory`) };
}

function prepareHeadless(env: Record<string, string | undefined>, args: string[]): Prepared {
  const parsed = parseHeadlessArgs(args);
  if (parsed.problem !== undefined) return { output: usageOutput(parsed.problem) };
  const { lines, fault } = routesOf(env);
  return fault === undefined ? preparedInputs(parsed.args, lines) : { output: faultOutput(fault) };
}

type HeadlessRoute = { line: string; usages: ProviderUsage[] };

async function headlessRoute(io: ProbeIo, env: Record<string, string | undefined>, plan: HeadlessPlan, clock: Clock): Promise<HeadlessRoute | RunOutput> {
  if (plan.seat !== undefined) return { line: plan.seat, usages: [] };
  const request: CachedRouteRequest = { mode: plan.high ? 'high' : 'headroom', ...clock, maxAge: plan.maxAge };
  const refusing = accountsRefusing(plan.prompt, swarmOf(plan.lines).headless);
  const usages = (await cachedUsages(io, env, plan.lines.accounts, request)).filter(({ id }) => !refusing.includes(id));
  const routed = await authorizedRoute(io, env, request, plan.lines, usages);
  return routed.code === 0 ? { line: routed.out.trimEnd(), usages } : NOT_ROUTED;
}

async function kiloRefused(io: ProbeIo, plan: HeadlessPlan, line: string): Promise<boolean> {
  return plan.seat !== undefined && line.endsWith(' kilo') && !launchableKilo(await freshKiloBalance(io.runner));
}

function statusOutput(status: HeadlessExit['status'], command: string): RunOutput {
  if (status === 'missing') return missingCommand(command);
  return { err: '', code: status === 'timeout' ? TIMEOUT_STATUS : status };
}

function accountOf(routeLine: string): string {
  return routeLine.slice(routeLine.lastIndexOf(' ') + 1);
}

function limitOutput(account: string, until: string): RunOutput {
  return { err: `dandelion: ${account} hit its limit; not routed until ${until}\n`, code: LIMIT_STATUS };
}

function checkedLaunch(base: Launch, plan: HeadlessPlan): HeadlessLaunch | RunOutput {
  const template = swarmOf(plan.lines).headless[base.command];
  if (template === undefined) return usageOutput(`no headless template for ${base.command}`);
  const problem = promptProblem(base.command, template, plan.prompt);
  return problem === undefined ? headlessLaunchOf(base, template, plan.prompt, plan) : usageOutput(problem);
}

type Launching = HeadlessRoute & { io: ProbeIo; plan: HeadlessPlan; eligibility: Eligibility; clock: Clock };

async function refusal({ io, plan, line, eligibility, clock }: Launching): Promise<RunOutput | undefined> {
  const block = eligibility.blocked(clock.now).find(({ id }) => id === accountOf(line));
  if (block !== undefined) return limitOutput(block.id, block.until);
  return (await kiloRefused(io, plan, line)) ? KILO_REFUSED : undefined;
}

function windowsOf(usages: ProviderUsage[], account: string): ProviderUsage['windows'] {
  return usages.find(({ id }) => id === account)?.windows ?? [];
}

function exitOutput(exit: HeadlessExit, command: string, { line, usages, eligibility, clock }: Launching): RunOutput {
  const account = accountOf(line);
  const until = blockedUntil(account, exit, { now: exit.endedAt, zone: clock.zone, windows: windowsOf(usages, account) });
  if (until === undefined) return statusOutput(exit.status, command);
  eligibility.block(account, until, exit.endedAt);
  return limitOutput(account, until);
}

async function launchHeadless(launching: Launching, env: Record<string, string | undefined>, spawner: HeadlessSpawner): Promise<RunOutput> {
  const launch = checkedLaunch(launchOf(launching.line, [], env, launching.io.reader.homeDir()), launching.plan);
  if ('code' in launch) return launch;
  const refused = await refusal(launching);
  return refused ?? exitOutput(await spawner.spawn(launch), launch.command, launching);
}

export async function runHeadless(io: ProbeIo, env: Record<string, string | undefined>, args: string[], clock: Clock, spawner: HeadlessSpawner): Promise<RunOutput> {
  const prepared = prepareHeadless(env, args);
  if (prepared.output !== undefined) return prepared.output;
  const { plan } = prepared;
  const routed = await headlessRoute(io, env, plan, clock);
  return 'line' in routed ? launchHeadless({ ...routed, io, plan, eligibility: eligibilityOf(io, env), clock }, env, spawner) : routed;
}

export function processZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const CLIPBOARD_TIMEOUT_MS = 3000;

const realCommandTry: CommandTry = (command, args, input) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'], timeout: CLIPBOARD_TIMEOUT_MS });
    const fail = () => resolve(false);
    child.on('error', fail);
    child.on('close', (code) => resolve(code === 0));
    child.stdin.on('error', fail);
    child.stdin.end(input);
  });

const DRIVER_STATUS: [Driver, (io: ProbeIo, env: Record<string, string | undefined>) => Promise<ClaudeStatus | undefined>][] = [
  ['codex', probeOpenAiStatus],
  ['cursor', probeCursorStatus]
];

function providerStatusProbes(io: ProbeIo, env: Record<string, string | undefined>, drivers: ReadonlySet<Driver>): Record<string, () => Promise<ClaudeStatus | undefined>> {
  return Object.fromEntries(DRIVER_STATUS.filter(([driver]) => drivers.has(driver)).map(([driver, probe]) => [driver, () => probe(io, env)]));
}

export function runLive(
  io: ProbeIo,
  env: Record<string, string | undefined>,
  keyboard: Keyboard,
  screen: Screen,
  clock?: () => string
): Promise<number> {
  registry.closed = false;
  const routes = routesOf(env);
  const enabled = enabledAccounts(accountsOf(routes), env);
  const drivers = new Set(enabled.map(({ driver }) => driver));
  return startLive({
    probes: providerProbes(io, env, enabled),
    env,
    launchOf: (routeLine) => launchOf(routeLine, [], env, io.reader.homeDir()),
    keyboard,
    signals: process,
    screen,
    stopChildren,
    eligibility: eligibilityOf(io, env),
    hidden: hiddenOf(io, env),
    view: viewOf(io, env),
    history: historyOf(io, env),
    snapshot: snapshotOf(io, env),
    routes,
    zone: processZone(),
    notifier: realNotifier,
    spawner: realRunSpawner,
    statusProbe: drivers.has('claude') ? () => probeClaudeStatus(io, env) : undefined,
    providerStatusProbes: providerStatusProbes(io, env, drivers),
    freshKiloBalance: () => freshKiloBalance(io.runner),
    clipboard: openClipboard({ tryCommand: realCommandTry, write: screen.write.bind(screen) }),
    clock
  });
}
