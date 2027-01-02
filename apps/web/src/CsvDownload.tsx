import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import { useState, useLayoutEffect, useRef } from 'react';

type Props = {
  path: string;
  confirmation?: { body: string; checked: boolean; onComplete: (headers: Headers) => void };
  filename: string;
  expected?: string;
  pdfSource?: string;
  preview?: { agreement: string; version: string };
  validate?: (contents: string, response: Headers, blob: Blob) => boolean | Promise<boolean>;
  label: string;
  className?: string;
  notify: (message: string) => void;
  refresh: () => void;
};

// Replacing the selection cancels any response still in transit.
export function CsvDownload(props: Props) {
  return <DownloadButton key={JSON.stringify([props.path, props.preview])} {...props} />;
}

function DownloadButton({
  confirmation,
  path,
  filename,
  label,
  notify,
  refresh,
  expected,
  pdfSource,
  preview,
  validate,
  className,
}: Props) {
  const submit = useWorkspaceSubmit();
  const { read, confirm } = useWorkspaceEvidence();
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function download() {
    if (pending.current || (confirmation && !confirmation.checked)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    notify('');
    try {
      const pdfVersion = pdfSource && Array.from(new Uint8Array(
        await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pdfSource))
      ), b=>b.toString(16).padStart(2,'0')).join('');
      const res = confirmation
        ? await submit(path, {
            signal: controller.signal,
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
            body: confirmation.body,
          })
        : await read(path, {
            signal: controller.signal,
            headers: pdfVersion ? {'X-Report-Version':pdfVersion} : preview && {
              'X-Report-Agreement': preview.agreement,
              'X-Report-Version': preview.version,
            },
          });
      if (controller.signal.aborted) return;
      if (res.status === 503 && path.startsWith('/api/payment-')) {
        notify('Payment records could not be loaded. No file was downloaded. Try again shortly.');
        return;
      }
      if (
        !res.ok ||
        res.headers.get('content-disposition') !== 'attachment; filename="' + filename + '"' ||
        !res.headers.get('content-type')?.startsWith(pdfVersion ? 'application/pdf' : 'text/csv') ||
        (pdfVersion && res.headers.get('X-Report-Version') !== pdfVersion)
      ) {
        notify(
          res.status === 412
            ? 'The report changed. Review the refreshed evidence before downloading again.'
            : 'Download unavailable. Check your access and the latest report.',
        );
        refresh();
        return;
      }
      if (preview && (res.headers.get('X-Report-Agreement') !== preview.agreement ||
        res.headers.get('X-Report-Version') !== preview.version)) {
        notify('Reporting scope changed. Review the refreshed agreement before downloading again.');
        refresh();
        return;
      }
      const blob = await res.blob();
      if (controller.signal.aborted) return;
      if (expected !== undefined || validate) {
        const contents = await blob.text();
        if (controller.signal.aborted) return;
        const valid = !validate || await validate(contents, res.headers, blob);
        if (controller.signal.aborted) return;
        if (!valid) {
          notify("History changed. Refresh and confirm the selected claim again.");
          refresh();
          return;
        }
        if (expected !== undefined && contents !== expected) {
          notify('The report changed. Review the refreshed totals before downloading again.');
          refresh();
          return;
        }
      }
      await confirm(controller.signal);
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      confirmation?.onComplete(res.headers);
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      if (!controller.signal.aborted)
        notify('Download interrupted. Check your connection and try again.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <button
      className={className ?? 'link'}
      disabled={busy || confirmation?.checked === false}
      onClick={download}
    >
      {busy ? (confirmation ? 'Checking history…' : 'Checking totals…') : label}
    </button>
  );
}
