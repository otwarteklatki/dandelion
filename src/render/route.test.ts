import { describe, it, expect } from 'vitest';
import type { ProviderUsage, RouteLines, Routes } from '../domain/index.ts';
import { renderAccounts, renderLine, renderRoute, renderRoutesFault, renderSnapshot, renderWaybar, type RouteRequest } from './route.ts';

const LINES: RouteLines = {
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
    'claude-work': { standard: 'model-a high', max: 'model-a max' },
    'claude-animus': { standard: 'model-a high', max: 'model-a max' },
    agy: { standard: 'model-c high', max: 'model-c max' },
    kimi: { standard: 'model-d max', max: 'model-d max' },
    grok: { standard: 'model-e xhigh', max: 'model-e xhigh' },
    cursor: { standard: 'model-f', max: 'model-f' },
    junie: { standard: 'model-g high', max: 'model-g high' },
    hermes: { standard: 'vendor/model-h xhigh', max: 'vendor/model-h xhigh' },
    codex: { standard: 'model-i high', max: 'model-i xhigh' },
    'codex-animus': { standard: 'model-i high', max: 'model-i xhigh' },
    kilo: { standard: 'deepseek/deepseek-v4.1-flash-1017 max', max: 'deepseek/deepseek-v4.1-flash-1017 max' }
  },
  high: { fable: 'model-h1 max', codex: 'model-i xhigh', cursor: 'model-f', opus: 'model-a max', grok: 'model-e xhigh', agy: 'model-c high' }
};

const NOW = '2026-09-14T20:00:00.000Z';
const CLAUDE: ProviderUsage[] = [
  { id: 'claude', displayName: 'claude', fetchedAt: NOW, status: 'ok', windows: [{ label: 'weekly', kind: 'weekly', usedPct: 50, resetsAt: '2026-09-15T03:00:00.000Z' }] }
];

