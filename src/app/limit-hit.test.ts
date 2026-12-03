import { describe, it, expect } from 'vitest';
import { blockedUntil, reportedUntil } from './limit-hit.ts';

const AT = { now: '2026-11-17T14:05:00.000Z', zone: 'UTC', windows: [] };
const SPEND = "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your weekly limit resets 5pm (Europe/London)";

function resultLine(result: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: 'result', subtype: 'success', is_error: true, terminal_reason: 'api_error', api_error_status: 429, num_turns: 12, result, ...fields });
}

function exitOf(stdout: string, status: number | 'missing' | 'timeout' = 1, stderr = '') {
  return { status, stdout, stderr };
}

describe('blockedUntil', () => {
  it.each(['claude', 'claude-work', 'claude-animus'])('blocks %s until the next 5pm in London after a spend-limit result', (account) => {
    expect(blockedUntil(account, exitOf(`agent chatter\n${resultLine(SPEND)}\n`), AT)).toBe('2026-11-17T17:00:00.000Z');
  });

  it('reads the final result from stderr when stdout does not end with one', () => {
    expect(blockedUntil('claude-work', exitOf('', 1, `${resultLine(SPEND)}\n`), AT)).toBe('2026-11-17T17:00:00.000Z');
    expect(blockedUntil('claude-work', exitOf(`${resultLine('API Error: 500')}\n`, 1, `${resultLine(SPEND)}\n\n`), AT)).toBe('2026-11-17T17:00:00.000Z');
  });

  it.each<[string, string, string]>([
    ['the 5-hour limit, after today\'s time has passed', "You've hit your usage limit · your 5-hour limit resets 6:20pm (Europe/London)", '2026-11-18T18:20:00.000Z'],
    ['a typographic apostrophe and no qualifier', 'You’ve hit your limit · resets 6:20pm (Europe/London)', '2026-11-18T18:20:00.000Z'],
    ['an organisation limit', "You've hit your org's monthly usage limits · resets 9am (America/New_York)", '2026-11-18T14:00:00.000Z']
  ])('reads %s', (_case, result, until) => {
    expect(blockedUntil('claude', exitOf(resultLine(result)), { ...AT, now: '2026-11-17T19:00:00.000Z' })).toBe(until);
  });

  const GROK = 'You’ve reached your free Grok Build usage limit for now. Get SuperGrok for much higher limits, or try again later: https://grok.com/supergrok?referrer=grok-build';

  it('blocks grok for one hour when its CLI says it reached its free usage limit, on stderr or stdout', () => {
    expect(blockedUntil('grok', exitOf('Reading the PR…\n', 1, `Error: ${GROK}\n`), AT)).toBe('2026-11-17T15:05:00.000Z');
    expect(blockedUntil('grok', exitOf(`Reading the PR…${GROK}\n${GROK}\n`), AT)).toBe('2026-11-17T15:05:00.000Z');
    expect(blockedUntil('grok', exitOf('', 1, "You've reached your usage limit\n"), AT)).toBe('2026-11-17T15:05:00.000Z');
  });

  it('blocks grok for one hour when its JSON output ends with an error event saying it reached its free usage limit', () => {
    const error = JSON.stringify({ type: 'error', message: GROK });
    expect(blockedUntil('grok', exitOf(`{"type":"progress"}\n${error}\n`), AT)).toBe('2026-11-17T15:05:00.000Z');
    expect(blockedUntil('grok', exitOf('', 1, `${error}\n`), AT)).toBe('2026-11-17T15:05:00.000Z');
  });

  it.each<[string, string, string, number]>([
    ['exit 0', '', `Error: ${GROK}\n`, 0],
    ['the sentence mid-line', '', `note: ${GROK}\n`, 1],
    ['another grok error', '', 'Error: connection reset\n', 1],
    ['the limit followed by one more line', '', `Error: ${GROK}\nbye\n`, 1],
    ['another JSON error event', JSON.stringify({ type: 'error', message: 'connection reset' }), '', 1],
    ['the limit as a JSON event of another type', JSON.stringify({ type: 'progress', message: GROK }), '', 1],
    ['a JSON error event with no message', JSON.stringify({ type: 'error', message: 7 }), '', 1]
  ])('does not block grok on %s', (_case, stdout, stderr, status) => {
    expect(blockedUntil('grok', exitOf(stdout, status, stderr), AT)).toBeUndefined();
  });

  const CREDITS = 'ERROR: Your workspace is out of credits. Ask your workspace owner to refill in order to continue.';
  const CREDITS_RUN = `${CREDITS}\n${CREDITS}\ntokens used\n175,593\n`;
  const FIVE_HOUR = { label: '5h', kind: 'rolling', usedPct: 80, resetsAt: '2026-11-25T21:36:54.000Z' };
  const WEEKLY = { label: 'weekly', kind: 'weekly', usedPct: 40, resetsAt: '2026-11-28T10:00:00.000Z' };
  const ENDED = { now: '2026-11-25T16:49:00.000Z', zone: 'Europe/London', windows: [WEEKLY, FIVE_HOUR] };

  it.each(['codex', 'codex-animus'])('holds %s until its 5-hour window resets when the workspace is out of credits, as on 2026-11-25 at 16:49', (account) => {
    expect(blockedUntil(account, exitOf('', 1, CREDITS_RUN), ENDED)).toBe('2026-11-25T21:36:54.000Z');
  });

  it('reads the out-of-credits line on stdout, without the ERROR prefix, up to the fifth line from the end', () => {
    const credits = 'Your workspace is out of credits. Add credits to continue.';
    expect(blockedUntil('codex', exitOf(`${credits}\none\ntwo\n\nthree\nfour\n`), ENDED)).toBe('2026-11-25T21:36:54.000Z');
    expect(blockedUntil('codex', exitOf(`${credits}\none\ntwo\nthree\nfour\nfive\n`), ENDED)).toBeUndefined();
  });

  it.each<[string, { kind: string; resetsAt?: string }[], string]>([
    ['no usage windows', [], '2026-11-25T17:49:00.000Z'],
    ['only a weekly window', [WEEKLY], '2026-11-25T17:49:00.000Z'],
    ['a 5-hour window that reset during the run', [{ ...FIVE_HOUR, resetsAt: '2026-11-25T16:30:00.000Z' }, WEEKLY], '2026-11-25T17:49:00.000Z'],
    ['a 5-hour window with no reset time', [{ kind: 'rolling' }], '2026-11-25T17:49:00.000Z'],
    ['two rolling windows, the sooner one', [FIVE_HOUR, { kind: 'rolling', resetsAt: '2026-11-25T19:00:00.000Z' }], '2026-11-25T19:00:00.000Z']
  ])('holds codex out of credits with %s', (_case, windows, until) => {
    expect(blockedUntil('codex', exitOf('', 1, CREDITS_RUN), { ...ENDED, windows })).toBe(until);
  });

  it.each<[string, string, string]>([
    ['try again in hours and minutes', "You've hit your usage limit. Upgrade to Pro (https://openai.com/chatgpt/pricing) or try again in 4 hours 32 minutes.", '2026-11-25T21:21:00.000Z'],
    ['try again in days, an hour and a minute', 'You’ve hit your usage limit. Try again in 2 days 1 hour 1 minute.', '2026-11-27T17:50:00.000Z'],
    ['try again at a time today, in the local zone', 'You’ve hit your usage limit. To get more access now, send a request to your admin or try again at 9:36 PM.', '2026-11-25T21:36:00.000Z'],
    ['try again at a time on another day', 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Nov 27th, 2026 2:05 AM.', '2026-11-27T02:05:00.000Z'],
    ['a model limit, with a lower-case am', 'You’ve hit your usage limit for GPT-5.5-Codex. Switch to another model now, or try again at 11:15 am.', '2026-11-26T11:15:00.000Z'],
    ['try again later', 'You’ve hit your usage limit. Try again later.', '2026-11-25T21:36:54.000Z'],
    ['less than a minute', 'You’ve hit your usage limit. Try again in less than a minute.', '2026-11-25T21:36:54.000Z'],
    ['a date already past', 'You’ve hit your usage limit. Try again at Nov 24th, 2026 9:36 PM.', '2026-11-25T21:36:54.000Z'],
    ['a month codex never prints', 'You’ve hit your usage limit. Try again at Foo 27th, 2026 9:36 PM.', '2026-11-25T21:36:54.000Z']
  ])('holds codex on its usage limit with %s', (_case, said, until) => {
    expect(blockedUntil('codex', exitOf('', 1, `ERROR: ${said}\ntokens used\n9,912\n`), ENDED)).toBe(until);
  });

  it('reads a time codex names in the zone dandelion runs in', () => {
    const summer = { now: '2026-07-01T10:00:00.000Z', zone: 'Europe/London', windows: [] };
    expect(blockedUntil('codex-animus', exitOf('', 1, 'ERROR: You’ve hit your usage limit. Try again at 9:36 PM.\n'), summer)).toBe('2026-07-01T20:36:00.000Z');
    expect(blockedUntil('codex-animus', exitOf('', 1, 'ERROR: You’ve hit your usage limit. Try again at Jul 3rd, 2026 9:36 PM.\n'), summer)).toBe('2026-07-03T20:36:00.000Z');
  });

  const QUOTA = 'Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 166h30m58s.';
  const AGY_ERROR = `AGY_ERROR: ${JSON.stringify({ short_error: `RESOURCE_EXHAUSTED (code 429): ${QUOTA}`, status: 'RESOURCE_EXHAUSTED', error_code: 429, code_kind: 'http', retryable: true, error_id: '2b3d89f5-5997-47e7-98de-751fe95fc362-126' })}`;
  const AGY_RUN = `I will wait for the subagents to deliver their reviews.\nerror: ${QUOTA} (response may be truncated)\n${AGY_ERROR}\n`;
  const AGY_ENDED = { now: '2026-11-26T09:09:38.880Z', zone: 'Europe/London', windows: [FIVE_HOUR] };

  it('holds agy until the quota reset it names, from the end of the run, as on 2026-11-26 at 09:09 for eu-parasol#119', () => {
    expect(blockedUntil('agy', exitOf(AGY_RUN, 3), AGY_ENDED)).toBe('2026-12-03T07:40:36.880Z');
    expect(blockedUntil('agy', exitOf('', 3, AGY_RUN), AGY_ENDED)).toBe('2026-12-03T07:40:36.880Z');
  });

  it.each<[string, string, string]>([
    ['only the error line', `error: ${QUOTA} (response may be truncated)\n`, '2026-12-03T07:40:36.880Z'],
    ['only the AGY_ERROR line', `${AGY_ERROR}\n`, '2026-12-03T07:40:36.880Z'],
    ['the AGY_ERROR line after the error line, which wins', `error: Individual quota reached. Resets in 2h.\n${AGY_ERROR}\n`, '2026-12-03T07:40:36.880Z'],
    ['the quota line, then four more lines', `error: ${QUOTA}\none\ntwo\n\nthree\nfour\n`, '2026-12-03T07:40:36.880Z'],
    ['days, hours, minutes and seconds in lower case', 'error: Individual quota reached. resets in 1d2h3m4s.\n', '2026-11-27T11:12:42.880Z'],
    ['minutes alone', 'error: Individual quota reached. Resets in 45m.\n', '2026-11-26T09:54:38.880Z'],
    ['seconds alone', 'error: Individual quota reached. Resets in 30s.\n', '2026-11-26T09:10:08.880Z'],
    ['no reset', 'error: Individual quota reached. Please upgrade your subscription.\n', '2026-11-26T10:09:38.880Z'],
    ['a reset with no span', 'error: Individual quota reached. Resets in a while.\n', '2026-11-26T10:09:38.880Z'],
    ['RESOURCE_EXHAUSTED with no short_error', `AGY_ERROR: ${JSON.stringify({ status: 'RESOURCE_EXHAUSTED' })}\n`, '2026-11-26T10:09:38.880Z']
  ])('holds agy on %s', (_case, stderr, until) => {
    expect(blockedUntil('agy', exitOf('', 1, stderr), AGY_ENDED)).toBe(until);
  });

  it.each<[string, string, string, number]>([
    ['exit 0', AGY_RUN, '', 0],
    ['another AGY_ERROR status', `AGY_ERROR: ${JSON.stringify({ short_error: 'UNAVAILABLE (code 503): Resets in 2h.', status: 'UNAVAILABLE' })}`, '', 1],
    ['an AGY_ERROR line that is not JSON', 'AGY_ERROR: RESOURCE_EXHAUSTED Resets in 2h.', '', 1],
    ['an AGY_ERROR line that is null', 'AGY_ERROR: null', '', 1],
    ['an AGY_ERROR line that is not an object', `AGY_ERROR: ${JSON.stringify(['RESOURCE_EXHAUSTED'])}`, '', 1],
    ['an AGY_ERROR mid-line', `note: ${AGY_ERROR}`, '', 1],
    ['the JSON without its AGY_ERROR prefix', JSON.stringify({ short_error: QUOTA, status: 'RESOURCE_EXHAUSTED' }), '', 1],
    ['the quota sentence mid-line', `note: error: ${QUOTA}`, '', 1],
    ['the quota sentence without error:', QUOTA, '', 1],
    ['the quota line, then five more lines', `error: ${QUOTA}\none\ntwo\nthree\nfour\nfive\n`, '', 1]
  ])('does not hold agy on %s', (_case, stdout, stderr, status) => {
    expect(blockedUntil('agy', exitOf(stdout, status, stderr), AGY_ENDED)).toBeUndefined();
  });

  it('keeps the hour for claude and grok when a 5-hour window resets sooner', () => {
    const at = { ...ENDED, windows: [{ ...FIVE_HOUR, resetsAt: '2026-11-25T17:00:00.000Z' }] };
    expect(blockedUntil('claude', exitOf(resultLine("You've hit your individual spend limit")), at)).toBe('2026-11-25T17:49:00.000Z');
    expect(blockedUntil('grok', exitOf('', 1, `Error: ${GROK}\n`), at)).toBe('2026-11-25T17:49:00.000Z');
  });

  it.each<[string, string, string, number]>([
    ['exit 0', '', CREDITS_RUN, 0],
    ['the sentence mid-line', '', `note: ${CREDITS}\ntokens used\n1\n`, 1],
    ['another codex error', '', 'ERROR: stream disconnected before completion\ntokens used\n1\n', 1],
    ['the limit six lines from the end', '', `${CREDITS}\n1\n2\n3\n4\n5\n`, 1],
    ["Claude Code's limit result", `${resultLine(SPEND)}\n`, '', 1],
    ["grok's usage limit", '', `Error: ${GROK}\n`, 1]
  ])('does not hold codex on %s', (_case, stdout, stderr, status) => {
    expect(blockedUntil('codex', exitOf(stdout, status, stderr), ENDED)).toBeUndefined();
  });

  it('takes the local zone when the reset names none', () => {
    expect(blockedUntil('claude', exitOf(resultLine("You've hit your weekly limit · resets 5pm")), { ...AT, zone: 'America/New_York' })).toBe('2026-11-17T22:00:00.000Z');
  });

  it.each<[string, string]>([
    ['no reset time', "You've hit your individual spend limit · run /usage-credits to ask your admin"],
    ['a reset without am or pm', "You've hit your limit · resets 17:00 (Europe/London)"],
    ['an hour past 12', "You've hit your limit · resets 13pm (Europe/London)"],
    ['a zone Intl does not know', "You've hit your limit · resets 5pm (Mars/Olympus)"]
  ])('blocks for one hour from the end of the run with %s', (_case, result) => {
    expect(blockedUntil('claude', exitOf(resultLine(result)), AT)).toBe('2026-11-17T15:05:00.000Z');
  });

  it.each<[string, string, number | 'missing' | 'timeout']>([
    ['exit 0', `${resultLine(SPEND)}\n`, 0],
    ['a timeout', `${resultLine(SPEND)}\n`, 'timeout'],
    ['a missing CLI', '', 'missing'],
    ['the sentence as plain text', `${SPEND}\n`, 1],
    ['the result followed by one more line', `${resultLine(SPEND)}\nbye\n`, 1],
    ['a result that is not an error', `${resultLine(SPEND, { is_error: false })}\n`, 1],
    ['an is_error that is only truthy', `${resultLine(SPEND, { is_error: 'true' })}\n`, 1],
    ['an object that is not a result', `${resultLine(SPEND, { type: 'assistant' })}\n`, 1],
    ['another error', `${resultLine('API Error: 500 {"type":"error"}')}\n`, 1],
    ['the sentence in the middle of the result', `${resultLine(`Done. ${SPEND}`)}\n`, 1],
    ['a first clause without a limit', `${resultLine("You've hit your stride · limit nothing")}\n`, 1],
    ['a result that is not text', `${resultLine('x', { result: ["You've hit your limit"] })}\n`, 1],
    ['a JSON array', `[${resultLine(SPEND)}]\n`, 1],
    ['JSON null', 'null\n', 1],
    ['nothing at all', '', 1]
  ])('does not block on %s', (_case, stdout, status) => {
    expect(blockedUntil('claude-work', exitOf(stdout, status), AT)).toBeUndefined();
  });

  it.each(['kimi', 'kilo'])('does not read a limit for %s yet', (account) => {
    expect(blockedUntil(account, exitOf(`${resultLine(SPEND)}\n`), AT)).toBeUndefined();
  });
});

describe('reportedUntil', () => {
  const CLAUDE_SESSION = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, terminal_reason: 'api_error', api_error_status: 429, num_turns: 38, result: "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your session limit resets 10pm (Europe/London)" });
  const GROK_SESSION = '{"type":"error","message":"You’ve reached your free Grok Build usage limit for now. Get SuperGrok for much higher limits, or try again later: https://grok.com/supergrok?referrer=grok-build"}\n';

  it.each(['claude', 'claude-work', 'claude-animus'])('holds %s until the reset a saved Claude session result names', (account) => {
    expect(reportedUntil(account, `${CLAUDE_SESSION}\n`, AT)).toBe('2026-11-17T22:00:00.000Z');
    expect(reportedUntil(account, CLAUDE_SESSION, { ...AT, now: '2026-11-17T22:30:00.000Z' })).toBe('2026-11-18T22:00:00.000Z');
  });

  it("holds grok for one hour on the JSON error a saved session ends with, as marestail wrote it for eu-parasol#34's 81-hardener", () => {
    expect(reportedUntil('grok', GROK_SESSION, AT)).toBe('2026-11-17T15:05:00.000Z');
    expect(reportedUntil('grok', 'Error: You’ve reached your free Grok Build usage limit for now.\n', AT)).toBe('2026-11-17T15:05:00.000Z');
  });

  it('holds agy until the reset its saved session names', () => {
    expect(reportedUntil('agy', 'error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h10m.\n', AT)).toBe('2026-11-17T17:15:00.000Z');
  });

  it('holds codex until the time its saved session names', () => {
    expect(reportedUntil('codex-animus', 'ERROR: You’ve hit your usage limit. Try again in 3 hours 10 minutes.\ntokens used\n42\n', AT)).toBe('2026-11-17T17:15:00.000Z');
  });

  it.each<[string, string, string]>([
    ['an account with no reader', 'kimi', CLAUDE_SESSION],
    ['a codex session out of credits, with no 5-hour window to read', 'codex', 'ERROR: Your workspace is out of credits. Ask your workspace owner to refill in order to continue.\ntokens used\n175,593\n'],
    ['a session that ends with another error', 'claude-work', resultLine('API Error: 500')],
    ['a limit that is not the final line', 'grok', `${GROK_SESSION}bye\n`],
    ['no session output', 'claude', '']
  ])('holds for one hour from now with %s', (_case, account, output) => {
    expect(reportedUntil(account, output, AT)).toBe('2026-11-17T15:05:00.000Z');
  });

  it('takes the local zone when the reset names none', () => {
    expect(reportedUntil('claude', resultLine("You've hit your weekly limit · resets 5pm"), { ...AT, zone: 'America/New_York' })).toBe('2026-11-17T22:00:00.000Z');
  });
});
