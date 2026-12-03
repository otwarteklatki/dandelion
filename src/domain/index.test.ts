import { describe, it, expect, vi } from 'vitest';
import {
  HIGH_CHAIN,
  accountHold,
  dueReprobes,
  expandHome,
  formatCountdown,
  highDecision,
  highRouteLine,
  limitsOf,
  nextSortOrder,
  localInstant,
  nextLocalMidnight,
  nextLocalTime,
  notificationEvents,
  notifyThresholds,
  openEligibility,
  openHidden,
  openHistory,
  openRoutes,
  openUsageSnapshot,
  orderPanels,
  passedResets,
  resetKey,
  elapsedFraction,
  projectFull,
  routeDecision,
  routeLine,
  sortSuffix,
  summariseFleet,
  validInstant,
  type AccountConfig,
  type Block,
  type ProviderUsage,
  type RouteLines,
  type StateFile,
  type UsageWindow,
  type WindowKind
} from './index.ts';

const ACCOUNTS: AccountConfig[] = [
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
];

const LINES: RouteLines = {
  accounts: ACCOUNTS,
  route: {
    claude: { standard: 'model-a high', max: 'model-a max' },
    'claude-work': { standard: 'model-a high', max: 'model-a max' },
    'claude-animus': { standard: 'model-a high', max: 'model-a max' },
    agy: { standard: 'model-c high', max: 'model-c max' },
    kimi: { standard: 'model-d max', max: 'model-d max' },
    grok: { standard: 'model-e xhigh', max: 'model-e xhigh' },
    cursor: { standard: 'model-f', max: 'model-f' },
    junie: { standard: 'model-g high', max: 'model-g high' },
    hermes: { standard: 'vendor/model-h xhigh', max: 'vendor/model-h xhigh' },
    kilo: { standard: 'vendor/model-k high', max: 'vendor/model-k max' },
    codex: { standard: 'model-i high', max: 'model-i xhigh' },
    'codex-animus': { standard: 'model-i high', max: 'model-i xhigh' }
  },
  high: { fable: 'model-h1 max', codex: 'model-i xhigh', cursor: 'model-f', opus: 'model-a max', grok: 'model-e xhigh', agy: 'model-c high' }
};

describe('validInstant', () => {
  it('accepts a real instant string', () => {
    expect(validInstant('2026-09-18T10:00:00Z')).toBe('2026-09-18T10:00:00Z');
  });

  it('omits a non-string that stringifies to a valid instant', () => {
    expect(validInstant(['2026-09-18T10:00:00Z'])).toBeUndefined();
    expect(validInstant({ toString: () => '2026-09-18T10:00:00Z' })).toBeUndefined();
  });
});

describe('formatCountdown', () => {
  it('formats days and hours', () => {
    expect(formatCountdown('2026-09-13T14:12:00Z', '2026-09-10T10:00:00Z')).toBe('3d4h');
  });

  it('formats hours and minutes', () => {
    expect(formatCountdown('2026-09-14T15:12:00Z', '2026-09-14T10:00:00Z')).toBe('5h12m');
  });

  it('handles negative differences by returning 0h0m', () => {
    expect(formatCountdown('2026-09-10T10:00:00Z', '2026-09-13T14:12:00Z')).toBe('0h0m');
  });
});

describe('summariseFleet', () => {
  const NOW = '2026-09-13T10:00:00.000Z';
  const identity = { displayName: 'x', fetchedAt: NOW };

  it('counts only ok windows, skips a reset at now and picks the soonest future one', () => {
    const usages: ProviderUsage[] = [
      { ...identity, id: 'claude', status: 'unavailable', reason: 'missing', windows: [] },
      { ...identity, id: 'grok', status: 'ok', windows: [{ label: 'credits', kind: 'weekly', usedPct: 80, resetsAt: NOW }] },
      { ...identity, id: 'codex', status: 'ok', windows: [{ label: '5h', kind: 'rolling', usedPct: 79, resetsAt: '2026-09-13T11:00:00Z' }, { label: 'weekly', kind: 'weekly', usedPct: 10 }] }
    ];
    expect(summariseFleet(usages, NOW)).toEqual({ hot: 1, windows: 3, next: { id: 'codex', label: '5h', kind: 'rolling', usedPct: 79, resetsAt: '2026-09-13T11:00:00Z' } });
  });
});


const F: RouteLines = {
  accounts: ACCOUNTS,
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
    kilo: { standard: 'vendor/model-k high', max: 'vendor/model-k max' },
    codex: { standard: 'model-i high', max: 'model-i xhigh' },
    'codex-animus': { standard: 'model-i high', max: 'model-i xhigh' }
  },
  high: { fable: 'model-h1 max', codex: 'model-i xhigh', cursor: 'model-h2', opus: 'model-h3 max', grok: 'model-h4 xhigh', agy: 'model-h5 high' }
};

function reversedKeys<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).reverse());
}

const R: RouteLines = { accounts: F.accounts, high: reversedKeys(F.high), route: reversedKeys(F.route) };

function withAccountLimits(accounts: AccountConfig[], limits: Record<string, number>): AccountConfig[] {
  return accounts.map((account) => (Object.hasOwn(limits, account.id) ? { ...account, limit: limits[account.id] } : account));
}

const CAPPED: RouteLines = { ...LINES, accounts: withAccountLimits(LINES.accounts, { 'claude-animus': 75, agy: 95 }) };

describe('expandHome', () => {
  it('expands a leading ~/ against the given home directory and leaves absolute paths unchanged', () => {
    expect(expandHome('~/x', '/home/u')).toBe('/home/u/x');
    expect(expandHome('~/.claude-work', '/home/u')).toBe('/home/u/.claude-work');
    expect(expandHome('/abs/x', '/home/u')).toBe('/abs/x');
    expect(expandHome('~/x', '/home/u/')).toBe('/home/u/x');
    expect(expandHome('~/x', '/')).toBe('/x');
  });
});

describe('limitsOf', () => {
  it('collects the limit of every entry that sets one', () => {
    expect(limitsOf(CAPPED)).toEqual({ 'claude-animus': 75, agy: 95 });
    expect(limitsOf(LINES)).toEqual({});
    expect(limitsOf(undefined)).toEqual({});
  });
});

describe('accountHold', () => {
  const NOW = '2026-09-14T11:00:00.000Z';
  const RESET = '2026-09-20T00:00:00.000Z';

  it('ignores off-route cursor api windows by configured driver and skips kilo accounts', () => {
    const apiOver = (id: string) => ({
      id,
      status: 'ok',
      windows: [
        { label: 'total', kind: 'weekly' as const, usedPct: 10, resetsAt: RESET },
        { label: 'api', kind: 'weekly' as const, usedPct: 90, resetsAt: RESET }
      ]
    });
    expect(accountHold(apiOver('cursor'), NOW, { cursor: 80 }, 'cursor')).toBeUndefined();
    expect(accountHold(apiOver('cursor-team'), NOW, { 'cursor-team': 80 }, 'cursor')).toBeUndefined();
    expect(accountHold({ id: 'cursor-team', status: 'ok', windows: [{ label: 'api', kind: 'rolling', usedPct: 95, resetsAt: RESET }] }, NOW, {}, 'cursor')).toBeUndefined();
    expect(accountHold({ id: 'cursor-team', status: 'ok', windows: [{ label: 'total', kind: 'weekly', usedPct: 80, resetsAt: RESET }] }, NOW, { 'cursor-team': 80 }, 'cursor')).toEqual({ kind: 'limited', backAt: RESET });
    expect(accountHold(apiOver('cursor'), NOW, { cursor: 80 }, 'claude')).toEqual({ kind: 'limited', backAt: RESET });
    expect(accountHold({ id: 'kilo-team', status: 'ok', windows: [{ label: '5h', kind: 'rolling', usedPct: 95, resetsAt: RESET }] }, NOW, {}, 'kilo')).toBeUndefined();
    expect(accountHold(apiOver('cursor'), NOW, { cursor: 80 })).toBeUndefined();
    expect(accountHold(apiOver('claude-team'), NOW, { 'claude-team': 80 })).toEqual({ kind: 'limited', backAt: RESET });
    expect(accountHold({ id: 'cursor', status: 'ok', windows: [] }, NOW, { cursor: 80 }, 'cursor')).toBeUndefined();
  });
});

const WINDOW_KINDS: readonly WindowKind[] = ['rolling', 'weekly', 'other'];

function kindOf(text: string): WindowKind {
  const found = WINDOW_KINDS.find((kind) => kind === text);
  if (found === undefined) throw new Error(`unknown window kind ${text}`);
  return found;
}

