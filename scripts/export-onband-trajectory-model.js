const fs = require('fs');
const path = require('path');

function round(value) {
  return Math.round(Number(value || 0) * 10000) / 10000;
}

function compactCentroid(model) {
  if (!model) return null;
  return {
    featureNames: model.featureNames,
    normalization: (model.normalization || []).map((item) => ({
      mean: round(item.mean),
      std: round(item.std) || 1,
    })),
    classes: (model.classes || []).map((item) => ({
      label: item.label,
      centroid: (item.centroid || []).map(round),
      spread: round(item.spread),
    })),
    rejection: model.rejection,
  };
}

function compactModel(model) {
  const selectedFlat = model.selection === 'flat' || !model.hierarchy;
  return {
    v: model.v,
    type: model.type,
    trainedAt: model.trainedAt,
    selection: selectedFlat ? 'flat' : 'hierarchy',
    flat: selectedFlat ? compactCentroid(model.flat) : null,
    hierarchy: selectedFlat ? null : {
      height: compactCentroid(model.hierarchy.height),
      side: {
        overhead: compactCentroid(model.hierarchy.side.overhead),
        underhand: compactCentroid(model.hierarchy.side.underhand),
      },
    },
  };
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (!args[0]) throw new Error('Pass a trained bandminton trajectory model JSON file.');
  const sourcePath = path.resolve(args[0]);
  const targetPath = args[1]
    ? path.resolve(args[1])
    : path.resolve(__dirname, '..', 'src', 'common', 'trajectoryModel.js');
  const model = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  if (model.type !== 'bandminton.trajectory.v2') throw new Error('Expected a bandminton.trajectory.v2 model.');
  const text = `// Auto-generated from ${path.basename(sourcePath)}.\nmodule.exports = ${JSON.stringify(compactModel(model))}\n`;
  if (Buffer.byteLength(text, 'utf8') > 24576) throw new Error('Packed on-band model exceeds the 24 KB safety budget.');
  fs.writeFileSync(targetPath, text, 'utf8');
  console.log(`Packed ${targetPath} (${Buffer.byteLength(text, 'utf8')} bytes)`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}
