const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const incomingDir = path.resolve(root, 'outputs', 'incoming');
const archiveDir = path.resolve(root, 'outputs');

function timestampForFile() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

function latestIncomingFile() {
  if (!fs.existsSync(incomingDir)) return null;
  return fs
    .readdirSync(incomingDir)
    .filter((name) => /\.(ndjson|jsonl|txt)$/i.test(name))
    .map((name) => {
      const fullPath = path.resolve(incomingDir, name);
      return {
        fullPath,
        mtimeMs: fs.statSync(fullPath).mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.fullPath;
}

function normalizeLines(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function validateRecords(lines) {
  if (!lines.length) {
    throw new Error('No records found in collector file.');
  }

  return lines.map((line, index) => {
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new Error(`Invalid JSON on line ${index + 1}: ${error.message}`);
    }

    const streamType = /^segment_(start|chunk|end)$/.test(record.type || '');
    const sampleRecord = Array.isArray(record.samples);
    if (!sampleRecord && !streamType) {
      throw new Error(`Line ${index + 1} is not a Bandminton collector record.`);
    }
    return record;
  });
}

function archiveInput(inputPath, lines) {
  fs.mkdirSync(archiveDir, { recursive: true });
  const outputPath = path.resolve(archiveDir, `bandminton-collector-${timestampForFile()}.ndjson`);
  fs.writeFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
  return outputPath;
}

function convertToCsv(inputPath) {
  const converter = path.resolve(__dirname, 'convert-collector-data.js');
  const result = childProcess.spawnSync(process.execPath, [converter, inputPath], {
    cwd: root,
    stdio: 'inherit',
    shell: false,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`CSV conversion failed with exit code ${result.status}`);
  }
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const inputPath = args[0] ? path.resolve(args[0]) : latestIncomingFile();
  if (!inputPath) {
    throw new Error(
      `No collector file found. Put bandminton_collect.ndjson into ${incomingDir} or pass a file path.`
    );
  }

  const raw = fs.readFileSync(inputPath, 'utf8');
  const lines = normalizeLines(raw);
  const records = validateRecords(lines);
  const archived = archiveInput(inputPath, lines);
  convertToCsv(archived);

  console.log(`Imported ${records.length} records`);
  console.log(`Archived ${archived}`);
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}
