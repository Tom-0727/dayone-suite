# 个人 Todo

**仅在本人授权的个人会话中处理**。严禁将个人 Todo 标题、备注、检查项、关联关系或专注记录带入任何项目输出、团队周报或进展发布。

先检查 `me` 返回的 `todoPermission`。`none` 不可访问，`add` 只能添加且只返回新建回执，`read` 只能读取，`manage` 可读写、排序和删除。项目访问单独授权，专注记录仅本人可见。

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

- `create` / `edit` 支持字段：`title`（新建必填）、`date`（`YYYY-MM-DD` 或 `null`）、`notes`、`checks`（`[{"text":"...","done":false}]`）、`taskIds`（关联任务 UUID 数组，可跨空间）、`important`（布尔）、`remindAt`（含时区偏移 ISO 时间）、`repeat`；`edit` 还支持 `done`、`position`、`scope`（`once`/`future`）、`cancelled`。
- 修改关联前用 `todo` 读取当前 `taskIds`，将它作为 `expectedTaskIds` 随 `edit` 提交，并把要保留和新增的全部可见任务放入新的 `taskIds`。传空数组会解除全部可见关联。单个任务也可用 `taskId`，两个字段不可混用。
- 不可访问的任务仅显示私人引用 `inaccessibleLinkIds`。用户明确要求解绑时，用 `edit` 单独传 `unlinkInaccessibleId` 移除对应引用。
- **完成边界**：完成个人 Todo 与完成项目任务相互独立。若用户要求两者都完成，先 `edit` 保存 Todo，再单独 `complete` 项目任务，分别报告结果。
