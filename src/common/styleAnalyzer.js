var ACTIONS = {
  forehand_overhead: { side: "forehand", height: "overhead" },
  backhand_overhead: { side: "backhand", height: "overhead" },
  forehand_underhand: { side: "forehand", height: "underhand" },
  backhand_underhand: { side: "backhand", height: "underhand" }
}

function percent(part, total) {
  if (!total) return 0
  return Math.round((part / total) * 100)
}

function emptyCounts() {
  return {
    forehand_overhead: 0,
    backhand_overhead: 0,
    forehand_underhand: 0,
    backhand_underhand: 0
  }
}

function createProfile(state) {
  var total = state.total
  var forehand = state.counts.forehand_overhead + state.counts.forehand_underhand
  var backhand = state.counts.backhand_overhead + state.counts.backhand_underhand
  var overhead = state.counts.forehand_overhead + state.counts.backhand_overhead
  var underhand = state.counts.forehand_underhand + state.counts.backhand_underhand
  var forehandPct = percent(forehand, total)
  var backhandPct = percent(backhand, total)
  var overheadPct = percent(overhead, total)
  var underhandPct = percent(underhand, total)
  var average = total ? Math.round(state.totalScore / total) : 0
  var name = "轨迹积累"
  var hint = "继续收集有效挥拍"

  if (total >= 8) {
    if (forehandPct >= 70) {
      name = "正手主导"
      hint = "正手轨迹占比高"
    } else if (backhandPct >= 50) {
      name = "反手参与高"
      hint = "反手轨迹占比较高"
    } else if (overheadPct >= 65) {
      name = "上手主导"
      hint = "上手轨迹占比高"
    } else if (underhandPct >= 65) {
      name = "下手应对"
      hint = "下手轨迹占比高"
    } else {
      name = "结构均衡"
      hint = "四类轨迹较均衡"
    }
  }

  return {
    total: total,
    average: average,
    name: name,
    hint: hint,
    forehandOverheadPct: percent(state.counts.forehand_overhead, total),
    backhandOverheadPct: percent(state.counts.backhand_overhead, total),
    forehandUnderhandPct: percent(state.counts.forehand_underhand, total),
    backhandUnderhandPct: percent(state.counts.backhand_underhand, total),
    forehandPct: forehandPct,
    backhandPct: backhandPct,
    overheadPct: overheadPct,
    underhandPct: underhandPct,
    unknownCount: state.unknown,
    profileBar: Math.max(forehandPct, backhandPct, overheadPct, underhandPct)
  }
}

function createStyleTracker() {
  var state = {
    total: 0,
    totalScore: 0,
    counts: emptyCounts(),
    unknown: 0
  }

  function reset() {
    state.total = 0
    state.totalScore = 0
    state.counts = emptyCounts()
    state.unknown = 0
  }

  function add(event, action) {
    var id = action && action.id
    if (!ACTIONS[id]) {
      state.unknown += 1
      return createProfile(state)
    }
    state.total += 1
    state.totalScore += event.score || 0
    state.counts[id] += 1
    return createProfile(state)
  }

  return {
    add: add,
    getProfile: function () { return createProfile(state) },
    reset: reset
  }
}

module.exports = createStyleTracker
