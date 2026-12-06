#!/usr/bin/env bash
# 通用 repo 不变量探针（source: reasonweave/units/preflight）
#
# 单一命令报出「当前不变量态」，退出码 0（全绿）/ 1（有失败）。
# 类比 review-gate 的 scan.sh：review-gate 管「代码新发现」，本探针管「仓库不变量」。
#
# 用法:
#   bash preflight.sh                                  # 跑全部检查（默认降噪输出）
#   bash preflight.sh --verbose                        # 显示 A3 每条 backlog 通过明细
#   bash preflight.sh --json                           # 输出机器可读 JSON 报告
#   bash preflight.sh --exclude-managed-stub           # A2 强制扣除 handoff-stub 托管块行数
#   PREFLIGHT_CONF=./preflight.conf bash preflight.sh  # 指定配置
#   DOC_BUDGETS="AGENTS.md:100" bash preflight.sh      # env 临时覆盖（优先于 conf）
#
# 每仓校准：复制本文件到项目 scripts/（或根），改顶部默认值，或提供 preflight.conf 覆盖
# （默认读仓根 preflight.conf；用 PREFLIGHT_CONF 指定其它路径）。
# 覆盖层级：env > preflight.conf > 内置默认（env 显式设置即压过 conf，并留痕不静默）。
# 可覆盖变量：RUNTIME_PATHS / DOC_BUDGETS / BACKLOG_DIR / BACKLOG_HEAD / BACKLOG_TYPE / RECONCILE_PAIRS / RECONCILE_CMD / EXCLUDE_MANAGED_STUB / PROTECTED_TRACKED_PATHS / PROTECTED_TRACKED_MODE
set -uo pipefail

# ---- CLI 参数解析 ----
PREFLIGHT_JSON="${PREFLIGHT_JSON:-0}"
PREFLIGHT_VERBOSE="${PREFLIGHT_VERBOSE:-0}"
_cli_exclude_stub=""
_cli_strict_protected=""
for _arg in "$@"; do
  case "$_arg" in
    --json) PREFLIGHT_JSON=1 ;;
    --verbose|-v) PREFLIGHT_VERBOSE=1 ;;
    --exclude-managed-stub) _cli_exclude_stub=1 ;;
    --strict-protected) _cli_strict_protected=1 ;;
    --help|-h)
      cat <<'EOF'
用法: bash preflight.sh [选项]

选项:
  --json                   输出结构化 JSON 报告（含 A1-A6 分段耗时与明细）
  --verbose, -v            显示 A3 每个通过的 backlog 文件明细
  --exclude-managed-stub   A2 统计 DOC_BUDGETS 时扣除 <!-- handoff-stub:... --> 托管块行数
  --strict-protected       A6 强制以 any 模式运行（同时拦截已暂存的受保护 tracked 文件变动）
  --help, -h               显示帮助信息

环境变量:
  PREFLIGHT_CONF           指定配置文件路径（默认 <repo>/preflight.conf）
  PREFLIGHT_VERBOSE=1      同 --verbose
  PREFLIGHT_JSON=1         同 --json
  EXCLUDE_MANAGED_STUB     1=全部扣除 | auto=对 AGENTS.md/GEMINI.md/CLAUDE.md 自动扣除(默认) | 0=不扣除
EOF
      exit 0
      ;;
  esac
done
unset _arg

# 先归位仓库根：conf 解析与相对路径检查都以仓根为准（从子目录调用也能命中仓根 conf）
REPO_ROOT=$(git rev-parse --show-toplevel 2>/dev/null || echo "$PWD")
cd "$REPO_ROOT" || exit 1

fail=0
out_log(){ [ "$PREFLIGHT_JSON" = "1" ] || printf '%s\n' "$*"; }
note(){ [ "$PREFLIGHT_JSON" = "1" ] || printf '  · %s\n' "$*"; }
ok(){   [ "$PREFLIGHT_JSON" = "1" ] || printf '  ✓ %s\n' "$*"; }
bad(){  [ "$PREFLIGHT_JSON" = "1" ] || printf '  ✗ %s\n' "$*"; fail=1; }

# ---- 跨平台毫秒计时器（兼容 macOS BSD date / Linux / Windows Git Bash）----
_TIMER_MODE=""
_probe_ms=$(date +%s%3N 2>/dev/null || true)
case "$_probe_ms" in
  ''|*[!0-9]*)
    if command -v node >/dev/null 2>&1; then
      _TIMER_MODE="node"
    elif command -v python3 >/dev/null 2>&1; then
      _TIMER_MODE="python3"
    else
      _TIMER_MODE="sec"
    fi
    ;;
  *) _TIMER_MODE="date_ms" ;;
