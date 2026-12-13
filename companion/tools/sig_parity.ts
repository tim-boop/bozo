import { eventListSignature } from '../src/protocol/signature.ts';
const hex = (n: number) => n.toString(16).padStart(8, '0');
const show = (label: string, events: { startMin: number; title: string }[]) =>
  console.log(label, hex(eventListSignature(events)));

show('empty', []);
show('two', [
  { startMin: 540, title: 'Standup' },
  { startMin: 780, title: 'Lunch with Ada' },
]);
show('allday', [{ startMin: 0, title: 'All-day offsite' }]);
show('trunc39', [{ startMin: 540, title: 'x'.repeat(39) }]);
show('utf8', [{ startMin: 615, title: 'Café résumé' }]);
show(
  'full32',
  Array.from({ length: 32 }, (_, i) => ({ startMin: i * 45, title: `Event ${i}` }))
);
