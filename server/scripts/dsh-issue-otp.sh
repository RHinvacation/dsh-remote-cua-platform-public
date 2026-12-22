#!/bin/bash
# SPDX-License-Identifier: LicenseRef-MITNC-1.0
# 签发登录验证码（管理员代发）：dsh-issue-otp.sh <email> <code> [分钟]
set -eu
EMAIL="${1:?usage: dsh-issue-otp.sh <email> <code> [minutes]}"
CODE="${2:?code required}"
MIN="${3:-30}"

docker exec -i dsh-pg psql -U dsh -d dsh_auth -q <<SQL
INSERT INTO users (email, role, status) VALUES ('$EMAIL', 'user', 'active')
ON CONFLICT (email) DO UPDATE SET status = 'active';
DELETE FROM otp WHERE email = '$EMAIL';
SQL

HASH=$(node -e "
const crypto=require('crypto'),fs=require('fs');
const SECRET=fs.readFileSync('/root/dsh-auth/secret.key','utf8').trim();
process.stdout.write(crypto.createHmac('sha256',SECRET).update('$EMAIL'+':'+'$CODE').digest('hex'));
")

docker exec -i dsh-pg psql -U dsh -d dsh_auth -q <<SQL
INSERT INTO otp (email, hash, exp, ip) VALUES ('$EMAIL', '$HASH', now() + interval '$MIN minutes', 'admin-manual');
SQL

systemctl restart dsh-auth
sleep 2

echo "=============================================="
echo " 账号:   $EMAIL"
echo " 验证码: $CODE"
echo " 有效期: $MIN 分钟（一次性）"
echo " 地址:   https://your-domain.example/login/verify?email=$EMAIL"
echo "=============================================="
docker exec dsh-pg psql -U dsh -d dsh_auth -c \
  "select email, to_char(exp,'HH24:MI:SS') as 到期, used as 已用 from otp where email='$EMAIL';"
docker exec dsh-pg psql -U dsh -d dsh_auth -c \
  "select email, status, role from users where email='$EMAIL';"
