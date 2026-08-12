const assert = require('assert');
const { extractFeatures } = require('../scripts/extract-ml-features');

const features = extractFeatures([
  {
    v: 2,
    type: 'segment_start',
    id: 'BTEST-S1',
    batchId: 'BTEST',
    hand: 'right',
    label: 'net_control',
    labelName: '网前控制',
    subtype: 'net_spin',
    subtypeName: '搓球',
    bucket: 'net',
    scale: 1000,
    axes: 'dt_ms,x,y,z',
  },
  {
    v: 2,
    type: 'segment_chunk',
    id: 'BTEST-S1',
    chunkIndex: 1,
    scale: 1000,
    samples: [
      [0, 0, 0, 9800],
      [20, 80, 20, 10020],
      [40, -60, 30, 9700],
      [60, 120, -40, 10100],
    ],
  },
  {
    v: 2,
    type: 'segment_end',
    id: 'BTEST-S1',
    event: {
      score: 20,
      peakG: 0.3,
      jerk: 12,
      durationMs: 60,
    },
  },
]);

assert.strictEqual(features.length, 1, 'feature extractor should keep one streamed segment row');
assert.strictEqual(features[0].label, 'net_control', 'feature row should preserve label');
assert.strictEqual(features[0].subtype, 'net_spin', 'feature row should preserve subtype');
assert.strictEqual(features[0].bucket, 'net', 'feature row should preserve bucket');
assert.strictEqual(features[0].sample_count, 4, 'feature row should count samples');
assert(features[0].dyn_peak_g > 0, 'feature row should expose dynamic acceleration');
assert(features[0].jerk_peak > 0, 'feature row should expose jerk features');
assert(features[0].avg_hz > 0, 'feature row should expose sampling rate');

console.log('ml feature extraction tests passed');
