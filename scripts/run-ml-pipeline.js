const fs = require('fs');
const path = require('path');
const { readRecords, normalizeRecords, writeCsv } = require('./convert-collector-data');
const { extractFeatures, writeFeatureCsv } = require('./extract-trajectory-features');
const { trainFromRecords, writeModel } = require('./train-trajectory-model');

const LABELS = {
  forehand_overhead: {
    label: 'forehand_overhead',
    labelName: '正手上手',
    bucket: 'overhead',
  },
  backhand_overhead: {
    label: 'backhand_overhead',
    labelName: '反手上手',
    bucket: 'overhead',
  },
  forehand_underhand: {
    label: 'forehand_underhand',
    labelName: '正手下手',
    bucket: 'underhand',
  },
  backhand_underhand: {
    label: 'backhand_underhand',
    labelName: '反手下手',
    bucket: 'underhand',
  },
};

function compactTimestamp() {
  const now = new Date();
  return now.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

function sanitizeName(value) {
  return String(value || 'run')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'run';
}

function parseArgs(argv) {
  const options = {
    manifestPath: '',
    runId: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--run-id') {
      options.runId = sanitizeName(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.indexOf('--run-id=') === 0) {
      options.runId = sanitizeName(arg.slice('--run-id='.length));
      continue;
    }
    if (!options.manifestPath) {
      options.manifestPath = path.resolve(arg);
    }
  }

  if (!options.manifestPath) {
    options.manifestPath = path.resolve(__dirname, '..', 'outputs', 'incoming', 'training-manifest.json');
  }
  if (!options.runId) {
    options.runId = `train-${compactTimestamp()}`;
  }
  return options;
}

function readManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.items) || !manifest.items.length) {
    throw new Error('Manifest must contain a non-empty items array.');
  }
  return manifest;
}

function batchStats(records) {
  const stats = new Map();
  records.forEach((record) => {
    const batch = record.batchId || 'NO_BATCH';
    if (!stats.has(batch)) {
      stats.set(batch, {
        batchId: batch,
        maxTs: 0,
        minTs: 0,
        ids: new Set(),
        lineCount: 0,
        sampleCount: 0,
        startRecords: 0,
        chunkRecords: 0,
        endRecords: 0,
        rawLabels: new Set(),
      });
    }
    const item = stats.get(batch);
    const ts = Number(record.ts || 0);
    item.maxTs = Math.max(item.maxTs, ts);
    item.minTs = item.minTs ? Math.min(item.minTs, ts || item.minTs) : ts;
    item.lineCount += 1;
    if (record.id) item.ids.add(record.id);
    if (record.labelName) item.rawLabels.add(record.labelName);
    if (record.type === 'segment_start') item.startRecords += 1;
    if (record.type === 'segment_chunk') {
      item.chunkRecords += 1;
      item.sampleCount += Number(record.sampleCount || 0);
    }
    if (record.type === 'segment_end') item.endRecords += 1;
  });
  return Array.from(stats.values());
}

function selectBatch(records, item) {
  const batches = batchStats(records);
  if (!batches.length) {
    throw new Error(`No batch found in ${item.file}`);
  }
  if (item.batch && item.batch !== 'latest') {
    const found = batches.find((batch) => batch.batchId === item.batch);
    if (!found) throw new Error(`Batch ${item.batch} not found in ${item.file}`);
    return found;
  }
  batches.sort((a, b) => b.maxTs - a.maxTs);
  return batches[0];
}

function resolveLabel(item) {
  const key = item.label || item.labelId;
  if (!key || !LABELS[key]) {
    throw new Error(`Unknown label "${key}". Use one of: ${Object.keys(LABELS).join(', ')}`);
  }
  return LABELS[key];
}

function resolveSwingCount(item) {
  const value = item.swingCount === undefined ? item.swingCountHint : item.swingCount;
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`Invalid swingCount "${value}". Use a non-negative number.`);
  }
  return Math.round(number);
}

function relabelRecord(record, item, label) {
  const out = { ...record };
  const swingCount = resolveSwingCount(item);
  if (out.id) {
    if (out.label && !out.rawLabel) out.rawLabel = out.label;
    if (out.labelName && !out.rawLabelName) out.rawLabelName = out.labelName;
    out.label = label.label;
    out.labelName = label.labelName;
    out.bucket = label.bucket;
    if (item.subtype) out.subtype = item.subtype;
    if (item.subtypeName) out.subtypeName = item.subtypeName;
    if (item.intensity) out.intensity = item.intensity;
    if (item.note) out.manualNote = item.note;
    if (swingCount !== null) out.manualSwingCount = swingCount;
    if (item.subjectId || item.volunteerId) out.subjectId = item.subjectId || item.volunteerId;
    if (item.sessionId) out.sessionId = item.sessionId;
    out.manualLabelSource = item.labelSource || 'pipeline_manifest';
    if (out.segment && typeof out.segment === 'object') {
      out.segment = { ...out.segment };
      if (item.subtype) out.segment.subtype = item.subtype;
      if (item.subtypeName) out.segment.subtypeName = item.subtypeName;
      if (item.intensity) out.segment.intensity = item.intensity;
      if (item.note) out.segment.note = item.note;
      if (swingCount !== null) out.segment.swingCountHint = swingCount;
    }
  }
  return out;
}

