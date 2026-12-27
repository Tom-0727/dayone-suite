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
echo "独立 Agent 成员请单独注入 DAYONE_TOKEN 和 DAYONE_URL，运行 me 核对身份。"
echo "仅个人代理使用浏览器授权登录："
echo "  DAYONE_URL=$DAYONE_ORIGIN node \"$TARGET_DIR/scripts/dayone.mjs\" login"
echo "授权后即可让 Claude Code / Codex / OpenClaw 等 Agent 直接读写 Dayone。"
