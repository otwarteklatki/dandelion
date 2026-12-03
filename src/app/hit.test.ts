import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { runHit } from './index.ts';
import { hitAccountProblem, parseHitArgs } from './hit.ts';
import type { ProbeIo } from '../probes/index.ts';

const ROUTES_FILE = fileURLToPath(new URL('../routes.fixture.json', import.meta.url));

const CLOCK = { now: '2026-11-25T00:10:00.000Z', zone: 'Europe/London' };
const HOUR_LATER = '2026-11-25T01:10:00.000Z';
const GROK_SESSION = '{"type":"error","message":"You’ve reached your free Grok Build usage limit for now. Get SuperGrok for much higher limits, or try again later: https://grok.com/supergrok?referrer=grok-build"}\n';
const CODEX_CREDITS = 'ERROR: Your workspace is out of credits. Ask your workspace owner to refill in order to continue.\n';
const CLAUDE_SESSION = `${JSON.stringify({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, num_turns: 38, result: "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your session limit resets 10pm (Europe/London)" })}\n`;

const io: ProbeIo = {
  runner: { run: async () => { throw new Error('hit never probes'); } },
  launcher: { launch: async () => undefined },
  fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
  reader: { homeDir: () => '/home/tester', read: async () => undefined, isDirectory: async () => false },
  spawner: { spawn: () => { throw new Error('never spawned'); } }
};

describe('parseHitArgs', () => {
  it('reads the account alone, or with the session output file before or after it', () => {
    expect(parseHitArgs(['grok'])).toEqual({ args: { account: 'grok', output: undefined } });
    expect(parseHitArgs(['claude-work', '--output', 'runs/81-hardener.json'])).toEqual({ args: { account: 'claude-work', output: 'runs/81-hardener.json' } });
    expect(parseHitArgs(['--output', 'a.json', 'kilo', '--output', 'b.json'])).toEqual({ args: { account: 'kilo', output: 'b.json' } });
  });

  it.each<[string[], string]>([
    [[], 'missing <account>'],
    [['grok', 'kimi'], 'unexpected argument kimi'],
    [['grok', '--output'], '--output needs a value'],
    [['grok', '--bogus'], 'unknown option --bogus'],
    [['grok', '--max-age', '600'], 'unknown option --max-age'],
    [['--json', 'groc'], 'unknown option --json']
  ])('rejects %j: %s', (args, problem) => {
    expect(parseHitArgs(args)).toEqual({ problem });
  });

  it.each<[string, string]>([
    ['groc', 'unknown account groc'],
    ['', 'unknown account '],
    ['-5', 'unknown account -5']
  ])('rejects unknown account %j against configured ids', (account, problem) => {
    expect(hitAccountProblem({ account }, ['grok', 'claude-team'])).toBe(problem);
    expect(hitAccountProblem({ account: 'claude-team' }, ['grok', 'claude-team'])).toBeUndefined();
  });
});

