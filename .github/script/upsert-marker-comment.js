'use strict';

// WHY: 目印つきコメントは issue/PR ごとに 1 件だけ置き、同じ場所を書き換える。
// コメントが 100 件を超えても見つけられるように全ページを読む。
async function upsertMarkerComment({ github, core, owner, repo, number, marker, body }) {
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: number,
    per_page: 100,
  });
  const existing = comments.find((c) => c.user.type === 'Bot' && c.body && c.body.includes(marker));
  if (!existing) {
    await github.rest.issues.createComment({ owner, repo, issue_number: number, body });
    core.info('marker comment created');
    return;
  }
  if (existing.body === body) {
    core.info('marker comment already up to date');
    return;
  }
  await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
  core.info(`comment ${existing.id} updated`);
}

module.exports = { upsertMarkerComment };
