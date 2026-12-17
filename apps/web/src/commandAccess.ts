export function checkCommandAccess(status: number) {
  if (status === 401)
    throw Error('Your session changed or expired. Sign in again before continuing.');
  if (status === 403)
    throw Error(
      'Your role cannot perform this action on this run. Ask an administrator to check access.',
    );
}
