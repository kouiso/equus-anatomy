'use strict';

// WHY: pr-closes-check と writing-format-check が別々に同じ正規表現を持つと、
// 片方だけ直して食い違う（#342 で実際に起きた）。参照の受理規則はここ 1 か所に置く。
// 対象は PR 本文の「Closes #番号」のような形が決まった文字列だけで、自由文の意味判定ではない。

const CLOSING_KEYWORD_PATTERN =
  /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b\s*:?\s+(?:[\w.-]+\/[\w.-]+)?#\d+/i;

// PBI は閉じずに Refs で参照する。箇条書き（- Refs #1）と別リポ（owner/repo#1）も受理する。
const REFS_PATTERN = /^\s*(?:[-*+]\s+)?Refs:?\s+(?:[\w.-]+\/[\w.-]+)?#\d+/im;

// 閉じない宣言は使わない決まり。箇条書き・引用・強調・括弧の中・行の途中も拾う。
// 説明文で名前を挙げるだけ（`No-Close` のようにコード書式で囲む）は拾わない。
const FORBIDDEN_OPT_OUT_PATTERN = /(?:^|[\s>*_(-])(?:No-?Close\s*(?::|#\d)|KEEP\s+OPEN\b)/im;

const COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

function stripComments(rawBody) {
  return (rawBody || '').replace(COMMENT_PATTERN, '');
}

function hasForbiddenOptOut(rawBody) {
  return FORBIDDEN_OPT_OUT_PATTERN.test(stripComments(rawBody));
}

function hasIssueReference(text) {
  return CLOSING_KEYWORD_PATTERN.test(text) || REFS_PATTERN.test(text);
}

module.exports = {
  CLOSING_KEYWORD_PATTERN,
  REFS_PATTERN,
  FORBIDDEN_OPT_OUT_PATTERN,
  stripComments,
  hasForbiddenOptOut,
  hasIssueReference,
};
