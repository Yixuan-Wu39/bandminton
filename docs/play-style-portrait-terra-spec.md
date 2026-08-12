# Bandminton 本场打法画像技术规格

> 文档版本：1.0  
> 实施对象：Terra  
> 状态：可直接开发  
> 本文只定义打法画像模块，不修改现有四分类模型、有效挥拍门控和挥拍指数算法。

## 1. 不可变产品要求

### 1.1 每场结束必须有结果

用户点击“结束”后，应用必须立即生成“刚才这一场”的画像结果页。

- 不要求用户已有历史数据。
- 不要求累计达到某个拍数才显示画像。
- 不依赖手机、网络或云端计算。
- 样本较少时仍然显示三类占比和主倾向，只降低可信度。
- 历史数据只能用于可选的个人强度校准，不能参与本场结构、节奏和战术序列计数。

唯一例外是本场有效挥拍数为 0。此时仍必须生成结果卡，但不得伪造主打法：三类显示为近似均分，主结论显示“本场未形成有效倾向”，可信度显示“无有效数据”。

### 1.2 三类固定输出

画像固定为：

1. 拉吊突击
2. 暴力进攻
3. 防守反击

只要本场至少有 1 个有效挥拍，就必须从三类中给出一个主倾向，同时显示另外两类占比。

“样本较少”“打法均衡”“冷启动”是可信度状态，不新增第四种打法。

### 1.3 画像只描述倾向

当前输入只有手腕三轴加速度推导出的四类挥拍、强度和时间。系统不能确认真实高远、吊球、杀球、接杀、网前球、落点或得分结果。

结果页统一使用“打法倾向”“画像依据”等表述，不使用“准确还原战术”“识别真实球路”等表述。

## 2. 当前可用输入

现有主应用每识别到一个有效挥拍，会产生一个单拍事件。画像模块只消费该事件，不直接读取原始加速度。

### 2.1 单拍事件契约

```text
SwingEvent
  timestampMs       击球时刻，单调递增
  actionId          四类动作之一或 unknown
  actionConfidence  四分类置信度，0-1
  strengthScore     挥拍指数，1-99
  strengthGrade     轻拍、顺畅、发力、爆发
```

四类 `actionId`：

```text
forehand_overhead   正手上手
backhand_overhead   反手上手
forehand_underhand  正手下手
backhand_underhand  反手下手
```

### 2.2 有效性规则

- `actionId == unknown`：不参与三类评分，但计入 unknown 数量。
- 已被现有模型接受的四类动作：进入画像累计。
- 不再额外用固定置信度阈值删除已接受动作，避免把当前模型中置信度偏低但有效的动作二次丢弃。
- 评分特征使用置信度权重：`eventWeight = 0.5 + 0.5 × actionConfidence`。
- 页面中的实际挥拍数仍使用整数计数，不使用加权数量。

### 2.3 战术先验

第一版画像采用以下明确先验：

- 主要进攻证据：正手上手。
- 强进攻证据：高强度正手上手。
- 快速进攻证据：同一伪回合内、短拍间隔出现的高强度正手上手。
- 主要防守证据：正手下手和反手下手。
- 强防守证据：连续下手动作，以及下手后转为正手上手高强度动作。

手环不能测量真实球速，因此本文中的“快速球”不是球速。算法统一使用以下可观测代理：

```text
fastForehandAttack =
  actionId == forehand_overhead
  且当前拍为高强度
  且与上一有效拍的间隔小于快节奏阈值
  且两拍位于同一伪回合
```

反手上手高强度动作可以作为辅助进攻证据，但权重不得高于正手上手。

## 3. 生命周期

### 3.1 开始

用户开始新一场时：

- 清空本场画像累计器。
- 清空最近事件环形缓冲。
- 读取可选的个人强度基线；读取失败时直接使用固定基线。
- 画像模块进入 `collecting` 状态。

### 3.2 采集中

每产生一个 `SwingEvent`：

1. 更新总数和 unknown 数量。
2. 对四类有效动作更新结构计数。
3. 更新强度统计和拍间隔统计。
4. 根据最近 3-5 拍识别控制后突击、连续进攻、防守段和防守转攻。
5. 不刷新打法结果页，不进行整场重复计算。

