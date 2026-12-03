import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { realHeadlessSpawner, runHeadless, type HeadlessSpawner } from './index.ts';
import { accountsRefusing, headlessLaunchOf, parseHeadlessArgs, promptProblem, seatAccountProblem } from './launch.ts';
import type { CommandRunner, ProbeIo, ProviderProbe } from '../probes/index.ts';
import type { AccountConfig } from '../render/index.ts';

const spawnSpy = vi.hoisted(() => vi.fn());
const probesSpy = vi.hoisted(() => vi.fn());

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  spawnSpy.mockImplementation(actual.spawn);
  return { ...actual, spawn: spawnSpy };
});

vi.mock('../probes/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../probes/index.ts')>();
  probesSpy.mockImplementation(actual.providerProbes);
  return { ...actual, providerProbes: probesSpy };
});

const NOW = '2026-10-29T10:00:00.000Z';
const CLOCK = { now: NOW, zone: 'UTC' };
const ROUTES_FILE = fileURLToPath(new URL('../routes.fixture.json', import.meta.url));
const IDS = ['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo'];
const TEMPLATE = { before: [], after: ['-p'], stdin: true };
const PROMPT = { path: '/abs/prompt.md', text: 'do $& the {promptFile} thing', bytes: 28 };

describe('parseHeadlessArgs', () => {
  it('reads a seat launch', () => {
    expect(parseHeadlessArgs(['--headless', '--seat', 'model-a high claude', '--prompt-file', 'p.md', '--cwd', 'repo', '--timeout', '300'])).toEqual({
      args: { seat: 'model-a high claude', promptFile: 'p.md', cwd: 'repo', timeoutMs: 300000, high: false, maxAge: undefined }
    });
  });

  it('reads a routed launch with --high and --max-age, in any order', () => {
    expect(parseHeadlessArgs(['--cwd', 'repo', '--max-age', '600', '--high', '--prompt-file', 'p.md', '--headless'])).toEqual({
      args: { seat: undefined, promptFile: 'p.md', cwd: 'repo', timeoutMs: undefined, high: true, maxAge: 600 }
    });
    expect(parseHeadlessArgs(['--headless', '--prompt-file', 'p', '--cwd', 'd', '--max-age', '0']).args?.maxAge).toBeUndefined();
  });

  it.each<[string[], string]>([
    [['--headless', '--cwd', 'd'], '--prompt-file is required'],
    [['--headless', '--prompt-file', 'p'], '--cwd is required'],
    [['--headless', '--prompt-file', 'p', '--cwd'], '--cwd needs a value'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--bogus'], 'unknown option --bogus'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--', 'x'], 'unknown option --'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', 'extra'], 'unexpected argument extra'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--timeout', '0'], '--timeout must be a positive whole number of seconds, not 0'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--timeout', '1.5'], '--timeout must be a positive whole number of seconds, not 1.5'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--seat', 'model-a  high claude'], '--seat "model-a  high claude" is not "<model> [effort] <account>"'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--seat', 'claude'], '--seat "claude" is not "<model> [effort] <account>"'],
    [['--headless', '--prompt-file', 'p', '--cwd', 'd', '--seat', 'a b c claude'], '--seat "a b c claude" is not "<model> [effort] <account>"']
  ])('rejects %j: %s', (args, problem) => {
    expect(parseHeadlessArgs(args)).toEqual({ problem });
  });

  it('checks --seat account ids against the configured account list', () => {
    expect(seatAccountProblem({ promptFile: 'p', cwd: 'd', high: false }, ['codex-team'])).toBeUndefined();
    expect(seatAccountProblem({ seat: 'gpt-x high codex-team', promptFile: 'p', cwd: 'd', high: false }, ['codex-team'])).toBeUndefined();
    expect(seatAccountProblem({ seat: 'gpt-x high nobody', promptFile: 'p', cwd: 'd', high: false }, ['codex-team'])).toBe('unknown account nobody');
  });
});

