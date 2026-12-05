'use strict';

const CLOSING_KEYWORD_PATTERN =
  /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b\s*:?\s+(?:[\w.-]+\/[\w.-]+)?#\d+/i;

// SBI を片付ける PR は Closes、PBI は Refs。閉じない宣言は使わない決まりなので、見つけたら落とす。
const REFS_PATTERN = /^\s*Refs:?\s+(?:[\w.-]+\/[\w.-]+)?#\d+/im;
const FORBIDDEN_OPT_OUT_PATTERN = /^\s*(?:No-Close\s*:|KEEP\s+OPEN\b)/im;

function stripComments(rawBody) {
  return (rawBody || '').replace(/<!--[\s\S]*?-->/g, '');
}

function hasForbiddenOptOut(rawBody) {
  return FORBIDDEN_OPT_OUT_PATTERN.test(stripComments(rawBody));
}

function hasValidReference(rawBody) {
  const body = stripComments(rawBody);
  if (FORBIDDEN_OPT_OUT_PATTERN.test(body)) return false;
  return CLOSING_KEYWORD_PATTERN.test(body) || REFS_PATTERN.test(body);
}

module.exports = {
  hasValidReference,
  hasForbiddenOptOut,
  CLOSING_KEYWORD_PATTERN,
  REFS_PATTERN,
  FORBIDDEN_OPT_OUT_PATTERN,
};

