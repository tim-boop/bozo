/* The notes archive, shaped for the heatmap and the sentence above it.
 * Pure: it reads timestamps and returns counts, so the screen never re-implements
 * a streak or a bucket boundary. */

export type HeatRange = '1w' | '1m' | '3m' | '6m' | '12m';

export const HEAT_RANGES: { id: HeatRange; label: string; title: string }[] = [
  { id: '1w', label: '1w', title: 'Last 7 days' },
  { id: '1m', label: '1m', title: 'Last month' },
  { id: '3m', label: '3m', title: 'Last 3 months' },
  { id: '6m', label: '6m', title: 'Last 6 months' },
  { id: '12m', label: '12m', title: 'Last 12 months' },
];

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function countsByDay(notes: { createdAtEpoch: number }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const d = new Date(note.createdAtEpoch * 1000);
    const key = dayKey(d);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Consecutive days with a note, ending today or yesterday. A day still in
 * progress should not break a streak that was alive at midnight. */
export function currentStreak(counts: Map<string, number>, now = new Date()): number {
  let cursor = startOfDay(now);
  if (!counts.get(dayKey(cursor))) cursor = addDays(cursor, -1);
  let streak = 0;
  while (counts.get(dayKey(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** The longest run of consecutive days with a note, ever. */
export function bestStreak(counts: Map<string, number>): number {
  const days = [...counts.keys()]
    .filter((k) => counts.get(k))
    .map((k) => {
      const [y, m, d] = k.split('-').map(Number);
      return Date.UTC(y, m - 1, d) / DAY_MS;
    })
    .sort((a, b) => a - b);

  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of days) {
    run = previous !== null && day - previous === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

/** A day's strength on the five-step scale, normalised to the busiest day in
 * view so a quiet week still shows contrast instead of five pale cells. */
export function heatLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (max <= 1) return 4;
  return (1 + Math.round(((count - 1) / (max - 1)) * 3)) as 1 | 2 | 3 | 4;
}

export interface HeatGrid {
  /** Week columns, oldest first. null is a day after today. */
  columns: (Date | null)[][];
  months: { index: number; label: string }[];
  width: number;
  cell: number;
  gap: number;
  labels: string[];
  /** 1w is one row; 1m is five rows of seven. */
  flat?: (Date | null)[];
}

export function heatGrid(range: HeatRange, now = new Date()): HeatGrid {
  const today = startOfDay(now);
  const conf =
    range === '1w'
      ? { weeks: 1, cell: 22, gap: 3 }
      : range === '1m'
        ? { weeks: 5, cell: 15, gap: 2 }
        : range === '3m'
          ? { weeks: 13, cell: 10, gap: 2 }
          : range === '6m'
            ? { weeks: 26, cell: 9, gap: 2 }
            : { weeks: 52, cell: 9, gap: 2 };

  if (range === '1w' || range === '1m') {
    const days = conf.weeks * 7;
    const first = addDays(today, -(days - 1));
    const flat: Date[] = Array.from({ length: days }, (_, i) => addDays(first, i));
    const columns: Date[][] = [];
    for (let row = 0; row < conf.weeks; row++) {
      columns.push(flat.slice(row * 7, row * 7 + 7));
    }
    return {
      columns,
      flat,
      months: [],
      width: 7 * (conf.cell + conf.gap) - conf.gap,
      cell: conf.cell,
      gap: conf.gap,
      labels: Array.from({ length: 7 }, (_, i) =>
        range === '1w'
          ? WEEKDAYS[(first.getDay() + i) % 7]!.slice(0, 2)
          : WEEKDAYS[(first.getDay() + i) % 7]!.slice(0, 1)
      ),
    };
  }

  /* Whole weeks, Sunday first, so every column is the same weekday. The current
   * week is partial: days after today are null and draw nothing. */
  const thisSunday = addDays(today, -today.getDay());
  const firstSunday = addDays(thisSunday, -(conf.weeks - 1) * 7);
  const columns: (Date | null)[][] = [];
  const months: { index: number; label: string }[] = [];
  let lastMonth = -1;

  for (let w = 0; w < conf.weeks; w++) {
    const week: (Date | null)[] = [];
    for (let d = 0; d < 7; d++) {
      const day = addDays(firstSunday, w * 7 + d);
      const future = day.getTime() > today.getTime();
      week.push(future ? null : day);
      if (!future && d === 0 && day.getMonth() !== lastMonth) {
        months.push({ index: w, label: MONTHS[day.getMonth()]! });
        lastMonth = day.getMonth();
      }
    }
    columns.push(week);
  }

  return {
    columns,
    months,
    width: conf.weeks * (conf.cell + conf.gap) - conf.gap,
    cell: conf.cell,
    gap: conf.gap,
    labels: [],
  };
}
