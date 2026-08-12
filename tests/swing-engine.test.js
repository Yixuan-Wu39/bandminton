var assert = require("assert")
var createSwingEngine = require("../src/common/swingEngine")

function feed(engine, samples) {
  var events = []
  for (var i = 0; i < samples.length; i++) {
    var result = engine.push(samples[i])
    if (result.event) events.push(result.event)
  }
  return events
}

function rest(start, count, z) {
  var samples = []
  for (var i = 0; i < count; i++) {
    samples.push({t: start + i * 20, x: 0.01, y: -0.01, z: z || 1})
  }
  return samples
}

function swing(start, values) {
  var samples = []
  for (var i = 0; i < values.length; i++) {
    samples.push({t: start + i * 20, x: 0.02, y: 0.01, z: values[i]})
  }
  return samples
}

function concat() {
  var out = []
  for (var i = 0; i < arguments.length; i++) {
    out = out.concat(arguments[i])
  }
  return out
}

var engine = createSwingEngine()
var quietEvents = feed(engine, rest(0, 80, 1))
assert.strictEqual(quietEvents.length, 0, "quiet samples must not create swings")

engine.reset()
var strong = concat(
  rest(0, 20, 1),
  swing(400, [1.05, 1.2, 1.7, 2.5, 3.2, 2.7, 1.9, 1.35, 1.1, 1.02]),
  rest(620, 22, 1)
)
var strongEvents = feed(engine, strong)
assert.strictEqual(strongEvents.length, 1, "strong burst should create one swing")
assert(strongEvents[0].score >= 55, "strong swing should produce useful score")
assert(strongEvents[0].peakG > 0.8, "strong swing should keep peak dynamic g")
assert(strongEvents[0].impactOffsetMs >= 20, "strong swing should report an impact offset")
assert(strongEvents[0].impactG > 0.8, "strong swing should report impact dynamic g")

engine.reset()
var doubleSwing = concat(
  rest(0, 15, 1),
  swing(300, [1.1, 1.8, 2.8, 3.1, 2.0, 1.2, 1.02]),
  rest(460, 26, 1),
  swing(1000, [1.08, 1.7, 2.6, 3.3, 2.1, 1.2, 1.02]),
  rest(1160, 26, 1)
)
var doubleEvents = feed(engine, doubleSwing)
assert.strictEqual(doubleEvents.length, 2, "separated bursts should create two swings")

engine.reset()
var closeDoubleSwing = concat(
  rest(0, 16, 1),
  swing(320, [1.08, 1.7, 2.7, 3.4, 2.2, 1.2, 1.04]),
  rest(460, 8, 1),
  swing(620, [1.06, 1.6, 2.5, 3.2, 2.0, 1.18, 1.03]),
  rest(760, 20, 1)
)
var closeDoubleEvents = feed(engine, closeDoubleSwing)
assert.strictEqual(closeDoubleEvents.length, 2, "close strokes with a lull should not be merged")
assert(closeDoubleEvents[1].impactOffsetMs >= 0, "second close stroke should expose impact timing")
assert(closeDoubleEvents[1].impactG > 0.8, "second close stroke should keep its own impact peak")

console.log("swing engine tests passed")
