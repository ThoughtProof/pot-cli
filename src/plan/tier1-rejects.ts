import type { StepEvaluation } from './graded-support-evaluator.js';

export function hasTier1RejectFields(ev: StepEvaluation): boolean {
  return ev.score === 0 && ev.tier === 'none' && ev.predicate === 'unsupported' &&
    ev.quote === null && ev.quote_to_criterion_mapping === null && ev.abstain_if_uncertain === false &&
    ev.quote_location?.line_start === null && ev.quote_location.line_end === null &&
    ev.quote_location.char_offset_start === null && ev.quote_location.char_offset_end === null &&
    ev.quote_location.turn === null;
}

// Private to one evaluation: model output is never registered here.
export class Tier1Rejects {
  private readonly byStep = new Map<string, StepEvaluation>();

  register(reject: StepEvaluation): void {
    this.byStep.set(reject.step_id, reject);
  }

  ownsReject(ev: StepEvaluation): boolean {
    return this.byStep.get(ev.step_id) === ev && hasTier1RejectFields(ev);
  }

  select(id: string, modelResult?: StepEvaluation): StepEvaluation | undefined {
    const reject = this.byStep.get(id);
    return reject && this.ownsReject(reject) ? reject : modelResult;
  }
}
