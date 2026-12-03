import { expandHome, type AccountConfig, type Driver, type HeadlessTemplate } from '../render/index.ts';
import { tokenize, valuesOf, type Tokens } from './args.ts';

export type Launch = { command: string; args: string[]; env: Record<string, string> };

export type HeadlessLaunch = Launch & { cwd: string; stdin?: string; timeoutMs?: number };

export type HeadlessExit = { status: number | 'missing' | 'timeout'; stdout: string; stderr: string; endedAt: string };

export type HeadlessSpawner = { spawn(launch: HeadlessLaunch): Promise<HeadlessExit> };

export type Prompt = { path: string; text: string; bytes: number };

export type RunSpawner = { spawn(launch: Launch): Promise<number | 'missing'> };

type Target = { command: string; modelFlag: string; effortFlag?: string; effortConfig?: string };

const TARGETS: Record<Driver, Target> = {
  claude: { command: 'claude', modelFlag: '--model', effortFlag: '--effort' },
  codex: { command: 'codex', modelFlag: '--model', effortConfig: 'model_reasoning_effort' },
  kilo: { command: 'kilo', modelFlag: '--model', effortFlag: '--variant' },
  cursor: { command: 'cursor-agent', modelFlag: '--model' },
  agy: { command: 'agy', modelFlag: '--model' },
  kimi: { command: 'kimi', modelFlag: '--model' },
  grok: { command: 'grok', modelFlag: '--model' },
  junie: { command: 'junie', modelFlag: '--model' },
  hermes: { command: 'hermes', modelFlag: '--model' }
};

const HOME_VARS: Partial<Record<Driver, string>> = {
  claude: 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME'
};

export function accountOf(routeLine: string): string {
  return routeLine.slice(routeLine.lastIndexOf(' ') + 1);
}

export function accountConfigOf(accounts: readonly AccountConfig[], id: string): AccountConfig {
  return accounts.find((account) => account.id === id) as AccountConfig;
}

export function isKiloAccount(accounts: readonly AccountConfig[], id: string): boolean {
  return accounts.some((account) => account.id === id && account.driver === 'kilo');
}

function accountEnv({ driver, home }: AccountConfig, homeDir: string): Record<string, string> {
  const variable = HOME_VARS[driver];
  return variable === undefined || home === undefined ? {} : { [variable]: expandHome(home, homeDir) };
}

function effortFlags({ effortFlag, effortConfig }: Target, effort: string | undefined): string[] {
  if (effort === undefined) return [];
  if (effortConfig !== undefined) return ['-c', `${effortConfig}=${effort}`];
  return effortFlag === undefined ? [] : [effortFlag, effort];
}

function flagsOf(target: Target, model: string, effort: string | undefined): string[] {
  return [target.modelFlag, model, ...effortFlags(target, effort)];
}

export function launchOf(routeLine: string, extra: string[], accounts: readonly AccountConfig[], homeDir: string): Launch {
  const [model, ...rest] = routeLine.split(' ');
  const account = accountConfigOf(accounts, rest.pop() as string);
  const target = TARGETS[account.driver];
  return { command: target.command, args: [...flagsOf(target, model, rest[0]), ...extra], env: accountEnv(account, homeDir) };
}

const POSITIVE_INTEGER = /^[1-9]\d*$/;

export function isMaxAge(value: string | undefined): boolean {
  return POSITIVE_INTEGER.test(String(value));
}

const NUMBER = /^-?\d+(\.\d+)?$/;

function withoutMaxAge(args: string[]): string[] {
  return args.filter((arg, index) => arg !== '--max-age' && !(args[index - 1] === '--max-age' && NUMBER.test(arg)));
}

export function extraArgs(args: string[]): string[] {
  const split = args.indexOf('--');
  const before = withoutMaxAge(split === -1 ? args : args.slice(0, split)).filter((arg) => arg !== '--high');
  return split === -1 ? before : [...before, ...args.slice(split + 1)];
}

export type HeadlessArgs = { seat?: string; promptFile: string; cwd: string; timeoutMs?: number; high: boolean; maxAge?: number };

type ParsedHeadless = { args: HeadlessArgs; problem?: undefined } | { args?: undefined; problem: string };

