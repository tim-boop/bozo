/* The calendar providers the companion can read. */

export type Provider = 'google' | 'microsoft';

export const PROVIDERS: readonly Provider[] = ['google', 'microsoft'];

export function providerLabel(provider: Provider): string {
  return provider === 'microsoft' ? 'Microsoft' : 'Google';
}

export function accountKey(provider: Provider, accountId: string): string {
  return `${provider}:${accountId}`;
}
