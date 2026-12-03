import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import type { AccountConfig, Driver } from '../render/index.ts';
import { extraArgs, isMaxAge, launchOf } from './launch.ts';

const ACCOUNTS: AccountConfig[] = [
  { id: 'claude-plain', driver: 'claude' },
  { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
  { id: 'claude-abs', driver: 'claude', home: '/cfg/claude' },
  { id: 'codex-plain', driver: 'codex' },
  { id: 'codex-team', driver: 'codex', home: '/cfg/codex' },
  { id: 'codex-tilde', driver: 'codex', home: '~/.codex-team' },
  { id: 'kilo-team', driver: 'kilo' },
  { id: 'cursor-team', driver: 'cursor' },
  { id: 'agy-team', driver: 'agy' },
  { id: 'kimi-team', driver: 'kimi' },
  { id: 'grok-team', driver: 'grok' },
  { id: 'junie-team', driver: 'junie' },
  { id: 'hermes-team', driver: 'hermes' }
];

describe('launchOf', () => {
  it('omits the effort flag and sets no home env when a claude account has no effort or home', () => {
    expect(launchOf('model-x claude-plain', ['-p'], ACCOUNTS, '/h')).toEqual({ command: 'claude', args: ['--model', 'model-x', '-p'], env: {} });
  });

  it('runs a claude account with model, effort and expanded CLAUDE_CONFIG_DIR from home', () => {
    expect(launchOf('model-a high claude-team', [], ACCOUNTS, '/h')).toEqual({
      command: 'claude',
      args: ['--model', 'model-a', '--effort', 'high'],
      env: { CLAUDE_CONFIG_DIR: '/h/.claude-team' }
    });
    expect(launchOf('model-a high claude-team', [], ACCOUNTS, '/h/')).toEqual({
      command: 'claude',
      args: ['--model', 'model-a', '--effort', 'high'],
      env: { CLAUDE_CONFIG_DIR: '/h/.claude-team' }
    });
    expect(launchOf('model-a high claude-abs', [], ACCOUNTS, '/h')).toEqual({
      command: 'claude',
      args: ['--model', 'model-a', '--effort', 'high'],
      env: { CLAUDE_CONFIG_DIR: '/cfg/claude' }
    });
  });

  it.each<[Driver, string, string]>([
    ['cursor', 'cursor-team', 'cursor-agent'],
    ['agy', 'agy-team', 'agy'],
    ['kimi', 'kimi-team', 'kimi'],
    ['grok', 'grok-team', 'grok'],
    ['junie', 'junie-team', 'junie'],
    ['hermes', 'hermes-team', 'hermes']
  ])('runs %s account %s as %s with the model only and no home env', (_driver, account, command) => {
    expect(launchOf(`model-x high ${account}`, [], ACCOUNTS, '/h')).toEqual({ command, args: ['--model', 'model-x'], env: {} });
  });

  it('runs any kilo account with the pinned model and optional variant', () => {
    expect(launchOf('deepseek/deepseek-v4.1-flash-1017 max kilo-team', ['--', 'work'], ACCOUNTS, '/h')).toEqual({
      command: 'kilo',
      args: ['--model', 'deepseek/deepseek-v4.1-flash-1017', '--variant', 'max', '--', 'work'],
      env: {}
    });
    expect(launchOf('deepseek/deepseek-v4.1-flash-1017 kilo-team', [], ACCOUNTS, '/h')).toEqual({
      command: 'kilo',
      args: ['--model', 'deepseek/deepseek-v4.1-flash-1017'],
      env: {}
    });
  });

  it('launches every shipped routes.json account with the expected command, flags and env', () => {
    const shipped = JSON.parse(readFileSync(fileURLToPath(new URL('../../routes.json', import.meta.url)), 'utf8'));
    const launched = Object.fromEntries(
      shipped.accounts.map(({ id }: AccountConfig) => [id, launchOf(`${shipped.route[id].standard} ${id}`, [], shipped.accounts, '/h')])
    );
    expect(launched).toEqual({
      claude: { command: 'claude', args: ['--model', 'claude-opus-5-5', '--effort', 'high'], env: {} },
      'claude-work': { command: 'claude', args: ['--model', 'claude-opus-5-5', '--effort', 'high'], env: { CLAUDE_CONFIG_DIR: '/h/.claude-work' } },
      'claude-animus': { command: 'claude', args: ['--model', 'claude-opus-5-5', '--effort', 'high'], env: { CLAUDE_CONFIG_DIR: '/h/.claude-animus' } },
      agy: { command: 'agy', args: ['--model', 'gemini-3.8-flash-high'], env: {} },
      kimi: { command: 'kimi', args: ['--model', 'kimi-code/k3.1-pro-highspeed'], env: {} },
      grok: { command: 'grok', args: ['--model', 'grok-4.7'], env: {} },
      codex: { command: 'codex', args: ['--model', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high'], env: {} },
      'codex-animus': { command: 'codex', args: ['--model', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high'], env: { CODEX_HOME: '/h/.codex-animus' } },
      cursor: { command: 'cursor-agent', args: ['--model', 'auto'], env: {} },
      junie: { command: 'junie', args: ['--model', 'gemini-3.8-flash'], env: {} },
      hermes: { command: 'hermes', args: ['--model', 'x-ai/grok-4.7'], env: {} },
      kilo: { command: 'kilo', args: ['--model', 'deepseek/deepseek-v4.1-flash-1017', '--variant', 'max'], env: {} }
    });
  });
});

describe('launchOf codex', () => {
  it('runs a codex account without home with model and effort config override', () => {
    expect(launchOf('gpt-6.1-sol high codex-plain', ['-C', '.'], ACCOUNTS, '/h')).toEqual({
      command: 'codex',
      args: ['--model', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high', '-C', '.'],
      env: {}
    });
  });

  it('omits the override when a codex line has no effort', () => {
    expect(launchOf('gpt-6.1-sol codex-plain', [], ACCOUNTS, '/h')).toEqual({ command: 'codex', args: ['--model', 'gpt-6.1-sol'], env: {} });
  });

  it('sets CODEX_HOME from the configured absolute or tilde home', () => {
    expect(launchOf('gpt-6-astra xhigh codex-team', [], ACCOUNTS, '/h')).toEqual({
      command: 'codex',
      args: ['--model', 'gpt-6-astra', '-c', 'model_reasoning_effort=xhigh'],
      env: { CODEX_HOME: '/cfg/codex' }
    });
    expect(launchOf('gpt-6-astra codex-tilde', [], ACCOUNTS, '/h')).toEqual({
      command: 'codex',
      args: ['--model', 'gpt-6-astra'],
      env: { CODEX_HOME: '/h/.codex-team' }
    });
  });
});

describe('extraArgs', () => {
  it('drops --high before -- and keeps everything after it', () => {
    expect(extraArgs(['a', '--high', '--', '--high', 'b'])).toEqual(['a', '--high', 'b']);
    expect(extraArgs(['--high', 'a'])).toEqual(['a']);
  });

  it('drops --max-age and a valid value before -- only', () => {
    expect(extraArgs(['--max-age', '600', 'a', '--', '--max-age', '600'])).toEqual(['a', '--max-age', '600']);
    expect(extraArgs(['a', '--max-age', '0', '--max-age'])).toEqual(['a']);
    expect(extraArgs(['--max-age', '--high', 'a'])).toEqual(['a']);
    expect(extraArgs(['--max-age', 'abc', 'a'])).toEqual(['abc', 'a']);
    expect(extraArgs(['--max-age', '0', '--max-age', '600', 'a'])).toEqual(['a']);
  });

  it.each(['0', '-5', '1.5', '600'])('drops the numeric --max-age value %s', (value) => {
    expect(extraArgs(['--max-age', value, 'a'])).toEqual(['a']);
  });
});

describe('isMaxAge', () => {
  it.each([['1', true], ['600', true], ['0', false], ['-5', false], ['1.5', false], ['abc', false], [undefined, false]])('%s is %s', (value, expected) => {
    expect(isMaxAge(value)).toBe(expected);
  });
});
