#!/usr/bin/env node
import { disableWarning, isEntryFile, processZone, routesWarning, runAccounts, runApp, runJson, runLine, runWaybar, isMaxAge, runLive, runRoute, runHeadless, runHit, runRun, runSeats, realHeadlessSpawner, realIo, realRunLauncher, type Keyboard, type ProbeIo, type RouteMode, type RouteOutput, type Screen } from './app/index.ts';

type Terminal = { isTTY?: boolean };

type Stream = { write(str: string): unknown };

type Streams = { stdout: Stream; stderr: Stream };

type Proc = Streams & {
  argv: string[];
  env: Record<string, string | undefined>;
  stdin: Keyboard & Terminal;
  stdout: Screen & Terminal;
  exit(code: number): void;
};

export async function main(io: ProbeIo, env: Record<string, string | undefined>, streams: Streams, nowStr: string, maxAge?: number): Promise<void> {
  const output = await runApp(io, env, nowStr, maxAge);
  streams.stdout.write(output + '\n');
  streams.stderr.write(routesWarning(env));
}

function routeModeOf(argv: string[]): RouteMode {
  return argv.slice(3).includes('--high') ? 'high' : 'headroom';
}

function maxAgeOf(args: string[]): number | undefined {
  const value = args[args.indexOf('--max-age') + 1];
  return args.includes('--max-age') && isMaxAge(value) ? Number(value) : undefined;
}

function emit(proc: Proc, { out, err, code }: RouteOutput): void {
  proc.stdout.write(out);
  proc.stderr.write(err);
  if (code !== 0) proc.exit(code);
}

async function route(io: ProbeIo, proc: Proc): Promise<void> {
  emit(proc, await runRoute(io, proc.env, { mode: routeModeOf(proc.argv), now: new Date().toISOString(), zone: processZone(), why: proc.argv.slice(3).includes('--why'), maxAge: maxAgeOf(proc.argv.slice(3)) }));
}

async function seats(io: ProbeIo, proc: Proc): Promise<void> {
  emit(proc, await runSeats(io, proc.env, proc.argv.slice(3), { now: new Date().toISOString(), zone: processZone() }));
}

async function hit(io: ProbeIo, proc: Proc): Promise<void> {
  emit(proc, runHit(io, proc.env, proc.argv.slice(3), { now: new Date().toISOString(), zone: processZone() }));
}

async function accounts(_io: ProbeIo, proc: Proc): Promise<void> {
  emit(proc, runAccounts(proc.env, proc.argv.slice(3)));
}

async function json(io: ProbeIo, proc: Proc): Promise<void> {
  const { out, err } = await runJson(io, proc.env, { now: new Date().toISOString(), zone: processZone(), maxAge: maxAgeOf(proc.argv.slice(2)) });
  proc.stdout.write(out);
  proc.stderr.write(err);
}

async function line(io: ProbeIo, proc: Proc): Promise<void> {
  const { out, err } = await runLine(io, proc.env, { now: new Date().toISOString(), zone: processZone(), maxAge: maxAgeOf(proc.argv.slice(2)) });
  proc.stdout.write(out);
  proc.stderr.write(err);
}

async function waybar(io: ProbeIo, proc: Proc): Promise<void> {
  const { out, err } = await runWaybar(io, proc.env, { now: new Date().toISOString(), zone: processZone(), maxAge: maxAgeOf(proc.argv.slice(2)) });
  proc.stdout.write(out);
  proc.stderr.write(err);
}

async function headless(io: ProbeIo, proc: Proc, args: string[]): Promise<void> {
  const { err, code } = await runHeadless(io, proc.env, args, { now: new Date().toISOString(), zone: processZone() }, realHeadlessSpawner);
  proc.stderr.write(err);
  proc.exit(code);
}

async function run(io: ProbeIo, proc: Proc): Promise<void> {
  const args = proc.argv.slice(3);
  const own = runOwnArgs(args);
  if (own.includes('--headless')) return headless(io, proc, args);
  const { err, code } = await runRun(io, proc.env, { mode: runModeOf(own), now: new Date().toISOString(), zone: processZone(), maxAge: maxAgeOf(own) }, args, realRunLauncher);
  proc.stderr.write(err);
  proc.exit(code);
}

function runOwnArgs(args: string[]): string[] {
  const split = args.indexOf('--');
  return split === -1 ? args : args.slice(0, split);
}

function runModeOf(args: string[]): RouteMode {
  return args.includes('--high') ? 'high' : 'headroom';
}

function isLive(proc: Proc): boolean {
  return !proc.argv.includes('--once') && proc.stdin.isTTY === true && proc.stdout.isTTY === true;
}

