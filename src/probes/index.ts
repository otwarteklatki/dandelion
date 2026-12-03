import type { AccountConfig, Driver, Fetcher, FileReader, ProviderUsage } from '../domain/index.ts';
import { agyProbe } from './agy.ts';
import { claudeProbe } from './claude.ts';
import { probeCli, type CliProbe } from './cli.ts';
import { probeCodex, type CodexIo } from './codex.ts';
import { probeCursor, type CursorIo } from './cursor.ts';
import { probeGrok, type GrokIo } from './grok.ts';
import { probeHermes, type HermesIo } from './hermes.ts';
import { probeJunie, type JunieIo } from './junie.ts';
import { kiloProbe } from './kilo.ts';
import { probeKimi, type KimiIo } from './kimi.ts';
import { probeClaudeStatus, probeCursorStatus, probeOpenAiStatus } from './status.ts';

export type { CommandRunner, CommandRunnerResult, RunFailure } from './cli.ts';
export type { RpcChild, RpcSpawner } from './codex.ts';
export type { LaunchedProcess, Launcher } from './kimi.ts';
export type { Fetcher, FileReader };
export { probeClaudeStatus, probeCursorStatus, probeOpenAiStatus };
export { freshKiloBalance } from './kilo.ts';

export type ProbeIo = KimiIo & GrokIo & JunieIo & CodexIo & CursorIo & HermesIo & { fetcher: Fetcher; reader: FileReader };

export type ProviderProbe = { id: string; probe(now: string): Promise<ProviderUsage> };

function cliProbe(io: ProbeIo, probe: CliProbe): ProviderProbe {
  return { id: probe.id, probe: (now) => probeCli(io, probe, now) };
}

async function guarded(probe: ProviderProbe, now: string): Promise<ProviderUsage> {
  try {
    return await probe.probe(now);
  } catch {
    return { id: probe.id, displayName: probe.id, windows: [], fetchedAt: now, status: 'error', reason: 'probe crashed' };
  }
}

type Env = Record<string, string | undefined>;

type ProbeFactory = (io: ProbeIo, env: Env, account: AccountConfig) => ProviderProbe;

const FACTORIES: Record<Driver, ProbeFactory> = {
  claude: (io, _env, { id, home }) => cliProbe(io, claudeProbe(id, home)),
  codex: (io, _env, { id, home }) => ({ id, probe: (now) => probeCodex(io, now, id, home) }),
  agy: (io, _env, { id }) => cliProbe(io, agyProbe(id)),
  kimi: (io, env, { id }) => ({ id, probe: (now) => probeKimi(io, env, now, id) }),
  grok: (io, env, { id }) => ({ id, probe: (now) => probeGrok(io, env, now, id) }),
  cursor: (io, env, { id }) => ({ id, probe: (now) => probeCursor(io, env, now, id) }),
  junie: (io, env, { id }) => ({ id, probe: (now) => probeJunie(io, env, now, id) }),
  hermes: (io, env, { id }) => ({ id, probe: (now) => probeHermes(io, env, now, id) }),
  kilo: (io, _env, { id }) => cliProbe(io, kiloProbe(id))
};

export function providerProbes(io: ProbeIo, env: Env, accounts: readonly AccountConfig[]): ProviderProbe[] {
  return accounts.map((account) => FACTORIES[account.driver](io, env, account)).map((probe) => ({ id: probe.id, probe: (now) => guarded(probe, now) }));
}
