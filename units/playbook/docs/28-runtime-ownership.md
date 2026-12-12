# 28 单一运行时与隔离验证

## 安装与日常检查

在选定的 Node 环境使用用户可写的 npm prefix。首次安装或升级须单独确认，使用 npm install -g reasonweave@latest。切换 NVM 环境后重新检查。

1. 运行 `npm prefix -g`、`lab doctor --json`，查看 expected、issues 及 commands 中的 hit、candidates、severity。先检查 lab 自身的真实包根。命中错误或缺失为 error，后续旧候选为 warning。
2. macOS/Linux 用 `type -a lab baton handoff rw-mcp`，Windows 用 `Get-Command lab,baton,handoff,rw-mcp -All`。检查别名、终端缓存与 IDE 独立环境。命令目录在 POSIX 通常为 prefix/bin，在 Windows 为 prefix。
3. 运行 `lab doctor --mcp --json`。核对宿主实际使用的 Node 和脚本。支持 JSON 配置与 Codex 中简单的双引号单行 command 和 args，复杂 TOML、动态包装与宿主自定义 PATH 需另行核实。经确认修正配置后重启宿主。

## 开发和发布

在源码根执行 `npm test`，临时目录在结束时清理。单独验证用 `node scripts/test-isolated.mjs doctor --json`。验证过程不会切换长期安装。发布前另运行 `npm pack --dry-run --json` 和 `node units/handoffs/handoff.mjs link --check`。只在一次性 CI runner 上使用 npm link。

已有手动 npm link 的稳定主检出可显式启用开发模式。仅对当前子进程设置 REASONWEAVE_DEV_ROOT 为该检出绝对路径，并让它的全部命令目录位于 PATH 最前。POSIX 可用 `REASONWEAVE_DEV_ROOT="$PWD" lab doctor`。退出子进程恢复原环境。变量仅声明期望来源，不会更改链接。长期切回正式包前先记录旧版本、prefix、每个链接及目标，获得授权后在该 prefix 重装已核实的正式版本。

## 消费方与恢复

在已授权范围内执行 `lab sync-consumers <父目录>`。指定目录限定扫描范围。重复同步会验证已有桩，只有缺失或漂移时刷新项目。工单提示仍需处理，文档提示需核对指针。

发现混用先停止同步。使用临时 PATH 优先选择正确安装复测，退出子进程即可回退。确认归属、备份并获授权后才可移开遮蔽入口。未经确认禁止操作第三方同名文件。仅需补齐个人 Baton 入口时先看 `baton link --dry-run`，确认后执行 `baton link`。用 `baton link --remove --dry-run` 预览撤销，仅在与原计划一致时执行 `baton link --remove`。遇到文件占用或权限不足先释放锁，复查计划后重试。最后重新运行两种 doctor 与项目内 baton link --check。
