var assert = require("assert")
var createActionClassifier = require("../src/common/actionClassifier")
var createStyleTracker = require("../src/common/styleAnalyzer")

var classifier = createActionClassifier()

var overhead = classifier.classify({
  score: 91,
  peakG: 1.8,
  impactG: 1.6,
  jerk: 42,
  impactJerk: 48,
  impulse: 0.33,
  durationMs: 360
})
assert.strictEqual(overhead.id, "overhead", "explosive swing should classify as overhead")
assert.strictEqual(overhead.bucket, "overhead", "overhead should count toward overhead bucket")
assert(overhead.confidence > 0.7, "overhead placeholder should expose useful confidence")

var drive = classifier.classify({
  score: 64,
  peakG: 1.1,
  impactG: 1,
  jerk: 28,
  impactJerk: 30,
  impulse: 0.2,
  durationMs: 280
})
assert.strictEqual(drive.id, "drive", "short sharp swing should classify as drive")
assert.strictEqual(drive.bucket, "drive", "drive should count toward drive bucket")

var modelClassifier = createActionClassifier({
  model: {
    predict: function () {
      return {
        action: {
          id: "custom",
          label: "模型",
          bucket: "underhand"
        },
        confidence: 0.91
      }
    }
  }
})
var modelResult = modelClassifier.classify({ score: 50, durationMs: 400 })
assert.strictEqual(modelResult.id, "custom", "model hook should override rule classifier")
assert.strictEqual(modelResult.bucket, "underhand", "model hook should keep bucket contract")
assert.strictEqual(modelResult.confidence, 0.91, "model confidence should be preserved")

var tracker = createStyleTracker()
var profile = tracker.getProfile()
assert.strictEqual(profile.total, 0, "empty profile should start at zero")
assert.strictEqual(profile.name, "轨迹积累", "empty profile should stay neutral")

var forehandOverhead = { id: "forehand_overhead", label: "正手上手", bucket: "overhead" }
var backhandUnderhand = { id: "backhand_underhand", label: "反手下手", bucket: "underhand" }
for (var index = 0; index < 8; index++) tracker.add({ score: 70 }, forehandOverhead)
profile = tracker.add({ score: 55 }, backhandUnderhand)
assert.strictEqual(profile.total, 9, "style tracker should count recognized trajectory classes")
assert.strictEqual(profile.name, "正手主导", "four-class profile should reflect a dominant forehand structure")
assert(profile.forehandPct >= 80, "profile should expose forehand ratio")
assert.strictEqual(profile.forehandOverheadPct, 89, "profile should expose forehand-overhead ratio")
assert.strictEqual(profile.backhandUnderhandPct, 11, "profile should expose backhand-underhand ratio")

tracker.reset()
profile = tracker.add(
  { score: 48 },
  {
    id: "forehand_underhand",
    label: "正手下手",
    bucket: "underhand"
  }
)
assert.strictEqual(profile.total, 1, "reset should clear previous session")
assert.strictEqual(profile.underhandPct, 100, "reset profile should only contain new action")
assert.strictEqual(profile.forehandUnderhandPct, 100, "four-category ratio should reset with the session")

tracker.reset()
tracker.add({ score: 20 }, { id: "unknown", label: "轨迹待确认", bucket: "unknown" })
assert.strictEqual(tracker.getProfile().total, 0, "unconfirmed motions should not pollute style totals")
assert.strictEqual(tracker.getProfile().unknownCount, 1, "unconfirmed motions should remain visible to the tracker")

console.log("classifier and style tests passed")
