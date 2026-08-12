var DEFAULT_OPTIONS = {
  gravity: 9.80665,
  warmupMs: 420,
  warmupAlpha: 0.16,
  quietAlpha: 0.015,
  baselineQuietG: 0.055,
  quietMotionG: 0.12,
  quietJerkG: 2.4,
  minMotionScore: 0.16,
  localPeakMs: 110,
  minGapMs: 150,
  startMotionG: 0.36,
  startJerkG: 7.2,
  activeMotionG: 0.18,
  activeJerkG: 3.2,
  recoveryRatio: 0.22,
  quietMs: 170,
  minSwingMs: 120,
  maxSwingMs: 950,
  minImpulse: 0.045,
  timeoutAcceptPeakG: 2.5,
  cooldownMs: 1100,
  beforeMs: 360,
  afterMs: 640,
  liveBufferMs: 1900,
  liveScanMs: 100,
  minCoverage: 0.82
}

function mergeOptions(options) {
  var merged = {}
  var key
  for (key in DEFAULT_OPTIONS) merged[key] = DEFAULT_OPTIONS[key]
  options = options || {}
  for (key in options) {
    if (options[key] !== undefined && options[key] !== null) merged[key] = options[key]
  }
  return merged
}

function clamp(value, min, max) {
  if (value < min) return min
  if (value > max) return max
  return value
}

function round(value, decimals) {
  var factor = Math.pow(10, decimals || 0)
  return Math.round(value * factor) / factor
}

function intensityCurve(value, scale) {
  return 1 - Math.exp(-Math.max(0, value || 0) / scale)
}

function magnitude(x, y, z) {
  return Math.sqrt(x * x + y * y + z * z)
}

function normalizeVector(x, y, z) {
  var length = magnitude(x, y, z)
  if (length < 0.000001) return { x: 0, y: 0, z: 0, length: 0 }
  return { x: x / length, y: y / length, z: z / length, length: length }
}

function sampleValues(sample, scale, gravity) {
  var t
  var x
  var y
  var z
  if (sample && typeof sample.length === "number") {
    t = Number(sample[0] || 0)
    x = Number(sample[1] || 0) / scale
    y = Number(sample[2] || 0) / scale
    z = Number(sample[3] || 0) / scale
  } else {
    sample = sample || {}
    t = Number(sample.t || 0)
    x = Number(sample.x || 0)
    y = Number(sample.y || 0)
    z = Number(sample.z || 0)
  }
  var rawMagnitude = magnitude(x, y, z)
  var unitScale = rawMagnitude > 3 ? gravity : 1
  return {
    t: t,
    x: x / unitScale,
    y: y / unitScale,
    z: z / unitScale
  }
}

