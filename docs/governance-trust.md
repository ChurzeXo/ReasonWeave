# ReasonWeave 公开 CI 签发与在线验签

仅适用于 GitHub 仓库 ChurzeXo/ReasonWeave（1461251153）的公开 main。签发对象是一次新执行的 GitHub Actions 检查报告。不会追认历史版本、开发机 Hook、定制审查或 npm 包来源。公开 Sigstore 日志不可撤回，报告只含仓库 ID、提交、树、运行和作业 ID、尝试次数、检查名称、范围和结论。

## 签发前由维护者核对

1. 在 main 确认 .github/workflows/attest-governance.yml。检查固定的 Actions 提交、只读 checks 作业、无 checkout 的 issue 作业及独立环境。不要审批未知改动或来自其他分支的运行。
2. 在 Settings → Environments → governance-signing 确认环境 ID 30570218854、仅 main 分支、必要审批人 ChurzeXo、禁止管理员绕过。只有一个账号时 GitHub 无法区分该账号的操作者与 CLI，必须由维护者本人在网页审批。不得让自动化代为批准。
3. 在该环境的 Environment variables 中设置 RW_APPROVED_SIGNER_SHA 为本人复核过的 main 完整 40 位 SHA。不得使用可移动分支名、短 SHA 或由待验作业写入的变量。不要填写凭证。
4. Actions → Attest governance → Run workflow，选择 main，expected_sha 填同一 SHA。已有待处理运行时直接打开该运行。等待 checks 成功后，检查 SHA、运行编号及公开范围，选择 Review deployments → governance-signing → Approve and deploy。若要拒绝，选择 Reject。失败时复查原因，重新 dispatch 新运行，不用 Re-run。
5. 成功后查看 Sign the public CI report only 的证明链接。在可信工作区用已审核版本的脚本和已认证的 GitHub CLI 独立核验，参数为上一步预先批准的 SHA 和运行编号。

```sh
node scripts/trust/verify-governance.mjs "$APPROVED_SHA" "$RUN_ID"
```

## 结果与停用

只有签名、信任域、透明日志、声明、审批记录、GitHub 托管作业及两次主干检查全部通过才返回 ciReportVerified=true。命令仅核对该次 CI 事实，不消费任何本地授权。网络错误、旧提交、重复尝试、审批缺失或证明未传播时非零退出。新签发后 GitHub API 可能稍后才可读取，先重试只读验签。

撤销未来签发时停用工作流、拒绝等待中的部署、取消尚在执行的作业并移除环境变量。既有透明日志仍然公开。不得将历史通过作为当前授权。独立策略撤销、高水位、完整输入和本地受管执行链仍按 ADR-0035 单独验收。没有这些条件，customizationReusable、localHookVerified、mergeAuthorized、releaseAuthorized 均保持 false。
