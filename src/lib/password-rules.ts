// Rules for personal passwords (pure, testable).

export const MIN_PASSWORD_LENGTH = 10;

/** What is wrong with a new password, or null when it is acceptable. */
export function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (pw.length > 200) return 'That is too long.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use letters and at least one number.';
  const local = email.split('@')[0]!.toLowerCase();
  if (local.length >= 3 && pw.toLowerCase().includes(local))
    return 'Do not use your email name in the password.';
  if (/^(.)\1+$/.test(pw) || ['password123', 'demo123demo', 'qwerty12345'].includes(pw.toLowerCase()))
    return 'That password is too easy to guess.';
  return null;
}

const WORDS = [
  'amber',
  'brook',
  'cedar',
  'delta',
  'ember',
  'fern',
  'grove',
  'harbor',
  'iris',
  'juniper',
  'kite',
  'lotus',
  'maple',
  'moss',
  'nova',
  'opal',
  'pine',
  'quartz',
  'river',
  'sage',
  'tidal',
  'umber',
  'vale',
  'willow',
];

/** A readable temporary password from 4 random bytes, e.g. "kite-7429-moss". */
export function tempPasswordFrom(bytes: Uint8Array): string {
  const w = (i: number) => WORDS[bytes[i]! % WORDS.length]!;
  const n = (((bytes[2]! << 8) | bytes[3]!) % 9000) + 1000;
  return `${w(0)}-${n}-${w(1)}`;
}
