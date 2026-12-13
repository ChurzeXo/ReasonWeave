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

## 独立审计与样本证据

独立审计 GO，审计代码 fa164af，独立 tarball 245cbaf2。先前发现的同名 Hook 覆盖、符号链接越界和 UTF-16 损坏已复验。额外实测在恢复前已存在的 Hook 摘要 23aaded7 保持，恢复后正常提交成功、清空载体提交退出 1。孤儿增量检查 4 个新符号，新增孤儿 0。影响图为 high，bin 下两个入口未匹配图谱，另用真实包实测。

下表来自 03a8158 打包复验，包摘要 26c54c64。每行表示样本断言达到右列预期，负例的非零退出是预期拦截。共同前提、完整参数和顺序见 scripts/consumer-matrix.mjs。摘要为模拟项目内容与 Git 状态的 SHA-256 前十二位，记录在对应检查点，共用检查点的多项断言共用命令。全程不使用真实消费仓或长期安装。B09 由 ef49724 补跑，哈希列展示原项目，另两个项目均分别断言前后摘要不变。

|编号|命令摘要与退出码|项目摘要|预期与实测|
|---|---|---|---|
|A01|npm install 2.12.1 + init + install [0]|3d3b930466b4|初始化旧桩|
|A02|npm install 2.13.0 [0]|3d3b930466b4|仅更新前缀|
|A03|snapshot [0]|3d3b930466b4|摘要一致|
|A04|lab doctor [0]|3d3b930466b4|体检无项目写|
|A05|baton link --check [1]|3d3b930466b4|旧桩拒绝且无项目写|
|A06|rw-mcp start / session brief [0]|3d3b930466b4|真实 brief 无项目写|
|A07|baton-worktree delivery [1]|3d3b930466b4|缺策略拒绝且无项目写|
|A08|rw-mcp start [0]|3d3b930466b4|启动无项目写|
|A09|lab sync-consumers $TMP [0] → git restore --worktree [0] → baton install --project [0] → npm install -g [0] → lab sync-consumers $TMP [0]|45a01826ffea|旧批量改六文件，候选清点不写|
|A10|baton install --project [1] → lab consumer inspect [0]|45a01826ffea|旧 install 改六文件，候选拒写|
|B01|git worktree add [0] → baton-worktree scope set [0] → lab consumer plan [0]|f3f5c6415644|新引擎识别六份旧桩|
|B02|lab consumer inspect [1]|42a86a6f90e2|旧 CI pin 阻断|
|B03|lab consumer inspect [1]|c6c1817cc919|旧脚本 pin 阻断|
|B04|lab consumer inspect [0]|45a01826ffea|策略可选|
|B05|lab consumer inspect [1]|d6fba7ebf891|要求却缺失|
|B06|lab consumer inspect [1]|391ddd159efc|非法版本|
|B07|lab consumer inspect [1]|45a01826ffea|异版本 MCP 入口|
|B08|lab consumer inspect [1]|45a01826ffea|同版本异副本|
|B09|node verify.cjs 正确前缀 [0] 错误前缀 [1]|45a01826ffea|双仓分别固定 2.12.1 和 2.13.0，旧→新→旧交替验证通过|
|B10|lab consumer inspect [0]|72d8228f62cd|自定义脚本需人工核对|
|C01|lab consumer apply [2]|afa0b4288cc4|保留 AGENTS 手写区|
|C02|lab consumer apply [2]|afa0b4288cc4|保留 README 手写区|
|C03|git worktree add [0] → baton-worktree scope set [0] → lab consumer plan [0]|f3f5c6415644|六份载体列入计划|
|C04|lab consumer inspect [0] → lab consumer apply [2]|71f3f649733a|手改块不覆盖|
|C05|lab consumer inspect [0] → lab consumer apply [2]|71f3f649733a|脏工作树拒写|
|C06|git push origin [0] → lab consumer inspect [0]|ff28a3c7cea4|Hook 保留|
|C07|git push origin [0] → lab consumer inspect [0]|ff28a3c7cea4|增强 preflight 保留|
|C08|lab consumer inspect [1]|42a86a6f90e2|旧 CI 不改|
|C09|git worktree add [0] → baton-worktree scope set [0] → lab consumer plan [0]|f3f5c6415644|中文空格路径|
|C10|lab consumer apply [2]|250c73289d40|仓外链接拒绝|
|D01|git commit -m [0]|0ff0bd772c8c|旧环境真实提交|
|D02|git commit -m [0]|19bceb8cab21|新环境真实提交|
|D03|git add . [0] → git commit -m [1]|91be0aa5fe48|新环境被旧 pin 拒绝|
|D04|git commit -m [0]|19bceb8cab21|旧前缀移走后新提交成功|
|D05|git commit -m [0]|0ff0bd772c8c|双前缀|
|D06|git add .reasonweave/consumer.json [0] → git commit -m [1]|af8ecd8b180a|缺工具拒绝|
|D07|git commit -m [0]|19bceb8cab21|Hook 真执行|
|D08|git commit -m [0]|19bceb8cab21|正常提交无跳过参数|
|D09|git commit -m [0]|19bceb8cab21|子进程检查同前缀|
|D10|$TMP/prefix/bin/lab --version [0]|ff28a3c7cea4|隔离前缀仍可用|
|E01|lab consumer inspect [0] → lab consumer apply [2]|71f3f649733a|预览后改动失效|
|E02|lab consumer recover [0]|f3f5c6415644|第五次替换故障后恢复四份|
|E03|lab consumer apply [2]|afa0b4288cc4|中断计划不可重放|
|E04|git remote set-url [0] → lab consumer apply [2]|f3f5c6415644|持锁拒写|
|E05|lab consumer plan [0] → lab consumer apply [2]|f3f5c6415644|只读模式拒写|
|E06|lab consumer apply [2]|f3f5c6415644|断开工作树拒写，复原后采样|
|E07|git remote set-url [0] → lab consumer apply [2]|f3f5c6415644|远端变化拒写|
|E08|lab consumer recover [2]|3444cfb3abb5|恢复遇二次修改停止|
|E09|lab consumer recover [0]|f3f5c6415644|恢复摘要与原始一致|
|E10|git add . [0] → git commit -m [1]|91be0aa5fe48|恢复后门禁拦截错误版本，预置 Hook 另由独立审计验证|
|F01|lab sync-consumers $TMP [0] → git restore --worktree [0] → baton install --project [0] → npm install -g [0] → lab sync-consumers $TMP [0]|45a01826ffea|安装候选无项目写|
|F02|lab consumer inspect [1]|0ff0bd772c8c|识别定制与 pin|
|F03|lab consumer inspect [1]|42a86a6f90e2|新桩旧 CI 冲突|
|F04|baton install --project [1] → lab consumer inspect [0]|45a01826ffea|主干拒写|
|F05|git worktree add [0] → baton-worktree scope set [0] → lab consumer plan [0]|f3f5c6415644|独立任务树|
|F06|lab consumer apply [0] → git add AGENTS.md [0] → git commit -m [0]|1d7ac9da6448|升级提交通过|
|F07|git commit --allow-empty [1] → lab consumer plan [0]|19bceb8cab21|合法策略与空载体反例|
|F08|git push origin [0] → lab consumer inspect [0]|ff28a3c7cea4|保留门禁并推送本地 bare|
|F09|inspect 同 F08 [0]|ff28a3c7cea4|未跟踪证据保留|
|F10|inspect 同 F08 [0]|ff28a3c7cea4|当前桩与脏工作树分别报告|
