var SUBSCRIBE_METHODS = [
  "subscribeCalorie",
  "subscribeCalories",
  "subscribeSportCalorie",
  "subscribeEnergy",
  "subscribeWorkoutCalorie"
]

var UNSUBSCRIBE_METHODS = [
  "unsubscribeCalorie",
  "unsubscribeCalories",
  "unsubscribeSportCalorie",
  "unsubscribeEnergy",
  "unsubscribeWorkoutCalorie"
]

var GETTER_METHODS = [
  "getCalorie",
  "getCalories",
  "getSportCalorie",
  "getActiveCalories",
  "getEnergy",
  "getWorkoutCalorie"
]

function readKcal(ret) {
  if (typeof ret === "number") return ret
  if (!ret) return 0

  var keys = [
    "calorie",
    "calories",
    "calorieKcal",
    "kcal",
    "activeCalories",
    "energy",
    "value"
  ]
  var i
  for (i = 0; i < keys.length; i += 1) {
    if (typeof ret[keys[i]] === "number") return ret[keys[i]]
  }
  return 0
}

function normalizeKcal(value) {
  var kcal = Number(value || 0)

  // Some runtimes expose calories as cal instead of kcal.
  if (kcal > 3000 && kcal <= 3000000) kcal = kcal / 1000
  if (kcal <= 0 || kcal > 3000) return 0
  return Math.round(kcal * 10) / 10
}

function findMethod(target, names) {
  var i
  for (i = 0; i < names.length; i += 1) {
    if (target && typeof target[names[i]] === "function") {
      return names[i]
    }
  }
  return ""
}

function createCalorieProbe(sensor) {
  var latest = 0
  var source = ""
  var running = false
  var timer = null

  function getLatest() {
    return {
      kcal: latest,
      source: source
    }
  }

  function stop() {
    var method = findMethod(sensor, UNSUBSCRIBE_METHODS)
    running = false
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    if (!method) return
    try {
      sensor[method]()
    } catch (err) {
      console.log("calorie unsubscribe failed", err)
    }
  }

  function emitValue(ret, onValue) {
    var kcal = normalizeKcal(readKcal(ret))
    if (!running || kcal <= 0) return false
    latest = kcal
    if (onValue) onValue(kcal, source)
    return true
  }

  function pollGetter(method, onValue, onStatus) {
    try {
      var ret = sensor[method]()
      emitValue(ret, onValue)
    } catch (err) {
      try {
        sensor[method]({
          success: function (ret) {
            emitValue(ret, onValue)
          },
          callback: function (ret) {
            emitValue(ret, onValue)
          },
          fail: function (msg, code) {
            if (onStatus) onStatus("failed", String(code || msg || "failed"))
          }
        })
      } catch (inner) {
        running = false
        if (onStatus) onStatus("failed", "read failed")
        console.log("calorie getter failed", inner)
      }
    }
  }

  function start(onValue, onStatus) {
    var method = findMethod(sensor, SUBSCRIBE_METHODS)
    var getterMethod = ""
    if (!method) {
      getterMethod = findMethod(sensor, GETTER_METHODS)
      if (!getterMethod) {
        if (onStatus) onStatus("unsupported", "JS not exposed")
        return false
      }

      source = getterMethod
      running = true
      pollGetter(getterMethod, onValue, onStatus)
      timer = setInterval(function () {
        pollGetter(getterMethod, onValue, onStatus)
      }, 1000)
      if (onStatus) onStatus("probing", getterMethod)
      return true
    }

    source = method
    running = true
    try {
      sensor[method]({
        callback: function (ret) {
          emitValue(ret, onValue)
        },
        fail: function (msg, code) {
          running = false
          if (onStatus) onStatus("failed", String(code || msg || "failed"))
          console.log("calorie subscribe failed", msg, code)
        }
      })
      if (onStatus) onStatus("probing", method)
      return true
    } catch (err) {
      running = false
      if (onStatus) onStatus("failed", "call failed")
      console.log("calorie probe failed", err)
      return false
    }
  }

  return {
    start: start,
    stop: stop,
    getLatest: getLatest,
    normalizeKcal: normalizeKcal,
    readKcal: readKcal
  }
}

module.exports = createCalorieProbe