esac
unset _probe_ms

now_ms() {
  case "$_TIMER_MODE" in
    date_ms) date +%s%3N ;;
    node) node -e 'process.stdout.write(String(Date.now()))' ;;
    python3) python3 -c 'import time;print(int(time.time()*1000))' ;;
    *) echo "$(($(date +%s) * 1000))" ;;
  esac
}

fmt_ms() {
  local ms="$1"
  if [ "$ms" -ge 1000 ]; then
    awk -v m="$ms" 'BEGIN { printf "%.2fs", m/1000 }'
  else
    printf '%dms' "$ms"
  fi
}

# JSON 转义辅助（零外部依赖兜底）
json_escape() {
  printf '%s' "$1" | awk '
    BEGIN { ORS="" }
    {
      gsub(/\\/, "\\\\")
      gsub(/"/, "\\\"")
      gsub(/\t/, "\\t")
      gsub(/\r/, "")
      if (NR > 1) printf "\\n"
      printf "%s", $0
    }
  '
}

_t_total_start=$(now_ms)

# ---- 配置层级：env > preflight.conf > 内置默认 ----
env_RUNTIME_PATHS="${RUNTIME_PATHS:-}"
env_DOC_BUDGETS="${DOC_BUDGETS:-}"
env_BACKLOG_DIR="${BACKLOG_DIR:-}"
env_BACKLOG_HEAD="${BACKLOG_HEAD:-}"
env_BACKLOG_TYPE="${BACKLOG_TYPE:-}"
env_RECONCILE_PAIRS="${RECONCILE_PAIRS:-}"
env_RECONCILE_CMD="${RECONCILE_CMD:-}"
env_EXCLUDE_MANAGED_STUB="${EXCLUDE_MANAGED_STUB:-}"
env_PROTECTED_TRACKED_PATHS="${PROTECTED_TRACKED_PATHS:-}"
env_PROTECTED_TRACKED_MODE="${PROTECTED_TRACKED_MODE:-}"

RUNTIME_PATHS="${RUNTIME_PATHS:-.codegraph/}"   # 空格分隔：应被 .gitignore 覆盖、且不得被跟踪的运行产物
DOC_BUDGETS="${DOC_BUDGETS:-AGENTS.md:150}"     # 空格分隔：file:maxLines
BACKLOG_DIR="${BACKLOG_DIR:-docs/backlogs}"     # backlog 目录
BACKLOG_HEAD="${BACKLOG_HEAD:-^## B-}"          # backlog 条目标题格式（grep -E）
BACKLOG_TYPE="${BACKLOG_TYPE:-类型}"             # backlog 条目必须含的类型标记（grep -F）
RECONCILE_PAIRS="${RECONCILE_PAIRS:-}"           # 空格分隔：source:target 镜像对（断言派生副本与单一事实源无漂移）
RECONCILE_CMD="${RECONCILE_CMD:-}"               # 自定义对账命令（如 makemigrations --check 或 node check-seeds.js）
EXCLUDE_MANAGED_STUB="${EXCLUDE_MANAGED_STUB:-auto}" # auto=对 AGENTS.md/GEMINI.md/CLAUDE.md 自动扣除托管桩
PROTECTED_TRACKED_PATHS="${PROTECTED_TRACKED_PATHS:-}" # 空格分隔：受保护的 tracked 运行态/证据文件路径或目录
PROTECTED_TRACKED_MODE="${PROTECTED_TRACKED_MODE:-unstaged}" # unstaged=仅拦未暂存副作用 | any=同时拦已暂存变更

CONF="${PREFLIGHT_CONF:-$REPO_ROOT/preflight.conf}"
# shellcheck disable=SC1090
[ -f "$CONF" ] && . "$CONF"

# env 回压：显式设置过的变量压过 conf 值；与 conf/默认不同则留痕（不静默 no-op）
for _v in RUNTIME_PATHS DOC_BUDGETS BACKLOG_DIR BACKLOG_HEAD BACKLOG_TYPE RECONCILE_PAIRS RECONCILE_CMD EXCLUDE_MANAGED_STUB PROTECTED_TRACKED_PATHS PROTECTED_TRACKED_MODE; do
  _env="env_${_v}"
  [ -n "${!_env}" ] || continue
  [ "${!_env}" != "${!_v}" ] && note "$_v: env 显式设置，压过 conf/默认（值: ${!_env}）"
  printf -v "$_v" '%s' "${!_env}"
