# dayone-suite

让 Claude Code、Codex、OpenClaw 等 Agent 在 [Dayone](https://dayone.atectix.com) 管理私人待办、协作交付项目和整理团队进展。只安装一个 Skill，按任务加载对应说明。

## 安装或更新

需要 Node.js 24、curl 和 sh，无需安装 npm 包。

```sh
curl -fsSL https://raw.githubusercontent.com/Tom-0727/dayone-suite/main/install.sh | sh
```

默认安装到 `~/.agents/skills/dayone-suite`。若客户端使用其他技能目录，可在运行安装脚本时通过 `DAYONE_SKILL_DIR` 指定完整目标目录。安装后让客户端重新加载技能。

## 连接账号

在本机运行以下命令，核对浏览器中的验证码，选择需要的权限并批准。

```sh
node "$HOME/.agents/skills/dayone-suite/scripts/dayone.mjs" login --name "工作助理"
```

也可以在「账号与偏好 → Agent 管理」创建独立 Agent，在隔离环境中安全注入 `DAYONE_TOKEN` 和受信任的 `DAYONE_URL`。每个 Agent 独立配置。默认连接 `https://app.dayone.atectix.com`。本机登录默认保存在 `~/.config/dayone/config.json`，可用 `DAYONE_CONFIG` 指定其他文件。

## 开始使用

可以直接对 Agent 说「在 Dayone 提醒我明天下午三点跟客户确认合同」或「汇总客户交付空间本周进展，列出仍未解决的风险」。

```sh
node "$HOME/.agents/skills/dayone-suite/scripts/dayone.mjs" me
node "$HOME/.agents/skills/dayone-suite/scripts/dayone.mjs" todo list today
node "$HOME/.agents/skills/dayone-suite/scripts/dayone.mjs" task create --help
```

个人与项目权限分别设置，新空间需另行授权。参阅 [Skill 入口](SKILL.md) 选择场景。
