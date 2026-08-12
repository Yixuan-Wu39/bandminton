const fs = require('fs');
const path = require('path');
const { readRecords, normalizeRecords } = require('./convert-collector-data');
const trajectory = require('../src/common/trajectoryFeatures');

function csvValue(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(values) {
  return values.map(csvValue).join(',');
}

const META_HEADERS = [
  'record_id',
  'stroke_id',
  'stroke_index',
  'batch_id',
  'subject_id',
  'session_id',
  'hand',
  'label',
  'label_name',
  'subtype',
  'subtype_name',
  'intensity',
  'bucket',
  'candidate_at_ms',
  'candidate_quality',
  'candidate_peak_g',
  'candidate_peak_jerk',
  'window_coverage',
  'window_sample_count',
  'expected_swing_count',
  'detected_swing_count',
  'missing_swing_count',
];

function extractFeatures(records, options) {
  const rows = [];
  normalizeRecords(records).forEach((record) => {
    const strokes = trajectory.extractStrokeFeatures(record, options);
    strokes.forEach((stroke) => rows.push(stroke));
  });
  return rows;
}

function extractRecordFeatures(record, options) {
  const strokes = trajectory.extractStrokeFeatures(record, options);
  return strokes[0] || {
    record_id: record && record.id ? record.id : '',
    stroke_id: '',
    label: record && record.label ? record.label : '',
    window_sample_count: 0,
  };
}

function writeFeatureCsv(features, outputPath) {
  const headers = META_HEADERS.concat(trajectory.TRAJECTORY_FEATURE_NAMES);
  const rows = [csvRow(headers)];
  features.forEach((feature) => rows.push(csvRow(headers.map((header) => feature[header]))));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${rows.join('\n')}\n`, 'utf8');
  return outputPath;
}

function latestNdjson() {
  const outputDir = path.resolve(__dirname, '..', 'outputs');
  if (!fs.existsSync(outputDir)) return null;
  const files = fs.readdirSync(outputDir)
    .filter((file) => file.endsWith('.ndjson'))
    .map((file) => ({ path: path.resolve(outputDir, file), mtime: fs.statSync(path.resolve(outputDir, file)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return files.length ? files[0].path : null;
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const inputPath = args[0] ? path.resolve(args[0]) : latestNdjson();
  if (!inputPath) throw new Error('No NDJSON input found. Pass a collector file path.');
  const outputPath = args[1]
    ? path.resolve(args[1])
    : path.resolve(__dirname, '..', 'outputs', 'ml', 'bandminton-trajectory-features.csv');
  const features = extractFeatures(readRecords(inputPath));
  writeFeatureCsv(features, outputPath);
  console.log(`Trajectory stroke rows: ${features.length}`);
  console.log(`Wrote ${outputPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  META_HEADERS,
  extractFeatures,
  extractRecordFeatures,
  writeFeatureCsv,
};
