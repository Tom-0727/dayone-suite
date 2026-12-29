# 个人 Todo

想记一件事，只需标题。没有指定日期就放待办箱。按用户在 Dayone 的时区理解日期和提醒时间。

```sh
dayone todo create "整理资料"
dayone todo create "跟客户确认合同" --date tomorrow --remind 15:00
dayone todo list today --open
dayone todo list inbox
dayone todo get "$TODO_ID"
dayone todo update "$TODO_ID" --date tomorrow
dayone todo update "$TODO_ID" '{"done":true}'
```

列表默认省略私人详情。要看备注、检查项或关联，读单条或在列表加 `--full`。同名待办要核对日期和内容。只改用户指定的部分，改期时留意原提醒是否也需要调整。日期传 `null` 放回待办箱。

需要检查权限时用 `dayone me todo`。`add` 只能添加，以新建回执为准，不要再查列表。`read` 只能读，`manage` 可读写，`none` 无权访问。

## 重复和删除

```sh
dayone todo create "核对库存" '{"repeat":{"frequency":"weekly","days":[1,4],"duration":4}}' --date 2027-05-03
dayone todo update "$TODO_ID" '{"cancelled":true,"scope":"once"}'
```

上例每周一、周四重复，共四周。改重复规则会影响本次及以后。先分清用户想跳过一次、结束重复还是删除记录。只在明确要求删除时用 `dayone todo delete "$TODO_ID"`，默认只删本次，`--scope future` 还影响后续。

## 与项目关联

- 将已知任务安排到个人清单，只新建 Todo。可用 `dayone todo create "核对交付清单" --date today --task "$TASK"`，任务可用链接或 ID。不要改项目状态。
- 修改已有关系先读单条。用 `expectedTaskIds` 传刚读到的 `taskIds`，用新的 `taskIds` 提交全部要保留的可见任务 ID，可跨空间。空数组会解除全部可见关联。遇到冲突先重读。失效引用仅在用户指定时单独用 `unlinkInaccessibleId` 移除。
- 用户要把个人事项变成团队任务时，先明确可公开的标题、内容和目标位置，再按[项目任务](tasks.md)创建并关联。用户要求两边都完成时分别操作、分别汇报。
