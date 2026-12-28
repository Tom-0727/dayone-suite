# 项目空间、文件夹、任务与进展

以下示例用 `CLI="node ~/.agents/skills/dayone-suite/scripts/dayone.mjs"` 表示入口。含换行或引号的 JSON 建议通过 stdin 传入（参数写 `-`）。

## Agent 的任务清单

用 `me` 或 `spaces` 查找每个项目空间对应的 `id` 和 `memberId`。按成员 ID 匹配 `assigneeIds`，同一 Agent 在不同空间有不同的成员 ID。各空间 `grants` 中的 `folderId` 为空表示整个空间，有值表示该文件夹及其后代。重叠授权取最高权限。未授权的内容不会出现在列表中。

```sh
$CLI tasks "$SPACE_ID" --assignee "$MEMBER_ID" --open
$CLI task "$TASK_REF"
```

- `read` 仅可读取授权范围内的项目数据。
- `execute` 可自建自己负责的任务、推进自己负责的任务、提交进展和处理相关风险。创建子任务时传自己负责的 `parentId`。改派、移动、删除和设置提醒需要管理权限。
- `manage` 可管理授权范围内的任务和目录，包括指派他人。移动必须同时满足源和目标的权限。空间创建、成员权限和凭据管理由人操作。
- 写入前重读任务、验收标准、子任务和进展。需要人决策时用 `publish` 说明问题、建议和下一步，阻塞时传 `risk: true`。收到答复后用 `progress-resolve` 解决风险记录，任务本身的风险用 `update` 单独解除。
- 在 `execute` 范围内仅推进当前负责的任务。改派后停止写入。完成父任务前确认每个未完成子任务都由自己负责，否则整次提交会被拒绝。详情中的 `creator`、`completedBy` 和进展的 `authorType` 可用于核对署名。

## 空间、成员与文件夹

```sh
# 列出授权空间，返回 id / name / memberId / role / grants
$CLI spaces

# 轻量查询成员或文件夹（推荐，避免导全量看板）
$CLI members "$SPACE_ID"
$CLI folders "$SPACE_ID"

# 按需导出看板分片（members | folders | tasks | progress）或全量
$CLI board "$SPACE_ID" --only tasks
$CLI board "$SPACE_ID"

# 新建文件夹
$CLI folder-create '{"spaceId":"<SPACE_UUID>","name":"Q2 交付","parentId":null}'

# 更新/归档文件夹（必传当前 version）
$CLI folder-update "$FOLDER_ID" '{"version":1,"name":"Q2 核心交付","archived":false}'
```

- `folder-create` 字段：`spaceId`（必填）、`name`（必填）、`parentId`（可选 UUID/`null`）、`position`（可选）。
- `folder-update` 字段：`version`（必填整数）、`name`、`parentId`、`position`、`archived`（布尔）。

## 项目任务

`<TASK_REF>` 接受**任务 UUID** 或**同源完整 URL**（`https://.../tasks/{UUID}`，无查询串或片段）。

```sh
# 列出 / 搜索空间任务
$CLI tasks "$SPACE_ID"
$CLI tasks "$SPACE_ID" --q "关键词"

# 读取任务详情（含 description / criteria / children / risk / progress / version）
$CLI task "$TASK_REF"

# 新建任务
$CLI task-create '{
  "spaceId": "<SPACE_UUID>",
  "title": "完成样本验收",
  "priority": "P1",
  "deadline": "2027-05-10",
  "criteria": "字段完整且通过抽检",
  "assigneeIds": ["<MEMBER_UUID>"],
  "folderId": "<FOLDER_UUID>",
  "parentId": null
}'

# 更新任务（必先读取最新 version，只传要改的字段）
$CLI update "$TASK_REF" '{"version":3,"priority":"P1","risk":true,"riskNote":"样本缺少必填列"}'

# 仅在用户明确要求完成时调用
$CLI complete "$TASK_REF" '{"version":3,"progress":{"text":"客户已确认验收"}}'
```

- `task-create` 字段：必填 `spaceId`、`title`；可选 `folderId`、`parentId`、`description`、`criteria`、`priority`（`P0`/`P1`/`P2`/`P3`）、`deadline`（`YYYY-MM-DD`/`null`）、`assigneeIds`（成员 UUID 数组）、`followerIds`、`assigneeId`、`remindAt`（含时区偏移 ISO 时间/`null`）、`risk`、`riskNote`。
- `update` 禁止提交 `done` 或 `progress`；解除风险传 `{"version":N,"risk":false}`。
- `complete` 完成父任务会连带完成其下所有未完成子任务；已发布过的进展不要重复提交；以返回 `done` 和 `receipt` 判断结果。
- 删除任务走兜底：`api DELETE "/tasks/<TASK_UUID>?version=3"`（有子任务时会 409）。

## 项目进展与周报

进展统一署名当前 Agent，仅发布已获准共享的内容。

```sh
# 发布任务进展
$CLI publish "$TASK_REF" '{"text":"已交付样本","materials":"样本文件 https://example.org/sample","next":"等待验收"}'

# 检索进展（日期按用户 timezone 计算；各筛选条件可组合）
$CLI progress "$SPACE_ID" --since 2027-05-01 --until 2027-05-07
$CLI progress "$SPACE_ID" --folder "$FOLDER_ID"
$CLI progress "$SPACE_ID" --task "$TASK_ID" --risk open

# 标记风险进展已解决（仅适用于未解决的 risk:true 记录）
$CLI progress-resolve "$PROGRESS_ID" '{"resolution":"已补齐缺失列并通过复检"}'
```

- `publish` 字段：`text`（必填）、`materials`（多链接与说明自由文本）、`url`（单链接兼容字段）、`next`、`risk`（布尔）。
- 空间级或文件夹级进展（不绑任务）走兜底：`api POST /progress '{"spaceId":"...","text":"..."}'`。
