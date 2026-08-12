const fs = require('fs');
const path = require('path');
const { readRecords } = require('./convert-collector-data');
const { extractFeatures } = require('./extract-trajectory-features');
const { TRAJECTORY_FEATURE_NAMES } = require('../src/common/trajectoryFeatures');
const { classifyFeature } = require('../src/common/trajectoryClassifier');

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
  const average = mean(values);
  const value = Math.sqrt(mean(values.map((item) => (item - average) ** 2)));
  return value > 1e-9 ? value : 1;
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function centroid(vectors, dimension) {
  const result = new Array(dimension).fill(0);
  vectors.forEach((vector) => {
    for (let index = 0; index < dimension; index += 1) result[index] += vector[index];
  });
  return result.map((value) => value / Math.max(1, vectors.length));
}

function distance(left, right) {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    const delta = left[index] - right[index];
    sum += delta * delta;
  }
  return Math.sqrt(sum);
}

function featureVector(feature, featureNames) {
  return featureNames.map((name) => toNumber(feature[name]));
}

function heightFor(label) {
  if (String(label).endsWith('_overhead')) return 'overhead';
  if (String(label).endsWith('_underhand')) return 'underhand';
  return '';
}

function sideFor(label) {
  if (String(label).indexOf('forehand_') === 0) return 'forehand';
  if (String(label).indexOf('backhand_') === 0) return 'backhand';
  return '';
}

function groupFor(example) {
  if (example.subjectId && example.sessionId) return `subject:${example.subjectId}|session:${example.sessionId}`;
  if (example.sessionId) return `session:${example.sessionId}`;
  if (example.batchId) return `batch:${example.batchId}`;
  return `record:${example.recordId}`;
}

function buildExamples(records, featureNames = TRAJECTORY_FEATURE_NAMES) {
  return extractFeatures(records)
    .map((feature) => ({
      id: feature.stroke_id,
      recordId: feature.record_id,
      batchId: feature.batch_id || '',
      subjectId: feature.subject_id || '',
      sessionId: feature.session_id || '',
      label: feature.label || '',
      labelName: feature.label_name || feature.label || '',
      bucket: feature.bucket || heightFor(feature.label),
      feature,
      vector: featureVector(feature, featureNames),
    }))
    .filter((example) => example.label && example.id);
}

function normalizationFor(examples, featureNames) {
  return featureNames.map((name, index) => ({
    name,
    mean: mean(examples.map((example) => example.vector[index])),
    std: std(examples.map((example) => example.vector[index])),
  }));
}

function normalizeVector(vector, normalization) {
  return vector.map((value, index) => (value - normalization[index].mean) / normalization[index].std);
}

function trainCentroid(examples, featureNames, labelOf, labelNameOf, bucketOf) {
  const normalization = normalizationFor(examples, featureNames);
  const groups = new Map();
  examples.forEach((example) => {
    const label = labelOf(example);
    if (!label) return;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(example);
  });
  const classes = [];
  groups.forEach((group, label) => {
    const vectors = group.map((example) => normalizeVector(example.vector, normalization));
    const center = centroid(vectors, featureNames.length);
    classes.push({
      label,
      labelName: labelNameOf(group[0], label),
      bucket: bucketOf(group[0], label),
      count: group.length,
      centroid: center.map((value) => round(value)),
      spread: round(mean(vectors.map((vector) => distance(vector, center)))),
    });
  });
  classes.sort((left, right) => left.label.localeCompare(right.label));
  return {
    featureNames,
    normalization: normalization.map((item) => ({ name: item.name, mean: round(item.mean), std: round(item.std) })),
    classes,
    rejection: {
      spreadMultiplier: 4.5,
      minMargin: 0.01,
    },
  };
}

function trainModelFromExamples(examples, featureNames = TRAJECTORY_FEATURE_NAMES) {
  const flat = trainCentroid(
    examples,
    featureNames,
    (example) => example.label,
    (example) => example.labelName,
    (example) => example.bucket
  );
  const height = trainCentroid(
    examples,
    featureNames,
    (example) => heightFor(example.label),
    (_, label) => (label === 'overhead' ? '上手' : '下手'),
    (_, label) => label
  );
  const side = {};
  ['overhead', 'underhand'].forEach((heightLabel) => {
    const subset = examples.filter((example) => heightFor(example.label) === heightLabel);
    if (subset.length) {
      side[heightLabel] = trainCentroid(
        subset,
        featureNames,
        (example) => sideFor(example.label),
        (_, label) => (label === 'forehand' ? '正手' : '反手'),
        () => heightLabel
      );
    }
  });
  return {
    type: 'bandminton.trajectory.v2',
    featureNames,
    flat,
    hierarchy: { height, side },
    classes: flat.classes,
  };
}

