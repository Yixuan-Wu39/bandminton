const assert = require('assert');
const { normalizeRecords, parseJsonObjects } = require('../scripts/convert-collector-data');

const records = normalizeRecords([
  {
    v: 2,
    type: 'segment_start',
    id: 'BTEST-S1',
    batchId: 'BTEST',
    ts: 1000,
    hand: 'right',
    handName: '右手',
    label: 'control',
    labelName: '拉吊',
    bucket: 'control',
    captureMode: 'manual_segment_stream',
    segment: {
      splitPolicy: 'none',
      swingCountHint: 0,
      note: 'user_count_later',
      storage: 'chunked',
    },
    scale: 1000,
    axes: 'dt_ms,x,y,z',
  },
  {
    v: 2,
    type: 'segment_chunk',
    id: 'BTEST-S1',
    chunkIndex: 2,
    samples: [[30, 110, 210, 9810]],
    scale: 1000,
  },
  {
    v: 2,
    type: 'segment_chunk',
    id: 'BTEST-S1',
    chunkIndex: 1,
    samples: [[0, 100, 200, 9800]],
    scale: 1000,
  },
  {
    v: 2,
    type: 'segment_chunk',
    id: 'BTEST-S1',
    chunkIndex: 1,
    samples: [[0, 100, 200, 9800]],
    scale: 1000,
  },
  {
    v: 2,
    type: 'segment_end',
    id: 'BTEST-S1',
    ts: 1060,
    event: {
      score: 12,
      durationMs: 60,
      splitReason: 'manual_segment_no_split',
    },
    sampleCount: 2,
    chunkCount: 2,
  },
]);

assert.strictEqual(records.length, 1, 'streamed segment should normalize to one event record');
assert.strictEqual(records[0].id, 'BTEST-S1', 'streamed segment should keep segment id');
assert.strictEqual(records[0].captureMode, 'manual_segment_stream');
assert.strictEqual(records[0].sampleCount, 2, 'streamed segment should count chunk samples');
assert.deepStrictEqual(records[0].samples[0], [0, 100, 200, 9800], 'chunks should be ordered by chunkIndex');
assert.deepStrictEqual(records[0].samples[1], [30, 110, 210, 9810], 'chunks should be concatenated');
assert.strictEqual(records[0].integrity.duplicateChunks, 1, 'duplicate resend chunks should be retained only once');
assert.strictEqual(records[0].integrity.usable, true, 'an exact duplicate should not make a complete segment unusable');

const glued = parseJsonObjects('{"id":"a"}{"id":"b"}\n');
assert.strictEqual(glued.length, 2, 'reader should recover adjacent JSON objects from older resend files');

console.log('collector converter tests passed');
