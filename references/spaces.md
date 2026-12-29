# 空间、成员与文件夹

```sh
dayone me project
dayone space members "客户交付"
dayone folder list "客户交付"
```

- 空间名在授权范围内唯一时可直接使用，重名时先核对并改用 ID。成员 ID 只在所属空间有效。分清用户本人和 Agent，核对成员的名称与身份。
- `grants` 中 `folderId` 为空表示整个空间，否则覆盖该文件夹和下级。重叠时以最高权限为准。`read` 可查看，`execute` 可自建和推进自己负责的任务，`manage` 可管理授权范围内的分工和目录。未显示的内容可能在授权范围外。
- 新建空间、管理成员权限和授权由人操作。新空间需要单独授权。

## 维护目录

长期工作方向用文件夹组织。先查看现有层级，避免同名误改。调整目录需要管理权限，移动时同时核对原位置和目标位置的授权。归档前确认影响范围。

```sh
dayone folder create "客户交付" "季度回顾"
dayone folder update "$FOLDER_ID" "$VERSION" '{"name":"季度验收"}'
dayone folder update "$FOLDER_ID" "$VERSION" '{"archived":true}'
```

每次更新使用最新 `version`。创建或移动到子目录时填写 `parentId`，移回根目录传 `null`。若发生冲突，重读后确认他人修改得到保留。
