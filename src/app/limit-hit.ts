import { localInstant, nextLocalTime, type Driver } from '../render/index.ts';

type ChildExit = { status: number | 'missing' | 'timeout'; stdout: string; stderr: string };

type Moment = { now: string; zone: string };

type Window = { kind: string; resetsAt?: string };

type RunEnd = Moment & { windows: Window[] };

type Output = Pick<ChildExit, 'stdout' | 'stderr'>;

type LimitReader = (output: Output) => string | undefined;

type HoldRule = { said: LimitReader; until: (said: string, at: RunEnd) => string };

type ResetClock = { hour: number; minute: number; zone: string };

type Fields = Record<string, unknown>;

const LIMIT_HIT = /^You['’]ve hit your (?:[^\s·]+ )*limits?\b/;
const RESET_CLOCK = /\bresets (1[0-2]|0?[1-9])(?::([0-5]\d))? ?(am|pm)\b(?: \(([^)]+)\))?/i;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const FALLBACK_MS = HOUR_MS;
const NOON = 12;

function finalLine(text: string): string {
  const trimmed = text.trimEnd();
  return trimmed.slice(trimmed.lastIndexOf('\n') + 1);
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function isFields(value: unknown): value is Fields {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function isLimitText(value: unknown): value is string {
  return typeof value === 'string' && LIMIT_HIT.test(value);
}

const RESULT_CHECKS: ((result: Fields) => boolean)[] = [(result) => result['type'] === 'result', (result) => result['is_error'] === true, (result) => isLimitText(result['result'])];

function claudeLimitIn(line: string): string | undefined {
  const value = parsed(line);
  return isFields(value) && RESULT_CHECKS.every((check) => check(value)) ? String(value['result']) : undefined;
}

function claudeLimit({ stdout, stderr }: Output): string | undefined {
  return claudeLimitIn(finalLine(stdout)) ?? claudeLimitIn(finalLine(stderr));
}

const GROK_LIMIT = /^(?:Error: )?You['’]ve reached your (?:[^\s.]+ )*usage limit\b/;

function grokErrorMessage(line: string): string | undefined {
  const value = parsed(line);
  return isFields(value) && value['type'] === 'error' && typeof value['message'] === 'string' ? value['message'] : undefined;
}

function grokLimitIn(text: string): string | undefined {
  const line = finalLine(text).trim();
  return [line, grokErrorMessage(line)].find((said) => said !== undefined && GROK_LIMIT.test(said));
}

function grokLimit({ stdout, stderr }: Output): string | undefined {
  return grokLimitIn(stderr) ?? grokLimitIn(stdout);
}

const CODEX_LIMIT_LINES = /^(?:ERROR: )?(?:Your workspace is out of credits|You['’]ve hit your usage limit)\b.*$/gm;
const TAIL_LINES = 5;

function tailLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(-TAIL_LINES);
}

function lastLines(text: string): string {
  return tailLines(text).join('\n');
}

function codexLimitIn(text: string): string | undefined {
  return lastLines(text).match(CODEX_LIMIT_LINES)?.at(-1);
}

function codexLimit({ stdout, stderr }: Output): string | undefined {
  return codexLimitIn(stderr) ?? codexLimitIn(stdout);
}

const AGY_QUOTA = /^error: Individual quota reached/;
const AGY_ERROR = /^AGY_ERROR: (.*)/;

function agyErrorOf(line: string): unknown {
  return parsed(AGY_ERROR.exec(line)?.[1] ?? '');
}

function agyErrorSaid(line: string): string | undefined {
  const value = agyErrorOf(line);
  return isFields(value) && value['status'] === 'RESOURCE_EXHAUSTED' ? String(value['short_error']) : undefined;
}

function agyLineSaid(line: string): string | undefined {
  return AGY_QUOTA.test(line) ? line : agyErrorSaid(line);
}

function agyLimitIn(text: string): string | undefined {
  return tailLines(text)
    .map(agyLineSaid)
    .filter((said) => said !== undefined)
    .at(-1);
}

function agyLimit({ stdout, stderr }: Output): string | undefined {
  return agyLimitIn(stderr) ?? agyLimitIn(stdout);
}

function hourLater(now: string): string {
  return new Date(Date.parse(now) + FALLBACK_MS).toISOString();
}

function hourOf(hour: string, half: string): number {
  return (Number(hour) % NOON) + (half.toLowerCase() === 'pm' ? NOON : 0);
}

function clockOf(match: RegExpExecArray, zone: string): ResetClock {
  return { hour: hourOf(match[1], match[3]), minute: Number(match[2] ?? 0), zone: match[4] ?? zone };
}

function nextReset({ hour, minute, zone }: ResetClock, now: string): string {
  try {
    return nextLocalTime(zone, now, hour, minute);
  } catch {
    return hourLater(now);
  }
}

function clockUntil(said: string, at: Moment): string {
  const match = RESET_CLOCK.exec(said);
  return match === null ? hourLater(at.now) : nextReset(clockOf(match, at.zone), at.now);
}

const TRY_AGAIN_IN = /\btry again in (?:(\d+) days? ?)?(?:(\d+) hours? ?)?(?:(\d+) minutes?)?/i;
const SPAN_UNITS_MS = [24 * HOUR_MS, HOUR_MS, MINUTE_MS];
const RESETS_IN = /resets in (?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i;
const RESET_UNITS_MS = [24 * HOUR_MS, HOUR_MS, MINUTE_MS, SECOND_MS];

function spanMs([, ...counts]: string[], units: number[]): number {
  return counts.reduce((total, count, index) => total + Number(count ?? 0) * units[index], 0);
}

function spanUntil(span: number, now: string): string | undefined {
  return span === 0 ? undefined : new Date(Date.parse(now) + span).toISOString();
}

function inUntil(said: string, now: string): string | undefined {
  return spanUntil(spanMs(TRY_AGAIN_IN.exec(said) ?? [], SPAN_UNITS_MS), now);
}

function agyUntil(said: string, at: Moment): string {
  return spanUntil(spanMs(RESETS_IN.exec(said) ?? [], RESET_UNITS_MS), at.now) ?? hourLater(at.now);
}

const TRY_AGAIN_AT = /\btry again at (?:([a-z]{3}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) )?(1[0-2]|0?[1-9]):([0-5]\d) ?([ap]m)\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function datedReset([, month, day, year]: RegExpExecArray, { hour, minute, zone }: ResetClock): string | undefined {
  const index = MONTHS.indexOf(month.toLowerCase());
  return index === -1 ? undefined : localInstant(zone, { year: Number(year), month: index, day: Number(day), hour, minute });
}

function atUntil(said: string, at: Moment): string | undefined {
  const match = TRY_AGAIN_AT.exec(said);
  if (match === null) return undefined;
  const clock = { hour: hourOf(match[4], match[6]), minute: Number(match[5]), zone: at.zone };
  return match[1] === undefined ? nextReset(clock, at.now) : datedReset(match, clock);
}

function isAfter(until: string | undefined, now: string): until is string {
  return Date.parse(String(until)) > Date.parse(now);
}

function statedUntil(said: string, at: Moment): string | undefined {
  return [inUntil(said, at.now), atUntil(said, at)].find((until) => isAfter(until, at.now));
}

function windowUntil({ now, windows }: RunEnd): string | undefined {
  const resets = windows
    .filter(({ kind }) => kind === 'rolling')
    .map(({ resetsAt }) => Date.parse(String(resetsAt)))
    .filter((reset) => reset > Date.parse(now));
  return resets.length === 0 ? undefined : new Date(Math.min(...resets)).toISOString();
}

function codexUntil(said: string, at: RunEnd): string {
  return statedUntil(said, at) ?? windowUntil(at) ?? hourLater(at.now);
}

const HOLD_RULES: Partial<Record<Driver, HoldRule>> = {
  claude: { said: claudeLimit, until: clockUntil },
  grok: { said: grokLimit, until: clockUntil },
  codex: { said: codexLimit, until: codexUntil },
  agy: { said: agyLimit, until: agyUntil }
};

function failed(status: ChildExit['status']): boolean {
  return typeof status === 'number' && status !== 0;
}

function heldBy(rule: HoldRule, output: Output, at: RunEnd): string | undefined {
  const said = rule.said(output);
  return said === undefined ? undefined : rule.until(said, at);
}

function readUntil(driver: Driver, output: Output, at: RunEnd): string | undefined {
  const rule = HOLD_RULES[driver];
  return rule === undefined ? undefined : heldBy(rule, output, at);
}

export function blockedUntil(driver: Driver, exit: ChildExit, at: RunEnd): string | undefined {
  return failed(exit.status) ? readUntil(driver, exit, at) : undefined;
}

export function reportedUntil(driver: Driver, output: string, at: Moment): string {
  return readUntil(driver, { stdout: output, stderr: '' }, { ...at, windows: [] }) ?? hourLater(at.now);
}