### 3.3 暂停

暂停只停止接收新事件，不清空画像累计器。继续后沿用本场数据。

暂停期间的时间不允许形成跨暂停的战术转化。继续后的第一拍必须开启新的伪回合。

### 3.4 结束

用户点击“结束”时必须按顺序执行：

1. 停止传感器与挥拍识别。
2. 冻结本场累计器。
3. 计算三类原始分、三类占比、主倾向和可信度。
4. 生成 2-5 条画像依据。
5. 保存轻量结果摘要。
6. 打开本场结果页。
7. 解除屏幕常亮。

结束后不得自动把过去场次的动作计数合并进本场结果。

## 4. 无历史数据时的强度处理

### 4.1 固定强度基线

没有历史数据时，直接依据现有挥拍指数：

```text
控制强度：55-74
高强度：75-81
极高强度：82-99
```

可计算连续值：

```text
absoluteStrength = clamp((strengthScore - 45) / 37, 0, 1)
```

因此首次安装后的第一场也能完整计算画像。

### 4.2 有历史数据时

历史数据仅用于计算个人强度百分位：

- 个人 P75：高强度参考。
- 个人 P90：极高强度参考。
- 个人 P30-P75：控制强度参考。

历史基线不得改变本场动作类别、动作数量、拍间隔和动作顺序。

为了避免同一场数据因历史基线不同而大幅漂移，强度连续值最多只使用 30% 的个人校准：

```text
finalStrength = 0.70 × absoluteStrength + 0.30 × personalPercentileStrength
```

个人基线不存在、损坏或样本不足时：

```text
finalStrength = absoluteStrength
```

### 4.3 历史基线更新

- 只在本场画像已经生成后更新。
- 至少保存最近 300 个有效挥拍的强度直方图或分位数近似值。
- 不保存原始加速度。
- 清除历史数据后，下一场自动回到固定强度基线，仍能正常出画像。

## 5. 伪回合切分

手环看不到对手击球和比分，使用本方击球间隔近似切分回合。

### 5.1 新伪回合条件

满足任一条件即开始新伪回合：

- 本拍是开始或继续后的第一拍。
- 与上一有效挥拍间隔超过动态阈值。
- 应用刚从暂停恢复。

动态阈值：

```text
rallyGapMs = clamp(max(6000, medianIntervalMs × 3), 6000, 10000)
```

冷启动且尚无中位间隔时使用 7000 ms。

### 5.2 禁止跨回合连线

控制后突击、连续进攻、防守段和防守转攻只能在同一伪回合内识别。

伪回合是算法辅助结构，不在用户界面宣称为真实回合数。

## 6. 本场累计特征

所有评分输入必须归一化到 0-1。

### 6.1 结构特征

```text
forehandOverheadRatio   正手上手加权占比
backhandOverheadRatio   反手上手加权占比
forehandUnderhandRatio  正手下手加权占比
backhandUnderhandRatio  反手下手加权占比
overheadRatio           上手加权占比
underhandRatio          下手加权占比
forehandRatio           正手加权占比
backhandRatio           反手加权占比
structureDiversity      四类分布的归一化熵
```

归一化熵：

```text
structureDiversity = -sum(p_i × ln(p_i)) / ln(4)
```

不存在的类别按 0 处理。

### 6.2 强度特征

```text
controlRatio             控制强度拍占比
highRatio                高强度及以上拍占比
veryHighRatio            极高强度拍占比
highForehandOverheadRatio 高强度正手上手占全部有效拍的比例
fastHighForehandRatio     快节奏高强度正手上手占全部有效拍的比例
highBackhandOverheadRatio 高强度反手上手占全部有效拍的比例，仅作辅助证据
isolatedHighOverheadRate 孤立高强度上手比例
strengthVariation        强度变化程度
```

强度变化程度：

```text
strengthVariation = clamp((P90 - medianStrength) / 20, 0, 1)
```

样本少于 5 拍时，使用最大值与最小值之差代替 P90 与中位数。

### 6.3 节奏特征

```text
fastTempoRatio       同一伪回合内快节奏间隔占比
medianIntervalMs     同一伪回合内拍间隔中位数
tempoVariation       拍间隔变化程度
```

快节奏间隔阈值：

