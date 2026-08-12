var core = require("./trajectoryCore")
var features = require("./trajectoryFeatures")
var classifierModule = require("./trajectoryClassifier")

function createTrajectoryRecognizer(options) {
  options = options || {}
  var segmenter = core.createLiveSegmenter(options.detector)
  var classifier = classifierModule.createTrajectoryClassifier(options.model || null)

  function reset() {
    segmenter.reset()
  }

  function push(sample) {
    var result = segmenter.push(sample)
    if (result.event && result.event.candidate) {
      var feature = features.extractLiveFeature(result.event.candidate)
      result.event.trajectoryFeature = feature
      result.event.classification = classifier.classify(feature)
    }
    return result
  }

  return {
    push: push,
    reset: reset
  }
}

module.exports = createTrajectoryRecognizer
