const assert = require('assert');
const { trainFromRecords, predictFeature } = require('../scripts/train-motion-model');
const { extractRecordFeatures } = require('../scripts/extract-ml-features');
const { normalizeRecords } = require('../scripts/convert-collector-data');

function segment(id, label, labelName, bucket, profile) {
  const samples = [];
  for (let i = 0; i < 80; i += 1) {
    const t = i * 22;
    const wave = Math.sin(i / 4);
    const kick = i > 30 && i < 38 ? profile.kick : 0;
    samples.push([
      t,
      Math.round((profile.x + wave * profile.xWave + kick * profile.xKick) * 1000),
      Math.round((profile.y + wave * profile.yWave + kick * profile.yKick) * 1000),
      Math.round((profile.z + wave * profile.zWave + kick * profile.zKick) * 1000),
    ]);
  }

  return [
    {
      v: 2,
      type: 'segment_start',
      id,
      batchId: 'BTEST',
      hand: 'right',
      handName: '右手',
      label,
      labelName,
      bucket,
      scale: 1000,
      axes: 'dt_ms,x,y,z',
    },
    {
      v: 2,
      type: 'segment_chunk',
      id,
      batchId: 'BTEST',
      chunkIndex: 1,
      scale: 1000,
      axes: 'dt_ms,x,y,z',
      samples,
    },
    {
      v: 2,
      type: 'segment_end',
      id,
      batchId: 'BTEST',
      sampleCount: samples.length,
      chunkCount: 1,
      event: {
        durationMs: samples[samples.length - 1][0],
      },
    },
  ];
}

const forehand = {
  x: 0.5,
  y: 0.2,
  z: 9.8,
  xWave: 1.8,
  yWave: 0.5,
  zWave: 2.2,
  kick: 8,
  xKick: 2.0,
  yKick: 0.3,
  zKick: 1.8,
};

const backhand = {
  x: 0.2,
  y: -0.3,
  z: 9.8,
  xWave: 1.7,
  yWave: 1.9,
  zWave: 0.6,
  kick: 8,
  xKick: 1.7,
  yKick: -2.0,
  zKick: 0.2,
};

const records = []
  .concat(segment('BTEST-F1', 'forehand_overhead', '正手上手', 'overhead', forehand))
  .concat(segment('BTEST-F2', 'forehand_overhead', '正手上手', 'overhead', { ...forehand, xWave: 2.0 }))
  .concat(segment('BTEST-B1', 'backhand_underhand', '反手下手', 'underhand', backhand))
  .concat(segment('BTEST-B2', 'backhand_underhand', '反手下手', 'underhand', { ...backhand, yWave: 2.1 }));

const model = trainFromRecords(records, {
  minPerClass: 2,
});

assert.strictEqual(model.type, 'bandminton.centroid.v1', 'trainer should create a portable centroid model');
assert.strictEqual(model.classes.length, 2, 'trainer should keep two classes');
assert.strictEqual(model.summary.examples, 4, 'trainer should use one row per segment');
assert(model.evaluation.evaluated > 0, 'trainer should run leave-one-out evaluation');

const normalized = normalizeRecords(segment('BTEST-P1', 'forehand_overhead', '正手上手', 'overhead', forehand))[0];
const feature = extractRecordFeatures(normalized);
const prediction = predictFeature(model, feature);

assert.strictEqual(prediction.label, 'forehand_overhead', 'predictor should classify a similar forehand sample');
assert(prediction.confidence > 0, 'predictor should expose confidence');

console.log('motion model training tests passed');
