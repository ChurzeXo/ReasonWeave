import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CATALOG_DIR = path.resolve(__dirname, '..', 'catalog');

describe('units/skills: 技能契约与不变量门禁 (ADR-0015)', () => {
  const entries = fs.readdirSync(CATALOG_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);

  it('官方技能目录包含核心工程与窗口入口技能', () => {
    const required = [
      'systematic-debugging',
      'test-driven-development',
      'verification-before-completion',
      'brainstorming',
      'goal-driven-execution',
      'rw-start',
      'rw-close',
      'rw-audit',
      'rw-audit-matrix',
      'session-window-sop',
    ];
    for (const req of required) {
      assert.ok(entries.includes(req), `缺失必须的技能: ${req}`);
    }
  });

  it('rw-close 技能包含固定关窗三步协议与接力提示词契约', () => {
    const closePath = path.join(CATALOG_DIR, 'rw-close', 'SKILL.md');
    assert.ok(fs.existsSync(closePath), '缺失 rw-close/SKILL.md');
    const content = fs.readFileSync(closePath, 'utf8');
    for (const token of [
      'baton anchor',
      '## 断点摘要',
      '## 已锁定约束',
      'baton progress',
      '/rw-start',
      '本窗口已存档，请关闭并新开窗口',
    ]) {
      assert.ok(content.includes(token), `rw-close/SKILL.md 缺少关键契约片段: ${token}`);
    }
    assert.ok(content.includes('commit the updated continuation file separately after anchoring'));
    assert.ok(content.includes('Do not run `baton anchor` again after that ticket commit'));
  });

  it('rw-close 与 session-window-sop 保证业务提交、anchor、tracked continuation 文件提交的顺序', () => {
    const close = fs.readFileSync(path.join(CATALOG_DIR, 'rw-close', 'SKILL.md'), 'utf8');
    const sop = fs.readFileSync(path.join(CATALOG_DIR, 'session-window-sop', 'SKILL.md'), 'utf8');
    for (const content of [close, sop]) {
      assert.match(content, /baton anchor <continuation-id> --commit HEAD/);
      assert.match(content, /\.handoffs\//);
      assert.match(content, /git status --porcelain/);
      assert.match(content, /Do not run `baton anchor` again|不要在该工单提交后重跑 anchor/);
    }
    assert.ok(close.indexOf('commit atomically on the current branch')
      < close.indexOf('baton anchor <continuation-id> --commit HEAD'));
    assert.ok(close.indexOf('baton anchor <continuation-id> --commit HEAD')
      < close.indexOf('commit the updated continuation file separately'));
    assert.ok(sop.indexOf('原子提交') < sop.indexOf('baton anchor <continuation-id> --commit HEAD'));
    assert.ok(sop.indexOf('baton anchor <continuation-id> --commit HEAD')
      < sop.indexOf('单独提交更新的 continuation 文件'));
  });

  it('rw-start 技能包含每轮目标进度、Restate Gate 与收紧自动关窗契约', () => {
    const startPath = path.join(CATALOG_DIR, 'rw-start', 'SKILL.md');
    assert.ok(fs.existsSync(startPath), '缺失 rw-start/SKILL.md');
    const content = fs.readFileSync(startPath, 'utf8');
    for (const token of [
      'Per-Turn Goal Status',
      '每轮回复最末尾',
      '除纯简短追问外',
      '唯一目标',
      '验收判据',
      '✅ 已实证',
      '⏳ 进行中',
      '❌ 未达标或受阻',
      '窗口裁决',
      '继续本窗',
      '✅ 已达标 → 已自动执行 rw-close 存档关窗',
      '🛑 明确受阻 → 建议执行 rw-close 存档并换窗',
      '主动加载并执行 `rw-close`',
      '无需等待用户确认',
      '无需写入 AI 客户端命令配置',
      '等待用户确认后再执行 `rw-close`',
      'sources.git.worktrees',
      'git worktree list --porcelain',
      'If exactly one worktree matches, use that `cwd`',
      'Restate Gate',
      '表层交付目标',
      '底层真问题',
      '默认假设与边界',
      'Sole bypass',
      '本轮新鲜实证（Exit 0）',
      '无未决假设',
      '严禁自动触发 `rw-close`',
    ]) {
      assert.ok(content.includes(token), `rw-start/SKILL.md 缺少关键契约片段: ${token}`);
    }
    assert.ok(
      content.indexOf('## Restate Gate') < content.indexOf('## Execute the goal'),
      'Restate Gate 必须位于 Execute the goal 之前'
    );
  });

  it('rw-audit 与 rw-audit-matrix 包含独立新窗口派单、实证双向举证、对抗性证伪与 Blocker/Advisory 分层契约', () => {
    const audit = fs.readFileSync(path.join(CATALOG_DIR, 'rw-audit', 'SKILL.md'), 'utf8');
    const matrix = fs.readFileSync(path.join(CATALOG_DIR, 'rw-audit-matrix', 'SKILL.md'), 'utf8');
    for (const token of [
      'SEPARATE NEW AUDIT WINDOW',
      'NEVER AUDIT IN THE ORIGIN WINDOW',
      'prove empirically',
      'unverified gaps',
      'Adversarial falsification',
      'implicit invariants',
      'Advisory',
    ]) {
      assert.ok(audit.includes(token), `rw-audit/SKILL.md 缺少关键契约片段: ${token}`);
    }
    for (const token of [
      'SEPARATE NEW AUDIT WINDOWS',
      'NEVER AUDIT INLINE',
      'Blocker dimensions',
      'Advisory',
      'prove empirically',
      'unverified gaps',
      'implicit invariants & adversarial counterexample falsification',
      'one Baton audit ticket per selected dimension',
    ]) {
      assert.ok(matrix.includes(token), `rw-audit-matrix/SKILL.md 缺少关键契约片段: ${token}`);
    }
  });

  for (const skillName of entries) {
    describe(`技能: ${skillName}`, () => {
      const skillPath = path.join(CATALOG_DIR, skillName, 'SKILL.md');
      const content = fs.readFileSync(skillPath, 'utf8');

      it('正文字节数严格小于 20,000 bytes (Skill Size Invariant)', () => {
        const byteSize = Buffer.byteLength(content, 'utf8');
        assert.ok(
          byteSize < 20000,
          `技能 ${skillName} 体积为 ${byteSize} bytes，超出了 20,000 bytes 硬上限！`
        );
      });

      it('包含标准 YAML Frontmatter (name 与 description)', () => {
        assert.match(content, /^---\s*\nname:\s*[\w-]+\s*\ndescription:\s*.+\s*\n---/m);
      });

      it('包含不可违背铁律 (The Iron Law)', () => {
        const hasIronLaw = content.includes('Iron Law') || content.includes('不可违背铁律');
        assert.ok(hasIronLaw, `技能 ${skillName} 缺失不可违背铁律小节！`);
      });

      it('包含防合理化阻断表 (Anti-Rationalization / Red Flags)', () => {
        const hasAntiRationalization =
          content.includes('Anti-Rationalization') ||
          content.includes('防合理化') ||
          content.includes('Red Flags');
        assert.ok(hasAntiRationalization, `技能 ${skillName} 缺失防合理化阻断表！`);
      });

      it('内部 references 引用文件真实物理存在', () => {
        const refMatches = content.matchAll(/references\/[\w-]+\.md/g);
        for (const m of refMatches) {
          const refFile = path.join(CATALOG_DIR, skillName, m[0]);
          assert.ok(fs.existsSync(refFile), `引用文件不存在: ${refFile}`);
        }
      });
    });
  }
});