- 有历史节奏基线：个人历史 P35。
- 无历史节奏基线：1800 ms。

历史节奏只提供阈值，不混入本场计数。

### 6.4 序列特征

#### 控制后突击

同一伪回合内满足：

- 前面连续至少 2 拍为控制强度。
- 前面 2 拍中至少出现两种不同结构，或上手/下手发生变化。
- 随后 1 拍优先要求为高强度正手上手。
- 突击后下一拍不是立即连续高强度上手，或该突击位于伪回合末端。

高强度反手上手满足其他条件时按 0.5 次计算。`controlThenStrikeRate = 加权控制后突击次数 / max(1, 伪回合数)`，最后截断到 0-1。

实现保护：前面两拍都为下手时，即使正反手发生变化，也不计为控制后突击；该序列优先交给“防守转攻”统计，避免同一段防守被双重加分。

#### 连续进攻

同一伪回合内连续至少 2 拍均为高强度正手上手。

`continuousAttackRate = 连续进攻中的挥拍数 / max(1, 高强度正手上手数)`。

#### 防守段

同一伪回合内连续至少 2 拍为下手动作。

`defenseRunRate = 防守段中的下手拍数 / max(1, 下手拍总数)`。

#### 防守转攻

一个下手动作后的 1-2 拍内出现高强度正手上手，且没有跨越伪回合边界。

若只出现高强度反手上手，则按 0.5 次成功转攻计算。`counterTransitionRate = 加权成功转攻次数 / max(1, 下手段数)`。

#### 深度防反

连续至少 2 拍下手后，1-2 拍内出现高强度正手上手。

高强度反手上手按 0.5 次计算。`deepCounterRate = 加权深度防反次数 / max(1, 防守段数)`。

## 7. 三类原始评分

三类评分均为 0-100。第一版使用固定规则，后续只有在真实整场标签足够时才考虑替换为会话级模型。

### 7.1 拉吊突击

```text
rawControlAttack = 100 × (
  0.30 × controlThenStrikeRate +
  0.20 × strengthVariation +
  0.15 × structureDiversity +
  0.15 × controlRatio +
  0.10 × isolatedHighOverheadRate +
  0.10 × structureSwitchRatio
)
```

`structureSwitchRatio` 为同一伪回合内相邻有效拍发生上/下手或正/反手变化的比例。

### 7.2 暴力进攻

```text
rawPowerAttack = 100 × (
  0.35 × fastHighForehandRatio +
  0.25 × highForehandOverheadRatio +
  0.20 × continuousAttackRate +
  0.10 × fastTempoRatio +
  0.10 × highRatio
)
```

该公式把“正手上手、高强度、快节奏”作为暴力进攻的核心联合证据。单独出现反手上手或单独出现一拍高分，都不足以形成高暴力进攻分。

### 7.3 防守反击

```text
rawCounterAttack = 100 × (
  0.35 × underhandRatio +
  0.15 × backhandUnderhandRatio +
  0.20 × counterTransitionRate +
  0.15 × defenseRunRate +
  0.15 × deepCounterRate
)
```

下手动作是防守画像的主要结构证据；但要获得高置信度“防守反击”，仍需要下手后转为高强度正手上手的转攻证据。

### 7.4 为什么不直接使用平均强度

- 一次异常高分不能决定整场打法。
- 拉吊突击与防守反击都可能包含高强度终结拍。
- 三类真正的区别在于高强度拍之前和之后发生了什么。

## 8. 三类占比与主倾向

### 8.1 平滑占比

为避免样本少时某一类直接显示 100%，每类加入 5 分平滑先验：

```text
controlShare = (rawControlAttack + 5) / (sumRaw + 15)
powerShare   = (rawPowerAttack + 5) / (sumRaw + 15)
counterShare = (rawCounterAttack + 5) / (sumRaw + 15)
```

三类百分比四舍五入后必须修正尾差，确保总和等于 100%。尾差加到原始分最高的类别。

### 8.2 主倾向

- 本场至少 1 个有效挥拍：原始分最高者为主倾向。
- 原始分完全相同：优先使用最强直接证据。
  - 存在连续进攻：暴力进攻。
  - 存在防守转攻：防守反击。
  - 否则：拉吊突击。
