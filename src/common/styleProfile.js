var ACTIONS = {
  forehand_overhead: true,
  backhand_overhead: true,
  forehand_underhand: true,
  backhand_underhand: true
}

var STYLE = {
  control_attack: "拉吊突击",
  power_attack: "暴力进攻",
  counter_attack: "防守反击"
}

var BIN_COUNT = 20
var MAX_BASELINE_SAMPLES = 300

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function safeNumber(value, fallback) {
  return typeof value === "number" && isFinite(value) ? value : fallback
}

function emptyBins() {
  var bins = []
  var i = 0
  for (i = 0; i < BIN_COUNT; i += 1) {
    bins.push(0)
  }
  return bins
}

function cloneBins(bins) {
  var output = emptyBins()
  var i = 0
  for (i = 0; i < BIN_COUNT; i += 1) {
    output[i] = Math.max(0, safeNumber(bins && bins[i], 0))
  }
  return output
}

function sumBins(bins) {
  var sum = 0
  var i = 0
  for (i = 0; i < BIN_COUNT; i += 1) {
    sum += safeNumber(bins[i], 0)
  }
  return sum
}

function addToScoreBins(bins, score, weight) {
  var normalized = clamp(safeNumber(score, 1), 1, 99)
  var index = clamp(Math.floor((normalized - 1) / 5), 0, BIN_COUNT - 1)
  bins[index] += safeNumber(weight, 1)
}

function addToIntervalBins(bins, intervalMs) {
  var index = clamp(Math.floor(clamp(intervalMs, 0, 4999) / 250), 0, BIN_COUNT - 1)
  bins[index] += 1
}

function percentileFromBins(bins, percentile, scale, offset) {
  var total = sumBins(bins)
  var target = total * clamp(percentile, 0, 1)
  var seen = 0
  var i = 0

  if (!total) {
    return 0
  }

  for (i = 0; i < BIN_COUNT; i += 1) {
    seen += bins[i]
    if (seen >= target) {
      return offset + i * scale + scale / 2
    }
  }

  return offset + (BIN_COUNT - 0.5) * scale
}

function normalizeBaseline(source) {
  var bins = cloneBins(source && source.bins)
  var total = sumBins(bins)
  return {
    bins: bins,
    total: total
  }
}

function mergeBaseline(baseline, sessionBins) {
  var merged = emptyBins()
  var total = 0
  var i = 0
  var scale = 1

  for (i = 0; i < BIN_COUNT; i += 1) {
    merged[i] = safeNumber(baseline.bins[i], 0) + safeNumber(sessionBins[i], 0)
    total += merged[i]
  }

  if (total > MAX_BASELINE_SAMPLES) {
    scale = MAX_BASELINE_SAMPLES / total
    total = 0
    for (i = 0; i < BIN_COUNT; i += 1) {
      merged[i] = merged[i] * scale
      total += merged[i]
    }
  }

  return {
    version: "strength-baseline-v1",
    bins: merged,
    total: total
  }
}

function initialCounts() {
  return {
    forehand_overhead: 0,
    backhand_overhead: 0,
    forehand_underhand: 0,
    backhand_underhand: 0
  }
}

function createState() {
  return {
    startedAt: 0,
    totalCandidates: 0,
    valid: 0,
    unknown: 0,
    weightedTotal: 0,
    weightedCounts: initialCounts(),
    rawCounts: initialCounts(),
    strengthBins: emptyBins(),
    intervalBins: emptyBins(),
    intervalCount: 0,
    controlWeight: 0,
    highWeight: 0,
    veryHighWeight: 0,
    highForehandWeight: 0,
    fastHighForehandWeight: 0,
    highBackhandWeight: 0,
    highOverheadWeight: 0,
    isolatedHighOverheadWeight: 0,
    fastIntervalCount: 0,
    rallyCount: 0,
    structureSwitchWeight: 0,
    structurePairWeight: 0,
    controlThenStrikeWeight: 0,
    continuousAttackWeight: 0,
    defenseRunWeight: 0,
    counterTransitionWeight: 0,
    deepCounterWeight: 0,
    underhandEpisodes: 0,
    defenseRunEpisodes: 0,
    lastValid: null,
    recent: [],
    underhandRunLength: 0,
    underhandRunPreviousWeight: 0,
    attackRunLength: 0,
    attackRunPreviousWeight: 0,
    pendingHighOverhead: null
  }
}

