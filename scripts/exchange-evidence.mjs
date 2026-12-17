import { LocalRuns, exchangeReport } from '@rez-claims/contracts';
try {
  const batch = process.argv[2];
  if (!batch || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(batch)) throw Error();
  const res = await fetch('http://127.0.0.1:4311/api/local-runs?batch=' + batch, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw Error();
  const [row] = LocalRuns.parse(await res.json());
  if (row?.id !== batch) throw Error();
  const report = exchangeReport(row);
  console.log(JSON.stringify(report, null, 2));
  if (report.issues.length) process.exitCode = 2;
} catch {
  console.error('Evidence unavailable. Check the S3 demo run ID and local API.');
  process.exitCode = 1;
}
