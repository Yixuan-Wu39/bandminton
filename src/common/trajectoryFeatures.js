var core = require("./trajectoryCore")

var TRACE_STEPS = 16
var TRAJECTORY_FEATURE_NAMES = [
  "peak_dir_x", "peak_dir_y", "peak_dir_z",
  "pre_dir_x", "pre_dir_y", "pre_dir_z",
  "post_dir_x", "post_dir_y", "post_dir_z",
  "full_dir_x", "full_dir_y", "full_dir_z",
  "gravity_peak_x", "gravity_peak_y", "gravity_peak_z",
  "gravity_delta_x", "gravity_delta_y", "gravity_delta_z",
  "peak_time_ratio", "xy_corr", "xz_corr", "yz_corr"
]

var axis
var index
for (axis = 0; axis < 3; axis += 1) {
  for (index = 0; index < TRACE_STEPS; index += 1) {
    TRAJECTORY_FEATURE_NAMES.push("shape_" + (axis === 0 ? "x" : axis === 1 ? "y" : "z") + "_" + index)
  }
}

function round(value, decimals) {
  return core.round(value, decimals)
}

function mean(values) {
  if (!values.length) return 0
  var sum = 0
  var i
  for (i = 0; i < values.length; i += 1) sum += values[i]
  return sum / values.length
}

function std(values) {
  if (values.length < 2) return 0
  var average = mean(values)
  var sum = 0
  var i
  for (i = 0; i < values.length; i += 1) sum += Math.pow(values[i] - average, 2)
  return Math.sqrt(sum / values.length)
}

function correlation(left, right) {
  if (left.length < 2 || left.length !== right.length) return 0
  var leftMean = mean(left)
  var rightMean = mean(right)
  var sum = 0
  var i
  for (i = 0; i < left.length; i += 1) sum += (left[i] - leftMean) * (right[i] - rightMean)
  var divisor = std(left) * std(right)
  return divisor > 0.000001 ? sum / left.length / divisor : 0
}

function closestPoint(points, time) {
  var best = points[0]
  var bestDistance = Math.abs(points[0].t - time)
  var i
  for (i = 1; i < points.length; i += 1) {
    var distance = Math.abs(points[i].t - time)
    if (distance < bestDistance) {
      best = points[i]
      bestDistance = distance
    }
  }
  return best
}

function interpolate(points, time, field) {
  if (!points.length) return 0
  if (time <= points[0].t) return points[0][field] || 0
  if (time >= points[points.length - 1].t) return points[points.length - 1][field] || 0
  var i
  for (i = 1; i < points.length; i += 1) {
    if (points[i].t >= time) {
      var left = points[i - 1]
      var right = points[i]
      var ratio = (time - left.t) / Math.max(1, right.t - left.t)
      return (left[field] || 0) + ((right[field] || 0) - (left[field] || 0)) * ratio
    }
  }
  return 0
}

function normalizedImpulse(points, peakAt, fromStart, untilEnd) {
  var x = 0
  var y = 0
  var z = 0
  var i
  for (i = 1; i < points.length; i += 1) {
    var point = points[i]
    if (point.t < fromStart || point.t > untilEnd) continue
    var previous = points[i - 1]
    var dt = Math.max(0.012, Math.min(0.12, (point.t - previous.t) / 1000))
    x += (point.dynX || 0) * dt
    y += (point.dynY || 0) * dt
    z += (point.dynZ || 0) * dt
  }
  return core.normalizeVector(x, y, z)
}

function rmsMotion(points) {
  if (!points.length) return 1
  var sum = 0
  var i
  for (i = 0; i < points.length; i += 1) {
    var value = points[i].motionG || 0
    sum += value * value
  }
  return Math.max(0.035, Math.sqrt(sum / points.length))
}

