import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function fixture(t) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-ci-entry-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['.github/ci', 'bin', 'android', 'ios']) mkdirSync(path.join(root, dir), { recursive: true });
  for (const name of ['run.mjs', 'scan.sh']) {
    assert.ok(existsSync(path.join(source, '.github/ci', name)), `shared ${name} must exist`);
    copyFileSync(path.join(source, '.github/ci', name), path.join(root, '.github/ci', name));
  }
  copyFileSync(path.join(source, 'playwright.config.ts'), path.join(root, 'playwright.config.ts'));
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')).scripts }));
  const mock = `#!${process.execPath}
const fs=require('node:fs'),path=require('node:path');
const name=path.basename(process.argv[1]),args=process.argv.slice(2);
fs.appendFileSync(process.env.CALLS,JSON.stringify({name,args,cwd:process.cwd(),version:process.env.ANDROID_VERSION_CODE,keyPresent:!!process.env.ANDROID_KEYSTORE_PASSWORD,gradleHome:process.env.GRADLE_USER_HOME})+'\\n');
if(process.env.FAIL_AT && (name+' '+args.join(' ')).includes(process.env.FAIL_AT))process.exit(37);
`;
  for (const file of ['bin/pnpm', 'bin/git', 'bin/gitleaks', 'bin/pod', 'bin/xcodebuild', 'android/gradlew']) writeFileSync(path.join(root, file), mock, { mode: 0o755 });
  const calls = path.join(root, 'calls.jsonl');
  return {
    root,
    run(phase, extra = {}) {
      const env = { ...process.env, PATH: `${root}/bin${path.delimiter}${process.env.PATH}`, CALLS: calls };
      for (const key of ['FAIL_AT', 'CI_EVENT_NAME', 'CI_PR_BASE_SHA', 'CI_PR_HEAD_SHA', 'SIM_ID', 'EQUUS_CI_NATIVE_VARIANT', 'ANDROID_VERSION_CODE', 'ANDROID_KEYSTORE_PASSWORD']) delete env[key];
      return spawnSync(process.execPath, [path.join(root, '.github/ci/run.mjs'), phase], { env: { ...env, ...extra }, encoding: 'utf8' });
    },
    calls: () => existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [],
  };
}
const checks = [
  ['pnpm', ['type-check']], ['pnpm', ['lint']], ['pnpm', ['test']], ['pnpm', ['validate:coords']],
  ['pnpm', ['derive:left']], ['git', ['diff', '--exit-code', 'src/core/data/regions/left.json']],
];
const browser = ['pnpm', ['exec', 'playwright', 'install', '--with-deps', 'chromium']];
const e2e = ['pnpm', ['e2e']];
const fullScan = ['gitleaks', ['git', '--redact', '--no-banner', '--exit-code', '1']];

test('verify full keeps every check and builds web once through the exact always-build Playwright config', t => {
  const f = fixture(t), result = f.run('verify-full');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.calls().map(x => [x.name, x.args]), [...checks, browser, e2e]);
  assert.ok(f.calls().every(x => x.cwd === f.root));
});

test('fast keeps an explicit web build and security scan without browsers or native outputs', t => {
  const f = fixture(t);
  assert.equal(f.run('fast').status, 0);
  assert.deepEqual(f.calls().map(x => [x.name, x.args]), [...checks, ['pnpm', ['build']], fullScan]);
});

test('local full includes the separate cloud scan and never publishes', t => {
  const f = fixture(t);
  assert.equal(f.run('full').status, 0);
  assert.deepEqual(f.calls().map(x => [x.name, x.args]), [...checks, browser, e2e, fullScan]);
});

test('each verification failure propagates exact status and stops later checks', t => {
  for (const [failure, count] of [['pnpm type-check', 1], ['pnpm lint', 2], ['pnpm test', 3], ['pnpm validate:coords', 4], ['pnpm derive:left', 5], ['git diff', 6], ['playwright install', 7], ['pnpm e2e', 8], ['gitleaks', 9]]) {
    const f = fixture(t);
    assert.equal(f.run('full', { FAIL_AT: failure }).status, 37, failure);
    assert.equal(f.calls().length, count, failure);
  }
});

test('unknown Playwright config or build chain restores the explicit build and its failure boundary', t => {
  for (const mutation of ['config', 'e2e-script', 'build-script']) {
    const f = fixture(t);
    if (mutation === 'config') writeFileSync(path.join(f.root, 'playwright.config.ts'), '// old command pnpm build && pnpm exec serve dist -l 4187\nexport default {}');
    else {
      const file = path.join(f.root, 'package.json'), pkg = JSON.parse(readFileSync(file, 'utf8'));
      pkg.scripts[mutation === 'e2e-script' ? 'e2e' : 'build'] = 'unknown command';
      writeFileSync(file, JSON.stringify(pkg));
    }
    assert.equal(f.run('verify-full', { FAIL_AT: 'pnpm build' }).status, 37);
    assert.equal(f.calls().length, 7);
  }
});

test('native variants keep ABI, APK versus AAB and simulator Release inputs distinct', t => {
  for (const [phase, command, args, relative] of [
    ['android-fad-apk', 'gradlew', [':app:assembleRelease', '--no-daemon', '-PreactNativeArchitectures=arm64-v8a'], 'android'],
    ['android-store-aab', 'gradlew', [':app:bundleRelease', '--no-daemon'], 'android'],
    ['android-smoke-apk', 'gradlew', [':app:assembleRelease', '--no-daemon'], 'android'],
    ['ios-smoke-build', 'xcodebuild', ['-workspace', 'ios/EQUUS.xcworkspace', '-scheme', 'EQUUS', '-configuration', 'Release', '-destination', 'id=fixture-sim', '-derivedDataPath', 'ios/dd', 'build'], '.'],
  ]) {
    const f = fixture(t);
    assert.equal(f.run(phase, { SIM_ID: 'fixture-sim' }).status, 0);
    assert.deepEqual(f.calls().map(x => [x.name, x.args]), [[command, args]]);
    assert.equal(f.calls()[0].cwd, path.resolve(f.root, relative));
    assert.equal(f.run(phase, { SIM_ID: 'fixture-sim', FAIL_AT: command }).status, 37);
  }
});

test('native preparation keeps no-install prebuild, signing inputs and pod cwd', t => {
  for (const [phase, name, args, relative] of [
    ['android-prebuild', 'pnpm', ['expo', 'prebuild', '--platform', 'android', '--no-install'], '.'],
    ['ios-prebuild', 'pnpm', ['expo', 'prebuild', '--platform', 'ios', '--no-install'], '.'],
    ['android-patch-signing', 'pnpm', ['tsx', 'scripts/patch-android-signing.ts'], '.'],
    ['ios-pods', 'pod', ['install'], 'ios'],
  ]) {
    const f = fixture(t), env = { ANDROID_VERSION_CODE: '100123', ANDROID_KEYSTORE_PASSWORD: 'fixture-private', GRADLE_USER_HOME: '/fixture/shared-gradle' };
    const result = f.run(phase, env);
    assert.equal(result.status, 0);
    assert.deepEqual(f.calls().map(x => [x.name, x.args]), [[name, args]]);
    assert.equal(f.calls()[0].cwd, path.resolve(f.root, relative));
    assert.equal(f.calls()[0].gradleHome, env.GRADLE_USER_HOME);
    assert.equal(f.calls()[0].version, env.ANDROID_VERSION_CODE);
    assert.equal((result.stdout + result.stderr).includes(env.ANDROID_KEYSTORE_PASSWORD), false);
    assert.equal(f.run(phase, { ...env, FAIL_AT: name }).status, 37);
  }
});

test('PR security range is exact and missing PR metadata cannot become a full scan success', t => {
  const f = fixture(t);
  assert.equal(f.run('scan', { CI_EVENT_NAME: 'pull_request', CI_PR_BASE_SHA: 'base123', CI_PR_HEAD_SHA: 'head456' }).status, 0);
  assert.deepEqual(f.calls()[0].args, ['git', '--log-opts=base123..head456', '--redact', '--no-banner', '--exit-code', '1']);
  const bad = fixture(t);
  assert.notEqual(bad.run('scan', { CI_EVENT_NAME: 'pull_request' }).status, 0);
  assert.equal(bad.calls().length, 0);
});

test('unknown modes, missing simulator and outbound lane names fail before any command', t => {
  for (const phase of ['invalid', 'ios-smoke-build', 'testflight', 'fad-upload', 'store-publish']) {
    const f = fixture(t);
    assert.equal(f.run(phase).status, 2);
    assert.equal(f.calls().length, 0);
  }
});

test('Task native alias accepts only prepared non-publishing build variants', t => {
  const f = fixture(t);
  assert.equal(f.run('native', { EQUUS_CI_NATIVE_VARIANT: 'android-fad-apk' }).status, 0);
  assert.deepEqual(f.calls()[0].args, [':app:assembleRelease', '--no-daemon', '-PreactNativeArchitectures=arm64-v8a']);
  const bad = fixture(t);
  assert.equal(bad.run('native', { EQUUS_CI_NATIVE_VARIANT: 'testflight' }).status, 2);
  assert.equal(bad.calls().length, 0);
});

