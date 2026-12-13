# 消费方接入与复验 · 2.17.2

开发者提供通用工具、运行时诊断、工作树租约、证据采集和回归。项目维护者决定必要检查、业务测试、可信环境、审批人、合并和发布。工具输出不授予推送、合并、发布、回收权限。

批量只读清点使用 lab sync-consumers <项目父目录>。单仓报告上限 64 MiB。超限或查询失败时整批返回非零，检查对应项目的 lab consumer inspect --json 和 Git 状态，保留未跟踪内容。

## 一次迁移

1. 先记录 git status、当前 npm prefix -g、node -p process.execPath、lab --version、lab doctor --json 与 git config --show-origin --get-all core.hooksPath。主树保留原锁、手写内容及未跟踪文件。仅在独立任务树操作，登记 ticket、owner、范围、期限。
2. 对照维护者给出的摘要验证 tgz。在 POSIX 隔离终端执行下列命令。Windows 使用前缀目录本身作为 PATH 首项。不要同时激活两个前缀。

```sh
npm install -g --prefix "$CANDIDATE_PREFIX" "$CANDIDATE_TGZ"
export PATH="$CANDIDATE_PREFIX/bin:$PATH"
lab --version
lab doctor --json
lab consumer inspect --json
lab consumer plan --json
```

3. 确认路径和版本，分别检查 pins、hints、blockers 和 canApply。查询退出 0 仍需查看人工审查和工作区阻断。只有明确授权、可写且 canApply 时执行 lab consumer apply PLAN TICKET OWNER。手写内容由项目评审，保留自定义 Hook。一次提交中同步项目 pin、锁文件、工具链和 CI。只在空项目按 [SOP-01](sop/01-installation-and-onboarding-sop.md) 初始化。没有桩变更无需重装。
4. consumer.json 放在 .reasonweave 下，最小内容为 `{"version":"2.17.2","deliveryRequired":true}`。同目录 delivery.json 示例为 `{"version":1,"repository":"example/client","base":"main","checks":["governance"],"gates":["05-protect-main","20-preflight","30-orphan-guard"],"maxActive":3}`。替换实际仓库、检查名和全部必要脚本。保留项目自身额外门禁。
5. 已有分发器先独立审查。仅当项目批准使用受管分发器、所有必要脚本已完整列入 gates 且可直接执行时，使用以下精确两行 LF 文本（含末尾换行）作为可执行 .githooks/pre-commit，启用 core.hooksPath=.githooks。不得以此覆盖未知定制。该分发器只执行列表中的脚本，按顺序遇错停止。

```sh
#!/bin/sh
exec lab consumer dispatch
```

6. 先审核项目脚本和执行环境，再在匹配 origin 的已登记任务树运行 `lab consumer probe-hooks TICKET OWNER --json`。该命令执行真实 Git Hook，可能有项目副作用。核对 passed、nonce、分支、工作树、tree、index、摘要、PATH 和运行时。LOCAL_PROBE_PASSED 仅说明本次主动调用成功。同用户可改脚本、环境和输出，因此历史提交、跳过 Hook 的提交和可信执行均保持 NOT_VERIFIED。使用独立受保护 CI 重跑相同检查并核对提交与树。不得将 CI 通过解释为本地 Hook 执行过。CI 交付观察窗口暂取 24 小时，缺失或未来时间均 CI_STALE。
7. 执行 `lab consumer verify --json` 和 `baton-worktree delivery --json`。按[外部策略与签发指南](consumer-trust.md)核对 CI、审查范围和本地阻断。保留退出码。实际业务检查和失败反例均须实测。未获授权不得推送或回收。
8. 回滚时恢复旧前缀和原项目锁。涉及 apply 的部分写入在原工作树运行 `lab consumer recover PLAN TICKET OWNER`。发现 LOCK_HELD 时核对 PID、计划、公共 Git 目录和全部任务树，暂停写入。只由维护者确认进程确已结束、备份日志后隔离遗留锁，再重试 recover。用户改动或作用域变化须人工处理，禁止自动抢锁。

## 宿主诊断

对比独立 rw-mcp start 与宿主的 initialize、tools/list 和实际 reasonweave_consumer_inspect 调用。记录 _meta 中 reasonweave/discovery 的 instance、node、root、serverVersion、diskVersion、startup、disk、listSha256。摘要包含工具名、说明、参数和注解，行为摘要只涵盖选定生产文件。RESTART_REQUIRED 或进程与磁盘不一致时退出旧服务，校正宿主使用的 Node 和绝对入口，重启宿主连接并重新发现工具，然后复验。宿主不公开清单时只记录能实际调用的工具，不推断完整清单。独立 stdio 测试可用下面命令复现。

## 隔离验收

把三个历史 npm tarball 和候选包放在同一临时目录，文件名为 reasonweave-X.Y.Z.tgz。运行 `node scripts/consumer-candidate.mjs /absolute/path/reasonweave-2.17.2.tgz`。该 POSIX 脚本离线安装、建立模拟仓、运行 Git、执行故障注入和服务热替换，最后清场。日常回归用 npm test。指定 RW_TEST_PACKAGE 为已安装包根目录可单独运行 node --test tests/consumer-integrity.test.mjs。

## 可直接转递

> 请在消费方授权的任务工作树，按 ReasonWeave docs/consumer-candidate.md 先只读清点。保留主树、原版本和所有手写内容。核验授权的候选包与摘要，隔离安装，核对 CLI、MCP 进程与宿主清单。获准后同步项目锁、工具链和 CI，实测每项门禁的成功和失败路径。报告 SHA、证据、退出码、剩余阻断及回滚点。未知项标记 NOT VERIFIED，不代替维护者合并、发布或回收。