function createPreprocessor(options) {
  var cfg = mergeOptions(options)
  var state = {
    ready: false,
    startedAt: 0,
    baselineX: 0,
    baselineY: 0,
    baselineZ: 0,
    previousDynX: 0,
    previousDynY: 0,
    previousDynZ: 0,
    previousAt: 0
  }

  function reset() {
    state.ready = false
    state.startedAt = 0
    state.baselineX = 0
    state.baselineY = 0
    state.baselineZ = 0
    state.previousDynX = 0
    state.previousDynY = 0
    state.previousDynZ = 0
    state.previousAt = 0
  }

  function push(sample, scale) {
    var raw = sampleValues(sample, scale || 1, cfg.gravity)
    if (!state.ready) {
      state.ready = true
      state.startedAt = raw.t
      state.baselineX = raw.x
      state.baselineY = raw.y
      state.baselineZ = raw.z
      state.previousAt = raw.t
    }

    var dynX = raw.x - state.baselineX
    var dynY = raw.y - state.baselineY
    var dynZ = raw.z - state.baselineZ
    var motionG = magnitude(dynX, dynY, dynZ)
    var dt = state.previousAt ? clamp((raw.t - state.previousAt) / 1000, 0.012, 0.12) : 0.02
    var jerkG = magnitude(
      dynX - state.previousDynX,
      dynY - state.previousDynY,
      dynZ - state.previousDynZ
    ) / dt
    var elapsed = raw.t - state.startedAt
    var baselineAlpha = 0
    if (elapsed < cfg.warmupMs) {
      baselineAlpha = cfg.warmupAlpha
    } else if (motionG <= cfg.baselineQuietG) {
      baselineAlpha = cfg.quietAlpha
    }
    if (baselineAlpha) {
      state.baselineX += (raw.x - state.baselineX) * baselineAlpha
      state.baselineY += (raw.y - state.baselineY) * baselineAlpha
      state.baselineZ += (raw.z - state.baselineZ) * baselineAlpha
      dynX = raw.x - state.baselineX
      dynY = raw.y - state.baselineY
      dynZ = raw.z - state.baselineZ
      motionG = magnitude(dynX, dynY, dynZ)
    }

    state.previousDynX = dynX
    state.previousDynY = dynY
    state.previousDynZ = dynZ
    state.previousAt = raw.t

    return {
      t: raw.t,
      rawX: raw.x,
      rawY: raw.y,
      rawZ: raw.z,
      gravityX: state.baselineX,
      gravityY: state.baselineY,
      gravityZ: state.baselineZ,
      dynX: dynX,
      dynY: dynY,
      dynZ: dynZ,
      motionG: motionG,
      jerkG: jerkG,
      score: motionG + Math.min(jerkG, 14) * 0.04,
      elapsed: elapsed
    }
  }

  return {
    push: push,
    reset: reset
  }
}

function nearbyRange(points, index, rangeMs) {
  var start = index
  var end = index
  var peakAt = points[index].t
  while (start > 0 && peakAt - points[start - 1].t <= rangeMs) start -= 1
  while (end < points.length - 1 && points[end + 1].t - peakAt <= rangeMs) end += 1
  return { start: start, end: end }
}

function candidateForPoint(points, index, cfg) {
  var point = points[index]
  if (!point || point.elapsed < cfg.warmupMs || point.score < cfg.minMotionScore) return null
  var local = nearbyRange(points, index, cfg.localPeakMs)
  var i
  for (i = local.start; i <= local.end; i += 1) {
    if (points[i].score > point.score) return null
    if (points[i].score === point.score && i < index) return null
  }
  var wider = nearbyRange(points, index, cfg.localPeakMs * 2)
  var floor = point.score
  for (i = wider.start; i <= wider.end; i += 1) {
    floor = Math.min(floor, points[i].score)
  }
  var prominence = Math.max(0, point.score - floor)
  return {
    peakIndex: index,
    peakAt: point.t,
    peakMotionG: point.motionG,
    peakJerkG: point.jerkG,
    prominence: prominence,
    quality: point.score + prominence * 0.7
  }
}

function findCandidates(points, options) {
  var cfg = mergeOptions(options)
  var candidates = []
  var i
  for (i = 0; i < points.length; i += 1) {
    var candidate = candidateForPoint(points, i, cfg)
    if (candidate) candidates.push(candidate)
  }
  return candidates
}

function chooseCandidates(candidates, options) {
  var cfg = mergeOptions(options)
  var expectedCount = Number(options && options.expectedCount || 0)
  var sorted = candidates.slice().sort(function (a, b) {
    return b.quality - a.quality
  })
  var picked = []
  var i
  for (i = 0; i < sorted.length; i += 1) {
    var candidate = sorted[i]
    var conflicts = false
    var j
    for (j = 0; j < picked.length; j += 1) {
      if (Math.abs(candidate.peakAt - picked[j].peakAt) < cfg.minGapMs) {
        conflicts = true
        break
      }
    }
    if (conflicts) continue
    picked.push(candidate)
    if (expectedCount > 0 && picked.length >= expectedCount) break
  }
  if (!expectedCount) {
    picked = picked.filter(function (candidate) {
      return candidate.quality >= cfg.minMotionScore
    })
  }
  return picked.sort(function (a, b) {
    return a.peakAt - b.peakAt
  })
}

