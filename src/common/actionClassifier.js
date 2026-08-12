var ACTIONS = {
  overhead: {
    id: "overhead",
    label: "上手强拍",
    bucket: "overhead"
  },
  drive: {
    id: "drive",
    label: "平抽快拍",
    bucket: "drive"
  },
  underhand: {
    id: "underhand",
    label: "下手处理",
    bucket: "underhand"
  },
  net: {
    id: "net",
    label: "网前轻拍",
    bucket: "net"
  },
  transition: {
    id: "underhand",
    label: "下手处理",
    bucket: "underhand"
  }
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

function buildFeatures(event) {
  var durationMs = event.durationMs || 0
  return {
    score: event.score || 0,
    peakG: event.peakG || 0,
    impactG: event.impactG || 0,
    jerk: event.jerk || 0,
    impactJerk: event.impactJerk || 0,
    impulse: event.impulse || 0,
    durationMs: durationMs,
    tempo: durationMs > 0 ? round(1000 / durationMs, 2) : 0
  }
}

function classifyByRules(features) {
  if (features.score >= 82 || features.impactG >= 1.45 || features.impactJerk >= 42) {
    return {
      action: ACTIONS.overhead,
      confidence: 0.82
    }
  }

  if (features.durationMs <= 360 && features.jerk >= 24) {
    return {
      action: ACTIONS.drive,
      confidence: 0.72
    }
  }

  if (features.score <= 35 && features.peakG <= 0.55 && features.durationMs <= 700) {
    return {
      action: ACTIONS.net,
      confidence: 0.56
    }
  }

  if (features.score >= 42 && features.durationMs <= 560) {
    return {
      action: ACTIONS.underhand,
      confidence: 0.62
    }
  }

  return {
    action: ACTIONS.underhand,
    confidence: 0.58
  }
}

function createActionClassifier(options) {
  options = options || {}
  var model = options.model || null

  function classify(event) {
    var features = buildFeatures(event)
    var result

    if (model && typeof model.predict === "function") {
      result = model.predict(features)
    } else {
      result = classifyByRules(features)
    }

    var action = result.action || ACTIONS.transition
    return {
      id: action.id,
      label: action.label,
      bucket: action.bucket,
      confidence: round(clamp(result.confidence || 0, 0, 1), 2),
      features: features
    }
  }

  return {
    classify: classify
  }
}

module.exports = createActionClassifier
