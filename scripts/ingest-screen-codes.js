const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const incomingPath = path.resolve(root, 'outputs', 'incoming', 'screen-codes.txt');
const outDir = path.resolve(root, 'outputs');

function timestampForFile() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

function normalizeInput(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseChunks(lines) {
  const chunks = [];
  let current = '';

  lines.forEach((line) => {
    const cleaned = line.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=]{8,}$/.test(cleaned)) {
      current += cleaned;
      while (current.length >= 48) {
        chunks.push(current.slice(0, 48));
        current = current.slice(48);
      }
    }
  });

  if (current) chunks.push(current);
  return chunks;
}

function decodeChunks(chunks) {
  if (!chunks.length) {
    throw new Error('No screen code chunks found.');
  }

  const encoded = chunks.join('');
  const text = Buffer.from(encoded, 'base64').toString('utf8');
  const records = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!records.length) throw new Error('Decoded screen code is empty.');
  records.forEach((line, index) => {
    const record = JSON.parse(line);
    if (!Array.isArray(record.samples)) {
      throw new Error(`Decoded line ${index + 1} is not a collector record.`);
    }
  });

  return `${records.join('\n')}\n`;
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
  const inputPath = args[0] ? path.resolve(args[0]) : incomingPath;
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Screen code text file not found: ${inputPath}`);
  }

  const chunks = parseChunks(normalizeInput(fs.readFileSync(inputPath, 'utf8')));
  const ndjson = decodeChunks(chunks);
  fs.mkdirSync(outDir, { recursive: true });
  const outputPath = path.resolve(outDir, `bandminton-collector-screen-${timestampForFile()}.ndjson`);
  fs.writeFileSync(outputPath, ndjson, 'utf8');
  convertToCsv(outputPath);

  console.log(`Read ${chunks.length} screen chunks`);
  console.log(`Wrote ${outputPath}`);
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}