describe('renderRoute', () => {
  it('evaporates a weekly that resets before local midnight in the given zone, not before UTC midnight', () => {
    expect(renderRoute(LINES, CLAUDE, [], { mode: 'headroom', now: NOW, zone: 'Etc/GMT+7' })).toEqual({ out: 'model-a max claude\n', err: '', code: 0 });
    expect(renderRoute(LINES, CLAUDE, [], { mode: 'headroom', now: NOW, zone: 'UTC' })).toEqual({ out: 'model-a high claude\n', err: '', code: 0 });
  });

  it('is not routed when no provider can take the work', () => {
    expect(renderRoute(LINES, [], [], { mode: 'headroom', now: NOW, zone: 'UTC' })).toEqual({ out: 'none\n', err: '', code: 1 });
  });

  it('skips exhausted credits and can use the funded Kilo fallback', () => {
    const usage: ProviderUsage = { ...CLAUDE[0], id: 'junie', windows: [
      { label: 'credits', kind: 'weekly', usedPct: 100 }
    ] };
    expect(renderRoute(LINES, [usage], [], { mode: 'headroom', now: NOW, zone: 'UTC' })).toEqual({ out: 'none\n', err: '', code: 1 });
    const kilo: ProviderUsage = { id: 'kilo', displayName: 'kilo', fetchedAt: NOW, status: 'ok', windows: [], balance: { amount: 20, currency: '$' } };
    expect(renderRoute(LINES, [usage, kilo], [], { mode: 'headroom', now: NOW, zone: 'UTC' }).out).toBe('deepseek/deepseek-v4.1-flash-1017 max kilo\n');
  });

  it('is not routed when the only routable provider is ineligible', () => {
    expect(renderRoute(LINES, CLAUDE, ['claude'], { mode: 'headroom', now: NOW, zone: 'Etc/GMT+7' })).toEqual({ out: 'none\n', err: '', code: 1 });
  });

  it('walks the quality chain instead of the 010 rules when high', () => {
    expect(renderRoute(LINES, CLAUDE, [], { mode: 'high', now: NOW, zone: 'Etc/GMT+7' })).toEqual({ out: 'model-h1 max claude\n', err: '', code: 0 });
    expect(renderRoute(LINES, CLAUDE, ['claude'], { mode: 'high', now: NOW, zone: 'Etc/GMT+7' })).toEqual({ out: 'none\n', err: '', code: 1 });
  });

  it('rejects a route mode it does not know', () => {
    const request = { mode: 'bogus', now: NOW, zone: 'UTC' } as unknown as RouteRequest;
    expect(() => renderRoute(LINES, [], [], request)).toThrow('Unexpected route mode');
  });

  it('prints a routes file fault on stderr only, with exit code 2', () => {
    expect(renderRoutesFault({ path: '/tmp/r/nope.json', problem: 'cannot be read' })).toEqual({ out: '', err: 'dandelion: routes file /tmp/r/nope.json: cannot be read\n', code: 2 });
  });

  describe('with why', () => {
    const SOON = '2026-09-15T03:00:00.000Z';
    const LATER = '2026-09-20T00:00:00.000Z';

    function usage(id: string, ...windows: [string, 'rolling' | 'weekly', number, string?][]): ProviderUsage {
      return { id, displayName: id, fetchedAt: NOW, status: 'ok', windows: windows.map(([label, kind, usedPct, resetsAt]) => ({ label, kind, usedPct, ...(resetsAt === undefined ? {} : { resetsAt }) })) };
    }

    const DOWN: ProviderUsage = { id: 'junie', displayName: 'junie', fetchedAt: NOW, windows: [], status: 'unavailable', reason: 'down' };
    const why = (usages: ProviderUsage[], ineligible: string[], mode: 'headroom' | 'high') => renderRoute(LINES, usages, ineligible, { mode, now: NOW, zone: 'Etc/GMT+7', why: true });

    it('names the evaporating window and its local reset time', () => {
      const usages = [usage('kimi', ['weekly', 'weekly', 59, SOON]), usage('claude', ['weekly', 'weekly', 10, LATER])];
      expect(why(usages, [], 'headroom')).toEqual({ out: 'model-d max kimi\nevaporation: kimi weekly 41% left resets 20:00 before midnight\nunavailable: claude-work, claude-animus, agy, grok, codex, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n', err: '', code: 0 });
    });

    it('leads with headroom when the only evaporating-looking weekly is fully used', () => {
      const usages = [usage('claude', ['session', 'rolling', 10], ['weekly', 'weekly', 100, SOON]), usage('agy', ['rolling', 'rolling', 0], ['weekly', 'weekly', 0, LATER])];
      expect(why(usages, [], 'headroom').out.split('\n')[0]).toBe('model-c high agy');
      expect(why(usages, [], 'headroom').out.split('\n')[1]).toMatch(/^headroom:/);
    });

    it('names the binding headroom, the other accounts and every skipped account', () => {
      const usages = [usage('claude', ['weekly', 'weekly', 37, LATER]), usage('claude-work', ['session', 'rolling', 92], ['weekly', 'weekly', 10, LATER]), usage('agy', ['weekly', 'weekly', 78, LATER]), usage('grok', ['weekly', 'weekly', 1, LATER]), DOWN];
      expect(why(usages, ['grok'], 'headroom').out).toBe(
        'model-a high claude\nheadroom: claude binding 63% left (agy 22%)\ntripped: claude-work (session 92%); ineligible: grok; unavailable: claude-animus, kimi, codex, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n'
      );
    });

    it('omits the others when the chosen account stands alone and the skipped line when nothing was skipped', () => {
      const all = ['claude', 'claude-work', 'claude-animus', 'agy', 'kimi', 'grok', 'codex', 'codex-animus', 'cursor', 'junie', 'hermes'].map((id) => usage(id, ['weekly', 'weekly', 50, LATER]));
      const kilo: ProviderUsage = { id: 'kilo', displayName: 'kilo', fetchedAt: NOW, status: 'ok', windows: [], balance: { amount: 14.15, currency: '$' } };
      expect(why([all[0]], [], 'headroom').out).toContain('headroom: claude binding 50% left\n');
      expect(why([...all, kilo], [], 'headroom').out).toBe('model-a high claude\nheadroom: claude binding 50% left (claude-work 50%, claude-animus 50%, agy 50%, kimi 50%, grok 50%, codex 50%, codex-animus 50%, cursor 50%, junie 50%, hermes 50%)\n');
    });

    it('uses Kilo only as the dollar-balance fallback and explains the strict floor', () => {
      const kilo = (amount: number, id = 'kilo'): ProviderUsage => ({ id, displayName: id, fetchedAt: NOW, status: 'ok', windows: [], balance: { amount, currency: '$' } });
      expect(why([kilo(14.15)], [], 'headroom').out).toBe('deepseek/deepseek-v4.1-flash-1017 max kilo\nbalance: kilo $14.15 available; launch requires a fresh balance above $10.00\nunavailable: claude, claude-work, claude-animus, agy, kimi, grok, codex, codex-animus, cursor, junie, hermes\n');
      expect(why([kilo(10)], [], 'headroom').out).toContain('unavailable: claude, claude-work, claude-animus, agy, kimi, grok, codex, codex-animus, cursor, junie, hermes, kilo (balance $10.00; requires dollar balance above $10.00)\n');
      expect(why([kilo(14.15), usage('claude', ['weekly', 'weekly', 50, LATER])], [], 'headroom').out).toContain('model-a high claude\nheadroom:');
      expect(why([kilo(14.15)], [], 'high').out).toBe('none\nnone: no chain entry is open\nskipped: rank 1 fable no open account; rank 2 codex no open account; rank 3 cursor no open account; rank 4 opus no open account; rank 5 grok no open account; rank 6 agy no open account\n');
      const teamLines: RouteLines = {
        ...LINES,
        accounts: [...LINES.accounts, { id: 'kilo-team', driver: 'kilo' }],
        route: { ...LINES.route, 'kilo-team': { standard: 'vendor/model-k max', max: 'vendor/model-k max' } }
      };
      expect(renderRoute(teamLines, [kilo(14.15, 'kilo-team')], [], { mode: 'headroom', now: NOW, zone: 'Etc/GMT+7', why: true }).out).toContain('balance: kilo-team $14.15 available; launch requires a fresh balance above $10.00\n');
      expect(renderRoute(teamLines, [kilo(10, 'kilo-team')], [], { mode: 'headroom', now: NOW, zone: 'Etc/GMT+7', why: true }).out).toContain('kilo-team (balance $10.00; requires dollar balance above $10.00)');
    });

    it('lists the skipped accounts when nothing can be routed', () => {
      const usages = [usage('claude', ['session', 'rolling', 90])];
      expect(why(usages, [], 'headroom')).toEqual({
        out: 'none\nnone: no account can take the work\ntripped: claude (session 90%); unavailable: claude-work, claude-animus, agy, kimi, grok, codex, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n',
        err: '',
        code: 1
      });
    });

    it('says when each tripped account comes back, also when nothing is routable', () => {
      const work = usage('claude-work', ['session', 'rolling', 92, SOON], ['other', 'rolling', 95, LATER]);
      const bare = usage('claude', ['session', 'rolling', 91]);
      const past = usage('agy', ['session', 'rolling', 91, '2026-09-14T00:00:00.000Z']);
      expect(why([work, bare, past], [], 'headroom')).toEqual({
        out: 'none\nnone: no account can take the work\ntripped: claude (session 91%), claude-work (other 95%, back Sat 17:00), agy (session 91%); unavailable: claude-animus, kimi, grok, codex, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n',
        err: '',
        code: 1
      });
    });

    it('lists accounts at their limit ahead of tripped ones, with the limit and when they come back', () => {
      const lines: RouteLines = { ...LINES, accounts: LINES.accounts.map((account) => (account.id === 'claude-animus' ? { ...account, limit: 75 } : account)) };
      const usages = [usage('claude-animus', ['session', 'rolling', 10], ['weekly', 'weekly', 76, LATER]), usage('claude-work', ['session', 'rolling', 92]), usage('agy', ['weekly', 'weekly', 30, LATER])];
      expect(renderRoute(lines, usages, [], { mode: 'headroom', now: NOW, zone: 'Etc/GMT+7', why: true }).out).toBe(
        'model-c high agy\nheadroom: agy binding 70% left\nlimited: claude-animus (weekly 76%, limit 75%, back Sat 17:00); tripped: claude-work (session 92%); unavailable: claude, kimi, grok, codex, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n'
      );
      expect(renderRoute(lines, usages, [], { mode: 'high', now: NOW, zone: 'Etc/GMT+7', why: true }).out).toBe(
        'model-c high agy\nrank 6 agy on agy: gating 30% used\nskipped: rank 1 fable tripped at 92%; rank 2 codex no open account; rank 3 cursor no open account; rank 4 opus tripped at 92%; rank 5 grok no open account; limited: claude-animus (weekly 76%, limit 75%, back Sat 17:00)\n'
      );
      expect(renderRoute(lines, [usage('claude-animus', ['weekly', 'weekly', 80])], [], { mode: 'high', now: NOW, zone: 'Etc/GMT+7', why: true }).out.split('\n')[2]).toMatch(/; limited: claude-animus \(weekly 80%, limit 75%\)$/);
      expect(renderRoute(lines, [usage('claude', ['session', 'rolling', 5]), usage('claude-animus', ['weekly', 'weekly', 80])], [], { mode: 'high', now: NOW, zone: 'Etc/GMT+7', why: true }).out).toBe(
        'model-h1 max claude\nrank 1 fable on claude: gating 5% used\nlimited: claude-animus (weekly 80%, limit 75%)\n'
      );
    });

    it('lists a blocked account first, with its local back time, and skips it on both routes', () => {
      const blocked = [{ id: 'claude-work', until: '2026-09-15T00:00:00.000Z' }];
      const usages = [usage('claude-work', ['session', 'rolling', 0], ['weekly', 'weekly', 98, SOON]), usage('codex', ['weekly', 'weekly', 30, LATER]), usage('claude', ['session', 'rolling', 92])];
      const request = { now: NOW, zone: 'Etc/GMT+7', why: true, blocked };
      expect(renderRoute(LINES, usages, [], { ...request, mode: 'headroom' }).out).toBe(
        'model-i high codex\nheadroom: codex binding 70% left\nblocked: claude-work (hit its limit, back 17:00); tripped: claude (session 92%); unavailable: claude-animus, agy, kimi, grok, codex-animus, cursor, junie, hermes, kilo (balance unavailable)\n'
      );
      expect(renderRoute(LINES, usages, [], { ...request, mode: 'high' }).out).toBe(
        'model-i xhigh codex\nrank 2 codex on codex: gating 30% used\nskipped: rank 1 fable tripped at 92%; blocked: claude-work (hit its limit, back 17:00)\n'
      );
      expect(renderRoute(LINES, [usages[0]], [], { ...request, mode: 'high', why: false })).toEqual({ out: 'none\n', err: '', code: 1 });
      expect(renderRoute(LINES, [usages[0]], [], { ...request, mode: 'headroom', why: false })).toEqual({ out: 'none\n', err: '', code: 1 });
      expect(renderRoute(LINES, [usages[0]], [], { ...request, mode: 'headroom', why: false, blocked: [] }).out).toBe('model-a max claude-work\n');
    });

    it('lists blocked chain accounts on their own line when no rank was skipped', () => {
      const blocked = [{ id: 'claude-work', until: '2026-09-15T00:00:00.000Z' }];
      expect(renderRoute(LINES, [usage('claude', ['session', 'rolling', 5])], [], { mode: 'high', now: NOW, zone: 'Etc/GMT+7', why: true, blocked }).out).toBe(
        'model-h1 max claude\nrank 1 fable on claude: gating 5% used\nblocked: claude-work (hit its limit, back 17:00)\n'
      );
    });

    it('shows a month and day for a back time six or more days away', () => {
      const far = usage('claude', ['session', 'rolling', 92, '2026-09-25T04:00:00.000Z']);
      expect(why([far], [], 'headroom').out).toContain('tripped: claude (session 92%, back Sep 24 21:00)');
    });

    it('names the winning rank and why each higher rank was skipped', () => {
      const usages = [usage('claude', ['session', 'rolling', 95], ['weekly fable', 'weekly', 10]), usage('grok', ['credits', 'weekly', 30])];
      expect(why(usages, [], 'high')).toEqual({
        out: 'model-e xhigh grok\nrank 5 grok on grok: gating 30% used\nskipped: rank 1 fable tripped at 95%; rank 2 codex no open account; rank 3 cursor no open account; rank 4 opus tripped at 95%\n',
        err: '',
        code: 0
      });
    });

    it('says nothing was skipped by leaving the line out when rank 1 wins', () => {
      expect(why([usage('claude', ['session', 'rolling', 5])], [], 'high').out).toBe('model-h1 max claude\nrank 1 fable on claude: gating 5% used\n');
    });

    it('counts an ineligible provider as no open account for its rank', () => {
      expect(why([usage('claude', ['session', 'rolling', 5])], ['claude'], 'high')).toEqual({
        out: 'none\nnone: no chain entry is open\nskipped: rank 1 fable no open account; rank 2 codex no open account; rank 3 cursor no open account; rank 4 opus no open account; rank 5 grok no open account; rank 6 agy no open account\n',
        err: '',
        code: 1
      });
    });

    it('lists every rank when the chain is empty', () => {
      expect(why([], [], 'high')).toEqual({
        out: 'none\nnone: no chain entry is open\nskipped: rank 1 fable no open account; rank 2 codex no open account; rank 3 cursor no open account; rank 4 opus no open account; rank 5 grok no open account; rank 6 agy no open account\n',
        err: '',
        code: 1
      });
    });

    it('rejects a route mode it does not know', () => {
      const request = { mode: 'bogus', now: NOW, zone: 'UTC', why: true } as unknown as RouteRequest;
      expect(() => renderRoute(LINES, [], [], request)).toThrow('Unexpected route mode');
    });
  });
});


