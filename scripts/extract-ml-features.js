const fs = require('fs');
const path = require('path');
const { readRecords, normalizeRecords } = require('./convert-collector-data');

const G = 9.80665;

function csvValue(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(values) {
  return values.map(csvValue).join(',');
}

function latestNdjson() {
  const outDir = path.resolve(__dirname, '..', 'outputs');
  if (!fs.existsSync(outDir)) return null;
  const files = fs
    .readdirSync(outDir)
    .filter((file) => file.endsWith('.ndjson'))
    .map((file) => {
      const fullPath = path.resolve(outDir, file);
      return {
        fullPath,
        mtimeMs: fs.statSync(fullPath).mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files[0] && files[0].fullPath;
}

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
  if (values.length < 2) return 0;
  const avg = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - avg) ** 2)));
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function zeroCrossings(values) {
  let count = 0;
  for (let i = 1; i < values.length; i += 1) {
    if ((values[i - 1] < 0 && values[i] >= 0) || (values[i - 1] >= 0 && values[i] < 0)) count += 1;
  }
  return count;
}

function longestRunOver(values, threshold) {
  let best = 0;
  let current = 0;
  values.forEach((value) => {
    if (value >= threshold) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  });
  return best;
}

function covariance(a, b) {
  if (a.length < 2 || b.length < 2 || a.length !== b.length) return 0;
  const avgA = mean(a);
  const avgB = mean(b);
  return mean(a.map((value, index) => (value - avgA) * (b[index] - avgB)));
}

function correlation(a, b) {
  const denom = std(a) * std(b);
  if (!denom) return 0;
  return covariance(a, b) / denom;
}

function positiveRatio(values) {
  if (!values.length) return 0;
  return values.filter((value) => value >= 0).length / values.length;
}

function axisValues(samples, axis, scale) {
  const index = axis === 'x' ? 1 : axis === 'y' ? 2 : 3;
  return samples.map((sample) => (sample[index] || 0) / scale);
}

