import { writeFileSync } from 'node:fs';
import { workflows } from '../apps/api/dist/workflows.js';
import { renderInventory } from './scenario-inventory.mjs';
import { workflowIndex } from './workflow-index.mjs';

const index = workflowIndex(await workflows());
writeFileSync(new URL('../docs/SCENARIO_INVENTORY.md', import.meta.url), renderInventory());
writeFileSync(new URL('../docs/WORKFLOW_INDEX.md', import.meta.url), index);