const SNAPSHOT_LINES: RouteLines = {
  accounts: [
    { id: 'claude', driver: 'claude' },
    { id: 'agy', driver: 'agy' }
  ],
  route: {
    claude: { standard: 'model-a high', max: 'model-a max' },
    agy: { standard: 'model-c high', max: 'model-c max' }
  },
  high: { fable: 'model-h1 max', opus: 'model-a max' }
};
const GOOD: Routes = { lines: SNAPSHOT_LINES };
const SNAPSHOT_NOW = '2026-09-14T20:00:00.000Z';
const REQUEST = { now: SNAPSHOT_NOW, zone: 'UTC' };

const SNAPSHOT_USAGES: ProviderUsage[] = [
  {
    id: 'claude',
    displayName: 'claude',
    planLabel: 'personal',
    captionSuffix: 'hidden',
    fetchedAt: SNAPSHOT_NOW,
    status: 'ok',
    windows: [
      { label: 'weekly', kind: 'weekly', usedPct: 50, resetsAt: '2026-09-15T03:00:00.000Z' },
      { label: 'session', kind: 'rolling', usedPct: 10 }
    ]
  },
  { id: 'agy', displayName: 'agy', fetchedAt: SNAPSHOT_NOW, status: 'unavailable', windows: [], reason: 'agy is not installed' },
  { id: 'kilo', displayName: 'kilo', fetchedAt: SNAPSHOT_NOW, status: 'ok', windows: [], balance: { amount: 12.3, currency: 'USD' }, snapshotAt: '2026-09-14T19:00:00.000Z', note: 'fresh' }
];

