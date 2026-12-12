# ADR-0032 — Runtime ownership and isolated verification

- Status: Proposed
- Date: 2026-12-12
- Scope: global / handoffs / skills / playbook
- Related: ADR-0013, ADR-0027, ADR-0028, ADR-0029

## Context

v2.11.10 已移除同步中的自动 npm link，保护附加工作树免于写入用户 shim，并检查三个命令。其余别名仍可被旧源码遮蔽。按文件调用的测试还会漏掉 npm 包缺件与软链接入口静默退出。

## Decision

1. 以当前进程的工作目录、PATH 和平台扩展名为边界。由当前 lab 所在的 reasonweave 包声明全部 bin。每项验证实际脚本、物理包根、包名及版本，并通过当前 Node 运行内部版本探针。嵌套 agent-baton 包不能替代外层归属。不得执行陌生候选探测版本。
2. 正式安装优先。源码必须显式绑定 REASONWEAVE_DEV_ROOT。附加工作树只用于进程隔离验证，禁止写长期入口。不同 prefix 的后续候选只告警。同目录不同 Windows 包装器目标冲突须阻断。工作树数量不参与判定。
3. 默认诊断只读。未知归属、缺失、实际冲突或内部损坏返回 1。成功返回 0，参数错误返回 2。宿主 MCP 配置通过独立的 doctor --mcp 核查，配置记录不证明运行中的进程已重启。
4. 同步固定当前包内脚本和 Node，在上游和消费仓实际目录分别预检。项目缺桩或内容漂移才执行 install --project。引擎、执行或指纹失败阻断，已识别的工单问题和过时文档分别提示。
5. npm test 使用临时源码副本、HOME、prefix 和进程 PATH。真实 tarball 在两个临时 prefix 离线安装。仅一次性 CI runner 可保留全局 npm link。发布入口沿用 ADR-0029。

## Consequences

历史上只有三个 shim 的安装需补全。保留稳定主检出显式开发能力，但推荐子进程隔离。拒绝自动改 PATH、自动卸载或按文件名批量删除。baton link 只管理自身用户 shim，接入桩由 install 管理。人工执行 npm link 绕过工具控制，需由操作流程约束。

## Verification

运行 npm test，检查 tests/cli-contract.test.mjs、tests/baton-pack.test.mjs 及 handoffs 的 shim-resolver 和 link-check-strict 测试。恢复步骤见 Playbook §28。
