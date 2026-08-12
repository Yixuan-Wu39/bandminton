var SUBSCRIBE_METHODS = [
  "subscribeHeartRate",
  "subscribeHeartRateSensor",
  "subscribeHrate",
  "subscribeHR"
]

var UNSUBSCRIBE_METHODS = [
  "unsubscribeHeartRate",
  "unsubscribeHeartRateSensor",
  "unsubscribeHrate",
  "unsubscribeHR"
]

var GETTER_METHODS = [
  "getHeartRate",
  "readHeartRate",
  "getHeartRateSensor",
  "getHrate",
  "getHR"
]

function readBpm(ret) {
  if (typeof ret === "number") return ret
  if (!ret) return 0

  var keys = ["heartRate", "heart_rate", "hr", "bpm", "rate", "value"]
  var i
  for (i = 0; i < keys.length; i += 1) {
    if (typeof ret[keys[i]] === "number") return ret[keys[i]]
  }
  return 0
}

function normalizeBpm(value) {
  var bpm = Math.round(value || 0)
  if (bpm > 300 && bpm % 256 === 0) {
    bpm = Math.round(bpm / 256)
  }
  if (bpm < 25 || bpm > 240) return 0
  return bpm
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

function createHeartRateProbe(sensor) {
  var latest = 0
  var source = ""
  var running = false
  var timer = null

  function getLatest() {
    return {
      bpm: latest,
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
      console.log("heart rate unsubscribe failed", err)
    }
  }

  function emitValue(ret, onValue) {
    var bpm = normalizeBpm(readBpm(ret))
    if (!running || bpm <= 0) return false
    latest = bpm
    if (onValue) onValue(bpm, source)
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
            if (onStatus) onStatus("failed", String(code || msg || "失败"))
          }
        })
      } catch (inner) {
        running = false
        if (onStatus) onStatus("failed", "读取失败")
        console.log("heart rate getter failed", inner)
      }
    }
  }

  function start(onValue, onStatus) {
    var method = findMethod(sensor, SUBSCRIBE_METHODS)
    var getterMethod = ""
    if (!method) {
      getterMethod = findMethod(sensor, GETTER_METHODS)
      if (!getterMethod) {
        if (onStatus) onStatus("unsupported", "JS未开放")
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
          if (onStatus) onStatus("failed", String(code || msg || "失败"))
          console.log("heart rate subscribe failed", msg, code)
        }
      })
      if (onStatus) onStatus("probing", method)
      return true
    } catch (err) {
      running = false
      if (onStatus) onStatus("failed", "调用失败")
      console.log("heart rate probe failed", err)
      return false
    }
  }

  return {
    start: start,
    stop: stop,
    getLatest: getLatest,
    normalizeBpm: normalizeBpm,
    readBpm: readBpm
  }
}

module.exports = createHeartRateProbe
