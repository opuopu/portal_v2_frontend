/** Same rule as the backend: 8 characters at least, 72 bytes at most. Returns a message or null. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'That password is too long. Use 72 bytes or fewer.';
  return null;
}
