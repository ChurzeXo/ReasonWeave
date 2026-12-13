# 消费方验证与迁移

## 复现与回归

在独立前缀安装 npm reasonweave@2.14.0，建立临时 Git 主树、关联任务树、三个必要子门禁及本地 bare remote。删除 30-orphan-guard 后，原版 consumer inspect 退出 0，仅报告人工复核、工作区与 Scope 阻断，Delivery 退出 1 并列出缺失项。脚本要求 2.12.1，错误文本写 2.14.0，脚本退出 1，旧 pins 错列脚本 2.14.0。根因分别为仅核对根文件及对脚本文本正则提取后直接写入 pins。

在仓库根运行以下命令。prefix 指向隔离安装的 npm 包前缀，旧包作为负对照会在缺失门禁断言处失败。旧包复现需在原始测试中将 inspect 的预期退出码改为 0 才能继续检查字段。

```sh
RW_TEST_PACKAGE="$prefix/node_modules/reasonweave" node tests/consumer-integrity.test.mjs
node --test units/worktree/tests/delivery.test.mjs
```

候选 CLI 查缺失项退出 1。consumer.enforcement.requiredGates 与 delivery.requiredGates 的 items 给出 file、state、可读文件摘要及权限。PRECOMMIT_D 只报告覆盖事实。按 Git 有效目录检查，根需可执行，显式解释执行的子脚本不强求执行位。文件存在不能证明分发器调用。policy=VALID 仅表示配置可解析。未启用者保留旧行为，deliveryRequired 为真且配置缺失时阻断。旧 plan 请重新生成。

querySucceeded 与退出 0 均不能替代业务裁决。查看 blockers、compatibility、canApply。结构化声明留在 pins，动态文本转入 hints，resolved 仅描述本次进程。手工审核后在隔离副本单独运行严格校验，失败时中止升级。inspect 不接收或覆盖该结果。自定义脚本的传递依赖未知，fingerprint 只做差异提示。

## 证据范围

候选 npm pack 安装后通过 CLI、独立 stdio、真实 Git 提交、拒绝提交与本地 push。GitHub PR/CI 逻辑采用 delivery.test.mjs fixture，未访问真实消费仓。独立审计仅覆盖 P1 和 P2 有限诊断。影响图有未解析调用点，补以运行时对照。

tools/list 的 _meta["reasonweave/discovery"] 区分启动实例、注册名称、返回清单摘要和磁盘清单版本。旧服务无字段时为未知。逐项比较实际宿主列表并调用，不能由版本相同推断刷新。分享前脱敏本机路径。

hookEvidence 仅记录当前提交、树、父提交和任务上下文。valid=false，不验证本地签名、不复用定制验收。[ADR-0035](../group/architecture/adr/0035-consumer-verification.md) 规定受保护签发、短期身份、在线撤销与完整输入核验。该提案尚未部署，缺少任一项时继续人工复核。CI、独立审计、合并及发布授权各自独立。

参见 [Cowbell 复验提示词](consumer-upgrade-prompt.md)。
