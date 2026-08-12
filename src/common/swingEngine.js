var DEFAULT_OPTIONS = {
  startDynamicG: 0.48,
  startJerk: 8.5,
  activeDynamicG: 0.38,
  activeJerk: 7,
  minSwingMs: 160,
  quietMs: 180,
  splitQuietMs: 120,
  maxSwingMs: 900,
  cooldownMs: 280,
  baselineAlpha: 0.012,
  smoothAlpha: 0.32,
  gravity: 9.80665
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

function createSwingEngine(options) {
  var cfg = mergeOptions(options)
  var state = {
    baselineG: 1,
    smoothG: 1,
    lastG: 1,
    lastTime: 0,
    inSwing: false,
    swingStart: 0,
    lastActive: 0,
    lowSince: 0,
    lastSwingAt: -9999,
    peakDynamicG: 0,
    peakJerk: 0,
    impactAt: 0,
    impactScore: 0,
    impactDynamicG: 0,
    impactJerk: 0,
    impulse: 0,
    unitScale: 0
  }
  var output = {
    event: null,
    live: {
      rawG: 1,
      dynamicG: 0,
      jerk: 0,
      intensity: 0,
      inSwing: false
    }
  }

  function normalizeToG(x, y, z) {
    var magnitude = Math.sqrt(x * x + y * y + z * z)
    if (!state.unitScale) {
      state.unitScale = magnitude > 3 ? cfg.gravity : 1
    }
    return magnitude / state.unitScale
  }

  function reset() {
    state.baselineG = 1
    state.smoothG = 1
    state.lastG = 1
    state.lastTime = 0
    state.inSwing = false
    state.swingStart = 0
    state.lastActive = 0
    state.lowSince = 0
    state.lastSwingAt = -9999
    state.peakDynamicG = 0
    state.peakJerk = 0
    state.impactAt = 0
    state.impactScore = 0
    state.impactDynamicG = 0
    state.impactJerk = 0
    state.impulse = 0
    state.unitScale = 0
  }

  function startSwing(now, dynamicG, jerk) {
    state.inSwing = true
    state.swingStart = now
    state.lastActive = now
    state.lowSince = 0
    state.peakDynamicG = dynamicG
    state.peakJerk = jerk
    state.impactAt = now
    state.impactScore = 0
    state.impactDynamicG = dynamicG
    state.impactJerk = jerk
    state.impulse = 0
    updateImpact(now, dynamicG, jerk)
  }

  function scoreSwing(durationMs) {
    var durationFactor = clamp(durationMs / 420, 0.55, 1.35)
    var raw =
      state.peakDynamicG * 20 +
      Math.min(state.peakJerk, 45) * 0.9 +
      state.impulse * 66 * durationFactor
    return clamp(Math.round(raw), 1, 99)
  }

  function impactScore(dynamicG, jerk) {
    return dynamicG * 24 + Math.min(jerk, 60) * 0.95
  }

  function updateImpact(now, dynamicG, jerk) {
    var score = impactScore(dynamicG, jerk)
    if (score >= state.impactScore) {
      state.impactScore = score
      state.impactAt = now
      state.impactDynamicG = dynamicG
      state.impactJerk = jerk
    }
  }

  function gradeFor(score) {
    if (score >= 82) return "爆发"
    if (score >= 64) return "发力"
    if (score >= 42) return "顺畅"
    return "热身"
  }

  function push(sample) {
    var now = sample.t || Date.now()
    var rawG = normalizeToG(sample.x || 0, sample.y || 0, sample.z || 0)
    var dt = state.lastTime ? clamp((now - state.lastTime) / 1000, 0.012, 0.085) : 0.02
    var smoothG = state.smoothG + (rawG - state.smoothG) * cfg.smoothAlpha
    var dynamicG = Math.max(0, smoothG - state.baselineG)
    var jerk = Math.abs(smoothG - state.lastG) / dt
    var event = null

    if (!state.inSwing && dynamicG < 0.28 && jerk < 4.5) {
      state.baselineG = state.baselineG + (smoothG - state.baselineG) * cfg.baselineAlpha
    }

    if (
      !state.inSwing &&
      now - state.lastSwingAt > cfg.cooldownMs &&
      (dynamicG >= cfg.startDynamicG || jerk >= cfg.startJerk)
    ) {
      startSwing(now, dynamicG, jerk)
    }

    if (state.inSwing) {
      state.peakDynamicG = Math.max(state.peakDynamicG, dynamicG)
      state.peakJerk = Math.max(state.peakJerk, jerk)
      state.impulse += Math.max(0, dynamicG) * dt
      updateImpact(now, dynamicG, jerk)

      if (dynamicG >= cfg.activeDynamicG || jerk >= cfg.activeJerk) {
        state.lastActive = now
        state.lowSince = 0
      } else if (!state.lowSince) {
        state.lowSince = now
      }

      var durationMs = now - state.swingStart
      var isQuiet = durationMs >= cfg.minSwingMs && now - state.lastActive >= cfg.quietMs
      var hasImpact = state.impactAt > state.swingStart
      var postImpactMs = now - state.impactAt
      var splitAfterImpact =
        hasImpact &&
        durationMs >= cfg.minSwingMs &&
        postImpactMs >= 80 &&
        state.lowSince &&
        now - state.lowSince >= cfg.splitQuietMs
      var isTooLong = durationMs >= cfg.maxSwingMs
      if (isQuiet || splitAfterImpact || isTooLong) {
        var score = scoreSwing(durationMs)
        event = {
          type: "swing",
          score: score,
          grade: gradeFor(score),
          peakG: round(state.peakDynamicG, 2),
          jerk: round(state.peakJerk, 1),
          impactOffsetMs: Math.max(0, Math.round(state.impactAt - state.swingStart)),
          impactG: round(state.impactDynamicG, 2),
          impactJerk: round(state.impactJerk, 1),
          impulse: round(state.impulse, 3),
          durationMs: Math.round(durationMs),
          splitReason: splitAfterImpact ? "impact" : isTooLong ? "timeout" : "quiet"
        }
        state.inSwing = false
        state.lastSwingAt = splitAfterImpact ? state.impactAt : now
      }
    }

    state.lastG = smoothG
    state.smoothG = smoothG
    state.lastTime = now

    output.event = event
    output.live.rawG = round(rawG, 2)
    output.live.dynamicG = round(dynamicG, 2)
    output.live.jerk = round(jerk, 1)
    output.live.intensity = clamp(Math.round(dynamicG * 24 + Math.min(jerk, 35) * 1.35), 0, 99)
    output.live.inSwing = state.inSwing
    return output
  }

  return {
    push: push,
    reset: reset
  }
}

module.exports = createSwingEngine
