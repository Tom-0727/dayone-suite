# 个人 Todo

**仅在本人授权的个人会话中处理**。严禁将个人 Todo 标题、备注、检查项、关联关系或专注记录带入任何项目输出、团队周报或进展发布。

以下示例用 `CLI="node ~/.agents/skills/dayone-suite/scripts/dayone.mjs"` 表示入口。日期按用户 `timezone` 计算（不确定时先跑 `me`）。

```sh
# 按日期或视图查询（YYYY-MM-DD | inbox | recent | completed）
$CLI todos 2027-05-03
$CLI todos inbox

# 读取单条 Todo
$CLI todo "$TODO_ID"

# 新建 Todo（仅传 title 放入待办箱）
$CLI create '{"title":"整理资料"}'
$CLI create '{"title":"核对合同","date":"2027-05-03","notes":"确认付款条款","important":true}'

# 编辑 / 完成 Todo
$CLI edit "$TODO_ID" '{"done":true}'
```

- `create` / `edit` 支持字段：`title`（新建必填）、`date`（`YYYY-MM-DD` 或 `null`）、`notes`、`checks`（`[{"text":"...","done":false}]`）、`taskId`（关联项目任务 UUID）、`important`（布尔）、`remindAt`（含时区偏移 ISO 时间）、`repeat`；`edit` 还支持 `done`、`position`、`scope`（`once`/`future`）、`cancelled`。
- **完成边界**：完成个人 Todo 与完成项目任务相互独立。若用户要求两者都完成，先 `edit` 保存 Todo，再单独 `complete` 项目任务，分别报告结果。