- 本场 0 个有效挥拍：不选择主倾向，显示“本场未形成有效倾向”。

### 8.3 样本少也必须输出

```text
1-9 拍    输出主倾向和三类占比，标记“样本很少”
10-19 拍  输出主倾向和三类占比，可信度低
20-39 拍  输出主倾向和三类占比，可信度中低
40 拍以上 正常计算可信度
```

以上区间只影响可信度和提示语，绝不阻止画像生成。

## 9. 可信度

可信度不是三类占比，也不是模型准确率。

### 9.1 计算因子

```text
sampleFactor     = min(validSwingCount / 60, 1)
qualityFactor    = 1 - unknownCount / max(1, totalCandidateCount)
separationFactor = clamp((topRawScore - secondRawScore) / 25, 0, 1)
```

```text
confidenceScore = 100 × (
  0.45 × sampleFactor
  0.30 × qualityFactor
  0.25 × separationFactor
)
```

### 9.2 文字等级

```text
0 个有效挥拍       无有效数据
1-9 拍             很低
10-19 拍           低
20 拍以上且分数<50 低
50-69              中
70-84              较高
85-100             高
```

本场没有历史数据不降低 `qualityFactor`，只在结果页标记“通用强度基线”。

## 10. 画像依据生成

依据由阈值规则生成，不调用大模型。最多显示 5 条，至少显示 2 条；样本不足时可显示 1 条数据提示加 1 条主要证据。

### 拉吊突击候选依据

- 控制强度挥拍占比较高。
- 强弱节奏变化明显。
- 出现多次控制后突击。
- 高强度上手多为孤立峰值。
- 四类动作结构较丰富。

### 暴力进攻候选依据

- 快节奏高强度正手上手占比较高。
- 出现多段连续正手上手进攻。
- 同一伪回合内强攻密度高。
- 正手上手参与较多。
- 整体击球节奏偏快。

### 防守反击候选依据

- 下手动作是本场主要防守结构。
- 反手下手占比较高。
- 出现多次“下手 -> 高强度正手上手”的防守转攻。
- 存在连续防守段。
- 防守后高强度上手较明显。

依据排序：与主倾向相关的指标贡献值从高到低。不得显示本场未观察到的证据。

## 11. 输出数据契约

```text
SessionStyleProfile
  version                    "style-profile-v1"
  sessionStartedAt
  sessionEndedAt
  validSwingCount
  unknownCount
  usedPersonalBaseline       true/false

  rawScores
    controlAttack
    powerAttack
    counterAttack

  shares
    controlAttackPct
    powerAttackPct
    counterAttackPct

  primaryStyle               control_attack / power_attack / counter_attack / null
  primaryStyleName           拉吊突击 / 暴力进攻 / 防守反击 / 本场未形成有效倾向
  confidenceScore
  confidenceLevel
  balanceHint                "" / "打法较均衡"
  evidence[]

  actionDistribution
    forehandOverheadPct
    backhandOverheadPct
    forehandUnderhandPct
    backhandUnderhandPct

  strengthSummary
    median
    p75
    p90
    highPct
    veryHighPct
```

本地只需保存最近一次画像和个人强度基线。画像摘要目标控制在 2 KB 以内。

## 12. 结果页要求

结束页至少显示：

1. 主打法名称。
2. 画像可信度。
3. 拉吊突击、暴力进攻、防守反击三条占比。
4. 四类挥拍占比。
5. 本场有效挥拍数。
6. 2-5 条画像依据。
7. 是否使用个人强度基线。

示例：

```text
本场主打法：防守反击
可信度：中

拉吊突击  24%
暴力进攻  29%
防守反击  47%

依据：
- 下手动作占比较高
- 出现 5 次防守转攻
- 连续重攻比例较低

本场 68 拍 · 通用强度基线
```

## 13. 轻量化约束

- 每拍更新复杂度目标：O(1)。
- 最近事件环形缓冲：最多 5 拍。
- 不在画像模块保存原始加速度。
- 分位数允许用 20 桶强度直方图近似，不必保存全部分数。
- 不新增神经网络推理。
- 结束时计算三路分数的目标耗时小于 20 ms。
- 画像模块异常时不得影响计拍和四分类；失败时仍进入基础统计结果页。

## 14. 推荐模块边界

