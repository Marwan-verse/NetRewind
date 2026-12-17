import { defaults, steps, type Notice, type Query, type Snapshot, type Row, type Status } from './data';
// Synthetic, deterministic activity. Never mixed with native history.
export const sampleTime = Math.floor(new Date(2026, 8, 24, 19, 42, 48).getTime() / 1000);
const apps = [
  'Chrome.exe',
  'OneDrive.exe',
  'Steam.exe',
  'Discord.exe',
  'Spotify.exe',
  'Teams.exe',
  'Dropbox.exe',
  'Windows Update',
  'Code.exe',
  'Firefox.exe',
];
function noise(x: number) {
  const v = Math.sin(x * 92.51 + 7.13) * 48123.851;
  return v - Math.floor(v);
}
const spike = (x: number, mid: number, width: number) => Math.exp(-((x - mid) ** 2) / width ** 2);
function activity(i: number, t: number) {
  const m = ((((sampleTime - t) / 60) % 1440) + 1440) % 1440;
  const day = Math.floor((sampleTime - t) / 86400);
  const jitter = 0.66 + noise(Math.floor(t / 2) + 17 * i) * 0.66;
  const amplitude = (0.8 + 0.4 * noise(day + 11)) * jitter;
  const common = 0.05 + 0.95 * noise(Math.floor(t / 600) + i * 4) ** 2;
  const burst = (center: number, width: number) => spike(m, center, width);
  const busy = m > 720 && m < 1080 ? 0.04 : 1;
  let d = 0,
    u = 0;
  switch (i) {
    case 0:
      d = (1.34 * common + 0.65 * burst(90, 44) + 0.9 * burst(584, 76)) * busy;
      u = 0.082 * common * busy;
      break;
    case 1:
      d = 0.06 * common;
      u = 3.55 * burst(153, 17) + 2.22 * burst(481, 10) + 0.06 * common;
      break;
    case 2:
      d = 6.9 * burst(365, 42) + 3.6 * burst(1233, 18);
      u = 0.012 * d;
      break;
    case 3:
      d = 0.22 * common * busy;
      u = 0.16 * common * busy;
      break;
    case 4:
      d = 0.046 * busy;
      u = 0.001;
      break;
    case 5:
      d = 0.61 * burst(551, 38);
      u = 0.44 * burst(551, 32);
      break;
    case 6:
      d = 0.06 * common;
      u = 2.1 * burst(1180, 19) + 0.05 * common;
      break;
    case 7:
      d = 4.3 * burst(855, 13);
      break;
    case 8:
      d = 0.05 * common * busy;
      u = 0.03 * common * busy;
      break;
    default:
      d = 0.19 * common * busy;
      u = 0.008 * busy;
  }
  return { down: Math.round(d * 1e6 * amplitude), up: Math.round(u * 1e6 * amplitude) };
}
export function demoQuery(q: Query, now: number): Snapshot {
  const step = steps[q.range],
    end = Math.floor((q.anchor ?? now) / step) * step + step,
    start = end - q.range;
  const rows: Row[] = apps.map((name) => ({ name, down: 0, up: 0, background: 0, last: 0 }));
  const points = [];
  for (let t = start; t < end; t += step) {
    const seconds = Math.min(step, now - t + 1);
    let down = 0,
      up = 0;
    for (let offset = 0; offset < seconds;) {
      const time = t + offset,
        chunk = Math.min(seconds - offset, step > 30 ? 30 : step);
      for (let i = 0; i < apps.length; i++) {
        const a = activity(i, time),
          row = rows[i];
        const d = a.down * chunk,
          u = a.up * chunk;
        if (!q.app || q.app === row.name) {
          down += d;
          up += u;
        }
        if (q.slot === null || q.slot === t) {
          row.down += d;
          row.up += u;
          if (row.name !== 'Chrome.exe' || noise(time) > 0.76) row.background += d + u;
          if (d + u) row.last = time;
        }
      }
      offset += chunk;
    }
    points.push({ time: t, down, up, seconds });
  }
  return {
    key: q.key,
    start,
    end,
    step,
    points,
    apps: rows.filter((r) => r.down + r.up > 0).sort((a, b) => b.up + b.down - a.down - a.up),
  };
}
export const demoAlerts: Notice[] = [
  [1, 153],
  [1, 481],
  [5, 551],
  [6, 1180],
  [1, 1593],
  [6, 2620],
].map(([index, age], i) => {
  const time = sampleTime - age * 60;
  let bytes = 0;
  for (let t = time - 300; t < time; t += 30) bytes += activity(index, t).up * 30;
  return { name: apps[index], bytes, time, id: i + 1, threshold: 100, minutes: 5, seen: i > 1 };
});
export function demoStatus(now: number): Status {
  const latest = demoQuery({ key: 1, range: 300, anchor: null, app: null, slot: null }, now).points.at(-1)!;
  return {
    mode: 'apps',
    now,
    paused: false,
    download: latest.down / latest.seconds,
    upload: latest.up / latest.seconds,
    settings: defaults,
    lost: 0,
  };
}