function parsed(routes: Routes, ineligible: string[] = []) {
  const text = renderSnapshot(routes, SNAPSHOT_USAGES, ineligible, REQUEST);
  expect(text).not.toContain('\n');
  return JSON.parse(text);
}

describe('renderSnapshot', () => {
  it('prints whole-number usedPct for fractional probe values', () => {
    const usages: ProviderUsage[] = [
      { id: 'cursor', displayName: 'cursor', fetchedAt: SNAPSHOT_NOW, status: 'ok', windows: [{ label: 'total', kind: 'weekly', usedPct: 89.5 }, { label: 'auto', kind: 'weekly', usedPct: 99.6 }] }
    ];
    const windows = JSON.parse(renderSnapshot({ lines: LINES }, usages, [], REQUEST)).providers[0].windows;
    expect(windows.map((window: { usedPct: number }) => window.usedPct)).toEqual([90, 100]);
  });

  it('lists every provider in order with only the fields it has', () => {
    expect(parsed(GOOD).providers).toEqual([
      {
        id: 'claude',
        displayName: 'claude',
        status: 'ok',
        planLabel: 'personal',
        eligible: true,
        windows: [
          { label: 'weekly', kind: 'weekly', usedPct: 50, resetsAt: '2026-09-15T03:00:00.000Z' },
          { label: 'session', kind: 'rolling', usedPct: 10 }
        ],
        fetchedAt: SNAPSHOT_NOW
      },
      { id: 'agy', displayName: 'agy', status: 'unavailable', eligible: true, windows: [], reason: 'agy is not installed', fetchedAt: SNAPSHOT_NOW },
      {
        id: 'kilo',
        displayName: 'kilo',
        status: 'ok',
        eligible: true,
        windows: [],
        balance: { amount: 12.3, currency: 'USD' },
        snapshotAt: '2026-09-14T19:00:00.000Z',
        note: 'fresh',
        fetchedAt: SNAPSHOT_NOW
      }
    ]);
    expect(parsed(GOOD).generatedAt).toBe(SNAPSHOT_NOW);
  });

  it('marks eligible false exactly for the ineligible providers', () => {
    expect(parsed(GOOD, ['agy']).providers.map((entry: { eligible: boolean }) => entry.eligible)).toEqual([true, false, true]);
  });

  it.each([['UTC'], ['Etc/GMT+7']])('carries the lines route and route --high print in %s, without the newline', (zone) => {
    const text = JSON.parse(renderSnapshot(GOOD, SNAPSHOT_USAGES, [], { now: SNAPSHOT_NOW, zone }));
    const request = { now: SNAPSHOT_NOW, zone };
    expect(text.route).toBe(renderRoute(SNAPSHOT_LINES, SNAPSHOT_USAGES, [], { mode: 'headroom', ...request }).out.slice(0, -1));
    expect(text.routeHigh).toBe(renderRoute(SNAPSHOT_LINES, SNAPSHOT_USAGES, [], { mode: 'high', ...request }).out.slice(0, -1));
  });

  it('carries the routes a blocked account is skipped on, as route prints them', () => {
    const blocked = [{ id: 'claude', until: '2026-09-15T00:00:00.000Z' }];
    const text = JSON.parse(renderSnapshot(GOOD, SNAPSHOT_USAGES, [], { ...REQUEST, blocked }));
    expect([text.route, text.routeHigh]).toEqual(['none', 'none']);
    expect(text.providers[0].eligible).toBe(true);
  });

  it('carries none when nothing routes', () => {
    const text = JSON.parse(renderSnapshot(GOOD, [], [], REQUEST));
    expect([text.route, text.routeHigh]).toEqual(['none', 'none']);
  });

  it('nulls both routes and names the problem when the routes file is bad', () => {
    const snapshot = parsed({ fault: { path: '/x/routes.json', problem: 'is not valid JSON' } });
    expect([snapshot.route, snapshot.routeHigh, snapshot.routesError]).toEqual([null, null, '/x/routes.json: is not valid JSON']);
    expect(snapshot.providers).toHaveLength(3);
    expect(parsed(GOOD)).not.toHaveProperty('routesError');
  });

  it.each([
    ['on pace', { label: '5h', kind: 'rolling', usedPct: 60, resetsAt: '2026-09-14T23:00:00.000Z' }, '2026-09-14T21:20:00.000Z'],
    ['unknown length', { label: 'mystery', kind: 'weekly', usedPct: 60, resetsAt: '2026-09-14T23:00:00.000Z' }, undefined],
    ['no reset', { label: '5h', kind: 'rolling', usedPct: 60 }, undefined],
    ['unused', { label: '5h', kind: 'rolling', usedPct: 0, resetsAt: '2026-09-14T23:00:00.000Z' }, undefined],
    ['full', { label: '5h', kind: 'rolling', usedPct: 100, resetsAt: '2026-09-14T23:00:00.000Z' }, undefined],
    ['past reset', { label: '5h', kind: 'rolling', usedPct: 60, resetsAt: '2026-09-14T19:00:00.000Z' }, undefined],
    ['too early', { label: '5h', kind: 'rolling', usedPct: 60, resetsAt: '2026-09-15T00:50:00.000Z' }, undefined],
    ['not on pace', { label: '5h', kind: 'rolling', usedPct: 10, resetsAt: '2026-09-14T23:00:00.000Z' }, undefined]
  ] as const)('projectedFullAt for %s window', (_name, window, expected) => {
    const usage: ProviderUsage = { id: 'claude', displayName: 'claude', fetchedAt: SNAPSHOT_NOW, status: 'ok', windows: [window] };
    const entry = JSON.parse(renderSnapshot(GOOD, [usage], [], REQUEST)).providers[0].windows[0];
    expect(entry.projectedFullAt).toBe(expected);
    expect('projectedFullAt' in entry).toBe(expected !== undefined);
  });
});