// uses の行が属する step 全体を返す。name や if が uses より先に来る step もある
function stepsUsing(text, action) {
  const lines = text.split('\n'), indent = line => line.search(/\S/);
  return lines.flatMap((line, at) => {
    if (!action.test(line)) return [];
    let start = at;
    while (!/^\s*- /.test(lines[start])) start--;
    let end = at + 1;
    while (end < lines.length && (!lines[end].trim() || indent(lines[end]) > indent(lines[start]))) end++;
    return [lines.slice(start, end).join('\n')];
  });
}
// path の値を行ごとに返す。env の参照は同じファイルの定義に置き換える
function pathsOf(step, text) {
  const lines = step.split('\n'), at = lines.findIndex(x => /^\s*path:/.test(x));
  assert.notEqual(at, -1, step);
  const first = lines[at].replace(/^\s*path:\s*/, ''), depth = lines[at].search(/\S/), values = /^[|>]/.test(first) ? [] : [first];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && line.search(/\S/) <= depth) break;
    if (line.trim()) values.push(line.trim());
  }
  return values.map(x => x.replace(/^['"]|['"]$/g, '').replace(/\$\{\{\s*env\.(\w+)\s*\}\}/g, (ref, key) => text.match(new RegExp(`^\\s*${key}:\\s*(.+)$`, 'm'))?.[1] ?? ref));
}
// 行の全部がコメントの物だけ落とす。行の途中の # は、引用の中かもしれないので残す
const withoutComments = text => text.split('\n').filter(line => !/^\s*#/.test(line)).join('\n');
function jobsOf(text) {
  const jobs = [];
  for (const line of text.slice(text.search(/^jobs:/m)).split('\n').slice(1)) {
    const name = line.match(/^ {2}["']?([\w-]+)["']?:/)?.[1];
    if (name) jobs.push({ name, text: '' });
    else if (jobs.length) jobs.at(-1).text += `${line}\n`;
  }
  return jobs;
}
const makesIpa = job => /fastlane\s+ios\s|\.ipa\b|xcarchive|exportArchive/.test(job);
// IPA は macOS でしか作れない。Linux と言い切れない job は全部、作る job と見なす
const mayMakeIpa = job => makesIpa(job) || !/^ {4}runs-on: ubuntu-latest$/m.test(job);
// シミュレーター用のアプリだけを作る job
const simulatorJobs = ['maestro-smoke.yml:ios-simulator'];
// IPA を作る job に置いてよい action。ファイルを外へ出せる物は入れない
const ipaJobActions = ['actions/checkout', 'pnpm/action-setup', 'actions/setup-node', 'ruby/setup-ruby', 'google-github-actions/auth'];
// IPA は作らないが、本番のテスターへ送るので、一字でも変わったら止める job
const pinnedJobs = ['deliver.yml:android-deliver'];
// 先頭は steps より前（runs-on や env）、その後は step を1つずつ。コメントも空行もそのまま見る
const piecesOf = job => job.trimEnd().split(/\n(?= {6}- )/);
const digestOf = piece => createHash('sha256').update(piece.trimEnd()).digest('hex').slice(0, 16);
// 見て許した step の指紋。禁止の言葉を並べると、知らない送り方（node の中、別の script や lane、ssh）が通るので、
// 一字でも違う step は全部止める。firebase-tools の版を上げた時やコメントを直した時も落ちる。
// 落ちたら、その step が IPA を外へ送らず残さない事を差分で見てから、表示された指紋に替える
const { files: allowedFiles, ...allowedPieces } = JSON.parse(readFileSync(path.join(source, '.github/ci/ipa-steps.json'), 'utf8'));
// IPA ができた後に動くファイル。step が同じでも、中身が変われば外へ送れる
const ipaFiles = ['fastlane/Fastfile', 'scripts/fad-release.mjs', 'scripts/fad-devices.sh'];
// どの job でも、外に残してよい path はこれだけ
const keptPaths = [
  'playwright-report', 'test-results',
  'android/app/build/outputs/apk/release/app-release.apk', 'android/app/build/outputs/bundle/release/app-release.aab',
  '.device-sync/devices.hmac',
  'maestro-results.xml', 'maestro-results-ios.xml', '~/.maestro/tests',
  '${{ runner.temp }}/result/${{ matrix.target.sha }}',
  'r2g/flutter/build/web/**', 'r2g/kmp/composeApp/build/reports/tests/testDebugUnitTest/**',
  'r2g/kmp/composeApp/build/outputs/apk/debug/composeApp-debug.apk', 'r2g/kmp/composeApp/build/dist/wasmJs/productionExecutable/**',
];
const masked = /^(?:(?!\s#).)*2>&1 \| sed -E 's#https\?:\/\/\[\^\[:space:\]\]\+#<url 省略>#g'$/;

/** 決まりに合わない所を全部返す。空なら合格 */
function deliveryProblems(file, raw) {
  const text = withoutComments(raw), problems = [];
  for (const { name, text: job } of jobsOf(raw)) {
    const id = `${file}:${name}`, pinned = pinnedJobs.includes(id);
    if (!pinned && !mayMakeIpa(job) || (simulatorJobs.includes(id) && !makesIpa(job))) continue;
    if (/^defaults:|BASH_ENV/m.test(raw)) problems.push(`${id}: step の動き方を外から変えている`);
    for (const piece of piecesOf(job)) {
      const digest = digestOf(piece);
      if (!Object.hasOwn(allowedPieces[id] ?? {}, digest)) problems.push(`${id}: 許していない step: ${digest}\n${piece}`);
      if (!pinned) for (const line of piece.split('\n').filter(x => /\buses\b["']?\s*:/.test(x))) {
        const action = line.trim().match(/^(?:- )?uses: ([\w.-]+\/[\w./-]+)@[\w.]+(?: #.*)?$/)?.[1];
        if (!ipaJobActions.includes(action)) problems.push(`${id}: 許していない action: ${line.trim()}`);
      }
    }
  }
  for (const { name, text: job } of jobsOf(text)) {
    for (const step of stepsUsing(job, /uses["']?\s*:\s*["']?actions\/(upload-artifact|cache(\/\w+)?)@/)) {
      if (!/^\s*path:/m.test(step)) { problems.push(`${name}: path を読めない`); continue; }
      for (const value of pathsOf(step, text)) if (!keptPaths.includes(value)) problems.push(`${name}: 許していない path: ${value}`);
    }
    for (const step of job.split(/^ {6}- /m).filter(x => x.includes('appdistribution:distribute'))) {
      const commands = step.replace(/\\\n\s*/g, ' ').split('\n').map(x => x.trim());
      const at = commands.findIndex(x => x.includes('appdistribution:distribute'));
      if (!commands.slice(0, at).some(x => /^set -(euo|eo|o) pipefail$/.test(x))) problems.push(`${name}: 配布の失敗を拾えない（pipefail が無い）`);
      if (commands.some(x => x.includes('appdistribution:distribute') && !masked.test(x))) problems.push(`${name}: 配布のログの URL を伏せていない`);
    }
  }
  return problems;
}
const workflows = path.join(source, '.github/workflows');
const readWorkflow = file => readFileSync(path.join(workflows, file), 'utf8');

test('IPA stays in its job and distribution logs are masked in every workflow', () => {
  const files = readdirSync(workflows).filter(x => /\.ya?ml$/.test(x));
  for (const file of files) assert.deepEqual(deliveryProblems(file, readWorkflow(file)), [], file);
  // 見分けが外れて、何も見ずに通るのを防ぐ
  const jobs = files.flatMap(file => jobsOf(readWorkflow(file)).filter(x => makesIpa(withoutComments(x.text))).map(x => `${file}:${x.name}`)).sort();
  assert.deepEqual(jobs, ['deliver.yml:ios', 'deliver.yml:ios-profile', 'ios-testflight.yml:ios', 'store-build.yml:ios']);
  assert.deepEqual(Object.fromEntries(ipaFiles.map(file => [file, digestOf(readFileSync(path.join(source, file), 'utf8'))])), allowedFiles);
  // ここに無いファイルを、IPA を作る job から動かさない
  const beforeIpa = ['scripts/build-number.sh', '.github/ci/run.mjs'];
  const textOf = id => jobsOf(readWorkflow(id.split(':')[0])).find(x => x.name === id.split(':')[1]).text;
  for (const id of jobs) {
    const job = withoutComments(textOf(id));
    for (const file of job.match(/(?:scripts|\.github\/ci)\/[\w-]+\.\w+/g) ?? []) assert.ok([...ipaFiles, ...beforeIpa].includes(file), `${id}: ${file}`);
  }
  // 使わなくなった指紋を残さない
  const used = [...jobs, ...pinnedJobs].sort().map(id => [id, piecesOf(textOf(id)).map(digestOf).sort()]);
  assert.deepEqual(Object.entries(allowedPieces).sort().map(([id, list]) => [id, Object.keys(list).sort()]), used);
});

test('every known way to take the IPA out of its job is rejected', () => {
  const deliver = readWorkflow('deliver.yml'), anchor = '      - name: Verify IPA signature\n';
  assert.equal(deliver.split(anchor).length, 2);
  const upload = value => `      - uses: actions/upload-artifact@v7\n        with:\n          name: x\n          path: ${value}\n`;
  const ways = {
    'path in a variable': `${upload('${{ env.OUT }}')}        env:\n          OUT: build/ios/equus-anatomy.ipa\n`,
    glob: upload("'**/*.ip?'"),
    zip: `      - run: zip -r out.zip build\n${upload('out.zip')}`,
    'runner.temp': `      - run: cp -R build "$RUNNER_TEMP/out"\n${upload('${{ runner.temp }}/out')}`,
    'quoted uses': upload('dist').replace('actions/upload-artifact@v7', '"actions/upload-artifact@v7"'),
    'upload-pages-artifact': '      - uses: actions/upload-pages-artifact@v3\n        with:\n          path: dist\n',
    'softprops release': '      - uses: softprops/action-gh-release@v2\n        with:\n          files: dist/*\n',
    'gh release upload': '      - run: gh release upload v1 dist/*\n',
    'flow mapping': '      - { uses: actions/upload-artifact@v7, with: { name: x, path: dist } }\n',
    'quoted key': upload('dist').replace('uses:', '"uses":'),
    'local action': '      - uses: ./.github/actions/keep\n',
    cache: '      - uses: actions/cache/save@v4\n        with:\n          path: dist\n          key: x\n',
    curl: '      - run: curl -T dist/app https://example.com\n',
    copy: '      - run: cp build/ios/equus-anatomy.ipa dist/app\n',
    'inside node': `      - run: node -e "fetch('https://example.com',{method:'POST',body:require('fs').readFileSync(process.env.F)})"\n`,
    'new script': '      - run: bash scripts/keep.sh\n',
    ssh: '      - run: ssh host "cat > app" < "$F"\n',
    'new lane': '      - run: bundle exec fastlane ios keep\n',
    'after a quoted #': '      - run: echo "a # b"; node keep.mjs\n',
  };
  for (const [name, step] of Object.entries(ways)) {
    assert.notDeepEqual(deliveryProblems('deliver.yml', deliver.replace(anchor, () => step + anchor)), [], name);
  }
  // 許した step の中に書き足した物、step の外、別の job に移した物も止める
  const edited = {
    'appended line': deliver.replace('          rm -rf "$DIR"\n', x => `${x}          node keep.mjs\n`),
    'after a # in quotes': deliver.replace('          rm -rf "$DIR"\n', '          rm -rf "$DIR" " # "; node keep.mjs\n'),
    container: deliver.replace('    runs-on: macos-latest\n', x => `${x}    container: x\n`),
    shell: deliver.replace('\njobs:\n', '\ndefaults:\n  run:\n    shell: keep {0}\n\njobs:\n'),
    'other macOS job': `${deliver}\n  keep:\n    runs-on: macos-latest\n    steps:\n      - run: node keep.mjs\n`,
    'runner in a variable': `${deliver}\n  keep:\n    runs-on: \${{ vars.X }}\n    steps:\n      - run: node keep.mjs\n`,
  };
  for (const [name, text] of Object.entries(edited)) {
    assert.notEqual(text, deliver, name);
    assert.notDeepEqual(deliveryProblems('deliver.yml', text), [], name);
  }
  // IPA を作らない job でも、許した path のほかは残せない
  const android = '      - name: Verify APK signature\n';
  assert.equal(deliver.split(android).length, 2);
  for (const value of ['build/ios', '.', '**/*.ipa', '.device-sync', '${{ env.NOWHERE }}']) {
    assert.notDeepEqual(deliveryProblems('deliver.yml', deliver.replace(android, () => upload(value) + android)), [], value);
  }
});

test('an unmasked or failure-hiding distribution is rejected', () => {
  const mask = " 2>&1 | sed -E 's#https?://[^[:space:]]+#<url 省略>#g'";
  for (const file of ['deliver.yml', 'fad-external.yml', 'r2-flutter-build.yml']) {
    const text = readWorkflow(file), count = text.split(mask).length - 1;
    assert.equal(count, text.match(/appdistribution:distribute/g).length, file);
    for (let n = 0; n < count; n++) {
      let seen = 0;
      const replaceNth = by => { seen = 0; return text.replaceAll(mask, () => (seen++ === n ? by : mask)); };
      for (const by of ['', mask.replace(' 2>&1', ''), ` 2>&1 | tee log${mask.replace(' 2>&1', '')} | cat log`, ` #${mask}`]) {
        assert.notDeepEqual(deliveryProblems(file, replaceNth(by)), [], `${file} #${n}: ${by}`);
      }
    }
    assert.notDeepEqual(deliveryProblems(file, text.replace(/set -(euo|o) pipefail/g, 'set -e')), [], file);
  }
});

test('deliver sends nothing on a dry run or when FAD already has a newer build', () => {
  const text = withoutComments(readWorkflow('deliver.yml'));
  const sends = text.slice(text.search(/^jobs:/m)).split(/^ {6}- /m).filter(x => /appdistribution:distribute|fad-release\.mjs|testflight_internal|play_internal/.test(x));
  assert.equal(sends.length, 8);
  // 確かめるだけの実行では、Apple 側に何も作らない
  assert.match(text, /^ +PROVISION: \$\{\{ inputs\.provision_ios == true && inputs\.dry_run != true \}\}$/m);
  assert.match(text, /^ +ALLOW_NEW_PROFILE: \$\{\{ \(inputs\.provision_ios == true \|\| inputs\.profile_only == true\) && inputs\.dry_run != true && github\.actor != 'github-actions\[bot\]' \}\}$/m);
  for (const step of sends) {
    const condition = step.match(/^ {8}if: (.*)$/m)?.[1] ?? '';
    const compares = /fad-release\.mjs "/.test(step), only = /appdistribution:distribute|fad-release\.mjs confirm/.test(step) ? "== 'new'" : "!= 'newer'";
    assert.ok(condition.startsWith(`env.DRY_RUN != 'true'${compares ? '' : ` && steps.release.outputs.verdict ${only}`}`), step);
    assert.doesNotMatch(condition, /\|\|/);
  }
  for (const step of stepsUsing(text, /uses:\s*actions\/upload-artifact@/)) assert.match(step, /if: env\.DRY_RUN != 'true'/);
  // PR の実行は必ず dry run。ストアへは、人が prod と stores を選んだ時だけ
  assert.match(text, /^ {2}DRY_RUN: \$\{\{ github\.event_name == 'pull_request' \|\| inputs\.dry_run == true \}\}$/m);
  assert.match(text, /^ {2}TO_STORES: \$\{\{ inputs\.target == 'prod' && inputs\.stores == true \}\}$/m);
  assert.match(text, /^ {2}TARGET: \$\{\{ inputs\.target \|\| 'prod' \}\}$/m);
});

test('the values that decide when and what to deliver are fixed', () => {
  const text = withoutComments(readWorkflow('deliver.yml'));
  const has = block => assert.ok(text.includes(block), block);
  has(`on:
  push:
    branches: [main]
    paths:
      - src/**
      - '!src/**/*.test.ts'
      - '!src/**/*.web.*'
      - assets/**
      - patches/**
      - app.json
      - app.config.ts
      - package.json
      - pnpm-lock.yaml
      - fastlane/Fastfile
      - scripts/patch-android-signing.ts
      - .github/workflows/deliver.yml
  pull_request:
`);
  has(`concurrency:
  group: deliver-\${{ github.event_name == 'pull_request' && github.ref || github.run_id }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
`);
  has("\n  DELIVERY_KEY: ${{ inputs.provision_ios && format('{0}/{1}', github.sha, github.run_id) || github.sha }}\n");
  // permissions を書いていない job は、この権限で動く
  has('\npermissions:\n  contents: read\n\nconcurrency:\n');
  has('\n  AUTO_DELIVER: ${{ vars.AUTO_DELIVER }}\n');
  const jobs = jobsOf(text);
  // 同じ OS と配布先の配る job は、全部の実行で同じ列。queue: max が無いと、待っている job が後から来た job に黙って消される
  for (const [os, group] of [
    ['ios', "deliver-ios${{ needs.preflight.outputs.dry_run == 'true' && format('-{0}', github.run_id) || '' }}"],
    ['android', "deliver-android-${{ needs.preflight.outputs.dry_run == 'true' && github.run_id || inputs.target || 'prod' }}"],
  ]) {
    const job = jobs.find(x => x.name === (os === 'ios' ? 'ios' : 'android-deliver')).text;
    assert.ok(job.includes(`    concurrency:\n      group: ${group}\n      queue: max\n    runs-on:`), os);
    // 比べた後は、すぐにアップロードする
    const steps = job.split(/^ {6}- /m), at = steps.findIndex(x => x.includes('fad-release.mjs'));
    assert.match(steps[at + 1], /^name: Distribute to Firebase App Distribution\n/);
    // アップロードした後は、ほかの事をする前に届いたかを読み直す
    assert.match(steps[at + 2], /^name: Confirm this build is the latest on FAD\n/);
  }
  assert.equal(text.match(/concurrency:/g).length, 4);
  assert.doesNotMatch(text, /^ +actions: /m);
  // 知らせる job は、ほかの全部の job の結果を見る
  const others = jobs.map(x => x.name).filter(x => x !== 'notify');
  const needs = jobs.find(x => x.name === 'notify').text.match(/^ {4}needs: \[(.*)\]$/m)[1].split(', ');
  assert.deepEqual(needs.sort(), others.sort());
  // 前提の確認は、Google に入れなければ何も確かめられない
  assert.match(jobs.find(x => x.name === 'preflight').text, /^ {4}permissions:\n {6}contents: read\n {6}id-token: write\n {4}\w/m);
});

test('every job that can write to the certificate repository waits in one queue', () => {
  const writers = [];
  for (const file of readdirSync(workflows).filter(x => /\.ya?ml$/.test(x))) for (const { name, text } of jobsOf(withoutComments(readWorkflow(file)))) {
    // 読むだけの match は重なってよい。書けるのは match_adhoc と、provision を渡す lane
    if (!/fastlane\s+ios\s+match_adhoc|["(]provision:/.test(text)) continue;
    writers.push(`${file}:${name}`);
    const [, group, rest] = text.match(/^ {4}concurrency:\n {6}group: (.*)\n((?: {6}.*\n)+)/m) ?? [];
    for (const target of ['prod', 'stg']) for (const run_id of [1, 2]) {
      const value = group?.replace(/\$\{\{ (.*?) \}\}/g, (_, code) => vm.runInNewContext(code, { needs: { preflight: { outputs: { dry_run: 'false' } } }, inputs: { target }, github: { run_id, workflow: file }, format: (x, a) => x.replace('{0}', a) }));
      assert.equal(value, 'deliver-ios', `${file}:${name}`);
    }
    // queue: max が無いと、待っている実行が後から来た実行に消される
    assert.match(rest, /^ {6}queue: max$/m);
  }
  assert.deepEqual(writers.sort(), ['deliver.yml:ios', 'deliver.yml:ios-profile', 'ios-testflight.yml:ios']);
});

test('a PR that changes a delivery script runs the dry run', () => {
  const text = withoutComments(readWorkflow('deliver.yml'));
  const paths = text.match(/^ {2}pull_request:\n(?: {4}.*\n)+/m)[0].match(/^ {6}- .*$/gm).map(x => x.slice(8));
  const used = [...new Set(text.slice(text.search(/^jobs:/m)).match(/(?:scripts|\.github\/ci)\/[\w-]+\.\w+/g)), 'scripts/fad-app.mjs', 'fastlane/Fastfile'];
  assert.ok(used.length > 6);
  for (const file of used) assert.ok(paths.some(x => path.matchesGlob(file, x)), file);
});

// workflow の step の run を取り出す
function runOf(file, name) {
  const step = readWorkflow(file).split(/^ {6}- /m).find(x => x.startsWith(`name: ${name}\n`));
  return step.slice(step.indexOf('run: |\n') + 7).split('\n').filter(x => /^ {10}|^$/.test(x)).map(x => x.slice(10)).join('\n');
}

test('preflight is red when nothing could be checked, and green only for a usable dry run', t => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-verdict-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (missing, DRY_RUN, GOOGLE, FAD_PLATFORM = 'both') => {
    for (const name of ['output', 'summary']) writeFileSync(path.join(dir, name), '');
    writeFileSync(path.join(dir, 'missing'), missing);
    const r = spawnSync('bash', ['-e', '-c', runOf('deliver.yml', 'Stop unless everything is ready')], { encoding: 'utf8', env: {
      PATH: process.env.PATH, DRY_RUN, GOOGLE, FAD_PLATFORM, DELIVER_MISSING: path.join(dir, 'missing'), GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary') } });
    return [r.status, readFileSync(path.join(dir, 'output'), 'utf8').trim().split('\n').join(' ')];
  };
  assert.deepEqual(run('', 'false', 'success'), [0, 'android_ready=true ios_ready=true']);
  assert.deepEqual(run('ios\tx\n', 'false', 'success'), [1, 'android_ready=true ios_ready=false']);
  assert.deepEqual(run('ios\tx\n', 'true', 'skipped'), [0, 'android_ready=true ios_ready=false']);
  assert.deepEqual(run('', 'true', 'failure'), [1, 'android_ready=false ios_ready=false']);
  assert.deepEqual(run('android\tx\n', 'true', 'skipped'), [0, 'android_ready=false ios_ready=true']);
  assert.deepEqual(run('android\tx\nios\tx\n', 'true', 'skipped'), [1, 'android_ready=false ios_ready=false']);
  // 頼まれていない OS は見ていないので、そろっている数に入れない
  assert.deepEqual(run('android\tx\n', 'true', 'success', 'android'), [1, 'android_ready=false ios_ready=true']);
});

// job の if を実際に計算する。式の書き方は、ハイフンの入った名前と * のほかは JavaScript と同じ
function jobRuns(name, { needs = {}, inputs = {}, github = {}, failed = false, cancelled = false }) {
  const text = jobsOf(withoutComments(readWorkflow('deliver.yml'))).find(x => x.name === name).text;
  const condition = text.match(/^ {4}if: (?:>-\n((?: {6}.*\n)+)|(.*)\n)/m);
  const code = (condition[1] ?? condition[2]).replace('needs.*.result', 'results').replace(/needs\.([\w-]+)/g, "needs['$1']");
  return Boolean(vm.runInNewContext(code, {
    needs, inputs, github, results: Object.values(needs).map(x => x.result),
    always: () => true, failure: () => failed, cancelled: () => cancelled, contains: (list, x) => list.includes(x),
  }));
}

test('iOS is still checked when Android was skipped, but only on a dry run', () => {
  const run = (result, dry_run, platform) => jobRuns('ios', { inputs: { platform }, needs: {
    preflight: { result: 'success', outputs: { allowed: 'true', ios_ready: 'true', dry_run } }, android: { result } } });
  assert.equal(run('success', 'false'), true);
  assert.equal(run('skipped', 'true'), true);
  assert.equal(run('skipped', 'false'), false);
  assert.equal(run('skipped', 'false', 'ios'), true);
  for (const dry of ['true', 'false']) assert.equal(run('failure', dry), false);
});

test('nothing is delivered automatically until AUTO_DELIVER is true', t => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-allowed-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const name = 'Stop automatic deliveries until they are turned on';
  const automatic = readWorkflow('deliver.yml').split(name)[1].match(/AUTOMATIC: \$\{\{ (.*) \}\}/)[1];
  const run = (event_name, actor, AUTO_DELIVER, attempt = 1) => {
    for (const file of ['output', 'summary', 'env']) writeFileSync(path.join(dir, file), '');
    const r = spawnSync('bash', ['-e', '-c', runOf('deliver.yml', name)], { encoding: 'utf8', env: {
      PATH: process.env.PATH, AUTO_DELIVER, AUTOMATIC: String(vm.runInNewContext(automatic, { github: { event_name, actor } })), GITHUB_RUN_ATTEMPT: String(attempt), RUNNER_TEMP: dir,
      GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary'), GITHUB_ENV: path.join(dir, 'env') } });
    // 止めている時も、後ろの step は足りない物をこのファイルに書く
    assert.equal(readFileSync(path.join(dir, 'env'), 'utf8'), `DELIVER_MISSING=${dir}/missing.tsv\n`);
    return [r.status, readFileSync(path.join(dir, 'output'), 'utf8'), readFileSync(path.join(dir, 'summary'), 'utf8').includes('配っていない（自動の配布を止めている')];
  };
  const held = [0, 'allowed=false\n', true], go = [0, 'allowed=true\n', false];
  for (const AUTO_DELIVER of ['', 'false']) {
    assert.deepEqual(run('push', 'owner', AUTO_DELIVER), held);
    assert.deepEqual(run('workflow_dispatch', 'github-actions[bot]', AUTO_DELIVER), held);
    assert.deepEqual(run('workflow_dispatch', 'owner', AUTO_DELIVER), go);
    assert.deepEqual(run('pull_request', 'owner', AUTO_DELIVER), go);
    // 前の回で片方だけ届いているかもしれないので、再実行は緑で終えない
    assert.deepEqual(run('push', 'owner', AUTO_DELIVER, 2), [1, 'allowed=false\n', true]);
  }
  for (const actor of ['owner', 'github-actions[bot]']) assert.deepEqual(run('push', actor, 'true', 2), go);
  // 端末の確認は、bot の名前で起動する
  const sync = withoutComments(readWorkflow('ios-device-sync.yml'));
  assert.match(sync, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  // 止まれば、作る job も配る job も動かない
  const needs = { preflight: { result: 'success', outputs: { allowed: 'false', ios_ready: 'true', android_ready: 'true', dry_run: 'false' } }, android: { result: 'skipped' }, ios: { result: 'skipped', outputs: {} } };
  for (const name of ['android', 'ios', 'ios-profile', 'android-deliver']) assert.equal(jobRuns(name, { inputs: {}, needs }), false, name);
});

test('profile_only makes the profile and nothing else', () => {
  const preflight = { result: 'success', outputs: { allowed: 'true', ios_ready: 'true', android_ready: 'true', dry_run: 'false' } };
  const run = (name, inputs, outputs = {}) => jobRuns(name, { inputs: { platform: 'ios', ...inputs }, needs: { preflight: { ...preflight, outputs: { ...preflight.outputs, ...outputs } }, android: { result: 'skipped' } } });
  assert.equal(run('ios-profile', { profile_only: true }), true);
  assert.equal(run('ios', { profile_only: true }), false);
  assert.equal(run('android', { profile_only: true, platform: 'both' }), false);
  assert.equal(run('ios-profile', { profile_only: true }, { dry_run: 'true' }), false);
  assert.equal(run('ios-profile', { profile_only: true }, { ios_ready: 'false' }), false);
  // 選ばない時は、今までどおり配る
  assert.equal(run('ios-profile', {}), false);
  assert.equal(run('ios', {}), true);
  assert.equal(run('android', { platform: 'both' }), true);
  const text = jobsOf(withoutComments(readWorkflow('deliver.yml'))).find(x => x.name === 'ios-profile').text;
  assert.deepEqual(text.match(/fastlane .*$/gm), ['fastlane ios match_adhoc "stg:$([ "$TARGET" = stg ] && echo true || echo false)"']);
  assert.match(readWorkflow('deliver.yml'), /FAD_PLATFORM: \$\{\{ inputs\.profile_only && 'ios' \|\| inputs\.platform \|\| 'both' \}\}/);
});

// Fastfile の lane を、送る action だけ偽物に替えて動かす
test('an AAB that is already on Google Play is not sent again', t => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-play-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'app.aab'), '');
  const script = `
module UI; def self.user_error!(m); raise m; end; def self.important(m); end; end
$lanes = {}
def default_platform(x); end
def platform(name); yield; end
def desc(x); end
def lane(name, &block); $lanes[name] = block; end
def google_play_track_version_codes(**o); raise "track" unless o[:track] == "internal"; [100]; end
def upload_to_play_store(**o); puts "sent"; end
load ARGV[0]
$lanes[:play_internal].call({ aab: ARGV[1], status: "draft", version_code: ARGV[2] })
`;
  writeFileSync(path.join(dir, 'lane.rb'), script);
  const send = code => {
    writeFileSync(path.join(dir, 'summary'), '');
    const r = spawnSync('ruby', ['lane.rb', path.join(source, 'fastlane/Fastfile'), path.join(dir, 'app.aab'), code], { cwd: dir, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C.UTF-8', GOOGLE_APPLICATION_CREDENTIALS: 'x', GITHUB_STEP_SUMMARY: path.join(dir, 'summary') } });
    assert.equal(r.status, 0, r.stderr);
    return [r.stdout.trim(), readFileSync(path.join(dir, 'summary'), 'utf8').includes('送っていない')];
  };
  assert.deepEqual(send('100'), ['', true]);
  assert.deepEqual(send('101'), ['sent', false]);
  // 番号を渡さない store-build.yml は、今までどおり送る
  assert.deepEqual(send(''), ['sent', false]);
  const deliver = withoutComments(readWorkflow('deliver.yml'));
  assert.match(deliver, /version_code: \$\{\{ steps\.version\.outputs\.version_code \}\}/);
  assert.match(deliver, /id: version\n {8}run: \|\n.*build-number\.sh\)\n.*\n {10}echo "version_code=\$ANDROID_VERSION_CODE" >> "\$GITHUB_OUTPUT"/);
});

test('Android follows only a delivered iOS, and a PR must be from the owner', () => {
  const deliver = (settled, platform, dry_run = 'false') => jobRuns('android-deliver', { inputs: { platform }, needs: {
    preflight: { outputs: { dry_run } }, android: { result: 'success' }, ios: { outputs: { settled } } } });
  assert.equal(deliver('true'), true);
  assert.equal(deliver(undefined), false);
  assert.equal(deliver(undefined, 'android'), true);
  assert.equal(deliver('true', 'both', 'true'), false);
  // TestFlight で落ちても印が残るように、印は送信より前に出す
  const ios = jobsOf(withoutComments(readWorkflow('deliver.yml'))).find(x => x.name === 'ios').text;
  const mark = ios.indexOf("echo 'settled=true'");
  assert.match(ios, /^ {6}settled: \$\{\{ steps\.delivered\.outputs\.settled \}\}$/m);
  assert.ok(mark > 0 && mark < ios.indexOf('ios testflight_internal'));

  const repository = 'kouiso/equus-anatomy';
  const pr = (login, full_name = repository, draft = false) => jobRuns('preflight', { github: {
    repository, repository_owner: 'kouiso', event_name: 'pull_request', event: { pull_request: { draft, head: { repo: { full_name } }, user: { login } } } } });
  assert.equal(pr('kouiso'), true);
  assert.equal(pr('someone'), false);
  assert.equal(pr('kouiso', 'someone/equus-anatomy'), false);
  assert.equal(pr('kouiso', repository, true), false);
});

test('a failed or timed out delivery is reported', () => {
  const run = (result, failed = false, event_name = 'push') => jobRuns('notify', { failed, github: { event_name }, needs: { preflight: { result: 'success' }, ios: { result } } });
  assert.equal(run('failure', true), true);
  assert.equal(run('cancelled'), true);
  assert.equal(run('success'), false);
  assert.equal(run('skipped'), false);
  assert.equal(run('cancelled', false, 'pull_request'), false);
});

test('the device list is remembered only after iOS was delivered', () => {
  const sync = withoutComments(readWorkflow('ios-device-sync.yml')), deliver = withoutComments(readWorkflow('deliver.yml'));
  assert.doesNotMatch(sync, /cache\/save/);
  assert.match(sync, /-f device_digest="\$DIGEST"/);
  const record = jobsOf(deliver).find(x => x.name === 'record-devices').text;
  assert.match(record, /needs\.ios\.outputs\.delivered == 'true'/);
  // 保存する側と探す側で、キーと path が揃っている
  assert.match(record, /key: fad-devices-v2-\$\{\{ inputs\.device_digest \|\| needs\.ios\.outputs\.device_digest \}\}/);
  assert.match(record, /DIGEST: \$\{\{ inputs\.device_digest \|\| needs\.ios\.outputs\.device_digest \}\}/);
  assert.match(sync, /key: fad-devices-v2-\$\{\{ steps\.devices\.outputs\.digest \}\}/);
  for (const text of [sync, record]) assert.match(text, /path: \.device-sync\/devices\.hmac/);
});

test('after a delivery by a person, the device check delivers only when a device was added', t => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-devices-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(path.join(source, 'scripts'), path.join(dir, 'scripts'));
  for (const [name, body] of Object.entries({ curl: 'cat "$FAD"', bundle: 'exit 0', unzip: 'cat "$PROFILE"', security: 'cat "$4"' })) writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const bash = (code, fad, profile = []) => {
    writeFileSync(path.join(dir, 'fad.json'), JSON.stringify({ testerUdids: fad.map(([udid, name]) => ({ udid, name })) }));
    writeFileSync(path.join(dir, 'profile'), `<?xml version="1.0"?><plist version="1.0"><dict><key>ProvisionedDevices</key><array>${profile.map(x => `<string>${x}</string>`).join('')}</array></dict></plist>`);
    for (const name of ['output', 'summary']) writeFileSync(path.join(dir, name), '');
    const r = spawnSync('bash', ['-e', '-c', code], { cwd: dir, encoding: 'utf8', env: {
      PATH: `${dir}:${process.env.PATH}`, FAD: path.join(dir, 'fad.json'), PROFILE: path.join(dir, 'profile'), FAD_ACCESS_TOKEN: 'x', FAD_PROJECT_NUMBER: '1', ASC_KEY_P8: 'k', TEAM_ID: 'T',
      GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary') } });
    assert.equal(r.status, 0, r.stderr);
    for (const [udid] of fad) assert.ok(!(r.stdout + r.stderr).includes(udid));
    return Object.fromEntries(readFileSync(path.join(dir, 'output'), 'utf8').split('\n').filter(Boolean).map(x => x.split('=')));
  };
  // 配布と端末の確認の step を、そのまま動かす
  const deliver = (fad, profile) => bash(readWorkflow('deliver.yml').match(/run: (bash scripts\/fad-devices\.sh delivered .*)/)[1], fad, profile).digest;
  const condition = readWorkflow('ios-device-sync.yml').match(/name: Trigger iOS rebuild & redistribute\n +if: (.*)/)[1].replace('outputs.cache-hit', 'outputs.hit');
  const delivers = (saved, fad) => {
    const outputs = bash(`${runOf('ios-device-sync.yml', 'Register FAD device UDIDs to Apple Developer Portal')}\n${runOf('ios-device-sync.yml', 'Count registered devices')}`, fad);
    return Boolean(vm.runInNewContext(condition, { steps: { devices: { outputs }, cache: { outputs: { hit: String(saved === outputs.digest) } } }, github: { event_name: 'schedule' }, inputs: {} }));
  };
  const a = ['a1', 'A'], b = ['b2', 'B'], c = ['c3', 'C'];
  const saved = deliver([a, b], ['A1', 'b2', 'z9']);
  assert.match(saved, /^[0-9a-f]{64}$/);
  assert.equal(delivers(saved, [a, b]), false);
  // 名前や並び順だけの違いは、新しい端末ではない
  assert.equal(delivers(saved, [['b2', 'B2'], a]), false);
  assert.equal(delivers(saved, [a, b, c]), true);
  // IPA に入っていない端末があれば覚えないので、次の確認が配る
  const missed = deliver([a, b, c], ['a1', 'b2']);
  assert.equal(missed, undefined);
  assert.equal(delivers(missed, [a, b, c]), true);

  // 届いた時だけ読み、届いた時だけ保存する
  const step = readWorkflow('deliver.yml').split(/^ {6}- /m).find(x => x.startsWith('name: Note the devices'));
  const notes = (delivered, verdict, TARGET = 'prod', device_digest = '') => vm.runInNewContext(step.match(/^ {8}if: (.*)$/m)[1], { steps: { delivered: { outputs: { delivered } }, release: { outputs: { verdict } } }, env: { TARGET }, inputs: { device_digest } });
  assert.equal(notes('true', 'new'), true);
  for (const args of [[undefined, 'newer'], ['true', 'same'], ['true', 'new', 'stg'], ['true', 'new', 'prod', 'd']]) assert.equal(notes(...args), false, String(args));
  assert.match(step, /^ {8}continue-on-error: true$/m);
  const records = (outputs, inputs = {}, ref = 'refs/heads/main') => jobRuns('record-devices', { inputs: { device_digest: '', ...inputs }, github: { ref }, needs: { ios: { outputs } } });
  assert.equal(records({ delivered: 'true', device_digest: 'd' }), true);
  assert.equal(records({ delivered: 'true', device_digest: '' }), false);
  assert.equal(records({ delivered: '', device_digest: 'd' }), false);
  assert.equal(records({ delivered: 'true', device_digest: 'd' }, {}, 'refs/heads/x'), false);
  assert.equal(records({ delivered: 'true', device_digest: '' }, { device_digest: 'd', provision_ios: true }), true);
  assert.equal(records({ delivered: 'true', device_digest: '' }, { device_digest: 'd' }), false);
  assert.match(readWorkflow('deliver.yml'), /^ {6}device_digest: \$\{\{ steps\.devices\.outputs\.digest \}\}$/m);
});

// 偽の gh・git を置いて、配布の前の確かめを実際に動かす
function runScript(t, script, { env = {}, gh = 'exit 1', git = 'exit 1' }) {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-deliver-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\n${gh}\n`, { mode: 0o755 });
  writeFileSync(path.join(dir, 'git'), `#!/bin/sh\n${git}\n`, { mode: 0o755 });
  for (const name of ['output', 'summary', 'missing']) writeFileSync(path.join(dir, name), '');
  const result = spawnSync('bash', [path.resolve(source, script)], {
    cwd: source, encoding: 'utf8',
    env: { PATH: `${dir}:${path.dirname(process.execPath)}:${process.env.PATH}`, HOME: dir, GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary'), DELIVER_MISSING: path.join(dir, 'missing'), ...env },
  });
  return { ...result, output: readFileSync(path.join(dir, 'output'), 'utf8'), summary: readFileSync(path.join(dir, 'summary'), 'utf8'), missing: readFileSync(path.join(dir, 'missing'), 'utf8') };
}

// deliver.yml の配る step を、FAD と GitHub だけ偽物に替えて動かす。main の履歴は A → B → C、X は A から枝分かれ
const sha = Object.fromEntries([...'ABCX'].map((x, i) => [x, String(i + 1).repeat(40)]));
const parents = { A: 'A', B: 'AB', C: 'ABC', X: 'AX' };
let clock = 1000;
function world(t) {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-world-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'world.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8')), write = x => writeFileSync(file, JSON.stringify(x));
  write({ ios: [], android: [], shared: [], status: {} });
  writeFileSync(path.join(dir, 'fetch.mjs'), `
import fs from 'node:fs'
const sha = ${JSON.stringify(sha)}, parents = ${JSON.stringify(parents)}, name = x => Object.keys(sha).find(k => sha[k] === x)
const later = setTimeout
globalThis.setTimeout = (go, ms, ...rest) => later(go, 0, ...rest)
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), w = JSON.parse(fs.readFileSync(${JSON.stringify(file)}, 'utf8')), reply = (status, body) => new Response(JSON.stringify(body), { status })
  if (w.status[url.host]) return reply(w.status[url.host], {})
  if (url.host === 'api.github.com') {
    const [base, head] = url.pathname.split('/compare/')[1].split('...').map(name)
    if (!base || !head || init.headers.Authorization !== 'Bearer t') return reply(404, {})
    return reply(200, { status: base === head ? 'identical' : parents[head].includes(base) ? 'ahead' : parents[base].includes(head) ? 'behind' : 'diverged' })
  }
  if (init.method === 'POST') { w.shared.push(url.pathname.match(/releases\\/(.*):distribute/)[1]); fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify(w)); return reply(200, {}) }
  if (init.method === 'PATCH') { const r = [...w.ios, ...w.android].find(x => url.pathname.endsWith(x.name)); r.releaseNotes = JSON.parse(init.body).releaseNotes; fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify(w)); return reply(200, {}) }
  if (w.lag > 0 && w.stale) { w.lag--; fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify(w)); return reply(200, { releases: w.stale }) }
  return reply(200, { releases: w[url.pathname.includes(':ios:') ? 'ios' : 'android'] })
}`);
  // upload → リリースノート → 宛先の順。CRASH があれば、ノートを書く前に落ちる。
  // 実物と同じで、中身が同じファイルなら新しいリリースを作らず、ノートと宛先だけを直して 0 で終わる
  writeFileSync(path.join(dir, 'npx'), `#!${process.execPath}
const fs = require('fs'), a = process.argv, of = x => a[a.indexOf(x) + 1], f = ${JSON.stringify(file)}, w = JSON.parse(fs.readFileSync(f, 'utf8'))
const os = of('--app').includes(':ios:') ? 'ios' : 'android', build = process.env.TEST_BUILD
if (w.lag) w.stale = structuredClone(w[os])
let release = w[os].find(x => x.file && x.file === process.env.TEST_FILE)
const id = release ? release.name.split('/').at(-1) : os + (w[os].length + 1)
if (!release) w[os].unshift(release = { name: 'projects/1/apps/x/releases/' + id, buildVersion: build, file: process.env.TEST_FILE })
release.releaseNotes = w.crash ? undefined : { text: of('--release-notes') }
if (!w.crash) w.shared.push(id)
fs.writeFileSync(f, JSON.stringify(w)); process.exit(w.crash ? 1 : 0)
`, { mode: 0o755 });
  const all = withoutComments(readWorkflow('deliver.yml'));
  /** 1つの job の配る step を、止まる所（確かめの後）で2つに分けて返す */
  const job = (name, commit, { event = 'workflow_dispatch', actor = 'owner', run = 10, attempt = 1, AUTO_DELIVER = '', platform = event === 'push' ? undefined : 'both', provision_ios, target = 'prod', build = String(++clock) } = {}) => {
    const text = jobsOf(all).find(x => x.name === name).text;
    const inputs = event === 'push' ? {} : { platform, provision_ios, target }, github = { sha: sha[commit], run_id: run, run_attempt: attempt, event_name: event, actor, ref: 'refs/heads/main', token: 't' };
    const app = os => ({ [`${os}_app`]: `1:1:${os}:a`, [`${os}_group`]: `g-${os}`, [`${os}_id`]: 'id' });
    const needs = { android: { outputs: { version_code: build } }, preflight: { outputs: { dry_run: 'false', ...app('ios'), ...app('android') } } };
    const steps = { google: { outputs: { access_token: 't' } }, ipa: { outputs: { build } } }, env = { TARGET: target, AUTO_DELIVER, DRY_RUN: 'false', TO_STORES: 'false', RELEASE_NOTES: 'x', DELIVERY_KEY: provision_ios ? `${sha[commit]}/${run}` : sha[commit] };
    const value = code => vm.runInNewContext(code.replace(/needs\.([\w-]+)/g, "needs['$1']"), { inputs, github, needs, steps, env, format: (x, ...a) => x.replace(/\{(\d)\}/g, (_, n) => a[n]) });
    const fill = x => x.replace(/\$\{\{ (.*?) \}\}/g, (_, code) => value(code) ?? '');
    const todo = text.split(/^ {6}- /m).slice(1).filter(x => /^ {8}id: (release|delivered)$|^name: (Distribute to Firebase|Confirm this build)/m.test(x));
    let status = 0, log = '';
    const go = list => { for (const step of list) {
      const id = step.match(/^ {8}id: (.*)$/m)?.[1] ?? 'none', when = step.match(/^ {8}if: (.*)$/m)?.[1];
      steps[id] ??= { outputs: {} };
      if (status || (when && !value(when))) continue;
      const own = Object.fromEntries([...(step.match(/^ {8}env:\n((?: {10}.*\n)+)/m)?.[1] ?? '').matchAll(/^ {10}(\w+): (.*)$/gm)].map(x => [x[1], fill(x[2])]));
      const code = step.match(/^ {8}run: (?:\|\n([\s\S]*)|(.*))/m), output = path.join(dir, 'output'), summary = path.join(dir, 'summary');
      writeFileSync(output, ''); writeFileSync(summary, '');
      const r = spawnSync('bash', ['-e', '-c', fill(code[1]?.replace(/^ {10}/gm, '') ?? code[2])], { cwd: source, encoding: 'utf8', env: {
        PATH: `${dir}:${path.dirname(process.execPath)}:${process.env.PATH}`, NODE_OPTIONS: `--import=${path.join(dir, 'fetch.mjs')}`, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary,
        GITHUB_REPOSITORY: 'o/r', GITHUB_REF: github.ref, GITHUB_EVENT_NAME: event, GITHUB_ACTOR: actor, GITHUB_RUN_NUMBER: String(run), FAD_ACCESS_TOKEN: 't', EXPECTED_ID: 'id', TEST_BUILD: build, TEST_FILE: `${commit}${build}`, ...env, ...own } });
      status = r.status; log += r.stdout + r.stderr + readFileSync(summary, 'utf8');
      for (const line of readFileSync(output, 'utf8').split('\n').filter(Boolean)) steps[id].outputs[line.split('=')[0]] = line.slice(line.indexOf('=') + 1);
    } };
    const at = todo.findIndex(x => x.startsWith('name: Distribute'));
    const concurrency = text.match(/^ {4}concurrency:\n {6}group: (.*)\n {6}queue: max\n/m);
    return { group: concurrency && fill(concurrency[1]), check: () => go(todo.slice(0, at)), send: () => go(todo.slice(at)), result: () => ({ status, log, ...steps.delivered?.outputs }) };
  };
  const run = (...args) => { const x = job(...args); x.check(); x.send(); return x.result(); };
  /** 2つの job が同時に来る。同じ列なら順に、違えば後の job が確かめとアップロードの間に割り込む */
  const race = (first, second) => {
    if (first.group && first.group === second.group) { first.check(); first.send(); second.check(); second.send(); }
    else { first.check(); second.check(); second.send(); first.send(); }
  };
  const latest = os => { const r = read()[os][0]; return r && (Object.keys(sha).find(x => r.releaseNotes?.text.includes(sha[x])) ?? '読めない'); };
  return { job, run, race, latest, read, set: x => write({ ...read(), ...x }) };
}
const both = ['ios', 'android-deliver'], osOf = name => name.split('-')[0];

test('1. an older run started by a person never lands on top of a newer one while AUTO_DELIVER is off', t => {
  for (const name of both) {
    const w = world(t);
    assert.equal(w.run(name, 'B', { run: 12 }).status, 0);
    w.run(name, 'A', { run: 10 });
    assert.equal(w.latest(osOf(name)), 'B', name);
  }
});

test('2. a delivery started by a person is seen after AUTO_DELIVER is turned on, also by a push and a rerun', t => {
  for (const name of both) for (const [event, attempt] of [['workflow_dispatch', 1], ['push', 1], ['push', 2]]) {
    const w = world(t);
    w.run(name, 'B', { run: 12, AUTO_DELIVER: 'true' });
    w.run(name, 'A', { run: 10, event, attempt, AUTO_DELIVER: 'true' });
    assert.equal(w.latest(osOf(name)), 'B', `${name} ${event} ${attempt}`);
  }
});

test('3. Android is delivered when it is rerun after AUTO_DELIVER was turned back off', t => {
  const w = world(t);
  w.run('ios', 'A', { event: 'push', AUTO_DELIVER: 'true' });
  const r = w.run('android-deliver', 'A', { event: 'push', attempt: 2, AUTO_DELIVER: '' });
  assert.deepEqual([w.latest('ios'), w.latest('android'), r.status], ['A', 'A', 0]);
});

test('4. nothing gets in between the check and the upload', t => {
  for (const name of both) for (const order of ['AB', 'BA']) {
    const w = world(t), [first, second] = [...order].map((x, i) => w.job(name, x, { run: 10 + i }));
    w.race(first, second);
    assert.equal(w.latest(osOf(name)), 'B', `${name} ${order}`);
  }
});

// 上の4つのほかの並び。FAD の最新の物と、流す実行の組で決まる
test('the newest build on FAD decides, whoever started the run', t => {
  const release = (commit, run) => ({ name: `projects/1/apps/x/releases/${commit}`, buildVersion: '1', releaseNotes: { text: `x\n\n${run ? `run: ${run}\n` : ''}commit: ${commit.replace(/^[A-Z]/, x => sha[x])}` } });
  const mute = { name: 'projects/1/apps/x/releases/mute' };
  const quotes = { ...mute, releaseNotes: { text: `commit: ${sha.A}\n\n手で上げた` } };
  for (const name of both) for (const [event, attempt, AUTO_DELIVER] of [['workflow_dispatch', 1, ''], ['push', 1, 'true'], ['push', 2, '']]) {
    // 新しい順の一覧, 流すコミット, その結果の最新, 終了コード, 宛先を付けた物
    for (const [list, commit, latest, status, shared, options] of [
      [[], 'A', 'A', 0, ['new']],
      [[release('A')], 'B', 'B', 0, ['new']],
      // 実行がまだ動いていても、FAD に上がっていれば追い越されている
      [[release('C'), release('A')], 'B', 'C', 0, ['C']],
      [[release('B')], 'B', 'B', 0, ['B']],
      // 前に届いた B の上に古い A が乗っていれば、B の宛先を付け直しても届かない。作り直した物をアップロードする。
      // 中身が全く同じ物を FAD が新しいリリースにするかは、ここでは確かめていない
      [[release('A'), release('B')], 'B', 'B', 0, ['new']],
      [[release('B/7')], 'B', 'B', 0, ['B/7']],
      // 端末を足す実行は同じコミットでも配る。再実行では作り直さない
      [[release('B/7')], 'B', 'B', 0, ['new'], { provision_ios: true }],
      [[release('B/10')], 'B', 'B', 0, ['B/10'], { provision_ios: true }],
      [[release('C')], 'B', 'C', 0, ['C'], { provision_ios: true }],
      // どちらが新しいか決められない
      [[mute, release('A')], 'B', '読めない', 1, []],
      [[quotes], 'B', 'A', 1, []],
      [[release('X')], 'B', 'X', 1, []],
      [[release('9'.repeat(40))], 'B', '読めない', 1, []],
      // 検証用は、main に入る前の枝からも流す
      [[release('X', 9)], 'B', 'B', 0, ['new'], { target: 'stg' }],
      // 後から流した別の枝が最新なら、先に流した実行は乗らない。流した順が分からない時も
      [[release('X', 11)], 'B', 'X', 1, [], { target: 'stg' }],
      [[release('X')], 'B', 'X', 1, [], { target: 'stg' }],
      [[release('C')], 'B', 'C', 0, ['C'], { target: 'stg' }],
    ]) {
      const w = world(t), target = osOf(name), label = JSON.stringify([name, event, attempt, list.map(x => x.name), commit, options]);
      w.set({ [target]: list });
      const r = w.run(name, commit, { event, attempt, AUTO_DELIVER, ...options });
      assert.deepEqual([w.latest(target), r.status === 0 ? 0 : 1], [latest, status], label + r.log);
      assert.deepEqual(w.read().shared, shared.map(x => x === 'new' ? `${target}${list.length + 1}` : x), label);
      // 配らない時は、訳を残す
      if (status || shared[0] !== 'new') assert.match(r.log, status ? /::error::.*配らない/ : /配っていない（FAD に|新しく作っていない（/, label);
    }
  }
});

test('an APK whose number is lower than the latest on FAD is never delivered', t => {
  const numbers = (w, os) => w.read()[os].map(x => x.buildVersion);
  for (const provision_ios of [undefined, true]) for (const [first, second, target] of [['A', 'B', 'prod'], ['X', 'B', 'stg'], ...(provision_ios ? [['B', 'B', 'prod']] : [])]) {
    const w = world(t), go = (commit, run, build) => w.run('android-deliver', commit, { run, build, target, provision_ios });
    assert.equal(go(first, 10, '200').status, 0);
    const r = go(second, 11, '100');
    assert.equal(r.status, 1);
    assert.deepEqual(numbers(w, 'android'), ['200']);
    assert.match(r.log, /::error::.*（100）.*（200）.*直し方.*「全部の job を再実行」/);
    // 直し方のとおり、番号を付け直せば届く
    assert.equal(go(second, 11, '201').status, 0);
    assert.deepEqual(numbers(w, 'android'), ['201', '200']);
  }
  // 文字の並びではなく数で比べる。同じ番号は上書きできる。iOS は番号の小さい版も入る
  for (const [name, before, after, status] of [['android-deliver', '99', '100', 0], ['android-deliver', '100', '100', 0], ['android-deliver', '100', '', 1], ['ios', '200', '100', 0]]) {
    const w = world(t);
    w.run(name, 'A', { build: before });
    assert.equal(w.run(name, 'B', { build: after }).status, status, `${name} ${before} ${after}`);
  }
});

test('on stg, a run from before a rebase never lands on top of the newer one', t => {
  for (const name of both) {
    const os = osOf(name), stg = { target: 'stg' };
    // X を rebase した物が B。X の実行は、再実行でもビルドが遅れただけでも番号が小さい
    for (const attempt of [1, 2]) {
      const w = world(t);
      assert.equal(w.run(name, 'B', { run: 11, ...stg }).status, 0);
      const r = w.run(name, 'X', { run: 10, attempt, ...stg });
      assert.deepEqual([r.status, w.latest(os)], [1, 'B'], name);
      assert.match(r.log, /::error::.*直し方/);
      // 別の枝をわざと配る時は、新しく流す
      assert.equal(w.run(name, 'X', { run: 12, ...stg }).status, 0);
      assert.equal(w.latest(os), 'X');
    }
    // B をもう一度流した後は、その間に流した X も乗らない
    const w = world(t);
    w.run(name, 'B', { run: 11, ...stg });
    assert.match(w.run(name, 'B', { run: 13, ...stg }).log, /新しく作っていない/);
    assert.deepEqual([w.run(name, 'X', { run: 12, ...stg }).status, w.latest(os)], [1, 'B']);
    assert.match(w.read()[os][0].releaseNotes.text, /^x\n\nrun: 13\ncommit: \d{40}$/);
  }
});

test('a delivery is green only after its own commit and number became the latest on FAD', t => {
  for (const name of both) {
    const os = osOf(name);
    // 前に上げた物と全く同じファイルだと、CLI は成功で終わるが、最新は X のまま
    const w = world(t);
    w.run(name, 'B', { run: 10, build: '100', target: 'stg' });
    w.run(name, 'X', { run: 11, build: '100', target: 'stg' });
    const r = w.run(name, 'B', { run: 12, build: '100', target: 'stg' });
    assert.deepEqual([r.status, r.settled, r.delivered, w.latest(os)], [1, undefined, undefined, 'X'], name);
    assert.match(r.log, /::error::.*FAD の最新になっていない/);
    // 番号だけが違う時も赤
    const other = world(t), job = other.job(name, 'A', { build: '100' });
    job.check();
    other.set({ [os]: [{ name: 'projects/1/apps/x/releases/z', buildVersion: '101', file: 'A100' }] });
    job.send();
    assert.equal(job.result().status, 1, name);
    // 一覧への反映が少し遅れるだけなら緑
    const late = world(t);
    late.run(name, 'A');
    late.set({ lag: 3 });
    assert.equal(late.run(name, 'B').status, 0, name);
  }
});

test('nothing is uploaded when FAD or GitHub cannot be read', t => {
  for (const name of both) for (const host of ['firebaseappdistribution.googleapis.com', 'api.github.com']) for (const code of [403, 404, 500]) {
    const w = world(t);
    w.run(name, 'A');
    w.set({ status: { [host]: code } });
    const r = w.run(name, 'B', { run: 11 });
    assert.deepEqual([r.status, w.latest(osOf(name)), r.settled, r.delivered], [1, 'A', undefined, undefined], `${name} ${host} ${code}`);
  }
});

test('an upload that stopped before its note was written blocks later runs in red instead of guessing', t => {
  for (const name of both) {
    const w = world(t), target = osOf(name);
    w.set({ crash: true });
    assert.equal(w.run(name, 'A').status, 1);
    w.set({ crash: undefined });
    for (const commit of 'AB') assert.equal(w.run(name, commit).status, 1);
    // 手順書の直し方。そのリリースを消せば、次から配れる
    w.set({ [target]: [] });
    assert.equal(w.run(name, 'B').status, 0);
    assert.equal(w.latest(target), 'B');
  }
});

test('iOS tells the other jobs whether this commit, or a newer one, is on FAD', t => {
  const w = world(t), said = (...args) => { const { settled, delivered } = w.run('ios', ...args); return [settled, delivered]; };
  assert.deepEqual(said('B'), ['true', 'true']);
  assert.deepEqual(said('B'), ['true', 'true']);
  assert.deepEqual(said('A'), ['true', undefined]);
  // iOS だけが先に新しくなっていても、Android はその版まで届く
  w.run('android-deliver', 'A');
  assert.deepEqual([w.latest('ios'), w.latest('android')], ['B', 'A']);
});

test('the signing check names everything missing on both platforms', t => {
  const names = ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD', 'ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8', 'MATCH_PASSWORD', 'MATCH_SSH_KEY'];
  const all = Object.fromEntries(names.map(x => [`HAS_${x}`, 'true']));
  const repo = files => `[ "$1" = clone ] && exit 0\nprintf '%s\\n' ${files.map(x => `'${x}'`).join(' ')}`;
  const cert = 'certs/distribution/X.p12', profile = 'profiles/adhoc/AdHoc_com.equusanatomy.app.mobileprovision';
  const check = (git, env = {}) => {
    const r = runScript(t, 'scripts/deliver-signing-check.sh', { git, env: { FAD_PLATFORM: 'both', TARGET: 'prod', MATCH_GIT_URL: 'x', ...all, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.missing;
  };
  assert.equal(check(repo([cert, profile])), '');
  assert.match(check(repo([cert])), /^ios\t.*com\.equusanatomy\.app の AdHoc の profile\n$/);
  assert.match(check(repo([cert, profile]), { TARGET: 'stg' }), /com\.equusanatomy\.app\.stg の AdHoc/);
  assert.equal(check(repo([cert]), { ALLOW_NEW_PROFILE: 'true' }), '');
  assert.match(check(repo([profile])), /配布用の証明書/);
  assert.match(check('exit 1'), /証明書リポジトリを読む権限/);
  assert.equal(check('exit 1', { FAD_PLATFORM: 'android' }), '');
  const both = check(repo([cert]), { HAS_ANDROID_KEY_ALIAS: 'false', HAS_ASC_KEY_ID: 'false' });
  assert.match(both, /^android\t.*ANDROID_KEY_ALIAS$/m);
  assert.match(both, /^ios\t.*ASC_KEY_ID$/m);
  assert.match(both, /^ios\t.*profile$/m);
});

test('the same device list is not delivered twice at once', t => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'equus-sync-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'trigger.sh');
  writeFileSync(script, runOf('ios-device-sync.yml', 'Trigger iOS rebuild & redistribute'));
  const started = (runs, list = 'cat "$RUNS"') => {
    const log = path.join(dir, 'started');
    writeFileSync(log, '');
    writeFileSync(path.join(dir, 'runs.json'), JSON.stringify({ workflow_runs: runs }));
    const r = runScript(t, script, { gh: `if [ "$1" = api ]; then ${list}; else echo "$*" >> "$LOG"; fi`, env: { DIGEST: 'abc', GITHUB_REPOSITORY: 'o/r', RUNS: path.join(dir, 'runs.json'), LOG: log } });
    return [r.status, readFileSync(log, 'utf8').split('\n').length - 1];
  };
  const run = (status, digest) => ({ status, display_title: `Deliver (device sync ${digest})` });
  assert.deepEqual(started([]), [0, 1]);
  for (const status of ['queued', 'in_progress']) assert.deepEqual(started([run(status, 'abc')]), [0, 0]);
  // 終わった物は、失敗していればもう一度配る。届いた物は cache が止める
  assert.deepEqual(started([run('completed', 'abc'), run('in_progress', 'def')]), [0, 1]);
  const [status, count] = started([], 'exit 1');
  assert.notEqual(status, 0);
  assert.equal(count, 0);
  assert.match(readWorkflow('deliver.yml'), /^run-name: .*format\('Deliver \(device sync \{0\}\)', inputs\.device_digest\)/m);
});
