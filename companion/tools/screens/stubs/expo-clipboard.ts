/* Screenshot-only expo-clipboard: selection and copy never run in the harness. */

export async function setStringAsync(_text: string): Promise<boolean> {
  return true;
}
