#!/usr/bin/env bash
set -euo pipefail

# 1) 安装并启动 PostgreSQL 17（使用清华 PGDG 镜像）
if ! command -v psql >/dev/null 2>&1 || ! psql --version | grep -q " 17\."; then
  apt-get update || true
  apt-get install -y curl ca-certificates gnupg lsb-release
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update || true
  DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql-17
fi

service postgresql start || pg_ctlcluster 17 main start

# 2) 创建用户 w 与数据库 asharehot 并导入 Mac 迁移数据
su - postgres -c "psql -tc \"SELECT 1 FROM pg_roles WHERE rolname='w'\" | grep -q 1 || psql -c \"CREATE USER w WITH PASSWORD 'asharehot_local' CREATEDB;\""
su - postgres -c "psql -c \"ALTER USER w WITH PASSWORD 'asharehot_local' CREATEDB;\""
su - postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='asharehot'\" | grep -q 1 || createdb -O w asharehot"

if [[ -f /home/w/www/AIHOT/.data/asharehot.dump ]]; then
  su - postgres -c "pg_restore --no-owner --role=w -d asharehot --clean --if-exists /home/w/www/AIHOT/.data/asharehot.dump" || true
fi

# 3) 备份并更新 nginx 9999 网关
cp /etc/nginx/sites-available/wsl-gateway "/etc/nginx/sites-available/wsl-gateway.bak.$(date +%Y%m%d-%H%M%S)"
cp /home/w/www/AIHOT/deploy/wsl-gateway.nginx.conf /etc/nginx/sites-available/wsl-gateway
nginx -t
nginx -s reload || service nginx reload
echo "=== WSL PG17 + nginx 9999 setup DONE ==="
