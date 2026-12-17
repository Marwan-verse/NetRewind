import { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowUpDown,
  Monitor,
  Clock3,
  ShieldCheck,
  Check,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Radio,
  Folder,
  Cloud,
  Globe,
  Gamepad2,
  Music2,
  MessageCircle,
  Code2,
  Video,
  Boxes,
  Bell,
  ChevronRight,
  Activity,
} from 'lucide-react';
import {
  amount,
  clock,
  date,
  stamp,
  human,
  percent,
  device,
  ranges,
  fill,
  sum,
  type Prefs,
  type Snapshot,
  type Notice,
  type Row,
  type Status,
} from './data';
import Graph from './Graph';

export function Avatar({ name }: { name: string }) {
  const options: [RegExp, typeof Monitor, string][] = [
    [/chrome|firefox|edge|browser/i, Globe, 'blue'],
    [/onedrive|icloud/i, Cloud, 'sky'],
    [/steam|game/i, Gamepad2, 'violet'],
    [/spotify|music/i, Music2, 'green'],
    [/discord|chat/i, MessageCircle, 'indigo'],
    [/teams|zoom/i, Video, 'amber'],
    [/dropbox/i, Boxes, 'blue'],
    [/code|studio/i, Code2, 'aqua'],
    [/device|windows|system/i, Monitor, 'grey'],
  ];
  const [, Icon, tone] = options.find(([rule]) => rule.test(name)) ?? [null, Folder, 'grey'];
  return (
    <span className={'avatar ' + tone}>
      <Icon size={18} />
    </span>
  );
}
export function Range({ value, set }: { value: number; set: (r: number) => void }) {
  return (
    <div className="segment" role="group" aria-label="Time range">
      {ranges.map(([size, name]) => (
        <button type="button" key={size} aria-pressed={value === size} onClick={() => set(size)}>
          {name}
        </button>
      ))}
      {value === 604800 && (
        <button aria-pressed={true} onClick={() => set(604800)}>
          7d
        </button>
      )}
    </div>
  );
}
export function Metric({
  name,
  value,
  dir,
  rate = false,
}: {
  name: string;
  value: number;
  dir: 'down' | 'up' | 'total';
  rate?: boolean;
}) {
  const Icon = dir === 'down' ? ArrowDownLeft : dir === 'up' ? ArrowUpRight : ArrowUpDown;
  const [v, u] = amount(value).split(' ');
  return (
    <div className={'metric ' + dir}>
      <div className="metric-name">
        <Icon size={17} strokeWidth={2.5} />
        {name}
      </div>
      <div className="digits">
        {v}
        <span>
          {u}
          {rate ? '/s' : ''}
        </span>
      </div>
    </div>
  );
}

type TimelineProps = {
  data: Snapshot;
  state: Status;
  slot: number | null;
  onSeek: (v: number | null) => void;
  playing: boolean;
  toggle: () => void;
  app: string | null;
};
export function Timeline({ data, state, slot, onSeek, playing, toggle, app }: TimelineProps) {
  const series = fill(data),
    last = series.length - 1,
    i =
      slot == null
        ? last
        : Math.max(
            0,
            series.findIndex((p) => p.time === slot),
          );
  const p = series[i],
    total = sum(series);
  const active = slot !== null;
  const follow = !active && !app;
  const current = active || app;
  const latest = app && !active ? ([...series].reverse().find((x) => x.seconds) ?? p) : p;
  const avg = (dir: 'down' | 'up') => (latest.seconds ? latest[dir] / latest.seconds : 0);
  const seek = (index: number) => onSeek(series[Math.min(last, Math.max(index, 0))].time);
  const when = (t: number) => clock(t, data.step < 60);
  const totalUsage = active ? p.down + p.up : total.down + total.up;
  return (
    <section className="panel timeline" aria-label="Network timeline">
      <div className="chart-head">
        <div className="nums">
          <Metric
            name={current ? 'Avg. download' : 'Download'}
            value={follow ? state.download : avg('down')}
            rate
            dir="down"
          />
          <Metric
            name={current ? 'Avg. upload' : 'Upload'}
            value={follow ? state.upload : avg('up')}
            rate
            dir="up"
          />
          <Metric name={active ? 'Interval total' : 'Total traffic'} value={totalUsage} dir="total" />
        </div>
        <div className="chart-note">
          {active ? (
            <>
              <Clock3 size={15} />
              {date(p.time)} · {when(p.time)} – {when(p.time + data.step)}
            </>
          ) : (
            <>
              <span className="dot teal" />
              Download
              <span className="dot orange" />
              Upload
            </>
          )}
        </div>
      </div>
      <div className="plot">
        <Graph data={data} slot={slot} onSelect={onSeek} />
        {data.points.length < 2 && (
          <div className="waiting">
            {state.paused
              ? 'Recording paused'
              : data.end < state.now
                ? 'No history for this period'
                : 'Waiting for samples…'}
          </div>
        )}
      </div>
      <div className="transport">
        <div className="playgroup">
          <button
            className="iconbtn"
            title="Previous interval"
            aria-label="Previous interval"
            onClick={() => seek(i - 1)}
            disabled={i === 0}
          >
            <SkipBack size={15} />
          </button>
          <button
            className="play"
            title={playing ? 'Pause replay' : 'Play timeline'}
            aria-label={playing ? 'Pause replay' : 'Play timeline'}
            onClick={toggle}
          >
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <button
            className="iconbtn"
            title="Next interval"
            aria-label="Next interval"
            disabled={i === last}
            onClick={() => seek(i + 1)}
          >
            <SkipForward size={15} />
          </button>
        </div>
        <div className="scrubber">
          <input
            type="range"
            min={0}
            max={last}
            value={i}
            style={{ '--ratio': percent(i, last) } as React.CSSProperties}
            aria-label="Rewind traffic"
            aria-valuetext={stamp(p.time)}
            onChange={(event) => seek(Number(event.target.value))}
          />
        </div>
        <span className="timestamp">{active ? when(p.time) : clock(state.now, true)}</span>
        <button
          className={'return ' + (active ? 'past' : '')}
          disabled={!active}
          onClick={() => onSeek(null)}
          title="Return to current time"
        >
          <Radio size={15} />
          {active ? 'Go live' : state.paused ? 'Paused' : 'Live'}
        </button>
      </div>
      {active && !p.seconds && <div className="gap-warning">This interval has no recorded samples.</div>}
    </section>
  );
}

