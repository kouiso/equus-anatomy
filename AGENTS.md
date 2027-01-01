# AGENTS.md

馬の解剖を層ごとに学ぶアプリ（Expo / React Native。Web は同じコードから `expo export --platform web` で出す）。
このファイルが、開発AI共通のルールの正本です。AI ごとの入口はここを指します。

## 構成

- `src/core/` — 座標計算・当たり判定・ズーム（純 TypeScript。画面に依存しない）
- `src/ui/` `src/app/` — 画面
- `scripts/` — 座標の検査・生成の道具
- `e2e/` — Playwright（Web）。`e2e/tools/` はスクショ取り専用で、既定の実行からは外してある
- `.maestro/` — Maestro の実機・エミュレータ試験
- `.github/ci/run.mjs` — CI とローカルで共通の検証の入口

## 守ること

- 座標には出どころ（`source`: `measured` / `draft`）を必ず持たせる。測った座標と AI が引いた下書きを混ぜない。`pnpm validate:coords` が機械で担保する
- コメントとドキュメントは日本語。コミット件名は英語の Conventional Commits
- `main` へ直接 push しない。ブランチを切って PR を出す
- SBI（作業の単位）を片付ける PR の本文には `Closes #番号`、PBI（仕様の親）には `Refs #番号` を書く。`No-Close`・`KEEP OPEN` のような「閉じない宣言」は書かない。閉じられない事情は SBI の切り方か PR の中身が足りない合図なので、同じ PR の中で埋める
- 秘密情報・認証情報は置かない（CI に secret-scan（gitleaks）がある）
- UI を直したら、直した画面の前後を同じ条件で撮って PR に貼る

## 検証

```bash
pnpm install --frozen-lockfile
pnpm verify        # type-check + lint + 単体 + 座標検査 + e2e
node scripts/check-agent-entrypoints.mjs   # 本ファイルと各 AI の入口のずれを検査
```

## 共通 Skill と各 AI の入口

| 置き場 | 役割 |
|---|---|
| `AGENTS.md`（このファイル） | 共通ルールの正本。Codex・Cursor・GitHub Copilot・Devin が直接読む |
| `CLAUDE.md` | `@AGENTS.md` の 1 行だけ。Claude Code への入口 |
| `.agents/skills/<name>/SKILL.md` | 共通 Skill の正本 |
| `.claude/skills/<name>/SKILL.md` | Claude Code 用の写し。正本から `node scripts/check-agent-entrypoints.mjs --write` で作る。手で直さない |
| `.gemini/settings.json` | Gemini CLI に `AGENTS.md` を読ませる設定 |

- Claude Code は、`CLAUDE.md` が（作業場所より上の階層を含めて）あると `AGENTS.md` を直接は読まない。`CLAUDE.md` の `@AGENTS.md` で取り込む（公式: https://code.claude.com/docs/en/memory 、2026-10-22 確認。手元で、上の階層に別の `CLAUDE.md` がある環境では取り込みが無いと読まれないことを確かめた）
- Gemini CLI の `context.fileName` に `AGENTS.md` を入れる（公式: https://geminicli.com/docs/cli/gemini-md/ 、2026-10-22 確認）
- 各 AI の hooks・サブエージェント・権限・MCP は共通化しない。配布もしない

## 共通 skill の読み替え

- レビューの手順: `.agents/skills/review-pr/SKILL.md`
- 手元の検査: `node .github/ci/run.mjs verify-full`
- PR の base: `main`
- `self-review` と `pr-self-comment` は、社内の共通の手順の写し。ここでは直さない

## GitHub Project での作業管理

- この repo のボードの設定は `.github/scrum-board.yml` にある
- 手順は global skill `scrum-board` に従う

## PR の共通ルール

PR の共通ルール（証跡・点検表・承認・マージの条件）は `.agents/skills/pr-rules/SKILL.md` が正本。PR を作る時・レビューする時は、まず pr-rules を読む。
