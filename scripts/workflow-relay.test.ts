import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootRequire = createRequire(path.join(root, 'package.json'));
const dir = path.join(root, '.github/workflows');

type Step = { uses?: string; run?: string; with?: { script?: string; ref?: string; repository?: string } };
type Job = { if?: string; permissions?: unknown; steps?: Step[] };
type Workflow = {
  name?: string;
  on: string | string[] | Record<string, unknown>;
  permissions?: unknown;
  concurrency?: { group?: string };
  jobs: Record<string, Job>;
};

const load = (file: string): Workflow => parse(readFileSync(path.join(dir, file), 'utf8')) as Workflow;
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const triggers = (w: Workflow): string[] =>
  typeof w.on === 'string' ? [w.on] : Array.isArray(w.on) ? w.on : Object.keys(w.on);
const steps = (w: Workflow): Step[] => Object.values(w.jobs).flatMap((j) => j.steps ?? []);

const RELAYS = ['writing-format-check.yml', 'pr-auto-labels.yml'];
const DEFAULT_BRANCH = '${{ github.event.repository.default_branch }}';

describe('workflow の静的ガード', () => {
  it('pull_request_target を使う workflow が無い', () => {
    expect(files.filter((f) => triggers(load(f)).includes('pull_request_target'))).toEqual([]);
  });

  it('pr-event.yml は権限もチェックアウトも式展開も持たない', () => {
    const w = load('pr-event.yml');
    expect(triggers(w)).toEqual(['pull_request']);
    expect(w.permissions).toEqual({});
    expect(Object.values(w.jobs).map((j) => j.permissions)).toEqual(Object.values(w.jobs).map(() => undefined));
    expect(steps(w).filter((s) => s.uses)).toEqual([]);
    expect(steps(w).filter((s) => s.run?.includes('${{'))).toEqual([]);
  });

  it('relay が待つ名前は pr-event.yml の name と一致する', () => {
    for (const file of RELAYS) {
      const on = load(file).on as { workflow_run?: { workflows?: string[]; types?: string[] } };
      expect(on.workflow_run, file).toEqual({ workflows: [load('pr-event.yml').name], types: ['completed'] });
    }
  });

  it('workflow_run の workflow は head を取り出さず、script に head を埋め込まない', () => {
    const relays = files.filter((f) => triggers(load(f)).includes('workflow_run'));
    expect(relays).toEqual(expect.arrayContaining(RELAYS));
    for (const file of relays) {
      for (const step of steps(load(file))) {
        if (step.uses?.startsWith('actions/checkout@')) {
          expect(step.with?.ref, file).toBe(DEFAULT_BRANCH);
          expect(step.with?.repository, file).toBeUndefined();
        }
        for (const code of [step.run, step.with?.script]) {
          expect(code ?? '', file).not.toMatch(/\$\{\{[^}]*github\.event\.workflow_run\.head/);
        }
      }
    }
  });

  it('relay の job 条件は bot が起点でも前の実行を残す', () => {
    expect(load('pr-auto-labels.yml').jobs.label?.if).toBe("github.event.workflow_run.event == 'pull_request'");
    expect(load('writing-format-check.yml').jobs.check?.if).toContain('workflow_run');
    expect(load('writing-format-check.yml').jobs.check?.if).not.toContain('workflow_run.actor');
  });

  it('relay の concurrency は issue と PR で別の鍵になる', () => {
    const group = load('writing-format-check.yml').concurrency?.group ?? '';
    expect(group).toContain("format('issue-{0}', github.event.issue.number)");
    expect(group).toContain('github.event.workflow_run.head_repository.id');
    expect(group).toContain('github.event.workflow_run.head_branch');
  });
});

// workflow の `script:` をそのまま取り出し、偽の github などを渡して実行する
type Comment = { id: number; body: string; user: { type: string } };
type Call = [string, Record<string, unknown>];

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<void>;

const RUN = {
  event: 'pull_request',
  head_branch: 'feat/x',
  head_repository: { id: 20, owner: { login: 'forker' } },
  pull_requests: [{ number: 999 }],
};

const pr = (number: number, body: string) => ({
  number,
  body,
  state: 'open',
  draft: false,
  user: { type: 'User' },
  base: { repo: { full_name: 'acme/app' } },
  head: { ref: 'feat/x', repo: { id: 20 } },
});

const GOOD_PR = '## 概要\na\n## 変更内容\nb\n## 関連Issue\nCloses #1';
const OK_COMMENT = '<!-- writing-format-check -->\n**書き方チェック: OK**';

async function runScript(
  file: string,
  input: { eventName: string; payload: unknown; prs?: unknown[]; comments?: Comment[] },
) {
  const script = steps(load(file)).find((s) => s.with?.script)?.with?.script ?? '';
  const calls: Call[] = [];
  const logs: string[] = [];
  const read = (name: string, items: unknown[]) => async (params: Record<string, unknown>) => {
    calls.push([name, params]);
    const size = Number(params.per_page ?? 30);
    const page = Number(params.page ?? 1);
    return { data: items.slice((page - 1) * size, page * size) };
  };
  const write = (name: string) => async (params: Record<string, unknown>) => {
    calls.push([name, params]);
    return { data: {} };
  };
  const github = {
    rest: {
      pulls: {
        list: read('list', input.prs ?? []),
        listFiles: read('listFiles', [{ filename: 'docs/a.md' }]),
      },
      issues: {
        listComments: read('listComments', input.comments ?? []),
        createComment: write('createComment'),
        updateComment: write('updateComment'),
        listLabelsForRepo: read('listLabels', [{ name: 'feature' }, { name: 'documentation' }]),
        addLabels: write('addLabels'),
      },
    },
    paginate: async (fn: (p: Record<string, unknown>) => Promise<{ data: unknown[] }>, params: Record<string, unknown>) => {
      const all: unknown[] = [];
      for (let page = 1; ; page++) {
        const { data } = await fn({ ...params, page });
        all.push(...data);
        if (data.length < Number(params.per_page ?? 30)) return all;
      }
    },
  };
  const context = { eventName: input.eventName, payload: input.payload, repo: { owner: 'acme', repo: 'app' } };
  const core = { info: (m: string) => logs.push(m) };
  await new AsyncFunction('github', 'context', 'core', 'require', 'process', script)(
    github,
    context,
    core,
    rootRequire,
    { env: {} },
  );
  const writes = calls.filter(([name]) => ['createComment', 'updateComment', 'addLabels'].includes(name));
  return { calls, writes, logs };
}

const relay = (prs: unknown[], extra: { comments?: Comment[] } = {}) => ({
  eventName: 'workflow_run',
  payload: { workflow_run: RUN },
  prs,
  ...extra,
});

describe('writing-format-check.yml の script', () => {
  const file = 'writing-format-check.yml';

  it('issue は payload の本文を検査してコメントを作り、PR は引かない', async () => {
    const { calls, writes } = await runScript(file, {
      eventName: 'issues',
      payload: { issue: { number: 3, body: null } },
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]?.[0]).toBe('createComment');
    expect(writes[0]?.[1]).toMatchObject({ owner: 'acme', repo: 'app', issue_number: 3 });
    expect(writes[0]?.[1].body).toContain('**書き方チェック: 未記入あり**');
    expect(writes[0]?.[1].body).toContain('「背景」');
    expect(calls.map(([name]) => name)).not.toContain('list');
  });

  it('relay は API で引いた全 PR に書く', async () => {
    const { writes } = await runScript(file, relay([pr(7, GOOD_PR), pr(8, '')]));
    expect(writes.map(([name, p]) => [name, p.issue_number])).toEqual([
      ['createComment', 7],
      ['createComment', 8],
    ]);
    expect(writes[0]?.[1].body).toBe(OK_COMMENT);
    expect(writes[1]?.[1].body).toContain('未記入あり');
  });

  it('100 件より後のマーカーコメントを更新する', async () => {
    const comments: Comment[] = Array.from({ length: 100 }, (_, id) => ({ id, body: 'x', user: { type: 'User' } }));
    comments.push({ id: 500, body: '<!-- writing-format-check -->\n古い', user: { type: 'Bot' } });
    const { writes } = await runScript(file, relay([pr(7, GOOD_PR)], { comments }));
    expect(writes).toEqual([['updateComment', { owner: 'acme', repo: 'app', comment_id: 500, body: OK_COMMENT }]]);
  });

  it('内容が同じなら書かない', async () => {
    const comments = [{ id: 1, body: OK_COMMENT, user: { type: 'Bot' } }];
    const { writes } = await runScript(file, relay([pr(7, GOOD_PR)], { comments }));
    expect(writes).toEqual([]);
  });

  it('PR が無ければログだけ残す', async () => {
    const { writes, logs } = await runScript(file, relay([]));
    expect(writes).toEqual([]);
    expect(logs.join()).toContain('no open pull request');
  });
});

describe('pr-auto-labels.yml の script', () => {
  const file = 'pr-auto-labels.yml';

  it('API で引いた全 PR に add だけする', async () => {
    const { writes } = await runScript(file, relay([pr(7, ''), pr(8, '')]));
    expect(writes).toEqual([
      ['addLabels', { owner: 'acme', repo: 'app', issue_number: 7, labels: ['feature', 'documentation'] }],
      ['addLabels', { owner: 'acme', repo: 'app', issue_number: 8, labels: ['feature', 'documentation'] }],
    ]);
  });

  it('PR が無ければログだけ残す', async () => {
    const { writes, logs } = await runScript(file, relay([]));
    expect(writes).toEqual([]);
    expect(logs.join()).toContain('no open pull request');
  });

  it('pull_request 以外の run は API を呼ばない', async () => {
    const { calls } = await runScript(file, {
      eventName: 'workflow_run',
      payload: { workflow_run: { ...RUN, event: 'push' } },
    });
    expect(calls).toEqual([]);
  });
});
