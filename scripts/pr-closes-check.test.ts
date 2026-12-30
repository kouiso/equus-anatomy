import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { hasValidReference, hasForbiddenOptOut } = createRequire(import.meta.url)(
  '../.github/script/pr-closes-check.js',
);

describe('pr-closes-check', () => {
  it.each(['Closes #1', '- Closes #1', 'Closes owner/repo#1', 'Refs #1', 'Refs: #1', '- Refs #1', '* Refs owner/repo#1'])(
    '受理する: %s',
    (body) => {
      expect(hasValidReference(body)).toBe(true);
    },
  );

  it.each(['', 'あとで書く', 'Closes #', 'Refs 12', 'Refs#12'])('参照が無い扱い: %s', (body) => {
    expect(hasValidReference(body)).toBe(false);
  });

  it.each([
    'No-Close: x',
    '- No-Close: x',
    '**No-Close:** x',
    '> KEEP OPEN',
    'No-Close #1',
    'KEEP OPEN',
    'Closes #1 (KEEP OPEN)',
    'Closes #1 No-Close: x',
  ])('閉じない宣言は Closes があっても落とす: %s', (declaration) => {
    const body = `Closes #1\n${declaration}`;
    expect(hasForbiddenOptOut(body)).toBe(true);
    expect(hasValidReference(body)).toBe(false);
  });

  it('コード書式で名前を挙げるだけなら落とさない', () => {
    expect(hasValidReference('Closes #1\n`No-Close:` と `KEEP OPEN` は使わない')).toBe(true);
  });

  it('HTML コメントの中は見ない', () => {
    expect(hasValidReference('Closes #1\n<!-- No-Close: x -->')).toBe(true);
  });
});
