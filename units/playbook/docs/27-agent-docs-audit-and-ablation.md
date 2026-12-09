# 27 · 已有项目 Agent 说明文档审计、代码替代与消融实验手册

> 面向已有仓库（存在臃肿、漂移或多载体重复的 `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`.cursor/rules/*`、`SKILL.md`）。目标：**用可执行代码替代非结构化文字，用消融实验证明留下的每一行字都配得上上下文窗口。**

---

## 1. 第一步：客观盘点（先量尺寸，不凭感觉）

在仓库根目录运行盘点脚本，统计全部面向 Agent 的说明文档（剥离受管 `handoff-stub`）的手写字节数与行数：

```bash
node -e '
const fs = require("fs"), path = require("path");
const out = [];
(function walk(dir, d = 0) {
  if (d > 5) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "node_modules", ".worktrees", ".handoffs"].includes(e.name) || e.isSymbolicLink()) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, d + 1);
    else if (/^(AGENTS|CLAUDE|GEMINI|SKILL)\.md$|\.mdc$/i.test(e.name)) {
      const raw = fs.readFileSync(p, "utf8");
      const stub = (raw.match(/<!-- handoff-stub:[\s\S]*?<!-- handoff-stub:[^>]*end -->/) || [""])[0];
      out.push({ p, handB: Buffer.byteLength(raw) - Buffer.byteLength(stub), lines: raw.split("\n").length });
    }
  }
})(".");
out.sort((a, b) => b.handB - a.handB);
for (const x of out) console.log(`${String(x.handB).padStart(6)}B | ${String(x.lines).padStart(4)}L | ${x.p}`);
'
```

重点盯防三类红灯信号：
- 根 `AGENTS.md` 手写正文 `> 120 行` 或 `> 10 KB`；
- `CLAUDE.md` / `GEMINI.md` 与 `AGENTS.md` 存在整段复制粘贴；
- 文档里出现硬编码本机路径（`/Users/...`、`~/...`）、过时状态（`Proposed` 已转 `Accepted`）或旧 Hook 路径。

---

## 2. 第二步：四象限逐条处置（删 · 转 · 沉 · 留）

逐节审计每份文档，把每一段规则强制归入以下 4 个桶之一：

| 桶 | 判定特征 | 执行动作 |
|---|---|---|
| **① 直接删除（Delete）** | 已被现有类型检查、Lint、单测、CI 或 Pre-commit Hook 100% 强制覆盖；或已过时/与现网代码矛盾；或纯口号/大模型常识（如“写干净的代码”） | 直接删除，记录删除理由 |
| **② 代码化替代（Enforce in Code）** | 规则可机械判定（命名、目录依赖、禁止硬编码路径、CLI `--help`/`--version`、文档体积上限、导出接线），但目前只写在文字里 | 补写 Lint / Hook / Contract Test 并确认失败能真实阻断（Exit 1），随后**删掉对应长文** |
| **③ 下沉按需加载（Sink & Link）** | 仅在特定任务才用的长流程（发布 SOP、Windows 适配细则、多维审计、迁移指南、CLI 参数大全） | 移入 `SKILL.md`、`docs/sop/` 或 `README.md`，原位置只留 **1 行红线 + 文件指针** |
| **④ 保留（Keep）** | 冷启动必须知道、无法机械判定、且去掉后 Agent 确实会犯错的边界（如人类审批门、不可逆生产操作禁令、跨仓边界） | 精炼至 1–2 行保留，并进入第三步消融验证 |

---

## 3. 第三步：消融实验协议（Ablation Experiment）

对「拿不准删了会不会让 Agent 退化」的规则，不做口头争论，用**最小消融实验**实证：

1. **选定基准任务集**：挑 3–5 个历史真实踩坑场景（例如：新增 CLI 忘接线、在 `main` 误开工、跳过测试宣称完成、误改受保护配置）。
2. **构造对照分支 / 隔离沙箱**：
   - **对照组（Full）**：保留原完整 `AGENTS.md`；
   - **实验组（Ablated）**：移除待评估段落（同时保留所有可执行 Hook / 测试）。
3. **运行与判定（Prove Empirically）**：
   - 分别在新窗口执行同一基准任务，观察：① 是否触发既有 Hook/测试拦截并自动自愈？② 是否产生返工或错误架构决策？
   - **裁决铁律**：
     - 若移除后行为无退化，或物理门禁直接拦住并引导自愈 → **该段文字不值得占上下文，永久删除**；
     - 若移除后 Agent 在触达门禁前走入严重死胡同或破坏无法机检的业务边界 → **保留并压缩为 1–2 行高信噪比红线**。

---

## 4. 第四步：锁死防反弹（可执行门禁）

审计瘦身完成后，必须把成果焊进自动化门禁，防止三个月后重新膨胀：

1. **接入 `preflight.sh` 预算**：在 `preflight.conf` 设置 `DOC_BUDGETS="AGENTS.md:120 CLAUDE.md:60"`（`EXCLUDE_MANAGED_STUB=1` 自动排除受管接入桩）。
2. **接入仓库契约单测**：新增类似 `agent-docs-budget.test.mjs` 的自动化测试，对根/子目录 `AGENTS.md` 的手写字节数、行数、禁用硬编码路径、禁用已退役旧术语做常驻回归校验。
3. **验证受管桩完整**：若项目使用 ReasonWeave Baton，跑 `baton link --check` 确认所有载体 `stub:sha256` 完好无损。

---

## 5. 可直接复用的审计提示词（发给独立审计窗口）

```text
请按 units/playbook/docs/27-agent-docs-audit-and-ablation.md 审计本仓库所有面向 Agent 的说明文档（AGENTS.md / CLAUDE.md / GEMINI.md / .cursor/rules / SKILL.md）：
1. 先输出各文件手写字节数、行数与受管桩体积清单；
2. 逐节按「① 删除 / ② 代码化替代 / ③ 下沉指针 / ④ 保留」四象限给出处置表，点出与代码/测试重复、已漂移过时或硬编码路径的条目；
3. 对可代码化条目直接补齐可执行契约测试或 Lint 规则（先验真实拦截 Exit 1），再删除对应冗余文字；
4. 对存疑规则给出最小消融实验设计；
5. 全程不得破坏受管 handoff-stub，改动后运行全量测试并给出瘦身前后字节数对比实证。
```
