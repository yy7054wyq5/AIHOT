#!/usr/bin/env bash
# 一次完整的发布：迁库 → 补信源 → 构建网页 → 重启进程 → 等接口活过来 → 冒烟。
# 顺序是这个脚本存在的理由：少做任何一步，站点就会出现 503、主题页报错或新信源不进库。
#   bash scripts/deploy.sh               # 用当前代码发布
#   bash scripts/deploy.sh --pull        # 先 git pull --ff-only 再发布
#   bash scripts/deploy.sh --base http://127.0.0.1:3100
#   bash scripts/deploy.sh --base https://127.0.0.1:9999 --insecure   # 自签证书
#
# 环境变量：
#   AIHOT_BASE     站点地址，默认 --base > $SITE_URL > http://127.0.0.1:${WEB_PORT:-3000}
#   AIHOT_UNITS    要重启的 systemd 用户单元，默认 "aihot-api aihot-worker aihot-web"；
#                  留空表示不用 systemd（进程由别的方式守护），脚本只做检查
#   AIHOT_WAIT     等接口起来的秒数，默认 120
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT=$(pwd)

# .env 里的 WEB_PORT 只对进程生效，不在这里 export：自己读一遍，默认地址才指向真正在听的那个端口。
env_value() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"' || true; }
WEB_PORT_VALUE=$(env_value WEB_PORT)
BASE="${AIHOT_BASE:-${SITE_URL:-http://127.0.0.1:${WEB_PORT_VALUE:-3000}}}"
UNITS="${AIHOT_UNITS-aihot-api aihot-worker aihot-web}"
WAIT="${AIHOT_WAIT:-120}"
PULL=false
INSECURE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --pull) PULL=true; shift ;;
    --base) BASE="$2"; shift 2 ;;
    --insecure) INSECURE=true; shift ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

step() { printf '\n=== %s\n' "$*"; }
die() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

if [[ ! -f .env ]]; then
  die "没有 .env：这是部署配置的唯一来源，先从 .env.example 复制并填好。"
fi
command -v node >/dev/null || die "找不到 node（需要 Node.js 24）。"
[[ -d node_modules ]] || die "没有 node_modules：先跑 npm ci。"

if $PULL; then
  step "1/6 拉取代码"
  git pull --ff-only
else
  step "1/6 拉取代码（跳过，--pull 才拉）"
fi

# 迁移必须是第一步：表和列不在，后面的页面和定时任务会直接 503。
step "2/6 数据库迁移"
node --env-file=.env scripts/migrate.ts

# 信源只在启动时按 industry/sources.json 补齐，光重启不会新增——加自选股最容易漏的就是这一步。
step "3/6 补齐信源"
node --env-file=.env scripts/seed.ts

# 网页的路由和模块页面是构建时生成的：不重建，新页面就是 404。
step "4/6 构建网页"
npm run build -w @aihot/web

step "5/6 重启进程"
if [[ -n "$UNITS" ]] && command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  for unit in $UNITS; do
    if systemctl --user cat "$unit" >/dev/null 2>&1; then
      systemctl --user restart "$unit"
      echo "  重启 $unit"
    else
      echo "  跳过 $unit（没有这个单元）"
    fi
  done
else
  echo "  跳过：没有 AIHOT_UNITS 或没有 systemd 用户会话，进程请自行重启"
fi

step "6/6 等接口并冒烟检查"
# api 启动要几秒，重启后立刻访问会拿到 503，不能当成故障。
# 自签证书的站（比如反代在 9999 上）要 --insecure，否则这里永远等不到。
CURL_TLS=(); [[ "$INSECURE" == true ]] && CURL_TLS=(-k)
[[ "$INSECURE" == true ]] && export NODE_TLS_REJECT_UNAUTHORIZED=0
deadline=$(( $(date +%s) + WAIT ))
until curl -fsS "${CURL_TLS[@]}" -o /dev/null --max-time 5 "$BASE/api/health"; do
  [[ $(date +%s) -lt $deadline ]] || die "等了 ${WAIT}s，$BASE/api/health 还没起来"
  sleep 2
done
echo "  接口已经起来"

node --env-file=.env scripts/smoke.ts --base "$BASE"

echo
echo "✓ 发布完成（$ROOT，$BASE）"
