import { writeFileSync } from 'node:fs';
import { renderInventory } from './scenario-inventory.mjs';
writeFileSync(new URL('../docs/SCENARIO_INVENTORY.md', import.meta.url), renderInventory());
