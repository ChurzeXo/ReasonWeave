import fs from 'node:fs';
import path from 'node:path';

const OUTDATED_CAPABILITY_RULES = [
  {
    id: 'orphan-pyproject-outdated',
    pattern: /(?:orphan|lab-orphan|check-deps)[^\n]*(?:不支持|暂不支持|does not support|no support for)[^\n]*(?:pyproject\.toml|python|cargo\.toml|rust)/i,
    message: '检测到过时的 orphan check-deps 能力限制描述（新版 ReasonWeave lab-orphan 已原生支持 pyproject.toml 与 Cargo.toml 依赖可达性检查）',
  },
  {
    id: 'hardcoded-lab-path',
    pattern: /~\/Documents\/lab\/(?:handoffs|preflight|adr|backlog|review-gate|orphan|skills)/,
    message: '检测到硬编码的 ~/Documents/lab/... 路径（建议统一替换为动态指针 $(lab path <unit>)）',
  },
];

export function detectOutdatedCapabilityNotes(repoDir) {
  const candidates = [
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    'README.md',
    'preflight.conf',
  ];

  const docsDir = path.join(repoDir, 'docs');
  if (fs.existsSync(docsDir) && fs.lstatSync(docsDir).isDirectory()) {
    try {
      for (const f of fs.readdirSync(docsDir)) {
        if (f.endsWith('.md')) candidates.push(path.join('docs', f));
      }
    } catch {}
  }

  const findings = [];
  for (const rel of candidates) {
    const full = path.join(repoDir, rel);
    if (!fs.existsSync(full) || !fs.lstatSync(full).isFile()) continue;
    const lines = fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const rule of OUTDATED_CAPABILITY_RULES) {
        if (rule.pattern.test(line)) {
          findings.push({
            id: rule.id,
            file: rel.replace(/\\/g, '/'),
            line: i + 1,
            snippet: line.trim().slice(0, 120),
            message: rule.message,
          });
        }
      }
    }
  }
  return findings;
}
