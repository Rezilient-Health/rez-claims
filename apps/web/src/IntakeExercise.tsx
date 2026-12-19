import { useMutation, useQuery } from '@tanstack/react-query';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';

const path = '/api/intake-exercise';
async function status(response: Response) {
  if (!response.ok) throw Error('Unavailable');
  const { state, attempt } = await response.json();
  if (!['idle', 'queued', 'staged', 'blocked'].includes(state)) throw Error('Unavailable');
  if (!Number.isSafeInteger(attempt) || attempt < 0) throw Error('Unavailable');
  return { attempt: Number(attempt), state: state as 'idle' | 'queued' | 'staged' | 'blocked' };
}

export function IntakeExercise({ refresh }: { refresh: () => void }) {
  const { read } = useWorkspaceEvidence();
  const submit = useWorkspaceSubmit();
  const query = useQuery({
    queryKey: ['intake-exercise'],
    queryFn: async ({ signal }) => status(await read(path, { signal })),
    retry: false,
    refetchInterval: (q) => q.state.data?.state === 'queued' ? 3000 : false,
  });
  const request = useMutation({
    mutationFn: async (retry?: number) => status(await submit(path, {
      method: 'POST', headers: {
        'x-synthetic-run': '1',
        ...(retry ? { 'x-intake-retry': String(retry) } : {}),
      },
    })),
    retry: false,
    onSettled: async () => { await query.refetch(); refresh(); },
  });
  if (query.isLoading) return null;
  const failed = query.isError || (request.isError && query.data?.state === 'idle');
  const current = query.data;
  const blocked = current?.state === 'blocked';
  const waiting = query.data?.state === 'queued' || query.data?.state === 'staged';
  return (
    <section className="intake-exercise panel" aria-label="Intake example">
      <div>
        <strong>Test 837 intake</strong>
        <p role="status">
          {failed ? 'Could not confirm the request. Check the worker status and refresh.'
            : blocked ? 'The worker could not stage all four files. Check the local inbound folder for conflicting files before retrying.'
            : query.data?.state === 'queued' ? 'Waiting for the local worker to stage four sample files.'
            : query.data?.state === 'staged' ? 'Four files staged. Waiting for the worker to archive and compare them.'
            : 'Create four local test files to compare a repeat submission, a changed claim and a new control number. No payments or partner messages.'}
        </p>
      </div>
      {!failed && current?.state === 'staged' && (
        <button className="claim-button" disabled={request.isPending}
          onClick={() => request.mutate(current.attempt)}>Restage missing files</button>
      )}
      {waiting || failed
        ? <button className="claim-button" onClick={() => { request.reset(); void query.refetch(); refresh(); }}>Refresh status</button>
        : <button className="claim-button" disabled={request.isPending} onClick={() => request.mutate()}>
            {request.isPending ? 'Requesting…' : blocked ? 'Retry intake example' : 'Run intake example'}
          </button>}
    </section>
  );
}
