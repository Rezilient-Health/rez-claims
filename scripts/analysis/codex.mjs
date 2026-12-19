import { execFile } from 'node:child_process';

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
function execute(command, args, options, prompt) {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, options, error => error ? reject(error) : resolve());
    child.stdin.on('error', reject);
    child.stdin.end(prompt);
  });
}

export const codex = { name: 'Codex CLI', complete };

export async function complete({ instructions, evidence, schema, signal }, run = execute) {
  const prompt = instructions + '\n' + JSON.stringify(evidence);
  const cwd = await mkdtemp(join(tmpdir(), 'claims-analysis-'));
  try {
    const shape = join(cwd, 'schema.json');
    const output = join(cwd, 'result.json');
    await writeFile(shape, JSON.stringify(schema));
    const env = Object.fromEntries(['HOME','PATH','USER','LANG','TMPDIR','CODEX_HOME']
      .filter(k => process.env[k]).map(k => [k, process.env[k]]));
    await run('codex', ['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check',
      '--sandbox','read-only','--disable','shell_tool','--output-schema',shape,
      '--output-last-message',output,'-'], {
      cwd, env, signal, timeout: 60000, killSignal:'SIGKILL', maxBuffer: 256 * 1024,
    }, prompt);
    const data = await readFile(output, 'utf8');
    if (data.length > 512) throw Error();
    return data;
  } catch {
    throw Error('analysis_unavailable');
  } finally {
    await rm(cwd, {recursive:true, force:true});
  }
}
