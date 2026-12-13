# WorkBuddy 安装与升级提示词

本文件提供可直接交给 WorkBuddy 的 ReasonWeave 新设备安装和已有设备升级提示词。入口见仓库 [README](../README.md)、[使用说明](../使用说明.md) 和 [消费方提示词索引](CONSUMER-PROMPTS.md)。该文件随 npm 包中的 `docs/` 一起分发。

## 配置边界

- **设备级**：ReasonWeave npm 包提供全局 CLI、引擎和 Scope Hook 适配器；每台设备安装或升级一次。
- **项目级**：每个消费项目单独配置 WorkBuddy Hook，引用全局适配器。默认不写用户级 `~/.workbuddy/settings.json`，也不把 Hook 自动铺到所有仓库。
- **运行状态**：写入配置不等于 Hook 已启用。WorkBuddy 需按当前版本要求重新加载设置，并用允许/阻断用例实测。
- **范围边界**：仅覆盖已识别的原生文件写入/编辑及能识别文件操作和目标路径的 MCP 工具；任意 Shell、未知 MCP 写入工具仍是旁路。
- **Skills（可选）**：可用 `lab skills install --project --client workbuddy` 挂载到 `<项目>/.workbuddy/skills/`（`--global --client workbuddy` 为 `~/.workbuddy/skills/`）；这是 Skill 目录挂载，调用以 WorkBuddy 原生 Skill 加载/选择器为准，不提供字面 `/rw-*` 斜杠命令。

项目级 Hook 的参考配置为 `.codebuddy/settings.json`，模板由 `$(lab path worktree)/hooks/examples/workbuddy.settings.json` 提供。配置命令应使用全局适配器路径，不要把引擎脚本复制进消费项目。

## 新设备安装

在 WorkBuddy 的终端 Agent 中，切换到要接入的消费项目根目录后，发送以下提示词。需要同时配置多个消费项目时，逐个项目执行项目级步骤。

```text
请在本设备为当前消费项目安装 ReasonWeave，并配置项目级 WorkBuddy Scope 写入前 Hook。

按以下顺序操作：
1. 检查 Node.js、npm、Git 和全局 ReasonWeave 是否已存在。若已有 npm 全局安装则核对版本；若是源码仓 npm link 安装，先报告安装模式，不要覆盖或切换来源。
2. 仅在没有 ReasonWeave 全局安装时运行 `npm install -g reasonweave@latest`。不要发布 npm 包，也不要克隆或修改 ReasonWeave 源码仓。
3. 验证 `reasonweave --version`（或 `lab --version`）、`lab doctor`、`lab path worktree`，并确认 `$(lab path worktree)/hooks/scope-hook.mjs` 存在。若命令不可用，先报告 PATH / npm 全局目录问题，不要改用未经核验的绝对路径。
4. 阅读 `$(lab path)/docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md` 中的配置边界，以及 `$(lab path)/使用说明.md` 的“Agent 自助配置多宿主写入前 Hook”章节。
5. 只在当前消费项目合并 WorkBuddy Hook：读取项目现有 `.codebuddy/settings.json` 和 `$(lab path worktree)/hooks/examples/workbuddy.settings.json`，保留原设置与其它 Hook，不覆盖整文件，不重复添加等价 Hook。命令引用全局 `$(lab path worktree)/hooks/scope-hook.mjs`；默认参数为 `--host workbuddy --require-scope --protect-main --allow-main "docs/**,*.md"`，如项目已有约定则遵从项目策略并说明调整。
6. 不修改用户级 `~/.workbuddy/settings.json`；不运行 `lab init`；不扫描或修改当前项目之外的目录。只有用户明确列出其它消费项目时，才逐个配置。
7. 解析并验证 JSON 和命令路径；按 WorkBuddy 当前版本要求重载设置；通过客户端入口实测一项允许写入和一项越界阻断。未确认加载或未实测时，明确标记“待核验”，不要声称 Hook 已启用。

汇报全局安装版本、CLI 体检结果、项目配置文件、Hook 加载与实测结果，以及 Shell / 未知 MCP 等未覆盖边界。遇到安装权限、网络、加载或验证失败时停止在该步并报告，不要绕过。
```

## 已有设备升级

在 WorkBuddy 的终端 Agent 中，切换到一个已接入 ReasonWeave 的消费项目根目录后，发送以下提示词。全局升级每台设备执行一次；项目接入与 Hook 核验对用户指定的消费项目逐个执行。

```text
请将本设备已安装的 ReasonWeave 升级到 npm 最新版，并核验当前消费项目的接入与 WorkBuddy Scope Hook。

按以下顺序操作：
1. 读取 `lab --version`、`lab doctor`、`npm ls -g reasonweave --depth=0`，确认当前安装来源。先检查项目锁与 CI。若无冲突且获准升级 npm 全局安装，运行 `npm update -g reasonweave`；若是源码仓 `npm link`，不要改用 npm 包覆盖源码链接，先报告并按该仓现有升级流程处理。
2. 升级后重新运行版本、`lab doctor` 与 `lab path worktree` 检查，并确认 `$(lab path worktree)/hooks/scope-hook.mjs` 存在。若升级失败或安装来源不明，停止，不要重置或覆盖本机配置。
3. 读取 `$(lab path)/INSTALL.md` §4 与 `$(lab path)/docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md`。在当前消费项目先只读运行 `lab consumer inspect --json`、`lab consumer plan --json`、`baton link --check`、`baton check`；不要把源码开发仓专用的 `lab sync-consumers` 当作 npm 消费方的必需步骤。
4. 检查当前项目 `.codebuddy/settings.json` 中已有 WorkBuddy Hook 是否仍引用可用的全局适配器。若没有 Hook，或命令仍指向失效路径，读取 `$(lab path worktree)/hooks/examples/workbuddy.settings.json` 并合并修复；保留其它配置，不覆盖整文件、不重复添加 Hook。默认仅修改当前项目，不写用户级 `~/.workbuddy/settings.json`。
5. 按 WorkBuddy 当前版本要求重载设置，并从客户端入口实测允许和越界阻断。仅在客户端确认加载且阻断实测通过后，才能报告“已启用”；否则标记具体待核验项。

不要运行 `npm publish`，不要修改 ReasonWeave 源码仓，也不要扫描或修改当前项目之外的消费项目。需要批量升级时，先列出用户明确指定的项目，再逐个执行并分别汇报结果。
```

## 交付检查

每次安装或升级后，WorkBuddy 的汇报至少包含：

1. **设备级**：ReasonWeave 来源、版本、`lab doctor` 结果、Scope 适配器路径。
2. **项目级**：修改过的消费项目和配置文件；JSON/命令路径校验结果。
3. **客户端级**：WorkBuddy Hook 是否重载、允许/阻断实测证据。
4. **边界**：Shell、未识别 MCP 等旁路，以及仍待人工操作的项目。
