import { execFileSync } from 'node:child_process';
import { stripeSandbox } from '@rez-claims/integrations';

export const parameter = '/rez-claims/sandbox/stripe/rehearsal';

function readParameter() {
  return JSON.parse(
    execFileSync(
      'aws',
      [
        'ssm',
        'get-parameter',
        '--profile',
        'test-sso',
        '--region',
        'us-east-1',
        '--name',
        parameter,
        '--with-decryption',
        '--output',
        'json',
        '--no-cli-pager',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, maxBuffer: 32768 },
    ),
  ).Parameter;
}

function startApi(settings) {
  // Only pass the JSON to Compose for secret mounting. Never interpolate it in arguments.
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      'compose.yaml',
      '-f',
      'compose.stripe-ssm.yaml',
      '--profile',
      'app',
      'up',
      '-d',
      '--no-build',
      '--force-recreate',
      '--no-deps',
      'api',
    ],
    { env: { ...process.env, CLAIMS_SSM_REHEARSAL_JSON: JSON.stringify(settings) }, stdio: 'pipe' },
  );
}

// A staged key is sufficient here. The direct seller is bound separately in PostgreSQL.
export function merchantSecret(read = readParameter) {
  try {
    const row = read();
    if (row.Name === parameter && row.Type === 'SecureString') {
      const { key } = JSON.parse(row.Value);
      if (typeof key === 'string' && /^(sk|rk)_test_[a-zA-Z0-9]{12,}$/.test(key)) return key;
    }
  } catch {
    // Never forward CLI stderr or JSON errors that may contain a credential.
  }
  throw Error('Check test-sso access and the Stripe sandbox SecureString.');
}

export async function rehearsal(args, read = readParameter, send = fetch, start = startApi) {
  if (args.length !== 1 || !['check', 'start'].includes(args[0]))
    throw Error('Choose check or start.');
  let stage = 'Check test-sso access to the sandbox parameter.';
  try {
    const row = read();
    stage = 'Check the sandbox SecureString type, name and test settings.';
    if (row.Name !== parameter || row.Type !== 'SecureString' || typeof row.Value !== 'string')
      throw Error();
    const settings = JSON.parse(row.Value);
    if (
      !settings ||
      Object.keys(settings).some(
        (k) => !['account', 'reference', 'key', 'email', 'testBank'].includes(k),
      )
    )
      throw Error();
    const provider = stripeSandbox(settings, (url, options) => {
      if (
        typeof url !== 'string' ||
        !url.startsWith('https://api.stripe.com/v1/') ||
        (options?.method ?? 'GET') !== 'GET' ||
        options?.body != null ||
        options?.redirect !== 'error'
      )
        throw Error();
      return send(url, options);
    });
    stage = 'Check the connected recipient, transfers capability and test balance access.';
    const available = await provider.bank.availableCents();
    stage = 'Check transfer history access and the original test reference.';
    const transfer = await provider.bank.lookup({
      clientReference: provider.reference,
      amountCents: 100,
    });
    let result = transfer
      ? 'Existing transfer. Recover its receipt in Finance.'
      : available >= 100
        ? 'Test funds available.'
        : 'Insufficient test funds.';
    if (provider.payout) {
      stage = 'Check the connected test bank, payout permissions and balance.';
      const funds = await provider.payout.funds();
      const payout = transfer && (await provider.payout.lookup(transfer.bankReference));
      result += payout
        ? ' Existing payout. Review its status in Finance.'
        : funds >= 100
          ? ' Test bank verified.'
          : ' Test bank verified. Awaiting connected funds.';
    } else result += ' Transfer only.';
    if (args[0] === 'start') {
      stage = 'Check the local Docker API build and Compose configuration.';
      start(settings);
      result += ' API recreation requested. Verify sandbox mode in Finance.';
    }
    return result;
  } catch {
    throw Error(stage);
  }
}

if (import.meta.main) {
  try {
    console.log(await rehearsal(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
