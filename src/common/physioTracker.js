var DEFAULT_OPTIONS = {
  weightKg: 60,
  maxHr: 190,
  staleCapMs: 10000,
  fallbackMet: 6.5
}

var ZONES = [
  {id: "warmup", name: "热身", min: 0.5, max: 0.6, met: 3.5},
  {id: "fat", name: "燃脂", min: 0.6, max: 0.7, met: 5},
  {id: "aerobic", name: "有氧", min: 0.7, max: 0.8, met: 7},
  {id: "anaerobic", name: "无氧", min: 0.8, max: 0.9, met: 9},
  {id: "peak", name: "极限", min: 0.9, max: 1.01, met: 11}
]

function mergeOptions(options) {
  var merged = {}
  var key
  for (key in DEFAULT_OPTIONS) {
    merged[key] = DEFAULT_OPTIONS[key]
  }
  options = options || {}
  for (key in options) {
    merged[key] = options[key]
  }
  return merged
}

function round(value, decimals) {
  var factor = Math.pow(10, decimals || 0)
  return Math.round((value || 0) * factor) / factor
}

function emptyZoneMs() {
  var result = {}
  var i
  for (i = 0; i < ZONES.length; i += 1) {
    result[ZONES[i].id] = 0
  }
  result.below = 0
  return result
}

function classifyZone(bpm, maxHr) {
  var ratio = bpm / maxHr
  var i
  for (i = 0; i < ZONES.length; i += 1) {
    if (ratio >= ZONES[i].min && ratio < ZONES[i].max) {
      return ZONES[i]
    }
  }
  return {id: "below", name: "低于热身", met: 2}
}

function createPhysioTracker(options) {
  var cfg = mergeOptions(options)
  var startedAt = 0
  var lastAt = 0
  var lastBpm = 0
  var count = 0
  var minBpm = 0
  var maxBpm = 0
  var bpmSum = 0
  var weightedBpmMs = 0
  var validMs = 0
  var zoneMs = emptyZoneMs()
  var officialCalorieKcal = 0
  var calorieSource = "estimate"

  function reset(now) {
    startedAt = now || Date.now()
    lastAt = 0
    lastBpm = 0
    count = 0
    minBpm = 0
    maxBpm = 0
    bpmSum = 0
    weightedBpmMs = 0
    validMs = 0
    zoneMs = emptyZoneMs()
    officialCalorieKcal = 0
    calorieSource = "estimate"
  }

  function setOfficialCalorie(kcal, source) {
    kcal = Number(kcal || 0)
    if (kcal <= 0) return false
    officialCalorieKcal = kcal
    calorieSource = source || "official"
    return true
  }

  function pushHeartRate(bpm, now) {
    now = now || Date.now()
    bpm = Math.round(bpm || 0)
    if (bpm < 25 || bpm > 240) return false
    if (!startedAt) reset(now)

    if (lastAt && lastBpm) {
      var delta = Math.max(0, Math.min(cfg.staleCapMs, now - lastAt))
      var zone = classifyZone(lastBpm, cfg.maxHr)
      zoneMs[zone.id] = (zoneMs[zone.id] || 0) + delta
      weightedBpmMs += lastBpm * delta
      validMs += delta
    }

    lastAt = now
    lastBpm = bpm
    count += 1
    bpmSum += bpm
    minBpm = minBpm ? Math.min(minBpm, bpm) : bpm
    maxBpm = Math.max(maxBpm, bpm)
    return true
  }

  function summarize(now) {
    now = now || Date.now()
    if (lastAt && lastBpm && now > lastAt) {
      var delta = Math.max(0, Math.min(cfg.staleCapMs, now - lastAt))
      var zone = classifyZone(lastBpm, cfg.maxHr)
      zoneMs[zone.id] = (zoneMs[zone.id] || 0) + delta
      weightedBpmMs += lastBpm * delta
      validMs += delta
      lastAt = now
    }

    var durationMs = startedAt ? Math.max(0, now - startedAt) : 0
    var avgBpm = validMs ? weightedBpmMs / validMs : (count ? bpmSum / count : 0)
    var i
    var zones = []
    var metMs = 0
    for (i = 0; i < ZONES.length; i += 1) {
      var item = ZONES[i]
      var ms = zoneMs[item.id] || 0
      metMs += ms * item.met
      zones.push({
        id: item.id,
        name: item.name,
        seconds: Math.round(ms / 1000),
        percent: validMs ? round((ms / validMs) * 100, 1) : 0
      })
    }

    var belowMs = zoneMs.below || 0
    zones.push({
      id: "below",
      name: "低于热身",
      seconds: Math.round(belowMs / 1000),
      percent: validMs ? round((belowMs / validMs) * 100, 1) : 0
    })

    var avgMet = validMs ? metMs / validMs : cfg.fallbackMet
    var estimatedKcal = avgMet * cfg.weightKg * (durationMs / 3600000)
    var kcal = officialCalorieKcal || estimatedKcal

    return {
      durationSec: Math.round(durationMs / 1000),
      validHeartRateSec: Math.round(validMs / 1000),
      samples: count,
      avgHeartRate: Math.round(avgBpm || 0),
      minHeartRate: minBpm,
      maxHeartRate: maxBpm,
      zones: zones,
      calorieKcal: round(kcal, 1),
      calorieSource: officialCalorieKcal ? calorieSource : "estimate",
      estimatedCalorieKcal: round(estimatedKcal, 1),
      estimate: !officialCalorieKcal
    }
  }

  reset()

  return {
    reset: reset,
    pushHeartRate: pushHeartRate,
    setOfficialCalorie: setOfficialCalorie,
    summarize: summarize,
    classifyZone: classifyZone
  }
}

module.exports = createPhysioTracker
module.exports.ZONES = ZONES
