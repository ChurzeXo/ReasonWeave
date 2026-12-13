# 消费方升级写入审计

## 结论与边界

基线 ae203ad，实际 npm 正式包 2.12.1 和 2.13.0，以及任务分支 npm pack 候选。未读取或修改现场仓。匿名案例中，操作清单记录六个文件均由同一轮人工授权的外部批处理替换管理区，原标记 a34afaba，目标 8f1709bd。该脚本在副本生成块后直接写回，未对主干、Scope、项目 pin 或 CI 设门禁。它不是 npm 生命周期调用。没有复查现场，无法推断之后是否另有修改。

两个正式包的 postinstall SHA-256 均为 f09d0ad7ce177fa2328a0db13653373c732fbdbe068f1944c243d248baed19d6，sync-all-consumers 均为 2a8f1b9882d91099c376ad6bc21f1a81778c4b4c47f6c4d24df0b067b1bb4afa。隔离前缀真实升级前后项目摘要相同。随后单独调用历史批处理可在 main 写六个载体，恢复测试基线后直接 install 也可写。桩升级不迁移项目版本规则。旧 pin 拒绝新版是预期行为。上游缺陷为跨项目写入缺少逐仓授权、覆盖增强 Hook、路径保护不足及把局部一致误报为完整接入。

## 调用链与授权

表内“无”表示没有升级授权检查、分支或清洁检查、预览与回滚保证。只读项不需要写授权。操作名均指本包命令，第三方包装及用户脚本另审。

| 调用与代码 | 触发、目标与边界 | 历史风险及候选行为 |
|---|---|---|
| npm install -g、update、link → package.json → scripts/postinstall.mjs | npm 管理前缀、shim 和链接。脚本在 POSIX chmod 包内清单。无 preinstall、install、prepare | 未找到项目发现或刷桩调用。link 可切换全局来源，运行时漂移仍可能让多个项目失败。update/link 为静态追踪，未对长期环境执行。 |
| CLI → bin/lab.mjs doctor，handoff.mjs doctor、link --check、inspectStubDrift | 解析 PATH 和载体。可读用户目录和子路径 | 未见自动 install。doctor 不代替严格校验。无桩、漂移、业务不兼容是不同结论。 |
| CLI → lab init、zspec init → initProject → install --project | cwd 文档、Hub、脚本、忽略项、Hook、载体 | 旧版无且会重置 hooksPath 与复制同名 Hook。候选仅初建，写前验路径，已有 Hook 保留，不激活。无事务回滚，先在副本预演。 |
| CLI → baton init → cmdInit | 创建 .handoffs 配置、目录和 README | 旧版可指定 root。候选限当前初建目录，已有目标阻断。 |
| CLI → baton install → cmdInstall | 旧版无参可同时写项目、子目录和用户目录 | 旧版按标记替换，无。候选必须二选一，项目仅初建，限定根载体，拒绝未知块、链接、非 UTF-8。用户载体仍需自行备份。 |
| CLI → baton link → cmdLink | 维护用户命令入口，跨出 cwd | 显式写，支持 dry-run 和 remove，独立于项目授权，不能用任务树替换长期入口。 |
| CLI/npm run sync:consumers → scripts/sync-all-consumers.mjs | 旧版扫描默认或显式父目录，按名称生成 overlay、检测漂移并逐仓 install | 旧版无，非交互也会写。候选只读清点显式父目录，未指定不扫描。无批量授权推导。 |
| lab migrate → migrate | 原目录遍历文本替换，可跨仓 | 旧版支持 dry-run，写无回滚。候选禁写。 |
| MCP start → bridges，session brief、delivery、consumer inspect | 明确 cwd 的只读查询，delivery 可联网，inspect 不调用 GitHub | 真实 stdio 检验。工具列表里的写操作另需授权，不能用只读 MCP 调用 apply。 |
| baton status、check --fix、工单写操作、worktree allocate | 状态戳、Hub 元数据、工单、Git 与 Scope | 不属于零写查询。按已有工单及工作区契约执行，不负责升级。无独立通用 upgrade 或 repair 子命令。 |
| Skills、开关窗和发布 SOP | 指导调用 CLI/MCP。收尾可能写提交和交接。模板随包分发 | 技能读取不构成写授权。发布流程未发现自动刷仓步骤。旧提示需迁移，CLI 不能限制外部任意脚本。 |
| consumer plan、apply、recover → bin/consumer.mjs | 逐仓、独立任务树、显式摘要及 Scope。Git common dir 排他锁和备份 | 计划校验根、Git 身份、远端摘要、HEAD、分支、工作状态及证据，限已跟踪历史块。恢复拒绝第三种内容。详见 Playbook 30。 |

## 复验

在 macOS 或具备 POSIX Git、Node 和 npm 的隔离执行器中，先 npm pack 到临时目录，再执行 `node scripts/consumer-matrix.mjs /absolute/path/to/package.tgz`。脚本把 HOME、缓存、配置和安装前缀置于一次性目录，运行结束清理。使用 npm 官方 registry，真实提交及本地 bare remote，不模拟 GitHub 审批。A01–A10 对照生命周期、查询和主干，B01–B10 版本、来源与策略，C01–C10 定制及边界，D01–D10 双前缀严格门禁，E01–E10 中断、锁与恢复，F01–F10 组合案例。相同前提共用现场，断言失败即停止，不能将后续项目计入通过。E04 为持锁冲突，E05 为模式位注入，E02 为第五次替换前故障。日志只针对一次性样本。

静态判断不执行项目自定义脚本，不能确认其全部语义、动态 CI、正在运行的其他 MCP 进程、管理员保护或旁路。仅支持明确的历史中文块。严格固定、未知块、动态约束需要消费方独立评审。锁用于协作进程，无法阻止非协作写者在校验和替换之间竞争。不能将计划摘要当身份凭证。候选测试不能证明未来正式发布物、Windows 文件锁或现场项目已通过。

