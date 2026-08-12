const assert = require('assert');
const { parseExports, chooseExport, decodeExport } = require('../scripts/extract-log-export');

function chunkText(text, size) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

function testCompactLogExport() {
  const ndjson = `${JSON.stringify({
    label: 'clear',
    samples: [{ t: 1, x: 0.1, y: 0.2, z: 9.8 }],
  })}\n`;
  const encoded = Buffer.from(ndjson, 'utf8').toString('base64');
  const chunks = chunkText(encoded, 12);
  const id = 'EUNIT1';
  const lines = [
    'noise before',
    `BMN1 B ${id} ${chunks.length} ${ndjson.length}`,
    ...chunks.map((chunk, index) => `BMN1 C ${id} ${index + 1} ${chunks.length} ${chunk}`),
    `BMN1 E ${id}`,
    'noise after',
  ];

  const exportsFound = parseExports(lines.join('\n'));
  const selected = chooseExport(exportsFound);
  assert.strictEqual(selected.id, id);
  assert.strictEqual(decodeExport(selected), ndjson);
}

function testCompactLogExportWithStreamRecords() {
  const ndjson = [
    JSON.stringify({
      v: 2,
      type: 'segment_start',
      id: 'BTEST-S1',
      batchId: 'BTEST',
      label: 'control',
    }),
    JSON.stringify({
      v: 2,
      type: 'segment_chunk',
      id: 'BTEST-S1',
      chunkIndex: 1,
      samples: [[0, 100, 200, 9800]],
    }),
    JSON.stringify({
      v: 2,
      type: 'segment_end',
      id: 'BTEST-S1',
      event: { durationMs: 30 },
    }),
  ].join('\n') + '\n';
  const encoded = Buffer.from(ndjson, 'utf8').toString('base64');
  const chunks = chunkText(encoded, 16);
  const id = 'ESTREAM';
  const lines = [
    `BMN1 B ${id} ${chunks.length} ${ndjson.length}`,
    ...chunks.map((chunk, index) => `BMN1 C ${id} ${index + 1} ${chunks.length} ${chunk}`),
    `BMN1 E ${id}`,
  ];

  const selected = chooseExport(parseExports(lines.join('\n')));
  assert.strictEqual(decodeExport(selected), ndjson);
}

testCompactLogExport();
testCompactLogExportWithStreamRecords();