async function live(io: ProbeIo, proc: Proc): Promise<void> {
  proc.exit(await runLive(io, proc.env, proc.stdin, proc.stdout));
}

const USAGE = [
  'Usage: dandelion [command]',
  '',
  '  dandelion                            live dashboard (re-probes every DANDELION_REFRESH_SECONDS)',
  '  dandelion --once                     run every probe once, print the dashboard and exit',
  '  dandelion --once --max-age <seconds> print the dashboard from the live snapshot if at most <seconds> old, without probing',
  '  dandelion --json                     print a machine-readable snapshot of every provider and both routes',
  '  dandelion --line                     print a one-line plain-text summary for tmux and shell prompts',
  '  dandelion --waybar                   print one Waybar custom-module JSON line (text, tooltip, class, percentage)',
  '  dandelion route                      print the subscription to use right now',
  '  dandelion route --high               print the strongest model that still has quota',
  '  dandelion route --why                print the route and the rule that chose it',
  '  dandelion route --max-age <seconds>  print the route from the live snapshot if at most <seconds> old',
  '  dandelion run                        launch the CLI for the routed subscription',
  '  dandelion run --high                 launch the CLI for the strongest model that still has quota',
  '  dandelion run --headless --prompt-file <path> --cwd <dir>',
  '                                       launch a seat or the routed CLI without a terminal (see README.md Seats)',
  '  dandelion seats <N>                  print N swarm seats spread across accounts, one route-style line each',
  '  dandelion seats <N> --spread         give every --high rank a seat before any rank gets two',
  '  dandelion seats <N> --json           print the seats and every account as one JSON object',
  '  dandelion hit <account> [--output <file>]',
  '                                       hold back an account that hit its limit, until the reset <file> names or for an hour',
  '  dandelion accounts                   print the configured accounts, one per line',
  '  dandelion accounts --json            print the configured accounts as one JSON object',
  '  dandelion --help                     print this usage',
  '',
  'See README.md for keys, environment variables and the other commands.',
  ''
].join('\n');

async function help(_io: ProbeIo, proc: Proc): Promise<void> {
  proc.stdout.write(USAGE);
}

async function unknown(_io: ProbeIo, proc: Proc): Promise<void> {
  proc.stderr.write(`dandelion: unknown command ${proc.argv[2]}\n${USAGE}`);
  proc.exit(2);
}

const KNOWN_OPTIONS = new Set(['--once', '--max-age']);

function unknownOptionOf(args: string[]): string | undefined {
  return args.find((arg, i) => arg.startsWith('-') && !KNOWN_OPTIONS.has(arg) && args[i - 1] !== '--max-age');
}

async function unknownOption(_io: ProbeIo, proc: Proc): Promise<void> {
  proc.stderr.write(`dandelion: unknown option ${unknownOptionOf(proc.argv.slice(2))}\n${USAGE}`);
  proc.exit(2);
}

const SUBCOMMANDS = new Map([['route', route], ['run', run], ['seats', seats], ['hit', hit], ['accounts', accounts], ['help', help], ['--help', help], ['-h', help]]);

function isUnknownCommand(argv: string[]): boolean {
  return argv.length > 2 && !argv[2].startsWith('-');
}

function flagModeOf(argv: string[]): ((io: ProbeIo, proc: Proc) => Promise<void>) | undefined {
  return argv.includes('--json') ? json : argv.includes('--line') ? line : argv.includes('--waybar') ? waybar : undefined;
}

function rejectionOf(argv: string[]): ((io: ProbeIo, proc: Proc) => Promise<void>) | undefined {
  if (isUnknownCommand(argv)) return unknown;
  return unknownOptionOf(argv.slice(2)) === undefined ? undefined : unknownOption;
}

function modeOf(proc: Proc): (io: ProbeIo, proc: Proc) => Promise<void> {
  const flagged = flagModeOf(proc.argv);
  if (flagged !== undefined) return flagged;
  return rejectionOf(proc.argv) ?? (isLive(proc) ? live : (io, p) => main(io, p.env, p, new Date().toISOString(), maxAgeOf(p.argv.slice(2))));
}

export function runIfMain(metaUrl: string, argv1: string, io: ProbeIo, proc: Proc): Promise<void> {
  if (!isEntryFile(metaUrl, argv1)) return Promise.resolve();
  if (proc.argv[2] !== 'accounts') proc.stderr.write(disableWarning(proc.env));
  return (SUBCOMMANDS.get(proc.argv[2]) ?? modeOf(proc))(io, proc);
}

await runIfMain(import.meta.url, process.argv[1], realIo, process);
