import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Bell,
  ChartNoAxesColumn,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  CirclePlay,
  Download,
  FlaskConical,
  LayoutDashboard,
  LockKeyhole,
  Monitor,
  Pause,
  Play,
  Power,
  Search,
  Settings2,
  ShieldCheck,
  X,
  History,
  AlertCircle,
} from 'lucide-react';
import logo from '../logo.svg';
import Graph from './Graph';
import { Avatar, Range, Timeline, AppsTable, AlertsList, Metric, SettingsPanel } from './Widgets';
import {
  stamp,
  clock,
  date,
  sum,
  device,
  human,
  amount,
  defaults,
  percent,
  steps,
  csv,
  type Notice,
  type Snapshot,
  type Prefs,
  type Status,
  type Query,
} from './data';
import { demoQuery, demoAlerts, demoStatus, sampleTime } from './demo';
import './style.css';

type EventData = { type: string; data: Snapshot; items: Notice[]; message: string; demo: boolean } & Status;
const bridge = (window as any).chrome?.webview as
  | {
      postMessage: (v: object) => void;
      addEventListener: (name: string, handler: (e: { data: EventData }) => void) => void;
      removeEventListener: (name: string, handler: (e: { data: EventData }) => void) => void;
    }
  | undefined;
const send = (cmd: object) => bridge?.postMessage(cmd);
const nav = [
  ['Overview', LayoutDashboard],
  ['Applications', AppWindow],
  ['Alerts', Bell],
  ['Reports', ChartNoAxesColumn],
  ['Settings', Settings2],
] as const;
type Page = (typeof nav)[number][0];

function Root() {
  const [choice, choose] = useState<boolean | null>(bridge ? null : true);
  const [demoOnly, only] = useState(!bridge);
  useEffect(() => {
    if (!bridge) return;
    const init = ({ data }: { data: EventData }) => {
      if (data.type === 'init') {
        only(data.demo);
        choose(data.demo);
      }
    };
    bridge.addEventListener('message', init);
    send({ type: 'ready' });
    return () => bridge.removeEventListener('message', init);
  }, []);
  if (choice === null) return <div className="loading">Connecting to Windows…</div>;
  return (
    <Workspace key={String(choice)} sample={choice} desktop={!demoOnly} showDemo={() => choose(!choice)} />
  );
}

