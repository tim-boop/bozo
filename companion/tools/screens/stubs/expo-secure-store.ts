/* Screenshot-only expo-secure-store: there are no credentials to read. */

export async function getItemAsync(_key: string): Promise<string | null> {
  return null;
}

export async function setItemAsync(_key: string, _value: string): Promise<void> {}

export async function deleteItemAsync(_key: string): Promise<void> {}
