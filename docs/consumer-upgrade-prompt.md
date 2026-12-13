# 严格固定版本项目的接入交接

> [v2.17.0 本地候选验收](consumer-candidate.md) · 未发布。下文涉及 npm 正式版的命令仍以 2.16.1 为准。

请在你自己的消费方会话内执行。保全主工作区、未提交六个载体和未跟踪审计记录，先逐项记录 Git 状态、文件哈希、手写差异及备份归属。不要恢复、清理或在主干上覆盖它们。先只读汇报，写入前确认本项目授权和可用候选包。不得更换长期全局安装。

在独立任务树登记 Scope。用隔离前缀分别验证项目锁定版和目标版 2.16.1，核对 CLI、实际 MCP、scripts/check-toolchain.mjs、CI、Git 工作流文档、core.hooksPath 及所有保护脚本。确认新命令确实可用后执行 lab consumer inspect --json 和 plan --json。旧版仅返回帮助时停止。缺少 delivery 策略先确定是否启用。禁止用桩一致代替完整验收。

若获迁移授权，保留严格版本检查，调整项目 pin、CI 和文档，评审已有六份差异，只接入明确受管内容。按 Playbook 30 执行正反例及真实提交，验证主干保护、Preflight、Orphan、pre-push 与实际子进程路径。禁止跳过 Hook。存在未知定制或二次修改就保全并报告。交付差异、版本、原始退出码、独立审计和真实 PR 状态。不要自行合并、发版或回写原工作区。

## Cowbell Math Pad 复验提示词

请在 Cowbell Math Pad 独立任务树中保留 PR #5 及未提交工作。确认上游获准使用的产物及摘要后，以隔离前缀对照原锁定版、2.14.0 与 2.16.1，不更改长期环境。记录六个载体手写区域和自定义 Hook 的摘要、权限，保留严格版本检查与 governance。用 rw consumer inspect --json 和 baton-worktree delivery --json 对照三个必要检查 05-protect-main、20-preflight、30-orphan-guard。仅在弃用副本移走再恢复每项。核实报错文字不进入 pins。审阅后实际执行 scripts/check-toolchain.mjs，失败即停止。对照隔离 rw-mcp start 的 tools/list、两个只读工具与当前 Host。缺项记录 UNKNOWN。提交、推送或改配置前核对本仓授权，提交后独立核验 tree、CI 对应 SHA 及审计回执。未经批准不合并、不发布。
