/* Turning a transcript into a task. Pure, so the exact wording is testable
 * without a phone or a Todoist account. */

import type { VoiceNote } from '../../notes/types.ts';

/* Long enough for a real first thought, short enough to survive a task list. */
const CONTENT_MAX = 120;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The task's title: the first spoken line, capped at a word boundary. */
export function taskContent(transcript: string): string {
  const first =
    transcript
      .trim()
      .split(/\r?\n/)
      .find((line) => line.trim()) ?? '';
  return cap(first.trim(), CONTENT_MAX);
}

/** The full transcript only when the title does not already contain it, plus
 *  enough provenance to find the note again. */
export function taskDescription(
  note: Pick<VoiceNote, 'transcript' | 'createdAtEpoch' | 'durationMs'>
): string {
  const transcript = note.transcript.trim();
  const provenance = `From bozo · ${stamp(note.createdAtEpoch)} · ${length(note.durationMs)}`;
  return transcript === taskContent(transcript) ? provenance : `${transcript}\n\n${provenance}`;
}

/** A stable, human-readable upload name. The note id keeps two notes in the
 *  same minute from sharing one. */
export function audioFileName(note: Pick<VoiceNote, 'createdAtEpoch' | 'deviceNoteId'>): string {
  const d = new Date(note.createdAtEpoch * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `bozo-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(
    d.getHours()
  )}${pad(d.getMinutes())}-${note.deviceNoteId}.wav`;
}

export function audioComment(note: Pick<VoiceNote, 'durationMs'>): string {
  return `Audio recording · ${length(note.durationMs)}`;
}

export interface QuickAddConfig {
  projectName: string | null;
  projectInbox: boolean;
  sectionName: string | null;
}

/** The Quick Add text: the spoken first line plus the configured destination.
 *  Dates are parsed here; description/labels/priority are applied later. */
export function quickAddText(note: Pick<VoiceNote, 'transcript'>, config: QuickAddConfig): string {
  const title = taskContent(note.transcript);
  const tokens: string[] = [];

  if (!config.projectInbox && config.projectName) {
    tokens.push(`#${escapeToken(config.projectName)}`);
    if (config.sectionName) tokens.push(`/${escapeToken(config.sectionName)}`);
  }

  return `${title}${tokens.length ? ` ${tokens.join(' ')}` : ''}`;
}

function escapeToken(value: string): string {
  return value.replace(/([\\\s])/g, '\\$1');
}

/** Split the settings field into unique, trimmed label names. */
export function parseLabels(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(',')) {
    const label = part.trim();
    if (label) seen.add(label);
  }
  return Array.from(seen).slice(0, 20);
}

/** 1m, 2m, 4m ... capped at 1h. */
export function retryDelayMs(attempts: number): number {
  const n = Math.max(1, Math.min(7, Math.floor(attempts)));
  return Math.min(60 * 60_000, 60_000 * 2 ** (n - 1));
}

function cap(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function stamp(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h % 12 || 12}:${m}${
    h < 12 ? 'a' : 'p'
  }`;
}

function length(durationMs: number): string {
  return `${Math.max(1, Math.round(durationMs / 1000))}s`;
}
