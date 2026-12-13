import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/* tailwind-merge knows the built-in sizes but not `text-display`/`text-hero`.
 * Without them it treats `text-display` as a colour and keeps `text-base`. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-family': [
        {
          font: [
            'sans',
            'sans-md',
            'sans-sb',
            'sans-bd',
            'display',
            'display-md',
            'mono',
            'mono-md',
            'mono-bd',
            'tech',
            'tech-md',
            'tech-bd',
          ],
        },
      ],
      'font-size': [{ text: ['display', 'hero'] }],
    },
  },
});

/** Merge conditional class strings, last-wins on conflicting Tailwind utilities. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
