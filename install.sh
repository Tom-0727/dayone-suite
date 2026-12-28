#!/usr/bin/env sh
set -eu

BASE_URL="${DAYONE_SKILL_BASE_URL:-https://raw.githubusercontent.com/Tom-0727/dayone-suite/main}"
TARGET_DIR="${DAYONE_SKILL_DIR:-$HOME/.agents/skills/dayone-suite}"
DAYONE_ORIGIN="${DAYONE_URL:-https://app.dayone.atectix.com}"

mkdir -p "$TARGET_DIR/scripts" "$TARGET_DIR/references"

curl -fsSL "$BASE_URL/SKILL.md" -o "$TARGET_DIR/SKILL.md"
curl -fsSL "$BASE_URL/scripts/dayone.mjs" -o "$TARGET_DIR/scripts/dayone.mjs"
curl -fsSL "$BASE_URL/references/projects.md" -o "$TARGET_DIR/references/projects.md"
curl -fsSL "$BASE_URL/references/todos.md" -o "$TARGET_DIR/references/todos.md"
chmod +x "$TARGET_DIR/scripts/dayone.mjs"

echo "已安装 dayone-suite 到: $TARGET_DIR"
echo "在账号与偏好的 Agent 管理中配置权限，注入 DAYONE_TOKEN 和 DAYONE_URL 后运行 me。"
echo "也可通过浏览器创建并授权 Agent"
echo "  DAYONE_URL=$DAYONE_ORIGIN node \"$TARGET_DIR/scripts/dayone.mjs\" login"
echo "用 me 确认个人 Todo 权限、空间成员 ID 和文件夹授权。"
