# AGENTS.md — units/spec-guard 维护与行为守则

> 适用于涉及 ADR 不变量、算法原型与防漂移审查的所有 Agent（架构 / impl / audit）。完整 CLI 用法见 `spec-guard --help` 与 `README.md`。

## 核心禁令（反模式拦截）
1. **严禁半山腰挂起（No Spec Hang）**：基础设施未就绪时，禁止将未接线纯算法提交至生产目录；原型仅放契约沙箱或标注 `@ContractOnly(adr="ADR-XXX", expire="YYYY-MM-DD")`，并在 ADR `## Implementation Status` 如实标为未实现/未接线。
2. **严禁装饰性空壳接线（No Shallow Wiring）**：禁止为过静态调用图而在循环中塞无业务判断的空调用；接线须形成语义闭环并配负向断言。
3. **单测不等于接线（No-Cheat）**：测试目录调用不代表生产已接线，禁止以单测绿灯替代接线证明。
4. **严禁越权修改 ADR `🔒Frozen`**：终态仅由人类明确批准；Agent 仅用 `spec-guard audit-adr <ID>` 生成客观对账报告。

## 必跑验证
- 编码/提交前：`spec-guard check`；审计独立核验：`spec-guard check --strict`；本 Unit 回归：`node --test units/spec-guard/tests/*.test.mjs`。