function extractRecordFeatures(record) {
  const samples = record.samples || [];
  const scale = record.scale || 1000;
  const count = samples.length;
  const event = record.event || {};
  if (!count) {
    return {
      record_id: record.id,
      label: record.label,
      label_name: record.labelName,
      subtype: record.subtype || '',
      subtype_name: record.subtypeName || '',
      intensity: record.intensity || '',
      bucket: record.bucket,
      sample_count: 0,
    };
  }

  const ts = samples.map((sample) => sample[0] || 0);
  const durationMs = Math.max(0, ts[count - 1] - ts[0]);
  const dt = [];
  for (let i = 1; i < ts.length; i += 1) dt.push(Math.max(1, ts[i] - ts[i - 1]));

  const xs = axisValues(samples, 'x', scale);
  const ys = axisValues(samples, 'y', scale);
  const zs = axisValues(samples, 'z', scale);
  const magG = samples.map((sample) => {
    const x = (sample[1] || 0) / scale;
    const y = (sample[2] || 0) / scale;
    const z = (sample[3] || 0) / scale;
    return Math.sqrt(x * x + y * y + z * z) / G;
  });
  const baseline = percentile(magG, 0.5);
  const dynG = magG.map((value) => Math.abs(value - baseline));
  const jerk = [];
  for (let i = 1; i < magG.length; i += 1) {
    jerk.push(Math.abs(magG[i] - magG[i - 1]) / (dt[i - 1] / 1000));
  }

  const peakDyn = Math.max(...dynG);
  const peakIndex = dynG.indexOf(peakDyn);
  const strongThreshold = Math.max(0.08, percentile(dynG, 0.75));
  const activeSamples = dynG.filter((value) => value >= strongThreshold).length;
  const signedX = xs.map((value) => value - mean(xs));
  const signedY = ys.map((value) => value - mean(ys));
  const signedZ = zs.map((value) => value - mean(zs));

  return {
    record_id: record.id,
    batch_id: record.batchId || '',
    hand: record.hand || '',
    label: record.label || '',
    label_name: record.labelName || '',
    subtype: record.subtype || '',
    subtype_name: record.subtypeName || '',
    raw_label: record.rawLabel || '',
    raw_label_name: record.rawLabelName || '',
    intensity: record.intensity || '',
    bucket: record.bucket || '',
    manual_note: record.manualNote || '',
    sample_count: count,
    duration_ms: round(durationMs, 3),
    event_duration_ms: event.durationMs || '',
    avg_hz: round(durationMs ? (count / durationMs) * 1000 : 0, 3),
    dt_mean_ms: round(mean(dt), 3),
    dt_std_ms: round(std(dt), 3),
    mag_mean_g: round(mean(magG), 6),
    mag_std_g: round(std(magG), 6),
    dyn_mean_g: round(mean(dynG), 6),
    dyn_std_g: round(std(dynG), 6),
    dyn_p50_g: round(percentile(dynG, 0.5), 6),
    dyn_p75_g: round(percentile(dynG, 0.75), 6),
    dyn_p90_g: round(percentile(dynG, 0.9), 6),
    dyn_p95_g: round(percentile(dynG, 0.95), 6),
    dyn_peak_g: round(peakDyn, 6),
    peak_time_ratio: round(count > 1 ? peakIndex / (count - 1) : 0, 6),
    peak_x: round(xs[peakIndex] || 0, 6),
    peak_y: round(ys[peakIndex] || 0, 6),
    peak_z: round(zs[peakIndex] || 0, 6),
    jerk_mean: round(mean(jerk), 6),
    jerk_p90: round(percentile(jerk, 0.9), 6),
    jerk_peak: round(jerk.length ? Math.max(...jerk) : 0, 6),
    impulse: round(dt.reduce((sum, value, index) => sum + dynG[index + 1] * (value / 1000), 0), 6),
    active_ratio: round(count ? activeSamples / count : 0, 6),
    longest_active_ratio: round(count ? longestRunOver(dynG, strongThreshold) / count : 0, 6),
    x_std: round(std(xs), 6),
    y_std: round(std(ys), 6),
    z_std: round(std(zs), 6),
    x_mean: round(mean(xs), 6),
    y_mean: round(mean(ys), 6),
    z_mean: round(mean(zs), 6),
    x_min: round(Math.min(...xs), 6),
    y_min: round(Math.min(...ys), 6),
    z_min: round(Math.min(...zs), 6),
    x_max: round(Math.max(...xs), 6),
    y_max: round(Math.max(...ys), 6),
    z_max: round(Math.max(...zs), 6),
    x_range: round(Math.max(...xs) - Math.min(...xs), 6),
    y_range: round(Math.max(...ys) - Math.min(...ys), 6),
    z_range: round(Math.max(...zs) - Math.min(...zs), 6),
    x_pos_ratio: round(positiveRatio(xs), 6),
    y_pos_ratio: round(positiveRatio(ys), 6),
    z_pos_ratio: round(positiveRatio(zs), 6),
    x_zero_cross: zeroCrossings(signedX),
    y_zero_cross: zeroCrossings(signedY),
    z_zero_cross: zeroCrossings(signedZ),
    xy_corr: round(correlation(xs, ys), 6),
    xz_corr: round(correlation(xs, zs), 6),
    yz_corr: round(correlation(ys, zs), 6),
    event_score: event.score || 0,
    event_peak_g: event.peakG || 0,
    event_jerk: event.jerk || 0,
  };
}

function extractFeatures(records) {
  return normalizeRecords(records).map(extractRecordFeatures);
}

function writeFeatureCsv(features, outputPath) {
  const headers = [
    'record_id',
    'batch_id',
    'hand',
    'label',
    'label_name',
    'subtype',
    'subtype_name',
    'raw_label',
    'raw_label_name',
    'intensity',
    'bucket',
    'manual_note',
    'sample_count',
    'duration_ms',
    'event_duration_ms',
    'avg_hz',
    'dt_mean_ms',
    'dt_std_ms',
    'mag_mean_g',
    'mag_std_g',
    'dyn_mean_g',
    'dyn_std_g',
    'dyn_p50_g',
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
    'event_score',
    'event_peak_g',
    'event_jerk',
  ];
  const rows = [csvRow(headers)];
  features.forEach((feature) => rows.push(csvRow(headers.map((header) => feature[header]))));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${rows.join('\n')}\n`, 'utf8');
  return outputPath;
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const inputPath = args[0] ? path.resolve(args[0]) : latestNdjson();
  if (!inputPath) throw new Error('No NDJSON input found. Pass a file path or run collector:pull first.');
  const outPath = args[1]
    ? path.resolve(args[1])
    : path.resolve(__dirname, '..', 'outputs', 'ml', 'bandminton-features.csv');
  const features = extractFeatures(readRecords(inputPath));
  writeFeatureCsv(features, outPath);
  console.log(`Read ${inputPath}`);
  console.log(`Feature rows: ${features.length}`);
  console.log(`Wrote ${outPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  extractFeatures,
  extractRecordFeatures,
  writeFeatureCsv,
};
