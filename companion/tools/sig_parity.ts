import { eventListSignature } from '../src/protocol/signature.ts';
const hex = (n: number) => n.toString(16).padStart(8, '0');
const show = (label: string, events: { startMin: number; allDay: boolean; title: string }[]) =>
  console.log(label, hex(eventListSignature(events)));

show('empty', []);
show('two', [
  { startMin: 540, allDay: false, title: 'Standup' },
  { startMin: 780, allDay: false, title: 'Lunch with Ada' },
]);
show('allday', [{ startMin: 0, allDay: true, title: 'All-day offsite' }]);
show('midnight', [{ startMin: 0, allDay: false, title: 'Midnight launch' }]);
show('trunc39', [{ startMin: 540, allDay: false, title: 'x'.repeat(39) }]);
show('utf8', [{ startMin: 615, allDay: false, title: 'Café résumé' }]);
show(
  'full32',
  Array.from({ length: 32 }, (_, i) => ({ startMin: i * 45, allDay: false, title: `Event ${i}` }))
);
