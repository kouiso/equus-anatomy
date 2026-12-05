'use strict';

const {
  CLOSING_KEYWORD_PATTERN,
  REFS_PATTERN,
  FORBIDDEN_OPT_OUT_PATTERN,
  stripComments,
  hasForbiddenOptOut,
  hasIssueReference,
} = require('./closes-patterns.js');

// SBI を片付ける PR は Closes、PBI は Refs。閉じない宣言は使わない決まりなので、見つけたら落とす。
function hasValidReference(rawBody) {
  if (hasForbiddenOptOut(rawBody)) return false;
  return hasIssueReference(stripComments(rawBody));
}

module.exports = {
  hasValidReference,
  hasForbiddenOptOut,
  CLOSING_KEYWORD_PATTERN,
  REFS_PATTERN,
  FORBIDDEN_OPT_OUT_PATTERN,
};