function Workspace({
  sample,
  desktop,
  showDemo,
}: {
  sample: boolean;
  desktop: boolean;
  showDemo: () => void;
}) {
  const [state, setState] = useState<Status>(() =>
    sample
      ? demoStatus(sampleTime)
      : {
          mode: 'device',
          paused: false,
          now: Math.floor(Date.now() / 1000),
          settings: defaults,
          lost: 0,
          download: 0,
          upload: 0,
        },
  );
  const [page, setPage] = useState<Page>('Overview');
  const [range, setRange] = useState(sample ? 86400 : 300);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [app, setApp] = useState<string | null>(null);
  const [data, setData] = useState<Snapshot | null>(null);
  const [alerts, setAlerts] = useState<Notice[]>(sample ? demoAlerts : []);
  const [unread, setUnread] = useState(false);
  const [toast, setToast] = useState('');
  const [filter, setFilter] = useState('');
  const [report, setReport] = useState(86400);
  const [shift, setShift] = useState(0);
  const [fromReport, setFromReport] = useState(false);
  const [version, refresh] = useState(0);
  const [visible, setVisible] = useState(true);
  const counter = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const isReport = page === 'Reports';
  const activeRange = isReport ? report : range;
  const effectiveAnchor = isReport ? (shift ? state.now - shift * report : null) : anchor;
  const count = alerts.filter((a) => !a.seen).length;
  const liveApps = state.mode === 'apps';
  const isActivePage = page === 'Overview' || page === 'Applications' || isReport;
  const alertItems = unread ? alerts.filter((a) => !a.seen) : alerts;
  const go = (next: Page) => {
    setPage(next);
    setAnchor(null);
    setSlot(null);
    setPlaying(false);
    setApp(null);
    setFilter('');
    setShift(0);
    setFromReport(false);
    if (range === 604800) setRange(86400);
    if (next === 'Alerts') setUnread(false);
    panel.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4100);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useEffect(() => {
    if (sample) {
      const t = setInterval(
        () =>
          setState((prev) =>
            prev.paused ? prev : { ...demoStatus(prev.now + 2), settings: prev.settings },
          ),
        2000,
      );
      return () => clearInterval(t);
    }
    if (!bridge) return;
    const listener = ({ data: m }: { data: EventData }) => {
      if (m.type === 'status') setState(m);
      if (m.type === 'data' && m.data.key === counter.current) setData(m.data);
      if (m.type === 'alerts') setAlerts(m.items);
      if (m.type === 'openAlerts') go('Alerts');
      if (m.type === 'toast') setToast(m.message);
      if (m.type === 'cleared') {
        go('Overview');
        refresh((n) => n + 1);
      }
    };
    bridge.addEventListener('message', listener);
    // Repeat the handshake after mounting, including when leaving sample mode.
    send({ type: 'ready' });
    return () => bridge.removeEventListener('message', listener);
  }, [sample]);
  const refreshTime = effectiveAnchor ?? (activeRange > 3600 ? Math.floor(state.now / 10) : state.now);
  useEffect(() => {
    if (!isActivePage || !visible) return;
    const q: Query = { range: activeRange, anchor: effectiveAnchor, slot, app, key: ++counter.current };
    if (sample) setData(demoQuery(q, state.now));
    else send({ ...q, type: 'query' });
  }, [sample, activeRange, refreshTime, slot, app, version, page, visible]);
  function seek(t: number | null) {
    setPlaying(false);
    setSlot(t);
    setAnchor(t === null ? null : (anchor ?? data!.end - 1));
  }
  function changeRange(r: number) {
    setRange(r);
    setPlaying(false);
    if (slot !== null && state.now - slot > 86400 && r < 86400) {
      setAnchor(null);
      setSlot(null);
      setToast('Older history uses five-minute totals. Showing the latest period.');
      return;
    }
    if (slot !== null) {
      const chosen = Math.floor(slot / steps[r]) * steps[r];
      setSlot(chosen);
      setAnchor(Math.min(state.now, chosen + Math.floor(r / 2)));
    }
  }
  function toggleReplay() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (!data) return;
    if (slot === null || slot >= data.end - data.step) {
      setAnchor(data.end - 1);
      setSlot(data.points[0]?.time ?? data.start);
    }
    setPlaying(true);
  }
  useEffect(() => {
    if (!playing || !data || slot === null) return;
    const t = setTimeout(() => {
      if (slot + data.step >= data.end) {
        setPlaying(false);
        return;
      }
      setSlot(slot + data.step);
    }, 650);
    return () => clearTimeout(t);
  }, [playing, slot, data?.end]);
  function openApp(name: string) {
    setPlaying(false);
    setPage('Applications');
    setApp(name);
    panel.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    if (isReport) {
      setRange(report);
      setAnchor(data!.end - 1);
      setSlot(null);
      setFromReport(true);
    }
  }
  function mark(id: number) {
    setAlerts((prev) => prev.map((a) => (a.id === id || !id ? { ...a, seen: true } : a)));
    if (!sample) send({ type: 'read', id });
  }
  function investigate(a: Notice) {
    mark(a.id);
    go('Overview');
    const zoom = state.now - a.time >= 86400 || a.minutes === 60 ? 86400 : 3600;
    setRange(zoom);
    setAnchor(Math.min(state.now, a.time + zoom / 2));
    setSlot(Math.floor(a.time / steps[zoom]) * steps[zoom]);
  }
  function save(settings: Prefs) {
    if (sample) {
      setState((s) => ({ ...s, settings }));
      setToast('Sample settings updated for this preview');
    } else send({ type: 'save', settings });
  }
  function exportReport() {
    if (!data) return;
    if (!sample) {
      send({ type: 'export', key: 0, range: report, anchor: data.end - 1, app: null, slot: null });
      return;
    }
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv(data)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'NetRewind-sample.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    setToast('Sample CSV prepared');
  }
  const toggle = () =>
    sample
      ? setState((s) =>
          s.paused
            ? { ...demoStatus(s.now), settings: s.settings }
            : { ...s, paused: true, upload: 0, download: 0 },
        )
      : send({ type: 'toggle' });
  const apps = data?.apps ?? [];
  const selected = apps.find((a) => app === a.name);
  const background = apps.reduce((s, a) => s + a.background, 0);
  const summary = sum(data?.points ?? []);
  const filtered = apps.filter((a) => a.name.toLowerCase().includes(filter.toLowerCase()));
  const appTitle = app ? human(app) : page;
  const more = (label: string, dest: Page) => (
    <button className="textbtn" onClick={() => go(dest)}>
      {label}
      <ArrowRight size={14} />
    </button>
  );
  const source = sample
    ? 'Sample data'
    : liveApps
      ? 'App tracking'
      : state.mode === 'starting'
        ? 'Starting…'
        : 'Device totals';
  return (
    <div className="layout" data-loaded={data ? 'yes' : undefined}>
      <aside className="rail">
        <div className="brand">
          <img width={34} height={34} alt="" src={logo} />
          NetRewind
        </div>
        <div className="micro navcaption">Workspace</div>
        <nav aria-label="Workspace">
          {nav.map(([title, Icon]) => (
            <button
              key={title}
              title={title}
              aria-current={page === title ? 'page' : undefined}
              onClick={() => go(title)}
            >
              <Icon size={18} />
              <span>{title}</span>
              {title === 'Alerts' && count > 0 && (
                <b className="badge" aria-label={count + ' unread'}>
                  {count}
                </b>
              )}
            </button>
          ))}
        </nav>
        <div className="rail-end">
          {desktop && !sample && (
            <button className="demo-link" onClick={showDemo}>
              <FlaskConical size={16} />
              Explore sample data
            </button>
          )}
          <div className="machine">
            <div className="machine-top">
              <Monitor size={17} />
              <strong>{source}</strong>
            </div>
            <p>
              {sample
                ? 'Simulated traffic'
                : state.paused
                  ? 'Recording paused'
                  : liveApps
                    ? 'TCP and UDP bytes'
                    : 'Adapter byte counts'}
            </p>
            <button className="record-btn" onClick={toggle}>
              {state.paused ? <Play size={14} /> : <Pause size={14} />}
              {state.paused ? 'Resume' : 'Pause'} {sample ? 'sample' : 'recording'}
            </button>
          </div>
          <div className="privacy">
            <LockKeyhole size={13} />
            Local only <span>v1.0</span>
          </div>
        </div>
      </aside>
      <main ref={panel}>
        <div className="container">
          <header className="page-head">
            <div className="title">
              {app && (
                <button
                  aria-label={fromReport ? 'Back to reports' : 'Back to applications'}
                  className="iconbtn"
                  onClick={() => {
                    setApp(null);
                    setPlaying(false);
                    if (fromReport) {
                      setPage('Reports');
                      setSlot(null);
                      setAnchor(null);
                      setFromReport(false);
                    }
                  }}
                >
                  <ArrowLeft size={20} />
                </button>
              )}
              {app && <Avatar name={app} />}
              <h1>{appTitle}</h1>
              <span className={'indicator ' + (state.paused ? 'paused' : '')}>
                <i />
                {sample
                  ? state.paused
                    ? 'Sample paused'
                    : 'Sample data'
                  : state.paused
                    ? 'Paused'
                    : 'Recording'}
              </span>
            </div>
            <div className="header-actions">
              {isActivePage && !isReport && <Range value={range} set={changeRange} />}
              {page === 'Alerts' && (
                <button className="secondary" onClick={() => go('Settings')}>
                  <Settings2 size={16} />
                  Alert settings
                </button>
              )}
              {isReport && (
                <button className="primary" disabled={!data || !apps.length} onClick={exportReport}>
                  <Download size={16} />
                  Export CSV
                </button>
              )}
              {page === 'Settings' && !sample && (
                <button className="secondary" onClick={() => send({ type: 'quit' })}>
                  <Power size={16} />
                  Quit NetRewind
                </button>
              )}
              <button className="iconbtn mobile-pause" aria-label="Toggle recording" onClick={toggle}>
                {state.paused ? <CirclePlay size={20} /> : <CirclePause size={20} />}
              </button>
            </div>
          </header>
          {sample && desktop && (
            <div className="notice">
              Viewing simulated traffic. Your device recorder remains separate.
              <button className="textbtn" onClick={showDemo}>
                Exit sample mode
              </button>
            </div>
          )}
          {state.fault && (
            <div className="notice warn" role="alert">
              <AlertCircle size={17} />
              {state.fault}
            </div>
          )}
          {state.lost > 0 && (
            <div className="notice warn">
              Windows reported {state.lost} lost events. Some totals may be low.
            </div>
          )}
          {!sample && !liveApps && page !== 'Settings' && (
            <div className="notice">
              <ShieldCheck size={18} />
              <span>
                <b>Device totals</b> · To see which apps use bandwidth, approve the Windows prompt.
              </span>
              <button
                className="secondary"
                disabled={state.mode === 'starting'}
                onClick={() => send({ type: 'apps' })}
              >
                {state.mode === 'starting' ? 'Waiting for approval…' : 'Enable app tracking'}
              </button>
            </div>
          )}
          {isActivePage && !data && (
            <div className="empty" role="status">
              Reading local history…
            </div>
          )}
          {data && (page === 'Overview' || app) && (
            <>
              <Timeline
                data={data}
                state={state}
                slot={slot}
                onSeek={seek}
                playing={playing}
                toggle={toggleReplay}
                app={app}
              />
              {slot !== null && (
                <div className="rewound">
                  <History size={17} />
                  Inspecting {date(slot)} · {clock(slot, data.step < 60)} –{' '}
                  {clock(slot + data.step, data.step < 60)} <span>·</span> {apps.length}{' '}
                  {apps.length === 1 ? 'entry' : 'entries'}
                  <button className="textbtn" onClick={() => seek(null)}>
                    Return to live <ArrowRight size={14} />
                  </button>
                </div>
              )}
              {page === 'Overview' ? (
                <div className="overview-lower">
                  <section className="panel">
                    <div className="section-title">
                      <h2>
                        {slot !== null
                          ? 'Interval activity'
                          : liveApps || apps.some((a) => a.name !== device)
                            ? 'Top applications'
                            : 'Device traffic'}
                      </h2>
                      <button
                        className="textbtn"
                        onClick={() => {
                          setPlaying(false);
                          setPage('Applications');
                        }}
                      >
                        View all <ArrowRight size={14} />
                      </button>
                    </div>
                    <AppsTable rows={apps} select={openApp} limit={5} />
                  </section>
                  <section className="panel">
                    <div className="section-title">
                      <h2>Recent alerts</h2>
                      {more('View all', 'Alerts')}
                    </div>
                    <AlertsList alerts={alerts} open={investigate} limit={4} />
                  </section>
                </div>
              ) : (
                <section className="panel detail">
                  <div className="section-title">
                    <h2>
                      {app} · {slot !== null ? 'Selected interval' : 'Window summary'}
                    </h2>
                  </div>
                  <div className="summary">
                    <Metric name="Downloaded" value={selected?.down ?? 0} dir="down" />
                    <Metric name="Uploaded" value={selected?.up ?? 0} dir="up" />
                    {app !== device && (
                      <Metric name="In background" value={selected?.background ?? 0} dir="total" />
                    )}
                  </div>
                  <p className="hint">
                    {selected ? 'Last recorded ' + stamp(selected.last) : 'No traffic in this interval.'}
                    {app !== device
                      ? ' · Background bytes are estimated from the foreground app at collection time.'
                      : ''}
                  </p>
                </section>
              )}
            </>
          )}
          {page === 'Applications' && !app && (
            <section className="panel">
              <div className="section-title">
                <h2>
                  {slot !== null ? 'Interval at ' + clock(slot) : 'Traffic by application'}{' '}
                  <span className="subtitle">{filtered.length}</span>
                </h2>
                {slot !== null && (
                  <button className="textbtn" onClick={() => seek(null)}>
                    Clear interval
                  </button>
                )}
                <label className="search">
                  <Search size={16} />
                  <input
                    aria-label="Search apps"
                    placeholder="Search apps"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
              </div>
              <AppsTable
                rows={filtered}
                select={openApp}
                full
                empty={filter ? 'No matching applications' : undefined}
              />
              <div className="footnote">
                Background is the share of bytes sent or received while another app was in front. Device
                totals have no app attribution.
              </div>
            </section>
          )}
          {page === 'Alerts' && (
            <section className="panel">
              <div className="section-title">
                <div className="segment">
                  <button aria-pressed={!unread} onClick={() => setUnread(false)}>
                    All alerts
                  </button>
                  <button aria-pressed={unread} onClick={() => setUnread(true)}>
                    Unread ({count})
                  </button>
                </div>
                <button className="textbtn" disabled={!count} onClick={() => mark(0)}>
                  <CheckCheck size={16} />
                  Mark all read
                </button>
              </div>
              <div className="alert-desc">
                <Bell size={16} />
                {state.settings.alerts
                  ? 'Upload limit of ' +
                    state.settings.threshold +
                    ' MB in ' +
                    state.settings.minutes +
                    ' min'
                  : 'New alerts are off'}
                . Select an alert to rewind to that time.
              </div>
              <AlertsList alerts={alertItems} open={investigate} />
            </section>
          )}
          {isReport && data && (
            <>
              <div className="report-head">
                <div className="segment">
                  {[86400, 604800].map((v) => (
                    <button
                      key={v}
                      aria-pressed={report === v}
                      onClick={() => {
                        setReport(v);
                        setShift(0);
                      }}
                    >
                      {v === 86400 ? 'Daily' : 'Weekly'}
                    </button>
                  ))}
                </div>
                <div className="report-dates">
                  <button
                    className="iconbtn"
                    aria-label="Previous period"
                    disabled={(shift + 1) * report >= state.settings.days * 86400}
                    onClick={() => setShift(shift + 1)}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <span>
                    {stamp(data.start)} – {stamp(Math.min(state.now, data.end))}
                  </span>
                  <button
                    className="iconbtn"
                    aria-label="Next period"
                    disabled={!shift}
                    onClick={() => setShift(shift - 1)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              </div>
              <section className="panel timeline">
                <div className="nums">
                  <Metric name="Downloaded" value={summary.down} dir="down" />
                  <Metric name="Uploaded" value={summary.up} dir="up" />
                  <Metric name="Total traffic" value={summary.down + summary.up} dir="total" />
                </div>
                <Graph data={data} slot={null} report />
                <div className="footnote">
                  {report === 86400 ? '10-minute' : 'Hourly'} totals ·{' '}
                  {percent(
                    Math.min(
                      report,
                      data.points.reduce((n, p) => n + p.seconds, 0),
                    ),
                    report,
                  )}{' '}
                  recorded · {amount(background, 1)} attributed to background activity
                </div>
              </section>
              <section className="panel">
                <div className="section-title">
                  <h2>Usage breakdown</h2>
                  <span className="subtitle">{apps.length} entries</span>
                </div>
                <AppsTable rows={apps} select={openApp} full />
              </section>
            </>
          )}
          {page === 'Settings' && (
            <SettingsPanel
              sample={sample}
              desktop={desktop}
              state={state}
              send={send}
              save={save}
              showDemo={showDemo}
            />
          )}
        </div>
      </main>
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button className="iconbtn" aria-label="Dismiss" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Root />);