function cleanItem(item, baseDir) {
  const filePath = path.resolve(baseDir, item.file);
  const records = readRecords(filePath);
  const selected = selectBatch(records, item);
  const label = resolveLabel(item);
  const cleaned = records
    .filter((record) => (record.batchId || 'NO_BATCH') === selected.batchId)
    .map((record) => relabelRecord(record, item, label));
  const normalized = normalizeRecords(cleaned);
  const unusable = normalized.filter((record) => record.integrity && record.integrity.usable === false);

  return {
    filePath,
    item,
    batch: selected,
    records: cleaned,
    summary: {
      sourceFile: filePath,
      batchId: selected.batchId,
      ids: Array.from(selected.ids).sort(),
      lineCount: selected.lineCount,
      sampleCount: selected.sampleCount,
      rawLabels: Array.from(selected.rawLabels).sort(),
      segmentStartRecords: selected.startRecords,
      segmentChunkRecords: selected.chunkRecords,
      segmentEndRecords: selected.endRecords,
      completeEndRecord: selected.endRecords > 0,
      normalizedSegments: normalized.length,
      usableSegments: normalized.length - unusable.length,
      unusableSegments: unusable.length,
      label: label.label,
      labelName: label.labelName,
      bucket: label.bucket,
      subtype: item.subtype || '',
      subtypeName: item.subtypeName || '',
      intensity: item.intensity || '',
      swingCount: resolveSwingCount(item),
      subjectId: item.subjectId || item.volunteerId || '',
      sessionId: item.sessionId || '',
      note: item.note || '',
    },
  };
}

function writeNdjson(records, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, 'utf8');
  return outPath;
}

function runPipeline(manifestPath, runId) {
  const manifest = readManifest(manifestPath);
  const baseDir = manifest.baseDir ? path.resolve(path.dirname(manifestPath), manifest.baseDir) : path.dirname(manifestPath);
  const root = path.resolve(__dirname, '..');
  const datasetDir = path.resolve(root, 'outputs', 'datasets', runId);
  const mlDir = path.resolve(root, 'outputs', 'ml', runId);
  const modelDir = path.resolve(root, 'outputs', 'models', runId);

  const cleanedItems = manifest.items.map((item) => cleanItem(item, baseDir));
  const combined = [];
  cleanedItems.forEach((item) => item.records.forEach((record) => combined.push(record)));

  const combinedPath = path.resolve(datasetDir, 'clean-combined.ndjson');
  const resolvedManifestPath = path.resolve(datasetDir, 'manifest-resolved.json');
  const eventsResult = writeCsv(combined, mlDir);
  const features = extractFeatures(combined);
  const featurePath = writeFeatureCsv(features, path.resolve(mlDir, 'bandminton-features.csv'));
  const model = trainFromRecords(combined, {
    minPerClass: manifest.minPerClass || 5,
  });
  model.pipeline = {
    runId,
    manifestPath,
    combinedPath,
  };
  const modelPath = writeModel(model, path.resolve(modelDir, 'bandminton-motion-model.json'));

  writeNdjson(combined, combinedPath);
  fs.writeFileSync(
    resolvedManifestPath,
    `${JSON.stringify(
      {
        runId,
        manifestPath,
        combinedPath,
        eventsPath: eventsResult.eventsPath,
        samplesPath: eventsResult.samplesPath,
        featurePath,
        modelPath,
        items: cleanedItems.map((item) => item.summary),
        warnings: model.warnings,
        evaluation: model.evaluation,
      },
      null,
      2
    )}\n`,
    'utf8'
  );

  return {
    runId,
    combinedPath,
    resolvedManifestPath,
    eventsPath: eventsResult.eventsPath,
    samplesPath: eventsResult.samplesPath,
    featurePath,
    modelPath,
    model,
    itemSummaries: cleanedItems.map((item) => item.summary),
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = runPipeline(options.manifestPath, options.runId);
  console.log(`Run: ${result.runId}`);
  result.itemSummaries.forEach((item) => {
    console.log(
      `${item.labelName}${item.subtypeName ? `/${item.subtypeName}` : ''}: batch=${item.batchId} samples=${item.sampleCount} end=${item.completeEndRecord ? 'yes' : 'no'}`
    );
  });
  console.log(`Examples: ${result.model.summary.examples}`);
  console.log(`Classes: ${result.model.classes.map((item) => `${item.labelName}:${item.count}`).join(', ')}`);
  console.log(`LOO accuracy: ${(result.model.evaluation.accuracy * 100).toFixed(1)}%`);
  result.model.warnings.forEach((warning) => console.log(`Warning: ${warning}`));
  console.log(`Combined: ${result.combinedPath}`);
  console.log(`Features: ${result.featurePath}`);
  console.log(`Model: ${result.modelPath}`);
  console.log(`Manifest: ${result.resolvedManifestPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  LABELS,
  cleanItem,
  runPipeline,
};