describe('routeLine', () => {
  const NOW = '2026-09-14T11:00:00.000Z';
  const MIDNIGHT = '2026-09-15T00:00:00.000Z';

  function windowOf(text: string): UsageWindow {
    const [kind, used, at] = text.split(' ');
    const window: UsageWindow = { label: kind, kind: kindOf(kind), usedPct: Number(used) };
    return at === '@-' ? window : { ...window, resetsAt: at.slice(1) };
  }

  function usageOf(entry: string): ProviderUsage {
    const [id, body] = entry.split(': ');
    const identity = { id, displayName: id, fetchedAt: NOW };
    if (body === 'unavailable' || body === 'error') return { ...identity, windows: [], status: body, reason: body };
    return { ...identity, windows: body === 'no windows' ? [] : body.split(', ').map(windowOf), status: 'ok' };
  }

  function routeOf(candidates: string, ineligible: string[] = [], lines = LINES): string {
    return routeLine(lines, candidates.split('; ').map(usageOf), NOW, MIDNIGHT, ineligible);
  }

  function kiloOf(amount?: number, currency = '$'): ProviderUsage {
    return { id: 'kilo', displayName: 'kilo', fetchedAt: NOW, windows: [], status: 'ok', ...(amount === undefined ? {} : { balance: { amount, currency } }) };
  }

  it.each<[number | undefined, string, string]>([
    [10.01, '$', 'vendor/model-k high kilo'],
    [10, '$', 'none'],
    [9.99, '$', 'none'],
    [0, '$', 'none'],
    [-1, '$', 'none'],
    [Number.NaN, '$', 'none'],
    [11, 'USD', 'none'],
    [undefined, '$', 'none']
  ])('routes Kilo only for a dollar balance strictly above 10: %s %s', (amount, currency, line) => {
    expect(routeLine(LINES, [kiloOf(amount, currency)], NOW, MIDNIGHT, [])).toBe(line);
  });

  it('uses Kilo as a balance-only standard fallback with no synthetic score or window', () => {
    const decision = routeDecision(LINES.accounts, [kiloOf(14.15)], NOW, MIDNIGHT, []);
    expect(decision.chosen).toEqual({ rule: 'balance', id: 'kilo' });
    expect(decision.chosen).not.toHaveProperty('left');
    expect(decision.chosen).not.toHaveProperty('label');
    expect(decision.chosen).not.toHaveProperty('resetsAt');
    expect(decision.rivals).toEqual([]);
    expect(decision.skipped.unavailable).not.toContain('kilo');
  });

  it('prioritizes evaporation and then windowed headroom over Kilo', () => {
    const kilo = kiloOf(14.15);
    const evaporating = usageOf('claude: weekly 86 @2026-09-14T20:00:00.000Z');
    const headroom = usageOf('agy: rolling 40 @-');
    expect(routeLine(LINES, [kilo, evaporating, headroom], NOW, MIDNIGHT, [])).toBe('model-a max claude');
    expect(routeLine(LINES, [kilo, headroom], NOW, MIDNIGHT, [])).toBe('model-c high agy');
  });

  it('ignores Kilo windows, probe failures and ineligibility, and never routes it high', () => {
    const withSyntheticWindow = { ...kiloOf(14.15), windows: [{ label: 'weekly', kind: 'weekly' as const, usedPct: 99, resetsAt: '2026-09-14T20:00:00.000Z' }] };
    expect(routeLine(LINES, [withSyntheticWindow], NOW, MIDNIGHT, [])).toBe('vendor/model-k high kilo');
    expect(highRouteLine(LINES, [withSyntheticWindow], NOW, [])).toBe('none');
    expect(routeLine(LINES, [usageOf('kilo: unavailable')], NOW, MIDNIGHT, [])).toBe('none');
    expect(routeLine(LINES, [kiloOf(14.15)], NOW, MIDNIGHT, ['kilo'])).toBe('none');
  });

  it('decides the same pick routeLine prints, with the skipped accounts', () => {
    const usages = 'claude: rolling 95 @-; agy: weekly 40 @-; grok: weekly 10 @-; junie: unavailable'.split('; ').map(usageOf);
    expect(routeDecision(LINES.accounts, usages, NOW, MIDNIGHT, ['grok'])).toEqual({
      chosen: { rule: 'headroom', id: 'agy', left: 60 },
      rivals: [],
      skipped: { blocked: [], limited: [], tripped: [{ id: 'claude', label: 'rolling', usedPct: 95 }], ineligible: ['grok'], unavailable: ['claude-work', 'claude-animus', 'kimi', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes', 'kilo'] }
    });
    expect(routeLine(LINES, usages, NOW, MIDNIGHT, ['grok'])).toBe('model-c high agy');
  });

  it('reports when a tripped account comes back, the latest reset of its tripping windows', () => {
    const usages = [usageOf('claude: rolling 91 @2026-09-15T05:00:00.000Z, rolling 97 @2026-09-15T04:00:00.000Z, rolling 10 @2026-09-16T00:00:00.000Z')];
    expect(routeDecision(LINES.accounts, usages, NOW, MIDNIGHT, []).skipped.tripped).toEqual([{ id: 'claude', label: 'rolling', usedPct: 97, backAt: '2026-09-15T05:00:00.000Z' }]);
  });

  it('gives no back time when a tripping window has no reset or the reset has passed', () => {
    const missing = [usageOf('claude: rolling 91 @2026-09-15T05:00:00.000Z, rolling 97 @-')];
    const past = [usageOf('claude: rolling 97 @2026-09-14T00:00:00.000Z')];
    expect(routeDecision(LINES.accounts, missing, NOW, MIDNIGHT, []).skipped.tripped[0]).not.toHaveProperty('backAt');
    expect(routeDecision(LINES.accounts, past, NOW, MIDNIGHT, []).skipped.tripped[0]).not.toHaveProperty('backAt');
  });

  it('reports the most used rolling window of a tripped account', () => {
    const usages = [usageOf('claude: rolling 91 @-, rolling 97 @-')];
    expect(routeDecision(LINES.accounts, usages, NOW, MIDNIGHT, []).skipped.tripped).toEqual([{ id: 'claude', label: 'rolling', usedPct: 97 }]);
  });

  it('does not trip a rolling window at 89.5 used and keeps the account a candidate', () => {
    expect(routeOf('kimi: rolling 89.5 @-, weekly 10 @2026-09-20T00:00:00.000Z')).toBe('model-d max kimi');
    expect(routeDecision(LINES.accounts, [usageOf('kimi: rolling 89.5 @-')], NOW, MIDNIGHT, []).skipped.tripped).toEqual([]);
    expect(routeDecision(LINES.accounts, [usageOf('kimi: rolling 90 @-')], NOW, MIDNIGHT, []).skipped.tripped).toHaveLength(1);
  });

  it('skips an account once any rolling or weekly window reaches its limit', () => {
    expect(routeOf('claude-animus: rolling 10 @-, weekly 74.9 @-; agy: weekly 80 @-', [], CAPPED)).toBe('model-a high claude-animus');
    expect(routeOf('claude-animus: rolling 10 @-, weekly 75 @-; agy: weekly 80 @-', [], CAPPED)).toBe('model-c high agy');
    expect(routeOf('claude-animus: rolling 75 @-, weekly 10 @-; agy: weekly 80 @-', [], CAPPED)).toBe('model-c high agy');
    expect(routeOf('claude-animus: rolling 10 @-, weekly 75 @-; agy: weekly 80 @-')).toBe('model-a high claude-animus');
  });

  it('ignores other windows when checking a limit', () => {
    expect(routeOf('claude-animus: rolling 10 @-, weekly 10 @-, other 99 @-', [], CAPPED)).toBe('model-a high claude-animus');
  });

  it('never evaporates a weekly on an account at its limit', () => {
    expect(routeOf('claude-animus: weekly 80 @2026-09-14T20:00:00.000Z; agy: rolling 40 @-', [], CAPPED)).toBe('model-c high agy');
    expect(routeOf('claude-animus: weekly 80 @2026-09-14T20:00:00.000Z; agy: rolling 40 @-')).toBe('model-a max claude-animus');
  });

  it('lists an account at its limit once, with its most used window and the latest reset at or over the limit', () => {
    const usages = [usageOf('claude-animus: rolling 95 @2026-09-14T15:00:00.000Z, weekly 80 @2026-09-17T00:00:00.000Z, weekly 20 @2026-09-20T00:00:00.000Z')];
    expect(routeDecision(withAccountLimits(LINES.accounts, { 'claude-animus': 75 }), usages, NOW, MIDNIGHT, []).skipped).toMatchObject({ limited: [{ id: 'claude-animus', label: 'rolling', usedPct: 95, limit: 75, backAt: '2026-09-17T00:00:00.000Z' }], tripped: [] });
  });

  it('keeps the 90% trip under a limit above it and stops weekly windows at the limit', () => {
    const accounts = withAccountLimits(LINES.accounts, { agy: 95 });
    expect(routeDecision(accounts, [usageOf('agy: rolling 92 @-, weekly 10 @-')], NOW, MIDNIGHT, []).skipped).toMatchObject({ limited: [], tripped: [{ id: 'agy', label: 'rolling', usedPct: 92 }] });
    expect(routeDecision(accounts, [usageOf('agy: rolling 10 @-, weekly 95 @-')], NOW, MIDNIGHT, []).skipped).toMatchObject({ limited: [{ id: 'agy', label: 'weekly', usedPct: 95, limit: 95 }], tripped: [] });
  });

  it('lists an ineligible account at its limit only as ineligible', () => {
    const { limited, ineligible } = routeDecision(withAccountLimits(LINES.accounts, { 'claude-animus': 75 }), [usageOf('claude-animus: weekly 80 @-')], NOW, MIDNIGHT, ['claude-animus']).skipped;
    expect([limited, ineligible]).toEqual([[], ['claude-animus']]);
  });

  it('skips a blocked account before evaporation, and lists it as blocked, not unavailable', () => {
    const block: Block = { id: 'claude-work', until: '2026-09-14T17:00:00.000Z' };
    const usages = 'claude-work: weekly 98 @2026-09-14T17:00:00.000Z; claude: weekly 30 @-; codex: weekly 40 @-'.split('; ').map(usageOf);
    expect(routeLine(LINES, usages, NOW, MIDNIGHT, [])).toBe('model-a max claude-work');
    expect(routeLine(LINES, usages, NOW, MIDNIGHT, [], [block])).toBe('model-a high claude');
    const { skipped } = routeDecision(LINES.accounts, usages, NOW, MIDNIGHT, [], [block]);
    expect(skipped.blocked).toEqual([block]);
    expect(skipped.unavailable).not.toContain('claude-work');
  });

  it('lists blocked accounts in dashboard order, drops ids it does not route, and lists a blocked account with routing off only as ineligible', () => {
    const until = '2026-09-14T17:00:00.000Z';
    const blocks = [{ id: 'codex', until }, { id: 'nobody', until }, { id: 'claude', until }, { id: 'agy', until }];
    const { blocked, ineligible, unavailable } = routeDecision(LINES.accounts, [usageOf('codex: weekly 10 @-')], NOW, MIDNIGHT, ['agy'], blocks).skipped;
    expect(blocked.map(({ id }) => id)).toEqual(['claude', 'codex']);
    expect(ineligible).toEqual(['agy']);
    expect(unavailable).not.toContain('claude');
    expect(unavailable).not.toContain('agy');
  });

  it('routes none when the only account left is blocked, kilo included', () => {
    const until = '2026-09-14T17:00:00.000Z';
    expect(routeOf('claude: weekly 30 @-', [])).toBe('model-a high claude');
    expect(routeLine(LINES, [usageOf('claude: weekly 30 @-')], NOW, MIDNIGHT, [], [{ id: 'claude', until }])).toBe('none');
    expect(routeLine(LINES, [kiloOf(14.15)], NOW, MIDNIGHT, [], [{ id: 'kilo', until }])).toBe('none');
  });

  it('excludes ok usages with zero windows before any other rule', () => {
    expect(routeOf('claude: no windows')).toBe('none');
    expect(routeOf('claude: no windows; cursor: weekly 60 @2026-09-20T00:00:00.000Z')).toBe('model-f cursor');
  });

  it('does not evaporate a weekly at exactly 97 left or a reset at or before now', () => {
    expect(routeOf('claude: weekly 3 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-')).toBe('model-c high agy');
    expect(routeOf('claude: weekly 50 @2026-09-14T11:00:00.000Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z')).toBe('model-c high agy');
    expect(routeOf('claude: weekly 50 @2026-09-14T10:00:00.000Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z')).toBe('model-c high agy');
  });

  it('rejects an unknown window kind in a table row', () => {
    expect(() => kindOf('weakly')).toThrow('unknown window kind weakly');
  });

  it('never evaporates an account whose all-model weekly is spent, but still evaporates past a spent model weekly', () => {
    const tonight = '2026-09-14T20:00:00.000Z';
    const agy = usageOf('agy: rolling 0 @-');
    const work = (all: number, fable: number): ProviderUsage => ({
      ...usageOf('claude-work: rolling 0 @-'),
      windows: [
        { label: 'session', kind: 'rolling', usedPct: 0 },
        { label: 'weekly', kind: 'weekly', usedPct: all, resetsAt: tonight },
        { label: 'weekly Fable', kind: 'weekly', usedPct: fable, resetsAt: tonight }
      ]
    });
    expect(routeLine(LINES, [work(100, 95), agy], NOW, MIDNIGHT, [])).toBe('model-c high agy');
    expect(routeLine(LINES, [work(86, 100), agy], NOW, MIDNIGHT, [])).toBe('model-a max claude-work');
  });

  it('drops an ineligible provider before the evaporation rule', () => {
    expect(routeOf('claude: weekly 50 @2026-09-14T20:00:00.000Z; agy: rolling 40 @-', ['claude'])).toBe('model-c high agy');
  });

  it.each([
    ['before the headroom rule', 'claude: rolling 20 @-, weekly 30 @-; claude-work: rolling 10 @-, weekly 5 @-; agy: rolling 15 @-, weekly 20 @-', ['claude-work', 'nope'], 'model-c high agy'],
    ['leaving nothing to route', 'claude: weekly 50 @2026-09-14T20:00:00.000Z', ['claude'], 'none'],
    ['only when named', 'claude: weekly 50 @2026-09-14T20:00:00.000Z; agy: rolling 40 @-', ['agy'], 'model-a max claude']
  ])('drops ineligible providers %s', (_case, candidates, ineligible, line) => {
    expect(routeOf(candidates, ineligible)).toBe(line);
  });

  it.each([
    ['raw floats, headroom', 'claude: rolling 50.4 @-; agy: rolling 50.2 @-', 'model-c high agy'],
    ['96.9 left evaporates', 'claude: weekly 3.1 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', 'model-a max claude'],
    ['a weekly at 100 used never evaporates', 'claude: rolling 10 @-, weekly 100 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-, weekly 0 @-', 'model-c high agy'],
    ['an uncapped cursor weekly never evaporates', 'cursor: weekly 130 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', 'model-c high agy'],
    ['99 used still evaporates', 'claude: weekly 99 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', 'model-a max claude'],
    ['a fractional 99.6 used still evaporates', 'hermes: weekly 99.6 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', 'vendor/model-h xhigh hermes'],
    ['97 left does not evaporate', 'claude: weekly 3 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', 'model-c high agy'],
    ['reset already past never evaporates', 'claude: weekly 50 @2026-09-14T10:00:00.000Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-c high agy'],
    ['reset exactly at now never evaporates', 'claude: weekly 50 @2026-09-14T11:00:00.000Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-c high agy'],
    ['reset 1 ms after now evaporates', 'claude: weekly 50 @2026-09-14T11:00:00.001Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-a max claude'],
    ['a past reset still binds (stale grok)', 'grok: weekly 10 @2026-09-14T10:00:00.000Z; agy: rolling 20 @-, weekly 20 @2026-09-20T00:00:00.000Z', 'model-e xhigh grok'],
    ['weekly without resetsAt', 'claude: weekly 50 @-; agy: rolling 0 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-c high agy'],
    ['reset exactly at local midnight', 'claude: weekly 50 @2026-09-15T00:00:00.000Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-c high agy'],
    ['reset 1 ms before local midnight', 'claude: weekly 50 @2026-09-14T23:59:59.999Z; agy: rolling 40 @-, weekly 40 @2026-09-20T00:00:00.000Z', 'model-a max claude'],
    ['other windows neither bind nor evaporate', 'claude: rolling 10 @-, weekly 10 @2026-09-20T00:00:00.000Z, other 99 @2026-09-14T14:00:00.000Z; agy: rolling 20 @-, weekly 20 @2026-09-20T00:00:00.000Z', 'model-a high claude'],
    ['ok with zero windows is excluded', 'claude: no windows; cursor: weekly 60 @2026-09-20T00:00:00.000Z', 'model-f cursor'],
    ['only ok with zero windows', 'claude: no windows', 'none'],
    ['only other windows bind at 100', 'claude-work: other 99 @-; agy: rolling 1 @-', 'model-a high claude-work'],
    ['unavailable and error are excluded', 'claude: unavailable; claude-work: error; kimi: weekly 90 @2026-09-20T00:00:00.000Z', 'model-d max kimi'],
    ['codex routes, and its evaporating weekly picks its max line', 'codex: weekly 50 @2026-09-14T20:00:00.000Z; agy: rolling 40 @-', 'model-i xhigh codex'],
    ['codex as the only ok provider', 'codex: weekly 10 @2026-09-20T00:00:00.000Z', 'model-i high codex'],
    ['codex-animus as the only ok provider', 'codex-animus: weekly 10 @2026-09-20T00:00:00.000Z', 'model-i high codex-animus'],
    ['an equal codex tie goes to codex', 'codex-animus: weekly 10 @2026-09-20T00:00:00.000Z; codex: weekly 10 @2026-09-20T00:00:00.000Z', 'model-i high codex'],
    ['kilo as the only ok provider', 'kilo: no windows', 'none']
  ])('%s', (_case, candidates, line) => {
    expect(routeOf(candidates)).toBe(line);
  });

  it.each([
    ['claude', 'model-a high', 'model-a max'],
    ['claude-work', 'model-a high', 'model-a max'],
    ['claude-animus', 'model-a high', 'model-a max'],
    ['agy', 'model-c high', 'model-c max'],
    ['kimi', 'model-d max', 'model-d max'],
    ['grok', 'model-e xhigh', 'model-e xhigh'],
    ['cursor', 'model-f', 'model-f'],
    ['junie', 'model-g high', 'model-g high'],
    ['hermes', 'vendor/model-h xhigh', 'vendor/model-h xhigh']
  ])('routes %s alone to its standard line, and to its max line when its weekly evaporates', (id, standard, max) => {
    expect(routeOf(`${id}: weekly 50 @2026-09-20T00:00:00.000Z`)).toBe(`${standard} ${id}`);
    expect(routeOf(`${id}: weekly 50 @2026-09-14T20:00:00.000Z`)).toBe(`${max} ${id}`);
  });

  const LIVE_NOW = '2026-09-14T12:39:00.000Z';

  function liveCase(session: string): string {
    return [
      'claude: rolling 2 @-, weekly 13 @2026-09-19T22:39:00.000Z, weekly 2 @2026-09-19T22:39:00.000Z',
      `claude-work: rolling ${session} @2026-09-14T15:50:00.000Z, weekly 72 @2026-09-14T18:00:00.000Z, weekly 52 @2026-09-14T17:59:00.000Z`,
      'agy: weekly 17 @2026-09-19T18:39:00.000Z, rolling 0 @-',
      'kimi: weekly 95 @2026-09-17T13:39:00.000Z, rolling 0 @-',
      'grok: weekly 9 @2026-09-19T22:39:00.000Z',
      'cursor: weekly 36 @2026-09-29T17:39:00.000Z, weekly 36 @2026-09-29T17:39:00.000Z, weekly 33 @2026-09-29T17:39:00.000Z'
    ].join('; ');
  }

  it.each([
    ['100', 'model-e xhigh grok'],
    ['90', 'model-e xhigh grok'],
    ['89.9', 'model-a max claude-work'],
    ['89', 'model-a max claude-work']
  ])('routes the live case with claude-work session at %s', (session, line) => {
    expect(routeLine(LINES, liveCase(session).split('; ').map(usageOf), LIVE_NOW, MIDNIGHT, [])).toBe(line);
  });

  it('routes cursor on its auto pool, ignoring a spent api pool', () => {
    const labelled = (text: string): ProviderUsage => ({
      id: 'cursor', displayName: 'cursor', fetchedAt: NOW, status: 'ok',
      windows: text.split(', ').map((each) => {
        const [label, used] = each.split(' ');
        return { label, kind: 'weekly', usedPct: Number(used), resetsAt: '2026-09-14T15:00:00.000Z' };
      })
    });
    const agy = usageOf('agy: rolling 0 @-, weekly 50 @2026-09-20T00:00:00.000Z');
    expect(routeLine(LINES, [labelled('total 59, auto 56, api 100'), agy], NOW, MIDNIGHT, [])).toBe('model-f cursor');
    expect(routeLine(LINES, [labelled('api 50'), agy], NOW, MIDNIGHT, [])).toBe('model-c high agy');
    expect(routeLine(LINES, [labelled('auto 50, api 10')], NOW, MIDNIGHT, [])).toBe('model-f cursor');
  });

  it('inclusive trip at exactly 90 skips the rolling account', () => {
    expect(routeOf('claude: rolling 90 @-; grok: weekly 95 @2026-09-20T00:00:00.000Z')).toBe('model-e xhigh grok');
    expect(routeOf('claude: rolling 89.999 @-; grok: weekly 95 @2026-09-20T00:00:00.000Z')).toBe('model-a high claude');
  });

  it.each([
    ['a tripped account loses rule 2', 'claude: rolling 90 @-; grok: weekly 95 @2026-09-20T00:00:00.000Z', [], 'model-e xhigh grok'],
    ['just under the trip is not tripped', 'claude: rolling 89.9 @-; agy: rolling 89.95 @-', [], 'model-a high claude'],
    ['an untripped evaporator still wins', 'claude: rolling 89.9 @-, weekly 95 @2026-09-14T20:00:00.000Z; agy: rolling 0 @-', [], 'model-a max claude'],
    ['a tripped evaporator is ignored', 'claude: rolling 90 @-, weekly 95 @2026-09-14T20:00:00.000Z; agy: rolling 80 @-', [], 'model-c high agy'],
    ['an other window never trips', 'agy: other 99 @-, weekly 50 @2026-09-20T00:00:00.000Z', [], 'model-c high agy'],
    ['ineligible and tripped leave nothing', 'claude: rolling 95 @-; claude-work: rolling 0 @-', ['claude-work'], 'none'],
    ['tripped kimi and codex and unroutable kilo leave nothing', 'kimi: rolling 90 @-; codex: rolling 95 @-; kilo: no windows', [], 'none']
  ])('trip: %s', (_case, candidates, ineligible, line) => {
    expect(routeOf(candidates, ineligible)).toBe(line);
  });

  it.each([
    ['kimi 10/10@72 beats grok 50', 'kimi: rolling 10 @-, weekly 10 @2026-09-17T11:00:00.000Z; grok: weekly 50 @2026-09-17T11:00:00.000Z', 'model-d max kimi'],
    ['kimi 90/10@72 trips to grok', 'kimi: rolling 90 @-, weekly 10 @2026-09-17T11:00:00.000Z; grok: weekly 50 @2026-09-17T11:00:00.000Z', 'model-e xhigh grok'],
    ['kimi 95/0@72 trips to grok 97', 'kimi: rolling 95 @-, weekly 0 @2026-09-17T11:00:00.000Z; grok: weekly 97 @2026-09-17T11:00:00.000Z', 'model-e xhigh grok'],
    ['kimi 0/95@2 evaporates past agy and does not trip', 'kimi: rolling 0 @-, weekly 95 @2026-09-14T13:00:00.000Z; agy: rolling 0 @-, weekly 0 @2026-09-17T11:00:00.000Z', 'model-d max kimi'],
    ['kimi 0/0@72 alone', 'kimi: rolling 0 @-, weekly 0 @2026-09-17T11:00:00.000Z', 'model-d max kimi']
  ])('018: %s', (_case, candidates, line) => {
    expect(routeOf(candidates)).toBe(line);
  });

  it.each([
    ['junie alone at 30%', 'junie: weekly 30 @-', [], 'model-g high junie'],
    ['junie alone at 100%', 'junie: weekly 100 @-', [], 'none'],
    ['junie with more left than grok', 'grok: weekly 50 @2026-09-17T11:00:00.000Z; junie: weekly 30 @-', [], 'model-g high junie'],
    ['a tie with grok goes to grok', 'junie: weekly 0 @-; grok: weekly 0 @2026-09-17T11:00:00.000Z', [], 'model-e xhigh grok'],
    ['a tie with cursor goes to cursor', 'junie: weekly 0 @-; cursor: weekly 0 @2026-09-17T11:00:00.000Z', [], 'model-f cursor'],
    ['an evaporating claude beats an untouched junie', 'claude: rolling 0 @-, weekly 86 @2026-09-14T13:00:00.000Z; junie: weekly 0 @-', [], 'model-a max claude'],
    ['junie without a reference is not routed', 'grok: weekly 50 @2026-09-17T11:00:00.000Z; junie: no windows', [], 'model-e xhigh grok'],
    ['junie without a reference alone', 'junie: no windows', [], 'none'],
    ['an ineligible junie', 'junie: weekly 0 @-', ['junie'], 'none'],
    ['an unavailable junie', 'junie: unavailable', [], 'none']
  ])('junie: %s', (_case, candidates, ineligible, line) => {
    expect(routeOf(candidates, ineligible)).toBe(line);
  });

  it.each([
    ['hermes alone at 75%', 'hermes: weekly 75 @2026-09-20T00:00:00.000Z', [], 'vendor/model-h xhigh hermes'],
    ['hermes alone at 0%', 'hermes: weekly 0 @2026-09-20T00:00:00.000Z', [], 'vendor/model-h xhigh hermes'],
    ['hermes alone at 100%', 'hermes: weekly 100 @2026-09-20T00:00:00.000Z', [], 'none'],
    ['grok at 50 beats hermes at 75', 'grok: weekly 50 @2026-09-17T11:00:00.000Z; hermes: weekly 75 @2026-09-20T00:00:00.000Z', [], 'model-e xhigh grok'],
    ['a tie with grok goes to grok', 'grok: weekly 0 @2026-09-17T11:00:00.000Z; hermes: weekly 0 @2026-09-20T00:00:00.000Z', [], 'model-e xhigh grok'],
    ['a tie with junie goes to junie', 'junie: weekly 0 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', [], 'model-g high junie'],
    ['an ineligible hermes', 'hermes: weekly 75 @2026-09-20T00:00:00.000Z', ['hermes'], 'none'],
    ['an unavailable hermes', 'hermes: unavailable', [], 'none']
  ])('hermes: %s', (_case, candidates, ineligible, line) => {
    expect(routeOf(candidates, ineligible)).toBe(line);
  });

  it.each<[string, string[], string]>([
    ['junie: weekly 30 @-', [], 'model-e xhigh grok'],
    ['junie: weekly 0 @-', [], 'model-g high junie'],
    ['junie: no windows', [], 'model-e xhigh grok'],
    ['junie: weekly 0 @-', ['junie'], 'model-e xhigh grok']
  ])('routes the 014 live case with %s, ineligible %j', (junie, ineligible, line) => {
    const usages = `${liveCase('100')}; ${junie}`;
    expect(routeLine(LINES, usages.split('; ').map(usageOf), LIVE_NOW, MIDNIGHT, ineligible)).toBe(line);
  });

  it.each<[string, string[], string]>([
    ['junie: weekly 30 @-; hermes: weekly 75 @2026-09-20T00:00:00.000Z', [], 'model-e xhigh grok'],
    ['junie: weekly 30 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', [], 'vendor/model-h xhigh hermes'],
    ['junie: weekly 0 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', [], 'model-g high junie'],
    ['junie: weekly 30 @-; hermes: weekly 60 @2026-09-14T13:39:00.000Z', [], 'vendor/model-h xhigh hermes'],
    ['junie: weekly 30 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', ['hermes'], 'model-e xhigh grok']
  ])('routes the 014 live case with junie and hermes as %s, ineligible %j', (extra, ineligible, line) => {
    const usages = `${liveCase('100')}; ${extra}`;
    expect(routeLine(LINES, usages.split('; ').map(usageOf), LIVE_NOW, MIDNIGHT, ineligible)).toBe(line);
  });

  const IN_2H = '2026-09-14T13:00:00.000Z';
  const IN_72H = '2026-09-17T11:00:00.000Z';

  it.each([
    ['claude evaporates', `claude: rolling 0 @-, weekly 86 @${IN_2H}; agy: rolling 0 @-, weekly 0 @${IN_72H}`, 'model-a max claude'],
    ['claude headroom', `claude: rolling 0 @-, weekly 3 @${IN_2H}; agy: rolling 10 @-, weekly 10 @${IN_72H}`, 'model-a high claude'],
    ['claude-work headroom', `claude: rolling 20 @-, weekly 30 @${IN_72H}; claude-work: rolling 10 @-, weekly 5 @${IN_72H}; agy: rolling 15 @-, weekly 20 @${IN_72H}`, 'model-b high claude-work'],
    ['claude-animus headroom', `claude: rolling 20 @-, weekly 30 @${IN_72H}; claude-work: rolling 30 @-, weekly 30 @${IN_72H}; claude-animus: rolling 10 @-, weekly 5 @${IN_72H}`, 'model-b high claude-animus'],
    ['claude-animus session at 90% trips', `claude-animus: rolling 90 @-, weekly 0 @${IN_72H}; agy: rolling 50 @-, weekly 50 @${IN_72H}`, 'model-c high agy'],
    ['claude-work weekly at 95% does not trip', 'claude-work: weekly 95 @2026-09-20T00:00:00.000Z', 'model-b high claude-work'],
    ['agy evaporates, tie', `agy: rolling 0 @-, weekly 90 @${IN_2H}; kimi: rolling 0 @-, weekly 90 @${IN_2H}`, 'model-c max agy'],
    ['one-word kimi line', `kimi: rolling 10 @-, weekly 10 @${IN_72H}; grok: weekly 50 @${IN_72H}`, 'model-d kimi'],
    ['grok', `grok: weekly 50 @${IN_72H}`, 'model-e xhigh grok'],
    ['cursor', `cursor: weekly 40 @${IN_72H}`, 'model-f cursor'],
    ['junie tie-breaker', 'junie: weekly 0 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', 'model-g high junie'],
    ['hermes', 'hermes: weekly 75 @2026-09-20T00:00:00.000Z', 'vendor/model-h xhigh hermes'],
    ['nothing routable', 'claude: unavailable', 'none']
  ])('prints the line F holds for the provider and rule that win: %s', (_case, candidates, line) => {
    expect(routeOf(candidates, [], F)).toBe(line);
  });

  it('prints F\'s grok line for the 014 live case with junie and hermes', () => {
    expect(routeLine(F, `${liveCase('100')}; junie: weekly 30 @-; hermes: weekly 75 @2026-09-20T00:00:00.000Z`.split('; ').map(usageOf), LIVE_NOW, MIDNIGHT, [])).toBe('model-e xhigh grok');
  });

  it.each([
    [`agy: rolling 0 @-, weekly 90 @${IN_2H}; kimi: rolling 0 @-, weekly 90 @${IN_2H}`, 'model-c max agy'],
    ['junie: weekly 0 @-; hermes: weekly 0 @2026-09-20T00:00:00.000Z', 'model-g high junie'],
    ['hermes: weekly 0 @2026-09-20T00:00:00.000Z; junie: weekly 0 @-', 'model-g high junie']
  ])('breaks ties in dashboard order whatever the key order of the file: %s', (candidates, line) => {
    expect(routeOf(candidates, [], R)).toBe(line);
  });

  it('breaks ties in dashboard order whatever order the usages come in', () => {
    expect(routeOf('kimi: rolling 20 @-; agy: rolling 20 @-')).toBe('model-c high agy');
    expect(routeOf('kimi: weekly 10 @2026-09-14T20:00:00.000Z; agy: weekly 10 @2026-09-14T20:00:00.000Z')).toBe('model-c max agy');
  });

  it('route prints the moved model lines', () => {
    expect(routeOf('kimi: weekly 10 @2026-09-17T11:00:00.000Z; grok: weekly 50 @2026-09-17T11:00:00.000Z')).toBe('model-d max kimi');
    expect(routeOf('grok: weekly 50 @2026-09-17T11:00:00.000Z')).toBe('model-e xhigh grok');
    expect(routeOf('hermes: weekly 75 @2026-09-20T00:00:00.000Z')).toBe('vendor/model-h xhigh hermes');
    expect(routeOf('junie: weekly 30 @-')).toBe('model-g high junie');
  });

  it('Affected earlier rows keep working with the new strings', () => {
    expect(routeLine(LINES, `${liveCase('100')}; junie: weekly 30 @-; hermes: weekly 75 @2026-09-20T00:00:00.000Z`.split('; ').map(usageOf), LIVE_NOW, MIDNIGHT, [])).toBe('model-e xhigh grok');
    expect(routeOf('hermes: weekly 60 @2026-09-14T13:39:00.000Z')).toBe('vendor/model-h xhigh hermes');
    expect(routeOf('kimi: rolling 90 @-, weekly 10 @2026-09-17T11:00:00.000Z; grok: weekly 50 @2026-09-17T11:00:00.000Z')).toBe('model-e xhigh grok');
    expect(routeOf('kimi: rolling 0 @-, weekly 95 @2026-09-14T13:00:00.000Z; agy: rolling 0 @-, weekly 0 @2026-09-17T11:00:00.000Z')).toBe('model-d max kimi');
  });
});

describe('highRouteLine', () => {
  const NOW = '2026-09-14T11:00:00.000Z';

  function windowOf(text: string): UsageWindow {
    const [body, resetting] = text.split(' resetting ');
    const words = body.split(' ');
    const window: UsageWindow = { label: words.slice(0, -2).join(' '), kind: kindOf(String(words.at(-2))), usedPct: Number(words.at(-1)) };
    return resetting === undefined ? window : { ...window, resetsAt: '2026-09-14T12:00:00.000Z' };
  }

  function usageOf(entry: string): ProviderUsage {
    const [id, body] = entry.split(': ');
    const identity = { id, displayName: id, fetchedAt: NOW };
    if (body === 'unavailable' || body === 'error') return { ...identity, windows: [], status: body, reason: body };
    return { ...identity, windows: body.endsWith('no windows') ? [] : body.split(', ').map(windowOf), status: 'ok' };
  }

  function highOf(candidates: string, ineligible: string[] = [], lines = LINES): string {
    return highRouteLine(lines, candidates.split('; ').map(usageOf), NOW, ineligible);
  }

  it('offers rank 3 cursor at 89.5 used and skips it at 90', () => {
    const claude = 'claude: session rolling 95, weekly weekly 10, Fable weekly 10';
    expect(highOf(`${claude}; cursor: total weekly 89.5`, [], F)).toBe('model-h2 cursor');
    expect(highOf(`${claude}; cursor: total weekly 90`, [], F)).not.toBe('model-h2 cursor');
  });

  it('matches Fable case-insensitively and keeps Fable off the opus gate', () => {
    expect(highOf('claude: session rolling 10, weekly weekly 50, weekly Fable weekly 100')).toBe('model-a max claude');
    expect(highOf('claude: session rolling 10, weekly FABLE weekly 90; cursor: total weekly 10')).toBe('model-f cursor');
  });

  it.each([
    ['1', 'claude: session rolling 3, weekly weekly 86, Fable weekly 10', 'model-h1 max claude'],
    ['2', 'claude: session rolling 95, weekly weekly 10, Fable weekly 10; cursor: total weekly 60', 'model-h2 cursor'],
    ['3', 'claude: session rolling 10, weekly weekly 10, Fable weekly 95', 'model-h3 max claude'],
    ['4', 'claude: session rolling 95, weekly weekly 10, Fable weekly 10; cursor: total weekly 95; grok: credits weekly 60', 'model-h4 xhigh grok'],
    ['5', 'agy: session rolling 10, weekly weekly 10', 'model-h5 high agy'],
    ['-', 'claude: unavailable', 'none']
  ])('prints the line F holds for rank %s', (_rank, candidates, line) => {
    expect(highOf(candidates, [], F)).toBe(line);
  });

  it.each([
    ['claude: session rolling 3, weekly weekly 86, Fable weekly 10; agy: session rolling 10, weekly weekly 10', 'model-h1 max claude'],
    ['claude: session rolling 10, weekly weekly 10, Fable weekly 95; grok: credits weekly 60', 'model-h3 max claude']
  ])('walks the chain in code order whatever the key order of the file: %s', (candidates, line) => {
    expect(highOf(candidates, [], R)).toBe(line);
  });

  it('skips an account at its limit on every rank, whichever window reached it', () => {
    const others = 'claude: session rolling 50, weekly weekly 50, weekly Fable weekly 50';
    expect(highOf(`claude-animus: session rolling 10, weekly weekly 74, weekly Fable weekly 0; ${others}`, [], CAPPED)).toBe('model-h1 max claude-animus');
    expect(highOf(`claude-animus: session rolling 10, weekly weekly 75, weekly Fable weekly 0; ${others}`, [], CAPPED)).toBe('model-h1 max claude');
    expect(highOf('claude-animus: session rolling 10, weekly weekly 10, weekly Fable weekly 80; cursor: total weekly 50', [], CAPPED)).toBe('model-f cursor');
    expect(highOf('claude-animus: session rolling 10, weekly weekly 10, weekly Fable weekly 80; cursor: total weekly 50')).toBe('model-h1 max claude-animus');
  });

  it('lists only chain accounts at their limit, with when they come back', () => {
    const usages = 'claude-animus: session rolling 80 resetting soon, weekly weekly 10; kimi: 5h rolling 99'.split('; ').map(usageOf);
    expect(highDecision(withAccountLimits(LINES.accounts, { 'claude-animus': 75, kimi: 50 }), usages, NOW, []).limited).toEqual([{ id: 'claude-animus', label: 'session', usedPct: 80, limit: 75, backAt: '2026-09-14T12:00:00.000Z' }]);
  });

  it('skips a blocked account on every rank, and lists only blocked chain accounts that are not ineligible', () => {
    const until = '2026-09-14T17:00:00.000Z';
    const usages = 'claude-work: session rolling 0, weekly weekly 0, weekly Fable weekly 0; cursor: total weekly 50'.split('; ').map(usageOf);
    expect(highRouteLine(LINES, usages, NOW, [])).toBe('model-h1 max claude-work');
    expect(highRouteLine(LINES, usages, NOW, [], [{ id: 'claude-work', until }])).toBe('model-f cursor');
    const blocks = [{ id: 'kimi', until }, { id: 'claude-work', until }, { id: 'agy', until }];
    const decision = highDecision(LINES.accounts, usages, NOW, ['agy'], blocks);
    expect(decision.blocked).toEqual([{ id: 'claude-work', until }]);
    expect(decision.skipped).toEqual([{ rank: 1, name: 'fable', usedPct: undefined }, { rank: 2, name: 'codex', usedPct: undefined }]);
  });

  it('pins the chain entry by entry', () => {
    expect(HIGH_CHAIN).toEqual([
      { rank: 1, name: 'fable', driver: 'claude', matcher: 'fable' },
      { rank: 2, name: 'codex', driver: 'codex' },
      { rank: 3, name: 'cursor', driver: 'cursor' },
      { rank: 4, name: 'opus', driver: 'claude' },
      { rank: 5, name: 'grok', driver: 'grok' },
      { rank: 6, name: 'agy', driver: 'agy' }
    ]);
  });

  it('inclusive trip at exactly 90 skips the gated account', () => {
    expect(highOf('claude: session rolling 90, weekly Fable weekly 10; cursor: total weekly 10')).toBe('model-f cursor');
    expect(highOf('claude: session rolling 89.999, weekly Fable weekly 10; cursor: total weekly 10')).toBe('model-h1 max claude');
  });

  it.each([
    ['89.9 does not trip', 'claude: session rolling 10, weekly Fable weekly 89.9', [], 'model-h1 max claude'],
    ['90 trips, matched in any case', 'claude: session rolling 10, weekly FABLE weekly 90; cursor: total weekly 10', [], 'model-f cursor'],
    ['opus ignores the Fable window', 'claude: session rolling 10, weekly weekly 50, weekly Fable weekly 100', [], 'model-a max claude'],
    ['an other window gates an (all) entry', 'agy: Gemini Models · Daily Limit other 90, Gemini Models · Weekly Limit weekly 10', [], 'none'],
    ['ok with no windows is skipped', 'cursor: ok with no windows; grok: credits weekly 50', [], 'model-e xhigh grok'],
    ['error and unavailable are skipped', 'claude: error; claude-work: unavailable; grok: credits weekly 89', [], 'model-e xhigh grok'],
    ['an ineligible account is skipped', 'claude-work: session rolling 0, weekly Fable weekly 0; cursor: total weekly 0', ['claude-work'], 'model-f cursor'],
    ['kimi and kilo are never in the chain', 'kimi: 5h rolling 0; kilo: no windows', [], 'none'],
    ['codex is rank 2, gated on every window', 'codex: 5h rolling 10, weekly weekly 50; cursor: total weekly 10', [], 'model-i xhigh codex'],
    ['codex trips at 90 on its 5h and cursor takes rank 3', 'codex: 5h rolling 90, weekly weekly 10; cursor: total weekly 10', [], 'model-f cursor'],
    ['codex-animus is rank 2 too', 'codex-animus: 5h rolling 10', [], 'model-i xhigh codex-animus'],
    ['codex-animus takes rank 2 when codex is tripped', 'codex: 5h rolling 95; codex-animus: 5h rolling 10; cursor: total weekly 10', [], 'model-i xhigh codex-animus'],
    ['a less used codex-animus takes rank 2', 'codex: 5h rolling 60; codex-animus: 5h rolling 20', [], 'model-i xhigh codex-animus'],
    ['equal use at rank 2 goes to codex', 'codex: 5h rolling 20; codex-animus: 5h rolling 20', [], 'model-i xhigh codex'],
    ['resetsAt is ignored', 'grok: credits weekly 50 resetting 1 h from now; cursor: total weekly 60', [], 'model-f cursor'],
    ['a missing Fable window counts as 0', 'claude: session rolling 10, weekly weekly 50', [], 'model-h1 max claude'],
    ['all-models does not gate fable', 'claude: session rolling 10, weekly weekly 95, weekly Fable weekly 10', [], 'model-h1 max claude'],
    ['session gates fable', 'claude: session rolling 90, weekly weekly 10, weekly Fable weekly 10; cursor: total weekly 10', [], 'model-f cursor'],
    ['higher left on gating windows wins', 'claude: session rolling 85, weekly weekly 10, weekly Fable weekly 40; claude-work: session rolling 10, weekly weekly 10, weekly Fable weekly 70', [], 'model-h1 max claude-work'],
    ['fable goes to the animus account with the most left', 'claude: session rolling 85, weekly weekly 10, weekly Fable weekly 40; claude-work: session rolling 10, weekly weekly 10, weekly Fable weekly 70; claude-animus: session rolling 0, weekly weekly 0, weekly Fable weekly 5', [], 'model-h1 max claude-animus'],
    ['equal left goes to personal', 'claude-work: session rolling 20, weekly weekly 60, weekly Fable weekly 0; claude: session rolling 20, weekly weekly 10, weekly Fable weekly 20', [], 'model-h1 max claude'],
    ['opus: higher left wins', 'claude: session rolling 10, weekly weekly 70, weekly Fable weekly 95; claude-work: session rolling 10, weekly weekly 40, weekly Fable weekly 90; cursor: total weekly 90', [], 'model-a max claude-work'],
    ['an (all) entry of a provider with no matcher is gated on a Fable-named window', 'claude: session rolling 95; cursor: total weekly 10, Fable weekly 95; grok: credits weekly 50', [], 'model-e xhigh grok'],
    ['the 014 live case keeps Fable on the untripped personal account', 'claude: session rolling 2, weekly weekly 13, weekly Fable weekly 2; claude-work: session rolling 100, weekly weekly 72, weekly Fable weekly 52; agy: Weekly Limit weekly 17, Five Hour Limit rolling 0; kimi: weekly weekly 95, 5h rolling 0; grok: credits weekly 9; cursor: total weekly 36, auto weekly 36, api weekly 33', [], 'model-h1 max claude'],
    ['junie is never in the chain', 'junie: credits weekly 0', [], 'none'],
    ['junie leaves the 014 live case on Fable', 'claude: session rolling 2, weekly weekly 13, weekly Fable weekly 2; claude-work: session rolling 100, weekly weekly 72, weekly Fable weekly 52; grok: credits weekly 9; junie: credits weekly 0', [], 'model-h1 max claude'],
    ['hermes is never in the chain', 'hermes: credits weekly 0', [], 'none'],
    ['hermes leaves the 014 live case on Fable', 'claude: session rolling 2, weekly weekly 13, weekly Fable weekly 2; claude-work: session rolling 100, weekly weekly 72, weekly Fable weekly 52; grok: credits weekly 9; hermes: credits weekly 0', [], 'model-h1 max claude'],
    ['agy is the last entry', 'grok: credits weekly 90; agy: Claude+GPT · 5h rolling 10, Gemini · weekly weekly 20', [], 'model-c high agy']
  ])('%s', (_case, candidates, ineligible, line) => {
    expect(highOf(candidates, ineligible)).toBe(line);
  });
});

describe('eligibility state', () => {
  function fileWith(text: string | undefined, saves: boolean[] = []) {
    const reads: string[] = [];
    const writes: [string, string][] = [];
    const file: StateFile = {
      read: (path) => {
        reads.push(path);
        if (text === undefined) throw new Error(`ENOENT: ${path}`);
        return text;
      },
      replace: (path, bytes) => {
        writes.push([path, bytes]);
        const saved = saves.shift() ?? true;
        if (saved) text = bytes;
        return saved;
      }
    };
    return { file, reads, writes, set: (next: string) => { text = next; }, saved: () => writes.map(([, bytes]) => JSON.parse(bytes)) };
  }

  it.each<[string, Record<string, string | undefined>, string]>([
    ['DANDELION_STATE_FILE wins', { DANDELION_STATE_FILE: '/s/e.json', XDG_STATE_HOME: '/xdg' }, '/s/e.json'],
    ['XDG_STATE_HOME when the file is unset', { XDG_STATE_HOME: '/xdg' }, '/xdg/dandelion/eligibility.json'],
    ['XDG_STATE_HOME when the file is empty', { DANDELION_STATE_FILE: '', XDG_STATE_HOME: '/xdg' }, '/xdg/dandelion/eligibility.json'],
    ['home when both are unset', {}, '/home/u/.local/state/dandelion/eligibility.json'],
    ['home when XDG_STATE_HOME is empty', { XDG_STATE_HOME: '' }, '/home/u/.local/state/dandelion/eligibility.json']
  ])('resolves the state path: %s', (_case, env, path) => {
    const state = fileWith(undefined);
    openEligibility(env, '/home/u', state.file).toggle('claude');
    expect(state.reads.filter((read) => !read.endsWith('/blocked.json'))).toEqual([path, path]);
    expect(state.writes.map(([written]) => written)).toEqual([path]);
  });

  it.each<[string, string | undefined, string[]]>([
    ['a missing file', undefined, []],
    ['bytes that are not JSON', '{not json', []],
    ['JSON null', 'null', []],
    ['a JSON array', '[false]', []],
    ['a JSON number', '5', []],
    ['a JSON string', '"x"', []],
    ['only exactly false', '{"claude": false, "agy": "no", "kimi": true, "grok": 0, "cursor": null}', ['claude']],
    ['a constructor key', '{"constructor": false}', ['constructor']]
  ])('reads %s as ineligible %j', (_case, text, ids) => {
    expect(openEligibility({}, '/home/u', fileWith(text).file).ineligible()).toEqual(ids);
  });

  it('flips false to true and anything else to false, keeping unknown keys', () => {
    const state = fileWith('{"nope": 1, "agy": false, "kimi": "x"}');
    const eligibility = openEligibility({}, '/home/u', state.file);
    expect([eligibility.toggle('claude'), eligibility.toggle('kimi')]).toEqual([true, true]);
    expect(state.saved().at(-1)).toEqual({ nope: 1, agy: false, kimi: false, claude: false });
    eligibility.toggle('agy');
    expect(state.saved().at(-1)).toEqual({ nope: 1, agy: true, kimi: false, claude: false });
    expect(eligibility.ineligible()).toEqual(['kimi', 'claude']);
    expect(state.reads.filter((read) => read.endsWith('/eligibility.json'))).toHaveLength(4);
  });

  it('keeps the state when a write fails, so the next write flips the old state once', () => {
    const state = fileWith('{"agy": false}', [false]);
    const eligibility = openEligibility({}, '/home/u', state.file);
    expect(eligibility.toggle('claude')).toBe(false);
    expect(eligibility.ineligible()).toEqual(['agy']);
    expect(eligibility.toggle('claude')).toBe(true);
    expect(state.saved()).toEqual([{ agy: false, claude: false }, { agy: false, claude: false }]);
    expect(eligibility.ineligible()).toEqual(['agy', 'claude']);
  });

  it('keeps another dashboard\'s change when toggling', () => {
    const state = fileWith(undefined);
    const first = openEligibility({}, '/home/u', state.file);
    const second = openEligibility({}, '/home/u', state.file);
    first.toggle('grok');
    second.toggle('kilo');
    expect(state.saved().at(-1)).toEqual({ grok: false, kilo: false });
    expect(second.ineligible()).toEqual(['grok', 'kilo']);
  });

  it('treats a file that went corrupt before the toggle as empty', () => {
    const state = fileWith('{"agy": false}');
    const eligibility = openEligibility({}, '/home/u', state.file);
    state.set('{oops');
    eligibility.toggle('claude');
    expect(eligibility.ineligible()).toEqual(['claude']);
  });

  it('serializes as two-space JSON with a trailing newline', () => {
    const state = fileWith(undefined);
    openEligibility({}, '/home/u', state.file).toggle('claude');
    expect(state.writes).toEqual([['/home/u/.local/state/dandelion/eligibility.json', '{\n  "claude": false\n}\n']]);
  });
});

describe('limit blocks', () => {
  const NOW = '2026-11-17T14:05:00.000Z';
  const FIVE = '2026-11-17T17:00:00.000Z';
  const BLOCKED = '/home/u/.local/state/dandelion/blocked.json';

  function filesWith(texts: Record<string, string>, saves: boolean[] = []) {
    const writes: [string, string][] = [];
    const file: StateFile = {
      read: (path) => {
        if (!Object.hasOwn(texts, path)) throw new Error(`ENOENT: ${path}`);
        return texts[path];
      },
      replace: (path, bytes) => {
        writes.push([path, bytes]);
        const saved = saves.shift() ?? true;
        if (saved) texts[path] = bytes;
        return saved;
      }
    };
    return { file, writes, texts, saved: () => JSON.parse(texts[BLOCKED]) };
  }

  it.each<[string, Record<string, string>, string]>([
    ['beside DANDELION_STATE_FILE', { DANDELION_STATE_FILE: '/s/e.json', XDG_STATE_HOME: '/xdg' }, '/s/blocked.json'],
    ['beside a bare DANDELION_STATE_FILE', { DANDELION_STATE_FILE: 'e.json' }, './blocked.json'],
    ['beside the XDG state file', { XDG_STATE_HOME: '/xdg' }, '/xdg/dandelion/blocked.json'],
    ['beside the home state file', {}, BLOCKED]
  ])('keeps blocks in blocked.json %s, as two-space JSON with a trailing newline', (_case, env, path) => {
    const files = filesWith({});
    const eligibility = openEligibility(env, '/home/u', files.file);
    expect(eligibility.block('claude-work', FIVE, NOW)).toBe(true);
    expect(files.writes).toEqual([[path, `{\n  "claude-work": "${FIVE}"\n}\n`]]);
    expect(openEligibility(env, '/home/u', files.file).blocked(NOW)).toEqual([{ id: 'claude-work', until: FIVE }]);
  });

  it.each<[string, string | undefined, Block[]]>([
    ['a missing file', undefined, []],
    ['bytes that are not JSON', '{oops', []],
    ['a JSON array', '["claude"]', []],
    ['JSON null', 'null', []],
    [
      'only times still ahead',
      `{"claude": "${FIVE}", "codex": "soon", "agy": 5, "kimi": null, "grok": "${NOW}", "cursor": "2026-11-17T14:00:00.000Z", "claude-animus": "2026-11-18T09:00:00+01:00"}`,
      [{ id: 'claude', until: FIVE }, { id: 'claude-animus', until: '2026-11-18T08:00:00.000Z' }]
    ]
  ])('reads %s as the blocks %j', (_case, text, blocks) => {
    const files = filesWith(text === undefined ? {} : { [BLOCKED]: text });
    expect(openEligibility({}, '/home/u', files.file).blocked(NOW)).toEqual(blocks);
  });

  it('lets a block lapse at its time without a write', () => {
    const eligibility = openEligibility({}, '/home/u', filesWith({ [BLOCKED]: `{"claude": "${FIVE}"}` }).file);
    expect(eligibility.blocked('2026-11-17T16:59:59.999Z')).toEqual([{ id: 'claude', until: FIVE }]);
    expect(eligibility.blocked(FIVE)).toEqual([]);
  });

  it('merges what another process wrote, drops expired blocks and keeps the later time', () => {
    const files = filesWith({ [BLOCKED]: `{"claude": "2026-11-17T18:20:00.000Z", "claude-animus": "2026-11-17T13:00:00.000Z"}` });
    const eligibility = openEligibility({}, '/home/u', files.file);
    files.texts[BLOCKED] = `{"claude": "2026-11-17T18:20:00.000Z", "claude-animus": "2026-11-17T13:00:00.000Z", "codex": "${FIVE}"}`;
    expect(eligibility.block('claude-work', FIVE, NOW)).toBe(true);
    expect(files.saved()).toEqual({ claude: '2026-11-17T18:20:00.000Z', codex: FIVE, 'claude-work': FIVE });
    eligibility.block('claude', '2026-11-17T16:00:00.000Z', NOW);
    expect(files.saved().claude).toBe('2026-11-17T18:20:00.000Z');
    eligibility.block('claude', '2026-11-17T19:00:00.000Z', NOW);
    expect(files.saved().claude).toBe('2026-11-17T19:00:00.000Z');
    expect(eligibility.blocked(NOW).map(({ id }) => id)).toEqual(['claude', 'codex', 'claude-work']);
  });

  it('keeps what it held when a write fails, and reload picks up the file', () => {
    const files = filesWith({ [BLOCKED]: `{"claude": "${FIVE}"}` }, [false]);
    const eligibility = openEligibility({}, '/home/u', files.file);
    expect(eligibility.block('claude-work', FIVE, NOW)).toBe(false);
    expect(eligibility.blocked(NOW)).toEqual([{ id: 'claude', until: FIVE }]);
    files.texts[BLOCKED] = `{"codex": "${FIVE}"}`;
    expect(eligibility.blocked(NOW)).toEqual([{ id: 'claude', until: FIVE }]);
    eligibility.reload();
    expect(eligibility.blocked(NOW)).toEqual([{ id: 'codex', until: FIVE }]);
  });

  it('leaves routing toggles alone', () => {
    const files = filesWith({ '/home/u/.local/state/dandelion/eligibility.json': '{"agy": false}' });
    const eligibility = openEligibility({}, '/home/u', files.file);
    eligibility.block('claude-work', FIVE, NOW);
    expect(eligibility.ineligible()).toEqual(['agy']);
    expect(files.writes.map(([path]) => path)).toEqual([BLOCKED]);
  });
});

describe('nextLocalTime', () => {
  it.each<[string, string, string, number, number, string]>([
    ['later today in London in winter', 'Europe/London', '2026-11-17T14:05:00.000Z', 17, 0, '2026-11-17T17:00:00.000Z'],
    ['tomorrow once today\'s has passed', 'Europe/London', '2026-11-17T19:00:00.000Z', 18, 20, '2026-11-18T18:20:00.000Z'],
    ['London in summer time', 'Europe/London', '2026-07-01T10:00:00.000Z', 17, 0, '2026-07-01T16:00:00.000Z'],
    ['New York, when the UTC date is already the next day', 'America/New_York', '2026-11-17T23:00:00.000Z', 17, 0, '2026-11-18T22:00:00.000Z'],
    ['exactly that time gives the next day', 'Europe/London', '2026-11-17T17:00:00.000Z', 17, 0, '2026-11-18T17:00:00.000Z'],
    ['1 ms before it', 'UTC', '2026-11-17T16:59:59.999Z', 17, 0, '2026-11-17T17:00:00.000Z'],
    ['the day the clocks go back', 'Europe/London', '2026-10-24T20:00:00.000Z', 17, 0, '2026-10-25T17:00:00.000Z'],
    ['the day the clocks go forward', 'Europe/London', '2026-03-28T20:00:00.000Z', 17, 0, '2026-03-29T16:00:00.000Z'],
    ['midnight, across a month end', 'Etc/GMT-10', '2026-11-30T10:00:00.000Z', 0, 0, '2026-11-30T14:00:00.000Z']
  ])('%s', (_case, zone, now, hour, minute, at) => {
    expect(nextLocalTime(zone, now, hour, minute)).toBe(at);
  });

  it('throws for a zone Intl does not know', () => {
    expect(() => nextLocalTime('Mars/Olympus', '2026-11-17T14:05:00.000Z', 17, 0)).toThrow(RangeError);
  });
});

describe('localInstant', () => {
  it.each<[string, string, number, number, number, number, number, string]>([
    ['London in winter', 'Europe/London', 2026, 10, 27, 2, 5, '2026-11-27T02:05:00.000Z'],
    ['London in summer time', 'Europe/London', 2026, 6, 3, 21, 36, '2026-07-03T20:36:00.000Z'],
    ['New York, on the next UTC day', 'America/New_York', 2026, 10, 26, 21, 36, '2026-11-27T02:36:00.000Z'],
    ['a zone ahead of UTC, on the previous UTC day', 'Etc/GMT-10', 2026, 11, 1, 3, 0, '2026-11-30T17:00:00.000Z']
  ])('reads a wall-clock date and time in %s', (_case, zone, year, month, day, hour, minute, at) => {
    expect(localInstant(zone, { year, month, day, hour, minute })).toBe(at);
  });
});

describe('nextLocalMidnight', () => {
  it.each([
    ['UTC', 'UTC', '2026-09-14T11:00:00.000Z', '2026-09-15T00:00:00.000Z'],
    ['UTC-7, local 13:00 on Sep 14', 'Etc/GMT+7', '2026-09-14T20:00:00.000Z', '2026-09-15T07:00:00.000Z'],
    ['UTC+10, local 06:00 on Sep 15', 'Etc/GMT-10', '2026-09-14T20:00:00.000Z', '2026-09-15T14:00:00.000Z'],
    ['exactly local midnight gives the next', 'Etc/GMT+7', '2026-09-15T07:00:00.000Z', '2026-09-16T07:00:00.000Z'],
    ['1 ms before local midnight', 'Etc/GMT+7', '2026-09-15T06:59:59.999Z', '2026-09-15T07:00:00.000Z'],
    ['a 25-hour day (DST ends in Berlin)', 'Europe/Berlin', '2026-10-25T12:00:00.000Z', '2026-10-25T23:00:00.000Z']
  ])('%s', (_case, zone, now, midnight) => {
    expect(nextLocalMidnight(zone, now)).toBe(midnight);
  });
});

describe('openRoutes', () => {
  const GOOD = JSON.stringify(F);
  const PATH = '/tmp/r/bad.json';

  function fileOf(texts: Record<string, string>) {
    const reads: string[] = [];
    const read = (path: string) => {
      reads.push(path);
      if (!Object.hasOwn(texts, path)) throw new Error(`ENOENT ${path}`);
      return texts[path];
    };
    return { file: { read }, reads };
  }

  function edited(edit: (value: Record<string, Record<string, unknown>>) => void): string {
    const value = JSON.parse(GOOD);
    edit(value);
    return JSON.stringify(value);
  }

  function problemOf(text: string): string | undefined {
    return openRoutes({ DANDELION_ROUTES_FILE: PATH }, '/shipped/routes.json', fileOf({ [PATH]: text }).file).fault?.problem;
  }

  it('reads DANDELION_ROUTES_FILE as given and returns its lines', () => {
    const { file, reads } = fileOf({ 'routes.json': GOOD });
    expect(openRoutes({ DANDELION_ROUTES_FILE: 'routes.json' }, '/shipped/routes.json', file)).toEqual({ lines: F });
    expect(reads).toEqual(['routes.json']);
  });

  it.each<[string, Record<string, string>]>([
    ['unset', {}],
    ['empty', { DANDELION_ROUTES_FILE: '' }]
  ])('reads the shipped file when DANDELION_ROUTES_FILE is %s', (_case, env) => {
    const { file, reads } = fileOf({ '/shipped/routes.json': GOOD });
    expect(openRoutes(env, '/shipped/routes.json', file)).toEqual({ lines: F });
    expect(reads).toEqual(['/shipped/routes.json']);
  });

  it('reads a limit, home and swarm flag on accounts', () => {
    const text = edited((value) => {
      const accounts = value.accounts as unknown as Record<string, unknown>[];
      Object.assign(accounts[0], { home: '/abs/claude', swarm: true });
      Object.assign(accounts[2], { limit: 75, swarm: false });
      Object.assign(accounts[3], { limit: 100 });
      Object.assign(accounts[4], { limit: 1 });
      Object.assign(accounts[6], { home: '~/codex-alt' });
    });
    const { file } = fileOf({ [PATH]: text });
    const result = openRoutes({ DANDELION_ROUTES_FILE: PATH }, '/shipped/routes.json', file);
    expect(result.lines?.accounts[2]).toEqual({ id: 'claude-animus', driver: 'claude', home: '~/.claude-animus', limit: 75, swarm: false });
    expect(problemOf(text)).toBeUndefined();
  });

  it('takes a file whose keys come in any order', () => {
    const { file } = fileOf({ [PATH]: JSON.stringify(R) });
    expect(openRoutes({ DANDELION_ROUTES_FILE: PATH }, '/shipped/routes.json', file)).toEqual({ lines: R });
  });

  it('names the path of a file it cannot read', () => {
    const { file } = fileOf({});
    expect(openRoutes({}, '/shipped/routes.json', file)).toEqual({ fault: { path: '/shipped/routes.json', problem: 'cannot be read' } });
  });

  it('accepts custom accounts with matching route, swarm.cap and swarm.burnPerSeatHour keys', () => {
    const text = edited((value) => {
      const accounts = value.accounts as unknown as Record<string, unknown>[];
      accounts.push({ id: 'claude-team', driver: 'claude', home: '~/.claude-team', limit: 80, swarm: false });
      value.route['claude-team'] = { standard: 'model-a high', max: 'model-a max' };
      value.swarm = { cap: { 'claude-team': 3, default: 2 }, burnPerSeatHour: { 'claude-team': 15, default: 10 } };
    });
    expect(problemOf(text)).toBeUndefined();
  });

  it.each<[string, string, string]>([
    ['invalid JSON', '{"route":', 'is not valid JSON'],
    ['empty', '', 'is not valid JSON'],
    ['not an object', '[]', 'the file is not a JSON object'],
    ['top-level null', 'null', 'the file is not a JSON object'],
    ['accounts missing', edited((value) => { delete value.accounts; }), 'accounts is missing'],
    ['accounts empty array', edited((value) => { value.accounts = [] as never; }), 'accounts is not a non-empty array'],
    ['accounts not an array', edited((value) => { value.accounts = {} as never; }), 'accounts is not a non-empty array'],
    ['accounts null', edited((value) => { value.accounts = null as never; }), 'accounts is not a non-empty array'],
    ['account entry not an object', edited((value) => { (value.accounts as unknown as unknown[])[0] = null; }), 'accounts[0] is not a JSON object'],
    ['account entry array', edited((value) => { (value.accounts as unknown as unknown[])[1] = []; }), 'accounts[1] is not a JSON object'],
    ['account entry missing id', edited((value) => { delete (value.accounts as unknown as Record<string, unknown>[])[0].id; }), 'accounts[0].id is missing'],
    ['account entry missing driver', edited((value) => { delete (value.accounts as unknown as Record<string, unknown>[])[2].driver; }), 'accounts[2].driver is missing'],
    ['account id empty', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = ''; }), 'accounts[0].id is not a valid account id'],
    ['account id starts with hyphen', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = '-claude'; }), 'accounts[0].id is not a valid account id'],
    ['account id uppercase', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = 'Claude'; }), 'accounts[0].id is not a valid account id'],
    ['account id underscore', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = 'claude_team'; }), 'accounts[0].id is not a valid account id'],
    ['account id non-string', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = 123; }), 'accounts[0].id is not a valid account id'],
    ['account id default', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].id = 'default'; }), 'accounts[0].id must not be "default"'],
    ['duplicate account id', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[2].id = 'claude'; }), 'accounts[2].id is already used'],
    ['unknown driver', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[2].driver = 'openai'; }), 'accounts[2].driver is not a known driver'],
    ['non-string driver', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[2].driver = 5; }), 'accounts[2].driver is not a known driver'],
    ['unknown account key', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[1].extra = true; }), 'unknown key accounts[1].extra'],
    ['inherited account key', edited((value) => { Object.defineProperty((value.accounts as unknown as Record<string, unknown>[])[0], 'toString', { value: 'x', enumerable: true }); }), 'unknown key accounts[0].toString'],
    ['home on grok driver', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[5].home = '~/.grok'; }), 'accounts[5].home is only allowed on claude and codex accounts'],
    ['home on kilo driver', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[11].home = '/abs/kilo'; }), 'accounts[11].home is only allowed on claude and codex accounts'],
    ['home empty', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = ''; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['home relative', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = '.claude-work'; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['home bare tilde', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = '~'; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['home tilde slash only', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = '~/'; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['home tilde user', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = '~alice/dir'; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['home non-string', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[0].home = null; }), 'accounts[0].home is not an absolute path or ~/...'],
    ['account limit of 0', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[2].limit = 0; }), 'accounts[2].limit is not a whole percent from 1 to 100'],
    ['account limit above 100', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[2].limit = 101; }), 'accounts[2].limit is not a whole percent from 1 to 100'],
    ['fractional account limit', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[6].limit = 75.5; }), 'accounts[6].limit is not a whole percent from 1 to 100'],
    ['string account limit', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[6].limit = '75'; }), 'accounts[6].limit is not a whole percent from 1 to 100'],
    ['null account limit', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[6].limit = null; }), 'accounts[6].limit is not a whole percent from 1 to 100'],
    ['limit on kilo account', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[11].limit = 75; }), 'accounts[11].limit is not allowed on kilo accounts'],
    ['swarm non-boolean string', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[1].swarm = 'no'; }), 'accounts[1].swarm is not true or false'],
    ['swarm non-boolean number', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[1].swarm = 0; }), 'accounts[1].swarm is not true or false'],
    ['swarm null', edited((value) => { (value.accounts as unknown as Record<string, unknown>[])[1].swarm = null; }), 'accounts[1].swarm is not true or false'],
    ['route missing', edited((value) => { delete value.route; }), 'route is missing'],
    ['high missing', edited((value) => { delete value.high; }), 'high is missing'],
    ['route not an object', edited((value) => { value.route = [] as never; }), 'route is not a JSON object'],
    ['high not an object', edited((value) => { value.high = 'x' as never; }), 'high is not a JSON object'],
    ['provider missing', edited((value) => { delete value.route.hermes; }), 'route.hermes is missing'],
    ['Kilo missing', edited((value) => { delete value.route.kilo; }), 'route.kilo is missing'],
    ['high entry missing', edited((value) => { delete value.high.opus; }), 'high.opus is missing'],
    ['max missing', edited((value) => { delete (value.route.agy as Record<string, string>).max; }), 'route.agy.max is missing'],
    ['entry not an object', edited((value) => { value.route.claude = 'model-a high'; }), 'route.claude is not a JSON object'],
    ['empty line', edited((value) => { (value.route.kimi as Record<string, string>).standard = ''; }), 'route.kimi.standard is not a non-empty string'],
    ['not a string', edited((value) => { value.high.grok = 4; }), 'high.grok is not a non-empty string'],
    ['provider typo', edited((value) => { value.route['claude-wrok'] = value.route.claude; }), 'unknown key route.claude-wrok'],
    ['unknown high name', edited((value) => { value.high.sonnet = 'model-x'; }), 'unknown key high.sonnet'],
    ['unknown top-level key', edited((value) => { value.extra = {}; }), 'unknown key extra'],
    ['unknown entry key', edited((value) => { (value.route.cursor as Record<string, string>).maxx = 'model-f'; }), 'unknown key route.cursor.maxx'],
    ['limit in route entry', edited((value) => { Object.assign(value.route['claude-animus'] as object, { limit: 75 }); }), 'unknown key route.claude-animus.limit'],
    ['limit in kilo route entry', edited((value) => { Object.assign(value.route.kilo as object, { limit: 75 }); }), 'unknown key route.kilo.limit'],
    ['swarm.exclude present', edited((value) => { value.swarm = { exclude: ['claude-work'] }; }), 'unknown key swarm.exclude'],
    ['unknown swarm.cap key', edited((value) => { value.swarm = { cap: { ghost: 1 } }; }), 'unknown key swarm.cap.ghost'],
    ['unknown swarm.burnPerSeatHour key', edited((value) => { value.swarm = { burnPerSeatHour: { ghost: 5 } }; }), 'unknown key swarm.burnPerSeatHour.ghost'],
    ['an inherited name as a key', edited((value) => { Object.defineProperty(value.high, 'toString', { value: 'model-x', enumerable: true }); }), 'unknown key high.toString'],
    ['three words', edited((value) => { (value.route.claude as Record<string, string>).max = 'model-a max extra'; }), 'route.claude.max is not "<model>" or "<model> <effort>"'],
    ['leading space', edited((value) => { value.high.fable = ' model-h1 max'; }), 'high.fable is not "<model>" or "<model> <effort>"'],
    ['trailing space', edited((value) => { (value.route.grok as Record<string, string>).standard = 'model-e xhigh '; }), 'route.grok.standard is not "<model>" or "<model> <effort>"'],
    ['two spaces', edited((value) => { (value.route.junie as Record<string, string>).max = 'model-g  high'; }), 'route.junie.max is not "<model>" or "<model> <effort>"'],
    ['tab', edited((value) => { (value.route.hermes as Record<string, string>).standard = 'vendor/model-h\txhigh'; }), 'route.hermes.standard is not "<model>" or "<model> <effort>"']
  ])('names what is wrong with a bad file: %s', (_case, text, problem) => {
    expect(problemOf(text)).toBe(problem);
  });
});

