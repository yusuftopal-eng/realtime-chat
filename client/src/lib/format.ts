const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });

export const formatTime = (ts: number) => time.format(ts);

export function formatDay(ts: number, now = Date.now()): string {
  const d = new Date(ts).toDateString();
  if (d === new Date(now).toDateString()) return 'Bugün';
  if (d === new Date(now - 86_400_000).toDateString()) return 'Dün';
  return day.format(ts);
}

export type Part = { kind: 'text'; value: string } | { kind: 'link'; value: string };

/** Splits text into plain parts and http(s) links. Rendering stays text-only, so no HTML injection is possible. */
export function linkify(text: string): Part[] {
  const parts: Part[] = [];
  const re = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push({ kind: 'text', value: text.slice(last, m.index) });
    parts.push({ kind: 'link', value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) });
  return parts;
}

/** Messages from the same person within 5 minutes are shown as one group. */
export const sameGroup = (
  a: { user: { id: string }; createdAt: number },
  b: { user: { id: string }; createdAt: number },
) => a.user.id === b.user.id && b.createdAt - a.createdAt < 5 * 60_000;
