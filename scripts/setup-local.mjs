import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
const root = new URL('../', import.meta.url);
for (const area of ['inbound', 'archive', 'outbound']) {
  await mkdir(new URL(`.local/exchange/${area}/`, root), { recursive: true, mode: 0o700 });
}
try { await copyFile(new URL('.env.example', root), new URL('.env', root), constants.COPYFILE_EXCL); }
catch (error) { if (error.code !== 'EEXIST') throw new Error('LOCAL_SETUP_FAILED'); }
try { await writeFile(new URL('.local/exchange/inbound/synthetic-smoke.txt', root), 'SYNTHETIC TRANSPORT CHECK — NOT X12\n', { flag: 'wx', mode: 0o600 }); }
catch (error) { if (error.code !== 'EEXIST') throw new Error('LOCAL_SETUP_FAILED'); }
console.info('Local synthetic environment ready. Existing files were preserved.');
