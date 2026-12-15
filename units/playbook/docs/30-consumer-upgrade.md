# 消费方升级与恢复

> [v2.17.2 接入与验收](../../../docs/consumer-candidate.md)

先在项目根以项目选定的运行时执行 `lab consumer inspect --json`。MCP 对应 `reasonweave_consumer_inspect(cwd, session_id)`。检查结果含本地路径，分享前脱敏。旧版命令可能只输出帮助，必须核对 engine=consumer 和 JSON 字段。桩一致仅表示载体正文一致。

| 操作 | 权限和证据 |
|---|---|
| READ_ONLY | inspect 不跑业务脚本或 Hook。核对实际 CLI 命中、副本、根载体、静态版本线索、策略、Hook 路径与工作树。其他 MCP 进程、远端保护、CI 和 Hook 实际执行一律另验。 |
| BATCH | `lab sync-consumers <parent>` 只读清点显式父目录的直接子项目，不写文件、Hook 或链接。没有目录不扫描；没有批量写模式。 |
| PLAN | lab consumer plan --json 与 inspect 共用快照，展示路径、前后 SHA-256、模式和阻断项。审批前在弃用副本检查具体差异，实际任务树重新规划。 |
| APPLY | 在已登记独立任务树以 lab consumer apply PLAN TICKET OWNER 授权这一份计划，参数来自工作树 Scope。只替换已核实的 2.12.1 中文管理块，逐文件验哈希。不得把可见的参数当成身份认证或代替人类授权。 |
| REPAIR | lab consumer recover PLAN TICKET OWNER 只撤销同一任务尚未提交的写入。未知块、缺桩、手工增强、策略及脚本冲突按人工评审补丁处理。 |
| BOOTSTRAP | 无历史无索引的新项目可用 lab init，或 baton init 加 baton install --project。手工审阅 Hook 后决定是否挂载。用户载体仅由显式 baton install --global 管理。 |

## 固定版本的项目

每个项目单独选取长期稳定的版本前缀。试迁时用临时 HOME、USERPROFILE、npm_config_cache、npm_config_userconfig 和独立 prefix 安装旧版与候选包。只在子进程 PATH 首位放对应 bin（Windows 用 prefix 本身），MCP 也用对应绝对入口并重启。分别运行 lab doctor --json 和项目原检查，核对全部命令物理来源。不要 npm link 到任务树。

1. 从干净基准创建独立任务树。用 baton-worktree scope set 登记工单、负责人、期限和明确文件清单。保留未跟踪证据。用旧环境验证旧基准，用新环境验证旧固定版本确实拒绝。
2. 保持严格校验，由项目维护者评审并同步修改精确 pin、CI、文档与必要政策。可选的 .reasonweave/consumer.json 示例为 `{"version":"2.13.0","deliveryRequired":true}`，字段见 bin/consumer.schema.json。版本范围、其他脚本和动态配置需人工核对。未要求 delivery 时缺失为 FEATURE_NOT_ENABLED，单独调用 delivery 仍会要求有效策略。
3. 用新环境执行检查和正常 git commit，确保真实 Hook 及其子进程也命中新前缀。若 Hook 从 HEAD 读取旧 pin，在项目内评审两阶段过渡检查，分别对基准与候选强制精确版本。没有可证明的过渡路径就停止。严禁跳过门禁。
4. 干净任务树重新规划，审查后执行。受管块外的手写区、换行、Hook、业务文件均由项目保有。再次检查 diff、link --check、项目负例、正常提交、PR CI 和独立审计。合并单独授权，合并后重验。未通过时保留任务树。

## 裁决与恢复

