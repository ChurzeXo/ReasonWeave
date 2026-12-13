# 消费方 CI 证明与源文件审查

适用于 GitHub.com。公开项目和私有项目各自维护工作流、环境、审批人、信任配置及签发记录。未配置时原有 inspect、plan、delivery 继续工作。verify 是单独的在线只读命令，缺策略时拒绝。它不会签发、部署、更改 Git、执行项目脚本或批准合并。

## 1. 宿主配置

在可信安装中使用带 attestation verify、signer-digest、source-digest 的 GitHub CLI。验证端需能读取仓库、Actions、审批记录和证明。使用可信 PATH 与独立宿主环境，不能从待验仓加载 .env、GitHub CLI 或信任配置。MCP 和 CLI 进程分别从宿主获取同一策略。每个进程只选一个项目。

在仓库以外，由维护者管理不可被待验进程改写的 JSON。下例均为占位值，expires 是 UTC Unix 毫秒时间戳。先填写前九项以生成模板，签发后填写 sha、run 和 expires。root 必须是本地 Git 项目根的绝对路径。分支仅支持字母、数字、横线和下划线。

```json
{
  "version": 1,
  "root": "/absolute/path/to/client",
  "repository": "example/client",
  "repositoryId": 101,
  "ownerId": 102,
  "reviewerId": 103,
  "environmentId": 104,
  "visibility": "private",
  "branch": "main",
  "sha": "0000000000000000000000000000000000000000",
  "run": "105",
  "expires": 0
}
```

用 gh api repos/OWNER/REPO 核对 id、owner.id、visibility。创建 governance-signing 环境，绑定受保护目标分支，要求指定人员审批并禁止管理员绕过。核对环境数字 ID 与评审人用户 ID，优先启用禁止自审。不要复制 ReasonWeave 自己的 ID。

宿主设置 RW_TRUST_POLICY 为策略的绝对路径，RW_TRUST_SHA256 为独立审核后固定的文件 SHA-256 小写十六进制。不要在验证时从不可信文件重新计算并自动批准。更新策略需维护者重新核对摘要。策略和摘要若可由同一不可信主体修改，不能提供信任。

## 2. 签发

