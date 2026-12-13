/* Screenshot-only expo-splash-screen: the harness aliases the overlay itself, so
 * the native splash API is a pair of no-ops. */

export async function preventAutoHideAsync(): Promise<boolean> {
  return false;
}

export async function hideAsync(): Promise<boolean> {
  return true;
}
