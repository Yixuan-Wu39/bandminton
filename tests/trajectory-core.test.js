const assert = require('assert');
const core = require('../src/common/trajectoryCore');
const features = require('../src/common/trajectoryFeatures');

function makeStroke(profile, amplitude) {
  const samples = [];
  for (let index = 0; index < 140; index += 1) {
    const t = index * 20;
    let phase = 0;
    if (index >= 42 && index <= 66) phase = Math.sin(((index - 42) / 24) * Math.PI) * amplitude;
    const reversal = index >= 55 && index <= 74 ? Math.sin(((index - 55) / 19) * Math.PI) * amplitude * 0.35 : 0;
    samples.push([
      t,
      Math.round((phase * profile.x + reversal * profile.rx) * 1000),
      Math.round((phase * profile.y + reversal * profile.ry) * 1000),
      Math.round((9.80665 + phase * profile.z + reversal * profile.rz) * 1000),
    ]);
  }
  return samples;
}

const profile = { x: 1, y: 0.3, z: 0.55, rx: -0.4, ry: 0.7, rz: -0.2 };
const weak = makeStroke(profile, 1.6);
const strong = makeStroke(profile, 4.8);
const weakSegment = core.segmentSamples(weak, { scale: 1000, expectedCount: 1 });
const strongSegment = core.segmentSamples(strong, { scale: 1000, expectedCount: 1 });

assert.strictEqual(weakSegment.selectedCount, 1, 'manual count should select one full weak-stroke window');
assert.strictEqual(strongSegment.selectedCount, 1, 'manual count should select one full strong-stroke window');
assert(weakSegment.selected[0].coverage >= 0.82, 'selected weak stroke should preserve the surrounding trajectory');

const weakScore = core.summarizeWindow(weakSegment.selected[0]).score;
const strongScore = core.summarizeWindow(strongSegment.selected[0]).score;
assert(strongScore > weakScore, 'swing index should still reward a stronger motion');
assert(strongScore < 99, 'strong synthetic motions should not hard-clip at 99');

const weakFeature = features.extractStrokeFeatures({ id: 'weak', label: 'forehand_overhead', scale: 1000, manualSwingCount: 1, samples: weak })[0];
const strongFeature = features.extractStrokeFeatures({ id: 'strong', label: 'forehand_overhead', scale: 1000, manualSwingCount: 1, samples: strong })[0];

assert(weakFeature && strongFeature, 'trajectory extractor should emit features for both amplitudes');
assert(Math.abs(weakFeature.peak_dir_x - strongFeature.peak_dir_x) < 0.03, 'peak direction should be amplitude independent');
assert(Math.abs(weakFeature.shape_x_8 - strongFeature.shape_x_8) < 0.08, 'normalized trace should not encode swing strength');
assert(!features.TRAJECTORY_FEATURE_NAMES.includes('candidate_peak_g'), 'classifier inputs must exclude acceleration magnitude');
assert(!features.TRAJECTORY_FEATURE_NAMES.includes('candidate_peak_jerk'), 'classifier inputs must exclude jerk magnitude');

const live = core.createLiveSegmenter();
const events = [];
strong.forEach((sample) => {
  const result = live.push({ t: sample[0], x: sample[1] / 1000, y: sample[2] / 1000, z: sample[3] / 1000 });
  if (result.event) events.push(result.event);
});
assert.strictEqual(events.length, 1, 'live state machine should count one recovered swing instead of local peaks');
assert(events[0].candidate && events[0].candidate.window.length > 20, 'live event should retain a full trajectory window');

console.log('trajectory core tests passed');
