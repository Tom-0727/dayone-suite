#!/usr/bin/env sh
set -eu

BASE_URL="${DAYONE_SKILL_BASE_URL:-https://raw.githubusercontent.com/Tom-0727/dayone-suite/main}"
TARGET_DIR="${DAYONE_SKILL_DIR:-$HOME/.agents/skills/dayone-suite}"
stage=$(mktemp -d /tmp/dayone-suite.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

# Finish downloading before changing an existing installation. Publish the entry last.
files="scripts/dayone.mjs references/auth.md references/todos.md references/tasks.md references/progress.md references/spaces.md SKILL.md"
mkdir -p "$stage/scripts" "$stage/references"
for file in $files; do
  curl -fsSL "$BASE_URL/$file" -o "$stage/$file"
  test -s "$stage/$file"
done
mkdir -p "$TARGET_DIR/scripts" "$TARGET_DIR/references"
for file in $files; do
  cp "$stage/$file" "$TARGET_DIR/$file"
done
chmod +x "$TARGET_DIR/scripts/dayone.mjs"
rm -f "$TARGET_DIR/references/projects.md"

printf '已安装 dayone-suite 到 %s\n' "$TARGET_DIR"
printf '首次连接可通过浏览器授权，已配置的 Agent 可直接运行 me。\n'
printf '  node "%s/scripts/dayone.mjs" login\n' "$TARGET_DIR"
printf '  node "%s/scripts/dayone.mjs" me\n' "$TARGET_DIR"
