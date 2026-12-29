// JSON.parse validates syntax but discards earlier occurrences of the same key.
// Scan only validated JSON. Consume whole strings so punctuation inside a value
// never changes scope, and compare decoded keys (including Unicode escapes).
// Generated numeric fields are integer cents and positions. Inspect the
// original token because JSON.parse can round a fraction to an integer.
// Service units and identifiers remain strings, including decimal units.
export function parseSyntheticObject(bytes: Uint8Array, numbers: 'unsigned' | 'signed' | 'stripe-account' = 'unsigned'): Record<string, unknown> {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const payload: unknown = JSON.parse(text);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw Error('INVALID_SYNTHETIC_OBJECT');
  const integer = numbers !== 'unsigned' ? /^-?\d+$/ : /^\d+$/;
  let lastKey = '';
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*(:)?|-?\d[\d.eE+-]*/g)) {
    if (match[0] === '{') objects.push(new Set());
    else if (match[0] === '}') objects.pop();
    else if (match[1]) {
      const keys = objects.at(-1)!;
      const key = JSON.parse(match[0].slice(0, -1));
      if (keys.has(key)) throw Error('INVALID_SYNTHETIC_OBJECT');
      keys.add(key);
      lastKey = key;
    } else if (numbers === 'stripe-account' && lastKey === 'percent_ownership' &&
        /^\d{1,3}\.\d+$/.test(match[0]) && Number(match[0]) <= 100 &&
        /^\s*:\s*$/.test(text.slice(text.lastIndexOf('"', match.index) + 1, match.index))) {
      // Stripe represents this non-financial account attribute as a decimal.
      lastKey = '';
    } else if (!match[0].startsWith('"') && !integer.test(match[0])) {
      throw Error('INVALID_SYNTHETIC_OBJECT');
    }
  }
  return payload as Record<string, unknown>;
}