function windowForCandidate(points, candidate, options) {
  var cfg = mergeOptions(options)
  var startAt = candidate.peakAt - cfg.beforeMs
  var endAt = candidate.peakAt + cfg.afterMs
  var samples = []
  var i
  for (i = 0; i < points.length; i += 1) {
    if (points[i].t >= startAt && points[i].t <= endAt) {
      samples.push(points[i])
    }
  }
  var coverage = 0
  if (samples.length) {
    coverage = (samples[samples.length - 1].t - samples[0].t) / Math.max(1, cfg.beforeMs + cfg.afterMs)
  }
  candidate.window = samples
  candidate.coverage = coverage
  candidate.usable = coverage >= cfg.minCoverage
  return candidate
}

function segmentSamples(samples, options) {
  options = options || {}
  var cfg = mergeOptions(options)
  var preprocessor = createPreprocessor(cfg)
  var scale = options.scale || 1
  var points = []
  var i
  for (i = 0; i < samples.length; i += 1) {
    points.push(preprocessor.push(samples[i], scale))
  }
  var candidates = findCandidates(points, cfg)
  var selected = chooseCandidates(candidates, options)
  var usable = []
  for (i = 0; i < selected.length; i += 1) {
    windowForCandidate(points, selected[i], cfg)
    if (selected[i].usable) usable.push(selected[i])
  }
  return {
    points: points,
    candidates: candidates,
    selected: usable,
    expectedCount: Number(options.expectedCount || 0),
    selectedCount: usable.length,
    missingCount: Math.max(0, Number(options.expectedCount || 0) - usable.length)
  }
}

function summarizeWindow(candidate) {
  var samples = candidate.window || []
  var impulse = 0
  var peakG = 0
  var peakJerk = 0
  var i
  for (i = 0; i < samples.length; i += 1) {
    peakG = Math.max(peakG, samples[i].motionG || 0)
    peakJerk = Math.max(peakJerk, samples[i].jerkG || 0)
    if (i > 0) {
      var dt = clamp((samples[i].t - samples[i - 1].t) / 1000, 0.012, 0.12)
      impulse += Math.max(0, samples[i].motionG || 0) * dt
    }
  }
  // Keep strong swings distinct instead of clipping almost every real stroke at 99.
  var score = clamp(Math.round(
    5 +
    intensityCurve(peakG, 6.2) * 58 +
    intensityCurve(impulse, 2.6) * 26 +
    intensityCurve(peakJerk, 380) * 11
  ), 1, 99)
  return {
    type: "swing",
    score: score,
    grade: score >= 82 ? "爆发" : score >= 66 ? "发力" : score >= 45 ? "顺畅" : "轻拍",
    peakG: round(peakG, 2),
    jerk: round(peakJerk, 1),
    impactG: round(candidate.peakMotionG || 0, 2),
    impactJerk: round(candidate.peakJerkG || 0, 1),
    impulse: round(impulse, 3),
    impactOffsetMs: 0,
    durationMs: samples.length > 1 ? Math.round(samples[samples.length - 1].t - samples[0].t) : 0,
    splitReason: "trajectory_peak",
    candidate: candidate
  }
}

