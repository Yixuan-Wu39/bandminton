const assert = require('assert');
const { assessReadiness } = require('../scripts/check-ml-readiness');

function model(counts, accuracy = 0.75) {
  return {
    summary: {
      examples: Object.values(counts).reduce((sum, value) => sum + value, 0),
    },
    classes: Object.keys(counts).map((label) => ({
      label,
      labelName: label,
      count: counts[label],
    })),
    evaluation: {
      evaluated: Object.values(counts).reduce((sum, value) => sum + value, 0),
      accuracy,
      confusion: {},
    },
    warnings: [],
  };
}

const promising = assessReadiness(
  model({
    forehand_overhead: 20,
    backhand_overhead: 20,
    forehand_underhand: 20,
    backhand_underhand: 20,
  }, 0.78)
);

assert.strictEqual(promising.verdict, 'ml_promising');
assert.strictEqual(promising.recommendation, 'continue_ml');

const weak = assessReadiness(
  model({
    forehand_overhead: 20,
    backhand_overhead: 20,
    forehand_underhand: 20,
    backhand_underhand: 20,
  }, 0.42)
);

assert.strictEqual(weak.verdict, 'ml_weak');
assert.strictEqual(weak.recommendation, 'use_rule_weighting_first');

const missing = assessReadiness(
  model({
    forehand_overhead: 20,
    backhand_overhead: 20,
  }, 0.9)
);

assert.strictEqual(missing.verdict, 'not_ready');
assert(missing.missingLabels.includes('forehand_underhand'));

console.log('ml readiness tests passed');
