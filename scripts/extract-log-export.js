const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const outDir = path.resolve(root, 'outputs');

function timestampForFile() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

function parseExports(logText) {
  const exportsById = {};
  const lines = String(logText || '').split(/\r?\n/);
  const beginPattern = /BANDMINTON_EXPORT_BEGIN\s+([A-Z0-9]+)\s+chunks=(\d+)\s+chars=(\d+)/;
  const chunkPattern = /BANDMINTON_EXPORT_CHUNK\s+([A-Z0-9]+)\s+(\d+)\/(\d+)\s+([A-Za-z0-9+/=]+)/;
  const endPattern = /BANDMINTON_EXPORT_END\s+([A-Z0-9]+)/;
  const compactBeginPattern = /BMN1\s+B\s+([A-Z0-9]+)\s+(\d+)\s+(\d+)/;
  const compactChunkPattern = /BMN1\s+C\s+([A-Z0-9]+)\s+(\d+)\s+(\d+)\s+([A-Za-z0-9+/=]+)/;
  const compactEndPattern = /BMN1\s+E\s+([A-Z0-9]+)/;

  lines.forEach((line, lineIndex) => {
    let match = line.match(beginPattern) || line.match(compactBeginPattern);
    if (match) {
      const id = match[1];
      exportsById[id] = exportsById[id] || {
        id,
        total: Number(match[2]),
        chars: Number(match[3]),
        chunks: {},
        ended: false,
        firstLine: lineIndex + 1,
        lastLine: lineIndex + 1,
      };
      return;
    }

    match = line.match(chunkPattern);
    if (!match) {
      const compactMatch = line.match(compactChunkPattern);
      if (compactMatch) {
        match = [
          compactMatch[0],
          compactMatch[1],
          compactMatch[2],
          compactMatch[3],
          compactMatch[4],
        ];
      }
    }
    if (match) {
      const id = match[1];
      const index = Number(match[2]);
      const total = Number(match[3]);
      exportsById[id] = exportsById[id] || {
        id,
        total,
        chars: 0,
        chunks: {},
        ended: false,
        firstLine: lineIndex + 1,
        lastLine: lineIndex + 1,
      };
      exportsById[id].total = exportsById[id].total || total;
      exportsById[id].chunks[index] = match[4];
      exportsById[id].lastLine = lineIndex + 1;
      return;
    }

    match = line.match(endPattern) || line.match(compactEndPattern);
    if (match) {
      const id = match[1];
      exportsById[id] = exportsById[id] || {
        id,
        total: 0,
        chars: 0,
        chunks: {},
        ended: false,
        firstLine: lineIndex + 1,
        lastLine: lineIndex + 1,
      };
      exportsById[id].ended = true;
      exportsById[id].lastLine = lineIndex + 1;
    }
  });

  return Object.values(exportsById);
}

function isComplete(item) {
  if (!item || !item.total || !item.ended) return false;
  for (let i = 1; i <= item.total; i += 1) {
    if (!item.chunks[i]) return false;
  }
  return true;
}

function chooseExport(exportsFound) {
  const complete = exportsFound.filter(isComplete).sort((a, b) => b.lastLine - a.lastLine);
  if (complete.length) return complete[0];

  const summary = exportsFound
    .map((item) => {
      const count = Object.keys(item.chunks || {}).length;
      return `${item.id}: chunks ${count}/${item.total || '?'}, ended=${item.ended}`;
    })
    .join('\n');
  throw new Error(`No complete Bandminton export found in log.\n${summary || 'No export markers found.'}`);
}

function decodeExport(item) {
  let encoded = '';
  for (let i = 1; i <= item.total; i += 1) {
    encoded += item.chunks[i];
  }
  const text = Buffer.from(encoded, 'base64').toString('utf8');
  const records = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!records.length) throw new Error('Decoded export is empty.');
  records.forEach((line, index) => {
    const record = JSON.parse(line);
    const streamType = /^segment_(start|chunk|end)$/.test(record.type || '');
    if (!Array.isArray(record.samples) && !streamType) {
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
  const logPath = args[0] ? path.resolve(args[0]) : path.resolve(outDir, 'incoming', 'XiaomiFit.main.log');
  if (!fs.existsSync(logPath)) {
    throw new Error(`Log file not found: ${logPath}`);
  }

  const logText = fs.readFileSync(logPath, 'utf8');
  const exportsFound = parseExports(logText);
  const selected = chooseExport(exportsFound);
  const ndjson = decodeExport(selected);

  fs.mkdirSync(outDir, { recursive: true });
  const outputPath = path.resolve(outDir, `bandminton-collector-log-${timestampForFile()}.ndjson`);
  fs.writeFileSync(outputPath, ndjson, 'utf8');
  convertToCsv(outputPath);

  console.log(`Extracted export ${selected.id}`);
  console.log(`Wrote ${outputPath}`);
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
  parseExports,
  chooseExport,
  decodeExport,
};