- 查询退出 0 表示完成静态检查。CURRENT 是单个载体匹配，PARTIALLY_ADOPTED 表示仍有可识别的历史块。VERIFICATION_REQUIRED 和 NOT_VERIFIED 均需另验。允许调查、开发及提交审查材料，提交业务变更与 PR 必须遵守原门禁。本工具永不批准合并。
- INCOMPATIBLE 为精确约束冲突，RUNTIME_MISMATCH 为命令缺失或物理来源错误，REQUIRED_GATE_MISSING 和 POLICY_INVALID 为必需策略缺失或无效。上述退出 1，停止常规交付，先在专用任务树修复。自定义内容本身不构成故障。
- WRITE_PROTECTED、SCOPE_REQUIRED、SCOPE_DENIED、UNSAFE_TO_APPLY、MANUAL_REVIEW_REQUIRED 等阻止自动写入。仅当 canApply=true 且获得该计划授权才能写。BLOCKED 或无法可靠读取退出 2，先核对现场。写命令退出 0 仅代表本次文件验证完成。
- 身份、远端、分支、HEAD、Scope、载体或约束变化均重做计划。Git common dir 下 rw-consumer-PLAN 保存原件和计划，目录存在即不可重用。中断后先保全现场，核对 rw-consumer.lock 中的 PID 和计划，仅由负责人确认没有存活写者后移走残锁。恢复要求同一身份、Scope、文件模式及原始或本次目标哈希。第三种内容停止并逐文件三方比对。重跑 inspect 和项目门禁。提交后按项目流程用反向提交恢复。不要重置整仓。备份随仓库保留，按项目保密与留存规则处理。

## ReasonWeave 自身发布后的消费方复核

发布后先安装已验证的精确版本，并运行 `lab doctor --json`、`lab consumer inspect --json`。对 ReasonWeave 自身仓库，以最新 `origin/main` 为目标检查载体；如果当前 shell 停在旧任务分支，不能把旧分支的 `UPGRADE_AVAILABLE` 当成主干发布遗漏，也不能为追平载体直接覆盖或快进旧任务分支。先核对 `origin/main` 和发行包中受管块的指纹；主干为 `CURRENT` 即完成自身载体复核。

若本机 npm TLS、`origin/main` 或 GitHub API 不可达，保留错误并标记本机核验 `NOT_VERIFIED`。不得将本机网络失败当成包未发布，也不得改用未核实的工作树安装。官方 Actions 的最终 `lab release verify --wait` 步骤若 5/5 成功，可作为该工作流的联网发布证据；否则待网络恢复后从最新 refs 重新运行核验。

## 必要检查与版本证据

比较 consumer 的 enforcement.requiredGates 与 delivery 的 requiredGates。先看 dir、overridden、items、blockers，再验证真实分发。PRESENT 只说明静态条件，不能证明 bash 分发器引用了子脚本。空 gates 阻断，未启用 delivery 的旧项目无需补配置。compatibility.pins 仅保留结构化声明，脚本和工作流命中移入 hints。将严格校验的执行结果独立附在审计回执中，失败即停止升级。旧计划需重新生成。

对照 tools/list 的 reasonweave/discovery、调用结果和宿主可用清单。旧会话未发现时先记录 UNKNOWN，获准后另启隔离进程对照。禁止擅自修改宿主配置。

## 复用定制审查前的验证顺序（ADR-0035 提案）

1. 先确定证明对象。开发机的 pre-commit、受管执行器的暂存树检查和 CI 对提交的复跑分开记账。CI 只能证明自己的运行。记录提交、树、父提交及仓库身份。
2. 从项目外的受保护策略取得签发者、工作流版本和信任根。用受支持的验证器核对签名、身份、对象摘要和声明类型。缺少独立验证器或私仓服务不可用时保留人工复核。
3. 重新获取签名撤销策略，核对版本与有效期。检查挑战是否已经消费，任何撤销、回滚、状态未知或超时均停止复用。查询不消费挑战。
4. 比对全部输入摘要，包含解释器、间接脚本、工具、锁文件和实际依赖。只有可证明输入封闭、独立审查仍有效且逐项相同，才可复用定制审查。每次提交仍须重新执行门禁。
5. 将验证报告摘要附到既有 Baton Evidence。缺少任一前提，在回执中记录未验证项，保持 reusable=false。不得通过本地配置启用自动信任。

## 消费方在线验签

参照 docs/consumer-trust.md。独立宿主固定项目、签发身份和到期时间。在指定提交运行 rw consumer verify --json，或调用 reasonweave_consumer_verify。仅 sourceReview.state=REUSABLE 允许复用列明文件的静态审查。禁止据此跳过 Hook、执行证明、独立审计或人类授权。私仓能力不足时保持阻断。