function evaluateGrouped(examples, featureNames, selection) {
  const groups = new Map();
  examples.forEach((example) => {
    const key = groupFor(example);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(example);
  });
  const keys = Array.from(groups.keys());
  const useGroups = keys.length >= 2;
  const folds = useGroups
    ? keys.map((key) => groups.get(key))
    : examples.map((example) => [example]);
  const confusion = {};
  let evaluated = 0;
  let correct = 0;
  let rejected = 0;
  folds.forEach((held) => {
    const heldIds = new Set(held.map((example) => example.id));
    const train = examples.filter((example) => !heldIds.has(example.id));
    if (new Set(train.map((example) => example.label)).size < 2) return;
    const model = trainModelFromExamples(train, featureNames);
    held.forEach((example) => {
      const prediction = classifyFeature(
        example.feature,
        selection === 'flat' ? { flat: model.flat, selection: 'flat' } : model
      );
      const predicted = prediction.id || 'unknown';
      if (!confusion[example.label]) confusion[example.label] = {};
      confusion[example.label][predicted] = (confusion[example.label][predicted] || 0) + 1;
      evaluated += 1;
      if (predicted === 'unknown') rejected += 1;
      if (predicted === example.label) correct += 1;
    });
  });
  const labels = Array.from(new Set(examples.map((example) => example.label)));
  const f1 = labels.map((label) => {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    labels.concat(['unknown']).forEach((actual) => {
      const value = (confusion[actual] && confusion[actual][label]) || 0;
      if (actual === label) truePositive += value;
      else falsePositive += value;
    });
    Object.keys(confusion[label] || {}).forEach((predicted) => {
      if (predicted !== label) falseNegative += confusion[label][predicted];
    });
    const precision = truePositive + falsePositive ? truePositive / (truePositive + falsePositive) : 0;
    const recall = truePositive + falseNegative ? truePositive / (truePositive + falseNegative) : 0;
    return precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  });
  return {
    selection: selection || 'hierarchy',
    mode: useGroups ? 'leave-one-group-out' : 'leave-one-stroke-out',
    groups: keys.length,
    evaluated,
    correct,
    rejected,
    accuracy: evaluated ? correct / evaluated : 0,
    macroF1: f1.length ? mean(f1) : 0,
    confusion,
  };
}

function trainFromRecords(records, options = {}) {
  const featureNames = options.featureNames || TRAJECTORY_FEATURE_NAMES;
  const minPerClass = options.minPerClass || 5;
  const examples = buildExamples(records, featureNames);
  if (!examples.length) throw new Error('No usable stroke windows found. Check segment integrity and manual swing counts.');
  const model = trainModelFromExamples(examples, featureNames);
  const hierarchyEvaluation = evaluateGrouped(examples, featureNames, 'hierarchy');
  const flatEvaluation = evaluateGrouped(examples, featureNames, 'flat');
  const evaluation = flatEvaluation.macroF1 >= hierarchyEvaluation.macroF1 ? flatEvaluation : hierarchyEvaluation;
  model.selection = evaluation.selection;
  model.v = 2;
  model.trainedAt = new Date().toISOString();
  model.summary = {
    records: new Set(examples.map((example) => example.recordId)).size,
    examples: examples.length,
    labels: model.classes.map((item) => ({
      label: item.label,
      labelName: item.labelName,
      bucket: item.bucket,
      count: item.count,
    })),
  };
  model.evaluation = {
    ...evaluation,
    accuracy: round(evaluation.accuracy, 4),
    macroF1: round(evaluation.macroF1, 4),
  };
  model.evaluations = {
    flat: {
      ...flatEvaluation,
      accuracy: round(flatEvaluation.accuracy, 4),
      macroF1: round(flatEvaluation.macroF1, 4),
    },
    hierarchy: {
      ...hierarchyEvaluation,
      accuracy: round(hierarchyEvaluation.accuracy, 4),
      macroF1: round(hierarchyEvaluation.macroF1, 4),
    },
  };
  model.warnings = [];
  model.classes.forEach((item) => {
    if (item.count < minPerClass) model.warnings.push(`${item.labelName} 只有 ${item.count} 个单拍窗口，至少需要 ${minPerClass} 个。`);
  });
  if (evaluation.mode !== 'leave-one-group-out') {
    model.warnings.push('当前只有一个验证组；补充 subjectId 和 sessionId 后才能得到更真实的验证结果。');
  }
  return model;
}

function predictFeature(model, feature) {
  return classifyFeature(feature, model);
}

function writeModel(model, outputPath) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(model, null, 2)}\n`, 'utf8');
  return outputPath;
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (!args.length) throw new Error('Pass one cleaned NDJSON file.');
  const inputPath = path.resolve(args[0]);
  const outputPath = args[1]
    ? path.resolve(args[1])
    : path.resolve(__dirname, '..', 'outputs', 'models', 'bandminton-trajectory-model.json');
  const model = trainFromRecords(readRecords(inputPath));
  writeModel(model, outputPath);
  console.log(`Stroke windows: ${model.summary.examples}`);
  console.log(`Evaluation: ${model.evaluation.mode}, macro F1 ${(model.evaluation.macroF1 * 100).toFixed(1)}%`);
  console.log(`Wrote ${outputPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  buildExamples,
  trainModelFromExamples,
  trainFromRecords,
  predictFeature,
  writeModel,
  evaluateGrouped,
};
