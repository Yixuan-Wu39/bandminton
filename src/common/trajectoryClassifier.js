var LABELS = {
  forehand_overhead: { id: "forehand_overhead", label: "正手上手", bucket: "overhead" },
  backhand_overhead: { id: "backhand_overhead", label: "反手上手", bucket: "overhead" },
  forehand_underhand: { id: "forehand_underhand", label: "正手下手", bucket: "underhand" },
  backhand_underhand: { id: "backhand_underhand", label: "反手下手", bucket: "underhand" },
  unknown: { id: "unknown", label: "轨迹待确认", bucket: "unknown" }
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

function toNumber(value) {
  var number = Number(value)
  return isFinite(number) ? number : 0
}

function distance(left, right) {
  var sum = 0
  var i
  for (i = 0; i < left.length; i += 1) {
    var diff = left[i] - right[i]
    sum += diff * diff
  }
  return Math.sqrt(sum)
}

function normalizedVector(feature, model) {
  var names = model.featureNames || []
  var normalization = model.normalization || []
  var out = []
  var i
  for (i = 0; i < names.length; i += 1) {
    var item = normalization[i] || {}
    var std = Math.abs(toNumber(item.std)) > 0.000001 ? toNumber(item.std) : 1
    out.push((toNumber(feature[names[i]]) - toNumber(item.mean)) / std)
  }
  return out
}

function predictCentroid(feature, model, allowReject) {
  if (!model || !model.classes || !model.classes.length) return null
  var vector = normalizedVector(feature, model)
  var ranked = []
  var i
  for (i = 0; i < model.classes.length; i += 1) {
    var item = model.classes[i]
    ranked.push({
      label: item.label,
      labelName: item.labelName || item.label,
      bucket: item.bucket || "",
      spread: toNumber(item.spread),
      distance: distance(vector, item.centroid || [])
    })
  }
  ranked.sort(function (a, b) { return a.distance - b.distance })
  var scores = []
  var total = 0
  for (i = 0; i < ranked.length; i += 1) {
    var score = Math.exp(-ranked[i].distance)
    scores.push(score)
    total += score
  }
  var best = ranked[0]
  var confidence = total ? scores[0] / total : 0
  var margin = ranked.length > 1 ? ranked[1].distance - best.distance : 1
  var rejection = model.rejection || {}
  var spreadMultiplier = toNumber(rejection.spreadMultiplier || 0)
  var maxDistance = toNumber(rejection.maxDistance || 0)
  var minMargin = toNumber(rejection.minMargin || 0)
  var rejected = false
  if (allowReject && spreadMultiplier > 0 && best.spread > 0 && best.distance > best.spread * spreadMultiplier) {
    rejected = true
  }
  if (allowReject && maxDistance > 0 && best.distance > maxDistance) rejected = true
  if (allowReject && minMargin > 0 && margin < minMargin) rejected = true
  return {
    label: best.label,
    labelName: best.labelName,
    bucket: best.bucket,
    confidence: confidence,
    distance: best.distance,
    margin: margin,
    rejected: rejected,
    ranked: ranked
  }
}

function classifyFeature(feature, model) {
  if (!model) {
    return {
      id: "unknown",
      label: LABELS.unknown.label,
      bucket: "unknown",
      confidence: 0,
      status: "model_missing"
    }
  }
  var result = null
  if (model.selection !== "flat" && model.hierarchy && model.hierarchy.height && model.hierarchy.side) {
    var height = predictCentroid(feature, model.hierarchy.height, true)
    if (height && !height.rejected) {
      var sideModel = model.hierarchy.side[height.label]
      var side = predictCentroid(feature, sideModel, true)
      if (side && !side.rejected) {
        var combined = side.label + "_" + height.label
        var labelInfo = LABELS[combined] || LABELS.unknown
        result = {
          id: labelInfo.id,
          label: labelInfo.label,
          bucket: labelInfo.bucket,
          confidence: Math.min(height.confidence, side.confidence),
          status: "hierarchy",
          height: height,
          side: side
        }
      }
    }
  }
  if (!result && model.flat) {
    var flat = predictCentroid(feature, model.flat, true)
    if (flat && !flat.rejected) {
      var flatLabel = LABELS[flat.label] || LABELS.unknown
      result = {
        id: flatLabel.id,
        label: flatLabel.label,
        bucket: flatLabel.bucket,
        confidence: flat.confidence,
        status: "flat",
        flat: flat
      }
    }
  }
  if (!result) {
    result = {
      id: "unknown",
      label: LABELS.unknown.label,
      bucket: "unknown",
      confidence: 0,
      status: "rejected"
    }
  }
  result.confidence = round(clamp(result.confidence || 0, 0, 1), 2)
  return result
}

function createTrajectoryClassifier(model) {
  return {
    classify: function (feature) {
      return classifyFeature(feature || {}, model)
    }
  }
}

module.exports = {
  LABELS: LABELS,
  createTrajectoryClassifier: createTrajectoryClassifier,
  classifyFeature: classifyFeature,
  predictCentroid: predictCentroid
}
