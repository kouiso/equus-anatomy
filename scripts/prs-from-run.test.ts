import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

type Run = Record<string, unknown>;
type Pr = Record<string, unknown>;

const { openPrsFromRun } = require('../.github/script/prs-from-run.js') as {
  openPrsFromRun: (input: { github: unknown; owner: string; repo: string; run: unknown }) => Promise<Pr[]>;
};

const RUN: Run = {
  event: 'pull_request',
  head_branch: 'feat/x',
  head_repository: { id: 20, owner: { login: 'forker' } },
};

function pr(over: Pr = {}): Pr {
  return {
    number: 7,
    state: 'open',
    draft: false,
    user: { type: 'User' },
    base: { repo: { full_name: 'acme/app' } },
    head: { ref: 'feat/x', repo: { id: 20 } },
    ...over,
  };
}

function fakeGithub(prs: Pr[]) {
  const calls: unknown[] = [];
  const list = async (params: unknown) => {
    calls.push(params);
    return { data: prs };
  };
  return {
    calls,
    github: {
      rest: { pulls: { list } },
      paginate: async (fn: typeof list, params: unknown) => (await fn(params)).data,
    },
  };
}

async function resolve(prs: Pr[], run: unknown = RUN) {
  const fake = fakeGithub(prs);
  const found = await openPrsFromRun({ github: fake.github, owner: 'acme', repo: 'app', run });
  return { found, calls: fake.calls };
}

describe('prs-from-run', () => {
  it('fork の head を owner:branch で引き直す', async () => {
    const { found, calls } = await resolve([pr()]);
    expect(found.map((p) => p.number)).toEqual([7]);
    expect(calls).toEqual([{ owner: 'acme', repo: 'app', state: 'open', head: 'forker:feat/x', per_page: 100 }]);
  });

  it('base 違いの複数 PR をすべて返す', async () => {
    const base = (ref: string) => ({ ref, repo: { full_name: 'acme/app' } });
    const { found } = await resolve([pr({ base: base('main') }), pr({ number: 8, base: base('release') })]);
    expect(found.map((p) => p.number)).toEqual([7, 8]);
  });

  it('payload.pull_requests は使わない', async () => {
    const { found } = await resolve([], { ...RUN, pull_requests: [{ number: 999 }] });
    expect(found).toEqual([]);
  });

  it.each([
    ['event が pull_request でない', { ...RUN, event: 'push' }],
    ['head_repository が無い', { ...RUN, head_repository: null }],
    ['head_repository.id が無い', { ...RUN, head_repository: { owner: { login: 'forker' } } }],
    ['head_repository.owner が無い', { ...RUN, head_repository: { id: 20 } }],
    ['head_branch が空', { ...RUN, head_branch: '' }],
    ['head_branch が文字列でない', { ...RUN, head_branch: null }],
    ['payload が無い', undefined],
  ])('%s: API を呼ばず空', async (_name, run) => {
    const { found, calls } = await resolve([pr()], run === undefined ? null : run);
    expect(found).toEqual([]);
    expect(calls).toEqual([]);
  });

  it.each([
    ['number が 0', { number: 0 }],
    ['number が小数', { number: 1.5 }],
    ['number が文字列', { number: '7' }],
    ['closed', { state: 'closed' }],
    ['draft', { draft: true }],
    ['bot 作成', { user: { type: 'Bot' } }],
    ['user が無い', { user: null }],
    ['base が別リポ', { base: { repo: { full_name: 'other/app' } } }],
    ['削除済み fork（head.repo が null）', { head: { ref: 'feat/x', repo: null } }],
    ['head のリポが違う', { head: { ref: 'feat/x', repo: { id: 21 } } }],
    ['head のブランチが違う', { head: { ref: 'feat/y', repo: { id: 20 } } }],
  ])('%s の PR は返さない', async (_name, over) => {
    const { found } = await resolve([pr(over), pr({ number: 9 })]);
    expect(found.map((p) => p.number)).toEqual([9]);
  });
});
