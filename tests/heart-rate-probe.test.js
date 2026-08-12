var assert = require("assert")
var createHeartRateProbe = require("../src/common/heartRateProbe")

var status = ""
var seen = 0
var unsubscribed = false
var sensor = {
  subscribeHeartRate: function (options) {
    options.callback({heartRate: 88})
    options.callback({heartRate: 23040})
  },
  unsubscribeHeartRate: function () {
    unsubscribed = true
  }
}

var probe = createHeartRateProbe(sensor)
var started = probe.start(
  function (bpm) {
    seen = bpm
  },
  function (value) {
    status = value
  }
)

assert.strictEqual(started, true, "probe should start when JS heart rate API exists")
assert.strictEqual(status, "probing", "probe should report probing state")
assert.strictEqual(seen, 90, "probe should normalize encoded bpm values")
assert.strictEqual(probe.getLatest().bpm, 90, "probe should expose latest bpm")
probe.stop()
assert.strictEqual(unsubscribed, true, "probe should stop native subscription")

var unsupported = createHeartRateProbe({})
var unsupportedStatus = ""
assert.strictEqual(
  unsupported.start(null, function (value) {
    unsupportedStatus = value
  }),
  false,
  "probe should return false when no JS heart rate API exists"
)
assert.strictEqual(unsupportedStatus, "unsupported", "probe should report unsupported API")

console.log("heart rate probe tests passed")
