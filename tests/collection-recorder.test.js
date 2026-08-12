var assert = require("assert")
var createCollectionRecorder = require("../src/common/collectionRecorder")

var recorder = createCollectionRecorder({
  preMs: 100,
  maxWindowMs: 1000,
  maxSamples: 12,
  scale: 100
})

assert.strictEqual(recorder.labels.length, 4, "collector should expose only four structural labels")
assert.deepStrictEqual(
  recorder.labels.map(function (label) {
    return label.id
  }),
  ["forehand_overhead", "backhand_overhead", "forehand_underhand", "backhand_underhand"],
  "collector labels should stay in four-class air-swing order"
)

for (var i = 0; i < 20; i += 1) {
  recorder.pushSample({
    t: 1000 + i * 40,
    x: i * 0.1,
    y: i * 0.2,
    z: 9.8 + i * 0.01
  })
}

var record = recorder.createRecord(
  {
    score: 77,
    grade: "发力",
    peakG: 1.6,
    jerk: 34,
    impactG: 1.4,
    impactJerk: 38,
    impulse: 0.31,
    durationMs: 360,
    impactOffsetMs: 120,
    splitReason: "quiet"
  },
  "forehand_overhead",
  {
    batchId: "BTEST",
    hand: "right",
    handName: "右手"
  }
)

assert.strictEqual(record.v, 1, "collector records should expose schema version")
assert.strictEqual(record.batchId, "BTEST", "collector should preserve batch id")
assert.strictEqual(record.hand, "right", "collector should preserve handedness")
assert.strictEqual(record.handName, "右手", "collector should include readable hand label")
assert.strictEqual(record.label, "forehand_overhead", "collector should save selected label")
assert.strictEqual(record.labelName, "正手上手", "collector should include readable label")
assert.strictEqual(record.bucket, "overhead", "collector should save structure bucket")
assert(record.sampleCount <= 12, "collector should cap sample count")
assert(record.sampleCount > 0, "collector should include compact samples")
assert.strictEqual(record.samples[0].length, 4, "sample format should be dt,x,y,z")
assert(record.samples[0][0] >= 0, "sample dt should be relative and non-negative")
assert.strictEqual(record.event.score, 77, "collector should keep event features")

var recordWithHeart = recorder.createRecord({ durationMs: 240 }, "forehand_overhead", {
  batchId: "BTEST",
  heartRate: 156,
  heartRateSource: "subscribeHeartRate",
  heartRateStatus: "ok",
  physioSummary: {
    avgHeartRate: 150,
    maxHeartRate: 170,
    calorieKcal: 12.3,
    calorieSource: "estimate"
  }
})
assert.strictEqual(recordWithHeart.physio.heartRate, 156, "collector should save optional heart rate")
assert.strictEqual(recordWithHeart.physio.heartRateStatus, "ok", "collector should save heart rate status")
assert.strictEqual(recordWithHeart.physio.session.calorieKcal, 12.3, "collector should save physio summary")

var fallback = recorder.createRecord({ durationMs: 200 }, "unknown", {
  batchId: "BTEST"
})
assert.strictEqual(fallback.label, "forehand_overhead", "unknown labels should fall back safely")

var backhandOverhead = recorder.createRecord({ durationMs: 240 }, "backhand_overhead", {
  batchId: "BTEST"
})
assert.strictEqual(backhandOverhead.labelName, "反手上手", "collector should split overhead handed side")
assert.strictEqual(backhandOverhead.bucket, "overhead", "overhead strokes should keep structure bucket")

var forehandUnderhand = recorder.createRecord({ durationMs: 240 }, "forehand_underhand", {
  batchId: "BTEST"
})
assert.strictEqual(forehandUnderhand.labelName, "正手下手", "collector should split underhand handed side")
assert.strictEqual(forehandUnderhand.bucket, "underhand", "underhand strokes should keep structure bucket")

var backhandUnderhand = recorder.createRecord({ durationMs: 240 }, "backhand_underhand", {
  batchId: "BTEST"
})
assert.strictEqual(backhandUnderhand.labelName, "反手下手", "collector should split underhand handed side")
assert.strictEqual(backhandUnderhand.bucket, "underhand", "underhand strokes should keep structure bucket")

var manualSamples = []
for (var j = 0; j < 30; j += 1) {
  manualSamples.push({
    t: 5000 + j * 30,
    x: j * 0.02,
    y: 0.1,
    z: 9.8
  })
}
var manual = recorder.createRecordFromSamples(
  {
    score: 12,
    grade: "标注",
    peakG: 0.2,
    durationMs: 870,
    splitReason: "manual_segment"
  },
  "forehand_overhead",
  {
    batchId: "BTEST",
    hand: "right"
  },
  manualSamples
)
assert.strictEqual(manual.captureMode, "manual_segment", "manual segment records should be marked")
assert.strictEqual(manual.segment.splitPolicy, "none", "manual segments should not be split automatically")
assert.strictEqual(manual.label, "forehand_overhead", "manual segment should keep selected label")
assert.strictEqual(manual.sampleCount, 30, "manual segment should keep the explicit sample window")
assert.strictEqual(manual.samples[0][0], 0, "manual segment dt should start at zero")

var longManualSamples = []
for (var k = 0; k < 420; k += 1) {
  longManualSamples.push({
    t: 9000 + k * 30,
    x: k * 0.01,
    y: 0.1,
    z: 9.8
  })
}
var longManual = recorder.createRecordFromSamples({ durationMs: 12600 }, "forehand_overhead", { batchId: "BTEST" }, longManualSamples)
assert.strictEqual(longManual.sampleCount, 420, "manual segment should not impose a hidden short window")

console.log("collection recorder tests passed")