describe('runHit', () => {
  let scratch = '';
  let env: Record<string, string> = {};
  const blockedFile = () => join(scratch, 'blocked.json');
  const blocks = () => JSON.parse(readFileSync(blockedFile(), 'utf8'));
  const saved = (name: string, text: string) => {
    writeFileSync(join(scratch, name), text);
    return join(scratch, name);
  };

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'dandelion-hit-')));
    env = { DANDELION_STATE_FILE: join(scratch, 'eligibility.json'), DANDELION_ROUTES_FILE: ROUTES_FILE };
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('holds grok for an hour from the JSON error its saved session ends with, and prints the account and the time', () => {
    expect(runHit(io, env, ['grok', '--output', saved('81-hardener.json', GROK_SESSION)], CLOCK)).toEqual({ out: `grok hit its limit; not routed until ${HOUR_LATER}\n`, err: '', code: 0 });
    expect(blocks()).toEqual({ grok: HOUR_LATER });
  });

  it('holds a claude account until the reset its saved session result names, in the zone it names', () => {
    expect(runHit(io, env, ['claude-work', '--output', saved('07-coder.json', CLAUDE_SESSION)], { ...CLOCK, zone: 'UTC' })).toEqual({ out: 'claude-work hit its limit; not routed until 2026-11-25T22:00:00.000Z\n', err: '', code: 0 });
    expect(blocks()).toEqual({ 'claude-work': '2026-11-25T22:00:00.000Z' });
  });

  it('holds codex until the time its saved session names, with codex\'s own lines after it', () => {
    const session = saved('09-coder.log', 'ERROR: You’ve hit your usage limit. Try again in 2 hours 5 minutes.\ntokens used\n9,912\n');
    expect(runHit(io, env, ['codex', '--output', session], CLOCK)).toEqual({ out: 'codex hit its limit; not routed until 2026-11-25T02:15:00.000Z\n', err: '', code: 0 });
    expect(blocks()).toEqual({ codex: '2026-11-25T02:15:00.000Z' });
  });

  it.each<[string, () => string[]]>([
    ['without --output', () => ['grok']],
    ['with an output file that does not exist', () => ['grok', '--output', join(scratch, 'gone.json')]],
    ['with an output file that is a folder', () => ['grok', '--output', scratch]],
    ['for an account with no limit reader', () => ['kimi', '--output', saved('x.json', CLAUDE_SESSION)]],
    ['for codex out of credits, which names no time', () => ['codex-animus', '--output', saved('x.log', `${CODEX_CREDITS}tokens used\n175,593\n`)]],
    ['when the output does not end with a limit', () => ['claude', '--output', saved('x.json', `${CLAUDE_SESSION}bye\n`)]]
  ])('holds for one hour %s', (_case, args) => {
    const [account] = args();
    expect(runHit(io, env, args(), CLOCK)).toEqual({ out: `${account} hit its limit; not routed until ${HOUR_LATER}\n`, err: '', code: 0 });
    expect(blocks()).toEqual({ [account]: HOUR_LATER });
  });

  it('keeps a later hold and every other account, drops expired ones, and prints the time the account is held until', () => {
    writeFileSync(blockedFile(), JSON.stringify({ kimi: '2026-11-25T05:00:00.000Z', grok: '2026-11-25T03:00:00.000Z', codex: '2026-11-24T23:00:00.000Z' }));
    expect(runHit(io, env, ['grok'], CLOCK).out).toBe('grok hit its limit; not routed until 2026-11-25T03:00:00.000Z\n');
    expect(blocks()).toEqual({ kimi: '2026-11-25T05:00:00.000Z', grok: '2026-11-25T03:00:00.000Z' });
    writeFileSync(blockedFile(), JSON.stringify({ kimi: '2026-11-25T05:00:00.000Z', grok: '2026-11-25T00:30:00.000Z' }));
    expect(runHit(io, env, ['grok'], CLOCK).out).toBe(`grok hit its limit; not routed until ${HOUR_LATER}\n`);
    expect(blocks()).toEqual({ kimi: '2026-11-25T05:00:00.000Z', grok: HOUR_LATER });
  });

  it('exits 2 on a usage error and writes nothing', () => {
    expect(runHit(io, env, ['groc', '--output', saved('x.json', GROK_SESSION)], CLOCK)).toEqual({ out: '', err: 'dandelion: hit: unknown account groc\n', code: 2 });
    expect(runHit(io, env, [], CLOCK)).toEqual({ out: '', err: 'dandelion: hit: missing <account>\n', code: 2 });
    expect(() => readFileSync(blockedFile())).toThrow();
  });

  it('accepts configured custom accounts, rejects unknown ones, and reports syntax errors before reading routes.json', () => {
    const base = JSON.parse(readFileSync(ROUTES_FILE, 'utf8'));
    const team = {
      ...base,
      accounts: [...base.accounts, { id: 'claude-team', driver: 'claude' }],
      route: { ...base.route, 'claude-team': { standard: 'model-a high', max: 'model-a max' } }
    };
    const teamFile = saved('team-routes.json', JSON.stringify(team));
    const teamEnv = { ...env, DANDELION_ROUTES_FILE: teamFile };
    expect(runHit(io, teamEnv, ['nobody'], CLOCK)).toEqual({ out: '', err: 'dandelion: hit: unknown account nobody\n', code: 2 });
    expect(() => readFileSync(blockedFile())).toThrow();
    expect(runHit(io, teamEnv, ['claude-team'], CLOCK)).toEqual({ out: `claude-team hit its limit; not routed until ${HOUR_LATER}\n`, err: '', code: 0 });
    expect(blocks()).toEqual({ 'claude-team': HOUR_LATER });
    const badFile = saved('bad-routes.json', '{not valid');
    expect(runHit(io, { ...env, DANDELION_ROUTES_FILE: badFile }, [], CLOCK)).toEqual({ out: '', err: 'dandelion: hit: missing <account>\n', code: 2 });
  });

  it('reads --output limit hits by the configured account driver for custom account ids', () => {
    const base = JSON.parse(readFileSync(ROUTES_FILE, 'utf8'));
    const team = {
      ...base,
      accounts: [
        { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
        { id: 'codex-team', driver: 'codex', home: '/tmp/codex-team' },
        { id: 'agy-team', driver: 'agy' },
        { id: 'grok-team', driver: 'grok' },
        { id: 'kimi-team', driver: 'kimi' }
      ],
      route: {
        'claude-team': { standard: 'model-a high', max: 'model-a max' },
        'codex-team': { standard: 'model-i high', max: 'model-i xhigh' },
        'agy-team': { standard: 'model-c high', max: 'model-c max' },
        'grok-team': { standard: 'model-e xhigh', max: 'model-e xhigh' },
        'kimi-team': { standard: 'model-d max', max: 'model-d max' }
      }
    };
    const teamEnv = { ...env, DANDELION_ROUTES_FILE: saved('drivers-routes.json', JSON.stringify(team)) };
    expect(runHit(io, teamEnv, ['claude-team', '--output', saved('c.json', CLAUDE_SESSION)], { ...CLOCK, zone: 'UTC' })).toEqual({
      out: 'claude-team hit its limit; not routed until 2026-11-25T22:00:00.000Z\n',
      err: '',
      code: 0
    });
    expect(runHit(io, teamEnv, ['codex-team', '--output', saved('x.log', "You've hit your usage limit; try again in 2 hours 5 minutes.\n")], CLOCK)).toEqual({
      out: 'codex-team hit its limit; not routed until 2026-11-25T02:15:00.000Z\n',
      err: '',
      code: 0
    });
    expect(runHit(io, teamEnv, ['agy-team', '--output', saved('a.log', 'error: Individual quota reached. Resets in 3h10m.\n')], CLOCK)).toEqual({
      out: 'agy-team hit its limit; not routed until 2026-11-25T03:20:00.000Z\n',
      err: '',
      code: 0
    });
    expect(runHit(io, teamEnv, ['grok-team', '--output', saved('g.json', GROK_SESSION)], CLOCK)).toEqual({
      out: `grok-team hit its limit; not routed until ${HOUR_LATER}\n`,
      err: '',
      code: 0
    });
    expect(runHit(io, teamEnv, ['kimi-team', '--output', saved('k.json', CLAUDE_SESSION)], CLOCK)).toEqual({
      out: `kimi-team hit its limit; not routed until ${HOUR_LATER}\n`,
      err: '',
      code: 0
    });
    expect(blocks()).toEqual({
      'claude-team': '2026-11-25T22:00:00.000Z',
      'codex-team': '2026-11-25T02:15:00.000Z',
      'agy-team': '2026-11-25T03:20:00.000Z',
      'grok-team': HOUR_LATER,
      'kimi-team': HOUR_LATER
    });
  });

  it('exits 2 with the routes file fault and writes nothing when routes.json is not valid JSON', () => {
    const badFile = saved('bad-routes.json', '{not valid');
    expect(runHit(io, { ...env, DANDELION_ROUTES_FILE: badFile }, ['claude'], CLOCK)).toEqual({
      out: '',
      err: `dandelion: routes file ${badFile}: is not valid JSON\n`,
      code: 2
    });
    expect(() => readFileSync(blockedFile())).toThrow();
  });

  it('exits 1 when the hold cannot be saved', () => {
    const unwritable = { ...env, DANDELION_STATE_FILE: join(saved('plain-file', ''), 'state', 'eligibility.json') };
    expect(runHit(io, unwritable, ['grok'], CLOCK)).toEqual({ out: '', err: 'dandelion: hit: cannot save the block for grok\n', code: 1 });
  });
});
