var LABELS = [
  {
    id: "forehand_overhead",
    name: "正手上手",
    short: "正上",
    bucket: "overhead",
    hint: "正手杀/吊/高远"
  },
  {
    id: "backhand_overhead",
    name: "反手上手",
    short: "反上",
    bucket: "overhead",
    hint: "头顶/反手上手"
  },
  {
    id: "forehand_underhand",
    name: "正手下手",
    short: "正下",
    bucket: "underhand",
    hint: "正手挑/挡/接杀"
  },
  {
    id: "backhand_underhand",
    name: "反手下手",
    short: "反下",
    bucket: "underhand",
    hint: "反手挑/挡/接杀"
  }
]

var DEFAULT_OPTIONS = {
  preMs: 320,
  maxWindowMs: 2200,
  maxSamples: 96,
  manualMaxSamples: 0,
  scale: 1000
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

function clamp(value, min, max) {
  if (value < min) return min
  if (value > max) return max
  return value
}

function round(value, decimals) {
  var factor = Math.pow(10, decimals || 0)
  return Math.round(value * factor) / factor
}

function findLabel(id) {
  var i
  for (i = 0; i < LABELS.length; i += 1) {
    if (LABELS[i].id === id) return LABELS[i]
  }
  return LABELS[0]
}

function compactSample(sample, baseTime, scale) {
  return [
    Math.max(0, Math.round(sample.t - baseTime)),
    Math.round((sample.x || 0) * scale),
    Math.round((sample.y || 0) * scale),
    Math.round((sample.z || 0) * scale)
  ]
}

function trimSamples(samples, maxSamples) {
  if (!maxSamples || maxSamples < 1) return samples
  if (samples.length <= maxSamples) return samples
  return samples.slice(samples.length - maxSamples)
}

function createCollectionRecorder(options) {
  var cfg = mergeOptions(options)
  var buffer = []
  var recordSeq = 0

  function reset() {
    buffer = []
  }

  function pushSample(sample) {
    var now = sample.t || Date.now()
    buffer.push({
      t: now,
      x: sample.x || 0,
      y: sample.y || 0,
      z: sample.z || 0
    })

    while (buffer.length && now - buffer[0].t > cfg.maxWindowMs) {
      buffer.shift()
    }
    if (buffer.length > cfg.maxSamples * 2) {
      buffer = buffer.slice(buffer.length - cfg.maxSamples * 2)
    }
  }

  function createRecord(event, labelId, meta) {
    var label = findLabel(labelId)
    var endTime = buffer.length ? buffer[buffer.length - 1].t : Date.now()
    var durationMs = event.durationMs || 0
    var startTime = endTime - durationMs - cfg.preMs
    var selected = []
    var i

    for (i = 0; i < buffer.length; i += 1) {
      if (buffer[i].t >= startTime && buffer[i].t <= endTime) {
        selected.push(buffer[i])
      }
    }
    selected = trimSamples(selected, cfg.maxSamples)

    var baseTime = selected.length ? selected[0].t : endTime
    var samples = []
    for (i = 0; i < selected.length; i += 1) {
      samples.push(compactSample(selected[i], baseTime, cfg.scale))
    }

    recordSeq += 1
    meta = meta || {}

    var record = {
      v: 1,
      id: (meta.batchId || "B0") + "-" + recordSeq,
      batchId: meta.batchId || "B0",
      ts: endTime,
      hand: meta.hand || "right",
      handName: meta.handName || "右手",
      label: label.id,
      labelName: label.name,
      bucket: label.bucket,
      event: {
        score: event.score || 0,
        grade: event.grade || "",
        peakG: event.peakG || 0,
        jerk: event.jerk || 0,
        impactG: event.impactG || 0,
        impactJerk: event.impactJerk || 0,
        impulse: event.impulse || 0,
        durationMs: durationMs,
        impactOffsetMs: event.impactOffsetMs || 0,
        splitReason: event.splitReason || ""
      },
      sampleRateHint: meta.sampleRateHint || "game",
      scale: cfg.scale,
      axes: "dt_ms,x,y,z",
      sampleCount: samples.length,
      samples: samples
    }

    if (meta.heartRate || meta.heartRateSource || meta.heartRateStatus) {
      record.physio = {
        heartRate: meta.heartRate || 0,
        heartRateSource: meta.heartRateSource || "",
        heartRateStatus: meta.heartRateStatus || ""
      }
    }

    if (meta.physioSummary) {
      record.physio = record.physio || {}
      record.physio.session = meta.physioSummary
    }

    return record
  }

  function createRecordFromSamples(event, labelId, meta, rawSamples) {
    var label = findLabel(labelId)
    var selected = trimSamples(rawSamples || [], cfg.manualMaxSamples)
    var endTime = selected.length ? selected[selected.length - 1].t : Date.now()
    var baseTime = selected.length ? selected[0].t : endTime
    var samples = []
    var i

    for (i = 0; i < selected.length; i += 1) {
      samples.push(compactSample(selected[i], baseTime, cfg.scale))
    }

    recordSeq += 1
    meta = meta || {}

    var record = {
      v: 1,
      id: (meta.batchId || "B0") + "-" + recordSeq,
      batchId: meta.batchId || "B0",
      ts: endTime,
      hand: meta.hand || "right",
      handName: meta.handName || "右手",
      label: label.id,
      labelName: label.name,
      bucket: label.bucket,
      event: {
        score: event.score || 0,
        grade: event.grade || "",
        peakG: event.peakG || 0,
        jerk: event.jerk || 0,
        impactG: event.impactG || 0,
        impactJerk: event.impactJerk || 0,
        impulse: event.impulse || 0,
        durationMs: event.durationMs || 0,
        impactOffsetMs: event.impactOffsetMs || 0,
        splitReason: event.splitReason || "manual_segment"
      },
      sampleRateHint: meta.sampleRateHint || "game",
      captureMode: "manual_segment",
      segment: {
        splitPolicy: "none",
        swingCountHint: meta.swingCountHint || 0,
        note: meta.segmentNote || ""
      },
      scale: cfg.scale,
      axes: "dt_ms,x,y,z",
      sampleCount: samples.length,
      samples: samples
    }

    if (meta.heartRate || meta.heartRateSource || meta.heartRateStatus) {
      record.physio = {
        heartRate: meta.heartRate || 0,
        heartRateSource: meta.heartRateSource || "",
        heartRateStatus: meta.heartRateStatus || ""
      }
    }

    if (meta.physioSummary) {
      record.physio = record.physio || {}
      record.physio.session = meta.physioSummary
    }

    return record
  }

  function getLiveSize() {
    return clamp(buffer.length, 0, cfg.maxSamples)
  }

  return {
    labels: LABELS,
    reset: reset,
    pushSample: pushSample,
    createRecord: createRecord,
    createRecordFromSamples: createRecordFromSamples,
    getLiveSize: getLiveSize,
    findLabel: findLabel,
    round: round
  }
}

module.exports = createCollectionRecorder
module.exports.LABELS = LABELS
