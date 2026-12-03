import { describe, it, expect, vi } from 'vitest';
import { providerProbes, type ProbeIo } from './index.ts';

const IDLE_IO: ProbeIo = {
  runner: { run: async () => ({ stdout: '', stderr: '', failure: 'missing' }) },
  launcher: { launch: async () => undefined },
  fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
  reader: { homeDir: () => '/home/tester', read: async () => undefined, isDirectory: async () => false },
  spawner: { spawn: () => ({ lines: noLines(), send: () => undefined, stop: async () => undefined }) }
};

async function* noLines(): AsyncIterable<string> {
  yield* [];
}

describe('providerProbes', () => {
  it('lists the twelve probes in panel order', () => {
    expect(providerProbes(IDLE_IO, {}).map(({ id }) => id)).toEqual(['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo']);
  });

  it('turns a probe that throws into an error usage without the message', async () => {
    const throwing = { ...IDLE_IO, runner: { run: () => { throw new Error('secret-token-123'); } } };
    const claude = providerProbes(throwing, {}).find(({ id }) => id === 'claude');
    expect(await claude?.probe('now')).toEqual({ id: 'claude', displayName: 'claude', windows: [], fetchedAt: 'now', status: 'error', reason: 'probe crashed' });
  });

  it('probes junie from the junie home in env', async () => {
    const read = vi.fn(IDLE_IO.reader.read);
    const junie = providerProbes({ ...IDLE_IO, reader: { ...IDLE_IO.reader, read } }, { DANDELION_JUNIE_HOME: '/j' }).find(({ id }) => id === 'junie');
    expect(await junie?.probe('now')).toMatchObject({ id: 'junie', status: 'unavailable', reason: 'no junie quota snapshot — run junie once' });
    expect(read).toHaveBeenCalledWith('/j/sessions/index.jsonl');
  });

  it('probes hermes from the auth file in env', async () => {
    const read = vi.fn(IDLE_IO.reader.read);
    const hermes = providerProbes({ ...IDLE_IO, reader: { ...IDLE_IO.reader, read } }, { DANDELION_HERMES_AUTH_FILE: '/h' }).find(({ id }) => id === 'hermes');
    expect(await hermes?.probe('now')).toMatchObject({ id: 'hermes', status: 'unavailable', reason: 'no hermes auth — run hermes portal login' });
    expect(read).toHaveBeenCalledWith('/h');
  });

  it('never runs codex for the animus account without its home', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const animus = providerProbes({ ...IDLE_IO, runner: { run } }, { DANDELION_CODEX_ANIMUS_HOME: '/animus' }).find(({ id }) => id === 'codex-animus');
    expect(await animus?.probe('now')).toMatchObject({ id: 'codex-animus', status: 'unavailable', reason: 'no animus codex home — CODEX_HOME=~/.codex-animus codex login', fix: { command: 'codex', args: ['login'], env: { CODEX_HOME: '/animus' } } });
    expect(run).not.toHaveBeenCalled();
  });

  it('never runs claude for the work account without its config dir', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const [, work] = providerProbes({ ...IDLE_IO, runner: { run } }, { DANDELION_CLAUDE_WORK_CONFIG_DIR: '/work' });
    expect(await work.probe('now')).toMatchObject({ id: 'claude-work', status: 'unavailable', reason: expect.stringMatching(/^no work claude config/) });
    expect(run).not.toHaveBeenCalled();
  });

  it('runs claude for the work account with CLAUDE_CONFIG_DIR once its config dir exists', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const io = { ...IDLE_IO, runner: { run }, reader: { ...IDLE_IO.reader, isDirectory: async (path: string) => path === '/work' } };
    const [, work] = providerProbes(io, { DANDELION_CLAUDE_WORK_CONFIG_DIR: '/work' });
    expect(await work.probe('now')).toMatchObject({ id: 'claude-work', status: 'unavailable', reason: 'claude CLI not found in PATH' });
    expect(run).toHaveBeenCalledWith('claude', ['-p', '/usage'], 90000, { CLAUDE_CONFIG_DIR: '/work' });
  });

  it('never runs claude for the animus account without its config dir', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const [, , animus] = providerProbes({ ...IDLE_IO, runner: { run } }, { DANDELION_CLAUDE_ANIMUS_CONFIG_DIR: '/animus' });
    expect(await animus.probe('now')).toMatchObject({ id: 'claude-animus', status: 'unavailable', reason: 'no animus config — CLAUDE_CONFIG_DIR=~/.claude-animus claude', fix: { command: 'claude', args: [], env: { CLAUDE_CONFIG_DIR: '/animus' } } });
    expect(run).not.toHaveBeenCalled();
  });

  it('runs claude for the animus account with CLAUDE_CONFIG_DIR once its config dir exists, defaulting to ~/.claude-animus', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const io = { ...IDLE_IO, runner: { run }, reader: { ...IDLE_IO.reader, isDirectory: async (path: string) => path === `${IDLE_IO.reader.homeDir()}/.claude-animus` } };
    const [, , animus] = providerProbes(io, { DANDELION_CLAUDE_ANIMUS_CONFIG_DIR: '' });
    expect(await animus.probe('now')).toMatchObject({ id: 'claude-animus', status: 'unavailable', reason: 'claude CLI not found in PATH' });
    expect(run).toHaveBeenCalledWith('claude', ['-p', '/usage'], 90000, { CLAUDE_CONFIG_DIR: `${IDLE_IO.reader.homeDir()}/.claude-animus` });
  });
});
