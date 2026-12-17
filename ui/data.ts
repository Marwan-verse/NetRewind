export type Row = { name: string; down: number; up: number; background: number; last: number };
export type Point = { time: number; down: number; up: number; seconds: number };
export type Query = {
  key: number;
  range: number;
  anchor: number | null;
  slot: number | null;
  app: string | null;
};
export type Snapshot = {
  key: number;
  start: number;
  end: number;
  step: number;
  points: Point[];
  apps: Row[];
};
export type Notice = {
  id: number;
  time: number;
  name: string;
  bytes: number;
  minutes: number;
  threshold: number;
  seen: boolean;
};
export type Prefs = {
  alerts: boolean;
  threshold: number;
  minutes: number;
  tray: boolean;
  notify: boolean;
  days: number;
};
export type Status = {
  mode: 'device' | 'apps' | 'starting';
  now: number;
  paused: boolean;
  download: number;
  upload: number;
  settings: Prefs;
  lost: number;
  fault?: string;
};
export const defaults: Prefs = {
  alerts: true,
  threshold: 100,
  minutes: 5,
  tray: true,
  notify: true,
  days: 7,
};
export const ranges: [[number, string], ...[number, string][]] = [
  [300, '5m'],
  [3600, '1h'],
  [21600, '6h'],
  [86400, '24h'],
];
export const steps: Record<number, number> = { 300: 2, 3600: 30, 21600: 150, 86400: 600, 604800: 3600 };
export const device = 'Device total';
export function amount(n: number, precision = 2): string {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log10(Math.max(1, n)) / 3)));
  const v = n / 1000 ** i;
  return (
    (i === 0
      ? Math.round(v).toString()
      : v
          .toFixed(v >= 100 ? 1 : precision)
          .replace(/\.00$/, '')
          .replace(/\.0$/, '')) +
    ' ' +
    ['B', 'KB', 'MB', 'GB', 'TB'][i]
  );
}
export const percent = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0) + '%';
export const clock = (unix: number, seconds = false) =>
  new Date(unix * 1000).toTimeString().slice(0, seconds ? 8 : 5);
export const date = (unix: number) =>
  new Date(unix * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const stamp = (unix: number) => date(unix) + ' · ' + clock(unix);
export const human = (name: string) => name.replace(/\.exe$/i, '').replace(/^./, (s) => s.toUpperCase());
export function fill(snapshot: Snapshot) {
  const map = new Map(snapshot.points.map((p) => [p.time, p]));
  return Array.from({ length: Math.round((snapshot.end - snapshot.start) / snapshot.step) }, (_, i) => {
    const time = snapshot.start + i * snapshot.step;
    return map.get(time) ?? { time, down: 0, up: 0, seconds: 0 };
  });
}
export function sum(rows: { down: number; up: number }[]) {
  return rows.reduce((a, b) => ({ down: a.down + b.down, up: a.up + b.up }), { down: 0, up: 0 });
}
export function csv(s: Snapshot) {
  const quote = (v: string) =>
    '"' + (/^[\s]*[=@+\-]/.test(v) ? "'" : '') + v.replace(/[\r\n]/g, ' ').replaceAll('"', '""') + '"';
  const iso = (t: number) => new Date(t * 1000).toISOString();
  return [
    'Window start UTC,Window end UTC (exclusive),Application,Download bytes,Upload bytes,Background bytes,Last recorded UTC',
    ...s.apps.map((a) =>
      [
        iso(s.start),
        iso(s.end),
        quote(a.name),
        a.down,
        a.up,
        a.name === device ? '' : a.background,
        iso(a.last),
      ].join(','),
    ),
  ].join('\r\n');
}