describe('headlessLaunchOf, promptProblem and accountsRefusing', () => {
  const base = { command: 'codex', args: ['--model', 'model-i', '-c', 'model_reasoning_effort=high'], env: { CODEX_HOME: '/h/.codex-animus' } };

  it('builds command, before, model and effort flags, then after with the prompt and its path filled in literally', () => {
    const template = { before: ['exec'], after: ['--yes', '{promptFile}', '{prompt}', 'x={prompt};{promptFile}'], stdin: false };
    expect(headlessLaunchOf(base, template, PROMPT, { cwd: '/repo', timeoutMs: 5000 })).toEqual({
      command: 'codex',
      args: ['exec', '--model', 'model-i', '-c', 'model_reasoning_effort=high', '--yes', '/abs/prompt.md', 'do $& the {promptFile} thing', 'x=do $& the {promptFile} thing;/abs/prompt.md'],
      env: { CODEX_HOME: '/h/.codex-animus', PWD: '/repo' },
      cwd: '/repo',
      stdin: undefined,
      timeoutMs: 5000
    });
  });

  it('pipes the prompt file to stdin only for a stdin template', () => {
    expect(headlessLaunchOf(base, TEMPLATE, PROMPT, { cwd: '/repo' })).toMatchObject({ stdin: '/abs/prompt.md', timeoutMs: undefined });
  });

  it('refuses a {prompt} template only above 120000 bytes', () => {
    const inline = { before: [], after: ['{prompt}'], stdin: false };
    expect(promptProblem('kimi', inline, { ...PROMPT, bytes: 120000 })).toBeUndefined();
    expect(promptProblem('kimi', inline, { ...PROMPT, bytes: 120001 })).toBe('prompt too long for kimi; use a stdin or {promptFile} template');
    expect(promptProblem('kimi', { ...inline, after: ['{promptFile}'] }, { ...PROMPT, bytes: 999999 })).toBeUndefined();
    expect(promptProblem('kimi', TEMPLATE, { ...PROMPT, bytes: 999999 })).toBeUndefined();
  });

  it('lists the configured accounts whose command has no stdin or {promptFile} template, only for a prompt over 120000 bytes', () => {
    const accounts: AccountConfig[] = [
      { id: 'claude-team', driver: 'claude' },
      { id: 'codex-team', driver: 'codex' },
      { id: 'grok-team', driver: 'grok' },
      { id: 'agy-team', driver: 'agy' },
      { id: 'kimi-team', driver: 'kimi' },
      { id: 'cursor-team', driver: 'cursor' },
      { id: 'junie-team', driver: 'junie' },
      { id: 'hermes-team', driver: 'hermes' },
      { id: 'kilo-team', driver: 'kilo' }
    ];
    const headless = {
      claude: TEMPLATE,
      codex: { before: ['exec'], after: ['--yes', '{promptFile}'], stdin: false },
      grok: { before: [], after: ['--prompt-file', '{promptFile}'], stdin: false },
      kimi: { before: [], after: ['-p', '{prompt}'], stdin: false },
      agy: { before: [], after: ['{promptFile}', '{prompt}'], stdin: true }
    };
    expect(accountsRefusing({ ...PROMPT, bytes: 120000 }, accounts, headless)).toEqual([]);
    expect(accountsRefusing({ ...PROMPT, bytes: 120001 }, accounts, headless)).toEqual(['agy-team', 'kimi-team', 'cursor-team', 'junie-team', 'hermes-team', 'kilo-team']);
  });
});

function ioWith(run: CommandRunner['run']): ProbeIo {
  return {
    runner: { run },
    launcher: { launch: async () => undefined },
    fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
    reader: { homeDir: () => '/home/tester', read: async () => undefined, isDirectory: async () => false },
    spawner: { spawn: () => { throw new Error('never spawned'); } }
  };
}

const missing = vi.fn<CommandRunner['run']>(async () => ({ stdout: '', stderr: '', failure: 'missing' }));

function kiloAt(balance: number): CommandRunner['run'] {
  return async (command) => (command === 'kilo' ? { stdout: JSON.stringify({ balance }), stderr: '' } : { stdout: '', stderr: '', failure: 'missing' });
}

const ENDED = '2026-10-29T14:05:00.000Z';
const SPEND = "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your weekly limit resets 5pm (Europe/London)";
const LIMIT_RESULT = JSON.stringify({ type: 'result', subtype: 'success', is_error: true, terminal_reason: 'api_error', result: SPEND });

function fakeSpawner(result: number | 'missing' | 'timeout' = 0, output: { stdout?: string; stderr?: string } = {}) {
  const spawn = vi.fn<HeadlessSpawner['spawn']>(async () => ({ status: result, stdout: '', stderr: '', endedAt: ENDED, ...output }));
  return { spawn, spawner: { spawn } };
}

