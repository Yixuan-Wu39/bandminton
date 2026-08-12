var assert = require("assert")
var createCalorieProbe = require("../src/common/calorieProbe")

var getterProbe = createCalorieProbe({
  getCalorie: function () {
    return {
      kcal: 12.34
    }
  }
})
var getterValue = 0
assert.strictEqual(
  getterProbe.start(function (kcal) {
    getterValue = kcal
  }),
  true,
  "calorie getter should be detected"
)
getterProbe.stop()
assert.strictEqual(getterValue, 12.3, "calorie getter should normalize kcal")

var unsubscribed = false
var subscribeProbe = createCalorieProbe({
  subscribeCalorie: function (options) {
    options.callback({
      calories: 709000
    })
  },
  unsubscribeCalorie: function () {
    unsubscribed = true
  }
})
var subscribeValue = 0
assert.strictEqual(
  subscribeProbe.start(function (kcal) {
    subscribeValue = kcal
  }),
  true,
  "calorie subscription should be detected"
)
subscribeProbe.stop()
assert.strictEqual(subscribeValue, 709, "calorie subscription should convert cal to kcal")
assert.strictEqual(unsubscribed, true, "calorie probe should unsubscribe")

var unsupportedStatus = ""
var unsupportedProbe = createCalorieProbe({})
assert.strictEqual(
  unsupportedProbe.start(null, function (status) {
    unsupportedStatus = status
  }),
  false,
  "unsupported calorie probe should return false"
)
assert.strictEqual(unsupportedStatus, "unsupported", "unsupported status should be reported")

console.log("calorie probe tests passed")
