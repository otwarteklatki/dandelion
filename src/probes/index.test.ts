import { describe, it, expect, vi } from 'vitest';
import type { AccountConfig } from '../domain/index.ts';
import { providerProbes, type ProbeIo } from './index.ts';

const IDLE_IO: ProbeIo = {
  runner: { run: async () => ({ stdout: '', stderr: '', failure: 'missing' }) },
  launcher: { launch: async () => undefined },
  fetcher: { get: async () => ({ failure: 'network' }), post: async () => ({ failure: 'network' }) },
  reader: { homeDir: () => '/home/tester', read: async () => undefined, isDirectory: async () => false },
  spawner: { spawn: () => ({ lines: noLines(), send: () => undefined, stop: async () => undefined }) }
};

const ALL_CUSTOM: AccountConfig[] = [
  { id: 'codex-team', driver: 'codex', home: '~/.codex-team' },
  { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
  { id: 'agy-team', driver: 'agy' },
  { id: 'kimi-team', driver: 'kimi' },
  { id: 'grok-team', driver: 'grok' },
  { id: 'cursor-team', driver: 'cursor' },
  { id: 'junie-team', driver: 'junie' },
  { id: 'hermes-team', driver: 'hermes' },
  { id: 'kilo-team', driver: 'kilo' }
];

async function* noLines(): AsyncIterable<string> {
  yield* [];
}

describe('providerProbes', () => {
  it('builds one probe per configured account in accounts order and reports each account id', async () => {
    const probes = providerProbes(IDLE_IO, {}, ALL_CUSTOM);
    expect(probes.map(({ id }) => id)).toEqual(ALL_CUSTOM.map(({ id }) => id));
    const usages = await Promise.all(probes.map(({ probe }) => probe('now')));
    expect(usages.map(({ id, displayName }) => [id, displayName])).toEqual(ALL_CUSTOM.map(({ id }) => [id, id]));
    expect(usages.find(({ id }) => id === 'agy-team')).toMatchObject({ reason: 'agy CLI not found in PATH' });
    expect(usages.find(({ id }) => id === 'kilo-team')).toMatchObject({ reason: 'kilo CLI not found in PATH', planLabel: 'api balance' });
  });

  it('turns a probe that throws into an error usage without the message', async () => {
    const throwing = { ...IDLE_IO, runner: { run: () => { throw new Error('secret-token-123'); } } };
    const [claude] = providerProbes(throwing, {}, [{ id: 'claude-team', driver: 'claude' }]);
    expect(await claude.probe('now')).toEqual({ id: 'claude-team', displayName: 'claude-team', windows: [], fetchedAt: 'now', status: 'error', reason: 'probe crashed' });
  });

  it('probes junie from the junie home in env under the account id', async () => {
    const read = vi.fn(IDLE_IO.reader.read);
    const [junie] = providerProbes({ ...IDLE_IO, reader: { ...IDLE_IO.reader, read } }, { DANDELION_JUNIE_HOME: '/j' }, [{ id: 'junie-team', driver: 'junie' }]);
    expect(await junie.probe('now')).toMatchObject({ id: 'junie-team', status: 'unavailable', reason: 'no junie quota snapshot — run junie once' });
    expect(read).toHaveBeenCalledWith('/j/sessions/index.jsonl');
  });

  it('probes hermes from the auth file in env under the account id', async () => {
    const read = vi.fn(IDLE_IO.reader.read);
    const [hermes] = providerProbes({ ...IDLE_IO, reader: { ...IDLE_IO.reader, read } }, { DANDELION_HERMES_AUTH_FILE: '/h' }, [{ id: 'hermes-team', driver: 'hermes' }]);
    expect(await hermes.probe('now')).toMatchObject({ id: 'hermes-team', status: 'unavailable', reason: 'no hermes auth — run hermes portal login' });
    expect(read).toHaveBeenCalledWith('/h');
  });

  it('never runs codex without its configured home and ignores DANDELION_CODEX_ANIMUS_HOME', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const io = { ...IDLE_IO, runner: { run }, reader: { ...IDLE_IO.reader, isDirectory: async (path: string) => path === '/override' } };
    const [codex] = providerProbes(io, { DANDELION_CODEX_ANIMUS_HOME: '/override' }, [{ id: 'codex-animus', driver: 'codex', home: '~/.codex-animus' }]);
    expect(await codex.probe('now')).toMatchObject({
      id: 'codex-animus',
      planLabel: 'codex',
      status: 'unavailable',
      reason: 'no codex home — CODEX_HOME=~/.codex-animus codex login',
      fix: { command: 'codex', args: ['login'], env: { CODEX_HOME: '/home/tester/.codex-animus' } }
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('never runs claude without its configured home and ignores DANDELION_CLAUDE_WORK_CONFIG_DIR and DANDELION_CLAUDE_ANIMUS_CONFIG_DIR', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const io = { ...IDLE_IO, runner: { run }, reader: { ...IDLE_IO.reader, isDirectory: async (path: string) => path === '/override' } };
    const env = { DANDELION_CLAUDE_WORK_CONFIG_DIR: '/override', DANDELION_CLAUDE_ANIMUS_CONFIG_DIR: '/override' };
    const [work, animus] = providerProbes(io, env, [
      { id: 'claude-work', driver: 'claude', home: '~/.claude-work' },
      { id: 'claude-animus', driver: 'claude', home: '~/.claude-animus' }
    ]);
    expect(await work.probe('now')).toMatchObject({
      id: 'claude-work',
      planLabel: 'claude',
      status: 'unavailable',
      reason: 'no claude config — CLAUDE_CONFIG_DIR=~/.claude-work claude',
      fix: { command: 'claude', args: [], env: { CLAUDE_CONFIG_DIR: '/home/tester/.claude-work' } }
    });
    expect(await animus.probe('now')).toMatchObject({
      id: 'claude-animus',
      planLabel: 'claude',
      status: 'unavailable',
      reason: 'no claude config — CLAUDE_CONFIG_DIR=~/.claude-animus claude',
      fix: { command: 'claude', args: [], env: { CLAUDE_CONFIG_DIR: '/home/tester/.claude-animus' } }
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('runs claude with expanded CLAUDE_CONFIG_DIR once its configured home exists', async () => {
    const run = vi.fn(IDLE_IO.runner.run);
    const io = { ...IDLE_IO, runner: { run }, reader: { ...IDLE_IO.reader, isDirectory: async (path: string) => path === '/home/tester/.claude-team' } };
    const [team] = providerProbes(io, {}, [{ id: 'claude-team', driver: 'claude', home: '~/.claude-team' }]);
    expect(await team.probe('now')).toMatchObject({ id: 'claude-team', planLabel: 'claude', status: 'unavailable', reason: 'claude CLI not found in PATH' });
    expect(run).toHaveBeenCalledWith('claude', ['-p', '/usage'], 90000, { CLAUDE_CONFIG_DIR: '/home/tester/.claude-team' });
  });
});
