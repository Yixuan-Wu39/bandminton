# Bandminton 机器学习流水线

目标：志愿者采完数据后，尽量少手工处理，直接完成清洗、转表、训练和报告输出。

## 当前模型路线

当前先采用轻量的 `bandminton.trajectory.v2`：

1. 从手环 NDJSON 里拼回连续采样段。
2. 按 manifest 只保留指定 batch，默认取每个文件最新 batch，避免历史残留。
3. 把用户口头说明写成结构标签，例如 `正手上手`、`反手下手`。
4. 用人工拍数约束从长段里恢复单拍窗口。
5. 提取归一化方向和时序轨迹特征，不把峰值、jerk、冲量作为类别输入。
6. 同时训练平面四分类和上/下手、正/反手两级质心模型。
7. 按志愿者/场次分组验证，输出准确率、宏平均 F1 和混淆矩阵。

这个模型很轻，适合先验证采集策略和类别可分性。等数据量足够后，可以训练更大的离线模型作上限对照，再将结果蒸馏为手环可运行的紧凑模型。

## 参考方向

公开产品路线基本一致：先统计挥拍、正反手、上/下手，再叠加强度和打法画像。我们只借鉴它们的动作拆分思路，不引入身高、佩戴参数或真实球速估算。

- OPPO Watch X / X2：羽毛球指标包含挥拍次数、最长连续击球、正手/反手、上手/下手等结构指标。
- Apple Watch 第三方羽毛球 App：GoodShot、KeepSwinging 等也强调正反手、上/下手、挥拍数和机器学习识别。

所以我们当前四类采集器先只保留：

- `forehand_overhead`：正手上手
- `backhand_overhead`：反手上手
- `forehand_underhand`：正手下手
- `backhand_underhand`：反手下手

## 训练清单格式

创建一个 JSON manifest，例如：

```json
{
  "minPerClass": 5,
  "items": [
    {
      "file": "C:/path/to/bandminton_collect_1.ndjson",
      "batch": "latest",
      "label": "forehand_overhead",
      "subtype": "clear",
      "subtypeName": "高远",
      "intensity": "medium",
      "swingCount": 12,
      "note": "正手上手高远，中等强度"
    },
    {
      "file": "C:/path/to/bandminton_collect_2.ndjson",
      "batch": "latest",
      "label": "backhand_underhand",
      "subtype": "lift",
      "subtypeName": "挑球",
      "intensity": "medium",
      "note": "反手下手挑球，中等强度"
    }
  ]
}
```

`batch` 默认用 `"latest"`。如果一个文件里有历史残留，脚本会自动只取最新批次。

`swingCount` 是这一段录制中真实挥拍次数。采集时可以连续挥多拍，结束后人工记下次数。这个字段会约束离线切拍，不让训练器把整段当成一个样本。

建议额外写入 `subjectId` 和 `sessionId`，用于真实的分组验证。

四类空挥版只接受上面四个结构标签。`无球准备`、`平抽`、`网前` 后续如需采集，会开单独批次或单独采集器，不混进这一版四类模型。

## 一键运行

```powershell
pnpm run ml:pipeline -- "C:\path\training-manifest.json"
```

输出位置：

```text
outputs/datasets/<run-id>/clean-combined.ndjson
outputs/datasets/<run-id>/manifest-resolved.json
outputs/ml/<run-id>/bandminton-events.csv
outputs/ml/<run-id>/bandminton-samples.csv
outputs/ml/<run-id>/bandminton-features.csv
outputs/models/<run-id>/bandminton-motion-model.json
```

如果只想训练一个已经清洗好的 NDJSON：

```powershell
pnpm run ml:train -- "C:\path\clean-combined.ndjson"
```

## 可训练性体检

当前新增了一个判断脚本：

```powershell
pnpm run ml:check -- "C:\path\training-manifest.json"
```

它会先跑完整流水线，再输出：

- 四类分别有多少段。
- 留一交叉验证准确率。
- 混淆矩阵。
- 是否建议继续机器学习。
- 是否建议先走规则加权强度统计。

报告输出到：

```text
outputs/reports/<run-id>/ml-readiness.md
```

判断规则先定成：

- 四类不齐：不训练，只继续采集。
- 每类少于 5 段：只能检查通道，不判断模型。
- 每类 5 到 14 段：可以冒烟测试，但不相信准确率。
- 每类 15 段以上且留一准确率 >= 70%：机器学习路线有希望。
- 每类 15 段以上但准确率 < 55%：先别硬上分类，优先走有效挥拍门控和强度加权。

## 判断是否能训练

第一版最低要求：

- 至少 2 个类别。
- 每类至少 5 个检测出的单拍窗口，能跑通但不稳定。
- 每类 15 到 30 个单拍窗口，开始有参考意义。
- 每类 50 个以上、来自多场次和多人的单拍窗口，才适合认真评估泛化。

同结构对照最重要。例如要判断正反手，优先采：

- 正手下手挑球 vs 反手下手挑球
- 正手上手高远/吊球 vs 反手上手回球

不要只拿 `正手上手` 和 `反手下手` 比，否则模型可能学到的是上/下手差异，而不是真正的正/反手差异。