describe('driver-based routing for custom accounts', () => {
  const NOW = '2026-09-14T11:00:00.000Z';
  const MIDNIGHT = '2026-09-15T00:00:00.000Z';
  const TEAM: RouteLines = {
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
      'kilo-team': { standard: 'vendor/model-k high', max: 'vendor/model-k max' }
    }
  };
  const ok = (id: string, windows: UsageWindow[], balance?: { amount: number; currency: string }): ProviderUsage => ({
    id,
    displayName: id,
    fetchedAt: NOW,
    status: 'ok',
    windows,
    ...(balance === undefined ? {} : { balance })
  });

  it('trips claude-team at 90% on its session window', () => {
    const grok = ok('grok', [{ label: 'credits', kind: 'weekly', usedPct: 95 }]);
    expect(routeLine(TEAM, [ok('claude-team', [{ label: 'session', kind: 'rolling', usedPct: 90 }]), grok], NOW, MIDNIGHT, [])).toBe('model-e xhigh grok');
    expect(routeLine(TEAM, [ok('claude-team', [{ label: 'session', kind: 'rolling', usedPct: 89.9 }]), grok], NOW, MIDNIGHT, [])).toBe('model-a high claude-team');
  });

  it('routes claude-team to fable and opus on --high and loses a tie to claude listed earlier', () => {
    const fableTeam = ok('claude-team', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly Fable', kind: 'weekly', usedPct: 10 }]);
    const fableClaude = ok('claude', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly Fable', kind: 'weekly', usedPct: 10 }]);
    expect(highRouteLine(TEAM, [fableTeam], NOW, [])).toBe('model-h1 max claude-team');
    expect(highRouteLine(TEAM, [fableTeam, fableClaude], NOW, [])).toBe('model-h1 max claude');
    const opusTeam = ok('claude-team', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly', kind: 'weekly', usedPct: 30 }, { label: 'weekly Fable', kind: 'weekly', usedPct: 100 }]);
    const opusClaude = ok('claude', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly', kind: 'weekly', usedPct: 30 }, { label: 'weekly Fable', kind: 'weekly', usedPct: 100 }]);
    expect(highRouteLine(TEAM, [opusTeam], NOW, [])).toBe('model-a max claude-team');
    expect(highRouteLine(TEAM, [opusTeam, opusClaude], NOW, [])).toBe('model-a max claude');
  });

  it('routes codex-team to rank 2 on --high', () => {
    const codexTeam = ok('codex-team', [{ label: '5h', kind: 'rolling', usedPct: 10 }]);
    const cursor = ok('cursor', [{ label: 'total', kind: 'weekly', usedPct: 5 }]);
    expect(highRouteLine(TEAM, [codexTeam, cursor], NOW, [])).toBe('model-i xhigh codex-team');
  });

  it('ignores cursor-team api window on plain route while still gating --high', () => {
    const cursorTeam = ok('cursor-team', [
      { label: 'total', kind: 'weekly', usedPct: 40 },
      { label: 'auto', kind: 'weekly', usedPct: 30 },
      { label: 'api', kind: 'weekly', usedPct: 100 }
    ]);
    const agy = ok('agy', [{ label: 'weekly', kind: 'weekly', usedPct: 50 }]);
    expect(routeLine(TEAM, [cursorTeam, agy], NOW, MIDNIGHT, [])).toBe('model-f cursor-team');
    expect(routeLine(TEAM, [ok('cursor-team', [{ label: 'api', kind: 'weekly', usedPct: 10 }]), agy], NOW, MIDNIGHT, [])).toBe('model-c high agy');
    expect(highRouteLine(TEAM, [cursorTeam, agy], NOW, [])).toBe('model-c high agy');
  });

  it('never routes junie-team at 0 credits', () => {
    expect(routeLine(TEAM, [ok('junie-team', [{ label: 'credits', kind: 'weekly', usedPct: 100 }])], NOW, MIDNIGHT, [])).toBe('none');
    expect(routeLine(TEAM, [ok('junie-team', [{ label: 'credits', kind: 'weekly', usedPct: 40 }])], NOW, MIDNIGHT, [])).toBe('model-g high junie-team');
  });

  it('uses kilo-team as balance fallback above $10, picks the first qualifying kilo in accounts order, and keeps it off --high', () => {
    const kiloTeam = ok('kilo-team', [], { amount: 15, currency: '$' });
    const kiloLow = ok('kilo', [], { amount: 10, currency: '$' });
    const kiloOk = ok('kilo', [], { amount: 12, currency: '$' });
    expect(routeLine(TEAM, [kiloLow, kiloTeam], NOW, MIDNIGHT, [])).toBe('vendor/model-k high kilo-team');
    expect(routeLine(TEAM, [kiloTeam, kiloOk], NOW, MIDNIGHT, [])).toBe('vendor/model-k high kilo');
    expect(routeLine(TEAM, [ok('kilo-team', [], { amount: 10, currency: '$' })], NOW, MIDNIGHT, [])).toBe('none');
    expect(highRouteLine(TEAM, [{ ...kiloTeam, windows: [{ label: 'weekly', kind: 'weekly', usedPct: 10 }] }], NOW, [])).toBe('none');
  });

  it('breaks ties by accounts order in both plain route and route --high', () => {
    const teamFirst: RouteLines = {
      ...TEAM,
      accounts: [
        { id: 'claude-team', driver: 'claude', home: '~/.claude-team' },
        ...LINES.accounts
      ]
    };
    const both = [
      ok('claude', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly', kind: 'weekly', usedPct: 20 }]),
      ok('claude-team', [{ label: 'session', kind: 'rolling', usedPct: 20 }, { label: 'weekly', kind: 'weekly', usedPct: 20 }])
    ];
    expect(routeLine(TEAM, both, NOW, MIDNIGHT, [])).toBe('model-a high claude');
    expect(routeLine(teamFirst, both, NOW, MIDNIGHT, [])).toBe('model-a high claude-team');
    expect(highRouteLine(teamFirst, both, NOW, [])).toBe('model-h1 max claude-team');
  });

  it('ignores probe usages whose id is not configured in accounts', () => {
    expect(routeLine(TEAM, [ok('unconfigured', [{ label: 'weekly', kind: 'weekly', usedPct: 0 }])], NOW, MIDNIGHT, [])).toBe('none');
  });
});

describe('hidden state', () => {
  function fileWith(text: string | undefined, saves: boolean[] = []) {
    const reads: string[] = [];
    const writes: [string, string][] = [];
    const file: StateFile = {
      read: (path) => {
        reads.push(path);
        if (text === undefined) throw new Error(`ENOENT: ${path}`);
        return text;
      },
      replace: (path, bytes) => {
        writes.push([path, bytes]);
        const saved = saves.shift() ?? true;
        if (saved) text = bytes;
        return saved;
      }
    };
    return { file, reads, writes, set: (next: string) => { text = next; } };
  }

  it.each<[string, Record<string, string | undefined>, string]>([
    ['the directory of DANDELION_STATE_FILE', { DANDELION_STATE_FILE: '/s/e.json', XDG_STATE_HOME: '/xdg' }, '/s/hidden.json'],
    ['a bare state file name', { DANDELION_STATE_FILE: 'e.json' }, './hidden.json'],
    ['XDG_STATE_HOME', { XDG_STATE_HOME: '/xdg' }, '/xdg/dandelion/hidden.json'],
    ['home', {}, '/home/u/.local/state/dandelion/hidden.json']
  ])('keeps hidden.json in %s', (_case, env, path) => {
    const state = fileWith(undefined);
    openHidden(env, '/home/u', state.file).toggle('claude');
    expect(state.reads).toEqual([path, path]);
    expect(state.writes.map(([written]) => written)).toEqual([path]);
  });

  it.each<[string, string | undefined, string[]]>([
    ['a missing file', undefined, []],
    ['bytes that are not JSON', '[oops', []],
    ['a JSON object', '{"claude": true}', []],
    ['JSON null', 'null', []],
    ['a JSON string', '"claude"', []],
    ['an array', '["claude", "kilo"]', ['claude', 'kilo']],
    ['an array with non-strings', '[1, null, "agy"]', ['agy']]
  ])('reads %s as hidden %j', (_case, text, ids) => {
    expect(openHidden({}, '/home/u', fileWith(text).file).ids()).toEqual(ids);
  });

  it('adds an absent id, removes a present one and writes a JSON array', () => {
    const state = fileWith('["agy"]');
    const hidden = openHidden({}, '/home/u', state.file);
    expect([hidden.toggle('claude'), hidden.toggle('agy')]).toEqual([true, true]);
    expect(state.writes.map(([, bytes]) => bytes)).toEqual(['["agy","claude"]\n', '["claude"]\n']);
    expect(hidden.ids()).toEqual(['claude']);
  });

  it('keeps another dashboard\'s hidden panel when toggling', () => {
    const state = fileWith(undefined);
    const first = openHidden({}, '/home/u', state.file);
    const second = openHidden({}, '/home/u', state.file);
    first.toggle('grok');
    second.toggle('kilo');
    expect(JSON.parse(state.writes.at(-1)?.[1] ?? '')).toEqual(['grok', 'kilo']);
    expect(second.ids()).toEqual(['grok', 'kilo']);
  });

  it('treats a file that went missing or corrupt before the toggle as empty', () => {
    const state = fileWith('["agy"]');
    const hidden = openHidden({}, '/home/u', state.file);
    state.set('{oops');
    hidden.toggle('claude');
    expect(hidden.ids()).toEqual(['claude']);
  });

  it('keeps the ids when a write fails', () => {
    const hidden = openHidden({}, '/home/u', fileWith('["agy"]', [false]).file);
    expect(hidden.toggle('claude')).toBe(false);
    expect(hidden.ids()).toEqual(['agy']);
  });
});

const NOW = '2026-09-30T12:00:00.000Z';
const OK = { id: 'claude', status: 'ok', windows: [{ label: 'weekly', usedPct: 40, resetsAt: '2026-10-01T00:00:00.000Z' }, { label: 'session', usedPct: 5 }] };
const FAILED = { id: 'kimi', status: 'error', windows: [{ label: 'weekly', usedPct: 1 }] };

function opened(text: string | Error, env: Record<string, string | undefined> = {}, ok = true) {
  const replace = vi.fn<(path: string, text: string) => boolean>(() => ok);
  const read = () => {
    if (text instanceof Error) throw text;
    return text;
  };
  return { history: openHistory(env, '/home/u', { read, replace }), replace };
}

describe('usage history', () => {
  it('records one sample per window of each ok provider and skips failed ones', () => {
    const { history, replace } = opened('[]');
    expect(history.record([OK, FAILED], NOW)).toBe(true);
    expect(history.samples('claude')).toEqual([
      { id: 'claude', slot: 0, label: 'weekly', usedPct: 40, resetsAt: '2026-10-01T00:00:00.000Z', at: NOW },
      { id: 'claude', slot: 1, label: 'session', usedPct: 5, at: NOW }
    ]);
    expect(history.samples('kimi')).toEqual([]);
    expect(replace.mock.calls[0][0]).toBe('/home/u/.local/state/dandelion/history.json');
    expect(JSON.parse(replace.mock.calls[0][1])).toHaveLength(2);
  });

  it.each([
    ['XDG_STATE_HOME', { XDG_STATE_HOME: '/x' }, '/x/dandelion/history.json'],
    ['DANDELION_STATE_FILE', { DANDELION_STATE_FILE: '/s/el.json' }, '/s/history.json'],
    ['DANDELION_HISTORY_FILE', { DANDELION_STATE_FILE: '/s/el.json', DANDELION_HISTORY_FILE: '/h/h.json' }, '/h/h.json']
  ])('finds the file through %s', (_name, env, path) => {
    const { history, replace } = opened('[]', env);
    history.record([OK], NOW);
    expect(replace.mock.calls[0][0]).toBe(path);
  });

  it.each([['missing', new Error('ENOENT')], ['corrupt', '{nope'], ['not a list', '{"a":1}']])('starts empty when the file is %s', (_name, text) => {
    const { history } = opened(text);
    expect(history.samples('claude')).toEqual([]);
    expect(history.record([OK], NOW)).toBe(true);
    expect(history.samples('claude')).toHaveLength(2);
  });

  it('drops malformed entries, samples older than 30 days and all but the newest 40000', () => {
    const good = { id: 'a', slot: 0, label: 'w', usedPct: 1, at: '2026-09-29T00:00:00.000Z' };
    const old = { ...good, at: '2026-08-01T00:00:00.000Z' };
    const stored = [good, old, null, { ...good, usedPct: 'x' }, { ...good, at: 'nope' }, { ...good, slot: 0.5 }, { ...good, slot: undefined }, { ...good, id: 3 }, { ...good, label: 3 }, { ...good, at: 3 }, { ...good, resetsAt: 3 }];
    const { history } = opened(JSON.stringify(stored));
    history.record([], NOW);
    expect(history.samples('a')).toEqual([good]);
    const many = opened(JSON.stringify(Array.from({ length: 40005 }, (_, index) => ({ ...good, at: '2026-09-30T06:00:00.000Z', usedPct: index }))));
    many.history.record([], NOW);
    const kept = many.history.samples('a');
    expect(kept).toHaveLength(40000);
    expect(kept[0].usedPct).toBe(5);
  });

  it('keeps samples exactly 30 days old and drops those a millisecond older', () => {
    const edge = { id: 'a', slot: 0, label: 'w', usedPct: 1, at: '2026-08-31T12:00:00.000Z' };
    const { history } = opened(JSON.stringify([{ ...edge, at: '2026-08-31T11:59:59.999Z' }, edge]));
    history.record([], NOW);
    expect(history.samples('a')).toEqual([edge]);
  });

  it('keeps every sample of the last day and one per window per hour before that', () => {
    const base = { id: 'a', slot: 0, label: 'w', usedPct: 1 };
    const at = (iso: string, extra = {}) => ({ ...base, at: iso, ...extra });
    const stored = [
      at('2026-09-20T03:05:00.000Z', { usedPct: 1 }),
      at('2026-09-20T03:35:00.000Z', { usedPct: 2 }),
      at('2026-09-20T03:40:00.000Z', { usedPct: 3, slot: 1 }),
      at('2026-09-20T03:41:00.000Z', { usedPct: 4, id: 'b' }),
      at('2026-09-20T04:05:00.000Z', { usedPct: 5 }),
      at('2026-09-29T12:00:00.000Z', { usedPct: 6 }),
      at('2026-09-29T12:05:00.000Z', { usedPct: 7 })
    ];
    const { history } = opened(JSON.stringify(stored));
    history.record([], NOW);
    expect(history.samples('a').map((sample) => sample.usedPct)).toEqual([1, 3, 5, 6, 7]);
    expect(history.samples('b')).toHaveLength(1);
  });

  it('keeps its samples in memory and reports false when the write fails', () => {
    const { history } = opened('[]', {}, false);
    expect(history.record([OK], NOW)).toBe(false);
    expect(history.samples('claude')).toEqual([]);
  });
});

describe('usage history shared by two dashboards', () => {
  function shared(initial = '[]', replaceOk = () => true) {
    const disk = { text: initial };
    const file = { read: () => disk.text, replace: (_path: string, text: string) => (replaceOk() ? ((disk.text = text), true) : false) };
    return { disk, a: openHistory({}, '/home/u', file), b: openHistory({}, '/home/u', file) };
  }
  const round = (n: number) => `2026-09-30T0${n}:00:00.000Z`;

  it('keeps the samples of every round written by either process', () => {
    const { disk, a, b } = shared();
    a.record([OK], round(1));
    b.record([OK], round(2));
    a.record([OK], round(3));
    const ats = (JSON.parse(disk.text) as { at: string }[]).map((sample) => sample.at);
    expect(ats).toEqual([round(1), round(1), round(2), round(2), round(3), round(3)]);
    expect(a.samples('claude')).toHaveLength(6);
    expect(b.samples('claude')).toHaveLength(4);
  });

  it('does not duplicate samples recorded twice', () => {
    const { disk, a, b } = shared();
    a.record([OK], round(1));
    a.record([OK], round(1));
    b.record([OK], round(1));
    expect(JSON.parse(disk.text)).toHaveLength(2);
  });

  it('falls back to its own samples when the file turns corrupt', () => {
    const { disk, a } = shared();
    a.record([OK], round(1));
    disk.text = '{oops';
    expect(a.record([OK], round(2))).toBe(true);
    expect(JSON.parse(disk.text)).toHaveLength(4);
  });

  it('reports false and keeps its samples when the replace fails', () => {
    const { a } = shared('[]', () => false);
    expect(a.record([OK], round(1))).toBe(false);
    expect(a.samples('claude')).toEqual([]);
  });
});

describe('notificationEvents', () => {
  const NOW = '2026-09-13T10:00:00.000Z';
  const MIDNIGHT = '2026-09-13T23:00:00.000Z';
  const usageOf = (windows: UsageWindow[], status: 'ok' | 'error' = 'ok'): ProviderUsage =>
    status === 'ok'
      ? { id: 'claude', displayName: 'claude', windows, fetchedAt: NOW, status }
      : { id: 'claude', displayName: 'claude', windows, fetchedAt: NOW, status, reason: 'down' };
  const week = (usedPct: number, resetsAt = '2026-09-18T10:00:00.000Z'): UsageWindow => ({ label: 'weekly', kind: 'weekly', usedPct, resetsAt });
  const session = (usedPct: number): UsageWindow => ({ label: '5h', kind: 'rolling', usedPct, resetsAt: '2026-09-13T15:00:00.000Z' });
  const texts = (before: UsageWindow[], after: UsageWindow[]) => notificationEvents(usageOf(before), usageOf(after), NOW, () => MIDNIGHT).map((event) => event.text);

  it('reports the highest threshold crossed, keyed by period', () => {
    expect(texts([week(79)], [week(80)])).toEqual(['claude weekly at 80%']);
    expect(texts([week(94)], [week(95)])).toEqual(['claude weekly at 95%']);
    expect(texts([week(70)], [week(97)])).toEqual(['claude weekly at 97%']);
    expect(notificationEvents(usageOf([week(79)]), usageOf([week(80)]), NOW, () => MIDNIGHT)[0].key).toContain('2026-09-18T10:00:00.000Z');
  });

  const withThresholds = (before: number, after: number, raw: string) =>
    notificationEvents(usageOf([week(before)]), usageOf([week(after)]), NOW, () => MIDNIGHT, notifyThresholds(raw)).map((event) => event.text);

  it('compares the unrounded percent against the threshold', () => {
    expect(withThresholds(80, 89.5, '90')).toEqual([]);
    expect(withThresholds(89.5, 90, '90')).toEqual(['claude weekly at 90%']);
    expect(texts([week(79)], [week(94.6)])).toEqual(['claude weekly at 95%']);
  });

  it('notifies for a custom threshold crossing only', () => {
    expect(withThresholds(40, 55, '50,90')).toEqual(['claude weekly at 55%']);
    expect(withThresholds(55, 85, '50,90')).toEqual([]);
  });

  it('sends one notification for the highest custom threshold crossed, keyed by it', () => {
    expect(withThresholds(40, 92, '50,90')).toEqual(['claude weekly at 92%']);
    const [event] = notificationEvents(usageOf([week(40)]), usageOf([week(92)]), NOW, () => MIDNIGHT, [50, 90]);
    expect(event.key).toContain('|at90');
  });

  it.each([[undefined], [''], ['abc'], ['0,150'], ['-5,1.5,x']])('falls back to 80 and 95 for %j', (raw) => {
    expect(notifyThresholds(raw)).toEqual([80, 95]);
  });

  it('accepts spaces, sorts and dedupes, and drops invalid entries', () => {
    expect(notifyThresholds(' 70 , 95 ')).toEqual([70, 95]);
    expect(notifyThresholds('90,abc,50,90,0,101,100')).toEqual([50, 90, 100]);
  });

  it('reports nothing for windows already over a threshold or new windows', () => {
    expect(texts([week(85)], [week(88)])).toEqual([]);
    expect(texts([], [week(99)])).toEqual([]);
  });

  it('reports a rolling window dropping below the trip but not a weekly one', () => {
    expect(texts([session(90)], [session(89)])).toEqual(['claude 5h recovered at 89%']);
    expect(texts([session(89)], [session(40)])).toEqual([]);
    expect(texts([week(91)], [week(40)])).toEqual([]);
  });

  it('reports a recovery only when no rolling window of the account still trips', () => {
    const agy = (claudeGpt: number, gemini: number): ProviderUsage => ({
      id: 'agy',
      status: 'ok',
      windows: [
        { label: 'Claude+GPT · 5h', kind: 'rolling', usedPct: claudeGpt },
        { label: 'Gemini · 5h', kind: 'rolling', usedPct: gemini },
      ],
    } as ProviderUsage);
    expect(notificationEvents(agy(95, 92), agy(95, 85), NOW, () => MIDNIGHT)).toEqual([]);
    expect(notificationEvents(agy(95, 92), agy(40, 85), NOW, () => MIDNIGHT).map((each) => each.text)).toEqual([
      'agy Claude+GPT · 5h recovered at 40%',
      'agy Gemini · 5h recovered at 85%',
    ]);
  });

  it('reports a weekly window that newly evaporates with the time left', () => {
    const tonight = '2026-09-13T20:00:00.000Z';
    expect(texts([week(2, tonight)], [week(50, tonight)])).toEqual(['claude weekly is evaporating, resets in 10h0m']);
    expect(texts([week(50, tonight)], [week(51, tonight)])).toEqual([]);
    expect(texts([week(50, tonight)], [week(100, tonight)])).toEqual(['claude weekly at 100%']);
    expect(texts([week(100, tonight)], [week(130, tonight)])).toEqual([]);
    expect(texts([week(100, tonight)], [week(50, tonight)])).toEqual(['claude weekly is evaporating, resets in 10h0m']);
    expect(texts([week(50)], [week(51)])).toEqual([]);
  });

  it('judges the previous window against the midnight that applied when it was fetched', () => {
    const resets = '2026-09-17T10:00:00.000Z';
    const fetched = (windows: UsageWindow[], fetchedAt: string): ProviderUsage => ({ id: 'claude', displayName: 'claude', windows, fetchedAt, status: 'ok' });
    const between = (before: [UsageWindow, string], after: [UsageWindow, string]) =>
      notificationEvents(fetched([before[0]], before[1]), fetched([after[0]], after[1]), after[1], (at) => nextLocalMidnight('UTC', at));
    const wed = '2026-09-16T23:58:00.000Z';
    const thu = '2026-09-17T00:03:00.000Z';
    const later = '2026-09-17T00:08:00.000Z';
    expect(between([week(50, resets), wed], [week(50, resets), thu]).map((event) => event.text)).toEqual(['claude weekly is evaporating, resets in 9h57m']);
    expect(between([week(50, resets), thu], [week(50, resets), later])).toEqual([]);
    expect(between([week(2, resets), thu], [week(50, resets), later]).map((event) => event.text)).toEqual(['claude weekly is evaporating, resets in 9h52m']);
  });

  it('reports a weekly window that reset with less usage', () => {
    const past = '2026-09-13T09:00:00.000Z';
    expect(texts([week(70, past)], [week(3)])).toEqual(['claude weekly reset: 3% used']);
    expect(notificationEvents(usageOf([week(70, past)]), usageOf([week(3)]), NOW, () => MIDNIGHT)[0].key).toContain('2026-09-18T10:00:00.000Z|reset');
    expect(texts([week(70, NOW)], [week(3)])).toEqual(['claude weekly reset: 3% used']);
  });

  it('does not report a reset without a past resetsAt, a drop or a weekly window', () => {
    const past = '2026-09-13T09:00:00.000Z';
    const rolling = (usedPct: number, resetsAt?: string): UsageWindow => ({ label: '5h', kind: 'rolling', usedPct, resetsAt });
    expect(texts([week(70)], [week(3)])).toEqual([]);
    expect(texts([{ ...week(70), resetsAt: undefined }], [week(3)])).toEqual([]);
    expect(texts([week(70, past)], [week(70)])).toEqual([]);
    expect(texts([week(70, past)], [week(71)])).toEqual([]);
    expect(texts([rolling(70, past)], [rolling(3)])).toEqual([]);
  });

  it('reports nothing unless both results are ok', () => {
    expect(notificationEvents(usageOf([week(10)], 'error'), usageOf([week(99)]), NOW, () => MIDNIGHT)).toEqual([]);
    expect(notificationEvents(usageOf([week(10)]), usageOf([week(99)], 'error'), NOW, () => MIDNIGHT)).toEqual([]);
  });
});

describe('elapsedFraction', () => {
  const NOW = '2026-09-13T10:00:00.000Z';
  const window = (label: string, kind: UsageWindow['kind'], resetsAt?: string): UsageWindow => ({ label, kind, usedPct: 10, resetsAt });

  it('is half for a 5h rolling window resetting in 2h30m', () => {
    expect(elapsedFraction(window('5h', 'rolling', '2026-09-13T12:30:00.000Z'), NOW)).toBe(0.5);
  });

  it('is zero for a weekly window resetting in 7 days', () => {
    expect(elapsedFraction(window('weekly', 'weekly', '2026-09-20T10:00:00.000Z'), NOW)).toBe(0);
  });

  it.each([
    ['unknown length', window('credits', 'weekly', '2026-09-13T12:30:00.000Z')],
    ['no reset', window('5h', 'rolling')],
    ['a past reset', window('5h', 'rolling', '2026-09-13T09:00:00.000Z')],
    ['a reset now', window('5h', 'rolling', NOW)],
    ['a reset beyond the length', window('5h', 'rolling', '2026-09-13T15:00:00.001Z')]
  ])('is undefined for %s', (_name, input) => {
    expect(elapsedFraction(input, NOW)).toBeUndefined();
  });
});

describe('projectFull', () => {
  const NOW = '2026-09-13T10:00:00.000Z';
  const rolling = (usedPct: number, resetsAt?: string): UsageWindow => ({ label: '5h', kind: 'rolling', usedPct, resetsAt: resetsAt ?? '2026-09-13T13:00:00.000Z' });

  it('projects when a rolling window fills before it resets', () => {
    expect(projectFull(rolling(60), NOW)).toBe('2026-09-13T11:20:00.000Z');
  });

  it('is undefined when the window resets first', () => {
    expect(projectFull(rolling(30), NOW)).toBeUndefined();
    expect(projectFull(rolling(40), NOW)).toBeUndefined();
  });

  it('is undefined without a known length', () => {
    expect(projectFull({ label: 'total', kind: 'other', usedPct: 60, resetsAt: '2026-09-13T13:00:00.000Z' }, NOW)).toBeUndefined();
    expect(projectFull({ label: 'total', kind: 'weekly', usedPct: 60, resetsAt: '2026-09-13T13:00:00.000Z' }, NOW)).toBeUndefined();
  });

  it('is undefined for a missing or past reset', () => {
    expect(projectFull({ label: '5h', kind: 'rolling', usedPct: 60 }, NOW)).toBeUndefined();
    expect(projectFull(rolling(60, NOW), NOW)).toBeUndefined();
    expect(projectFull(rolling(60, '2026-09-13T09:00:00.000Z'), NOW)).toBeUndefined();
  });

  it('is undefined for no usage or a full window', () => {
    expect(projectFull(rolling(0), NOW)).toBeUndefined();
    expect(projectFull(rolling(100), NOW)).toBeUndefined();
    expect(projectFull(rolling(120), NOW)).toBeUndefined();
  });

  it('is undefined when under 5% of the window has elapsed', () => {
    expect(projectFull(rolling(50, '2026-09-13T14:50:00.000Z'), NOW)).toBeUndefined();
    expect(projectFull(rolling(50, '2026-09-13T14:45:00.000Z'), NOW)).toBe('2026-09-13T10:15:00.000Z');
  });

  it('uses seven days for a weekly label', () => {
    const weekly = (usedPct: number, resetsAt: string): UsageWindow => ({ label: 'Weekly Limit', kind: 'weekly', usedPct, resetsAt });
    expect(projectFull(weekly(80, '2026-09-15T10:00:00.000Z'), NOW)).toBe('2026-09-14T16:00:00.000Z');
    expect(projectFull(weekly(50, '2026-09-15T10:00:00.000Z'), NOW)).toBeUndefined();
    expect(projectFull({ ...weekly(80, '2026-09-15T10:00:00.000Z'), kind: 'other', label: 'WEEK' }, NOW)).toBe('2026-09-14T16:00:00.000Z');
  });
});

const ORDER_NOW = '2026-09-13T10:00:00.000Z';

function orderUsage(windows: { usedPct: number; resetsAt?: string }[]): ProviderUsage {
  return { id: 'x', displayName: 'x', windows: windows.map((window) => ({ label: 'w', kind: 'weekly', ...window })), fetchedAt: ORDER_NOW, status: 'ok' };
}

describe('orderPanels', () => {
  it('keeps dashboard order', () => {
    expect(orderPanels([orderUsage([{ usedPct: 90 }]), orderUsage([{ usedPct: 10 }]), undefined], 'dashboard', ORDER_NOW)).toEqual([0, 1, 2]);
  });

  it('puts the most headroom first, by the highest window, ties in dashboard order', () => {
    const usages = [orderUsage([{ usedPct: 50 }]), orderUsage([]), orderUsage([{ usedPct: 10 }, { usedPct: 70 }]), undefined, orderUsage([{ usedPct: 50 }]), orderUsage([{ usedPct: 5 }])];
    expect(orderPanels(usages, 'headroom', ORDER_NOW)).toEqual([5, 0, 4, 2, 1, 3]);
  });

  it('puts the earliest future reset first and ignores past or missing resets', () => {
    const usages = [
      orderUsage([{ usedPct: 1, resetsAt: '2026-09-15T10:00:00.000Z' }]),
      orderUsage([{ usedPct: 1, resetsAt: '2026-09-13T09:00:00.000Z' }]),
      orderUsage([{ usedPct: 1, resetsAt: '2026-09-13T12:00:00.000Z' }, { usedPct: 1, resetsAt: '2026-09-20T10:00:00.000Z' }]),
      orderUsage([{ usedPct: 1 }]),
      orderUsage([{ usedPct: 1, resetsAt: '2026-09-15T10:00:00.000Z' }])
    ];
    expect(orderPanels(usages, 'reset', ORDER_NOW)).toEqual([2, 0, 4, 1, 3]);
  });

  it('cycles dashboard, headroom, reset and labels the non-default ones', () => {
    expect(nextSortOrder('dashboard')).toBe('headroom');
    expect(nextSortOrder('headroom')).toBe('reset');
    expect(nextSortOrder('reset')).toBe('dashboard');
    expect([sortSuffix('dashboard'), sortSuffix('headroom'), sortSuffix('reset')]).toEqual(['', ' · sort: headroom', ' · sort: reset']);
  });
});

describe('dueReprobes', () => {
  const NOW = '2026-09-13T10:00:00.000Z';
  const PAST = '2026-09-13T09:59:00.000Z';
  const okWith = (...resets: (string | undefined)[]): ProviderUsage => ({
    id: 'claude',
    displayName: 'claude',
    windows: resets.map((resetsAt) => ({ label: 'w', kind: 'weekly', usedPct: 50, resetsAt })),
    fetchedAt: NOW,
    status: 'ok'
  });
  const failed: ProviderUsage = { id: 'agy', displayName: 'agy', windows: [], fetchedAt: NOW, status: 'error', reason: 'down' };

  it('returns providers with a reset passed by at least 60s', () => {
    expect(dueReprobes([okWith(PAST)], NOW, new Set())).toEqual([0]);
    expect(dueReprobes([okWith('2026-09-13T09:59:00.001Z')], NOW, new Set())).toEqual([]);
    expect(passedResets(okWith(PAST, '2026-09-14T00:00:00.000Z', undefined), NOW)).toEqual([PAST]);
  });

  it('ignores future resets, missing resets, unsettled and non-ok providers', () => {
    expect(dueReprobes([okWith('2026-09-14T00:00:00.000Z'), okWith(undefined), undefined, failed], NOW, new Set())).toEqual([]);
  });

  it('skips a handled key but not another reset value or another provider', () => {
    const handled = new Set([resetKey(0, PAST)]);
    expect(dueReprobes([okWith(PAST), okWith(PAST), okWith(PAST, '2026-09-13T09:00:00.000Z')], NOW, handled)).toEqual([1, 2]);
  });
});

describe('usage snapshot', () => {
  const IDS = ['claude', 'kilo'];
  const usage = (id: string, fetchedAt: string): ProviderUsage => ({ id, displayName: id, status: 'ok', windows: [{ label: 'weekly', kind: 'weekly', usedPct: 5 }], fetchedAt });
  const opens = (text: string | Error, env: Record<string, string | undefined> = {}, ok = true) => {
    const replace = vi.fn<(path: string, text: string) => boolean>(() => ok);
    const read = () => {
      if (text instanceof Error) throw text;
      return text;
    };
    return { snapshot: openUsageSnapshot(env, '/home/u', { read, replace }), replace };
  };
  const stored = (...entries: unknown[]) => JSON.stringify(entries);
  const AT = '2026-09-13T10:00:00.000Z';
  const FINE = [usage('claude', AT), usage('kilo', AT)];

  it('writes next to the eligibility file, or under the default state dir', () => {
    const custom = opens('[]', { DANDELION_STATE_FILE: '/s/dir/eligibility.json' });
    expect(custom.snapshot.record(FINE)).toBe(true);
    expect(custom.replace).toHaveBeenCalledWith('/s/dir/snapshot.json', `${JSON.stringify(FINE)}\n`);
    const fallback = opens('[]', { XDG_STATE_HOME: '/x' });
    fallback.snapshot.record(FINE);
    expect(fallback.replace.mock.calls[0][0]).toBe('/x/dandelion/snapshot.json');
  });

  it('reports a failed write', () => {
    expect(opens('[]', {}, false).snapshot.record(FINE)).toBe(false);
  });

  it('returns the entries in provider order when every one is within the age, the boundary included', () => {
    const { snapshot } = opens(stored(usage('kilo', AT), usage('claude', AT), usage('extra', AT)));
    expect(snapshot.fresh(IDS, '2026-09-13T10:01:00.000Z', 60)).toEqual([usage('claude', AT), usage('kilo', AT)]);
    expect(snapshot.fresh(IDS, '2026-09-13T10:01:00.001Z', 60)).toBeUndefined();
  });

  it('treats a future fetchedAt as fresh', () => {
    const future = '2026-09-13T11:00:00.000Z';
    expect(opens(stored(usage('claude', future), usage('kilo', AT))).snapshot.fresh(IDS, '2026-09-13T10:00:30.000Z', 60)).toEqual([usage('claude', future), usage('kilo', AT)]);
  });

  it('keeps the reason of unavailable and error entries', () => {
    const failed: ProviderUsage[] = [{ ...usage('claude', AT), status: 'unavailable', reason: 'no cli' }, { ...usage('kilo', AT), status: 'error', reason: 'boom' }];
    expect(opens(stored(...failed)).snapshot.fresh(IDS, AT, 1)).toEqual(failed);
  });

  it('is undefined when an entry is missing, unreadable, corrupt or malformed', () => {
    const bad = (patch: Record<string, unknown>) => stored(usage('claude', AT), { ...usage('kilo', AT), ...patch });
    for (const text of [stored(usage('claude', AT)), '{', '{"id":"claude"}', 'null', stored(usage('claude', AT), null), bad({ id: 1 }), bad({ displayName: 1 }), bad({ fetchedAt: 'soon' }), bad({ windows: {} }), bad({ windows: [null] }), bad({ windows: [{ label: 'w', kind: 'daily', usedPct: 1 }] }), bad({ windows: [{ label: 1, kind: 'weekly', usedPct: 1 }] }), bad({ windows: [{ label: 'w', kind: 'weekly', usedPct: 'x' }] }), bad({ windows: [{ label: 'w', kind: 'weekly', usedPct: 1, resetsAt: 5 }] }), bad({ status: 'weird' }), bad({ status: 'error' })]) {
      expect(opens(text).snapshot.fresh(IDS, AT, 60)).toBeUndefined();
    }
    expect(opens(new Error('ENOENT')).snapshot.fresh(IDS, AT, 60)).toBeUndefined();
  });
});
