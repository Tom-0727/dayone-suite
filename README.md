# dayone-suite

零依赖 Node.js 24 CLI 与 Agent Skill，让 Claude Code、Codex、OpenClaw 等 AI Agent 原生接入 [Dayone](https://dayone.atectix.com)（私人今日 Todo × 团队项目空间）。

## 一键安装

```sh
curl -fsSL https://raw.githubusercontent.com/Tom-0727/dayone-suite/main/install.sh | sh
```

## 独立 Agent 成员

由管理员在「空间成员 → 添加 Agent」创建。每个 Agent 单独注入 `DAYONE_TOKEN` 和 `DAYONE_URL`，用 `me` 核对账号类型和成员 ID。独立成员只访问所属空间的项目。凭据失效时请管理员重置。

## 个人代理浏览器授权登录

```sh
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs login
```

打开终端显示的链接并确认授权，本地会自动保存代你操作的个人代理凭据（无需手动复制 Token）。

验证连通：

```sh
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs me
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs spaces
```

完整能力路由与命令文档见 [SKILL.md](./SKILL.md)。
