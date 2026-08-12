# 传感器访问调查

## 当前结论

小米手环 9 Pro 硬件规格包含陀螺仪，但当前小米 Vela JS 快应用官方 `system.sensor` 文档没有公开陀螺仪订阅接口。

心率也一样：官方 JS 快应用 `system.sensor` 公开页当前没有列出心率订阅接口。米坛/非官方 Vela 资料里能看到更底层的 Lua/NuttX 线索：

- `dataman` 键名：`heartRate`、`healthHeartRate`
- `topic` 主题：`sensor_hrate`、`topic_data_hr`

这些线索说明系统底层存在心率数据源，但不等于 JS RPK 应用一定有权限直接订阅。

当前官方文档公开的传感器接口包括：

- `subscribeAccelerometer`
- `unsubscribeAccelerometer`
- `subscribePressure`
- `unsubscribePressure`
- `subscribeCompass`
- `unsubscribeCompass`

其中小米手环 9 / 9 Pro 明确支持加速度计订阅。陀螺仪没有出现在支持明细中。

## 为什么仍然加了真机探测

JS 运行时可能存在未写入公开文档的能力，或者不同固件区域存在差异。当前应用首页有一个 `陀螺` 按钮，仅在用户手动点击时尝试探测：

- 如果 `sensor.subscribeGyroscope` 不存在，显示 `当前 Vela 接口未暴露`。
- 如果方法存在但设备拒绝，显示 `陀螺不可用 <code>`。
- 如果 1.6 秒内无回调，显示 `陀螺无回调`。
- 如果拿到数据，显示 `陀螺可用 x... y... z...`。

探测会在回调、失败、超时、页面隐藏或页面销毁时停止，不参与正常挥拍采集。

独立采集器 `Bandminton采集` 还加入了心率和消耗探针。它们只在点击 `开始` 后尝试探测 JS 环境中的相关方法：

- 如果 JS API 不存在，心率卡片显示 `--`，状态写入 `heartRateStatus: "unsupported"`。
- 如果订阅失败，状态写入 `heartRateStatus: "failed"`。
- 如果拿到心率，心率卡片显示 bpm，并随样本写入 `physio.heartRate`。
- 如果拿到系统消耗，统计区显示为 `官方`，并写入具体 `calorieSource`。
- 如果拿不到系统消耗，统计区显示为 `估算`，并使用本地轻量估算。

心率/消耗探针只存在于采集器包，主应用包构建时会剔除 `heartRateProbe.js` 和 `calorieProbe.js`。

## 官方运动消耗通道

目前没有在公开 JS 快应用文档里看到“开启官方运动模式”“读取本次运动官方消耗 kcal”的接口。

已知线索：

- 小米运动健康官方 App 会展示运动记录、心率区间、活动能量等数据。
- openvela 官方 Bandx 示例有 `heart_rate` 和 `sport` 页面，但 `sport` 页面只是运动项目列表 UI；`heart_rate` 示例通过 1 秒定时器读取 demo 粒子传感器数据，并不包含官方消耗算法。
- 非官方 Lua/NuttX 资料里出现过 `dataman` 的 `calorie`，以及 `topic_data_vigor`、`data_triple_loop` 这类底层主题，但这些更像表盘/系统数据源，暂未验证 JS RPK 能否按“本次运动”读取。

因此当前策略是：

1. 优先探测官方/底层消耗源；如果未来能拿到，写入具体接口名，例如 `calorieSource: "system.sensor.getCalorie"`。
2. 拿不到时只做轻量估算，并明确写入 `calorieSource: "estimate"`。
3. 不把估算值伪装成小米官方消耗。

## 数据回传限制

公开文档里的 `system.fetch` 和 `system.uploadtask` 都属于网络访问能力，但小米手环 9 / 9 Pro 支持表标注为不支持。因此当前不把局域网 HTTP 上传作为第一回传路线。

采集器新增了日志导出：点击 `导出` 后，应用会把 `bandminton_collect.ndjson` 分块编码后写入 `XiaomiFit.main.log`。电脑端用 `pnpm run collector:from-log` 可以从日志还原 NDJSON 和 CSV。

## 对后续动作识别的影响

如果陀螺仪不可用：

- 仍可做挥拍事件检测、挥拍强度指数、击球时刻候选。
- 动作分类只能依赖加速度波形特征，类别应先保守。

如果陀螺仪可用：

- 可以加入角速度峰值、角速度积分、击球前后旋转特征。
- 对杀球、高远、平抽等大挥拍动作的分类会明显更有希望。
- 估算拍头等效速度才有进一步讨论价值。

## 注意

其他 QuickApp/轻量穿戴平台可能有 `subscribeGyroscope`，但不能直接等同于小米 Vela JS 快应用。以当前设备实测为准。