function extractCandidateFeatures(record, candidate, strokeIndex) {
  var points = candidate.window || []
  if (!points.length) return null
  var peak = closestPoint(points, candidate.peakAt)
  var start = points[0]
  var end = points[points.length - 1]
  var peakDir = core.normalizeVector(peak.dynX || 0, peak.dynY || 0, peak.dynZ || 0)
  var preDir = normalizedImpulse(points, candidate.peakAt, start.t, candidate.peakAt)
  var postDir = normalizedImpulse(points, candidate.peakAt, candidate.peakAt, end.t)
  var fullDir = normalizedImpulse(points, candidate.peakAt, start.t, end.t)
  var gravityPeak = core.normalizeVector(peak.gravityX || 0, peak.gravityY || 0, peak.gravityZ || 0)
  var gravityStart = core.normalizeVector(start.gravityX || 0, start.gravityY || 0, start.gravityZ || 0)
  var gravityEnd = core.normalizeVector(end.gravityX || 0, end.gravityY || 0, end.gravityZ || 0)
  var motionScale = rmsMotion(points)
  var xs = []
  var ys = []
  var zs = []
  var out = {
    record_id: record.id || "",
    stroke_id: (record.id || "segment") + "-P" + (strokeIndex + 1),
    stroke_index: strokeIndex + 1,
    batch_id: record.batchId || "",
    subject_id: record.subjectId || record.volunteerId || "",
    session_id: record.sessionId || "",
    hand: record.hand || "",
    label: record.label || "",
    label_name: record.labelName || "",
    subtype: record.subtype || "",
    subtype_name: record.subtypeName || "",
    intensity: record.intensity || "",
    bucket: record.bucket || "",
    candidate_at_ms: Math.round(candidate.peakAt - start.t),
    candidate_quality: round(candidate.quality || 0, 6),
    candidate_peak_g: round(candidate.peakMotionG || 0, 6),
    candidate_peak_jerk: round(candidate.peakJerkG || 0, 6),
    window_coverage: round(candidate.coverage || 0, 6),
    window_sample_count: points.length,
    expected_swing_count: Number(record.manualSwingCount || (record.segment && record.segment.swingCountHint) || 0),
    peak_dir_x: round(peakDir.x, 6),
    peak_dir_y: round(peakDir.y, 6),
    peak_dir_z: round(peakDir.z, 6),
    pre_dir_x: round(preDir.x, 6),
    pre_dir_y: round(preDir.y, 6),
    pre_dir_z: round(preDir.z, 6),
    post_dir_x: round(postDir.x, 6),
    post_dir_y: round(postDir.y, 6),
    post_dir_z: round(postDir.z, 6),
    full_dir_x: round(fullDir.x, 6),
    full_dir_y: round(fullDir.y, 6),
    full_dir_z: round(fullDir.z, 6),
    gravity_peak_x: round(gravityPeak.x, 6),
    gravity_peak_y: round(gravityPeak.y, 6),
    gravity_peak_z: round(gravityPeak.z, 6),
    gravity_delta_x: round(gravityEnd.x - gravityStart.x, 6),
    gravity_delta_y: round(gravityEnd.y - gravityStart.y, 6),
    gravity_delta_z: round(gravityEnd.z - gravityStart.z, 6),
    peak_time_ratio: round((candidate.peakAt - start.t) / Math.max(1, end.t - start.t), 6)
  }
  var i
  for (i = 0; i < points.length; i += 1) {
    xs.push((points[i].dynX || 0) / motionScale)
    ys.push((points[i].dynY || 0) / motionScale)
    zs.push((points[i].dynZ || 0) / motionScale)
  }
  out.xy_corr = round(correlation(xs, ys), 6)
  out.xz_corr = round(correlation(xs, zs), 6)
  out.yz_corr = round(correlation(ys, zs), 6)

  var fields = ["dynX", "dynY", "dynZ"]
  var names = ["x", "y", "z"]
  for (i = 0; i < TRACE_STEPS; i += 1) {
    var target = start.t + ((end.t - start.t) * i) / Math.max(1, TRACE_STEPS - 1)
    var fieldIndex
    for (fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 1) {
      out["shape_" + names[fieldIndex] + "_" + i] = round(
        interpolate(points, target, fields[fieldIndex]) / motionScale,
        6
      )
    }
  }
  return out
}

function extractStrokeFeatures(record, options) {
  if (!record || !record.samples || !record.samples.length) return []
  if (record.integrity && record.integrity.usable === false) return []
  options = options || {}
  var expectedCount = Number(
    options.expectedCount || record.manualSwingCount || (record.segment && record.segment.swingCountHint) || 0
  )
  var segmented = core.segmentSamples(record.samples, {
    scale: record.scale || 1000,
    expectedCount: expectedCount,
    beforeMs: options.beforeMs,
    afterMs: options.afterMs,
    minGapMs: options.minGapMs
  })
  var features = []
  var i
  for (i = 0; i < segmented.selected.length; i += 1) {
    var feature = extractCandidateFeatures(record, segmented.selected[i], i)
    if (feature) {
      feature.detected_swing_count = segmented.selectedCount
      feature.missing_swing_count = segmented.missingCount
      features.push(feature)
    }
  }
  return features
}

function extractLiveFeature(candidate) {
  return extractCandidateFeatures({ id: "live", hand: "right" }, candidate, 0)
}

module.exports = {
  TRACE_STEPS: TRACE_STEPS,
  TRAJECTORY_FEATURE_NAMES: TRAJECTORY_FEATURE_NAMES,
  extractCandidateFeatures: extractCandidateFeatures,
  extractStrokeFeatures: extractStrokeFeatures,
  extractLiveFeature: extractLiveFeature
}