function isUnderhand(actionId) {
  return actionId === "forehand_underhand" || actionId === "backhand_underhand"
}

function isOverhead(actionId) {
  return actionId === "forehand_overhead" || actionId === "backhand_overhead"
}

function isStructureSwitch(left, right) {
  if (!left || !right) {
    return false
  }
  return left.isUnderhand !== right.isUnderhand || left.isForehand !== right.isForehand
}

function hasStructureChange(first, second) {
  return isStructureSwitch(first, second)
}

function createEntry(event, action, thresholds, timestamp) {
  var actionId = action && action.id
  var confidence = clamp(safeNumber(action && action.confidence, 0.5), 0, 1)
  var strength = clamp(safeNumber(event && event.score, 1), 1, 99)
  var weight = 0.5 + confidence * 0.5
  var forehand = actionId === "forehand_overhead" || actionId === "forehand_underhand"
  var overhead = isOverhead(actionId)
  var underhand = isUnderhand(actionId)
  var high = strength >= thresholds.high
  var veryHigh = strength >= thresholds.veryHigh

  return {
    actionId: actionId,
    timestamp: timestamp,
    strength: strength,
    weight: weight,
    isForehand: forehand,
    isOverhead: overhead,
    isUnderhand: underhand,
    isControl: strength >= thresholds.controlLow && strength < thresholds.high,
    isHigh: high,
    isVeryHigh: veryHigh,
    isHighForehandOverhead: actionId === "forehand_overhead" && high,
    isHighBackhandOverhead: actionId === "backhand_overhead" && high,
    isHighOverhead: overhead && high,
    isFast: false
  }
}

function buildThresholds(baseline) {
  if (baseline.total >= 100) {
    var p30 = percentileFromBins(baseline.bins, 0.3, 5, 0)
    var p75 = percentileFromBins(baseline.bins, 0.75, 5, 0)
    var p90 = percentileFromBins(baseline.bins, 0.9, 5, 0)
    return {
      controlLow: clamp(p30, 35, 75),
      high: clamp(Math.max(p75, p30 + 5), 55, 90),
      veryHigh: clamp(Math.max(p90, p75 + 4), 70, 95),
      usedPersonalBaseline: true
    }
  }

  return {
    controlLow: 55,
    high: 75,
    veryHigh: 82,
    usedPersonalBaseline: false
  }
}

function normalizedEntropy(counts, total) {
  var entropy = 0
  var key = ""
  var p = 0
  if (!total) {
    return 0
  }
  for (key in counts) {
    if (counts.hasOwnProperty(key) && counts[key] > 0) {
      p = counts[key] / total
      entropy -= p * Math.log(p)
    }
  }
  return clamp(entropy / Math.log(4), 0, 1)
}

function roundedShares(rawScores) {
  var sum = rawScores.controlAttack + rawScores.powerAttack + rawScores.counterAttack
  var smoothSum = sum + 15
  var values = {
    controlAttackPct: Math.round((rawScores.controlAttack + 5) * 100 / smoothSum),
    powerAttackPct: Math.round((rawScores.powerAttack + 5) * 100 / smoothSum),
    counterAttackPct: Math.round((rawScores.counterAttack + 5) * 100 / smoothSum)
  }
  var total = values.controlAttackPct + values.powerAttackPct + values.counterAttackPct
  var topKey = "controlAttackPct"

  if (rawScores.powerAttack > rawScores.controlAttack && rawScores.powerAttack >= rawScores.counterAttack) {
    topKey = "powerAttackPct"
  } else if (rawScores.counterAttack > rawScores.controlAttack && rawScores.counterAttack > rawScores.powerAttack) {
    topKey = "counterAttackPct"
  }

  values[topKey] += 100 - total
  return values
}

function choosePrimary(rawScores, state) {
  var primary = "control_attack"
  var top = rawScores.controlAttack
  var second = Math.max(rawScores.powerAttack, rawScores.counterAttack)

  if (rawScores.powerAttack > top) {
    primary = "power_attack"
    second = Math.max(rawScores.controlAttack, rawScores.counterAttack)
    top = rawScores.powerAttack
  }
  if (rawScores.counterAttack > top) {
    primary = "counter_attack"
    second = Math.max(rawScores.controlAttack, rawScores.powerAttack)
    top = rawScores.counterAttack
  }

  if (Math.abs(top - second) < 0.001) {
    if (state.continuousAttackWeight > 0) {
      primary = "power_attack"
    } else if (state.counterTransitionWeight > 0) {
      primary = "counter_attack"
    }
  }

  return primary
}

