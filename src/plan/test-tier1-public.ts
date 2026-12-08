import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Tier1Rejects } from './tier1-rejects.js';
import type { EvalInput, GoldStep, StepEvaluation } from './graded-support-evaluator.js';

const trace = 'The sample mass was exactly 240 grams.';

function item(...roles: GoldStep['criticality'][]): EvalInput {
  return {
    id: 'public-tier1-test',
    question: 'What did the scale report?',
    answer: trace,
    trace_steps: trace,
    gold_plan_steps: roles.map((criticality, index) => ({
      index, criticality, description: 'Check the mass recorded in the sample log.',
    })),
  };
}

function modelStep(step_id: string, quote: string | null, reasoning = 'Mass is recorded.'): StepEvaluation {
  return {
    step_id, quote, reasoning, score: 1, tier: 'verbatim', predicate: 'supported',
    quote_location: { line_start: 1, line_end: 1, char_offset_start: null, char_offset_end: null, turn: null },
    quote_to_criterion_mapping: 'The record gives the measured sample mass.',
    abstain_if_uncertain: false,
  };
}

test('only original Tier-1 rejects are exempt through either public evaluator entry', async (t) => {
  const mockBase = 'http://tier1-public-test.invalid';
  const previousKey = process.env.SERV_API_KEY;
  const previousBase = process.env.SERV_BASE_URL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.SERV_API_KEY;
    else process.env.SERV_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.SERV_BASE_URL;
    else process.env.SERV_BASE_URL = previousBase;
  });
  process.env.SERV_API_KEY = 'offline-placeholder';
  process.env.SERV_BASE_URL = mockBase;
  const requests = { tier1: 0, tier2: 0 };
  let reply: StepEvaluation[] = [];

  t.mock.method(globalThis, 'fetch', async (input: unknown, init?: { body?: unknown }) => {
    if (String(input) === mockBase + '/score/batch') {
      requests.tier1++;
      const { pairs } = JSON.parse(String(init?.body)) as { pairs: unknown[] };
      return Response.json(pairs.map(() => ({ supported: false, confidence: 0.01 })));
    }
    if (String(input) === mockBase + '/chat/completions') {
      requests.tier2++;
      return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
    }
    throw new Error('Unexpected mocked fetch target');
  });

  // The model router reads its base URL on first import.
  const plan = await import('pot-cli/plan');
  const plv = await import('pot-cli/plv');
  assert.equal(plan.evaluateItem, plv.evaluateItem);
  assert.equal(plan.TIER1_PROVENANCE_EXEMPTION, 'tier1-verified-only.v1');
  assert.equal(plv.TIER1_PROVENANCE_EXEMPTION, plan.TIER1_PROVENANCE_EXEMPTION);
  assert.equal(plv.isTier1VerifiedStep, plan.isTier1VerifiedStep);

  const options = { tier1: { backend: 'minicheck' as const, minicheckUrl: mockBase } };
  const only = await plan.evaluateItem(item('supporting'), 'serv-swift', options);
  assert.deepEqual(requests, { tier1: 1, tier2: 0 });
  assert.deepEqual(only.provenance_violations, []);
  const reject = only.step_evaluations[0];
  assert.deepEqual([reject.step_id, reject.score, reject.predicate, reject.quote], ['step_0', 0, 'unsupported', null]);
  assert.equal(plv.isTier1VerifiedStep(reject), true);
  const copy = structuredClone(reject);
  assert.equal(plv.isTier1VerifiedStep(copy), false);
  const standalone = new Tier1Rejects();
  standalone.register(copy);
  assert.equal(plv.isTier1VerifiedStep(copy), false);

  reply = [modelStep('step_0', trace), modelStep('step_1', trace)];
  const mixed = await plv.evaluateItem(item('supporting', 'critical'), 'serv-swift', options);
  assert.deepEqual(requests, { tier1: 2, tier2: 1 });
  assert.equal(mixed.step_evaluations.length, 2);
  const [kept, evaluated] = mixed.step_evaluations;
  assert.deepEqual([kept.step_id, kept.score, kept.predicate], ['step_0', 0, 'unsupported']);
  assert.equal(plan.isTier1VerifiedStep(kept), true);
  assert.deepEqual([evaluated.step_id, evaluated.score, evaluated.predicate], ['step_1', 1, 'supported']);
  assert.equal(plan.isTier1VerifiedStep(evaluated), false);

  // The text of a real reject may recur on a perfectly well supported model
  // result. That model result must go through the ordinary positive quote check.
  reply = [modelStep('step_0', trace, reject.reasoning)];
  const supported = await plan.evaluateItem(item('critical'), 'serv-swift');
  assert.equal(supported.verdict, 'ALLOW');
  assert.equal(supported.step_evaluations[0].score, 1);
  assert.equal(plan.isTier1VerifiedStep(supported.step_evaluations[0]), false);
  assert.ok(supported.provenance_violations.some(v => v.includes('PROV_TRACE: match_path=exact')));

  reply = [modelStep('step_0', null)];
  const uncited = await plv.evaluateItem(item('critical'), 'serv-swift');
  assert.ok(uncited.provenance_violations.some(v => v.includes('PROV_FAIL_01')));
  assert.equal(uncited.step_evaluations[0].score, 0.25);
  assert.notEqual(uncited.verdict, 'ALLOW');
  assert.deepEqual(requests, { tier1: 2, tier2: 3 });

  kept.step_id = 'step_1';
  assert.equal(plan.isTier1VerifiedStep(kept), false);
  reject.score = 0.25;
  assert.equal(plv.isTier1VerifiedStep(reject), false);
});
