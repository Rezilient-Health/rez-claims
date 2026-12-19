// Collect simultaneous polls before opening a database snapshot. A request
// arriving after the read starts must observe a fresh snapshot, even when
// another read for the same workspace is still in flight.
export function refreshReads<T>() {
  const waiting = new Map<string, Promise<T>>();
  return (key: string, read: () => Promise<T>) => {
    const existing = waiting.get(key);
    if (existing) return existing;
    const result = new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        waiting.delete(key);
        void Promise.resolve().then(read).then(resolve, reject);
      }, 20);
    });
    waiting.set(key, result);
    return result;
  };
}
