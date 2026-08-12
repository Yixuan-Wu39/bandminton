const fs = require('fs');
const path = require('path');
const { readRecords, normalizeRecords } = require('./convert-collector-data');
const { extractRecordFeatures } = require('./extract-ml-features');

const DEFAULT_FEATURE_NAMES = [
  'mag_std_g',
  'dyn_mean_g',
  'dyn_std_g',
  'dyn_p75_g',
  'dyn_p90_g',
  'dyn_p95_g',
  'dyn_peak_g',
  'peak_time_ratio',
  'peak_x',
  'peak_y',
  'peak_z',
  'jerk_mean',
  'jerk_p90',
  'jerk_peak',
  'impulse',
  'active_ratio',
  'longest_active_ratio',
  'x_std',
  'y_std',
  'z_std',
  'x_mean',
  'y_mean',
  'z_mean',
  'x_min',
  'y_min',
  'z_min',
  'x_max',
  'y_max',
  'z_max',
  'x_range',
  'y_range',
  'z_range',
  'x_pos_ratio',
  'y_pos_ratio',
  'z_pos_ratio',
  'x_zero_cross',
  'y_zero_cross',
  'z_zero_cross',
  'xy_corr',
  'xz_corr',
  'yz_corr',
];

function round(value, decimals = 6) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function std(values) {
  if (values.length < 2) return 1;
  const avg = mean(values);
  const value = Math.sqrt(mean(values.map((item) => (item - avg) ** 2)));
  return value > 1e-9 ? value : 1;
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function parseArgs(argv) {
  const options = {
    outPath: path.resolve(__dirname, '..', 'outputs', 'models', 'bandminton-motion-model.json'),
    minPerClass: 5,
    inputs: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--out') {
      options.outPath = path.resolve(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.indexOf('--out=') === 0) {
      options.outPath = path.resolve(arg.slice('--out='.length));
      continue;
    }
    if (arg === '--min-per-class') {
      options.minPerClass = Math.max(1, Number(argv[i + 1]) || options.minPerClass);
      i += 1;
      continue;
    }
    if (arg.indexOf('--min-per-class=') === 0) {
      options.minPerClass = Math.max(1, Number(arg.slice('--min-per-class='.length)) || options.minPerClass);
      continue;
    }
    options.inputs.push(path.resolve(arg));
  }

  if (!options.inputs.length) {
    const latest = latestDataset();
    if (latest) options.inputs.push(latest);
  }

  return options;
}

function latestDataset() {
  const candidates = [
    path.resolve(__dirname, '..', 'outputs', 'datasets'),
    path.resolve(__dirname, '..', 'outputs', 'incoming'),
    path.resolve(__dirname, '..', 'outputs'),
  ];
  const files = [];
  candidates.forEach((dir) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir)
      .filter((name) => /\.ndjson$/i.test(name))
      .forEach((name) => {
        const fullPath = path.resolve(dir, name);
        files.push({
          fullPath,
          mtimeMs: fs.statSync(fullPath).mtimeMs,
        });
      });
  });
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files[0] && files[0].fullPath;
}

function expandInputs(inputs) {
  const files = [];
  inputs.forEach((input) => {
    if (!fs.existsSync(input)) {
      throw new Error(`Input not found: ${input}`);
    }
    const stat = fs.statSync(input);
    if (stat.isDirectory()) {
      fs.readdirSync(input)
        .filter((name) => /\.ndjson$/i.test(name))
        .sort()
        .forEach((name) => files.push(path.resolve(input, name)));
      return;
    }
    files.push(input);
  });
  return files;
}

function readAllRecords(inputs) {
  const files = expandInputs(inputs);
  const records = [];
  files.forEach((file) => {
    readRecords(file).forEach((record) => records.push(record));
  });
  return {
    files,
    records,
  };
}

function dedupeRecords(records) {
  const byId = new Map();
  records.forEach((record) => {
    if (!record || !record.id) return;
    byId.set(record.id, record);
  });
  return Array.from(byId.values());
}