```text
styleFeatureTracker
  resetSession()
  startNewRally()
  addSwing(event)
  snapshot()

personalStrengthBaseline
  load()
  normalize(score)
  updateAfterSession(histogram)

styleProfileScorer
  score(snapshot)
  normalizeShares(rawScores)
  choosePrimary(rawScores, evidence)
  calculateConfidence(snapshot, rawScores)

styleEvidenceBuilder
  build(primaryStyle, snapshot, contributions)

styleProfileStore
  saveLastProfile(profile)
  loadLastProfile()
```

现有四分类器、轨迹特征和挥拍门控不引用这些模块。依赖方向必须是“画像模块消费单拍事件”。

## 15. Terra 实施步骤

1. 定义 `SwingEvent` 与 `SessionStyleProfile` 数据结构。
2. 新建本场 `styleFeatureTracker`，接入现有 `applySwing(event)` 之后。
3. 实现暂停、继续和伪回合边界。
4. 实现固定强度基线，确保零历史数据可用。
5. 实现可选个人基线，但不得阻塞结果。
6. 实现结构、强度、节奏和序列累计。
7. 实现三路原始评分与平滑占比。
8. 实现主倾向、可信度和证据摘要。
9. 将“结束”按钮接到 `finalizeSessionProfile()`。
10. 新建或扩展结束结果页。
11. 保存最近一次画像摘要。
12. 用下面的验收用例完成测试后再打 RPK。

## 16. 必须通过的验收用例

### 16.1 无历史数据

- 删除全部个人历史。
- 完成至少 1 个有效挥拍后点击结束。
- 必须出现三类占比、主倾向和可信度。
- `usedPersonalBaseline == false`。

### 16.2 极少样本

- 本场只有 1 拍正手上手高强度。
- 必须生成画像，不得显示加载中或要求继续采集。
- 可信度必须为“很低”。

### 16.3 零有效挥拍

- 开始后不挥拍，直接结束。
- 必须进入结果页。
- 三类显示近似均分。
- 主结论显示“本场未形成有效倾向”。

### 16.4 拉吊突击序列

- 多组“2-4 拍控制强度且结构变化 -> 1 拍孤立高强度上手”。
- 拉吊突击原始分必须最高。

### 16.5 暴力进攻序列

- 快节奏高强度正手上手占主导，并多次连续出现 2-3 拍。
- 暴力进攻原始分必须最高。

### 16.6 防守反击序列

- 多次出现“连续下手 -> 高强度正手上手”。
- 防守反击原始分必须最高。

### 16.7 历史隔离

- 使用同一组本场事件，分别加载空历史和不同个人历史。
- 四类动作数量、节奏、序列次数必须完全一致。
- 只允许强度归一化和最终画像出现有限变化。
- 历史中过去场次的打法分数不得叠加到本场。

### 16.8 暂停隔离

- 暂停前最后一拍为下手，继续后第一拍为高强度上手。
- 不得把两拍计算为防守转攻。

### 16.9 异常隔离

- 画像模块主动抛出错误。
- 计拍、四分类、暂停和结束仍必须可用。
- 结果页退化为基础统计，不得导致应用崩溃。

## 17. 第一版明确不做

- 不识别真实高远、吊球、杀球、接杀和网前球。
- 不估算真实球速或拍头速度。
- 不把历史场次合并成本场画像。
- 不训练新的三分类神经网络。
- 不引入心率和卡路里。
- 不承诺双打战术画像准确率。
- 不绑定球星卡通形象；形象映射属于展示层后续工作。

## 18. 参考资料

- [CCTV 羽毛球战术知识](https://www.cctv.com/sports/badminton/html/zhanshu.html)
- [池州市羽毛球运动协会：羽毛球技术基础](https://czsba.cn/nd.jsp?id=106)
- [国立台北大学：羽毛球基本打法及战术](https://web.ntpu.edu.tw/~jasonchen/sports_classroom/badminton_classroom/bt_basic_stroke_and_strategies.htm)
- [ShuttleSet：逐拍、位置与回合级羽毛球战术数据](https://arxiv.org/abs/2306.04948)
- [BST：结合人体骨架与羽毛球轨迹的击球类型识别](https://arxiv.org/abs/2502.21085)
