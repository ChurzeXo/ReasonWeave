import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const UNITS_DIR = path.join(ROOT, 'units');

function stripManagedStub(raw) {
  return raw.replace(/<!-- handoff-stub:[\s\S]*?<!-- handoff-stub:[^>]*end -->/g, '').trim();
}

describe('Agent 说明文档体积预算与反漂移可执行门禁', () => {
  const unitAgentDocs = fs.readdirSync(UNITS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(UNITS_DIR, entry.name, 'AGENTS.md'))
    .filter((filePath) => fs.existsSync(filePath));

  it('已发现全部 Unit AGENTS.md 且数量非空', () => {
    assert.ok(unitAgentDocs.length >= 8, `预期至少 8 份 Unit AGENTS.md，实际 ${unitAgentDocs.length}`);
  });

  for (const filePath of unitAgentDocs) {
    const rel = path.relative(ROOT, filePath);
    describe(`Unit 文档: ${rel}`, () => {
      const raw = fs.readFileSync(filePath, 'utf8');
      const hand = stripManagedStub(raw);

      it('手写正文严格控制在 2,500 bytes 与 40 行以内（高信噪比预算）', () => {
        const bytes = Buffer.byteLength(hand, 'utf8');
        const lines = hand ? hand.split('\n').length : 0;
        assert.ok(bytes <= 2500, `${rel} 手写正文 ${bytes} bytes 超出 2,500 bytes 预算，请下沉至 README/Skill/测试`);
        assert.ok(lines <= 40, `${rel} 手写正文 ${lines} 行超出 40 行预算`);
      });

      it('不包含硬编码本机路径（~/Documents/lab 或 /Users/）', () => {
        assert.doesNotMatch(hand, /~\/Documents\/lab|\/Users\/|[A-Z]:\\Users\\/i, `${rel} 残留硬编码本机路径`);
      });
    });
  }

  it('指针载体 GEMINI.md 手写正文保持轻量化（<= 3,000 bytes）', () => {
    const geminiPath = path.join(ROOT, 'GEMINI.md');
    const hand = stripManagedStub(fs.readFileSync(geminiPath, 'utf8'));
    const bytes = Buffer.byteLength(hand, 'utf8');
    assert.ok(bytes <= 3000, `GEMINI.md 手写正文 ${bytes} bytes 超出 3,000 bytes 指针预算`);
  });
});
