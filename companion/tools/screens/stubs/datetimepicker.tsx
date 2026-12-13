/* Screenshot-only date picker. The Todoist screen is bundled but never opened. */

export const DateTimePickerAndroid = {
  open(_options?: unknown): void {},
  dismiss(): void {},
};

export default function DateTimePicker(): null {
  return null;
}
