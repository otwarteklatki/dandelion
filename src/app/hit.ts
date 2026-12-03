import { tokenize, valuesOf, type Tokens } from './args.ts';

export type HitArgs = { account: string; output?: string };

type Parsed = { args: HitArgs; problem?: undefined } | { args?: undefined; problem: string };

const GRAMMAR = { switches: [], valued: ['--output'] };

function positionalProblem({ positionals }: Tokens): string | undefined {
  if (positionals.length === 0) return 'missing <account>';
  return positionals.length > 1 ? `unexpected argument ${positionals[1]}` : undefined;
}

export function parseHitArgs(args: string[]): Parsed {
  const tokens = tokenize(args, GRAMMAR);
  const problem = tokens.problems[0] ?? positionalProblem(tokens);
  return problem === undefined ? { args: { account: tokens.positionals[0], output: valuesOf(tokens, '--output').at(-1) } } : { problem };
}

export function hitAccountProblem({ account }: HitArgs, accountIds: readonly string[]): string | undefined {
  return accountIds.includes(account) ? undefined : `unknown account ${account}`;
}
