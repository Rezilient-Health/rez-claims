import {
  immediateCommand,
  useWorkspaceEvidence,
  useWorkspaceSubmit,
  saveDirectoryChange,
} from './commandAccess.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmployerChange, EmployerDirectory } from '@rez-claims/contracts';

export function useEmployerDirectory(
  saved: (change: EmployerChange) => void,
  failed: (message: string) => void,
) {
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const key = ['operations', 'employers'];
  const { read: readEvidence } = useWorkspaceEvidence();
  const directory = useQuery({
    queryKey: key,
    queryFn: async () => {
      const response = await readEvidence('/api/employers');
      if (response.status === 409) throw Error('employer_history');
      if (!response.ok) throw Error();
      return EmployerDirectory.parse(await response.json());
    },
    retry: false,
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (change: EmployerChange) => {
      const res = await saveDirectoryChange(submitAction, 'operations', change);
      if (res.status === 409 && (await res.json()).reason === 'employer_history') {
        await client.invalidateQueries({ queryKey: key });
        throw Error('Verify employer history before saving.');
      }
      if (!res.ok)
        throw Error(
          res.status === 409
            ? 'Save conflict. Check for a duplicate group, overlapping dates or a plan without a route for the whole period. Refresh and verify the history.'
            : 'Unable to save. Check your administrator session.',
        );
    },
    onSuccess: async (_, change) => {
      saved(change);
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['operations', 'patients'] }),
      ]);
    },
    onError: (e) => failed(e.message),
  });
  return { directory, save };
}