1. 在项目根运行 `rw consumer workflow` 查看 YAML，或 `rw consumer workflow --json` 读取 workflow 字段。先输出到仓外临时文件并审查，禁止直接重定向覆盖已有工作流。
2. 通过项目 PR 安装到 .github/workflows/attest-governance.yml，提供两个真实、失败向上传播的 Bash 入口 .reasonweave/check-worktree.sh 与 .reasonweave/check-repository.sh。按项目需要在 checks 作业中固定构建环境。无需 package.json。禁止在 issue 作业运行项目代码，不能用空检查代替门禁。
3. 合流后由维护者将审核过的完整提交 SHA 写入环境变量 RW_APPROVED_SIGNER_SHA。在 Actions 手动调度 Attest governance，expected_sha 填同一个 SHA。核对两项检查成功后由维护者在 Review deployments 中批准。第一次尝试失败时重新调度新运行。
4. 公开仓使用公开透明日志。私仓使用 GitHub 私有信任域，需相应套餐和权限，必须保留可信时间戳和受保护的记录。[GitHub 官方说明](https://docs.github.com/en/actions/concepts/security/artifact-attestations) 描述了两种信任域。私仓未做真实平台签发测试，当前仅有隔离夹具验证。缺私仓能力、时间戳或访问权限时停止，不得改填 public 或上传私有证明到公开日志。

## 3. 验证

把签发所对应的 SHA、运行 ID 字符串、有限到期时间和项目根写入宿主策略并重新固定摘要。在同一分支同一提交的根目录运行 `rw consumer verify --json`。origin 必须为对应 github.com 仓的 HTTPS 或 git@github.com: 地址。MCP 使用 reasonweave_consumer_verify，必填 cwd 和 session_id，不接受调用者传入策略、密钥、签名或替代命令。

核验 GitHub 受保护分支、仓库与所有者 ID、可见性、首轮运行、审批人、环境、托管作业、两项检查、树、签发工作流、报告摘要及时间见证。公开域要求日志包含证明，私有域要求 RFC 3161 时间戳且无公开日志。最后再查主干和本地绑定。只有 CI_VERIFIED 且 ciReportVerified=true 才表示目标 CI 报告通过。验证不涵盖未提交的工作目录。主干前进需要新的运行和宿主固定值。

失败返回 BLOCKED 和非零退出，MCP 标记 isError。POLICY_PIN 先核对宿主固定值，CHECKOUT_MISMATCH 检查分支与 SHA，REVIEW_REVOKED 检查独立审查仓的保护和最新提交。VERIFICATION_FAILED 包含网络、权限、缺少 CLI 或证明尚未传播等情况。先只读重试，禁止绕过或改信任域。

## 4. 可选的限定源文件审查复用

仅回答指定文件的字节与权限是否仍等于同一提交、同一运行、同一安装的已审查内容。不会推断传递依赖或动态执行安全，也不清除 inspect 的人工复核项。保留 customizationReusable=false、localHookVerified=false。

在策略增加 review 对象，包含 authority（不同的 GitHub 审查仓 OWNER/REPO）、authorityId（其数字 ID）、sequence（正整数）、files（相对路径数组）和 publicKey（受管 Ed25519 公钥 SPKI PEM）。审查仓 main 必须受保护，禁止强推，维护者独立于待验项目。私有项目必须用私有审查仓。宿主保存受保护的最新策略，防止本地回滚。先不填 revision。

1. 固定策略后运行 `rw consumer review-inputs --json`。仅接收 UNVERIFIED 的 subject 作为待审材料。文件必须是已提交、无符号链接或硬链接的普通文件，路径只含 ASCII 字母数字、点、下划线、横线和目录分隔符。逐项独立核对内容、权限、工具及审批范围。
2. 由独立审查方生成 UTF-8 JSON 字符串 payload，内容为 `{"decision":"approved","revoked":false,"subject":...}`，subject 使用上一步完整对象。用独立受管 Ed25519 密钥对 payload 原始字节签名。把 `{"payload":"原始字符串","signature":"标准 Base64 签名"}` 放入审查仓 reviews/消费方数字ID.json。不得把私钥交给实现方。复用已有 Baton Evidence 记录审查来源和摘要。
3. 合流后将审查仓 main 完整 SHA 写入 review.revision 并更新宿主固定摘要。将 revision 追加到 review 对象末尾。签名计算会将该字段归一为 null，避免循环依赖，其余配置内容和键顺序须保持原样。再次运行 verify，只有 sourceReview.state=REUSABLE 才能复用返回列表内文件的静态审查。未配置时为 NOT_REQUESTED。
4. 在审查仓推进受保护 main 即使旧记录失效。撤销时移除记录或提交撤销决定，停用宿主授权。任何审查仓更新、签名损坏、文件变化、工具位置或版本变化、过期和断网均需复核。该方案保守地使同仓其他记录也失效，不提供离线放行或一次性操作授权。

## 2.17.0 的信任边界

策略文件必须只有一个硬链接，POSIX 上不得允许组或其他用户写入。维护者应把它置于消费方及全部关联工作树之外的受保护目录，使用独立账户和受控 PATH。文件权限检查无法隔离同一用户的恶意进程。审查对象另绑定 Git tree、平台、架构、PATH 摘要与显式 review.dependencies 列表。示例片段如下。

```json
{
  "files": [".githooks/pre-commit", ".githooks/pre-commit.d/05-protect-main", ".githooks/pre-commit.d/20-preflight", ".githooks/pre-commit.d/30-orphan-guard", "scripts/check-toolchain.mjs", ".github/workflows/governance.yml"],
  "dependencies": ["scripts/preflight.sh", "scripts/lib/check.mjs", "package-lock.json", ".reasonweave/consumer.json", ".reasonweave/delivery.json"]
}
```

按实际调用把直接、间接依赖、配置和锁文件加入清单，不能重复。外部程序、动态载入和未列工作区内容继续人工核验。新增绑定会使旧签名失效，重新审查后签发。verify.local 与 inspect 共用事实，远程证明通过仍可能因本地硬阻断退出非零。

GitHub Free、Pro、Team 在公开仓支持[部署环境指定审查人](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)及[制品证明](https://docs.github.com/en/enterprise-cloud%40latest/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)。私有仓使用此组合需 Enterprise Cloud，仍须逐仓检查权限与审批设置。本工具只接受 public 和 private。缺能力时保留阻断。
