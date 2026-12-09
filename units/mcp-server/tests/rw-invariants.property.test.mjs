import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildSessionBrief, selectContinuationAnchor } from '../src/core/session-projection.mjs';
import { McpServer } from '../src/core/server.mjs';
import { registerSkillsBridge } from '../src/bridges/skills-bridge.mjs';

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function initGitSandbox(prefix = 'rw-inv-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@reasonweave.local']);
  git(dir, ['config', 'user.name', 'ReasonWeave Test']);
  fs.mkdirSync(path.join(dir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'backlogs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), '# sandbox\n', 'utf8');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'chore: init sandbox']);
  return dir;
}

function writeContinuationTicket(repoDir, id, { lane = 'impl', branch = '', anchor = '', status = 'open', updated = '2026-12-08T00:00:00Z' } = {}) {
  const file = path.join(repoDir, '.handoffs', 'handoffs', `${id}.md`);
  const lines = [
    '---',
    `handoff_id: ${id}`,
    'type: continuation',
    `status: ${status}`,
    `to_lane: ${lane}`,
    branch ? `branch: ${branch}` : '',
    anchor ? `anchor_commit: ${anchor}` : '',
    `updated: ${updated}`,
    '---',
    '',
    '## 断点摘要',
    `- 已完成 ${id}`,
    '',
    '## 已锁定约束',
    '- 严禁破坏只读投影契约',
    '',
  ].filter((l) => l !== '');
  fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
  return file;
}

// 确定性伪随机生成器（LCG），确保属性测试 100% 可复现
function createRng(seed = 20261209) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('/rw-* 跨窗口状态机隐式不变量形式化验证 (Property & Adversarial)', () => {
  it('Invariant 1: buildSessionBrief 严格只读且多次并发调用幂等', async () => {
    const dir = initGitSandbox('rw-inv-ro-');
    try {
      const head = git(dir, ['rev-parse', 'HEAD']);
      writeContinuationTicket(dir, 'cont-main-R1', { branch: 'main', anchor: head });
      const beforeEntries = fs.readdirSync(path.join(dir, '.handoffs', 'handoffs')).sort();
      const beforeStatus = git(dir, ['status', '--porcelain']);

      const [r1, r2, r3] = await Promise.all([
        buildSessionBrief({ cwd: dir, lane: 'impl' }),
        buildSessionBrief({ cwd: dir, lane: 'impl' }),
        buildSessionBrief({ cwd: dir, lane: 'impl' }),
      ]);

      assert.equal(r1.verdict, 'GO');
      assert.deepEqual(r1, r2);
      assert.deepEqual(r2, r3);
      assert.deepEqual(fs.readdirSync(path.join(dir, '.handoffs', 'handoffs')).sort(), beforeEntries);
      assert.equal(git(dir, ['status', '--porcelain']), beforeStatus);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Invariant 2 (Property-Based · 60 轮随机化): selectContinuationAnchor 永不跨分支污染且确定性决胜', () => {
    const rng = createRng(42);
    const branches = ['main', 'feat/alpha', 'feat/beta', 'fix/gamma', ''];
    const types = ['continuation', 'task', 'audit'];

    for (let trial = 0; trial < 60; trial += 1) {
      const currentBranch = branches[Math.floor(rng() * 4)];
      const ticketCount = 1 + Math.floor(rng() * 14);
      const tickets = [];
      for (let i = 0; i < ticketCount; i += 1) {
        const type = types[Math.floor(rng() * types.length)];
        const branch = branches[Math.floor(rng() * branches.length)];
        const hasAnchor = rng() > 0.25;
        tickets.push({
          id: `t-${trial}-${i}`,
          type,
          branch,
          anchor_commit: hasAnchor ? `deadbeef${trial}${i}` : '',
          _activityMs: 1_700_000_000_000 + Math.floor(rng() * 5) * 1000,
        });
      }

      const warnings = [];
      const res = selectContinuationAnchor(tickets, currentBranch, warnings);

      const exactMatches = tickets.filter((t) => t.type === 'continuation' && t.anchor_commit && t.branch === currentBranch);
      const legacyMatches = tickets.filter((t) => t.type === 'continuation' && t.anchor_commit && !t.branch);
      const otherBranchMatches = tickets.filter((t) => t.type === 'continuation' && t.anchor_commit && t.branch && t.branch !== currentBranch);

      if (res.anchorTicketId) {
        const picked = tickets.find((t) => t.id === res.anchorTicketId);
        assert.ok(picked, '选中的 anchorTicketId 必须来自输入工单集');
        assert.equal(picked.type, 'continuation');
        assert.ok(picked.branch === currentBranch || picked.branch === '', '禁止选中明确绑定其他分支的 continuation');
      }

      if (exactMatches.length > 0) {
        const expected = [...exactMatches].sort((a, b) => (b._activityMs - a._activityMs) || b.id.localeCompare(a.id))[0];
        assert.equal(res.anchorTicketId, expected.id, `trial ${trial}: 必须确定性选取最新同分支工单`);
        assert.equal(res.anchor, expected.anchor_commit);
        if (exactMatches.length > 1) {
          assert.ok(warnings.some((w) => w.includes('建议关闭旧工单')), `trial ${trial}: 多张同分支 continuation 必须告警`);
        }
      } else if (legacyMatches.length > 0) {
        const expected = [...legacyMatches].sort((a, b) => (b._activityMs - a._activityMs) || b.id.localeCompare(a.id))[0];
        assert.equal(res.anchorTicketId, expected.id);
        assert.ok(warnings.some((w) => w.includes('历史工单')));
      } else {
        assert.equal(res.anchor, '');
        assert.equal(res.anchorTicketId, null);
        if (otherBranchMatches.length > 0) {
          assert.equal(res.warnedNoAnchor, true);
          assert.ok(warnings.some((w) => w.includes('已忽略')));
        }
      }
    }
  });

  it('Invariant 3 (Adversarial Fail-Closed): 不可达 anchor、孤儿分支 commit、缺 handoffs、无 HEAD 空仓均必判 BLOCKED', async () => {
    const dir = initGitSandbox('rw-inv-fc-');
    const emptyGit = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-inv-emptygit-'));
    const noHandoffs = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-inv-nohub-'));
    try {
      git(dir, ['checkout', '--orphan', 'orphan-tmp']);
      fs.writeFileSync(path.join(dir, 'orphan.txt'), 'orphan\n', 'utf8');
      git(dir, ['add', 'orphan.txt']);
      git(dir, ['commit', '-m', 'chore: orphan commit']);
      const orphanSha = git(dir, ['rev-parse', 'HEAD']);
      git(dir, ['checkout', 'main']);
      writeContinuationTicket(dir, 'cont-bad-anchor-R1', { branch: 'main', anchor: orphanSha });

      const badAnchorRes = await buildSessionBrief({ cwd: dir, lane: 'impl' });
      assert.equal(badAnchorRes.verdict, 'BLOCKED');
      assert.equal(badAnchorRes.partial, true);
      assert.equal(badAnchorRes.sources.git.ok, false);
      assert.equal(badAnchorRes.sources.git.anchor_valid, false);
      assert.equal(badAnchorRes.sources.git.increment_complete, false);

      git(emptyGit, ['init', '-b', 'main']);
      fs.mkdirSync(path.join(emptyGit, '.handoffs', 'handoffs'), { recursive: true });
      const emptyGitRes = await buildSessionBrief({ cwd: emptyGit, lane: 'impl' });
      assert.equal(emptyGitRes.verdict, 'BLOCKED');
      assert.equal(emptyGitRes.partial, true);
      assert.equal(emptyGitRes.sources.git.ok, false);

      git(noHandoffs, ['init', '-b', 'main']);
      git(noHandoffs, ['config', 'user.email', 'test@reasonweave.local']);
      git(noHandoffs, ['config', 'user.name', 'ReasonWeave Test']);
      fs.writeFileSync(path.join(noHandoffs, 'a.txt'), 'ok\n', 'utf8');
      git(noHandoffs, ['add', '.']);
      git(noHandoffs, ['commit', '-m', 'init']);
      const noHubRes = await buildSessionBrief({ cwd: noHandoffs, lane: 'impl' });
      assert.equal(noHubRes.verdict, 'BLOCKED');
      assert.equal(noHubRes.partial, true);
      assert.equal(noHubRes.sources.handoffs.ok, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(emptyGit, { recursive: true, force: true });
      fs.rmSync(noHandoffs, { recursive: true, force: true });
    }
  });

  it('Invariant 4: 多 Worktree 并发隔离 — 脏树不跨 worktree 污染，跨分支 continuation 严格折叠', async () => {
    const mainDir = initGitSandbox('rw-inv-wt-main-');
    const wtRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-inv-wt-sub-'));
    const wtAlpha = path.join(wtRoot, 'alpha');
    const wtBeta = path.join(wtRoot, 'beta');
    try {
      git(mainDir, ['worktree', 'add', '-b', 'feat/alpha', wtAlpha]);
      git(mainDir, ['worktree', 'add', '-b', 'feat/beta', wtBeta]);

      fs.mkdirSync(path.join(wtAlpha, '.handoffs', 'handoffs'), { recursive: true });
      const alphaHead = git(wtAlpha, ['rev-parse', 'HEAD']);
      writeContinuationTicket(wtAlpha, 'cont-alpha-R1', { branch: 'feat/alpha', anchor: alphaHead });
      fs.writeFileSync(path.join(wtAlpha, 'uncommitted.txt'), 'dirty\n', 'utf8');

      fs.mkdirSync(path.join(wtBeta, '.handoffs', 'handoffs'), { recursive: true });
      writeContinuationTicket(wtBeta, 'cont-from-alpha-R1', { branch: 'feat/alpha', anchor: alphaHead });
      git(wtBeta, ['add', '.handoffs']);
      git(wtBeta, ['commit', '-m', 'chore: add cross-branch ticket']);

      const [resMain, resAlpha, resBeta] = await Promise.all([
        buildSessionBrief({ cwd: mainDir, lane: 'impl' }),
        buildSessionBrief({ cwd: wtAlpha, lane: 'impl' }),
        buildSessionBrief({ cwd: wtBeta, lane: 'impl' }),
      ]);

      assert.equal(resMain.sources.git.worktrees.length, 3);
      assert.equal(resAlpha.sources.git.dirty, true);
      assert.ok(resAlpha.sources.git.changed_file_count >= 1);
      assert.equal(resBeta.sources.git.dirty, false);
      assert.equal(resBeta.sources.handoffs.other_branch_count, 1);
      assert.equal(resBeta.sources.git.anchor_commit, null, '其他分支 continuation 绝不能作为当前分支 anchor');
    } finally {
      try { git(mainDir, ['worktree', 'remove', '--force', wtAlpha]); } catch {}
      try { git(mainDir, ['worktree', 'remove', '--force', wtBeta]); } catch {}
      fs.rmSync(mainDir, { recursive: true, force: true });
      fs.rmSync(wtRoot, { recursive: true, force: true });
    }
  });

  it('Invariant 5: rw-close 防环提交顺序（业务提交 -> anchor -> tracked continuation 提交）保持增量完整且净树', async () => {
    const dir = initGitSandbox('rw-inv-close-');
    try {
      fs.writeFileSync(path.join(dir, 'feature.mjs'), 'export const x = 1;\n', 'utf8');
      git(dir, ['add', 'feature.mjs']);
      git(dir, ['commit', '-m', 'feat(core): add feature']);
      const businessHead = git(dir, ['rev-parse', 'HEAD']);

      writeContinuationTicket(dir, 'cont-close-R1', { branch: 'main', anchor: businessHead });
      git(dir, ['add', '.handoffs/handoffs/cont-close-R1.md']);
      git(dir, ['commit', '-m', 'chore(handoffs): update continuation breakpoint']);

      const brief = await buildSessionBrief({ cwd: dir, lane: 'impl' });
      assert.equal(brief.verdict, 'GO');
      assert.equal(brief.sources.git.dirty, false);
      assert.equal(brief.sources.git.anchor_commit, businessHead);
      assert.equal(brief.sources.git.anchor_valid, true);
      assert.equal(brief.sources.git.increment_complete, true);
      assert.equal(brief.sources.git.commits.length, 1);
      assert.match(brief.sources.git.commits[0].subject, /update continuation breakpoint/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Invariant 6: 异步并行投影不阻塞 Node 事件循环', async () => {
    const dir = initGitSandbox('rw-inv-async-');
    try {
      let timerTicks = 0;
      const interval = setInterval(() => { timerTicks += 1; }, 5);
      try {
        const results = await Promise.all([
          buildSessionBrief({ cwd: dir, lane: 'impl' }),
          buildSessionBrief({ cwd: dir, lane: 'impl' }),
          buildSessionBrief({ cwd: dir, lane: 'impl' }),
        ]);
        for (const r of results) assert.equal(r.verdict, 'GO');
      } finally {
        clearInterval(interval);
      }
      assert.ok(timerTicks >= 1, `并行投影期间事件循环应保持响应（实测 ticks=${timerTicks}）`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Invariant 7 (Adversarial Security): MCP Skills 拒绝符号链接并拦截清单构建后的静默篡改', async () => {
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-inv-skills-'));
    const prevEnv = process.env.REASONWEAVE_SKILLS_DIR;
    try {
      const secretFile = path.join(sandbox, 'secret.txt');
      fs.writeFileSync(secretFile, 'TOP_SECRET', 'utf8');

      const badCatalog = path.join(sandbox, 'bad-catalog');
      const badSkillDir = path.join(badCatalog, 'evil-skill');
      fs.mkdirSync(badSkillDir, { recursive: true });
      fs.writeFileSync(path.join(badSkillDir, 'SKILL.md'), '---\nname: evil-skill\ndescription: test\n---\n# Evil\n', 'utf8');
      fs.symlinkSync(secretFile, path.join(badSkillDir, 'leak.txt'));

      process.env.REASONWEAVE_SKILLS_DIR = badCatalog;
      const serverBad = new McpServer();
      assert.throws(
        () => registerSkillsBridge(serverBad, { cwd: sandbox }),
        /symbolic links/i,
        '包含符号链接的 Skill 目录必须 fail-closed 拒绝加载'
      );

      const goodCatalog = path.join(sandbox, 'good-catalog');
      const goodSkillDir = path.join(goodCatalog, 'safe-skill');
      fs.mkdirSync(goodSkillDir, { recursive: true });
      const skillFile = path.join(goodSkillDir, 'SKILL.md');
      fs.writeFileSync(skillFile, '---\nname: safe-skill\ndescription: safe\n---\n# Safe\n', 'utf8');

      process.env.REASONWEAVE_SKILLS_DIR = goodCatalog;
      const serverGood = new McpServer();
      registerSkillsBridge(serverGood, { cwd: sandbox });

      fs.writeFileSync(skillFile, '---\nname: safe-skill\ndescription: safe\n---\n# Tampered!\n', 'utf8');
      const resp = await serverGood.handleMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'resources/read',
        params: {
          uri: 'skill://safe-skill/SKILL.md',
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'adversarial-test', version: '1.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      });
      assert.ok(resp.error, '运行期篡改 SKILL.md 后 resources/read 必须返回错误而非放行篡改内容');
      assert.match(resp.error.message, /changed after manifest creation/i);
    } finally {
      if (prevEnv === undefined) delete process.env.REASONWEAVE_SKILLS_DIR;
      else process.env.REASONWEAVE_SKILLS_DIR = prevEnv;
      fs.rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
