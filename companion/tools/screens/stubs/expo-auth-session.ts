/* Screenshot-only expo-auth-session: no account is ever signed in. */

export const ResponseType = {
  Code: 'code',
} as const;

export class AuthRequest {
  constructor(_options: unknown) {}

  async promptAsync(_options?: unknown): Promise<{ type: 'cancel' }> {
    return { type: 'cancel' };
  }
}
