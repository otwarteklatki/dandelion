import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProbeIo } from './app/index.ts';

const MAIN_URL = new URL('./main.ts', import.meta.url).href;
const MAIN = fileURLToPath(MAIN_URL);
const ROUTES_FILE = fileURLToPath(new URL('./routes.fixture.json', import.meta.url));
const LINES = JSON.parse(readFileSync(ROUTES_FILE, 'utf8'));

vi.mock('./app/index.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./app/index.ts')>();
  const stubIo: ProbeIo = {
    runner: { run: async () => ({ stdout: JSON.stringify({ balance: 14.15 }), stderr: '' }) },
    launcher: { launch: async () => undefined },
    fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
    reader: { homeDir: () => '/nowhere', read: async () => undefined, isDirectory: async () => false },
    spawner: { spawn: () => { throw new Error('codex app-server is never started'); } }
  };
  return { ...original, realIo: stubIo, runRoute: vi.fn(original.runRoute), runJson: vi.fn(original.runJson), runLine: vi.fn(original.runLine), runWaybar: vi.fn(original.runWaybar), runRun: vi.fn(original.runRun) };
});

const { main, runIfMain } = await import('./main.ts');
const { runJson, runLine, runWaybar, runRoute, runRun, realRunSpawner, realHeadlessSpawner } = await import('./app/index.ts');
const { highRouteLine, openRoutes, routeLine } = await import('./domain/index.ts');

const routeIo: ProbeIo = {
  runner: { run: async (command) => ({ stdout: command === 'claude' ? 'Current week (all models): 86% used' : '', stderr: '' }) },
  launcher: { launch: async () => undefined },
  fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
  reader: { homeDir: () => '/nowhere', read: async () => undefined, isDirectory: async () => false },
  spawner: { spawn: () => { throw new Error('codex app-server is never started'); } }
};

const profileIo: ProbeIo = {
  runner: { run: async () => ({ stdout: JSON.stringify({ name: 'Max', balance: 14.15 }), stderr: '' }) },
  launcher: { launch: async () => undefined },
  fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
  reader: { homeDir: () => '/nowhere', read: async () => undefined, isDirectory: async () => false },
  spawner: { spawn: () => { throw new Error('codex app-server is never started'); } }
};

const lowProfileIo: ProbeIo = {
  ...profileIo,
  runner: {
    run: async (command, args, timeoutMs, env) =>
      command === 'kilo' ? { stdout: JSON.stringify({ balance: 10 }), stderr: '' } : profileIo.runner.run(command, args, timeoutMs, env)
  }
};

const ENTER_ALTERNATE = '\x1b[?1049h\x1b[?25l';

function procOf(argv: string[], stdinTTY: boolean | undefined, stdoutTTY: boolean | undefined, env: Record<string, string> = { DANDELION_ROUTES_FILE: ROUTES_FILE }) {
  const writes: string[] = [];
  const errors: string[] = [];
  const keyboard = Object.assign(new EventEmitter(), { setRawMode: vi.fn(), setEncoding: vi.fn(), pause: vi.fn(), resume: vi.fn(), isTTY: stdinTTY });
  const stdout = { isTTY: stdoutTTY, rows: 60, write: (text: string) => writes.push(text) };
  const stderr = { write: (text: string) => errors.push(text) };
  const proc = { argv, env: { NO_COLOR: '1', ...env }, stdin: keyboard, stdout, stderr, exit: vi.fn() };
  return { proc, keyboard, output: () => writes.join(''), errors: () => errors.join('') };
}

function writeFixture(dir: string, name: string, body: string): void {
  const script = join(dir, name);
  writeFileSync(script, `#!/bin/sh\n${body}\n`);
  chmodSync(script, 0o755);
}

function linkNodeAndShell(dir: string): void {
  symlinkSync(process.execPath, join(dir, 'node'));
  symlinkSync('/bin/sh', join(dir, 'sh'));
}

function isolatedEnv(dir: string, extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { HOME: dir, PATH: dir, DANDELION_KIMI_PORT: '1', DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'missing.json'), DANDELION_CLAUDE_WORK_CONFIG_DIR: join(dir, 'missing'), DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json'), ...extra };
}

function withoutCountdowns(dashboard: string): string {
  return dashboard.split('\n').slice(1).map((line) => line.replace(/ ↻ \S+$/, '')).join('\n');
}

