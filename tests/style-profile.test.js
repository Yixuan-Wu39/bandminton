var assert = require("assert")
var createStyleProfileTracker = require("../src/common/styleProfile").createStyleProfileTracker

function action(id, confidence) {
  return {
    id: id,
    confidence: typeof confidence === "number" ? confidence : 0.9
  }
}

function add(tracker, timestamp, id, score) {
  tracker.add({ timestampMs: timestamp, score: score }, action(id))
}

function finish(tracker) {
  return tracker.finalize(999999)
}

function testZeroAndSmallSample() {
  var tracker = createStyleProfileTracker()
  var empty = finish(tracker)

  assert.strictEqual(empty.validSwingCount, 0)
  assert.strictEqual(empty.primaryStyle, null)
  assert.deepStrictEqual(empty.shares, {
    controlAttackPct: 33,
    powerAttackPct: 33,
    counterAttackPct: 34
  })

  tracker.reset()
  add(tracker, 1000, "forehand_overhead", 90)
  var one = finish(tracker)
  assert.ok(one.primaryStyle)
  assert.strictEqual(one.confidenceLevel, "很低")
  assert.strictEqual(one.usedPersonalBaseline, false)
}

function testPowerAttack() {
  var tracker = createStyleProfileTracker()
  var time = 1000
  var i = 0

  for (i = 0; i < 12; i += 1) {
    add(tracker, time, "forehand_overhead", 90)
    time += 650
  }

  var profile = finish(tracker)
  assert.strictEqual(profile.primaryStyle, "power_attack")
  assert.ok(profile.rawScores.powerAttack > profile.rawScores.controlAttack)
  assert.ok(profile.rawScores.powerAttack > profile.rawScores.counterAttack)
  assert.ok(profile.shares.powerAttackPct > 50)
}

function testCounterAttack() {
  var tracker = createStyleProfileTracker()
  var time = 1000
  var i = 0

  for (i = 0; i < 5; i += 1) {
    add(tracker, time, "backhand_underhand", 60)
    time += 900
    add(tracker, time, "forehand_underhand", 61)
    time += 900
    add(tracker, time, "forehand_overhead", 89)
    time += 1300
  }

  var profile = finish(tracker)
  assert.strictEqual(profile.primaryStyle, "counter_attack")
  assert.ok(profile.rawScores.counterAttack > profile.rawScores.powerAttack)
  assert.ok(profile.rawScores.counterAttack > profile.rawScores.controlAttack)
}

function testControlAttack() {
  var tracker = createStyleProfileTracker()
  var time = 1000
  var i = 0

  for (i = 0; i < 6; i += 1) {
    add(tracker, time, "forehand_underhand", 61)
    time += 1500
    add(tracker, time, "backhand_overhead", 64)
    time += 1500
    add(tracker, time, "forehand_overhead", 88)
    time += 3500
  }

  var profile = finish(tracker)
  assert.strictEqual(profile.primaryStyle, "control_attack")
  assert.ok(profile.rawScores.controlAttack > profile.rawScores.powerAttack)
  assert.ok(profile.rawScores.controlAttack > profile.rawScores.counterAttack)
}

function testPauseBoundaryAndBaseline() {
  var tracker = createStyleProfileTracker()
  add(tracker, 1000, "backhand_underhand", 60)
  tracker.startNewRally()
  add(tracker, 1200, "forehand_overhead", 90)
  var paused = finish(tracker)

  assert.strictEqual(paused.rawScores.counterAttack < 30, true)
  assert.ok(paused.baselineUpdate.total >= 2)

  var baselineBins = []
  var i = 0
  for (i = 0; i < 20; i += 1) {
    baselineBins.push(5)
  }
  var baselineTracker = createStyleProfileTracker({ baseline: { bins: baselineBins } })
  add(baselineTracker, 3000, "forehand_overhead", 90)
  assert.strictEqual(finish(baselineTracker).usedPersonalBaseline, true)
}

testZeroAndSmallSample()
testPowerAttack()
testCounterAttack()
testControlAttack()
testPauseBoundaryAndBaseline()

console.log("style profile tests passed")