describe('runHeadless', () => {
  let scratch = '';
  let env: Record<string, string> = {};
  let prompt = '';

  beforeEach(() => {
    missing.mockClear();
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'dandelion-headless-')));
    const headless = { claude: TEMPLATE, codex: { before: ['exec'], after: ['-'], stdin: true }, kimi: { before: [], after: ['-p', '{prompt}'], stdin: false }, kilo: { before: ['run'], after: ['{prompt}'], stdin: false } };
    writeFileSync(join(scratch, 'routes.json'), JSON.stringify({ ...JSON.parse(readFileSync(ROUTES_FILE, 'utf8')), headless }));
    snapshotWith({ codex: 10 });
    prompt = join(scratch, 'prompt.md');
    writeFileSync(prompt, 'Create ok.txt');
    env = {
      DANDELION_ROUTES_FILE: join(scratch, 'routes.json'),
      DANDELION_STATE_FILE: join(scratch, 'eligibility.json'),
      DANDELION_CLAUDE_WORK_CONFIG_DIR: '/cfg/work',
      DANDELION_CLAUDE_ANIMUS_CONFIG_DIR: '/cfg/animus',
      DANDELION_CODEX_ANIMUS_HOME: '/cfg/codex-animus'
    };
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const seatArgs = (seat: string, ...rest: string[]) => ['--headless', '--seat', seat, '--prompt-file', prompt, '--cwd', scratch, ...rest];

  function snapshotWith(used: Record<string, number>) {
    const windowsAt = (usedPct: number) => [{ label: 'session', kind: 'rolling', usedPct, resetsAt: '2026-10-29T13:00:00.000Z' }, { label: 'weekly', kind: 'weekly', usedPct, resetsAt: '2026-11-01T10:00:00.000Z' }];
    const entries = IDS.map((id) => (id in used ? { id, displayName: id, status: 'ok', windows: windowsAt(used[id]), fetchedAt: NOW } : { id, displayName: id, status: 'unavailable', reason: 'gone', windows: [], fetchedAt: NOW }));
    writeFileSync(join(scratch, 'snapshot.json'), JSON.stringify(entries));
  }

  it('launches the seat from routes.json home, ignoring legacy home env vars, without probing, and exits with the child code', async () => {
    const { spawn, spawner } = fakeSpawner(3);
    expect(await runHeadless(ioWith(missing), env, seatArgs('model-x high claude-work', '--timeout', '60'), CLOCK, spawner)).toEqual({ err: '', code: 3 });
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: 'claude', args: ['--model', 'model-x', '--effort', 'high', '-p'], env: { CLAUDE_CONFIG_DIR: '/home/tester/.claude-work', PWD: scratch }, cwd: scratch, stdin: prompt, timeoutMs: 60000 });
    const animus = fakeSpawner(0);
    await runHeadless(ioWith(missing), env, seatArgs('model-x high claude-animus'), CLOCK, animus.spawner);
    expect(animus.spawn.mock.calls[0][0].env).toEqual({ CLAUDE_CONFIG_DIR: '/home/tester/.claude-animus', PWD: scratch });
    const codexAnimus = fakeSpawner(0);
    await runHeadless(ioWith(missing), env, seatArgs('model-i high codex-animus'), CLOCK, codexAnimus.spawner);
    expect(codexAnimus.spawn.mock.calls[0][0].env).toEqual({ CODEX_HOME: '/home/tester/.codex-animus', PWD: scratch });
    const plain = fakeSpawner(0);
    await runHeadless(ioWith(missing), env, seatArgs('model-a high claude'), CLOCK, plain.spawner);
    expect(plain.spawn.mock.calls[0][0].env).toEqual({ PWD: scratch });
    expect(missing).not.toHaveBeenCalled();
  });

  it('resolves the route as plain run does without --seat, --high and --max-age included', async () => {
    const plain = fakeSpawner();
    expect(await runHeadless(ioWith(missing), env, ['--headless', '--prompt-file', prompt, '--cwd', scratch, '--max-age', '600'], CLOCK, plain.spawner)).toEqual({ err: '', code: 0 });
    expect(plain.spawn.mock.calls[0][0]).toMatchObject({ command: 'codex', args: ['exec', '--model', 'model-i', '-c', 'model_reasoning_effort=high', '-'] });
    const high = fakeSpawner();
    await runHeadless(ioWith(missing), env, ['--headless', '--high', '--prompt-file', prompt, '--cwd', scratch, '--max-age', '600'], CLOCK, high.spawner);
    expect(high.spawn.mock.calls[0][0].args).toEqual(['exec', '--model', 'model-i', '-c', 'model_reasoning_effort=xhigh', '-']);
    expect(missing).not.toHaveBeenCalled();
  });

  it('prints none and exits 1 when nothing routes', async () => {
    const { spawn, spawner } = fakeSpawner();
    expect(await runHeadless(ioWith(missing), env, ['--headless', '--prompt-file', prompt, '--cwd', scratch], CLOCK, spawner)).toEqual({ err: 'none\n', code: 1 });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('exits 124 on a timeout and 127 when the CLI is not on PATH', async () => {
    expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude', '--timeout', '1'), CLOCK, fakeSpawner('timeout').spawner)).toEqual({ err: '', code: 124 });
    expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude'), CLOCK, fakeSpawner('missing').spawner)).toEqual({ err: 'dandelion: claude: command not found\n', code: 127 });
  });

  it('checks a kilo seat with a fresh profile and refuses it at or below $10', async () => {
    const low = fakeSpawner();
    expect(await runHeadless(ioWith(kiloAt(10)), env, seatArgs('vendor/model-k max kilo'), CLOCK, low.spawner)).toEqual({ err: 'dandelion: kilo balance at or below $10\n', code: 1 });
    expect(low.spawn).not.toHaveBeenCalled();
    const ok = fakeSpawner();
    expect(await runHeadless(ioWith(kiloAt(14.15)), env, seatArgs('vendor/model-k max kilo'), CLOCK, ok.spawner)).toEqual({ err: '', code: 0 });
    expect(ok.spawn.mock.calls[0][0]).toMatchObject({ command: 'kilo', args: ['run', '--model', 'vendor/model-k', '--variant', 'max', 'Create ok.txt'], stdin: undefined });
  });

  describe('when the account hits its limit', () => {
    const blockedFile = () => join(scratch, 'blocked.json');
    const blocks = () => JSON.parse(readFileSync(blockedFile(), 'utf8'));

    it('blocks a claude-family account until the reset its final result names, and exits 75', async () => {
      const { spawner } = fakeSpawner(1, { stdout: `${LIMIT_RESULT}\n` });
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude-work'), CLOCK, spawner)).toEqual({ err: 'dandelion: claude-work hit its limit; not routed until 2026-10-29T17:00:00.000Z\n', code: 75 });
      expect(blocks()).toEqual({ 'claude-work': '2026-10-29T17:00:00.000Z' });
    });

    it('keeps the child code when the run did not hit a limit, and writes nothing', async () => {
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude-work'), CLOCK, fakeSpawner(1, { stdout: `${SPEND}\n` }).spawner)).toEqual({ err: '', code: 1 });
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-x high kimi'), CLOCK, fakeSpawner(1, { stdout: `${LIMIT_RESULT}\n` }).spawner)).toEqual({ err: '', code: 1 });
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude'), CLOCK, fakeSpawner(0, { stdout: `${LIMIT_RESULT}\n` }).spawner)).toEqual({ err: '', code: 0 });
      expect(existsSync(blockedFile())).toBe(false);
    });

    it('still exits 75 when the block cannot be saved', async () => {
      const unwritable = { ...env, DANDELION_STATE_FILE: join(prompt, 'state', 'eligibility.json') };
      expect(await runHeadless(ioWith(missing), unwritable, seatArgs('model-a high claude'), CLOCK, fakeSpawner(1, { stdout: LIMIT_RESULT }).spawner)).toEqual({ err: 'dandelion: claude hit its limit; not routed until 2026-10-29T17:00:00.000Z\n', code: 75 });
    });

    it('refuses a blocked --seat with 75 and launches nothing, after the usage checks', async () => {
      writeFileSync(blockedFile(), JSON.stringify({ 'claude-work': '2026-10-29T17:00:00.000Z' }));
      const { spawn, spawner } = fakeSpawner();
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude-work'), CLOCK, spawner)).toEqual({ err: 'dandelion: claude-work hit its limit; not routed until 2026-10-29T17:00:00.000Z\n', code: 75 });
      expect(await runHeadless(ioWith(missing), env, ['--headless', '--seat', 'model-a high claude-work', '--cwd', scratch], CLOCK, spawner)).toEqual({ err: 'dandelion: run: --prompt-file is required\n', code: 2 });
      expect(spawn).not.toHaveBeenCalled();
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-a high claude-work'), { ...CLOCK, now: '2026-10-29T17:00:00.000Z' }, spawner)).toEqual({ err: '', code: 0 });
    });

    const CREDITS_RUN = 'ERROR: Your workspace is out of credits. Ask your workspace owner to refill in order to continue.\n'.repeat(2) + 'tokens used\n175,593\n';

    it('holds a routed codex account out of credits until the 5-hour reset it was routed on, and exits 75', async () => {
      const windows = [{ label: 'weekly', kind: 'weekly', usedPct: 10, resetsAt: '2026-11-01T10:00:00.000Z' }, { label: '5h', kind: 'rolling', usedPct: 10, resetsAt: '2026-10-29T18:30:00.000Z' }];
      const unavailable = (id: string) => ({ id, displayName: id, status: 'unavailable', reason: 'gone', windows: [], fetchedAt: NOW });
      writeFileSync(join(scratch, 'snapshot.json'), JSON.stringify(IDS.map((id) => (id === 'codex' ? { id, displayName: id, status: 'ok', windows, fetchedAt: NOW } : unavailable(id)))));
      const { spawn, spawner } = fakeSpawner(1, { stderr: CREDITS_RUN });
      expect(await runHeadless(ioWith(missing), env, ['--headless', '--prompt-file', prompt, '--cwd', scratch, '--max-age', '600'], CLOCK, spawner)).toEqual({ err: 'dandelion: codex hit its limit; not routed until 2026-10-29T18:30:00.000Z\n', code: 75 });
      expect(spawn.mock.calls[0][0]).toMatchObject({ command: 'codex' });
      expect(blocks()).toEqual({ codex: '2026-10-29T18:30:00.000Z' });
    });

    it('holds a codex --seat out of credits for an hour, since no usage was read for it', async () => {
      expect(await runHeadless(ioWith(missing), env, seatArgs('model-i high codex-animus'), CLOCK, fakeSpawner(1, { stderr: CREDITS_RUN }).spawner)).toEqual({ err: 'dandelion: codex-animus hit its limit; not routed until 2026-10-29T15:05:00.000Z\n', code: 75 });
      expect(blocks()).toEqual({ 'codex-animus': '2026-10-29T15:05:00.000Z' });
    });

    it('routes the next call around the blocked account', async () => {
      writeFileSync(blockedFile(), JSON.stringify({ codex: '2026-10-29T17:00:00.000Z' }));
      const { spawn, spawner } = fakeSpawner();
      expect(await runHeadless(ioWith(missing), env, ['--headless', '--prompt-file', prompt, '--cwd', scratch, '--max-age', '600'], CLOCK, spawner)).toEqual({ err: 'none\n', code: 1 });
      expect(spawn).not.toHaveBeenCalled();
    });
  });

  it.each<[string, () => string[], () => string]>([
    ['a missing --prompt-file', () => ['--headless', '--seat', 'model-a high claude', '--cwd', scratch], () => 'dandelion: run: --prompt-file is required\n'],
    ['an unreadable prompt file', () => ['--headless', '--seat', 'model-a high claude', '--prompt-file', join(scratch, 'nope.md'), '--cwd', scratch], () => `dandelion: run: prompt file ${join(scratch, 'nope.md')} cannot be read\n`],
    ['a prompt file that is a folder', () => ['--headless', '--seat', 'model-a high claude', '--prompt-file', scratch, '--cwd', scratch], () => `dandelion: run: prompt file ${scratch} cannot be read\n`],
    ['a missing cwd', () => ['--headless', '--seat', 'model-a high claude', '--prompt-file', prompt, '--cwd', join(scratch, 'nope')], () => `dandelion: run: --cwd ${join(scratch, 'nope')} is not a directory\n`],
    ['a cwd that is a file', () => ['--headless', '--seat', 'model-a high claude', '--prompt-file', prompt, '--cwd', prompt], () => `dandelion: run: --cwd ${prompt} is not a directory\n`],
    ['an unknown account', () => seatArgs('model-a high claudee'), () => 'dandelion: run: unknown account claudee\n'],
    ['a bad line', () => seatArgs('model-a  high claude'), () => 'dandelion: run: --seat "model-a  high claude" is not "<model> [effort] <account>"\n'],
    ['no template', () => seatArgs('model-c high agy'), () => 'dandelion: run: no headless template for agy\n']
  ])('exits 2 without launching for %s', async (_case, args, err) => {
    const { spawn, spawner } = fakeSpawner();
    expect(await runHeadless(ioWith(missing), env, args(), CLOCK, spawner)).toEqual({ err: err(), code: 2 });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('exits 2 for a {prompt} template with a prompt over 120000 bytes', async () => {
    writeFileSync(prompt, 'a'.repeat(120001));
    const { spawn, spawner } = fakeSpawner();
    expect(await runHeadless(ioWith(missing), env, seatArgs('model-d kimi'), CLOCK, spawner)).toEqual({ err: 'dandelion: run: prompt too long for kimi; use a stdin or {promptFile} template\n', code: 2 });
    expect(spawn).not.toHaveBeenCalled();
  });

  describe('without --seat, with a prompt over 120000 bytes', () => {
    const routedArgs = (...rest: string[]) => ['--headless', '--prompt-file', prompt, '--cwd', scratch, '--max-age', '600', ...rest];

    it('routes around kimi, which has the most headroom, to an account whose template takes it', async () => {
      snapshotWith({ kimi: 0, codex: 10 });
      const short = fakeSpawner();
      expect(await runHeadless(ioWith(missing), env, routedArgs(), CLOCK, short.spawner)).toEqual({ err: '', code: 0 });
      expect(short.spawn.mock.calls[0][0]).toMatchObject({ command: 'kimi', args: ['--model', 'model-d', '-p', 'Create ok.txt'] });
      writeFileSync(prompt, 'a'.repeat(120001));
      const long = fakeSpawner();
      expect(await runHeadless(ioWith(missing), env, routedArgs(), CLOCK, long.spawner)).toEqual({ err: '', code: 0 });
      expect(long.spawn).toHaveBeenCalledOnce();
      expect(long.spawn.mock.calls[0][0]).toMatchObject({ command: 'codex', args: ['exec', '--model', 'model-i', '-c', 'model_reasoning_effort=high', '-'], stdin: prompt });
    });

    it.each([[[]], [['--high']]])('prints none and exits 1 when only inline-template or template-less accounts route, %j', async (extra) => {
      snapshotWith({ kimi: 0, agy: 0 });
      writeFileSync(prompt, 'a'.repeat(120001));
      const { spawn, spawner } = fakeSpawner();
      expect(await runHeadless(ioWith(missing), env, routedArgs(...extra), CLOCK, spawner)).toEqual({ err: 'none\n', code: 1 });
      expect(spawn).not.toHaveBeenCalled();
    });
  });

  it('exits 2 with the routes file fault for a bad routes.json', async () => {
    const path = join(scratch, 'nope.json');
    expect(await runHeadless(ioWith(missing), { ...env, DANDELION_ROUTES_FILE: path }, seatArgs('model-a high claude'), CLOCK, fakeSpawner().spawner)).toEqual({ err: `dandelion: routes file ${path}: cannot be read\n`, code: 2 });
  });

  describe('with custom configured accounts', () => {
    const base = () => JSON.parse(readFileSync(ROUTES_FILE, 'utf8'));
    const customRoutes = () => {
      const file = join(scratch, 'custom-routes.json');
      const codexHome = join(scratch, 'codex-home');
      writeFileSync(file, JSON.stringify({
        accounts: [
          { id: 'codex-team', driver: 'codex', home: codexHome },
          { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
          { id: 'claude-bare', driver: 'claude' },
          { id: 'grok-team', driver: 'grok' },
          { id: 'agy-team', driver: 'agy' },
          { id: 'kimi-team', driver: 'kimi' },
          { id: 'kilo-team', driver: 'kilo' },
          { id: 'kilo-backup', driver: 'kilo' }
        ],
        route: {
          'codex-team': { standard: 'gpt-x high', max: 'gpt-x xhigh' },
          'claude-team': { standard: 'claude-x high', max: 'claude-x max' },
          'claude-bare': { standard: 'claude-x high', max: 'claude-x max' },
          'grok-team': { standard: 'grok-x xhigh', max: 'grok-x xhigh' },
          'agy-team': { standard: 'agy-x high', max: 'agy-x high' },
          'kimi-team': { standard: 'kimi-x max', max: 'kimi-x max' },
          'kilo-team': { standard: 'kilo-x max', max: 'kilo-x max' },
          'kilo-backup': { standard: 'kilo-y max', max: 'kilo-y max' }
        },
        high: base().high,
        headless: {
          claude: TEMPLATE,
          codex: { before: ['exec'], after: ['--dangerously-bypass-approvals-and-sandbox', '-'], stdin: true },
          agy: { before: [], after: ['--dangerously-skip-permissions', '-p', '{prompt}'], stdin: false },
          kimi: { before: [], after: ['-p', '{prompt}'], stdin: false },
          grok: { before: [], after: ['--prompt-file', '{promptFile}'], stdin: false },
          kilo: { before: ['run'], after: ['{prompt}'], stdin: false }
        }
      }));
      return { codexHome, customEnv: { ...env, DANDELION_ROUTES_FILE: file } };
    };
    const fakeProbe = (id: string, usedPct: number): ProviderProbe => ({
      id,
      probe: async () => ({ id, displayName: id, status: 'ok', windows: [{ label: '5h', kind: 'rolling', usedPct }], fetchedAt: NOW })
    });
    const kiloProbeEntry = (id: string, amount: number): ProviderProbe => ({
      id,
      probe: async () => ({ id, displayName: id, status: 'ok', windows: [], balance: { amount, currency: '$' }, fetchedAt: NOW })
    });

    it('launches codex-team with CODEX_HOME and blocks it on stderr usage-limit lines', async () => {
      const { codexHome, customEnv } = customRoutes();
      const stderr = "You've hit your usage limit. Please try again in 2 hours 5 minutes.\ntokens used\n9,912\n";
      const { spawn, spawner } = fakeSpawner(1, { stderr });
      expect(await runHeadless(ioWith(missing), customEnv, seatArgs('gpt-x high codex-team'), CLOCK, spawner)).toEqual({
        err: 'dandelion: codex-team hit its limit; not routed until 2026-10-29T16:10:00.000Z\n',
        code: 75
      });
      expect(spawn).toHaveBeenCalledExactlyOnceWith({
        command: 'codex',
        args: ['exec', '--model', 'gpt-x', '-c', 'model_reasoning_effort=high', '--dangerously-bypass-approvals-and-sandbox', '-'],
        env: { CODEX_HOME: codexHome, PWD: scratch },
        cwd: scratch,
        stdin: prompt,
        timeoutMs: undefined
      });
      expect(JSON.parse(readFileSync(join(scratch, 'blocked.json'), 'utf8'))).toEqual({ 'codex-team': '2026-10-29T16:10:00.000Z' });
    });

    it('launches claude-team with expanded home, leaves bare accounts without home env, and reads limit hits by driver', async () => {
      const { customEnv } = customRoutes();
      const claude = fakeSpawner(1, { stdout: `${LIMIT_RESULT}\n` });
      expect(await runHeadless(ioWith(missing), customEnv, seatArgs('claude-x high claude-team'), CLOCK, claude.spawner)).toEqual({
        err: 'dandelion: claude-team hit its limit; not routed until 2026-10-29T17:00:00.000Z\n',
        code: 75
      });
      expect(claude.spawn.mock.calls[0][0].env).toEqual({ CLAUDE_CONFIG_DIR: '/home/tester/.claude-team', PWD: scratch });
      const bare = fakeSpawner(0);
      await runHeadless(ioWith(missing), customEnv, seatArgs('claude-x high claude-bare'), CLOCK, bare.spawner);
      expect(bare.spawn.mock.calls[0][0].env).toEqual({ PWD: scratch });
      const agy = fakeSpawner(1, { stderr: 'error: Individual quota reached. Resets in 2h.\n' });
      expect(await runHeadless(ioWith(missing), customEnv, seatArgs('agy-x high agy-team'), CLOCK, agy.spawner)).toEqual({
        err: 'dandelion: agy-team hit its limit; not routed until 2026-10-29T16:05:00.000Z\n',
        code: 75
      });
      const grok = fakeSpawner(1, { stderr: "Error: You've reached your usage limit\n" });
      expect(await runHeadless(ioWith(missing), customEnv, seatArgs('grok-x xhigh grok-team'), CLOCK, grok.spawner)).toEqual({
        err: 'dandelion: grok-team hit its limit; not routed until 2026-10-29T15:05:00.000Z\n',
        code: 75
      });
      const kimi = fakeSpawner(1, { stdout: `${LIMIT_RESULT}\n` });
      expect(await runHeadless(ioWith(missing), customEnv, seatArgs('kimi-x max kimi-team'), CLOCK, kimi.spawner)).toEqual({ err: '', code: 1 });
    });

    it('rejects unknown seat accounts before reading prompt or cwd', async () => {
      const { customEnv } = customRoutes();
      const args = ['--headless', '--seat', 'gpt-x high nobody', '--prompt-file', 'p', '--cwd', 'd'];
      expect(await runHeadless(ioWith(missing), customEnv, args, CLOCK, fakeSpawner().spawner)).toEqual({
        err: 'dandelion: run: unknown account nobody\n',
        code: 2
      });
    });

    it('never routes an unseated prompt over 120000 bytes to custom kimi or agy accounts', async () => {
      const { customEnv } = customRoutes();
      writeFileSync(prompt, 'a'.repeat(120001));
      probesSpy.mockReturnValueOnce([fakeProbe('kimi-team', 0), fakeProbe('agy-team', 0), fakeProbe('codex-team', 30)]);
      const routed = fakeSpawner();
      expect(await runHeadless(ioWith(missing), customEnv, ['--headless', '--prompt-file', prompt, '--cwd', scratch], CLOCK, routed.spawner)).toEqual({ err: '', code: 0 });
      expect(routed.spawn.mock.calls[0][0].command).toBe('codex');
      probesSpy.mockReturnValueOnce([fakeProbe('kimi-team', 0), fakeProbe('agy-team', 0)]);
      const none = fakeSpawner();
      expect(await runHeadless(ioWith(missing), customEnv, ['--headless', '--prompt-file', prompt, '--cwd', scratch], CLOCK, none.spawner)).toEqual({ err: 'none\n', code: 1 });
      expect(none.spawn).not.toHaveBeenCalled();
    });

    it('guards custom kilo-driver accounts for both --seat and unseated runs, excluding all kilo accounts on failure', async () => {
      const { customEnv } = customRoutes();
      const lowSeat = fakeSpawner();
      expect(await runHeadless(ioWith(kiloAt(10)), customEnv, seatArgs('kilo-x max kilo-team'), CLOCK, lowSeat.spawner)).toEqual({
        err: 'dandelion: kilo balance at or below $10\n',
        code: 1
      });
      expect(lowSeat.spawn).not.toHaveBeenCalled();
      probesSpy.mockReturnValueOnce([kiloProbeEntry('kilo-team', 14.15), kiloProbeEntry('kilo-backup', 14.15)]);
      const lowRouted = fakeSpawner();
      expect(await runHeadless(ioWith(kiloAt(10)), customEnv, ['--headless', '--prompt-file', prompt, '--cwd', scratch], CLOCK, lowRouted.spawner)).toEqual({ err: 'none\n', code: 1 });
      expect(lowRouted.spawn).not.toHaveBeenCalled();
    });
  });
});

describe('realHeadlessSpawner', () => {
  let scratch = '';

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'dandelion-headless-spawn-')));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const node = async (script: string, extra: { stdin?: string; timeoutMs?: number; env?: Record<string, string> } = {}) =>
    (await realHeadlessSpawner.spawn({ command: process.execPath, args: ['-e', script], env: extra.env ?? {}, cwd: scratch, stdin: extra.stdin, timeoutMs: extra.timeoutMs })).status;

  const listeners = () => [process.stdout, process.stderr].map((stream) => ['error', 'drain', 'close', 'finish', 'unpipe'].map((event) => stream.listenerCount(event)));

  function swallowed(stream: NodeJS.WriteStream) {
    const chunks: Buffer[] = [];
    const write = vi.spyOn(stream, 'write').mockImplementation((chunk: string | Uint8Array) => {
      chunks.push(Buffer.from(chunk));
      return true;
    });
    return { bytes: () => Buffer.concat(chunks), restore: () => write.mockRestore() };
  }

  it('runs in cwd with the env merged over the process env and resolves the exit code', async () => {
    expect(await node(`process.exit(process.env.PWD === ${JSON.stringify(scratch)} ? 4 : 3)`, { env: { PWD: scratch } })).toBe(4);
    expect(await node(`process.exit(process.cwd() === ${JSON.stringify(scratch)} && process.env.flag === "yes" && process.env.PATH !== undefined ? 5 : 6)`, { env: { flag: 'yes' } })).toBe(5);
    expect(await node('process.kill(process.pid, "SIGTERM")')).toBe(143);
  });

  it('pipes the prompt file to stdin, or gives an empty stdin', async () => {
    const file = join(scratch, 'prompt.md');
    writeFileSync(file, 'hi there');
    const reader = 'let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => process.exit(d === "hi there" ? 9 : d === "" ? 10 : 11))';
    expect(await node(reader, { stdin: file })).toBe(9);
    expect(await node(reader)).toBe(10);
  });

  it('resolves missing when the command does not exist', async () => {
    expect(await realHeadlessSpawner.spawn({ command: 'dandelion-no-such-cli', args: [], env: {}, cwd: scratch })).toMatchObject({ status: 'missing', stdout: '', stderr: '' });
  });

  it('passes stdout and stderr through byte for byte, and keeps their text and when the child ended', async () => {
    const idle = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    await vi.waitFor(() => expect(listeners()).toEqual(idle));
    const [out, err] = [swallowed(process.stdout), swallowed(process.stderr)];
    try {
      const script = 'process.stdout.write(Buffer.from([0x68, 0xff, 0x00, 0x0a])); process.stderr.write("oops\\n"); process.stdout.write("{\\"type\\":\\"result\\"}\\n"); process.exitCode = 3';
      const exit = await realHeadlessSpawner.spawn({ command: process.execPath, args: ['-e', script], env: {}, cwd: scratch });
      expect(out.bytes()).toEqual(Buffer.concat([Buffer.from([0x68, 0xff, 0x00, 0x0a]), Buffer.from('{"type":"result"}\n')]));
      expect(err.bytes().toString()).toBe('oops\n');
      expect(exit).toMatchObject({ status: 3, stdout: 'h\ufffd\u0000\n{"type":"result"}\n', stderr: 'oops\n' });
      expect(Date.parse(exit.endedAt)).toBeGreaterThan(Date.now() - 60000);
      expect(listeners()).toEqual(idle);
    } finally {
      out.restore();
      err.restore();
    }
  });

  it('keeps only the last MiB of a long output, the final line whole', async () => {
    const out = swallowed(process.stdout);
    try {
      const exit = await realHeadlessSpawner.spawn({ command: process.execPath, args: ['-e', 'for (let i = 0; i < 48; i += 1) process.stdout.write("a".repeat(65536)); process.stdout.write("\\nlast line\\n")'], env: {}, cwd: scratch });
      expect(out.bytes()).toHaveLength(48 * 65536 + 11);
      expect(exit.stdout.endsWith('a\nlast line\n')).toBe(true);
      expect(exit.stdout.length).toBeGreaterThanOrEqual(1024 * 1024);
      expect(exit.stdout.length).toBeLessThan(2 * 1024 * 1024);
    } finally {
      out.restore();
    }
  });

  it('resolves timeout once a child that outlives --timeout has been stopped', async () => {
    expect(await node('setInterval(() => undefined, 1000)', { timeoutMs: 200 })).toBe('timeout');
  });

  describe('with a fake child', () => {
    const streams: PassThrough[] = [];
    const piped = () => {
      const stream = new PassThrough();
      streams.push(stream);
      return stream;
    };
    const fakeChild = () => Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill: vi.fn(), stdout: piped(), stderr: piped() });
    afterEach(async () => {
      streams.splice(0).forEach((stream) => stream.destroy());
      await new Promise((resolve) => setImmediate(resolve));
    });
    const counts = () => ['SIGINT', 'SIGTERM', 'SIGHUP'].map((name) => process.listenerCount(name));

    it.each<[NodeJS.Signals, number]>([['SIGTERM', 143], ['SIGHUP', 129], ['SIGINT', 130]])('forwards %s to the child and resolves only after it exits with %i', async (signal, status) => {
      const child = fakeChild();
      spawnSpy.mockImplementationOnce(() => child);
      const before = counts();
      const running = realHeadlessSpawner.spawn({ command: 'claude', args: [], env: {}, cwd: scratch });
      const settled = vi.fn();
      void running.then(settled);
      process.emit(signal);
      await Promise.resolve();
      expect(child.kill).toHaveBeenCalledExactlyOnceWith(signal);
      expect(settled).not.toHaveBeenCalled();
      child.emit('close', null, signal);
      expect((await running).status).toBe(status);
      expect(counts()).toEqual(before);
    });

    it('sends SIGTERM at the timeout, SIGKILL 5s later, and resolves timeout after the child exits', async () => {
      vi.useFakeTimers();
      try {
        const child = fakeChild();
        spawnSpy.mockImplementationOnce(() => child);
        const before = counts();
        const running = realHeadlessSpawner.spawn({ command: 'claude', args: [], env: {}, cwd: scratch, timeoutMs: 1000 });
        await vi.advanceTimersByTimeAsync(999);
        expect(child.kill).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(child.kill).toHaveBeenLastCalledWith('SIGTERM');
        await vi.advanceTimersByTimeAsync(5000);
        expect(child.kill).toHaveBeenLastCalledWith('SIGKILL');
        child.emit('exit', null, 'SIGKILL');
        child.emit('close', null, 'SIGKILL');
        expect((await running).status).toBe('timeout');
        expect(counts()).toEqual(before);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('clears the timeout when the child exits first', async () => {
      vi.useFakeTimers();
      try {
        const child = fakeChild();
        spawnSpy.mockImplementationOnce(() => child);
        const running = realHeadlessSpawner.spawn({ command: 'claude', args: [], env: {}, cwd: scratch, timeoutMs: 1000 });
        child.emit('close', 0, null);
        expect((await running).status).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        expect(child.kill).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('stops reading the child stream whose destination fails, so the child sees the broken pipe as before', async () => {
      const child = fakeChild();
      spawnSpy.mockImplementationOnce(() => child);
      const before = listeners();
      const running = realHeadlessSpawner.spawn({ command: 'claude', args: [], env: {}, cwd: scratch });
      process.stdout.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      expect([child.stdout.destroyed, child.stderr.destroyed]).toEqual([true, false]);
      child.stderr.destroy();
      await new Promise((resolve) => setImmediate(resolve));
      expect(listeners()).toEqual(before);
      child.emit('close', 1, null);
      expect((await running).status).toBe(1);
    });

    it('stops reading streams a leftover process holds open 5s after the child exits', async () => {
      vi.useFakeTimers();
      try {
        const child = fakeChild();
        spawnSpy.mockImplementationOnce(() => child);
        const running = realHeadlessSpawner.spawn({ command: 'claude', args: [], env: {}, cwd: scratch });
        child.emit('exit', 4, null);
        await vi.advanceTimersByTimeAsync(4999);
        expect([child.stdout.destroyed, child.stderr.destroyed]).toEqual([false, false]);
        await vi.advanceTimersByTimeAsync(1);
        expect([child.stdout.destroyed, child.stderr.destroyed]).toEqual([true, true]);
        child.emit('close', 4, null);
        expect((await running).status).toBe(4);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
