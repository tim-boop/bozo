import assert from 'node:assert/strict';
import test from 'node:test';

import {
  audioComment,
  audioFileName,
  parseLabels,
  quickAddText,
  retryDelayMs,
  taskContent,
  taskDescription,
} from './task.ts';

test('the title is the first spoken line', () => {
  assert.equal(taskContent('  Buy milk.\nThen call the plumber.  '), 'Buy milk.');
});

test('an empty transcript has no title', () => {
  assert.equal(taskContent('   \n  '), '');
});

test('a long title is capped at a word boundary', () => {
  const text =
    'This is a deliberately long first thought that should not become the whole paragraph in a task list, because a task title is a glance not a read';
  const title = taskContent(text);

  assert.ok(title.length <= 120);
  assert.ok(title.endsWith('…'));
  assert.ok(!title.slice(0, -1).endsWith(' '));
});

test('a single unbroken word is still capped', () => {
  const title = taskContent('x'.repeat(200));

  assert.equal(title.length, 120);
  assert.ok(title.endsWith('…'));
});

test('a short note does not repeat itself in the description', () => {
  const local = new Date(2023, 10, 14, 22, 13);
  const description = taskDescription({
    transcript: '  Buy milk. Then call the plumber.  ',
    createdAtEpoch: Math.floor(local.getTime() / 1000),
    durationMs: 12_000,
  });

  assert.equal(description, 'From bozo · 14 Nov 2023, 10:13p · 12s');
});

test('a note with more than the title keeps the full transcript', () => {
  const local = new Date(2023, 10, 14, 22, 13);
  const description = taskDescription({
    transcript: 'Buy milk.\nThen call the plumber.',
    createdAtEpoch: Math.floor(local.getTime() / 1000),
    durationMs: 12_000,
  });

  assert.equal(
    description,
    'Buy milk.\nThen call the plumber.\n\nFrom bozo · 14 Nov 2023, 10:13p · 12s'
  );
});

test('the audio name carries the note time and id', () => {
  const local = new Date(2023, 10, 4, 9, 7);
  const name = audioFileName({
    createdAtEpoch: Math.floor(local.getTime() / 1000),
    deviceNoteId: 7,
  });

  assert.equal(name, 'bozo-2023-11-04-0907-7.wav');
});

test('the audio comment says how long it runs', () => {
  assert.equal(audioComment({ durationMs: 12_000 }), 'Audio recording · 12s');
});

test('quick add keeps the title and destination only', () => {
  assert.equal(
    quickAddText(
      { transcript: 'Call the dentist tomorrow.' },
      { projectName: 'Work', projectInbox: false, sectionName: 'Urgent' }
    ),
    'Call the dentist tomorrow. #Work /Urgent'
  );
});

test('quick add omits the project token for Inbox and escapes spaces', () => {
  assert.equal(
    quickAddText(
      { transcript: 'Buy milk' },
      { projectName: 'Inbox', projectInbox: true, sectionName: null }
    ),
    'Buy milk'
  );
  assert.equal(
    quickAddText(
      { transcript: 'Buy milk' },
      { projectName: 'My Project', projectInbox: false, sectionName: 'Deep Work' }
    ),
    'Buy milk #My\\ Project /Deep\\ Work'
  );
});

test('labels are trimmed, de-duplicated and empty parts dropped', () => {
  assert.deepEqual(parseLabels(' voice, bozo ,,voice,  '), ['voice', 'bozo']);
  assert.deepEqual(parseLabels('   '), []);
});

test('retry waits 1m, 2m, 4m and then caps at an hour', () => {
  assert.equal(retryDelayMs(1), 60_000);
  assert.equal(retryDelayMs(2), 120_000);
  assert.equal(retryDelayMs(3), 240_000);
  assert.equal(retryDelayMs(9), 60 * 60_000);
});