function runWithFixtureKilo(extraEnv: NodeJS.ProcessEnv) {
  const dir = mkdtempSync(join(tmpdir(), 'dandelion-kilo-'));
  try {
    const script = join(dir, 'kilo');
    writeFileSync(script, '#!/bin/sh\n[ "$1 $2" = "profile --json" ] || exit 2\nprintf \'{"name":"Max","email":"kilo-user@example.com","team":"Personal","balance":14.15}\\n\'\n');
    chmodSync(script, 0o755);
    writeFixture(dir, 'claude', "printf '%s\\n' 'Current week (all models): 86% used'");
    writeFixture(dir, 'agy', "printf 'Claude and GPT models\\tFive Hour Limit Remaining\\t25%%\\tsoon\\n'");
    writeFixture(dir, 'kimi', 'exit 0');
    writeFixture(dir, 'codex', "echo 'Not logged in' >&2; exit 1");
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
    delete env.NO_COLOR;
    delete env.DANDELION_KILO_REFERENCE;
    delete env.DANDELION_KIMI_PORT;
    delete env.DANDELION_CURSOR_API_BASE;
    delete env.CLAUDE_CONFIG_DIR;
    mkdirSync(join(dir, '.claude-work'));
    Object.assign(env, { HOME: dir, DANDELION_KIMI_HOME: dir, DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'no-cursor-auth.json'), DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') }, extraEnv);
    return spawnSync(process.execPath, ['src/main.ts'], { env, encoding: 'utf-8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('main', () => {
  it('trips a rolling window at exactly 90 percent', () => {
    const now = '2026-09-14T11:00:00.000Z';
    const midnight = '2026-09-15T00:00:00.000Z';
    const tripped = {
      id: 'claude',
      displayName: 'claude',
      fetchedAt: now,
      status: 'ok' as const,
      windows: [{ label: 'session', kind: 'rolling' as const, usedPct: 90 }]
    };
    const free = {
      id: 'grok',
      displayName: 'grok',
      fetchedAt: now,
      status: 'ok' as const,
      windows: [{ label: 'credits', kind: 'weekly' as const, usedPct: 95, resetsAt: '2026-09-20T00:00:00.000Z' }]
    };
    expect(routeLine(LINES, [tripped, free], now, midnight, [])).toBe('model-e xhigh grok');
    expect(highRouteLine(LINES, [
      { ...tripped, windows: [{ label: 'session', kind: 'rolling' as const, usedPct: 90 }, { label: 'Fable', kind: 'weekly' as const, usedPct: 10 }] },
      { id: 'cursor', displayName: 'cursor', fetchedAt: now, status: 'ok' as const, windows: [{ label: 'total', kind: 'weekly' as const, usedPct: 10 }] }
    ], now, [])).toBe('model-f cursor');
  });

  it('kills route edge mutants before the long suite', () => {
    const now = '2026-09-14T11:00:00.000Z';
    const midnight = '2026-09-15T00:00:00.000Z';
    const ok = (id: string, windows: { label: string; kind: 'rolling' | 'weekly' | 'other'; usedPct: number; resetsAt?: string }[]) => ({
      id, displayName: id, fetchedAt: now, status: 'ok' as const, windows
    });
    expect(routeLine(LINES, [ok('claude', [])], now, midnight, [])).toBe('none');
    expect(routeLine(LINES, [
      ok('claude', [{ label: 'weekly', kind: 'weekly', usedPct: 50, resetsAt: now }]),
      ok('agy', [{ label: '5h', kind: 'rolling', usedPct: 40 }])
    ], now, midnight, [])).toBe('model-c high agy');
    expect(routeLine(LINES, [
      ok('claude', [{ label: 'weekly', kind: 'weekly', usedPct: 50, resetsAt: '2026-09-14T10:00:00.000Z' }]),
      ok('agy', [{ label: '5h', kind: 'rolling', usedPct: 40 }])
    ], now, midnight, [])).toBe('model-c high agy');
    expect(routeLine(LINES, [
      ok('claude', [{ label: 'weekly', kind: 'weekly', usedPct: 3, resetsAt: '2026-09-14T20:00:00.000Z' }]),
      ok('agy', [{ label: '5h', kind: 'rolling', usedPct: 0 }])
    ], now, midnight, [])).toBe('model-c high agy');
    expect(highRouteLine(LINES, [
      ok('claude', [
        { label: 'session', kind: 'rolling', usedPct: 10 },
        { label: 'weekly', kind: 'weekly', usedPct: 50 },
        { label: 'Fable', kind: 'weekly', usedPct: 100 }
      ])
    ], now, [])).toBe('model-a max claude');
    expect(highRouteLine(LINES, [
      ok('claude', [
        { label: 'session', kind: 'rolling', usedPct: 10 },
        { label: 'FABLE', kind: 'weekly', usedPct: 90 }
      ]),
      ok('cursor', [{ label: 'total', kind: 'weekly', usedPct: 10 }])
    ], now, [])).toBe('model-f cursor');
  });

  it('prints the Kilo dollar balance without a synthetic gauge from a fixture on PATH', () => {
    const result = runWithFixtureKilo({});
    expect(result.status).toBe(0);
    expect(result.stdout.startsWith('\x1b[1mDANDELION ')).toBe(true);
    expect(result.stdout).toMatch(/^\S+DANDELION +\d{2}:\d{2}:\d{2}\S+\n/);
    expect(result.stdout).toContain('\x1b[90m' + '━'.repeat(72) + '\x1b[0m\nkilo\n' + 'balance $14.15'.padEnd(72) + '\n\x1b[90mapi balance · kilo\x1b[0m');
    expect(result.stdout).not.toContain('not found');
    expect(result.stdout).not.toContain('71%');
  });

  it('ignores the legacy Kilo reference setting', () => {
    const result = runWithFixtureKilo({ DANDELION_KILO_REFERENCE: '10', NO_COLOR: '1' });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('\x1b[');
    expect(result.stdout).toContain('='.repeat(72) + '\nkilo\n' + 'balance $14.15'.padEnd(72) + '\n');
  });

  it('prints claude, claude-work, agy, kimi, grok, codex and kilo panels in order from fixture CLIs on PATH', () => {
    const result = runWithFixtureKilo({ NO_COLOR: '1' });
    expect(result.status).toBe(0);
    const lines = result.stdout.split('\n');
    expect(lines.indexOf('claude')).toBeLessThan(lines.indexOf('claude-work'));
    expect(lines.indexOf('claude-work')).toBeLessThan(lines.indexOf('agy'));
    expect(lines).toContain('claude · claude-work');
    expect(lines.indexOf('agy')).toBeLessThan(lines.indexOf('kimi'));
    expect(lines.indexOf('kimi')).toBeLessThan(lines.indexOf('grok'));
    expect(lines.indexOf('grok')).toBeLessThan(lines.indexOf('codex'));
    expect(lines.indexOf('codex')).toBeLessThan(lines.indexOf('kilo'));
    expect(lines).toContain('weekly                              #################---  86%');
    expect(lines).toContain(`${'Claude+GPT · 5h'.padEnd(35)} ###############-----  75%`);
    expect(lines).toContain('claude · claude');
    expect(lines).toContain('agy · agy');
    expect(result.stdout).toContain('\nkimi\nkimi web exited without printing a token\nkimi code · kimi\n');
    expect(result.stdout).toContain('\ncodex\ncodex is not logged in\ncodex · codex\n');
    expect(lines.every((line) => [...line].length <= 72)).toBe(true);
  });

  it('writes the dashboard to stdout and nothing to stderr when the routes file is good', async () => {
    let output = '';
    const stderr = { write: vi.fn() };
    await main(profileIo, { NO_COLOR: '1', DANDELION_ROUTES_FILE: ROUTES_FILE }, { stdout: { write: (out: string) => { output += out; } }, stderr }, '2026-09-13T10:00:00.000Z');
    expect(stderr.write).toHaveBeenCalledWith('');
    expect(output).toContain('DANDELION');
    expect(output).toContain('10:00:00');
    expect(output).toContain('$14.15');
    expect(output.endsWith('\n')).toBe(true);
  });

  it('runIfMain prints the DANDELION_DISABLE warning once on stderr and routes as usual', async () => {
    const { proc, errors } = procOf(['node', MAIN, 'route'], true, true, { DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_DISABLE: ' kimi , nosuch' });
    await runIfMain(MAIN_URL, MAIN, profileIo, proc);
    expect(errors()).toBe('dandelion: DANDELION_DISABLE: unknown provider nosuch\n');
  });

  it('runIfMain writes to stdout when invoked as the entry file', async () => {
    const { proc, output } = procOf(['node', MAIN], true, undefined);
    await runIfMain(MAIN_URL, MAIN, profileIo, proc);
    expect(output()).toContain('$14.15');
    expect(output().endsWith('\n')).toBe(true);
    expect(output()).not.toContain(ENTER_ALTERNATE);
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it.each<[string, string[], boolean | undefined, boolean | undefined]>([
    ['--once on two terminals', ['node', 'main.ts', '--once'], true, true],
    ['stdout piped', ['node', 'main.ts'], true, false],
    ['stdin not a terminal', ['node', 'main.ts'], undefined, true]
  ])('runIfMain runs once with %s', async (_case, argv, stdinTTY, stdoutTTY) => {
    const { proc, output, keyboard } = procOf(argv, stdinTTY, stdoutTTY);
    await runIfMain(MAIN_URL, MAIN, profileIo, proc);
    expect(output()).toMatch(/^DANDELION +\d{2}:\d{2}:\d{2}\n/);
    expect(output()).not.toContain('probing…');
    expect(output()).not.toContain(ENTER_ALTERNATE);
    expect(keyboard.setRawMode).not.toHaveBeenCalled();
  });

  it('runIfMain runs once when invoked through a symlink to main.ts, as npm link creates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-bin-'));
    try {
      symlinkSync(MAIN, join(dir, 'dandelion'));
      const { proc, output } = procOf(['node', join(dir, 'dandelion'), '--once'], true, true);
      await runIfMain(MAIN_URL, join(dir, 'dandelion'), profileIo, proc);
      expect(output()).toMatch(/^DANDELION +\d{2}:\d{2}:\d{2}\n/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each<[string[]]>([[['--once']], [['route']], [['route', '--high']], [['--json']], [['--line']], [['--waybar']]])('runIfMain %j installs no SIGTERM or SIGHUP handler', async (args) => {
    const spawn = vi.spyOn(realRunSpawner, 'spawn').mockResolvedValue(0);
    const on = vi.spyOn(process, 'on');
    const before = [process.listenerCount('SIGTERM'), process.listenerCount('SIGHUP')];
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], true, true).proc);
    expect(on.mock.calls.filter(([name]) => name === 'SIGTERM' || name === 'SIGHUP')).toEqual([]);
    expect([process.listenerCount('SIGTERM'), process.listenerCount('SIGHUP')]).toEqual(before);
    on.mockRestore();
    spawn.mockRestore();
  });

  it('runIfMain run ignores SIGINT and forwards SIGTERM and SIGHUP only while the child runs', async () => {
    let finish: (code: number) => void = () => undefined;
    const spawn = vi.spyOn(realRunSpawner, 'spawn').mockImplementation(() => new Promise<number>((resolve) => { finish = resolve; }));
    const names: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const before = names.map((name) => process.listenerCount(name));
    const running = runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, 'run'], true, true).proc);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled());
    expect(names.map((name) => process.listenerCount(name))).toEqual(before.map((count) => count + 1));
    finish(0);
    await running;
    expect(names.map((name) => process.listenerCount(name))).toEqual(before);
    spawn.mockRestore();
  });

  it.each<[NodeJS.Signals, number]>([['SIGTERM', 143], ['SIGHUP', 129]])('runIfMain live dashboard exits %s with %i', async (signal, code) => {
    const { proc, output, keyboard } = procOf(['node', MAIN], true, true);
    const running = runIfMain(MAIN_URL, MAIN, profileIo, proc);
    await vi.waitFor(() => expect(output()).toContain('$14.15'));
    process.emit(signal);
    await running;
    expect(output().endsWith('\x1b[?25h\x1b[?1049l')).toBe(true);
    expect(keyboard.setRawMode).toHaveBeenLastCalledWith(false);
    expect(proc.exit).toHaveBeenCalledWith(code);
  });

  it('runIfMain runs the live dashboard on two terminals and exits 0 after q', async () => {
    const { proc, output, keyboard } = procOf(['node', MAIN], true, true);
    const running = runIfMain(MAIN_URL, MAIN, profileIo, proc);
    expect(output().startsWith(`${ENTER_ALTERNATE}\x1b[H\x1b[2J`)).toBe(true);
    expect(keyboard.setRawMode).toHaveBeenCalledWith(true);
    await vi.waitFor(() => expect(output()).toContain('$14.15'));
    keyboard.emit('data', 'q');
    await running;
    expect(output().endsWith('\x1b[?25h\x1b[?1049l')).toBe(true);
    expect(proc.exit).toHaveBeenCalledWith(0);
  });

  it('runIfMain route prints one line on two terminals without live mode, from the real clock and the process TZ', async () => {
    vi.mocked(runRoute).mockClear();
    const { proc, output, keyboard } = procOf(['node', MAIN, 'route', 'extra'], true, true);
    const before = new Date().toISOString();
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    const after = new Date().toISOString();
    expect(output()).toBe('model-a high claude\n');
    expect(keyboard.setRawMode).not.toHaveBeenCalled();
    expect(proc.exit).not.toHaveBeenCalled();
    const [io, env, { mode, now, zone }] = vi.mocked(runRoute).mock.calls[0];
    expect([io, env, mode, zone]).toEqual([routeIo, proc.env, 'headroom', Intl.DateTimeFormat().resolvedOptions().timeZone]);
    expect(now >= before && now <= after).toBe(true);
  });

  it.each<[string[], string, string]>([
    [['route', '--high'], 'high', 'model-h1 max claude\n'],
    [['route', 'extra', '--high'], 'high', 'model-h1 max claude\n'],
    [['route'], 'headroom', 'model-a high claude\n'],
    [['route', '--High'], 'headroom', 'model-a high claude\n']
  ])('runIfMain %j uses the --high chain only when an exact --high follows route', async (args, mode, line) => {
    vi.mocked(runRoute).mockClear();
    const { proc, output } = procOf(['node', MAIN, ...args], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toBe(line);
    expect(vi.mocked(runRoute).mock.calls[0][2].mode).toBe(mode);
  });

  it.each<[string[], string, string]>([
    [['route', '--why'], 'headroom', 'model-a high claude\n'],
    [['route', '--high', '--why'], 'high', 'model-h1 max claude\n'],
    [['route', '--why', '--high'], 'high', 'model-h1 max claude\n']
  ])('runIfMain %j asks for the explanation and keeps the route line first', async (args, mode, line) => {
    vi.mocked(runRoute).mockClear();
    const { proc, output } = procOf(['node', MAIN, ...args], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    const [first, ...explanation] = output().trimEnd().split('\n');
    expect([first, explanation.length > 0, explanation.length <= 2]).toEqual([line.trimEnd(), true, true]);
    expect(vi.mocked(runRoute).mock.calls[0][2]).toMatchObject({ mode, why: true });
  });

  it.each<[string[], number | undefined]>([
    [['route', '--max-age', '30'], 30],
    [['route', '--high', '--max-age', '5', '--why'], 5],
    [['route', '--why', '--max-age', '1'], 1],
    [['route'], undefined],
    [['route', '--max-age'], undefined],
    [['route', '--max-age', '0'], undefined],
    [['route', '--max-age', '-5'], undefined],
    [['route', '--max-age', '1.5'], undefined],
    [['route', '--max-age', 'abc'], undefined],
    [['route', '--max-age', '--high'], undefined],
    [['route', '--max-age=30'], undefined],
    [['route', '30'], undefined]
  ])('runIfMain %j passes max age %s to route', async (args, maxAge) => {
    vi.mocked(runRoute).mockClear();
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], false, false).proc);
    expect(vi.mocked(runRoute).mock.calls[0][2].maxAge).toBe(maxAge);
  });

  describe('the one-shot dashboard with --max-age', () => {
    const IDS = ['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo'];

    function snapshotEnv(): { dir: string; env: Record<string, string>; fetchedAt: string } {
      const dir = mkdtempSync(join(tmpdir(), 'dandelion-once-'));
      const fetchedAt = new Date().toISOString();
      mkdirSync(join(dir, 'state'));
      const entries = IDS.map((id) => ({ id, displayName: id, status: 'ok', windows: [{ label: 'weekly', kind: 'weekly', usedPct: 42 }], fetchedAt }));
      writeFileSync(join(dir, 'state', 'snapshot.json'), JSON.stringify(entries));
      return { dir, fetchedAt, env: { DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') } };
    }

    const probed = vi.fn();
    const watched: ProbeIo = { ...routeIo, runner: { run: async (...call) => { probed(); return routeIo.runner.run(...call); } } };

    it.each<[string[], boolean, boolean, boolean]>([
      [['--once', '--max-age', '600'], true, true, false],
      [['--max-age', '600'], false, true, false],
      [['--max-age', '600'], true, false, false],
      [['--once', '--max-age', '0'], true, true, true],
      [['--once', '--max-age', '1.5'], true, true, true],
      [['--once', '--max-age'], true, true, true],
      [['--once'], true, true, true]
    ])('runIfMain %j (stdin tty %s, stdout tty %s) probes: %s', async (args, stdinTTY, stdoutTTY, probes) => {
      const { dir, env } = snapshotEnv();
      probed.mockClear();
      try {
        const { proc, output } = procOf(['node', MAIN, ...args], stdinTTY, stdoutTTY, env);
        await runIfMain(MAIN_URL, MAIN, watched, proc);
        expect(output()).toContain('DANDELION');
        expect(output()).not.toContain(ENTER_ALTERNATE);
        expect(probed.mock.calls.length > 0).toBe(probes);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('ignores --max-age in the live dashboard', async () => {
      const { dir, env } = snapshotEnv();
      probed.mockClear();
      try {
        const { proc, keyboard, output } = procOf(['node', MAIN, '--max-age', '600'], true, true, env);
        const running = runIfMain(MAIN_URL, MAIN, watched, proc);
        await vi.waitFor(() => expect(output()).toContain(ENTER_ALTERNATE));
        keyboard.emit('data', 'q');
        await running;
        expect(probed.mock.calls.length > 0).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  it('runIfMain route never asks for the explanation without --why', async () => {
    vi.mocked(runRoute).mockClear();
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, 'route', '--Why'], false, false).proc);
    expect(vi.mocked(runRoute).mock.calls[0][2].why).toBe(false);
  });

  it.each<[string[], string, string]>([
    [['--high', MAIN, 'route'], 'headroom', 'model-a high claude\n'],
    [['node', '--high', 'route'], 'headroom', 'model-a high claude\n']
  ])('runIfMain %j ignores a --high that comes before route', async (argv, mode, line) => {
    vi.mocked(runRoute).mockClear();
    const { proc, output } = procOf(argv, false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toBe(line);
    expect(vi.mocked(runRoute).mock.calls[0][2].mode).toBe(mode);
  });

  it('runIfMain prints identical usage for --help, -h and help, listing every command', async () => {
    const texts: string[] = [];
    for (const arg of ['--help', '-h', 'help']) {
      const { proc, output } = procOf(['node', MAIN, arg], true, true);
      await runIfMain(MAIN_URL, MAIN, routeIo, proc);
      texts.push(output());
    }
    expect(new Set(texts).size).toBe(1);
    for (const command of ['dandelion run', 'dandelion run --high', 'dandelion --json', 'dandelion --line', 'dandelion --waybar', 'dandelion route --why', 'dandelion route --max-age <seconds>', 'dandelion --once --max-age <seconds>']) {
      expect(texts[0]).toMatch(new RegExp(`^  ${command.replace(/[-<>]/g, '\\$&')} +\\S`, 'm'));
    }
  });

  it('runIfMain --help lists dandelion hit with its description on the next line', async () => {
    const { proc, output } = procOf(['node', MAIN, '--help'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toContain(`\n  dandelion hit <account> [--output <file>]\n${' '.repeat(39)}hold back an account that hit its limit, until the reset <file> names or for an hour\n`);
  });

  it('runIfMain hit holds the account from the real clock, prints one line on stdout and does not exit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-main-hit-'));
    const output = join(dir, '81-hardener.json');
    writeFileSync(output, '{"type":"error","message":"You’ve reached your free Grok Build usage limit for now."}\n');
    const before = Date.now();
    const hit = procOf(['node', MAIN, 'hit', 'grok', '--output', output], undefined, undefined, { DANDELION_STATE_FILE: join(dir, 'eligibility.json') });
    await runIfMain(MAIN_URL, MAIN, routeIo, hit.proc);
    const until = JSON.parse(readFileSync(join(dir, 'blocked.json'), 'utf8')).grok;
    expect(Date.parse(until) - before).toBeGreaterThanOrEqual(3600000);
    expect(Date.parse(until) - Date.now()).toBeLessThanOrEqual(3600000);
    expect([hit.output(), hit.errors(), hit.proc.exit.mock.calls]).toEqual([`grok hit its limit; not routed until ${until}\n`, '', []]);
    const bad = procOf(['node', MAIN, 'hit', 'groc'], undefined, undefined, { DANDELION_STATE_FILE: join(dir, 'eligibility.json') });
    await runIfMain(MAIN_URL, MAIN, routeIo, bad.proc);
    expect([bad.output(), bad.errors(), bad.proc.exit.mock.calls]).toEqual(['', 'dandelion: hit: unknown account groc\n', [[2]]]);
    rmSync(dir, { recursive: true, force: true });
  });

  it.each<[string]>([['--help'], ['-h'], ['help']])('runIfMain %s prints the usage to stdout, exits 0 and runs no probe', async (arg) => {
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const io: ProbeIo = { ...routeIo, runner: { run } };
    const { proc, output, errors } = procOf(['node', MAIN, arg, 'extra'], true, true);
    await runIfMain(MAIN_URL, MAIN, io, proc);
    expect(output()).toMatch(/^Usage: dandelion \[command\]\n[\s\S]*dandelion route --high[\s\S]*README\.md[\s\S]*\n$/);
    expect(errors()).toBe('');
    expect(proc.exit).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it.each<[string[]]>([[['rout']], [['routes']], [['rout', '--once']], [['x']]])('runIfMain %j reports an unknown command on stderr, exits 2 and runs no probe', async (args) => {
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const io: ProbeIo = { ...routeIo, runner: { run } };
    const { proc, output, errors } = procOf(['node', MAIN, ...args], true, true);
    await runIfMain(MAIN_URL, MAIN, io, proc);
    expect(errors()).toMatch(new RegExp(`^dandelion: unknown command ${args[0]}\\nUsage: dandelion \\[command\\]\\n[\\s\\S]*README\\.md[\\s\\S]*\\n$`));
    expect(output()).toBe('');
    expect(proc.exit).toHaveBeenCalledExactlyOnceWith(2);
    expect(run).not.toHaveBeenCalled();
  });

  it.each<[string[], string]>([[['--jsno'], '--jsno'], [['--once', '--lien'], '--lien'], [['--max-age', '30', '-x'], '-x'], [['--once', 'route', '--high'], '--high'], [['-'], '-']])('runIfMain %j reports an unknown option on stderr, exits 2 and runs no probe', async (args, option) => {
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const io: ProbeIo = { ...routeIo, runner: { run } };
    const { proc, output, errors } = procOf(['node', MAIN, ...args], true, true);
    await runIfMain(MAIN_URL, MAIN, io, proc);
    expect(errors()).toMatch(new RegExp(`^dandelion: unknown option ${option}\\nUsage: dandelion \\[command\\]\\n[\\s\\S]*README\\.md[\\s\\S]*\\n$`));
    expect(output()).toBe('');
    expect(proc.exit).toHaveBeenCalledExactlyOnceWith(2);
    expect(run).not.toHaveBeenCalled();
  });

  it.each<[string[]]>([[['--once']], [['--once', '--max-age', '30']], [['--max-age', '-5', '--once']], [['--max-age', '--bogus']], [['--json', '--whatever']], [['--line', '--whatever']], [['--waybar']], [['--waybar', '--whatever']]])('runIfMain %j is not rejected as an unknown option', async (args) => {
    const { proc, errors } = procOf(['node', MAIN, ...args], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(errors()).not.toContain('unknown option');
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it.each<[string[]]>([[['route', '--bogus']], [['route', '--high', '--bogus']], [['run', '--bogus']]])('runIfMain %j keeps its own argument handling', async (args) => {
    const { proc, errors } = procOf(['node', MAIN, ...args], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(errors()).not.toContain('unknown option');
  });

  it.each<[string[]]>([[['--json']], [['--once', '--json']], [['--json', '--once']], [['x', '--json']]])('runIfMain %j prints one JSON line on two terminals without live mode and exits 0', async (args) => {
    const { proc, output, errors, keyboard } = procOf(['node', MAIN, ...args], true, true);
    const before = new Date().toISOString();
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    const after = new Date().toISOString();
    const snapshot = JSON.parse(output());
    expect(output().endsWith('}\n')).toBe(true);
    expect(output().slice(0, -1)).not.toContain('\n');
    expect(snapshot.generatedAt >= before && snapshot.generatedAt <= after).toBe(true);
    expect(snapshot.providers).toHaveLength(12);
    expect([snapshot.route, snapshot.routeHigh]).toEqual(['model-a high claude', 'model-h1 max claude']);
    expect(errors()).toBe('');
    expect(keyboard.setRawMode).not.toHaveBeenCalled();
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it.each<[string[], number | undefined]>([
    [['--json', '--max-age', '30'], 30],
    [['--max-age', '5', '--json'], 5],
    [['--json'], undefined],
    [['--json', '--max-age'], undefined],
    [['--json', '--max-age', '0'], undefined],
    [['--json', '--max-age', '-5'], undefined],
    [['--json', '--max-age', '1.5'], undefined]
  ])('runIfMain %j passes max age %s to --json', async (args, maxAge) => {
    vi.mocked(runJson).mockClear();
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], false, false).proc);
    expect(vi.mocked(runJson).mock.calls[0][2].maxAge).toBe(maxAge);
  });

  it.each<[string[], number | undefined]>([
    [['--line', '--max-age', '30'], 30],
    [['--max-age', '5', '--line'], 5],
    [['--line'], undefined],
    [['--line', '--max-age', '0'], undefined]
  ])('runIfMain %j passes max age %s to --line', async (args, maxAge) => {
    vi.mocked(runLine).mockClear();
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], false, false).proc);
    expect(vi.mocked(runLine).mock.calls[0][2].maxAge).toBe(maxAge);
  });

  it('runIfMain --line prints one plain line on two terminals without live mode and exits 0', async () => {
    const { proc, output, errors, keyboard } = procOf(['node', MAIN, '--line'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toMatch(/^.* → model-a high claude\n$/);
    expect(output()).not.toContain('\x1b');
    expect([errors(), proc.exit.mock.calls, keyboard.setRawMode.mock.calls]).toEqual(['', [], []]);
  });

  it('runIfMain --line with a bad routes file warns on stderr and does not exit', async () => {
    const { proc, output, errors } = procOf(['node', MAIN, '--line'], true, true, { DANDELION_ROUTES_FILE: '/nonexistent/routes.json' });
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toMatch(/→ routes file error\n$/);
    expect(errors()).toBe('dandelion: routes file /nonexistent/routes.json: cannot be read\n');
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it.each<[string[], number | undefined]>([
    [['--waybar', '--max-age', '30'], 30],
    [['--max-age', '5', '--waybar'], 5],
    [['--waybar'], undefined],
    [['--waybar', '--max-age', '0'], undefined]
  ])('runIfMain %j passes max age %s to --waybar', async (args, maxAge) => {
    vi.mocked(runWaybar).mockClear();
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], false, false).proc);
    expect(vi.mocked(runWaybar).mock.calls[0][2].maxAge).toBe(maxAge);
  });

  it('runIfMain --waybar prints one JSON line on two terminals without live mode and exits 0', async () => {
    const { proc, output, errors, keyboard } = procOf(['node', MAIN, '--waybar'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toMatch(/^\{.*\}\n$/);
    expect(output()).not.toContain('\x1b');
    expect(Object.keys(JSON.parse(output())).sort()).toEqual(['class', 'percentage', 'text', 'tooltip']);
    expect([errors(), proc.exit.mock.calls, keyboard.setRawMode.mock.calls]).toEqual(['', [], []]);
  });

  it('runIfMain --waybar with a bad routes file warns on stderr and does not exit', async () => {
    const { proc, output, errors } = procOf(['node', MAIN, '--waybar'], true, true, { DANDELION_ROUTES_FILE: '/nonexistent/routes.json' });
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(JSON.parse(output()).text).toBe('routes file error');
    expect(errors()).toBe('dandelion: routes file /nonexistent/routes.json: cannot be read\n');
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('runIfMain --json --line prints the JSON object and route --line prints the route', async () => {
    const both = procOf(['node', MAIN, '--line', '--json'], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, both.proc);
    expect(JSON.parse(both.output()).route).toBe('model-a high claude');
    const route = procOf(['node', MAIN, 'route', '--line'], false, false);
    await runIfMain(MAIN_URL, MAIN, routeIo, route.proc);
    expect(route.output()).toBe('model-a high claude\n');
  });

  it('runIfMain --json with a bad routes file nulls the routes, warns on stderr and does not exit', async () => {
    const { proc, output, errors } = procOf(['node', MAIN, '--json'], true, true, { DANDELION_ROUTES_FILE: '/nonexistent/routes.json' });
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    const snapshot = JSON.parse(output());
    expect([snapshot.route, snapshot.routeHigh, snapshot.routesError]).toEqual([null, null, '/nonexistent/routes.json: cannot be read']);
    expect(errors()).toBe('dandelion: routes file /nonexistent/routes.json: cannot be read\n');
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it.each<[string[], string]>([[['route', '--json'], 'model-a high claude\n'], [['route', '--high', '--json'], 'model-h1 max claude\n']])('runIfMain %j ignores --json', async (args, line) => {
    const { proc, output, errors } = procOf(['node', MAIN, ...args], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect([output(), errors()]).toEqual([line, '']);
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('runIfMain route --json keeps exit code 1 for none and exit code 2 for a bad routes file', async () => {
    const none = procOf(['node', MAIN, 'route', '--json'], false, false);
    await runIfMain(MAIN_URL, MAIN, lowProfileIo, none.proc);
    expect([none.output(), none.proc.exit.mock.calls]).toEqual(['none\n', [[1]]]);
    const bad = procOf(['node', MAIN, 'route', '--json'], false, false, { DANDELION_ROUTES_FILE: '/nonexistent/routes.json' });
    await runIfMain(MAIN_URL, MAIN, routeIo, bad.proc);
    expect([bad.output(), bad.errors(), bad.proc.exit.mock.calls]).toEqual(['', 'dandelion: routes file /nonexistent/routes.json: cannot be read\n', [[2]]]);
  });

  it.each<[string[], string[]]>([
    [['run'], ['--model', 'model-a', '--effort', 'high']],
    [['run', '--high', 'x'], ['--model', 'model-h1', '--effort', 'max', 'x']],
    [['run', '--', '--high'], ['--model', 'model-a', '--effort', 'high', '--high']],
    [['run', '--max-age', '600', 'x'], ['--model', 'model-a', '--effort', 'high', 'x']],
    [['run', '--max-age', '0', 'x'], ['--model', 'model-a', '--effort', 'high', 'x']],
    [['run', '--', '--max-age', '600'], ['--model', 'model-a', '--effort', 'high', '--max-age', '600']]
  ])('runIfMain %j launches the routed CLI and exits with its code', async (args, expected) => {
    const spawn = vi.spyOn(realRunSpawner, 'spawn').mockResolvedValue(4);
    const { proc, output, errors } = procOf(['node', MAIN, ...args], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(spawn.mock.calls[0][0].args).toEqual(expected);
    expect(proc.exit).toHaveBeenCalledWith(4);
    expect([output(), errors()]).toEqual(['', '']);
    spawn.mockRestore();
  });

  it.each<[string[], number | undefined]>([
    [['run', '--max-age', '30'], 30],
    [['run', '--high', '--max-age', '5'], 5],
    [['run'], undefined],
    [['run', '--max-age', '0'], undefined],
    [['run', '--', '--max-age', '30'], undefined]
  ])('runIfMain %j passes max age %s to the route resolution', async (args, maxAge) => {
    vi.mocked(runRun).mockClear();
    const spawn = vi.spyOn(realRunSpawner, 'spawn').mockResolvedValue(0);
    await runIfMain(MAIN_URL, MAIN, routeIo, procOf(['node', MAIN, ...args], true, true).proc);
    expect(vi.mocked(runRun).mock.calls[0][2].maxAge).toBe(maxAge);
    spawn.mockRestore();
  });

  it('runIfMain run prints none on stderr and exits 1 when nothing routes', async () => {
    const { proc, output, errors } = procOf(['node', MAIN, 'run'], true, true);
    await runIfMain(MAIN_URL, MAIN, lowProfileIo, proc);
    expect([output(), errors()]).toEqual(['', 'none\n']);
    expect(proc.exit).toHaveBeenCalledWith(1);
  });

  it('runIfMain route prints none and exits 1 when nothing routes', async () => {
    const { proc, output } = procOf(['node', MAIN, 'route'], undefined, undefined);
    await runIfMain(MAIN_URL, MAIN, lowProfileIo, proc);
    expect(output()).toBe('none\n');
    expect(proc.exit).toHaveBeenCalledWith(1);
  });

  it.each([[['--once', 'route']]])('runIfMain keeps the dashboard for %j', async (args) => {
    vi.mocked(runRoute).mockClear();
    const { proc, output } = procOf(['node', MAIN, ...args], true, false);
    await runIfMain(MAIN_URL, MAIN, profileIo, proc);
    expect(output()).toMatch(/^DANDELION +\d{2}:\d{2}:\d{2}\n/);
    expect(runRoute).not.toHaveBeenCalled();
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('prints only the route line, with empty stderr, through node src/main.ts route and exits 1 with none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-route-'));
    try {
      linkNodeAndShell(dir);
      writeFixture(dir, 'claude', "[ -z \"$CLAUDE_CONFIG_DIR\" ] || exit 1\nprintf '%s\\n' 'Current week (all models): 86% used'");
      writeFixture(dir, 'codex', "echo 'Logged in using an API key - sk-proj-***n5zQA' >&2");
      writeFixture(dir, 'kilo', "printf '%s\\n' '{\"balance\":14.15}'");
      const env: NodeJS.ProcessEnv = { HOME: dir, PATH: dir, DANDELION_KIMI_PORT: '1', DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'missing.json'), DANDELION_CLAUDE_WORK_CONFIG_DIR: join(dir, 'missing'), DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') };
      const routed = spawnSync(process.execPath, ['src/main.ts', 'route'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([routed.stdout, routed.stderr, routed.status]).toEqual(['model-a high claude\n', '', 0]);
      rmSync(join(dir, 'claude'));
      rmSync(join(dir, 'kilo'));
      const none = spawnSync(process.execPath, ['src/main.ts', 'route'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([none.stdout, none.stderr, none.status]).toEqual(['none\n', '', 1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([[['route']], [['route', '--high']], [['route', '--why']], [['route', '--high', '--why']]])('runIfMain %j prints nothing on stdout, the fault on stderr and exits 2 with a bad routes file', async (args) => {
    const path = join(tmpdir(), 'dandelion-no-such-dir', 'nope.json');
    const { proc, output, errors } = procOf(['node', MAIN, ...args], false, false, { DANDELION_ROUTES_FILE: path });
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect([output(), errors()]).toEqual(['', `dandelion: routes file ${path}: cannot be read\n`]);
    expect(proc.exit).toHaveBeenCalledWith(2);
  });

  it('runIfMain --once prints only the banner with no panels, probes nothing, suppresses DANDELION_DISABLE warning, prints the routes file fault on stderr and exits 0', async () => {
    const path = join(tmpdir(), 'dandelion-no-such-dir', 'nope.json');
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const bad = procOf(['node', MAIN, '--once'], false, false, { DANDELION_ROUTES_FILE: path, DANDELION_DISABLE: 'nobody', NO_COLOR: '1' });
    await runIfMain(MAIN_URL, MAIN, { ...profileIo, runner: { run } }, bad.proc);
    expect(bad.output().trimEnd().split('\n')).toHaveLength(1);
    expect(bad.output()).toMatch(/^DANDELION +\d{2}:\d{2}:\d{2}\n$/);
    expect(bad.errors()).toBe(`dandelion: routes file ${path}: cannot be read\n`);
    expect(run).not.toHaveBeenCalled();
    expect(bad.proc.exit).not.toHaveBeenCalled();
  });

  it('runIfMain route --high prints one line on two terminals without live mode', async () => {
    vi.mocked(runRoute).mockClear();
    const { proc, output, keyboard } = procOf(['node', MAIN, 'route', '--high'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toBe('model-h1 max claude\n');
    expect(keyboard.setRawMode).not.toHaveBeenCalled();
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('walks the chain past a tripped Fable window through node src/main.ts route --high, while plain route keeps 010 with the token', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-route-high-'));
    try {
      linkNodeAndShell(dir);
      writeFixture(dir, 'claude', "[ -z \"$CLAUDE_CONFIG_DIR\" ] || exit 1\nprintf '%s\\n' 'Current session: 10% used' 'Current week (all models): 50% used' 'Current week (Fable): 100% used'");
      writeFixture(dir, 'codex', "echo 'Logged in using an API key - sk-proj-***n5zQA' >&2");
      writeFixture(dir, 'kilo', "printf '%s\\n' '{\"balance\":14.15}'");
      const env: NodeJS.ProcessEnv = { HOME: dir, PATH: dir, DANDELION_KIMI_PORT: '1', DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'missing.json'), DANDELION_CLAUDE_WORK_CONFIG_DIR: join(dir, 'missing'), DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') };
      const high = spawnSync(process.execPath, ['src/main.ts', 'route', '--high'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([high.stdout, high.stderr, high.status]).toEqual(['model-a max claude\n', '', 0]);
      const plain = spawnSync(process.execPath, ['src/main.ts', 'route'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([plain.stdout, plain.stderr, plain.status]).toEqual(['model-a high claude\n', '', 0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a bad routes file wins over none: node src/main.ts route exits 2 with one stderr line and no stdout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-routes-none-'));
    try {
      linkNodeAndShell(dir);
      const env = isolatedEnv(dir, { DANDELION_ROUTES_FILE: join(dir, 'nope.json') });
      const result = spawnSync(process.execPath, ['src/main.ts', 'route'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([result.stdout, result.stderr, result.status]).toEqual(['', `dandelion: routes file ${join(dir, 'nope.json')}: cannot be read\n`, 2]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('a copy of the checkout run through npm link symlinks', () => {
    const F = {
      accounts: [
        { id: 'claude', driver: 'claude' },
        { id: 'claude-work', driver: 'claude', home: '~/.claude-work' },
        { id: 'claude-animus', driver: 'claude', home: '~/.claude-animus' },
        { id: 'agy', driver: 'agy' },
        { id: 'kimi', driver: 'kimi' },
        { id: 'grok', driver: 'grok' },
        { id: 'codex', driver: 'codex' },
        { id: 'codex-animus', driver: 'codex', home: '~/.codex-animus' },
        { id: 'cursor', driver: 'cursor' },
        { id: 'junie', driver: 'junie' },
        { id: 'hermes', driver: 'hermes' },
        { id: 'kilo', driver: 'kilo' }
      ],
      route: {
        claude: { standard: 'model-a high', max: 'model-a max' },
        'claude-work': { standard: 'model-b high', max: 'model-b max' },
        'claude-animus': { standard: 'model-b high', max: 'model-b max' },
        agy: { standard: 'model-c high', max: 'model-c max' },
        kimi: { standard: 'model-d', max: 'model-d max' },
        grok: { standard: 'model-e xhigh', max: 'model-e xhigh' },
        cursor: { standard: 'model-f', max: 'model-f' },
        junie: { standard: 'model-g high', max: 'model-g high' },
        hermes: { standard: 'vendor/model-h xhigh', max: 'vendor/model-h xhigh' },
        codex: { standard: 'model-i high', max: 'model-i xhigh' },
        'codex-animus': { standard: 'model-i high', max: 'model-i xhigh' },
        kilo: { standard: 'vendor/model-k max', max: 'vendor/model-k max' }
      },
      high: { fable: 'model-h1 max', codex: 'model-i xhigh', cursor: 'model-h2', opus: 'model-h3 max', grok: 'model-h4 xhigh', agy: 'model-h5 high' }
    };
    const DECOY = JSON.stringify(F).replaceAll('model-', 'decoy-');

    function linkedCopy() {
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'dandelion-linked-')));
      const checkout = join(root, 'checkout');
      cpSync(dirname(MAIN), join(checkout, 'src'), { recursive: true });
      cpSync(join(dirname(MAIN), '..', 'package.json'), join(checkout, 'package.json'));
      writeFileSync(join(checkout, 'routes.json'), JSON.stringify(F));
      for (const folder of ['lib', 'bin', 'work', 'tools']) mkdirSync(join(root, folder));
      symlinkSync(checkout, join(root, 'lib', 'dandelion'));
      symlinkSync(join(root, 'lib', 'dandelion', 'src', 'main.ts'), join(root, 'bin', 'dandelion'));
      for (const folder of ['', 'lib', 'bin', 'work']) writeFileSync(join(root, folder, 'routes.json'), DECOY);
      linkNodeAndShell(join(root, 'tools'));
      const grokHome = join(root, 'grok');
      mkdirSync(join(grokHome, 'logs'), { recursive: true });
      const now = Date.now();
      const config = { creditUsagePercent: 50, currentPeriod: { end: new Date(now + 72 * 3600000).toISOString() } };
      writeFileSync(join(grokHome, 'logs', 'unified.jsonl'), `${JSON.stringify({ ts: new Date(now).toISOString(), msg: 'billing: fetched credits config', ctx: { config } })}\n`);
      const run = (extra: NodeJS.ProcessEnv, entry = join(root, 'bin', 'dandelion')) => {
        const env = { ...isolatedEnv(join(root, 'tools'), extra), DANDELION_GROK_HOME: grokHome };
        return spawnSync(process.execPath, [entry, 'route'], { cwd: join(root, 'work'), env, encoding: 'utf-8', timeout: 60000 });
      };
      return { root, checkout, run };
    }

    it.each<[string, NodeJS.ProcessEnv]>([
      ['unset', {}],
      ['empty', { DANDELION_ROUTES_FILE: '' }]
    ])('reads the checkout routes.json, not a decoy, with DANDELION_ROUTES_FILE %s', (_case, extra) => {
      const { root, run } = linkedCopy();
      try {
        const result = run(extra);
        expect([result.stdout, result.stderr, result.status]).toEqual(['model-e xhigh grok\n', '', 0]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('finds a relative DANDELION_ROUTES_FILE from the working directory', () => {
      const { root, run } = linkedCopy();
      try {
        expect(run({ DANDELION_ROUTES_FILE: 'routes.json' }).stdout).toBe('decoy-e xhigh grok\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('prints an edited line after a one-line edit to routes.json', () => {
      const { root, checkout, run } = linkedCopy();
      try {
        writeFileSync(join(checkout, 'routes.json'), JSON.stringify({ ...F, route: { ...F.route, grok: { standard: 'model-z high', max: 'model-e xhigh' } } }));
        expect(run({}).stdout).toBe('model-z high grok\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it('names the real path of a missing shipped file, and still routes with DANDELION_ROUTES_FILE', () => {
      const { root, checkout, run } = linkedCopy();
      try {
        rmSync(join(checkout, 'routes.json'));
        const missing = run({}, join(checkout, 'src', 'main.ts'));
        expect([missing.stdout, missing.stderr, missing.status]).toEqual(['', `dandelion: routes file ${join(checkout, 'routes.json')}: cannot be read\n`, 2]);
        expect(run({ DANDELION_ROUTES_FILE: join(root, 'routes.json') }).stdout).toBe('decoy-e xhigh grok\n');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it('runIfMain does nothing for another entry file', async () => {
    const io = { runner: { run: vi.fn() }, launcher: { launch: vi.fn() }, fetcher: { get: vi.fn(), post: vi.fn() }, reader: { homeDir: vi.fn(), read: vi.fn(), isDirectory: vi.fn() }, spawner: { spawn: vi.fn() } };
    await runIfMain(MAIN_URL, 'other.ts', io, procOf(['node', 'other.ts'], true, true).proc);
    await runIfMain(MAIN_URL, 'README.md', io, procOf(['node', 'README.md'], true, true).proc);
    expect(io.runner.run).not.toHaveBeenCalled();
    expect(io.launcher.launch).not.toHaveBeenCalled();
    expect(io.spawner.spawn).not.toHaveBeenCalled();
  });

  it('declares the dandelion bin with a shebang on an executable main.ts and no dependencies', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf-8'));
    expect([pkg.name, pkg.bin, pkg.scripts, pkg.dependencies]).toEqual([
      'dandelion',
      { dandelion: 'src/main.ts' },
      { start: 'node src/main.ts', test: 'vitest run', qa: 'node qa/e2e.mjs' },
      undefined
    ]);
    expect(readFileSync(MAIN, 'utf-8').split('\n')[0]).toBe('#!/usr/bin/env node');
    const index = spawnSync('git', ['ls-files', '-s', '--', ':/src/main.ts'], { encoding: 'utf-8' });
    expect(index.stdout).toMatch(/^100755 /);
    const readme = readFileSync('README.md', 'utf-8');
    expect(readme.startsWith('# Dandelion Dashboard\n\nDandelion is a terminal dashboard')).toBe(true);
    expect(readme).toContain('All enabled configured probes run in parallel');
  });

  it('prints the same DANDELION dashboard through node src/main.ts and a dandelion symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-entry-'));
    try {
      linkNodeAndShell(dir);
      symlinkSync(MAIN, join(dir, 'dandelion'));
      writeFixture(dir, 'claude', "printf '%s\\n' 'Current week (all models): 86% used · resets Sep 13, 11pm (Europe/London)'");
      writeFixture(dir, 'agy', "printf 'Gemini Models\\tWeekly Limit Remaining\\t100%%\\t2026-09-20T17:13:45Z\\n'");
      writeFixture(dir, 'kimi', 'exit 0');
      writeFixture(dir, 'codex', "echo 'Logged in using an API key - sk-proj-***n5zQA' >&2");
      writeFixture(dir, 'kilo', "printf '%s\\n' '{\"balance\":14.15}'");
      const env: NodeJS.ProcessEnv = { HOME: dir, PATH: dir, NO_COLOR: '1', DANDELION_KIMI_PORT: '1', DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'missing.json'), DANDELION_CLAUDE_WORK_CONFIG_DIR: dir, DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') };
      const runs = ['src/main.ts', join(dir, 'dandelion')].map((entry) => spawnSync(process.execPath, [entry, '--once'], { env, encoding: 'utf-8', timeout: 60000 }));
      const panelOrder = ['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'kilo'];
      for (const run of runs) {
        expect(run.status).toBe(0);
        const lines = run.stdout.split('\n');
        expect(lines[0]).toMatch(/^DANDELION +\d{2}:\d{2}:\d{2}$/);
        expect(lines.filter((line) => panelOrder.includes(line))).toEqual(panelOrder);
        expect(lines.every((line) => [...line].length <= 72)).toBe(true);
        expect(run.stdout).not.toMatch(/allowance/i);
      }
      expect(new Set(runs.map((run) => withoutCountdowns(run.stdout))).size).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs with only fixtures, node and sh on PATH and no runtime dependencies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-nodebin-'));
    try {
      linkNodeAndShell(dir);
      writeFixture(dir, 'codex', "echo 'Logged in using an API key - sk-proj-***n5zQA' >&2");
      const env: NodeJS.ProcessEnv = { ...process.env, PATH: dir, NO_COLOR: '1', DANDELION_KIMI_HOME: dir, DANDELION_GROK_HOME: dir, DANDELION_CURSOR_AUTH_FILE: join(dir, 'no-cursor-auth.json'), DANDELION_CLAUDE_WORK_CONFIG_DIR: dir, DANDELION_CLAUDE_ANIMUS_CONFIG_DIR: join(dir, 'no-animus'), DANDELION_HERMES_AUTH_FILE: join(dir, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(dir, 'state', 'eligibility.json') };
      const result = spawnSync(process.execPath, ['src/main.ts'], { env, encoding: 'utf-8', timeout: 60000 });
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(/\ngrok\n[^]*\ncodex\napi-key billing · no usage windows\ncodex · codex\n[^]*\ncursor\n[^]*\nkilo\n/);
      expect(JSON.parse(readFileSync('package.json', 'utf-8')).dependencies).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints twelve dim unavailable panels in order when no CLI is on PATH, grok and junie homes are empty and cursor auth is missing', () => {
    const grokHome = mkdtempSync(join(tmpdir(), 'dandelion-grok-'));
    mkdirSync(join(grokHome, '.claude-work'));
    mkdirSync(join(grokHome, '.codex-animus'));
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: grokHome, PATH: '', DANDELION_KIMI_HOME: grokHome, DANDELION_GROK_HOME: grokHome, DANDELION_JUNIE_HOME: grokHome, DANDELION_CURSOR_AUTH_FILE: join(grokHome, 'missing.json'), DANDELION_HERMES_AUTH_FILE: join(grokHome, 'missing-hermes.json'), DANDELION_ROUTES_FILE: ROUTES_FILE, DANDELION_STATE_FILE: join(grokHome, 'state', 'eligibility.json') };
    delete env.NO_COLOR;
    const result = spawnSync(process.execPath, ['src/main.ts', '--once'], { env, encoding: 'utf-8' });
    rmSync(grokHome, { recursive: true, force: true });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('DANDELION');
    const panels = [
      ['claude', 'claude CLI not found in PATH', 'claude · claude'],
      ['claude-work', 'claude CLI not found in PATH', 'claude · claude-work'],
      ['claude-animus', 'no claude config — CLAUDE_CONFIG_DIR=~/.claude-animus claude', 'claude · claude-animus'],
      ['agy', 'agy CLI not found in PATH', 'agy · agy'],
      ['kimi', 'kimi CLI not found in PATH', 'kimi code · kimi'],
      ['grok', 'no grok billing snapshot — run grok once', 'grok · grok'],
      ['codex', 'codex CLI not found in PATH', 'codex · codex'],
      ['codex-animus', 'codex CLI not found in PATH', 'codex · codex-animus'],
      ['cursor', 'no cursor auth — run cursor-agent login', 'cursor · cursor'],
      ['junie', 'no junie quota snapshot — run junie once', 'junie · junie'],
      ['hermes', 'no hermes auth — run hermes portal login', 'hermes · hermes'],
      ['kilo', 'kilo CLI not found in PATH', 'api balance · kilo']
    ].map((lines) => `\x1b[90m${'━'.repeat(72)}\x1b[0m\n\x1b[90m${lines.join('\x1b[0m\n\x1b[90m')}\x1b[0m`);
    expect(result.stdout).toBe(`${result.stdout.split('\n')[0]}\n${panels.join('\n')}\n`);
    expect(result.stdout).not.toContain('Command failed');
  });

  it('README is updated with project details', () => {
    const readme = readFileSync('README.md', 'utf-8');
    expect(readme.startsWith('# Dandelion Dashboard\n\nDandelion is a terminal dashboard')).toBe(true);
    expect(readme).toMatch(/^- `dandelion` - .*`npm link`.*`dandelion --once`/m);
    expect(readme).toContain('npm start');
    expect(readme).toContain('kilo profile --json');
  });

  it('README documents kimi', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|kilo)` /.test(line));
    const kimi = providers[2];
    expect(kimi).toContain('(kimi code)');
    expect(kimi).toContain("`kimi web`'s local usage endpoint");
    expect(kimi).toContain('20s');
    expect(kimi).toContain('10s request timeout');
    expect(kimi).toContain('SIGTERM, then SIGKILL after 5s');
    expect(readme).toMatch(/^- `DANDELION_KIMI_PORT` - .*Defaults to `59177`/m);
  });

  it('README documents grok', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|grok|kilo)` /.test(line));
    const grok = providers[3];
    expect(grok).toContain('newest billing snapshot from `<grok home>/logs/unified.jsonl` without running grok');
    expect(grok).toContain('older than 48h is shown dim as stale');
    expect(readme).not.toContain('All four probes run in parallel');
    expect(readme).toMatch(/^- `DANDELION_GROK_HOME` - .*Defaults to `~\/\.grok`/m);
  });

  it('README documents codex', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|grok|codex|kilo)` /.test(line));
    expect(providers.map((line) => line.split('`')[1])).toEqual(['claude', 'agy', 'kimi', 'grok', 'codex', 'kilo']);
    const codex = providers[4];
    expect(codex).toContain('runs `codex login status` (15s timeout)');
    expect(codex).toContain('api-key billing · no usage windows');
    expect(codex).toContain('reads `account/rateLimits/read`');
    expect(codex).toContain('`codex app-server`');
    expect(codex).toContain('30s timeout');
    expect(codex).toContain('SIGTERM, then SIGKILL after 5s');
  });

  it('README documents cursor', () => {
    const readme = readFileSync('README.md', 'utf-8');
    expect(readme).toContain('subscription usage windows for `claude`, `agy`, `kimi`, `grok`, `codex` and `cursor`, the credits balance for `junie`, the Nous Portal credits for `hermes`, and the API balance for `kilo`');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|grok|codex|cursor|kilo)` /.test(line));
    expect(providers.map((line) => line.split('`')[1])).toEqual(['claude', 'agy', 'kimi', 'grok', 'codex', 'cursor', 'kilo']);
    const cursor = providers[5];
    expect(cursor).toContain('without running cursor-agent');
    expect(cursor).toContain('`GetCurrentPeriodUsage`');
    expect(cursor).toContain('`GetPlanInfo`');
    expect(cursor).toContain('15s timeout each');
    expect(cursor).toContain('total, auto and api windows with a reset countdown');
    expect(readme).not.toContain('All six probes run in parallel');
    expect(readme).toMatch(/^- `DANDELION_CURSOR_AUTH_FILE` - .*Defaults to `~\/\.config\/cursor\/auth\.json`/m);
    expect(readme).toMatch(/^- `DANDELION_CURSOR_API_BASE` - .*Defaults to `https:\/\/api2\.cursor\.sh`/m);
  });

  it('README documents junie', () => {
    const readme = readFileSync('README.md', 'utf-8');
    expect(readme).toContain('`codex` and `cursor`, the credits balance for `junie`, the Nous Portal credits for `hermes`, and the API balance for `kilo`');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|grok|codex|cursor|junie|kilo)` /.test(line));
    expect(providers.map((line) => line.split('`')[1])).toEqual(['claude', 'agy', 'kimi', 'grok', 'codex', 'cursor', 'junie', 'kilo']);
    const junie = providers[6];
    expect(junie).toContain('current JetBrains balance');
    expect(junie).toContain('`<junie home>/secure_credentials.json`');
    expect(junie).toContain('without starting an agent or writing credentials');
    expect(junie).toContain('rather than falling back to an older successful balance');
    expect(junie).toContain('legacy completion snapshots');
    expect(junie).toContain('dim when older than 48h');
    expect(junie).toContain('says to run junie once');
    expect(readme).toContain('All enabled configured probes run in parallel');
    expect(readme).not.toContain('All nine probes run in parallel');
    expect(readme).toMatch(/^- `DANDELION_JUNIE_HOME` - .*Defaults to `~\/\.junie`.*never writes to it/m);
    expect(readme).toMatch(/^- `DANDELION_JUNIE_REFERENCE` - .*Defaults to `1000000`.*empty string, there is no reference.*not a positive number uses the default/m);
    expect(readme).toContain('`DANDELION_JUNIE_TOKEN_URL`');
    expect(readme).toContain('`DANDELION_JUNIE_QUOTA_URL`');
    const route = readme.split('## Route')[1].split('## ')[0];
    expect(route).toContain('`grok`, `codex`, `codex-animus`, `cursor`, `junie`, `hermes` and `kilo`');
    expect(route).toContain('`junie` credits, `hermes` credits)');
    expect(route).toContain('| cursor | `route.cursor.standard` | `route.cursor.max` |\n| junie | `route.junie.standard` | `route.junie.max` |\n');
    expect(route).toContain('so `--high` does not use junie');
  });

  it('README documents hermes', () => {
    const readme = readFileSync('README.md', 'utf-8');
    expect(readme).toContain('the credits balance for `junie`, the Nous Portal credits for `hermes`, and the API balance for `kilo`');
    const providers = readme.split('\n').filter((line) => /^- `(claude|agy|kimi|grok|codex|cursor|junie|hermes|kilo)` /.test(line));
    expect(providers.map((line) => line.split('`')[1])).toEqual(['claude', 'agy', 'kimi', 'grok', 'codex', 'cursor', 'junie', 'hermes', 'kilo']);
    const hermes = providers[7];
    expect(hermes).toContain('Nous Portal tokens from the hermes auth file without running hermes');
    expect(hermes).toContain('GETs `/api/oauth/account` (15s timeout)');
    expect(hermes).toContain('credits window with a reset countdown');
    expect(hermes).toContain('remaining versus the monthly grant');
    expect(hermes).toContain('never prints the tokens');
    expect(hermes).toContain('hermes portal login');
    expect(hermes).toContain('hermes once');
    expect(readme).toContain('All enabled configured probes run in parallel');
    expect(readme).not.toContain('All nine probes run in parallel');
    expect(readme).toMatch(/^- `DANDELION_HERMES_AUTH_FILE` - .*Defaults to `~\/\.hermes\/auth\.json`/m);
    expect(readme).toMatch(/^- `DANDELION_HERMES_PORTAL_BASE` - .*Defaults to `https:\/\/portal\.nousresearch\.com`/m);
    const route = readme.split('## Route')[1].split('## ')[0];
    expect(route).toContain('`junie`, `hermes` and `kilo`');
    expect(route).toContain('`junie` credits, `hermes` credits)');
    expect(route).toContain('| junie | `route.junie.standard` | `route.junie.max` |\n| hermes | `route.hermes.standard` | `route.hermes.max` |\n');
    expect(route).toContain('`--high` does not use junie, hermes');
  });

  it('README documents driver-based probing, captions, x fixes, accounts, --json rule, bad routes.json and env vars', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const providers = readme.split('## Providers')[1].split('## ')[0];
    expect(providers).toContain('One probe runs per configured account in `routes.json`, and panels appear in `accounts` order');
    expect(providers).toContain('plan label `claude` (caption `claude · <id>`)');
    expect(providers).toContain('`no claude config — CLAUDE_CONFIG_DIR=<home> claude`');
    expect(providers).toContain('plan label `codex` (caption `codex · <id>`)');
    expect(providers).toContain('`no codex home — CODEX_HOME=<home> codex login`');
    expect(providers).not.toMatch(/^- `(claude-work|claude-animus|codex-animus)`/m);
    expect(readme).not.toContain('claude · personal');
    expect(readme).not.toContain('All seven probes run in parallel');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toContain('`claude · claude · 3m ago`');
    expect(commands).toContain("`claude` with `CLAUDE_CONFIG_DIR` set to the account's expanded `home`");
    expect(commands).toContain("`codex login` with `CODEX_HOME` set to the account's expanded `home`");
    expect(commands).toMatch(/^- `dandelion accounts \[--json\]` .*ignores `DANDELION_DISABLE`.*`<id> <driver>`.*`dandelion: accounts: unknown option <arg>`.*`dandelion: accounts: unexpected argument <arg>`/m);
    expect(commands).toContain('unless the first argument is `route`, `run`, `seats`, `hit`, `accounts`, `help`, `--help` or `-h`');
    expect(commands).toContain('`accounts` prints its own accounts JSON instead');
    const ledger = readme.split('## Env-var Ledger')[1];
    expect(ledger).toMatch(/^- `DANDELION_CLAUDE_WORK_CONFIG_DIR` - Ignored by probes/m);
    expect(ledger).toMatch(/^- `DANDELION_CLAUDE_ANIMUS_CONFIG_DIR` - Ignored by probes/m);
    expect(ledger).toMatch(/^- `DANDELION_CODEX_ANIMUS_HOME` - Ignored by probes/m);
    expect(ledger).toMatch(/^- `DANDELION_CLAUDE_STATUS_URL` - .*at most once per full round.*every enabled `claude`-driver panel/m);
    expect(ledger).toMatch(/^- `DANDELION_OPENAI_STATUS_URL` - .*at most once per full round.*every enabled `codex`-driver panel/m);
    expect(ledger).toMatch(/^- `DANDELION_CURSOR_STATUS_URL` - .*at most once per full round.*every enabled `cursor`-driver panel/m);
    expect(ledger).toMatch(/^- `DANDELION_DISABLE` - A comma-separated list of configured account ids from `routes\.json`/m);
  });

  it('README documents route', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toMatch(/^- `dandelion route` \(or `npm start -- route`\) - .*print one line.*prints `none` and exits 1/m);
    const route = readme.split('## Route')[1];
    expect(route).toMatch(/kilo.*strictly above \$10/i);
    expect(route).toContain('a codex account logged in with an API key has no windows, so it is not routed either');
    expect(route).toMatch(/Evaporation: a weekly window .* before the next local midnight with less than 97% and more than 0% left/);
    expect(route).toMatch(/Most headroom: .*lowest left over its rolling and weekly windows \(100 when it has neither\)/);
    expect(route).toContain('Ties go to the account listed earlier in `accounts` order in `routes.json`.');
    for (const id of ['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo']) expect(route).toContain(`| ${id} | \`route.${id}.standard\` | \`route.${id}.max\` |`);
  });

  it('README documents route --high and the account token', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toMatch(/^- `dandelion route --high` \(or `npm start -- route --high`\) - .*strongest model.*prints `none` and exits 1/m);
    const route = readme.split('## Route')[1].split('## ')[0];
    for (const row of [
      '| 1 | claude | `fable`: the Fable weekly window plus session | `high.fable` |',
      '| 2 | codex | (all) | `high.codex` |',
      '| 3 | cursor | (all) | `high.cursor` |',
      '| 4 | claude | (all) | `high.opus` |',
      '| 5 | grok | (all) | `high.grok` |',
      '| 6 | agy | (all) | `high.agy` |'
    ]) expect(route).toContain(row);
    expect(route).toMatch(/except the windows another entry of the same driver matches/);
    expect(route).toMatch(/every gating window is under 90% used; at 90% it pops down/);
    expect(route).toMatch(/Ineligible, unavailable and failed accounts are skipped/);
    expect(route).toContain('a tie goes to the account listed earlier in `accounts` order in `routes.json`');
    expect(route).toMatch(/both `route` and `route --high` print `<line> <provider id>`/);
    expect(route).toMatch(/`claude-work` means launching claude with `CLAUDE_CONFIG_DIR` set to `DANDELION_CLAUDE_WORK_CONFIG_DIR` \(default `~\/\.claude-work`\)/);
  });

  it('README documents route eligibility', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toMatch(/^- `npm start` - .*`↑↓\/jk select`.*`space routing on\/off`/m);
    const route = readme.split('## Route')[1].split('## ')[0];
    const paragraphs = route.split('\n\n').filter((paragraph) => paragraph.startsWith('Eligibility:'));
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]).toMatch(/dropped before both rules.*press space.*cannot be toggled.*state file/);
    expect(readme).toMatch(/^- `DANDELION_STATE_FILE` - .*Defaults to `\$XDG_STATE_HOME\/dandelion\/eligibility\.json`, else `~\/\.local\/state\/dandelion\/eligibility\.json`/m);
  });

  it('README documents the route trip', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const route = readme.split('## Route')[1].split('## ')[0];
    const [trip] = route.split('\n\n').filter((paragraph) => paragraph.startsWith('The trip:'));
    expect(trip).toMatch(/before both rules, route skips every tripped account/);
    expect(trip).toMatch(/rolling windows \(`claude` session, `kimi` 5h, `codex` 5h, `agy` 5h \(Claude\+GPT · 5h, Gemini · 5h\)\) is 90% used or more; 90% itself trips/);
    expect(trip).toMatch(/weekly and other windows never trip/);
    expect(trip).toMatch(/ignored by rule 1 and its binding is ignored by rule 2/);
    expect(trip).toMatch(/same 90% trip `route --high` uses/);
    expect(trip).toMatch(/ineligible, unavailable and tripped accounts are skipped, route prints `none` and exits 1/);
  });

  it('README documents live mode', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1]?.split('## ')[0] ?? '';
    expect(commands).toMatch(/^- `npm start` - .*live dashboard.*`r` refresh.*`q` quit.*`\?` help/m);
    expect(commands).toMatch(/^- `npm start -- --once` - Run the dashboard once and exit\. `--once --max-age <seconds>`.*never writes any state file.*$/m);
    expect(commands).toContain('runs once when stdout or stdin is not a terminal');
    expect(readme).toMatch(/^- `DANDELION_REFRESH_SECONDS` - .*Defaults to `300`/m);
  });

  it('README documents the route boxes', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toMatch(/^- `npm start` - .*Two boxes at the top show the answers `dandelion route` and `dandelion route --high` would print; they update when a round settles or routing is toggled/m);
  });

  it('README documents routes.json, its shape, DANDELION_ROUTES_FILE and the exit-2 errors, with no line strings in the route tables', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const file = readme.split('## routes.json')[1].split('\n## ')[0];
    expect(file).toContain('To change a routed model, edit routes.json.');
    expect(file).toMatch(/real path of `src\/main\.ts` after following symlinks, never from the working directory/);
    expect(file).toContain('"accounts": [');
    expect(file).toContain('`accounts` is a required non-empty array whose order sets the tie order.');
    for (const field of ['`id` (required)', '`driver` (required)', '`home` (optional, `claude` and `codex` only)', '`limit` (optional, not allowed on `kilo` accounts)', '`swarm` (optional boolean, default `true`)']) {
      expect(file).toContain(field);
    }
    expect(file).toContain('`route` keys are the configured account ids');
    expect(file).toContain('`limit` lives on the account entry in `accounts`');
    expect(file).toContain('Swarm exclusion lives on accounts (`"swarm": false`); `swarm.exclude` is not allowed.');
    expect(file).toMatch(/"route": \{\n {4}"<account id>": \{ "standard": "<line>", "max": "<line>" \}/);
    expect(file).toContain('"high": { "fable": "<line>", "codex": "<line>", "cursor": "<line>", "opus": "<line>", "grok": "<line>", "agy": "<line>" }');
    expect(file).toContain('A line is `<model>` or `<model> <effort>`: one or two words, one space apart.');
    expect(file).toContain('`accounts[2].driver`');
    expect(file).toMatch(/print nothing on stdout, print `dandelion: routes file <path>: <what is wrong>` on stderr and exit 2, even when nothing could be routed\. Exit 1 stays reserved for `none`/);
    expect(file).toContain('nothing is probed (no CLI starts, no request is made), there are no panels, and no `DANDELION_DISABLE` warning is printed');
    expect(file).toMatch(/`--once` prints the banner with no panels, the same line on stderr, and exits 0/);
    expect(file).toMatch(/live dashboard shows no panels, and both route boxes show `routes file error`/);
    expect(readme).toMatch(/^- `DANDELION_ROUTES_FILE` - .*unset or empty\. A relative path is taken from the working directory\.$/m);
    const route = readme.split('## Route')[1].split('## ')[0];
    const tableRows = route.split('\n').filter((line) => /^\| (\d|claude|agy|kimi|grok|codex|cursor|junie|hermes|kilo)/.test(line));
    expect(tableRows).toHaveLength(18);
    expect(tableRows.every((row) => /`(route\.[a-z-]+\.(standard|max)|high\.[a-z]+)` \|$/.test(row))).toBe(true);
  });

  it('README documents that the live dashboard fits the terminal', () => {
    const readme = readFileSync('README.md', 'utf-8');
    const commands = readme.split('## Run Commands')[1].split('## ')[0];
    expect(commands).toMatch(/^- `npm start` - .*fits the terminal: the `route` and `route --high` boxes stay at the top, and the provider list scrolls with `↑↓\/jk` so earlier panels, personal `claude` included, stay reachable/m);
  });
});

describe('runIfMain seats', () => {
  const seatsIo: ProbeIo = {
    ...routeIo,
    runner: { run: async (command) => ({ stdout: command === 'claude' ? 'Current session: 10% used\nCurrent week (all models): 10% used' : '', stderr: '', ...(command === 'claude' ? {} : { failure: 'missing' as const }) }) }
  };

  function headlessRoutes(): { dir: string; file: string } {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-seats-main-'));
    const file = join(dir, 'routes.json');
    writeFileSync(file, JSON.stringify({ ...LINES, headless: { claude: { before: [], after: ['-p'], stdin: true } } }));
    return { dir, file };
  }

  it('prints the seats JSON for seats 3 --json, not the dashboard JSON', async () => {
    const { dir, file } = headlessRoutes();
    try {
      const { proc, output, errors } = procOf(['node', MAIN, 'seats', '3', '--json'], true, true, { DANDELION_ROUTES_FILE: file, DANDELION_STATE_FILE: join(dir, 'state.json') });
      await runIfMain(MAIN_URL, MAIN, seatsIo, proc);
      const object = JSON.parse(output());
      expect(Object.keys(object)).toEqual(['generatedAt', 'mode', 'requested', 'trip', 'seats', 'accounts']);
      expect(object.providers).toBeUndefined();
      expect(object.seats.map((seat: { line: string }) => seat.line)).toEqual(['model-a high claude', 'model-a high claude']);
      expect(errors()).toBe('');
      expect(proc.exit).not.toHaveBeenCalled();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints none and exits 1 when no account can take a seat', async () => {
    const { proc, output } = procOf(['node', MAIN, 'seats', '2', '--why'], false, false);
    await runIfMain(MAIN_URL, MAIN, seatsIo, proc);
    expect(output().split('\n')[0]).toBe('none');
    expect(output()).toContain('# skip claude: no headless template for claude\n');
    expect(proc.exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each<[string[]]>([[['0']], [['3', '--pack', '--spread']], [['3', '--bogus']]])('seats %j prints a dandelion: seats: line, exits 2 and runs no probe', async (args) => {
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const { proc, output, errors } = procOf(['node', MAIN, 'seats', ...args], true, true);
    await runIfMain(MAIN_URL, MAIN, { ...routeIo, runner: { run } }, proc);
    expect(output()).toBe('');
    expect(errors()).toMatch(/^dandelion: seats: [^\n]+\n$/);
    expect(proc.exit).toHaveBeenCalledExactlyOnceWith(2);
    expect(run).not.toHaveBeenCalled();
  });

  it('ships a valid routes.json with its 12 accounts in order and expected fields', () => {
    const shippedPath = fileURLToPath(new URL('../routes.json', import.meta.url));
    const result = openRoutes({}, shippedPath, { read: (path) => readFileSync(path, 'utf8') });
    expect(result.fault).toBeUndefined();
    const lines = result.lines as NonNullable<typeof result.lines>;
    expect(lines.accounts.map(({ id }) => id)).toEqual([
      'claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo'
    ]);
    expect(lines.accounts.map(({ driver }) => driver)).toEqual([
      'claude', 'claude', 'claude', 'agy', 'kimi', 'grok', 'codex', 'codex', 'cursor', 'junie', 'hermes', 'kilo'
    ]);
    expect(lines.accounts.find(({ id }) => id === 'claude-animus')).toEqual({ id: 'claude-animus', driver: 'claude', home: '~/.claude-animus', limit: 75, swarm: false });
    expect(lines.accounts.find(({ id }) => id === 'claude-work')).toEqual({ id: 'claude-work', driver: 'claude', home: '~/.claude-work', swarm: false });
    expect(lines.accounts.find(({ id }) => id === 'codex-animus')).toMatchObject({ id: 'codex-animus', driver: 'codex', home: '~/.codex-animus', swarm: false });
    expect(Object.values(lines.route).every((entry) => !('limit' in entry))).toBe(true);
    expect('exclude' in (lines.swarm ?? {})).toBe(false);
  });

  it('lists seats in the usage text', async () => {
    const { proc, output } = procOf(['node', MAIN, '--help'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    for (const command of ['dandelion seats <N>', 'dandelion seats <N> --spread', 'dandelion seats <N> --json']) {
      expect(output()).toMatch(new RegExp(`^  ${command.replace(/[-<>]/g, '\\$&')} +\\S`, 'm'));
    }
  });

  it('validates custom accounts in seats and hit, and rejects invalid routes JSON in hit and route', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-team-cli-'));
    try {
      const team = {
        ...LINES,
        accounts: [
          ...LINES.accounts,
          { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
          { id: 'codex-team', driver: 'codex', home: '~/.codex-team' },
          { id: 'cursor-team', driver: 'cursor' },
          { id: 'junie-team', driver: 'junie' },
          { id: 'kilo-team', driver: 'kilo' }
        ],
        route: {
          ...LINES.route,
          'claude-team': { standard: 'model-a high', max: 'model-a max' },
          'codex-team': { standard: 'model-i high', max: 'model-i xhigh' },
          'cursor-team': { standard: 'model-f', max: 'model-f' },
          'junie-team': { standard: 'model-g high', max: 'model-g high' },
          'kilo-team': { standard: 'vendor/model-k max', max: 'vendor/model-k max' }
        },
        headless: { claude: { before: [], after: ['-p'], stdin: true } }
      };
      const teamFile = join(dir, 'team.json');
      writeFileSync(teamFile, JSON.stringify(team));
      const stateFile = join(dir, 'eligibility.json');
      const blockedFile = join(dir, 'blocked.json');
      const env = { DANDELION_ROUTES_FILE: teamFile, DANDELION_STATE_FILE: stateFile };

      const seatsOk = procOf(['node', MAIN, 'seats', '2', '--held', 'claude-team=1'], false, false, env);
      await runIfMain(MAIN_URL, MAIN, seatsIo, seatsOk.proc);
      expect(seatsOk.errors()).toBe('');
      expect(seatsOk.proc.exit.mock.calls.every(([code]) => code === 1)).toBe(true);

      const seatsBad = procOf(['node', MAIN, 'seats', '2', '--held', 'nobody=1'], false, false, env);
      await runIfMain(MAIN_URL, MAIN, seatsIo, seatsBad.proc);
      expect([seatsBad.output(), seatsBad.errors(), seatsBad.proc.exit.mock.calls]).toEqual(['', 'dandelion: seats: unknown account nobody\n', [[2]]]);

      const hitBad = procOf(['node', MAIN, 'hit', 'nobody'], false, false, env);
      await runIfMain(MAIN_URL, MAIN, routeIo, hitBad.proc);
      expect([hitBad.output(), hitBad.errors(), hitBad.proc.exit.mock.calls]).toEqual(['', 'dandelion: hit: unknown account nobody\n', [[2]]]);
      expect(() => readFileSync(blockedFile)).toThrow();

      const invalidJson = join(dir, 'invalid.json');
      writeFileSync(invalidJson, '{broken');
      const hitInvalid = procOf(['node', MAIN, 'hit', 'claude'], false, false, { DANDELION_ROUTES_FILE: invalidJson, DANDELION_STATE_FILE: stateFile });
      await runIfMain(MAIN_URL, MAIN, routeIo, hitInvalid.proc);
      expect([hitInvalid.output(), hitInvalid.errors(), hitInvalid.proc.exit.mock.calls]).toEqual(['', `dandelion: routes file ${invalidJson}: is not valid JSON\n`, [[2]]]);
      expect(() => readFileSync(blockedFile)).toThrow();

      const hitOk = procOf(['node', MAIN, 'hit', 'claude-team'], false, false, env);
      await runIfMain(MAIN_URL, MAIN, routeIo, hitOk.proc);
      expect([hitOk.errors(), hitOk.proc.exit.mock.calls]).toEqual(['', []]);
      expect(JSON.parse(readFileSync(blockedFile, 'utf8'))).toHaveProperty('claude-team');

      const badDriverFile = join(dir, 'bad-driver.json');
      const badDriver = structuredClone(team);
      (badDriver.accounts[2] as { driver: string }).driver = 'unknown';
      writeFileSync(badDriverFile, JSON.stringify(badDriver));
      const routeBad = procOf(['node', MAIN, 'route'], false, false, { DANDELION_ROUTES_FILE: badDriverFile, DANDELION_STATE_FILE: stateFile });
      await runIfMain(MAIN_URL, MAIN, routeIo, routeBad.proc);
      expect([routeBad.output(), routeBad.errors(), routeBad.proc.exit.mock.calls]).toEqual(['', `dandelion: routes file ${badDriverFile}: accounts[2].driver is not a known driver\n`, [[2]]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('runIfMain run --headless', () => {
  function headlessScratch(): { dir: string; env: Record<string, string>; prompt: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dandelion-headless-main-')));
    const file = join(dir, 'routes.json');
    writeFileSync(file, JSON.stringify({ ...LINES, headless: { claude: { before: [], after: ['-p'], stdin: true } } }));
    const prompt = join(dir, 'prompt.md');
    writeFileSync(prompt, 'Create ok.txt');
    return { dir, env: { DANDELION_ROUTES_FILE: file, DANDELION_STATE_FILE: join(dir, 'state.json') }, prompt };
  }

  it('launches the seat headless in --cwd and exits with the child code', async () => {
    const { dir, env, prompt } = headlessScratch();
    const spawn = vi.spyOn(realHeadlessSpawner, 'spawn').mockResolvedValue({ status: 6, stdout: '', stderr: '', endedAt: '2026-11-17T14:05:00.000Z' });
    try {
      vi.mocked(runRun).mockClear();
      const { proc, output, errors } = procOf(['node', MAIN, 'run', '--headless', '--seat', 'model-a high claude', '--prompt-file', prompt, '--cwd', dir], true, true, env);
      await runIfMain(MAIN_URL, MAIN, routeIo, proc);
      expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: 'claude', args: ['--model', 'model-a', '--effort', 'high', '-p'], env: { PWD: dir }, cwd: dir, stdin: prompt, timeoutMs: undefined });
      expect([output(), errors()]).toEqual(['', '']);
      expect(proc.exit).toHaveBeenCalledExactlyOnceWith(6);
      expect(runRun).not.toHaveBeenCalled();
    } finally {
      spawn.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits 75 with one stderr line when the account hit its limit, and blocks it beside the state file', async () => {
    const { dir, env, prompt } = headlessScratch();
    const result = JSON.stringify({ type: 'result', is_error: true, result: "You've hit your usage limit · your 5-hour limit resets 6:20pm (Europe/London)" });
    const spawn = vi.spyOn(realHeadlessSpawner, 'spawn').mockResolvedValue({ status: 1, stdout: `${result}\n`, stderr: '', endedAt: '2026-11-17T19:00:00.000Z' });
    try {
      const { proc, output, errors } = procOf(['node', MAIN, 'run', '--headless', '--seat', 'model-a high claude-animus', '--prompt-file', prompt, '--cwd', dir], true, true, env);
      await runIfMain(MAIN_URL, MAIN, routeIo, proc);
      expect([output(), errors()]).toEqual(['', 'dandelion: claude-animus hit its limit; not routed until 2026-11-18T18:20:00.000Z\n']);
      expect(proc.exit).toHaveBeenCalledExactlyOnceWith(75);
      expect(JSON.parse(readFileSync(join(dir, 'blocked.json'), 'utf8'))).toEqual({ 'claude-animus': '2026-11-18T18:20:00.000Z' });
    } finally {
      spawn.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints a dandelion: run: line and exits 2 for a usage error', async () => {
    const spawn = vi.spyOn(realHeadlessSpawner, 'spawn').mockResolvedValue({ status: 0, stdout: '', stderr: '', endedAt: '2026-11-17T14:05:00.000Z' });
    const { proc, output, errors } = procOf(['node', MAIN, 'run', '--headless', '--cwd', '.'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect([output(), errors()]).toEqual(['', 'dandelion: run: --prompt-file is required\n']);
    expect(proc.exit).toHaveBeenCalledExactlyOnceWith(2);
    expect(spawn).not.toHaveBeenCalled();
    spawn.mockRestore();
  });

  it('leaves run -- --headless to plain run, which passes it to the CLI', async () => {
    const spawn = vi.spyOn(realRunSpawner, 'spawn').mockResolvedValue(0);
    const { proc } = procOf(['node', MAIN, 'run', '--', '--headless'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(spawn.mock.calls[0][0].args).toEqual(['--model', 'model-a', '--effort', 'high', '--headless']);
    spawn.mockRestore();
  });

  it('lists run --headless in the usage text', async () => {
    const { proc, output } = procOf(['node', MAIN, '--help'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output().split('\n')).toContain('  dandelion run --headless --prompt-file <path> --cwd <dir>');
  });
});

describe('configured accounts CLI and dandelion accounts', () => {
  const HIGH = { fable: 'm', codex: 'm', cursor: 'm', opus: 'm', grok: 'm', agy: 'm' };

  it('lists accounts and accounts --json in --help', async () => {
    const { proc, output } = procOf(['node', MAIN, '--help'], true, true);
    await runIfMain(MAIN_URL, MAIN, routeIo, proc);
    expect(output()).toMatch(/^ {2}dandelion accounts +\S/m);
    expect(output()).toMatch(/^ {2}dandelion accounts --json +\S/m);
  });

  it('probes custom accounts in order with CODEX_HOME on both codex calls and no CLAUDE_CONFIG_DIR for claude', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-custom-once-'));
    try {
      linkNodeAndShell(dir);
      const codexHome = join(dir, 'codex-team-home');
      mkdirSync(codexHome);
      const logFile = join(dir, 'calls.log');
      const codexScript = [
        `printf 'codex:%s:%s\\n' "$*" "$CODEX_HOME" >> '${logFile}'`,
        'if [ "$1" = "login" ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi',
        'echo \'{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":12,"windowDurationMins":300},"secondary":{"usedPercent":34,"windowDurationMins":10080}}}}\''
      ].join('\n');
      const claudeScript = [
        `printf 'claude:%s:%s\\n' "\${CLAUDE_CONFIG_DIR+set}" "\${CLAUDE_CONFIG_DIR-}" >> '${logFile}'`,
        "printf '%s\\n' 'Current session: 5% used' 'Current week (all models): 20% used'"
      ].join('\n');
      writeFixture(dir, 'codex', codexScript);
      writeFixture(dir, 'claude', claudeScript);
      const routesFile = join(dir, 'routes.json');
      writeFileSync(routesFile, JSON.stringify({
        accounts: [
          { id: 'codex-team', driver: 'codex', home: codexHome },
          { id: 'claude', driver: 'claude' }
        ],
        route: {
          'codex-team': { standard: 'm high', max: 'm max' },
          claude: { standard: 'm high', max: 'm max' }
        },
        high: HIGH
      }));
      const env = isolatedEnv(dir, { NO_COLOR: '1', DANDELION_ROUTES_FILE: routesFile });
      delete env.CLAUDE_CONFIG_DIR;
      delete env.CODEX_HOME;
      const result = spawnSync(process.execPath, ['src/main.ts', '--once'], { env, encoding: 'utf-8', timeout: 60000 });
      expect([result.status, result.stderr]).toEqual([0, '']);
      const lines = result.stdout.split('\n');
      expect(lines.filter((line) => line === '='.repeat(72))).toHaveLength(2);
      expect(lines.indexOf('codex-team')).toBeGreaterThan(0);
      expect(lines.indexOf('codex-team')).toBeLessThan(lines.indexOf('claude'));
      expect(lines).toContain('codex · codex-team');
      expect(lines).toContain('claude · claude');
      const calls = readFileSync(logFile, 'utf8').trim().split('\n');
      expect(calls).toContain(`codex:login status:${codexHome}`);
      expect(calls).toContain(`codex:app-server:${codexHome}`);
      expect(calls).toContain('claude::');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts no CLI on invalid routes JSON in --once and suppresses DANDELION_DISABLE warnings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-bad-once-'));
    try {
      linkNodeAndShell(dir);
      const logFile = join(dir, 'calls.log');
      for (const cmd of ['claude', 'codex', 'agy', 'kimi', 'kilo']) writeFixture(dir, cmd, `echo "${cmd}" >> '${logFile}'`);
      const badFile = join(dir, 'bad.json');
      writeFileSync(badFile, '{not json');
      const env = isolatedEnv(dir, { NO_COLOR: '1', DANDELION_ROUTES_FILE: badFile, DANDELION_DISABLE: 'nobody' });
      const once = spawnSync(process.execPath, ['src/main.ts', '--once'], { env, encoding: 'utf-8', timeout: 60000 });
      expect(once.status).toBe(0);
      expect(once.stderr).toBe(`dandelion: routes file ${badFile}: is not valid JSON\n`);
      expect(once.stdout.trimEnd().split('\n')).toHaveLength(1);
      expect(() => readFileSync(logFile)).toThrow();
      const json = spawnSync(process.execPath, ['src/main.ts', '--json'], { env, encoding: 'utf-8', timeout: 60000 });
      expect(json.status).toBe(0);
      expect(JSON.parse(json.stdout)).toMatchObject({ providers: [], route: null, routeHigh: null, routesError: `${badFile}: is not valid JSON` });
      expect(() => readFileSync(logFile)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('dispatches dandelion accounts and dandelion accounts --json without probing, reading state or emitting DANDELION_DISABLE warnings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dandelion-accounts-cli-'));
    try {
      const routesFile = join(dir, 'routes.json');
      writeFileSync(routesFile, JSON.stringify({
        accounts: [
          { id: 'codex-team', driver: 'codex', home: '~/.codex-team', limit: 25, swarm: false },
          { id: 'claude-team', driver: 'claude', home: '/opt/claude' },
          { id: 'kilo', driver: 'kilo' }
        ],
        route: {
          'codex-team': { standard: 'm high', max: 'm max' },
          'claude-team': { standard: 'm high', max: 'm max' },
          kilo: { standard: 'm high', max: 'm max' }
        },
        high: HIGH
      }));
      const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
      const get = vi.fn(async () => ({ failure: 'network' as const }));
      const io = { ...routeIo, runner: { run }, fetcher: { ...routeIo.fetcher, get } };
      const env = { DANDELION_ROUTES_FILE: routesFile, DANDELION_DISABLE: 'codex-team,nobody' };

      const plain = procOf(['node', MAIN, 'accounts'], true, true, env);
      await runIfMain(MAIN_URL, MAIN, io, plain.proc);
      expect([plain.output(), plain.errors(), plain.proc.exit.mock.calls]).toEqual([
        'codex-team codex ~/.codex-team\nclaude-team claude /opt/claude\nkilo kilo\n',
        '',
        []
      ]);

      const json = procOf(['node', MAIN, 'accounts', '--json'], true, true, env);
      await runIfMain(MAIN_URL, MAIN, io, json.proc);
      expect([json.errors(), json.proc.exit.mock.calls]).toEqual(['', []]);
      expect(json.output().slice(0, -1)).not.toContain('\n');
      const parsed = JSON.parse(json.output());
      expect(Object.keys(parsed)).toEqual(['accounts']);
      expect(parsed.accounts).toStrictEqual([
        { id: 'codex-team', driver: 'codex', home: '~/.codex-team', limit: 25, swarm: false },
        { id: 'claude-team', driver: 'claude', home: '/opt/claude', limit: null, swarm: true },
        { id: 'kilo', driver: 'kilo', home: null, limit: null, swarm: true }
      ]);

      const badOpt = procOf(['node', MAIN, 'accounts', '--nope'], true, true, env);
      await runIfMain(MAIN_URL, MAIN, io, badOpt.proc);
      expect([badOpt.output(), badOpt.errors(), badOpt.proc.exit.mock.calls]).toEqual(['', 'dandelion: accounts: unknown option --nope\n', [[2]]]);

      const extra = procOf(['node', MAIN, 'accounts', 'foo'], true, true, env);
      await runIfMain(MAIN_URL, MAIN, io, extra.proc);
      expect([extra.output(), extra.errors(), extra.proc.exit.mock.calls]).toEqual(['', 'dandelion: accounts: unexpected argument foo\n', [[2]]]);

      const badFile = join(dir, 'bad.json');
      writeFileSync(badFile, '{bad');
      const fault = procOf(['node', MAIN, 'accounts'], true, true, { DANDELION_ROUTES_FILE: badFile, DANDELION_DISABLE: 'nobody' });
      await runIfMain(MAIN_URL, MAIN, io, fault.proc);
      expect([fault.output(), fault.errors(), fault.proc.exit.mock.calls]).toEqual(['', `dandelion: routes file ${badFile}: is not valid JSON\n`, [[2]]]);
      expect([run.mock.calls.length, get.mock.calls.length]).toEqual([0, 0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
