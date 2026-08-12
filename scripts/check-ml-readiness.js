const fs = require('fs');
const path = require('path');
const { LABELS, runPipeline } = require('./run-ml-pipeline');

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
    if (!options.manifestPath) options.manifestPath = path.resolve(arg);
  }

  if (!options.manifestPath) {
    options.manifestPath = path.resolve(__dirname, '..', 'outputs', 'incoming', 'training-manifest.json');
  }
  if (!options.runId) options.runId = `check-${compactTimestamp()}`;
  return options;
}

function countByLabel(model) {
  const out = {};
  Object.keys(LABELS).forEach((label) => {
    out[label] = {
      label,
      labelName: LABELS[label].labelName,
      count: 0,
    };
  });
  model.classes.forEach((item) => {
    if (!out[item.label]) {
      out[item.label] = {
        label: item.label,
        labelName: item.labelName || item.label,
        count: 0,
      };
    }
    out[item.label].count = item.count || 0;
  });
  return out;
}

function minimumClassCount(counts) {
  return Math.min(...Object.keys(LABELS).map((label) => counts[label] ? counts[label].count : 0));
}

function assessReadiness(model) {
  const counts = countByLabel(model);
  const presentLabels = Object.keys(LABELS).filter((label) => counts[label] && counts[label].count > 0);
  const missingLabels = Object.keys(LABELS).filter((label) => !counts[label] || counts[label].count <= 0);
  const minCount = minimumClassCount(counts);
  const examples = model.summary && model.summary.examples ? model.summary.examples : 0;
  const evaluation = model.evaluation || {};
  const accuracy = Number(evaluation.accuracy || 0);
  const macroF1 = Number(evaluation.macroF1 === undefined ? accuracy : evaluation.macroF1 || 0);
  const evaluated = Number(evaluation.evaluated || 0);
  const warnings = [];

  if (missingLabels.length) {
    warnings.push(`缺少类别：${missingLabels.map((label) => LABELS[label].labelName).join('、')}`);
  }
  if (minCount < 5) {
    warnings.push('每一类至少需要 5 个检测出的单拍窗口，才能做通道冒烟测试。');
  } else if (minCount < 15) {
    warnings.push('每一类少于 15 个单拍窗口，当前指标只能作为粗略信号。');
  } else if (minCount < 30) {
    warnings.push('每一类少于 30 个单拍窗口，泛化能力仍需继续采集验证。');
  }
  if (evaluated < Math.max(1, Math.floor(examples * 0.8))) {
    warnings.push('验证跳过了过多单拍，请补充更均衡的数据。');
  }

  let verdict = 'not_ready';
  let recommendation = 'collect_more';
  if (presentLabels.length >= 4 && minCount >= 15 && evaluated >= Math.floor(examples * 0.8) && macroF1 >= 0.7) {
    verdict = 'ml_promising';
    recommendation = 'continue_ml';
  } else if (presentLabels.length >= 4 && minCount >= 5 && macroF1 >= 0.55) {
    verdict = 'smoke_pass';
    recommendation = 'collect_more_then_ml';
  } else if (presentLabels.length >= 4 && minCount >= 15 && macroF1 < 0.55) {
    verdict = 'ml_weak';
    recommendation = 'use_rule_weighting_first';
  }

  return {
    verdict,
    recommendation,
    counts,
    presentLabels,
    missingLabels,
    minCount,
    examples,
    evaluated,
    accuracy,
    macroF1,
    warnings,
  };
}

function confusionMarkdown(confusion) {
  const labels = Object.keys(LABELS);
  const header = ['实际 \\ 预测'].concat(labels.map((label) => LABELS[label].labelName));
  const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
  labels.forEach((actual) => {
    const row = [LABELS[actual].labelName];
    labels.forEach((predicted) => {
      row.push(String((confusion && confusion[actual] && confusion[actual][predicted]) || 0));
    });
    lines.push(`| ${row.join(' | ')} |`);
  });
  return lines.join('\n');
}

