'use strict';

// WHY: workflow_run の relay は書き込み権限を持つ。起動元は PR 側のコードで動くので、
// payload.pull_requests や artifact は信用せず、head のリポとブランチから API で引き直す。
// head の指定は絞り込みの手がかりにすぎず、返ってきた PR は下でもう一度確かめる。

async function openPrsFromRun({ github, owner, repo, run }) {
  const headRepo = run?.head_repository;
  const branch = run?.head_branch;
  if (run?.event !== 'pull_request') return [];
  if (!headRepo?.id || !headRepo.owner?.login) return [];
  if (typeof branch !== 'string' || !branch) return [];

  const prs = await github.paginate(github.rest.pulls.list, {
    owner,
    repo,
    state: 'open',
    head: `${headRepo.owner.login}:${branch}`,
    per_page: 100,
  });

  // 同じブランチから base 違いの PR が複数出ることがあるので、該当は全部返す。
  return prs.filter(
    (pr) =>
      Number.isInteger(pr.number) &&
      pr.number > 0 &&
      pr.state === 'open' &&
      !pr.draft &&
      Boolean(pr.user) &&
      pr.user.type !== 'Bot' &&
      pr.base?.repo?.full_name === `${owner}/${repo}` &&
      pr.head?.repo?.id === headRepo.id &&
      pr.head.ref === branch,
  );
}

module.exports = { openPrsFromRun };
