// skills-bridge.mjs — units/skills ↔ Skills over MCP 动态下发引擎 (ADR-0015 / ADR-0021)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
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

function parseOfficialFrontmatter(content, skillFile) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error(`MCP Skills requires YAML frontmatter: ${skillFile}`);
  const frontmatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const field = line.match(/^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/);
    if (!field) throw new Error(`Unsupported MCP Skill frontmatter field syntax: ${skillFile}`);
    let value = field[2];
    if (value.startsWith('"')) {
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed !== 'string') throw new Error('not a string');
        value = parsed;
      } catch {
        throw new Error(`Invalid quoted YAML scalar: ${skillFile}`);
      }
    } else if (value.startsWith("'")) {
      if (!/^'(?:[^']|'')*'$/.test(value)) throw new Error(`Invalid quoted YAML scalar: ${skillFile}`);
      value = value.slice(1, -1).replace(/''/g, "'");
    } else if (
      /^(?:[>|](?:[+-]?[1-9]?|[1-9][+-]?))$/.test(value)
      || /^[\[\]{}!,&*]/.test(value)
      || /^(?:true|false|null|~|[-+]?(?:(?:[0-9][0-9_]*)|(?:0o[0-7_]+)|(?:0x[0-9a-f_]+)|(?:0b[01_]+))(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|nan))$/i.test(value)
      || /^(?:- |\? |: )/.test(value)
    ) {
      throw new Error(`Unsupported MCP Skill frontmatter scalar syntax: ${skillFile}`);
    }
    frontmatter[field[1]] = value;
  }
  if (typeof frontmatter.name !== 'string' || !frontmatter.name || typeof frontmatter.description !== 'string' || !frontmatter.description) {
    throw new Error(`MCP Skill requires non-empty name and description: ${skillFile}`);
  }
  return frontmatter;
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function buildOfficialSkillCatalog(catalogDir) {
  const skills = new Map();
  const resources = new Map();
  if (!catalogDir || !fs.existsSync(catalogDir)) return { skills, resources };
  const catalogReal = fs.realpathSync(catalogDir);
  for (const entry of fs.readdirSync(catalogDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const skillDir = path.join(catalogDir, entry.name);
    const skillFile = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillFile)) continue;
    const skillReal = fs.realpathSync(skillDir);
    if (!isWithin(catalogReal, skillReal)) continue;
    const raw = fs.readFileSync(skillFile, 'utf8');
    const frontmatter = parseOfficialFrontmatter(raw, skillFile);
    if (frontmatter.name !== entry.name) throw new Error(`MCP Skill name must match its directory: ${skillFile}`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name) || frontmatter.name.length > 64) {
      throw new Error(`MCP Skill name is not valid Agent Skills syntax: ${frontmatter.name}`);
    }

    const root = fs.realpathSync(skillDir);
    const fileEntries = [];
    const visit = (dir, relativeDir = '') => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const absolute = path.join(dir, item.name);
        if (item.isSymbolicLink()) {
          throw new Error(`MCP Skill resource manifests do not follow symbolic links: ${absolute}`);
        }
        if (item.isDirectory()) {
          visit(absolute, path.posix.join(relativeDir, item.name));
          continue;
        }
        if (!item.isFile()) continue;
        const real = fs.realpathSync(absolute);
        if (!isWithin(root, real)) continue;
        const relative = path.posix.join(relativeDir, item.name);
        const uri = `skill://${frontmatter.name}/${relative.split(path.sep).join('/')}`;
        const bytes = fs.readFileSync(real);
        const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
        fileEntries.push({
          uri,
          digest,
          size: bytes.length,
        });
        resources.set(uri, {
          uri,
          file: real,
          root,
          digest,
          size: bytes.length,
          name: frontmatter.name,
          description: frontmatter.description,
          read() {
            const current = fs.realpathSync(real);
            if (!isWithin(root, current)) throw new Error(`Skill resource escaped its root: ${uri}`);
            const currentBytes = fs.readFileSync(current);
            const currentDigest = `sha256:${createHash('sha256').update(currentBytes).digest('hex')}`;
            if (currentBytes.length !== bytes.length || currentDigest !== digest) {
              throw new Error(`Skill resource changed after manifest creation: ${uri}`);
            }
            return currentBytes;
          },
        });
      }
    };
    visit(root);
    if (!fileEntries.some((file) => file.uri === `skill://${frontmatter.name}/SKILL.md`)) {
      throw new Error(`MCP Skill manifest is missing SKILL.md: ${skillFile}`);
    }
    if (fileEntries.length > 512 || fileEntries.reduce((total, file) => total + file.size, 0) > 16 * 1024 * 1024) {
      throw new Error(`MCP Skill exceeds SEP-2640 resource limits: ${skillFile}`);
    }
    const uri = `skill://${frontmatter.name}/SKILL.md`;
    skills.set(uri, { uri, frontmatter, resources: fileEntries });
  }
  return { skills, resources };
}

/**
 * 扫描并注册所有微观原子技能
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerSkillsBridge(server, bridgeOptions = {}) {
  const catalogDir = resolveSkillsCatalogDir(bridgeOptions.cwd || process.cwd());

  server.registerSkillsProtocol(buildOfficialSkillCatalog(catalogDir));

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
    '列出 ReasonWeave 官方微观工程原子技能库',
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
