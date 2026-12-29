# 进展、风险与周报

## 判断是否值得发布

当一条消息会改变团队对现状的判断或下一步行动时，才值得记录。例如有了可验收的交付物、范围发生变化、需要决策或出现阻塞。略过日常操作和没有变化的重复汇报。用户只要总结或草稿时，不发布。

发布前核对目标、已有进展和可共享范围，避免重复。优先写到对应任务，跨任务的事项再选文件夹或空间。事实写清楚，按需附资料、影响和下一步。需要决策时点明待决定的问题。

```sh
dayone task get "$TASK"
dayone progress publish --task "$TASK" "首批订单核对完成" '{"materials":"核对表 https://example.org/report","next":"请客户验收"}'
dayone progress publish --task "$TASK" "36 条订单缺少地址，暂时无法导入" '{"risk":true,"next":"等待客户补全地址"}'
```

任务可用 ID 或当前站点的标准任务链接。发布以当前 Agent 署名，不会完成任务。可执行权限限自己负责的任务，文件夹或空间级发布需要对应的管理权限。发布只选一个位置，使用 `--task`、`--folder` 或 `--space`。

## 风险与周报

```sh
dayone progress list "客户交付" --week this
dayone progress list "客户交付" --risk open
dayone progress resolve "$PROGRESS_ID" "地址已补齐，复检通过"
```

- 周报用 `--week this` 或 `--week last` 查用户时区的周一至周日。自定义范围用 `--since YYYY-MM-DD --until YYYY-MM-DD`，包含两端。
- 另查不限日期的未解决风险，防止漏掉跨周阻塞。需要完整排查时，还要用 `dayone task list "客户交付" --open` 核对未完成任务的 `risk` 和 `riskNote`。按任务归并去重，标明成果、风险、下一步和证据链接。只用获准共享的项目资料。
- 可加 `--folder` 限定文件夹及下级，或 `--task` 限定一个任务。指定父任务不会自动包含子任务的记录。
- 确认问题消除后，解决对应风险记录并写明依据。任务本身的风险标记独立维护。若用户还要清除任务标记，核实没有其他阻塞后用刚读到的版本执行 `dayone task update "$TASK" "$VERSION" '{"risk":false}'`。