describe('renderLine', () => {
  const ok = (id: string, ...used: number[]): ProviderUsage => ({ id, displayName: id, fetchedAt: NOW, status: 'ok', windows: used.map((usedPct) => ({ label: 'w', kind: 'weekly', usedPct })) });
  const failed: ProviderUsage = { id: 'agy', displayName: 'agy', fetchedAt: NOW, status: 'error', reason: 'boom', windows: [] };
  const balanceOnly: ProviderUsage = { id: 'kilo', displayName: 'kilo', fetchedAt: NOW, status: 'ok', balance: { amount: 5, currency: 'USD' }, windows: [] };
  const request = { now: NOW, zone: 'UTC' };
  const routes: Routes = { lines: LINES };

  it('lists the worst rounded used percent of each ok provider with windows, then the route', () => {
    const usages = [ok('claude', 40, 62.6), ok('kimi', 12), failed, ok('grok', 0), balanceOnly];
    expect(renderLine(routes, usages, [], request)).toBe(`claude 63% · kimi 12% · grok 0% → ${renderRoute(LINES, usages, [], { mode: 'headroom', ...request }).out}`);
  });

  it('keeps ineligible providers as segments but routes without them', () => {
    expect(renderLine(routes, CLAUDE, ['claude'], request)).toBe('claude 50% → none\n');
  });

  it('routes around a blocked account but keeps it as a segment', () => {
    expect(renderLine(routes, CLAUDE, [], { ...request, blocked: [{ id: 'claude', until: '2026-09-15T00:00:00.000Z' }] })).toBe('claude 50% → none\n');
  });

  it('ends with none and leaves out the segments when nothing is listed', () => {
    expect(renderLine(routes, [failed, balanceOnly], [], request)).toBe('→ none\n');
  });

  it('says routes file error for a bad routes file', () => {
    expect(renderLine({ fault: { path: '/x', problem: 'bad' } }, CLAUDE, [], request)).toBe('claude 50% → routes file error\n');
  });
});

