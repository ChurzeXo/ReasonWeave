import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PREFLIGHT_CLI = path.resolve('units/preflight/preflight-cli.mjs');
const TEMPLATES_DIR = path.resolve('units/preflight/templates');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('units/preflight: preflight-cli.mjs template drift inspector', () => {
  it('supports --version, -v, --help, -h', () => {
    for (const flag of ['--version', '-v']) {
      const out = execFileSync(process.execPath, [PREFLIGHT_CLI, flag], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(out.includes(PKG_VERSION), `Expected ${PKG_VERSION} in ${out}`);
    }
    const help = execFileSync(process.execPath, [PREFLIGHT_CLI, '--help'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.match(help, /lab preflight inspect/);
    assert.match(help, /lab preflight update/);
  });

  it('classifies synced (including CRLF), drifted, customized, and missing templates accurately', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-inspect-'));
    try {
      // 1. synced (with Windows CRLF line endings -> must STILL be synced!)
      const wrapSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'wrap-up.md'), 'utf8').replace(/\n/g, '\r\n');
      fs.mkdirSync(path.join(tmpDir, 'docs', 'templates'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'docs', 'templates', 'wrap-up.md'), wrapSrc);

      // 2. drifted (modified old comment without customization markers)
      const checkSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'check.sh'), 'utf8')
        .replace('reasonweave/units/preflight', '~/Documents/lab/preflight/');
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'check-wrapup.sh'), checkSrc);

      // 3. customized (preflight.sh with overridden DOC_BUDGETS)
      const pfSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'preflight.sh'), 'utf8')
        .replace('DOC_BUDGETS="${DOC_BUDGETS:-AGENTS.md:150}"', 'DOC_BUDGETS="${DOC_BUDGETS:-AGENTS.md:200}"');
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), pfSrc);

      // 4. .githooks/pre-commit & 20-preflight left missing intentionally
      const report = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'inspect', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));

      assert.equal(report.version, PKG_VERSION);
      assert.equal(report.engine, 'preflight-inspector');
      assert.equal(report.summary.synced, 1);
      assert.equal(report.summary.drifted, 1);
      assert.equal(report.summary.customized, 1);
      assert.equal(report.summary.missing, 2);

      const byTarget = Object.fromEntries(report.templates.map(t => [t.target, t]));
      assert.equal(byTarget['docs/templates/wrap-up.md'].status, 'synced');
      assert.equal(byTarget['scripts/check-wrapup.sh'].status, 'drifted');
      assert.equal(byTarget['scripts/preflight.sh'].status, 'customized');
      assert.ok(byTarget['scripts/preflight.sh'].customization_reasons.includes('var:DOC_BUDGETS'));
      assert.equal(byTarget['.githooks/pre-commit'].status, 'missing');
      assert.equal(byTarget['.githooks/pre-commit.d/20-preflight'].status, 'missing');

      // update --dry-run must NOT modify disk and must mark customized as preserve-custom
      const dryPlan = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'update', '--dry-run', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(dryPlan.dry_run, true);
      const planByTarget = Object.fromEntries(dryPlan.plan.map(p => [p.target, p]));
      assert.equal(planByTarget['scripts/preflight.sh'].action, 'preserve-custom');
      assert.equal(planByTarget['scripts/check-wrapup.sh'].action, 'update');
      assert.equal(planByTarget['.githooks/pre-commit'].action, 'create');
      assert.equal(fs.existsSync(path.join(tmpDir, '.githooks', 'pre-commit')), false);
      assert.match(fs.readFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), 'utf8'), /AGENTS\.md:200/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('A3 deduplicates passing backlog items by default, lists failures, and supports --verbose', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-a3-'));
    try {
      execFileSync('git', ['init'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(tmpDir, '.gitignore'), '.codegraph/\n');
      fs.mkdirSync(path.join(tmpDir, 'docs', 'backlogs'), { recursive: true });

      for (let i = 1; i <= 4; i++) {
        fs.writeFileSync(
          path.join(tmpDir, 'docs', 'backlogs', `${i}-ok.md`),
          `## B-${i} 正常条目\n- 类型: future\n`
        );
      }

      // Default mode: 1 summary line, no per-file ✓
      const out = execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'run', '--dir', tmpDir],
        { encoding: 'utf8' }
      );
      assert.match(out, /✓ 4 个 backlog 条目格式正常/);
      assert.doesNotMatch(out, /✓ 1-ok\.md/);

      // --verbose: prints per-file ✓
      const vOut = execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--verbose'],
        { encoding: 'utf8' }
      );
      assert.match(vOut, /✓ 1-ok\.md/);
      assert.match(vOut, /✓ 4-ok\.md/);

      // Add 1 invalid file -> must fail and list exact violating file & missing field
      fs.writeFileSync(
        path.join(tmpDir, 'docs', 'backlogs', '5-bad.md'),
        `# missing header and marker\n`
      );
      let failed = false;
      try {
        execFileSync(
          process.execPath,
          [PREFLIGHT_CLI, 'run', '--dir', tmpDir],
          { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
      } catch (err) {
        failed = true;
        assert.equal(err.status, 1);
        assert.match(err.stdout, /✗ 格式缺（\^## B-, 类型）: docs\/backlogs\/5-bad\.md/);
        assert.match(err.stdout, /✓ 4 个 backlog 条目格式正常/);
      }
      assert.ok(failed, 'Expected preflight run to fail on invalid backlog entry');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports --json with A1-A5 timing, A2 managed-stub exclusion, and drifted template warning', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-json-'));
    try {
      execFileSync('git', ['init'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(tmpDir, '.gitignore'), '.codegraph/\n');

      // AGENTS.md: 3 user lines + 8 stub lines = 11 total lines, budget = 5
      const agentsLines = [
        '# AGENTS',
        'line 2',
        '<!-- handoff-stub:v2.1 begin -->',
        'stub 1',
        'stub 2',
        'stub 3',
        'stub 4',
        'stub 5',
        'stub 6',
        '<!-- handoff-stub:v2.1 end -->',
        'line 3',
      ];
      fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), agentsLines.join('\n') + '\n');

      // Custom doc with <!-- handoff-stub:begin --> ... <!-- handoff-stub:end -->
      fs.writeFileSync(
        path.join(tmpDir, 'CUSTOM.md'),
        ['# Custom', '<!-- handoff-stub:begin -->', 's1', 's2', 's3', 's4', '<!-- handoff-stub:end -->', 'end'].join('\n') + '\n'
      );

      // Install drifted scripts/preflight.sh (copy current template and tweak a comment so it's drifted)
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      const driftedSh = fs.readFileSync(path.join(TEMPLATES_DIR, 'preflight.sh'), 'utf8')
        .replace('通用 repo 不变量探针', '旧版 repo 不变量探针');
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), driftedSh);

      // Run with --json and --exclude-managed-stub and RECONCILE_CMD
      const res = execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json', '--exclude-managed-stub'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            DOC_BUDGETS: 'AGENTS.md:5 CUSTOM.md:4',
            RECONCILE_CMD: 'echo ok',
          },
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );

      const report = JSON.parse(res);
      assert.equal(report.ok, true);
      assert.equal(report.exit_code, 0);
      assert.equal(typeof report.total_ms, 'number');
      assert.equal(typeof report.sections.A1.duration_ms, 'number');
      assert.equal(typeof report.sections.A2.duration_ms, 'number');
      assert.equal(typeof report.sections.A3.duration_ms, 'number');
      assert.equal(typeof report.sections.A4.duration_ms, 'number');
      assert.equal(typeof report.sections.A5.duration_ms, 'number');
      assert.equal(typeof report.sections.A5.reconcile_cmd_ms, 'number');
      assert.equal(report.sections.A2.items[0].lines, 3);
      assert.equal(report.sections.A2.items[0].excluded_stub_lines, 8);
      assert.equal(report.sections.A2.items[1].lines, 2);
      assert.equal(report.sections.A2.items[1].excluded_stub_lines, 6);

      // Verify EXCLUDE_MANAGED_STUB=0 fails budget on AGENTS.md
      let budgetFailed = false;
      try {
        execFileSync(
          process.execPath,
          [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json'],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              DOC_BUDGETS: 'AGENTS.md:5',
              EXCLUDE_MANAGED_STUB: '0',
            },
            stdio: ['pipe', 'pipe', 'pipe'],
          }
        );
      } catch (err) {
        budgetFailed = true;
        assert.equal(err.status, 1);
        const failReport = JSON.parse(err.stdout);
        assert.equal(failReport.ok, false);
        assert.equal(failReport.sections.A2.items[0].lines, 11);
        assert.match(err.stderr, /落后于 ReasonWeave/);
      }
      assert.ok(budgetFailed, 'Expected EXCLUDE_MANAGED_STUB=0 to exceed budget');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('A6 守卫检测受保护 tracked 运行态/证据文件的未暂存增量污染，并放行显式已暂存更新（--strict-protected 可双拦）', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-a6-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });

      fs.writeFileSync(path.join(tmpDir, '.gitignore'), '.codegraph/\n');
      fs.mkdirSync(path.join(tmpDir, 'evidence'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'evidence', 'baseline.json'), '{"ok":true}\n');
      fs.writeFileSync(path.join(tmpDir, 'state.json'), '{"v":1}\n');
      fs.writeFileSync(
        path.join(tmpDir, 'preflight.conf'),
        'PROTECTED_TRACKED_PATHS="state.json evidence/"\n'
      );
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'init baseline'], { cwd: tmpDir, stdio: 'pipe' });

      // 1. 干净态通过
      const cleanJson = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(cleanJson.ok, true);
      assert.equal(cleanJson.sections.A6.ok, true);
      assert.equal(cleanJson.sections.A6.checked, true);
      assert.equal(cleanJson.sections.A6.mode, 'unstaged');
      assert.equal(cleanJson.sections.A6.dirty_count, 0);

      // 2. 未暂存修改 state.json + 受保护目录漏出未跟踪 evidence/leak.tmp -> 必须失败并点名
      fs.writeFileSync(path.join(tmpDir, 'state.json'), '{"v":999}\n');
      fs.writeFileSync(path.join(tmpDir, 'evidence', 'leak.tmp'), 'side effect\n');
      let dirtyFailed = false;
      try {
        execFileSync(
          process.execPath,
          [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json'],
          { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
      } catch (err) {
        dirtyFailed = true;
        assert.equal(err.status, 1);
        const failJson = JSON.parse(err.stdout);
        assert.equal(failJson.sections.A6.ok, false);
        assert.deepEqual(failJson.sections.A6.dirty_files.sort(), ['evidence/leak.tmp', 'state.json']);
      }
      assert.ok(dirtyFailed, 'Expected A6 to fail on unstaged tracked mutation and leaked untracked file');

      // 3. 清理 leak.tmp 并显式 git add state.json（正常更新提交）-> 默认 unstaged 模式放行，--strict-protected 拦截
      fs.rmSync(path.join(tmpDir, 'evidence', 'leak.tmp'));
      execFileSync('git', ['add', 'state.json'], { cwd: tmpDir, stdio: 'pipe' });

      const stagedPass = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(stagedPass.ok, true);
      assert.equal(stagedPass.sections.A6.ok, true);

      let strictFailed = false;
      try {
        execFileSync(
          process.execPath,
          [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json', '--strict-protected'],
          { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
      } catch (err) {
        strictFailed = true;
        assert.equal(err.status, 1);
        const sJson = JSON.parse(err.stdout);
        assert.equal(sJson.sections.A6.mode, 'any');
        assert.deepEqual(sJson.sections.A6.dirty_files, ['state.json']);
      }
      assert.ok(strictFailed, 'Expected --strict-protected to reject staged protected tracked change');

      // 4. 部分暂存后工作区又有未暂存副作用 (MM 态) -> 默认 unstaged 模式仍拦截
      fs.writeFileSync(path.join(tmpDir, 'state.json'), '{"v":1000}\n');
      let mmFailed = false;
      try {
        execFileSync(
          process.execPath,
          [PREFLIGHT_CLI, 'run', '--dir', tmpDir, '--json'],
          { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
      } catch (err) {
        mmFailed = true;
        assert.equal(err.status, 1);
        const mmJson = JSON.parse(err.stdout);
        assert.deepEqual(mmJson.sections.A6.dirty_files, ['state.json']);
      }
      assert.ok(mmFailed, 'Expected A6 to catch MM unstaged side effect');

      // 5. inspect 识别 preflight.sh 中的 var:PROTECTED_TRACKED_PATHS 定制
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      const customSh = fs.readFileSync(path.join(TEMPLATES_DIR, 'preflight.sh'), 'utf8')
        .replace('\nPROTECTED_TRACKED_PATHS="${PROTECTED_TRACKED_PATHS:-}"', '\nPROTECTED_TRACKED_PATHS="${PROTECTED_TRACKED_PATHS:-state.json}"');
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), customSh);
      const inspectReport = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'inspect', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      const pf = inspectReport.templates.find(t => t.target === 'scripts/preflight.sh');
      assert.equal(pf.status, 'customized');
      assert.ok(pf.customization_reasons.includes('var:PROTECTED_TRACKED_PATHS'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Fail-Closed 守卫：subcommand --help 退出 0，缺值或未知选项退出 2', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-guard-'));
    try {
      const helpOut = execFileSync(process.execPath, [PREFLIGHT_CLI, 'update', '--help'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.match(helpOut, /lab preflight update/);

      const badDir = spawnSync(process.execPath, [PREFLIGHT_CLI, 'inspect', '--dir', '--json'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(badDir.status, 2);

      const unknownFlag = spawnSync(process.execPath, [PREFLIGHT_CLI, 'update', '--bogus', '--dir', tmpDir], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(unknownFlag.status, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
