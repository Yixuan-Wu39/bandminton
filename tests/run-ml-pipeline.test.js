const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPipeline } = require('../scripts/run-ml-pipeline');

function segment(id, batchId, tsBase, label, labelName, bucket, profile) {
  const samples = [];
  for (let i = 0; i < 64; i += 1) {
    const t = i * 22;
    const wave = Math.sin(i / 4);
    const kick = i > 26 && i < 33 ? profile.kick : 0;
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
      batchId,
      ts: tsBase,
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
      batchId,
      ts: tsBase + 200,
      chunkIndex: 1,
      sampleCount: samples.length,
      scale: 1000,
      axes: 'dt_ms,x,y,z',
      samples,
    },
    {
      v: 2,
      type: 'segment_end',
      id,
      batchId,
      ts: tsBase + 400,
      sampleCount: samples.length,
      chunkCount: 1,
      event: {
        durationMs: samples[samples.length - 1][0],
      },
    },
  ];
}

function writeNdjson(filePath, records) {
  fs.writeFileSync(filePath, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, 'utf8');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bandminton-pipeline-test-'));
const dataA = path.join(tmp, 'a.ndjson');
const dataB = path.join(tmp, 'b.ndjson');
const manifestPath = path.join(tmp, 'manifest.json');

writeNdjson(
  dataA,
  []
    .concat(
      segment('OLD-A', 'BOLD', 1000, 'prep', '无球准备', 'prep', {
        x: 0,
        y: 0,
        z: 9.8,
        xWave: 0.2,
        yWave: 0.1,
        zWave: 0.1,
        kick: 1,
        xKick: 0.2,
        yKick: 0.1,
        zKick: 0.1,
      })
    )
    .concat(
      segment('NEW-A', 'BNEWA', 9000, 'prep', '无球准备', 'prep', {
        x: 0.4,
        y: 0.2,
        z: 9.8,
        xWave: 1.9,
        yWave: 0.5,
        zWave: 2.0,
        kick: 7,
        xKick: 2.0,
        yKick: 0.3,
        zKick: 1.7,
      })
    )
);

writeNdjson(
  dataB,
  segment('NEW-B', 'BNEWB', 12000, 'prep', '无球准备', 'prep', {
    x: 0.1,
    y: -0.2,
    z: 9.8,
    xWave: 1.6,
    yWave: 2.0,
    zWave: 0.4,
    kick: 7,
    xKick: 1.6,
    yKick: -2.0,
    zKick: 0.2,
  })
);

fs.writeFileSync(
  manifestPath,
  JSON.stringify(
    {
      baseDir: '.',
      minPerClass: 1,
      items: [
        {
          file: 'a.ndjson',
          batch: 'latest',
        label: 'forehand_overhead',
        subtype: 'clear',
        subtypeName: '高远',
        swingCount: 3,
        note: 'test latest batch should win',
      },
        {
          file: 'b.ndjson',
          batch: 'latest',
          label: 'backhand_underhand',
          subtype: 'lift',
          subtypeName: '挑球',
        },
      ],
    },
    null,
    2
  ),
  'utf8'
);

const runId = `test-pipeline-${Date.now()}`;
const result = runPipeline(manifestPath, runId);

assert(fs.existsSync(result.combinedPath), 'pipeline should write cleaned combined NDJSON');
assert(fs.existsSync(result.featurePath), 'pipeline should write features CSV');
assert(fs.existsSync(result.modelPath), 'pipeline should write model JSON');
assert.strictEqual(result.itemSummaries.length, 2, 'pipeline should resolve two manifest items');
assert.strictEqual(result.itemSummaries[0].batchId, 'BNEWA', 'pipeline should choose latest batch by default');
assert.strictEqual(result.itemSummaries[0].label, 'forehand_overhead', 'pipeline should relabel latest batch');
assert.strictEqual(result.itemSummaries[0].swingCount, 3, 'pipeline should keep manual swing count');
assert.strictEqual(result.model.classes.length, 2, 'pipeline should train two classes');

const cleaned = fs.readFileSync(result.combinedPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
assert(cleaned.some((record) => record.manualSwingCount === 3), 'cleaned records should keep manual swing count');

console.log('ml pipeline tests passed');
