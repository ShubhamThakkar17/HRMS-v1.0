// Small wording helpers shared by pages, emails and messages.

/** "1 day", "2 days", "0.5 day" → "0.5 days". Pass the plural when it is not the singular plus "s". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