const HEADLESS_GRAMMAR = { switches: ['--headless', '--high'], valued: ['--seat', '--prompt-file', '--cwd', '--timeout'], maxAge: true };
const REQUIRED = ['--prompt-file', '--cwd'];
const SEAT = /^\S+( \S+)? (\S+)$/;
const PROMPT_LIMIT_BYTES = 120000;
const MS_PER_SECOND = 1000;

function lastValue(tokens: Tokens, flag: string): string | undefined {
  return valuesOf(tokens, flag).at(-1);
}

function positionalProblem({ positionals }: Tokens): string | undefined {
  return positionals.length === 0 ? undefined : `unexpected argument ${positionals[0]}`;
}

function requiredProblem(tokens: Tokens): string | undefined {
  const missing = REQUIRED.find((flag) => lastValue(tokens, flag) === undefined);
  return missing === undefined ? undefined : `${missing} is required`;
}

function timeoutProblem(tokens: Tokens): string | undefined {
  const timeout = lastValue(tokens, '--timeout');
  return timeout === undefined || isMaxAge(timeout) ? undefined : `--timeout must be a positive whole number of seconds, not ${timeout}`;
}

function seatProblem(tokens: Tokens): string | undefined {
  const seat = lastValue(tokens, '--seat');
  if (seat === undefined) return undefined;
  return SEAT.test(seat) ? undefined : `--seat "${seat}" is not "<model> [effort] <account>"`;
}

export function seatAccountProblem({ seat }: HeadlessArgs, accountIds: readonly string[]): string | undefined {
  if (seat === undefined) return undefined;
  const account = accountOf(seat);
  return accountIds.includes(account) ? undefined : `unknown account ${account}`;
}

function millisecondsOf(seconds: string | undefined): number | undefined {
  return seconds === undefined ? undefined : Number(seconds) * MS_PER_SECOND;
}

function headlessArgsOf(tokens: Tokens): HeadlessArgs {
  return {
    seat: lastValue(tokens, '--seat'),
    promptFile: String(lastValue(tokens, '--prompt-file')),
    cwd: String(lastValue(tokens, '--cwd')),
    timeoutMs: millisecondsOf(lastValue(tokens, '--timeout')),
    high: tokens.switches.includes('--high'),
    maxAge: isMaxAge(tokens.maxAge) ? Number(tokens.maxAge) : undefined
  };
}

export function parseHeadlessArgs(args: string[]): ParsedHeadless {
  const tokens = tokenize(args, HEADLESS_GRAMMAR);
  const problem = [tokens.problems[0], positionalProblem(tokens), requiredProblem(tokens), timeoutProblem(tokens), seatProblem(tokens)].find((each) => each !== undefined);
  return problem === undefined ? { args: headlessArgsOf(tokens) } : { problem };
}

function isInline(template: HeadlessTemplate): boolean {
  return template.after.some((arg) => arg.includes('{prompt}'));
}

function isLong(prompt: Prompt): boolean {
  return prompt.bytes > PROMPT_LIMIT_BYTES;
}

export function promptProblem(command: string, template: HeadlessTemplate, prompt: Prompt): string | undefined {
  return isInline(template) && isLong(prompt) ? `prompt too long for ${command}; use a stdin or {promptFile} template` : undefined;
}

function takesLongPrompt(template: HeadlessTemplate | undefined): boolean {
  return template !== undefined && !isInline(template);
}

export function accountsRefusing(prompt: Prompt, accounts: readonly AccountConfig[], headless: Partial<Record<string, HeadlessTemplate>>): string[] {
  if (!isLong(prompt)) return [];
  return accounts.filter(({ driver }) => !takesLongPrompt(headless[TARGETS[driver].command])).map(({ id }) => id);
}

function filled(arg: string, prompt: Prompt): string {
  return arg.replace(/\{prompt(File)?\}/g, (_match, file: string | undefined) => (file === undefined ? prompt.text : prompt.path));
}

export function headlessLaunchOf(launch: Launch, template: HeadlessTemplate, prompt: Prompt, where: { cwd: string; timeoutMs?: number }): HeadlessLaunch {
  return {
    command: launch.command,
    args: [...template.before, ...launch.args, ...template.after.map((arg) => filled(arg, prompt))],
    env: { ...launch.env, PWD: where.cwd },
    cwd: where.cwd,
    stdin: template.stdin ? prompt.path : undefined,
    timeoutMs: where.timeoutMs
  };
}