function createLiveSegmenter(options) {
  var cfg = mergeOptions(options)
  var preprocessor = createPreprocessor(cfg)
  var buffer = []
  var lastEmittedAt = -999999
  var active = null
  var pending = []

  function begin(point) {
    active = {
      startedAt: point.t,
      lastAt: point.t,
      lastActiveAt: point.t,
      lowSince: 0,
      impulse: 0,
      peak: point,
      peakMotionG: point.motionG || 0
    }
  }

  function updateActive(point) {
    var dt = Math.max(0.012, Math.min(0.12, (point.t - active.lastAt) / 1000))
    active.lastAt = point.t
    active.impulse += Math.max(0, point.motionG || 0) * dt
    if (point.score >= active.peak.score) active.peak = point
    active.peakMotionG = Math.max(active.peakMotionG, point.motionG || 0)
    var recoveryFloor = Math.max(cfg.activeMotionG, active.peakMotionG * cfg.recoveryRatio)
    if (point.motionG >= recoveryFloor) {
      active.lastActiveAt = point.t
      active.lowSince = 0
    } else if (!active.lowSince) {
      active.lowSince = point.t
    }
  }

  function finishActive(point, timedOut) {
    var durationMs = point.t - active.startedAt
    var peak = active.peak
    var quality = peak.score + active.impulse * 2
    var accepted =
      durationMs >= cfg.minSwingMs &&
      active.impulse >= cfg.minImpulse &&
      (peak.motionG >= cfg.startMotionG || peak.jerkG >= cfg.startJerkG) &&
      (!timedOut || active.peakMotionG >= cfg.timeoutAcceptPeakG)
    if (accepted) {
      pending.push({
        peakIndex: 0,
        peakAt: peak.t,
        peakMotionG: peak.motionG,
        peakJerkG: peak.jerkG,
        prominence: 0,
        quality: quality,
        activeStartAt: active.startedAt,
        activeEndAt: active.lastActiveAt
      })
      lastEmittedAt = peak.t
    }
    active = null
  }

  function reset() {
    preprocessor.reset()
    buffer = []
    lastEmittedAt = -999999
    active = null
    pending = []
  }

  function push(sample) {
    var point = preprocessor.push(sample, 1)
    buffer.push(point)
    while (buffer.length && point.t - buffer[0].t > cfg.liveBufferMs) buffer.shift()
    var event = null
    if (!active && point.elapsed >= cfg.warmupMs && point.t - lastEmittedAt >= cfg.cooldownMs) {
      if (
        point.motionG >= cfg.startMotionG ||
        (point.motionG >= cfg.activeMotionG && point.jerkG >= cfg.startJerkG)
      ) begin(point)
    }
    if (active) {
      updateActive(point)
      var durationMs = point.t - active.startedAt
      var quiet = durationMs >= cfg.minSwingMs && point.t - active.lastActiveAt >= cfg.quietMs
      if (quiet || durationMs >= cfg.maxSwingMs) finishActive(point, durationMs >= cfg.maxSwingMs)
    }
    var pendingIndex
    for (pendingIndex = 0; pendingIndex < pending.length; pendingIndex += 1) {
      var candidate = pending[pendingIndex]
      if (point.t - candidate.peakAt >= cfg.afterMs) {
        windowForCandidate(buffer, candidate, cfg)
        pending.splice(pendingIndex, 1)
        if (candidate.usable) {
          event = summarizeWindow(candidate)
          break
        }
        pendingIndex -= 1
      }
    }
    return {
      event: event,
      live: {
        motionG: round(point.motionG, 2),
        jerkG: round(point.jerkG, 1),
        intensity: clamp(Math.round(point.motionG * 35 + Math.min(point.jerkG, 18) * 1.6), 0, 99),
        active: !!active
      }
    }
  }

  return {
    push: push,
    reset: reset
  }
}

module.exports = {
  DEFAULT_OPTIONS: DEFAULT_OPTIONS,
  clamp: clamp,
  round: round,
  magnitude: magnitude,
  normalizeVector: normalizeVector,
  createPreprocessor: createPreprocessor,
  findCandidates: findCandidates,
  chooseCandidates: chooseCandidates,
  windowForCandidate: windowForCandidate,
  segmentSamples: segmentSamples,
  summarizeWindow: summarizeWindow,
  createLiveSegmenter: createLiveSegmenter
}