function buildEvidence(primary, features, state, usedPersonalBaseline) {
  var candidates = []
  var evidence = []
  var i = 0

  function add(score, text) {
    if (score > 0) {
      candidates.push({ score: score, text: text })
    }
  }

  if (primary === "control_attack") {
    add(features.controlThenStrikeRate, "出现控制后转为上手突击")
    add(features.strengthVariation, "挥拍强弱变化较明显")
    add(features.structureDiversity, "四类挥拍结构较丰富")
    add(features.controlRatio, "控制强度挥拍占比较高")
    add(features.isolatedHighOverheadRate, "高强度上手多为独立峰值")
  } else if (primary === "power_attack") {
    add(features.fastHighForehandRatio, "快节奏高强度正手上手较多")
    add(features.continuousAttackRate, "出现连续正手上手进攻")
    add(features.highForehandOverheadRatio, "高强度正手上手占比较高")
    add(features.fastTempoRatio, "同一段内挥拍节奏偏快")
    add(features.highRatio, "高强度挥拍占比较高")
  } else {
    add(features.underhandRatio, "下手动作是本场主要结构")
    add(features.counterTransitionRate, "出现下手后转为高强度上手")
    add(features.defenseRunRate, "出现连续下手防守段")
    add(features.deepCounterRate, "连续下手后有转攻迹象")
    add(features.backhandUnderhandRatio, "反手下手动作占比较高")
  }

  candidates.sort(function (left, right) {
    return right.score - left.score
  })

  for (i = 0; i < candidates.length && evidence.length < 3; i += 1) {
    evidence.push(candidates[i].text)
  }

  if (evidence.length < 2) {
    evidence.push("本场识别到 " + state.valid + " 次有效挥拍")
  }
  if (evidence.length < 2) {
    evidence.push("继续积累更多连续挥拍")
  }

  return evidence.slice(0, 5)
}