function writeReport(result, assessment) {
  const root = path.resolve(__dirname, '..');
  const reportDir = path.resolve(root, 'outputs', 'reports', result.runId);
  const jsonPath = path.resolve(reportDir, 'ml-readiness.json');
  const mdPath = path.resolve(reportDir, 'ml-readiness.md');
  fs.mkdirSync(reportDir, { recursive: true });

  const countLines = Object.keys(LABELS).map((label) => {
    const item = assessment.counts[label];
    return `- ${item.labelName}: ${item.count}`;
  });
  const warnings = assessment.warnings.concat(result.model.warnings || []);
  const warningLines = warnings.length ? warnings.map((warning) => `- ${warning}`) : ['- 无'];
  const evaluations = result.model.evaluations || {};
  const selectionLines = [
    `- 自动选择：${result.model.selection === 'flat' ? '直接四分类' : '两级分类'}`,
  ];
  if (evaluations.flat) {
    selectionLines.push(`- 直接四分类：准确率 ${(Number(evaluations.flat.accuracy || 0) * 100).toFixed(1)}%，宏平均 F1 ${(Number(evaluations.flat.macroF1 || 0) * 100).toFixed(1)}%`);
  }
  if (evaluations.hierarchy) {
    selectionLines.push(`- 两级分类：准确率 ${(Number(evaluations.hierarchy.accuracy || 0) * 100).toFixed(1)}%，宏平均 F1 ${(Number(evaluations.hierarchy.macroF1 || 0) * 100).toFixed(1)}%`);
  }

  const md = [
    '# Bandminton 机器学习就绪报告',
    '',
    `批次：${result.runId}`,
    `结论：${assessment.verdict}`,
    `建议：${assessment.recommendation}`,
    `训练单拍：${assessment.examples}`,
    `参与验证：${assessment.evaluated}`,
    `验证方式：${result.model.evaluation.mode || 'unknown'}`,
    `准确率：${(assessment.accuracy * 100).toFixed(1)}%`,
    `宏平均 F1：${(assessment.macroF1 * 100).toFixed(1)}%`,
    '',
    '## 类别数量',
    '',
    ...countLines,
    '',
    '## 注意事项',
    '',
    ...warningLines,
    '',
    '## 模型选择',
    '',
    ...selectionLines,
    '',
    '## 混淆矩阵',
    '',
    confusionMarkdown(result.model.evaluation.confusion),
    '',
    '## 输出文件',
    '',
    `- 清洗后的数据：${result.combinedPath}`,
    `- 单拍特征表：${result.featurePath}`,
    `- 训练模型：${result.modelPath}`,
    `- 解析后的清单：${result.resolvedManifestPath}`,
  ].join('\n');

  fs.writeFileSync(jsonPath, `${JSON.stringify({ assessment, result: {
    runId: result.runId,
    combinedPath: result.combinedPath,
    resolvedManifestPath: result.resolvedManifestPath,
    featurePath: result.featurePath,
    modelPath: result.modelPath,
  } }, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, `${md}\n`, 'utf8');
  return { jsonPath, mdPath };
}

function runCheck(manifestPath, runId) {
  const result = runPipeline(manifestPath, runId);
  const assessment = assessReadiness(result.model);
  const report = writeReport(result, assessment);
  return {
    result,
    assessment,
    report,
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const check = runCheck(options.manifestPath, options.runId);
  const assessment = check.assessment;

  console.log(`Run: ${check.result.runId}`);
  console.log(`Verdict: ${assessment.verdict}`);
  console.log(`Recommendation: ${assessment.recommendation}`);
  console.log(`Examples: ${assessment.examples}`);
  console.log(`Classes: ${Object.keys(LABELS).map((label) => `${LABELS[label].labelName}:${assessment.counts[label].count}`).join(', ')}`);
  console.log(`Validation accuracy: ${(assessment.accuracy * 100).toFixed(1)}% (${check.result.model.evaluation.correct}/${assessment.evaluated})`);
  console.log(`Macro F1: ${(assessment.macroF1 * 100).toFixed(1)}%`);
  assessment.warnings.concat(check.result.model.warnings || []).forEach((warning) => console.log(`Warning: ${warning}`));
  console.log(`Report: ${check.report.mdPath}`);
  console.log(`Model: ${check.result.modelPath}`);
}

try {
  if (require.main === module) main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

module.exports = {
  assessReadiness,
  runCheck,
};
