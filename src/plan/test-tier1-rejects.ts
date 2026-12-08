import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tier1Rejects } from './tier1-rejects.js';
import type { StepEvaluation } from './graded-support-evaluator.js';

function fixture(): StepEvaluation {
  return { step_id: 'step_1', score: 0, tier: 'none', predicate: 'unsupported',
    reasoning: 'test fixture', abstain_if_uncertain: false, quote: null,
    quote_to_criterion_mapping: null, quote_location: { line_start: null, line_end: null,
      char_offset_start: null, char_offset_end: null, turn: null } };
}

test('only the original reject in this evaluation is exempt', () => {
  const registry = new Tier1Rejects(), original = fixture();
  registry.register(original);
  assert.ok(registry.ownsReject(original));
  assert.equal(registry.ownsReject(structuredClone(original)), false);
  assert.equal(new Tier1Rejects().ownsReject(original), false);
});
test('original must still be a reject when selected and checked', () => {
  const registry = new Tier1Rejects(), original = fixture();
  registry.register(original); original.score = 0.25;
  assert.equal(registry.ownsReject(original), false);
  assert.equal(registry.select(original.step_id), undefined);
});
test('same-ID model result cannot replace an intact Tier-1 rejection', () => {
  const registry = new Tier1Rejects(), original = fixture(), model = fixture();
  registry.register(original);
  assert.equal(registry.select(original.step_id, model), original);
  const other = { ...model, step_id: 'step_2' };
  assert.equal(registry.select(other.step_id, other), other);
  assert.equal(registry.ownsReject(other), false);
});