describe('renderWaybar', () => {
  const ok = (id: string, ...used: number[]): ProviderUsage => ({ id, displayName: id, fetchedAt: NOW, status: 'ok', windows: used.map((usedPct) => ({ label: 'w', kind: 'weekly', usedPct })) });
  const failed: ProviderUsage = { id: 'agy', displayName: 'agy', fetchedAt: NOW, status: 'error', reason: 'boom', windows: [] };
  const request = { now: NOW, zone: 'UTC' };
  const routes: Routes = { lines: LINES };
  const parsed = (usages: ProviderUsage[], given: Routes = routes) => JSON.parse(renderWaybar(given, usages, [], request));

  it('reports the worst percent, its class, one tooltip line per listed provider and the route', () => {
    const usages = [ok('claude', 40, 62.6), failed, ok('kimi', 12)];
    const out = renderWaybar(routes, usages, [], request);
    expect(out.endsWith('\n')).toBe(true);
    expect(out).not.toContain('\x1b');
    expect(JSON.parse(out)).toEqual({
      text: renderRoute(LINES, usages, [], { mode: 'headroom', ...request }).out.trimEnd(),
      tooltip: 'claude 63%\nkimi 12%',
      class: 'warm',
      percentage: 63
    });
  });

  it.each([
    [49, 'calm'],
    [50, 'warm'],
    [79, 'warm'],
    [80, 'hot'],
    [94, 'hot'],
    [95, 'critical'],
    [100, 'critical']
  ])('classes %i%% as %s', (used, expected) => {
    expect(parsed([ok('claude', used)])).toMatchObject({ percentage: used, class: expected });
  });

  it('routes around a blocked account', () => {
    expect(JSON.parse(renderWaybar(routes, CLAUDE, [], { ...request, blocked: [{ id: 'claude', until: '2026-09-15T00:00:00.000Z' }] })).text).toBe('none');
  });

  it('is calm at 0 with an empty tooltip and none when no provider is listed', () => {
    expect(parsed([failed])).toEqual({ text: 'none', tooltip: '', class: 'calm', percentage: 0 });
  });

  it('says routes file error for a bad routes file', () => {
    expect(parsed(CLAUDE, { fault: { path: '/x', problem: 'bad' } }).text).toBe('routes file error');
  });
});

