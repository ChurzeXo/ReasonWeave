// skills-bridge.mjs — units/skills ↔ Skills over MCP 动态下发引擎 (ADR-0015 / ADR-0021)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 寻找 units/skills/catalog 路径
 * @param {string} cwd
 * @returns {string|null}
 */
function resolveSkillsCatalogDir(cwd = process.cwd()) {
  if (process.env.REASONWEAVE_SKILLS_DIR && fs.existsSync(process.env.REASONWEAVE_SKILLS_DIR)) {
    return process.env.REASONWEAVE_SKILLS_DIR;
  }

  // 1. 相对模块位置: ../../../skills/catalog
  const relativeFromUnit = path.resolve(__dirname, '..', '..', '..', 'skills', 'catalog');
  if (fs.existsSync(relativeFromUnit)) {
    return relativeFromUnit;
  }

  // 2. 从 cwd 向上查找 units/skills/catalog
  let dir = cwd;
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, 'units', 'skills', 'catalog');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  return null;
}

/**
 * 简单解析 markdown frontmatter
 * @param {string} content
 * @returns {{ data: Record<string, string>, body: string }}
 */
function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { data: {}, body: content };
  }
  const yamlBlock = match[1];
  const body = match[2];
  const data = {};

  for (const line of yamlBlock.split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx !== -1) {
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      data[key] = val;
    }
  }

  return { data, body };
}

/**
 * 扫描并注册所有微观原子技能
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerSkillsBridge(server, bridgeOptions = {}) {
  const catalogDir = resolveSkillsCatalogDir(bridgeOptions.cwd || process.cwd());

  if (catalogDir && fs.existsSync(catalogDir)) {
    try {
      const entries = fs.readdirSync(catalogDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const skillFile = path.join(catalogDir, entry.name, 'SKILL.md');
        if (fs.existsSync(skillFile)) {
          const raw = fs.readFileSync(skillFile, 'utf8');
          const { data, body } = parseFrontmatter(raw);
          const skillName = data.name || entry.name;
          const skillDesc = data.description || `ReasonWeave 微观工程技能: ${skillName}`;

          server.registerSkill(skillName, skillDesc, body, {
            catalogPath: skillFile,
            ...data,
          });
        }
      }
    } catch {}
  }

  // 注册配套 MCP 工具以供兼容未开启原生 skills 扩展的客户端
  server.registerTool(
    'reasonweave_skills_list',
    '列出 ReasonWeave 官方微观工程原子技能库 (TDD, Debug, Verification, Brainstorming)',
    {
      type: 'object',
      properties: {},
    },
    async () => {
      const skills = server.listSkills();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(skills, null, 2),
          },
        ],
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );

  server.registerTool(
    'reasonweave_skills_get',
    '按需动态拉取并注入指定微观工程技能的完整 Playbook 与防合理化阻断表 (零污染切片)',
    {
      type: 'object',
      required: ['name'],
      properties: {
        name: {
          type: 'string',
          description: '技能名称 (如 test-driven-development, systematic-debugging)',
        },
      },
    },
    async (args) => {
      const skill = server.getSkill(args.name);
      if (!skill) {
        return {
          content: [{ type: 'text', text: `未找到技能: ${args.name}` }],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: `# ${skill.name}\n\n> 描述: ${skill.description}\n\n${skill.content}`,
          },
        ],
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );
}