type TableProps = {
  rows: Row[];
  select: (name: string) => void;
  limit?: number;
  full?: boolean;
  empty?: string;
};
export function AppsTable({ rows, limit, select, full = false, empty }: TableProps) {
  const [sort, setSort] = useState<'total' | 'up' | 'down' | 'background'>('total');
  const [ascending, setOrder] = useState(false);
  const metric = (a: Row) => (sort === 'total' ? a.up + a.down : a[sort]);
  const ordered = [...rows].sort((a, b) => (ascending ? 1 : -1) * (metric(a) - metric(b)));
  const all = rows.reduce((n, r) => n + r.down + r.up, 0);
  const header = (id: typeof sort, label: string) => (
    <button
      className={sort === id ? 'sorting' : ''}
      onClick={() => {
        setOrder(sort === id ? !ascending : false);
        setSort(id);
      }}
    >
      {label}
      {sort === id ? <span>{ascending ? '↑' : '↓'}</span> : <ArrowUpDown size={11} />}
    </button>
  );
  if (!rows.length)
    return (
      <div className="empty">
        <Activity size={26} />
        <b>{empty || 'No traffic in this interval'}</b>
        <span>Choose another time or wait for network activity.</span>
      </div>
    );
  return (
    <div className={'table ' + (full ? 'full' : '')}>
      <div className="tablerow thead">
        <span>Application</span>
        {header('down', 'Download')}
        {header('up', 'Upload')}
        {full && header('background', 'Background')}
        {header('total', 'Share')}
        {full && <span>Last active</span>}
        <span />
      </div>
      {ordered.slice(0, limit).map((r) => {
        const portion = ((r.up + r.down) / Math.max(all, 1)) * 100;
        return (
          <button
            key={r.name}
            className="tablerow record"
            onClick={() => select(r.name)}
            title={'Inspect ' + r.name}
          >
            <span className="appname">
              <Avatar name={r.name} />
              <span>
                <b>{human(r.name)}</b>
                {full && <small>{r.name}</small>}
              </span>
            </span>
            <span>{amount(r.down, 1)}</span>
            <span>{amount(r.up, 1)}</span>
            {full && <span>{r.name === device ? '—' : percent(r.background, r.down + r.up)}</span>}
            <span className="share">
              <span className="track">
                <i style={{ width: portion + '%' }} />
              </span>
              <b>{portion > 0 && portion < 1 ? '<1' : Math.round(portion)}%</b>
            </span>
            {full && <span>{stamp(r.last)}</span>}
            <ChevronRight className="row-arrow" size={15} />
          </button>
        );
      })}
    </div>
  );
}

