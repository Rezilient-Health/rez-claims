import type { LabPlan, LabOpening } from '@rez-claims/contracts';
export const standard: LabPlan = {
  individual: 100000,
  family: 150000,
  memberBps: 2000,
  hsa: false,
};
export const high: LabPlan = { individual: 250000, family: 400000, memberBps: 2000, hsa: true };
export const initial: LabOpening[] = [
  { year: 2026, Subscriber: 60000, Dependent: 20000 },
  { year: 2027, Subscriber: 0, Dependent: 0 },
];