describe('renderAccounts', () => {
  const sample = [
    { id: 'codex-team', driver: 'codex' as const, home: '~/.codex-team', limit: 25, swarm: false },
    { id: 'claude', driver: 'claude' as const },
    { id: 'kilo-team', driver: 'kilo' as const, swarm: true }
  ];

  it('prints plain lines with home only when set, in file order', () => {
    expect(renderAccounts(sample, false)).toEqual({
      out: 'codex-team codex ~/.codex-team\nclaude claude\nkilo-team kilo\n',
      err: '',
      code: 0
    });
  });

  it('prints one JSON line with exact keys and normalized null/boolean fields', () => {
    const result = renderAccounts(sample, true);
    expect(result.err).toBe('');
    expect(result.code).toBe(0);
    expect(result.out.endsWith('\n')).toBe(true);
    expect(result.out.slice(0, -1)).not.toContain('\n');
    const body = JSON.parse(result.out);
    expect(Object.keys(body)).toEqual(['accounts']);
    expect(body.accounts).toStrictEqual([
      { id: 'codex-team', driver: 'codex', home: '~/.codex-team', limit: 25, swarm: false },
      { id: 'claude', driver: 'claude', home: null, limit: null, swarm: true },
      { id: 'kilo-team', driver: 'kilo', home: null, limit: null, swarm: true }
    ]);
    for (const entry of body.accounts) expect(Object.keys(entry)).toEqual(['id', 'driver', 'home', 'limit', 'swarm']);
  });
});
