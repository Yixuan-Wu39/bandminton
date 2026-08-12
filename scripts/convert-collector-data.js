const fs = require('fs');
const path = require('path');

function latestNdjson() {
  const outDir = path.resolve(__dirname, '..', 'outputs');
  if (!fs.existsSync(outDir)) return null;
  return fs
    .readdirSync(outDir)
    .filter((file) => file.endsWith('.ndjson'))
    .map((file) => {
      const fullPath = path.resolve(outDir, file);
      return {
        fullPath,
        mtimeMs: fs.statSync(fullPath).mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.fullPath;
}

function csvValue(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(values) {
  return values.map(csvValue).join(',');
}

function parseJsonObjects(text) {
  const records = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaping = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaping) escaping = false;
      else if (char === '\\') escaping = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }
    if (char !== '}') continue;
    depth -= 1;
    if (depth < 0) throw new Error(`Unexpected closing brace at character ${index + 1}.`);
    if (depth === 0 && start >= 0) {
      const fragment = text.slice(start, index + 1);
      try {
        records.push(JSON.parse(fragment));
      } catch (error) {
        throw new Error(`Invalid JSON object ending at character ${index + 1}: ${error.message}`);
      }
      start = -1;
    }
  }
  if (inString || depth !== 0) throw new Error('Incomplete JSON object at the end of the collector file.');
  return records;
}

function readRecords(inputPath) {
  return parseJsonObjects(fs.readFileSync(inputPath, 'utf8'));
}

function isStreamRecord(record) {
  return record && /^segment_(start|chunk|end)$/.test(record.type || '');
}

function stableJson(value) {
  return JSON.stringify(value || {});
}

function chooseLatest(current, next) {
  if (!current) return next;
  return Number(next.ts || 0) >= Number(current.ts || 0) ? next : current;
}

function chunkKey(chunk, fallbackIndex) {
  if (chunk.chunkIndex !== undefined && chunk.chunkIndex !== null) {
    return `index:${chunk.chunkIndex}`;
  }
  if (chunk.sampleOffset !== undefined && chunk.sampleOffset !== null) {
    return `offset:${chunk.sampleOffset}`;
  }
  return `fallback:${fallbackIndex}`;
}

function sampleTimesAreMonotonic(samples) {
  for (let i = 1; i < samples.length; i += 1) {
    if (Number(samples[i][0]) < Number(samples[i - 1][0])) return false;
  }
  return true;
}

function normalizeRecords(records) {
  const normal = [];
  const groups = new Map();
  const order = [];

  records.forEach((record) => {
    if (!isStreamRecord(record)) {
      normal.push(record);
      return;
    }

    const id = record.id;
    if (!id) return;
    if (!groups.has(id)) {
      groups.set(id, {
        start: null,
        end: null,
        chunks: new Map(),
        duplicateChunks: 0,
        conflictingChunks: 0,
        chunkSeq: 0,
      });
      order.push(id);
    }

    const group = groups.get(id);
    if (record.type === 'segment_start') group.start = chooseLatest(group.start, record);
    if (record.type === 'segment_end') group.end = chooseLatest(group.end, record);
    if (record.type === 'segment_chunk') {
      const key = chunkKey(record, group.chunkSeq);
      group.chunkSeq += 1;
      const previous = group.chunks.get(key);
      if (previous) {
        group.duplicateChunks += 1;
        if (stableJson(previous.samples) !== stableJson(record.samples)) {
          group.conflictingChunks += 1;
        }
      }
      group.chunks.set(key, chooseLatest(previous, record));
    }
  });

  order.forEach((id) => {
    const group = groups.get(id);
    const start = group.start || group.end || { id };
    const end = group.end || {};
    const chunks = Array.from(group.chunks.values()).sort((a, b) => {
      const aOffset = Number(a.sampleOffset);
      const bOffset = Number(b.sampleOffset);
      const hasAOffset = Number.isFinite(aOffset);
      const hasBOffset = Number.isFinite(bOffset);
      if (hasAOffset && hasBOffset && aOffset !== bOffset) return aOffset - bOffset;
      return Number(a.chunkIndex || 0) - Number(b.chunkIndex || 0);
    });
    const samples = [];
    const missingChunkIndexes = [];
    const offsetGaps = [];
    const offsetOverlaps = [];
    let nonMonotonicTime = false;
    let expectedOffset = 0;
    let previousIndex = 0;

    chunks.forEach((chunk) => {
      const index = Number(chunk.chunkIndex || 0);
      const offset = Number(chunk.sampleOffset);
      if (index && previousIndex && index > previousIndex + 1) {
        for (let missing = previousIndex + 1; missing < index; missing += 1) {
          missingChunkIndexes.push(missing);
        }
      }
      if (index) previousIndex = index;
      if (Number.isFinite(offset)) {
        if (offset > expectedOffset) offsetGaps.push({ from: expectedOffset, to: offset });
        if (offset < expectedOffset) offsetOverlaps.push({ from: offset, to: expectedOffset });
      }
      if (!sampleTimesAreMonotonic(chunk.samples || [])) nonMonotonicTime = true;
      (chunk.samples || []).forEach((sample) => samples.push(sample));
      expectedOffset += (chunk.samples || []).length;
    });

    if (!sampleTimesAreMonotonic(samples)) nonMonotonicTime = true;
    const declaredSampleCount = Number(end.sampleCount || 0);
    const declaredChunkCount = Number(end.chunkCount || 0);
    const sampleCountMatches = !declaredSampleCount || declaredSampleCount === samples.length;
    const chunkCountMatches = !declaredChunkCount || declaredChunkCount === chunks.length;
    const completeEnd = !!group.end;
    const usable =
      completeEnd &&
      sampleCountMatches &&
      chunkCountMatches &&
      !group.conflictingChunks &&
      !missingChunkIndexes.length &&
      !offsetGaps.length &&
      !offsetOverlaps.length &&
      !nonMonotonicTime;

    const record = {
      ...start,
      ...end,
      id,
      event: end.event || start.event || {},
      captureMode: end.captureMode || start.captureMode || 'manual_segment_stream',
      segment: end.segment || start.segment || {
        splitPolicy: 'none',
        swingCountHint: 0,
        note: 'user_count_later',
        storage: 'chunked',
      },
      scale: start.scale || end.scale || chunks[0]?.scale || 1000,
      axes: start.axes || end.axes || chunks[0]?.axes || 'dt_ms,x,y,z',
      sampleCount: samples.length,
      samples,
      integrity: {
        completeEnd,
        usable,
        declaredSampleCount,
        declaredChunkCount,
        receivedChunkCount: chunks.length,
        duplicateChunks: group.duplicateChunks,
        conflictingChunks: group.conflictingChunks,
        missingChunkIndexes,
        offsetGaps,
        offsetOverlaps,
        nonMonotonicTime,
        sampleCountMatches,
        chunkCountMatches,
      },
    };
    delete record.type;
    delete record.chunkCount;
    normal.push(record);
  });

  return normal;
}

function writeCsv(records, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  records = normalizeRecords(records);

  const eventRows = [
    csvRow([
      'record_id',
      'batch_id',
      'ts',
      'hand',
      'hand_name',
      'label',
      'label_name',
      'subtype',
      'subtype_name',
      'raw_label',
      'raw_label_name',
      'intensity',
      'bucket',
      'manual_note',
      'score',
      'grade',
      'peak_g',
      'jerk',
      'impact_g',
      'impact_jerk',
      'impulse',
      'duration_ms',
      'impact_offset_ms',
      'split_reason',
      'capture_mode',
      'split_policy',
      'swing_count_hint',
      'segment_note',
      'sample_count',
      'integrity_usable',
      'integrity_duplicate_chunks',
      'integrity_missing_chunks',
      'integrity_offset_gaps',
      'integrity_non_monotonic_time',
    ]),
  ];
  const sampleRows = [
    csvRow([
      'record_id',
      'hand',
      'label',
      'label_name',
      'subtype',
      'subtype_name',
      'intensity',
      'bucket',
      'sample_index',
      'dt_ms',
      'x',
      'y',
      'z',
      'gx',
      'gy',
      'gz',
    ]),
  ];

  records.forEach((record) => {
    const event = record.event || {};
    const segment = record.segment || {};
    const integrity = record.integrity || {};
    const scale = record.scale || 1000;
    const gyroScale = record.gyroScale || scale;
    const samples = record.samples || [];

    eventRows.push(
      csvRow([
        record.id,
        record.batchId,
        record.ts,
        record.hand,
        record.handName,
        record.label,
        record.labelName,
        record.subtype,
        record.subtypeName,
        record.rawLabel,
        record.rawLabelName,
        record.intensity,
        record.bucket,
        record.manualNote,
        event.score,
        event.grade,
        event.peakG,
        event.jerk,
        event.impactG,
        event.impactJerk,
        event.impulse,
        event.durationMs,
        event.impactOffsetMs,
        event.splitReason,
        record.captureMode || 'auto_event',
        segment.splitPolicy || '',
        segment.swingCountHint || '',
        segment.note || '',
        samples.length,
        integrity.usable === undefined ? '' : integrity.usable,
        integrity.duplicateChunks || 0,
        (integrity.missingChunkIndexes || []).length,
        (integrity.offsetGaps || []).length,
        integrity.nonMonotonicTime || false,
      ])
    );

    samples.forEach((sample, index) => {
      sampleRows.push(
        csvRow([
          record.id,
          record.hand,
          record.label,
          record.labelName,
          record.subtype,
          record.subtypeName,
          record.intensity,
          record.bucket,
          index,
          sample[0],
          sample[1] / scale,
          sample[2] / scale,
          sample[3] / scale,
          sample.length > 4 ? sample[4] / gyroScale : '',
          sample.length > 5 ? sample[5] / gyroScale : '',
          sample.length > 6 ? sample[6] / gyroScale : '',
        ])
      );
    });
  });

  const eventsPath = path.resolve(outDir, 'bandminton-events.csv');
  const samplesPath = path.resolve(outDir, 'bandminton-samples.csv');
  fs.writeFileSync(eventsPath, `${eventRows.join('\n')}\n`);
  fs.writeFileSync(samplesPath, `${sampleRows.join('\n')}\n`);
  return {
    eventsPath,
    samplesPath,
    eventCount: records.length,
    sampleCount: sampleRows.length - 1,
  };
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const inputPath = args[0] ? path.resolve(args[0]) : latestNdjson();
  if (!inputPath) {
    throw new Error('No NDJSON input found. Pass a file path or run collector:pull first.');
  }
  const outDir = args[1]
    ? path.resolve(args[1])
    : path.resolve(__dirname, '..', 'outputs', 'ml');
  const records = readRecords(inputPath);
  const result = writeCsv(records, outDir);

  console.log(`Read ${inputPath}`);
  console.log(`Events: ${result.eventCount}`);
  console.log(`Samples: ${result.sampleCount}`);
  console.log(`Wrote ${result.eventsPath}`);
  console.log(`Wrote ${result.samplesPath}`);
}

try {
  if (require.main === module) {
    main();
  }
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  parseJsonObjects,
  readRecords,
  normalizeRecords,
  writeCsv,
};
