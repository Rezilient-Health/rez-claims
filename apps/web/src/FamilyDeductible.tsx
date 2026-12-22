import type { LabPlan } from '@rez-claims/contracts';
import { money } from './demoModel.js';

export type FamilyDesign = NonNullable<LabPlan['design']>;

export function FamilyDeductible({
  design,
  change,
}: {
  design: FamilyDesign;
  change: (value: FamilyDesign) => void;
}) {
  return (
    <label>
      Family deductible
      <select
        value={design}
        onChange={(e) => change(e.target.value === 'AGGREGATE' ? 'AGGREGATE' : 'EMBEDDED')}
      >
        <option value="EMBEDDED">Embedded</option>
        <option value="AGGREGATE">Aggregate</option>
      </select>
    </label>
  );
}

export function PlanTerms({ plan }: { plan: LabPlan }) {
  return (
    <p>
      {plan.design === 'AGGREGATE'
        ? money(plan.family) + ' shared family limit'
        : money(plan.individual) + ' individual · ' + money(plan.family) + ' family'}
      {' · '}
      {plan.memberBps / 100}% member coinsurance
    </p>
  );
}
