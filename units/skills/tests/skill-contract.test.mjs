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
