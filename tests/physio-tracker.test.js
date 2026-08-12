var assert = require("assert")
var createPhysioTracker = require("../src/common/physioTracker")

var tracker = createPhysioTracker({
  weightKg: 60,
  maxHr: 200
})

tracker.reset(1000)
tracker.pushHeartRate(100, 1000)
tracker.pushHeartRate(130, 2000)
tracker.pushHeartRate(150, 3000)

var summary = tracker.summarize(4000)
assert.strictEqual(summary.samples, 3, "physio tracker should count heart rate samples")
assert.strictEqual(summary.minHeartRate, 100, "physio tracker should keep min heart rate")
assert.strictEqual(summary.maxHeartRate, 150, "physio tracker should keep max heart rate")
assert(summary.avgHeartRate >= 120, "physio tracker should compute average heart rate")
assert(summary.zones.length >= 5, "physio tracker should expose heart rate zone distribution")
assert(summary.calorieKcal > 0, "physio tracker should estimate calorie")
assert.strictEqual(summary.calorieSource, "estimate", "estimated calorie should be labeled")

tracker.setOfficialCalorie(42.4, "officialSport")
summary = tracker.summarize(5000)
assert.strictEqual(summary.calorieKcal, 42.4, "official calorie should override estimate")
assert.strictEqual(summary.calorieSource, "officialSport", "official calorie source should be preserved")
assert.strictEqual(summary.estimate, false, "official calorie should not be marked as estimate")

console.log("physio tracker tests passed")