done
unset _v _env

# CLI 开关优先级最高
if [ -n "$_cli_exclude_stub" ]; then
  EXCLUDE_MANAGED_STUB="1"
fi
if [ -n "$_cli_strict_protected" ]; then
  PROTECTED_TRACKED_MODE="any"
fi
unset _cli_exclude_stub _cli_strict_protected

out_log "preflight @ $REPO_ROOT"
in_git_tree=1
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  in_git_tree=0
  out_log "⚠️  不在 git 工作树内：A1/A4 依赖 git，结果可能不准。"
fi

# ---- A1 运行产物：既被忽略、又未被跟踪 ----
_t_a1_start=$(now_ms)
a1_ok=true
a1_items_json=""
out_log "[A1] 运行产物忽略状态"
for p in $RUNTIME_PATHS; do
  ignored=no; tracked=no; src_inner=no
  d="${p%/}"
  src=$(git check-ignore -v --no-index -- "$p" 2>/dev/null | sed -n '1s/:.*//p')
  case "$src" in
    '') : ;;
    "$d"/*) src_inner=yes ;;
    *) ignored=yes ;;
  esac
  git ls-files -- "$p" 2>/dev/null | grep -q . && tracked=yes
  item_ok=true
  if [ "$ignored" = yes ]; then
    ok "$p 已忽略"
  elif [ "$src_inner" = yes ]; then
    bad "$p 的忽略规则来自产物目录内部（${src}）——仓根规则可能已缺失，请补到仓根 .gitignore"
    a1_ok=false; item_ok=false
  else
    bad "$p 未被 .gitignore 覆盖"
    a1_ok=false; item_ok=false
  fi
  if [ "$tracked" = no ]; then
    ok "$p 未被跟踪"
  else
    bad "$p 或其下有文件被跟踪"
    a1_ok=false; item_ok=false
  fi
  _item="{\"path\":\"$(json_escape "$p")\",\"ignored\":$([ "$ignored" = yes ] && echo true || echo false),\"tracked\":$([ "$tracked" = yes ] && echo true || echo false),\"ok\":$item_ok}"
  a1_items_json="${a1_items_json:+${a1_items_json},}${_item}"
done
_t_a1_end=$(now_ms)
a1_ms=$((_t_a1_end - _t_a1_start))
note "耗时: $(fmt_ms "$a1_ms")"

# ---- A2 文档行数预算 ----
_t_a2_start=$(now_ms)
a2_ok=true
a2_items_json=""
out_log "[A2] 文档行数预算"
for spec in $DOC_BUDGETS; do
  case "$spec" in
    *:*) ;;
    *) bad "DOC_BUDGETS 格式应为 file:maxLines，得到: '$spec'"; a2_ok=false; continue;;
  esac
  f="${spec%%:*}"; max="${spec##*:}"
  case "$max" in
    ''|*[!0-9]*) bad "DOC_BUDGETS 预算非数字: '$spec'"; a2_ok=false; continue;;
  esac
  if [ ! -f "$f" ]; then
    note "$f 不存在，跳过"
    _item="{\"file\":\"$(json_escape "$f")\",\"exists\":false,\"max_lines\":$max,\"ok\":true}"
    a2_items_json="${a2_items_json:+${a2_items_json},}${_item}"
    continue
  fi

  total_lines=$(wc -l < "$f" | tr -d ' ')
  should_strip=0
  case "$EXCLUDE_MANAGED_STUB" in
    1|true|yes) should_strip=1 ;;
    auto)
      case "$(basename "$f")" in
        AGENTS.md|GEMINI.md|CLAUDE.md) should_strip=1 ;;
      esac
      ;;
  esac

  n="$total_lines"
  excluded_lines=0
  if [ "$should_strip" -eq 1 ]; then
    n=$(awk '
      /<!-- handoff-stub:[^>]*begin -->/ { in_stub=1; next }
      /<!-- handoff-stub:[^>]*end -->/   { in_stub=0; next }
      !in_stub { count++ }
      END { print count+0 }
    ' "$f")
    excluded_lines=$((total_lines - n))
    [ "$excluded_lines" -lt 0 ] && excluded_lines=0
  fi

  stub_note=""
  if [ "$excluded_lines" -gt 0 ]; then
    stub_note=", 已扣除托管桩 ${excluded_lines} 行"
  fi

  item_ok=true
  if [ "$n" -le "$max" ]; then
    ok "$f = $n 行 (≤ ${max}${stub_note})"
  else
    bad "$f = $n 行 (> ${max}${stub_note})"
    a2_ok=false; item_ok=false
  fi
  _item="{\"file\":\"$(json_escape "$f")\",\"exists\":true,\"lines\":$n,\"total_lines\":$total_lines,\"excluded_stub_lines\":$excluded_lines,\"max_lines\":$max,\"ok\":$item_ok}"
  a2_items_json="${a2_items_json:+${a2_items_json},}${_item}"
done
_t_a2_end=$(now_ms)
a2_ms=$((_t_a2_end - _t_a2_start))
note "耗时: $(fmt_ms "$a2_ms")"

# ---- A3 backlog 条目格式（默认汇总降噪，仅失败时列明细；--verbose 展开全量）----
_t_a3_start=$(now_ms)
a3_ok=true
a3_total=0
a3_passed=0
a3_failed=0
a3_failures_json=""
out_log "[A3] backlog 条目格式"
if [ -d "$BACKLOG_DIR" ]; then
  for f in "$BACKLOG_DIR"/[0-9]*.md; do
    [ -f "$f" ] || continue
    a3_total=$((a3_total + 1))
    has_head=0; has_type=0
    grep -qE "$BACKLOG_HEAD" "$f" && has_head=1
    grep -qF "$BACKLOG_TYPE" "$f" && has_type=1
    if [ "$has_head" -eq 1 ] && [ "$has_type" -eq 1 ]; then
      a3_passed=$((a3_passed + 1))
      if [ "$PREFLIGHT_VERBOSE" = "1" ]; then
        ok "$(basename "$f")"
      fi
    else
      a3_failed=$((a3_failed + 1))
      a3_ok=false
      missing=""
      [ "$has_head" -eq 0 ] && missing="$BACKLOG_HEAD"
      [ "$has_type" -eq 0 ] && missing="${missing:+${missing}, }$BACKLOG_TYPE"
      bad "格式缺（${missing}）: $f"
      _fitem="{\"file\":\"$(json_escape "$f")\",\"missing\":\"$(json_escape "$missing")\"}"
      a3_failures_json="${a3_failures_json:+${a3_failures_json},}${_fitem}"
    fi
  done
  if [ "$a3_total" -eq 0 ]; then
    note "$BACKLOG_DIR 无 [0-9]*.md，跳过"
  elif [ "$PREFLIGHT_VERBOSE" != "1" ] && [ "$a3_passed" -gt 0 ]; then
    ok "${a3_passed} 个 backlog 条目格式正常"
  fi
else
  note "$BACKLOG_DIR 不存在，跳过"
fi
_t_a3_end=$(now_ms)
a3_ms=$((_t_a3_end - _t_a3_start))
note "耗时: $(fmt_ms "$a3_ms")"

# ---- A4 工作树状态（非阻断，供人工分类与路由）----
_t_a4_start=$(now_ms)
a4_dirty_count=0
out_log "[A4] 工作树状态（非阻断）"
porcelain_out=$(git status --porcelain 2>/dev/null || true)
if [ -n "$porcelain_out" ]; then
  a4_dirty_count=$(printf '%s\n' "$porcelain_out" | wc -l | tr -d ' ')
  if [ "$PREFLIGHT_JSON" != "1" ]; then
    printf '%s\n' "$porcelain_out" | sed 's/^/  · /'
  fi
else
  note "clean"
fi
_t_a4_end=$(now_ms)
a4_ms=$((_t_a4_end - _t_a4_start))
note "耗时: $(fmt_ms "$a4_ms")"

# ---- A5 事实源对账与派生状态防漂移 ----
_t_a5_start=$(now_ms)
a5_ok=true
a5_checked=no
a5_pairs_ms=0
a5_cmd_ms=0
a5_items_json=""
out_log "[A5] 单一事实源对账与派生状态防漂移"

# 1) 文件/目录镜像对账 (RECONCILE_PAIRS: 空格分隔 source:target)
if [ -n "$RECONCILE_PAIRS" ]; then
  _t_pairs_start=$(now_ms)
  for pair in $RECONCILE_PAIRS; do
    a5_checked=yes
    case "$pair" in
      *:*) ;;
      *) bad "RECONCILE_PAIRS 格式应为 source:target，得到: '$pair'"; a5_ok=false; continue;;
    esac
    src="${pair%%:*}"
    dest="${pair##*:}"
    item_ok=true
    detail=""
    if [ ! -e "${src}" ]; then
      bad "单一事实源不存在: ${src}"
      a5_ok=false; item_ok=false; detail="source_missing"
    elif [ ! -e "${dest}" ]; then
      bad "物化副本目标不存在: ${dest}"
      a5_ok=false; item_ok=false; detail="target_missing"
    elif [ -d "${src}" ] && [ -d "${dest}" ]; then
      if diff -r -q "${src}" "${dest}" >/dev/null 2>&1; then
        ok "${src} ↔ ${dest} (目录一致)"
        detail="dir_synced"
      else
        bad "单一事实源与物化副本漂移: ${src} != ${dest} (目录内容不一致)"
        a5_ok=false; item_ok=false; detail="dir_drifted"
      fi
    else
      if cmp -s "${src}" "${dest}" 2>/dev/null; then
        ok "${src} ↔ ${dest} (内容一致)"
        detail="file_synced"
      else
        bad "单一事实源与物化副本漂移: ${src} != ${dest}，请从源重新派生物化"
        a5_ok=false; item_ok=false; detail="file_drifted"
      fi
    fi
    _item="{\"kind\":\"pair\",\"source\":\"$(json_escape "$src")\",\"target\":\"$(json_escape "$dest")\",\"status\":\"$detail\",\"ok\":$item_ok}"
    a5_items_json="${a5_items_json:+${a5_items_json},}${_item}"
  done
  _t_pairs_end=$(now_ms)
  a5_pairs_ms=$((_t_pairs_end - _t_pairs_start))
fi

# 2) 自定义对账命令 (RECONCILE_CMD: 退出码 0 为通过)
if [ -n "$RECONCILE_CMD" ]; then
  a5_checked=yes
  _t_cmd_start=$(now_ms)
  if cmd_out=$(eval "$RECONCILE_CMD" 2>&1); then
    _t_cmd_end=$(now_ms)
    a5_cmd_ms=$((_t_cmd_end - _t_cmd_start))
    ok "对账命令通过 ($(fmt_ms "$a5_cmd_ms")): $RECONCILE_CMD"
    _item="{\"kind\":\"cmd\",\"cmd\":\"$(json_escape "$RECONCILE_CMD")\",\"duration_ms\":$a5_cmd_ms,\"ok\":true}"
    a5_items_json="${a5_items_json:+${a5_items_json},}${_item}"
  else
    _t_cmd_end=$(now_ms)
    a5_cmd_ms=$((_t_cmd_end - _t_cmd_start))
    a5_ok=false
    bad "对账命令失败 ($(fmt_ms "$a5_cmd_ms")): $RECONCILE_CMD
$cmd_out"
    _item="{\"kind\":\"cmd\",\"cmd\":\"$(json_escape "$RECONCILE_CMD")\",\"duration_ms\":$a5_cmd_ms,\"ok\":false,\"output\":\"$(json_escape "$cmd_out")\"}"
    a5_items_json="${a5_items_json:+${a5_items_json},}${_item}"
  fi
fi

if [ "$a5_checked" = no ]; then
  note "RECONCILE_PAIRS / RECONCILE_CMD 未配置，跳过（可选对账项）"
fi
_t_a5_end=$(now_ms)
a5_ms=$((_t_a5_end - _t_a5_start))
note "耗时: $(fmt_ms "$a5_ms") (pairs: $(fmt_ms "$a5_pairs_ms"), cmd: $(fmt_ms "$a5_cmd_ms"))"

# ---- A6 受保护 tracked 运行态/证据文件污染守卫 ----
_t_a6_start=$(now_ms)
a6_ok=true
a6_checked=no
a6_dirty_count=0
a6_dirty_json=""
out_log "[A6] 受保护 tracked 运行态/证据文件污染检查 (${PROTECTED_TRACKED_MODE})"
if [ -z "$PROTECTED_TRACKED_PATHS" ]; then
  note "PROTECTED_TRACKED_PATHS 未配置，跳过（可选受保护 tracked 清单）"
elif [ "$in_git_tree" -eq 0 ]; then
  note "非 git 工作树，跳过 A6"
else
  a6_checked=yes
  _a6_seen=""
  for p in $PROTECTED_TRACKED_PATHS; do
    _tracked_hits=$(git ls-files -- "$p" 2>/dev/null || true)
    _untracked_hits=$(git ls-files --others --exclude-standard -- "$p" 2>/dev/null || true)
    if [ -z "$_tracked_hits" ] && [ -z "$_untracked_hits" ]; then
      note "$p 未匹配到任何 tracked/目录文件"
      continue
    fi
    _unstaged_hits=$(git diff --name-only -- "$p" 2>/dev/null || true)
    _staged_hits=""
    if [ "$PROTECTED_TRACKED_MODE" = "any" ]; then
      _staged_hits=$(git diff --cached --name-only -- "$p" 2>/dev/null || true)
    fi
    _combined=$(printf '%s\n%s\n%s\n' "$_unstaged_hits" "$_untracked_hits" "$_staged_hits" | awk 'NF && !seen[$0]++')
    if [ -n "$_combined" ]; then
      a6_ok=false
      while IFS= read -r _df; do
        [ -n "$_df" ] || continue
        if [ -n "$_a6_seen" ] && printf '%s\n' "$_a6_seen" | grep -Fxq -- "$_df"; then
          continue
        fi
        _a6_seen="${_a6_seen:+${_a6_seen}
}${_df}"
        a6_dirty_count=$((a6_dirty_count + 1))
        bad "受保护 tracked 文件存在增量污染: ${_df}（恢复: git restore -- '${_df}'）"
        _ditem="\"$(json_escape "$_df")\""
        a6_dirty_json="${a6_dirty_json:+${a6_dirty_json},}${_ditem}"
      done <<EOF
$_combined
EOF
    else
      ok "$p 无受保护文件污染"
    fi
  done
  unset _a6_seen _tracked_hits _untracked_hits _unstaged_hits _staged_hits _combined _df _ditem
fi
_t_a6_end=$(now_ms)
a6_ms=$((_t_a6_end - _t_a6_start))
note "耗时: $(fmt_ms "$a6_ms")"

_t_total_end=$(now_ms)
total_ms=$((_t_total_end - _t_total_start))

if [ "$PREFLIGHT_JSON" = "1" ]; then
  printf '{"ok":%s,"exit_code":%d,"repo_root":"%s","in_git_tree":%s,"total_ms":%d,"sections":{"A1":{"ok":%s,"duration_ms":%d,"items":[%s]},"A2":{"ok":%s,"duration_ms":%d,"exclude_managed_stub":"%s","items":[%s]},"A3":{"ok":%s,"duration_ms":%d,"total":%d,"passed":%d,"failed":%d,"failures":[%s]},"A4":{"ok":true,"duration_ms":%d,"dirty_count":%d},"A5":{"ok":%s,"duration_ms":%d,"checked":%s,"reconcile_pairs_ms":%d,"reconcile_cmd_ms":%d,"items":[%s]},"A6":{"ok":%s,"duration_ms":%d,"checked":%s,"mode":"%s","dirty_count":%d,"dirty_files":[%s]}}}\n' \
    "$([ "$fail" -eq 0 ] && echo true || echo false)" \
    "$fail" \
    "$(json_escape "$REPO_ROOT")" \
    "$([ "$in_git_tree" -eq 1 ] && echo true || echo false)" \
    "$total_ms" \
    "$a1_ok" "$a1_ms" "$a1_items_json" \
    "$a2_ok" "$a2_ms" "$(json_escape "$EXCLUDE_MANAGED_STUB")" "$a2_items_json" \
    "$a3_ok" "$a3_ms" "$a3_total" "$a3_passed" "$a3_failed" "$a3_failures_json" \
    "$a4_ms" "$a4_dirty_count" \
    "$a5_ok" "$a5_ms" "$([ "$a5_checked" = yes ] && echo true || echo false)" "$a5_pairs_ms" "$a5_cmd_ms" "$a5_items_json" \
    "$a6_ok" "$a6_ms" "$([ "$a6_checked" = yes ] && echo true || echo false)" "$(json_escape "$PROTECTED_TRACKED_MODE")" "$a6_dirty_count" "$a6_dirty_json"
  exit "$fail"
fi

echo
if [ "$fail" -eq 0 ]; then
  echo "preflight ✅ PASS ($(fmt_ms "$total_ms"))"
else
  echo "preflight ❌ FAIL ($(fmt_ms "$total_ms"))"
fi
exit "$fail"