function featureVector(feature, featureNames) {
  return featureNames.map((name) => toNumber(feature[name]));
}

function buildExamples(records, featureNames = DEFAULT_FEATURE_NAMES) {
  return dedupeRecords(normalizeRecords(records))
    .map((record) => {
      const feature = extractRecordFeatures(record);
      const label = record.label || feature.label || '';
      return {
        id: record.id,
        batchId: record.batchId || '',
        label,
        labelName: record.labelName || feature.label_name || label,
        bucket: record.bucket || feature.bucket || '',
        subtype: record.subtype || feature.subtype || '',
        subtypeName: record.subtypeName || feature.subtype_name || '',
        sampleCount: toNumber(feature.sample_count),
        vector: featureVector(feature, featureNames),
        feature,
      };
    })
    .filter((example) => example.label && example.sampleCount > 0);
}

function computeNormalization(examples, featureNames) {
  return featureNames.map((name, index) => {
    const values = examples.map((example) => example.vector[index]);
    return {
      name,
      mean: mean(values),
      std: std(values),
    };
  });
}

function normalizeVector(vector, normalization) {
  return vector.map((value, index) => (value - normalization[index].mean) / normalization[index].std);
}

function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

function groupExamples(examples) {
  const groups = new Map();
  examples.forEach((example) => {
    if (!groups.has(example.label)) {
      groups.set(example.label, {
        label: example.label,
        labelName: example.labelName,
        bucket: example.bucket,
        examples: [],
      });
    }
    groups.get(example.label).examples.push(example);
  });
  return groups;
}

function centroid(vectors, dimension) {
  const out = new Array(dimension).fill(0);
  vectors.forEach((vector) => {
    for (let i = 0; i < dimension; i += 1) out[i] += vector[i];
  });
  return out.map((value) => value / Math.max(1, vectors.length));
}

function buildCentroids(examples, normalization, featureNames) {
  const dimension = featureNames.length;
  const groups = groupExamples(examples);
  const classes = [];
  groups.forEach((group) => {
    const normalized = group.examples.map((example) => normalizeVector(example.vector, normalization));
    const center = centroid(normalized, dimension);
    const spread = mean(normalized.map((vector) => distance(vector, center)));
    classes.push({
      label: group.label,
      labelName: group.labelName,
      bucket: group.bucket,
      count: group.examples.length,
      centroid: center,
      spread,
    });
  });
  classes.sort((a, b) => a.label.localeCompare(b.label));
  return classes;
}

function predictNormalized(classes, normalizedVector) {
  const ranked = classes
    .map((item) => ({
      label: item.label,
      labelName: item.labelName,
      bucket: item.bucket,
      distance: distance(normalizedVector, item.centroid),
    }))
    .sort((a, b) => a.distance - b.distance);
  if (!ranked.length) return null;

  const scores = ranked.map((item) => Math.exp(-item.distance));
  const total = scores.reduce((sum, value) => sum + value, 0) || 1;
  const best = ranked[0];
  return {
    label: best.label,
    labelName: best.labelName,
    bucket: best.bucket,
    confidence: scores[0] / total,
    distance: best.distance,
    margin: ranked.length > 1 ? ranked[1].distance - ranked[0].distance : 0,
    ranked,
  };
}

function evaluateLeaveOneOut(examples, featureNames) {
  const confusion = {};
  let correct = 0;
  let evaluated = 0;
  let skipped = 0;

  examples.forEach((heldOut, index) => {
    const train = examples.filter((_, itemIndex) => itemIndex !== index);
    const labels = Array.from(new Set(train.map((example) => example.label)));
    if (labels.length < 2) {
      skipped += 1;
      return;
    }
    const normalization = computeNormalization(train, featureNames);
    const classes = buildCentroids(train, normalization, featureNames);
    const prediction = predictNormalized(classes, normalizeVector(heldOut.vector, normalization));
    if (!prediction) {
      skipped += 1;
      return;
    }
    evaluated += 1;
    if (!confusion[heldOut.label]) confusion[heldOut.label] = {};
    confusion[heldOut.label][prediction.label] = (confusion[heldOut.label][prediction.label] || 0) + 1;
    if (prediction.label === heldOut.label) correct += 1;
  });

  return {
    evaluated,
    skipped,
    correct,
    accuracy: evaluated ? correct / evaluated : 0,
    confusion,
  };
}