function createStyleProfileTracker(options) {
  options = options || {}
  var baseline = normalizeBaseline(options.baseline)
  var state = createState()

  function thresholds() {
    return buildThresholds(baseline)
  }

  function clearRallyState() {
    state.lastValid = null
    state.recent = []
    state.underhandRunLength = 0
    state.underhandRunPreviousWeight = 0
    state.attackRunLength = 0
    state.attackRunPreviousWeight = 0
    state.pendingHighOverhead = null
  }

  function closePendingHighOverhead() {
    if (state.pendingHighOverhead) {
      state.isolatedHighOverheadWeight += state.pendingHighOverhead.weight
      state.pendingHighOverhead = null
    }
  }

  function startNewRally() {
    closePendingHighOverhead()
    clearRallyState()
  }

  function rallyGapMs() {
    if (!state.intervalCount) {
      return 7000
    }
    return clamp(Math.max(6000, percentileFromBins(state.intervalBins, 0.5, 250, 0) * 3), 6000, 10000)
  }

  function updateRuns(entry) {
    if (entry.isUnderhand) {
      if (state.underhandRunLength === 0) {
        state.underhandEpisodes += 1
      }
      state.underhandRunLength += 1
      if (state.underhandRunLength === 2) {
        state.defenseRunWeight += state.underhandRunPreviousWeight + entry.weight
        state.defenseRunEpisodes += 1
      } else if (state.underhandRunLength > 2) {
        state.defenseRunWeight += entry.weight
      }
      state.underhandRunPreviousWeight = entry.weight
    } else {
      state.underhandRunLength = 0
      state.underhandRunPreviousWeight = 0
    }

    if (entry.isHighForehandOverhead) {
      state.attackRunLength += 1
      if (state.attackRunLength === 2) {
        state.continuousAttackWeight += state.attackRunPreviousWeight + entry.weight
      } else if (state.attackRunLength > 2) {
        state.continuousAttackWeight += entry.weight
      }
      state.attackRunPreviousWeight = entry.weight
    } else {
      state.attackRunLength = 0
      state.attackRunPreviousWeight = 0
    }
  }

  function updateSequences(entry) {
    var previous = state.recent[state.recent.length - 1]
    var beforePrevious = state.recent[state.recent.length - 2]
    var attackWeight = entry.isHighForehandOverhead ? 1 : entry.isHighBackhandOverhead ? 0.5 : 0
    var previousTwoControlled = previous && beforePrevious && previous.isControl && beforePrevious.isControl
    var isDefenseOnlySetup = previous && beforePrevious && previous.isUnderhand && beforePrevious.isUnderhand
    var hasUnderhandBefore = previous && previous.isUnderhand || beforePrevious && beforePrevious.isUnderhand

    if (attackWeight && previousTwoControlled && hasStructureChange(previous, beforePrevious) && !isDefenseOnlySetup) {
      state.controlThenStrikeWeight += entry.weight * attackWeight
    }
    if (attackWeight && hasUnderhandBefore) {
      state.counterTransitionWeight += entry.weight * attackWeight
    }
    if (attackWeight && previous && beforePrevious && previous.isUnderhand && beforePrevious.isUnderhand) {
      state.deepCounterWeight += entry.weight * attackWeight
    }
  }

  function updatePendingHighOverhead(entry) {
    if (state.pendingHighOverhead) {
      if (!entry.isHighOverhead) {
        state.isolatedHighOverheadWeight += state.pendingHighOverhead.weight
      }
      state.pendingHighOverhead = null
    }
    if (entry.isHighOverhead) {
      state.pendingHighOverhead = entry
    }
  }

  function appendRecent(entry) {
    state.recent.push(entry)
    while (state.recent.length > 5) {
      state.recent.shift()
    }
  }

  function add(event, action) {
    var actionId = action && action.id
    var timestamp = safeNumber(event && event.timestampMs, safeNumber(event && event.candidate && event.candidate.peakAt, Date.now()))
    var entry = null
    var previous = null
    var gap = 0
    var newRally = false

    state.totalCandidates += 1
    if (!ACTIONS[actionId]) {
      state.unknown += 1
      return snapshot()
    }

    if (!state.startedAt) {
      state.startedAt = timestamp
    }

    if (!state.lastValid) {
      newRally = true
    } else {
      gap = timestamp - state.lastValid.timestamp
      newRally = gap > rallyGapMs()
    }

    if (newRally) {
      startNewRally()
      state.rallyCount += 1
    } else {
      previous = state.lastValid
      gap = Math.max(0, gap)
      addToIntervalBins(state.intervalBins, gap)
      state.intervalCount += 1
    }

    entry = createEntry(event, action, thresholds(), timestamp)
    entry.isFast = !newRally && gap <= 1800

    if (previous) {
      state.structurePairWeight += (previous.weight + entry.weight) / 2
      if (isStructureSwitch(previous, entry)) {
        state.structureSwitchWeight += (previous.weight + entry.weight) / 2
      }
      if (entry.isFast) {
        state.fastIntervalCount += 1
      }
    }

    updateSequences(entry)
    updateRuns(entry)
    updatePendingHighOverhead(entry)

    state.valid += 1
    state.weightedTotal += entry.weight
    state.rawCounts[actionId] += 1
    state.weightedCounts[actionId] += entry.weight
    addToScoreBins(state.strengthBins, entry.strength, 1)

    if (entry.isControl) {
      state.controlWeight += entry.weight
    }
    if (entry.isHigh) {
      state.highWeight += entry.weight
    }
    if (entry.isVeryHigh) {
      state.veryHighWeight += entry.weight
    }
    if (entry.isHighForehandOverhead) {
      state.highForehandWeight += entry.weight
      if (entry.isFast) {
        state.fastHighForehandWeight += entry.weight
      }
    }
    if (entry.isHighBackhandOverhead) {
      state.highBackhandWeight += entry.weight
    }
    if (entry.isHighOverhead) {
      state.highOverheadWeight += entry.weight
    }

    appendRecent(entry)
    state.lastValid = entry
    return snapshot()
  }

  function reset() {
    state = createState()
  }

  function setBaseline(nextBaseline) {
    baseline = normalizeBaseline(nextBaseline)
  }

  function ratio(value, denominator) {
    return denominator > 0 ? clamp(value / denominator, 0, 1) : 0
  }

  function snapshot() {
    var total = state.weightedTotal
    var p50 = percentileFromBins(state.strengthBins, 0.5, 5, 0)
    var p75 = percentileFromBins(state.strengthBins, 0.75, 5, 0)
    var p90 = percentileFromBins(state.strengthBins, 0.9, 5, 0)
    var low = percentileFromBins(state.strengthBins, 0.1, 5, 0)
    var strengthSpread = state.valid < 5 ? p90 - low : p90 - p50
    var counts = state.weightedCounts
    var underhandWeight = counts.forehand_underhand + counts.backhand_underhand
    var overheadWeight = counts.forehand_overhead + counts.backhand_overhead
    var fastHighForehandRatio = ratio(state.fastHighForehandWeight, total)
    var features = {
      forehandOverheadRatio: ratio(counts.forehand_overhead, total),
      backhandOverheadRatio: ratio(counts.backhand_overhead, total),
      forehandUnderhandRatio: ratio(counts.forehand_underhand, total),
      backhandUnderhandRatio: ratio(counts.backhand_underhand, total),
      overheadRatio: ratio(overheadWeight, total),
      underhandRatio: ratio(underhandWeight, total),
      forehandRatio: ratio(counts.forehand_overhead + counts.forehand_underhand, total),
      backhandRatio: ratio(counts.backhand_overhead + counts.backhand_underhand, total),
      structureDiversity: normalizedEntropy(counts, total),
      controlRatio: ratio(state.controlWeight, total),
      highRatio: ratio(state.highWeight, total),
      veryHighRatio: ratio(state.veryHighWeight, total),
      highForehandOverheadRatio: ratio(state.highForehandWeight, total),
      fastHighForehandRatio: fastHighForehandRatio,
      highBackhandOverheadRatio: ratio(state.highBackhandWeight, total),
      isolatedHighOverheadRate: ratio(state.isolatedHighOverheadWeight, total),
      strengthVariation: clamp(strengthSpread / 20, 0, 1),
      fastTempoRatio: ratio(state.fastIntervalCount, state.intervalCount),
      medianIntervalMs: state.intervalCount ? percentileFromBins(state.intervalBins, 0.5, 250, 0) : 0,
      tempoVariation: 0,
      controlThenStrikeRate: ratio(state.controlThenStrikeWeight, Math.max(1, state.rallyCount)),
      continuousAttackRate: ratio(state.continuousAttackWeight, state.highForehandWeight),
      defenseRunRate: ratio(state.defenseRunWeight, underhandWeight),
      counterTransitionRate: ratio(state.counterTransitionWeight, Math.max(1, state.underhandEpisodes)),
      deepCounterRate: ratio(state.deepCounterWeight, Math.max(1, state.defenseRunEpisodes)),
      structureSwitchRatio: ratio(state.structureSwitchWeight, state.structurePairWeight),
      strengthMedian: p50,
      strengthP75: p75,
      strengthP90: p90
    }

    return {
      validSwingCount: state.valid,
      unknownCount: state.unknown,
      totalCandidateCount: state.totalCandidates,
      rawCounts: state.rawCounts,
      features: features,
      usedPersonalBaseline: thresholds().usedPersonalBaseline
    }
  }

  function finalize(sessionEndedAt) {
    var live = snapshot()
    var features = live.features
    var rawScores = null
    var primary = null
    var second = 0
    var top = 0
    var quality = 0
    var separation = 0
    var confidenceScore = 0
    var confidenceLevel = "无有效数据"
    var profile = null

    closePendingHighOverhead()
    live = snapshot()
    features = live.features

    if (!live.validSwingCount) {
      return {
        version: "style-profile-v1",
        sessionStartedAt: state.startedAt || 0,
        sessionEndedAt: safeNumber(sessionEndedAt, Date.now()),
        validSwingCount: 0,
        unknownCount: live.unknownCount,
        totalCandidateCount: live.totalCandidateCount,
        usedPersonalBaseline: live.usedPersonalBaseline,
        rawScores: { controlAttack: 0, powerAttack: 0, counterAttack: 0 },
        shares: { controlAttackPct: 33, powerAttackPct: 33, counterAttackPct: 34 },
        primaryStyle: null,
        primaryStyleName: "本场未形成有效倾向",
        confidenceScore: 0,
        confidenceLevel: "无有效数据",
        balanceHint: "",
        evidence: ["未检测到有效挥拍", "开始后完成挥拍再结束可形成倾向"],
        actionDistribution: {
          forehandOverheadPct: 0,
          backhandOverheadPct: 0,
          forehandUnderhandPct: 0,
          backhandUnderhandPct: 0
        },
        strengthSummary: { median: 0, p75: 0, p90: 0, highPct: 0, veryHighPct: 0 },
        baselineUpdate: mergeBaseline(baseline, state.strengthBins)
      }
    }

    rawScores = {
      controlAttack: 100 * (
        0.30 * features.controlThenStrikeRate +
        0.20 * features.strengthVariation +
        0.15 * features.structureDiversity +
        0.15 * features.controlRatio +
        0.10 * features.isolatedHighOverheadRate +
        0.10 * features.structureSwitchRatio
      ),
      powerAttack: 100 * (
        0.35 * features.fastHighForehandRatio +
        0.25 * features.highForehandOverheadRatio +
        0.20 * features.continuousAttackRate +
        0.10 * features.fastTempoRatio +
        0.10 * features.highRatio
      ),
      counterAttack: 100 * (
        0.35 * features.underhandRatio +
        0.15 * features.backhandUnderhandRatio +
        0.20 * features.counterTransitionRate +
        0.15 * features.defenseRunRate +
        0.15 * features.deepCounterRate
      )
    }

    primary = choosePrimary(rawScores, state)
    top = rawScores[primary === "control_attack" ? "controlAttack" : primary === "power_attack" ? "powerAttack" : "counterAttack"]
    if (primary === "control_attack") {
      second = Math.max(rawScores.powerAttack, rawScores.counterAttack)
    } else if (primary === "power_attack") {
      second = Math.max(rawScores.controlAttack, rawScores.counterAttack)
    } else {
      second = Math.max(rawScores.controlAttack, rawScores.powerAttack)
    }
    quality = 1 - live.unknownCount / Math.max(1, live.totalCandidateCount)
    separation = clamp((top - second) / 25, 0, 1)
    confidenceScore = Math.round(100 * (
      0.45 * Math.min(live.validSwingCount / 60, 1) +
      0.30 * quality +
      0.25 * separation
    ))

    if (live.validSwingCount < 10) {
      confidenceLevel = "很低"
    } else if (live.validSwingCount < 20 || confidenceScore < 50) {
      confidenceLevel = "低"
    } else if (confidenceScore < 70) {
      confidenceLevel = "中"
    } else if (confidenceScore < 85) {
      confidenceLevel = "较高"
    } else {
      confidenceLevel = "高"
    }

    profile = {
      version: "style-profile-v1",
      sessionStartedAt: state.startedAt || 0,
      sessionEndedAt: safeNumber(sessionEndedAt, Date.now()),
      validSwingCount: live.validSwingCount,
      unknownCount: live.unknownCount,
      totalCandidateCount: live.totalCandidateCount,
      usedPersonalBaseline: live.usedPersonalBaseline,
      rawScores: rawScores,
      shares: roundedShares(rawScores),
      primaryStyle: primary,
      primaryStyleName: STYLE[primary],
      confidenceScore: confidenceScore,
      confidenceLevel: confidenceLevel,
      balanceHint: top - second < 8 ? "打法较均衡" : "",
      evidence: buildEvidence(primary, features, state, live.usedPersonalBaseline),
      actionDistribution: {
        forehandOverheadPct: Math.round(features.forehandOverheadRatio * 100),
        backhandOverheadPct: Math.round(features.backhandOverheadRatio * 100),
        forehandUnderhandPct: Math.round(features.forehandUnderhandRatio * 100),
        backhandUnderhandPct: Math.round(features.backhandUnderhandRatio * 100)
      },
      strengthSummary: {
        median: Math.round(features.strengthMedian),
        p75: Math.round(features.strengthP75),
        p90: Math.round(features.strengthP90),
        highPct: Math.round(features.highRatio * 100),
        veryHighPct: Math.round(features.veryHighRatio * 100)
      },
      baselineUpdate: mergeBaseline(baseline, state.strengthBins)
    }

    return profile
  }

  return {
    reset: reset,
    startNewRally: startNewRally,
    add: add,
    snapshot: snapshot,
    finalize: finalize,
    setBaseline: setBaseline
  }
}

module.exports = createStyleProfileTracker
module.exports.createStyleProfileTracker = createStyleProfileTracker
module.exports.mergeBaseline = mergeBaseline
