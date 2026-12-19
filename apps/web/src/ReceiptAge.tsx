const choices = [
  ['', 'Any receipt age'],
  ['today', 'Received today'],
  ['1', '1+ days old'],
  ['3', '3+ days old'],
  ['7', '7+ days old'],
  ['30', '30+ days old'],
  ['unknown', 'Age unavailable'],
] as const;

// Use the same local dates shown in the Received column. Converting the
// calendar parts to UTC avoids 23- or 25-hour days changing the count.
function day(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function receiptAge(value: string | null, now: number) {
  const age = choices.find(([key]) => key === value)?.[0] ?? '';
  const today = day(new Date(now));
  function matches(received: string) {
    if (!age) return true;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(received);
    const date = new Date(dateOnly ? received + 'T12:00:00' : received);
    const days = (today - day(date)) / 86400000;
    if (!Number.isFinite(days) || days < 0 || (!dateOnly && date.getTime() > now))
      return age === 'unknown';
    return age === 'today' ? days === 0 : age !== 'unknown' && days >= Number(age);
  }
  return { age, matches };
}

export function ReceiptAge({
  age,
  change,
}: {
  age: string;
  change: (patch: { age: string }) => void;
}) {
  return (
    <select aria-label="Claim receipt age" value={age} onChange={(e) => change({ age: e.target.value })}>
      {choices.map(([value, label]) => (
        <option key={value} value={value}>{label}</option>
      ))}
    </select>
  );
}