function trainFromRecords(records, options = {}) {
  const featureNames = options.featureNames || DEFAULT_FEATURE_NAMES;
  const minPerClass = options.minPerClass || 5;
  const examples = buildExamples(records, featureNames);
  if (!examples.length) {
    throw new Error('No labelled examples found. Need collector NDJSON records with labels and samples.');
  }

  const normalization = computeNormalization(examples, featureNames);
  const classes = buildCentroids(examples, normalization, featureNames);
  const evaluation = evaluateLeaveOneOut(examples, featureNames);
  const warnings = [];

  if (classes.length < 2) {
    warnings.push('Only one class found. The model can be saved, but it cannot distinguish actions yet.');
  }
  classes.forEach((item) => {
    if (item.count < minPerClass) {
      warnings.push(`${item.labelName || item.label} only has ${item.count} examples; collect at least ${minPerClass}.`);
    }
  });
  if (evaluation.evaluated < examples.length) {
    warnings.push('Leave-one-out evaluation skipped some rows because the remaining training split had fewer than two classes.');
  }

  return {
    v: 1,
    type: 'bandminton.centroid.v1',
    trainedAt: new Date().toISOString(),
    featureNames,
    normalization: normalization.map((item) => ({
      name: item.name,
      mean: round(item.mean),
      std: round(item.std),
    })),
    classes: classes.map((item) => ({
      label: item.label,
      labelName: item.labelName,
      bucket: item.bucket,
      count: item.count,
      centroid: item.centroid.map((value) => round(value)),
      spread: round(item.spread),
    })),
    summary: {
      records: records.length,
      examples: examples.length,
      labels: classes.map((item) => ({
        label: item.label,
        labelName: item.labelName,
        bucket: item.bucket,
        count: item.count,
      })),
    },
    evaluation: {
      evaluated: evaluation.evaluated,
      skipped: evaluation.skipped,
      correct: evaluation.correct,
      accuracy: round(evaluation.accuracy, 4),
      confusion: evaluation.confusion,
    },
    warnings,
  };
}

function predictFeature(model, feature) {
  const vector = model.featureNames.map((name) => toNumber(feature[name]));
  const normalization = model.normalization.map((item) => ({
    mean: item.mean,
    std: item.std || 1,
  }));
  return predictNormalized(model.classes, normalizeVector(vector, normalization));
}

function writeModel(model, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(model, null, 2)}\n`, 'utf8');
  return outPath;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.inputs.length) {
    throw new Error('No NDJSON input found. Pass a collector file, a dataset directory, or put files in outputs/datasets.');
  }
  const loaded = readAllRecords(options.inputs);
  const model = trainFromRecords(loaded.records, {
    minPerClass: options.minPerClass,
  });
  model.sources = loaded.files;
  writeModel(model, options.outPath);

  console.log(`Read files: ${loaded.files.length}`);
  console.log(`Examples: ${model.summary.examples}`);
  console.log(`Classes: ${model.classes.map((item) => `${item.labelName}:${item.count}`).join(', ')}`);
  console.log(`LOO accuracy: ${(model.evaluation.accuracy * 100).toFixed(1)}% (${model.evaluation.correct}/${model.evaluation.evaluated})`);
  model.warnings.forEach((warning) => console.log(`Warning: ${warning}`));
  console.log(`Wrote ${options.outPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  DEFAULT_FEATURE_NAMES,
  buildExamples,
  predictFeature,
  trainFromRecords,
  writeModel,
};
