import { describe, expect, it } from 'vitest';
import { passwordProblem, tempPasswordFrom } from '@/lib/password-rules';

describe('password rules', () => {
  it('needs length, letters and a number, and not the email name', () => {
    expect(passwordProblem('short1', 'a@x.com')).toMatch(/at least 10/);
    expect(passwordProblem('onlyletterslong', 'a@x.com')).toMatch(/number/);
    expect(passwordProblem('shubham2026!x', 'shubham.thakkar@x.com')).toBeNull();
    expect(passwordProblem('shubham.thakkar99', 'shubham.thakkar@x.com')).toMatch(/email name/);
    expect(passwordProblem('Monsoon-river-42', 'hr@x.com')).toBeNull();
  });
  it('makes readable temporary passwords', () => {
    expect(tempPasswordFrom(new Uint8Array([10, 13, 1, 2]))).toMatch(/^[a-z]+-\d{4}-[a-z]+$/);
  });
});
