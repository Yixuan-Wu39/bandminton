const assert = require('assert');
const { extractFeatures } = require('../scripts/extract-trajectory-features');
const { trainFromRecords, predictFeature } = require('../scripts/train-trajectory-model');

const PROFILES = {
  forehand_overhead: { x: 1.0, y: 0.25, z: 0.65, rx: -0.45, ry: 0.6, rz: -0.15 },
  backhand_overhead: { x: -1.0, y: 0.32, z: 0.6, rx: 0.5, ry: 0.55, rz: -0.12 },
  forehand_underhand: { x: 0.35, y: -1.0, z: -0.55, rx: 0.65, ry: 0.45, rz: 0.28 },
  backhand_underhand: { x: -0.35, y: -1.0, z: -0.6, rx: -0.62, ry: 0.48, rz: 0.3 },
};

function makeSamples(profile, amplitude) {
  const samples = [];
  for (let index = 0; index < 140; index += 1) {
    let phase = 0;
    if (index >= 42 && index <= 66) phase = Math.sin(((index - 42) / 24) * Math.PI) * amplitude;
    const reversal = index >= 55 && index <= 74 ? Math.sin(((index - 55) / 19) * Math.PI) * amplitude * 0.35 : 0;
    samples.push([
      index * 20,
      Math.round((phase * profile.x + reversal * profile.rx) * 1000),
      Math.round((phase * profile.y + reversal * profile.ry) * 1000),
      Math.round((9.80665 + phase * profile.z + reversal * profile.rz) * 1000),
    ]);
  }
  return samples;
}

const records = [];
['S1', 'S2', 'S3'].forEach((sessionId, sessionIndex) => {
  Object.keys(PROFILES).forEach((label, labelIndex) => {
    records.push({
      v: 2,
      id: `${sessionId}-${label}`,
      batchId: sessionId,
      sessionId,
      subjectId: `U${sessionIndex + 1}`,
      hand: 'right',
      label,
      labelName: label,
      bucket: label.endsWith('_overhead') ? 'overhead' : 'underhand',
      scale: 1000,
      manualSwingCount: 1,
      samples: makeSamples(PROFILES[label], 2.2 + labelIndex * 0.2 + sessionIndex * 0.15),
    });
  });
});

const model = trainFromRecords(records, { minPerClass: 3 });
assert.strictEqual(model.type, 'bandminton.trajectory.v2', 'trainer should create a trajectory model');
assert.strictEqual(model.classes.length, 4, 'trajectory model should retain all four classes');
assert.strictEqual(model.summary.examples, 12, 'trainer should use one normalized window per labeled stroke');
assert.strictEqual(model.evaluation.mode, 'leave-one-group-out', 'evaluation should hold out complete groups');
assert(model.evaluation.macroF1 > 0.8, 'directional synthetic classes should be separable without intensity inputs');

const heldFeature = extractFeatures([{
  id: 'held', batchId: 'held', sessionId: 'held', subjectId: 'U4', hand: 'right',
  label: 'backhand_underhand', labelName: 'backhand_underhand', bucket: 'underhand',
  scale: 1000, manualSwingCount: 1, samples: makeSamples(PROFILES.backhand_underhand, 5.5),
}])[0];
const prediction = predictFeature(model, heldFeature);
assert.strictEqual(prediction.id, 'backhand_underhand', 'stronger version of the same trajectory should keep its class');

console.log('trajectory model training tests passed');