export function AlertsList({
  alerts,
  open,
  limit,
}: {
  alerts: Notice[];
  open: (a: Notice) => void;
  limit?: number;
}) {
  if (!alerts.length)
    return (
      <div className="empty">
        <Bell size={24} />
        <b>No alerts here</b>
        <span>Upload alerts appear when a limit is reached.</span>
      </div>
    );
  return (
    <div className={!limit ? 'alerts expanded' : 'alerts'}>
      {alerts.slice(0, limit).map((a) => (
        <button key={a.id} onClick={() => open(a)} className="alertrow">
          <span className="alert-icon">
            <ArrowUpRight size={17} />
          </span>
          <span className="alert-label">
            <strong>
              {human(a.name)}
              {!a.seen && <i aria-label="Unread" />}
            </strong>
            <span>
              {amount(a.bytes, 1)} uploaded in {a.minutes} min
            </span>
          </span>
          {!limit && <span className="limit">{a.threshold} MB limit</span>}
          <span className="when">
            {!limit && <>{date(a.time)} · </>}
            {clock(a.time)}
          </span>
          {!limit && <ChevronRight size={15} />}
        </button>
      ))}
    </div>
  );
}

export function SettingsPanel({
  state,
  sample,
  desktop,
  send,
  save,
  showDemo,
}: {
  state: Status;
  sample: boolean;
  desktop: boolean;
  send: (message: object) => void;
  save: (prefs: Prefs) => void;
  showDemo: () => void;
}) {
  const [draft, setDraft] = useState(state.settings);
  const key = JSON.stringify(state.settings);
  useEffect(() => setDraft(state.settings), [key]);
  const toggle = (id: 'alerts' | 'tray' | 'notify', title: string, caption: string) => (
    <div className="pref">
      <div>
        <b>{title}</b>
        <p>{caption}</p>
      </div>
      <button
        role="switch"
        aria-label={title}
        aria-checked={draft[id]}
        onClick={() => setDraft({ ...draft, [id]: !draft[id] })}
      >
        <span />
      </button>
    </div>
  );
  return (
    <div className="settings-grid">
      <div className="panel block">
        <h2>
          <Bell size={18} />
          Upload alerts
        </h2>
        {toggle('alerts', 'Watch for large uploads', 'Check bytes sent over a rolling time window.')}
        <div className="pref column">
          <label htmlFor="threshold">Upload threshold</label>
          <div className="limitinput">
            <input
              id="threshold"
              type="number"
              min={1}
              max={100000}
              value={draft.threshold || ''}
              onChange={(e) => setDraft({ ...draft, threshold: Number(e.target.value) })}
            />
            <span>MB in</span>
            <select
              aria-label="Alert window"
              value={draft.minutes}
              onChange={(e) => setDraft({ ...draft, minutes: Number(e.target.value) })}
            >
              {[1, 5, 15, 60].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </div>
        </div>
        {toggle('notify', 'Windows notifications', 'Show a tray notification for new alerts.')}
        <p className="hint">
          The limit applies to each app in app mode and all traffic combined in device mode.
        </p>
      </div>
      <div className="panel block">
        <h2>
          <Monitor size={18} />
          Recording
        </h2>
        {sample ? (
          <div className="pref">
            <div>
              <b>Sample data</b>
              <p>These controls only change this preview. Sample alerts are fixed.</p>
            </div>
          </div>
        ) : (
          <div className="pref">
            <div>
              <b>{state.mode === 'apps' ? 'App tracking enabled' : 'Device totals'}</b>
              <p>
                {state.mode === 'apps'
                  ? 'Active for this session.'
                  : 'App tracking needs Windows approval.'}
              </p>
            </div>
            <button
              className="secondary"
              disabled={state.mode === 'starting'}
              onClick={() => send({ type: state.mode === 'apps' ? 'device' : 'apps' })}
            >
              {state.mode === 'apps'
                ? 'Use device totals'
                : state.mode === 'starting'
                  ? 'Starting…'
                  : 'Enable app tracking'}
            </button>
          </div>
        )}
        {toggle('tray', 'Close to tray', 'Keep recording when you close the window.')}
        <div className="pref">
          <div>
            <b>Keep history</b>
            <p>Older records are removed automatically.</p>
          </div>
          <select
            aria-label="Keep history"
            value={draft.days}
            onChange={(e) => setDraft({ ...draft, days: Number(e.target.value) })}
          >
            {[1, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? 'day' : 'days'}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">
          <ShieldCheck size={17} />
          Local SQLite storage. No browsing history or message content.
        </p>
      </div>
      <div className="save-row">
        <button
          className="primary"
          disabled={!Number.isInteger(draft.threshold) || draft.threshold < 1 || draft.threshold > 100000}
          onClick={() => save(draft)}
        >
          <Check size={16} />
          Save settings
        </button>
        {desktop && !sample && (
          <button className="secondary" onClick={showDemo}>
            Explore sample data
          </button>
        )}
        {!sample && (
          <button className="danger" onClick={() => send({ type: 'clear' })}>
            Clear history
          </button>
        )}
      </div>
    </div>
  );
}
