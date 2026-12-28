# dayone-suite

零依赖 Node.js 24 CLI 与 Agent Skill，让 Claude Code、Codex、OpenClaw 等 AI Agent 原生接入 [Dayone](https://dayone.atectix.com)（私人今日 Todo × 团队项目空间）。

## 一键安装

```sh
curl -fsSL https://raw.githubusercontent.com/Tom-0727/dayone-suite/main/install.sh | sh
```

## 创建并授权 Agent

在「账号与偏好 → Agent 管理」中创建，分别设置个人 Todo、空间和文件夹权限。新账号默认无权限。点击「默认个人账号权限」可一次性选择个人 Todo 和当前可授权空间，再按需调整。后续加入的空间需另行授权。

在独立的运行环境中安全注入 `DAYONE_TOKEN` 和 `DAYONE_URL`。也可以通过浏览器确认授权，直接在本机保存新 Agent 的凭据。

```sh
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs login --name 助理
```

用以下命令核对 `todoPermission` 和各空间的 `memberId`、`grants`。

```sh
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs me
node ~/.agents/skills/dayone-suite/scripts/dayone.mjs spaces
```

完整能力路由与命令文档见 [SKILL.md](./SKILL.md)。
