import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { viDate } from '../../../main/domain/local-date';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { canUserAccessPage } from '../../lib/permissions';
import { normalizeSearchText } from '../../lib/search-options';
import { useAuthStore } from '../../store/auth-store';
import { MachineZPanel } from './MachineZPanel';
import { QcProgress } from './QcProgress';
import type { buildDashboardViewModel, DashboardDevice, DashboardTestItem } from '../../view-models/dashboard-view-model';

type Model = ReturnType<typeof buildDashboardViewModel>;
type DeviceProps = { device: DashboardDevice; today: string; canOpenEntry: boolean };

const tags = {
  rej: ['rej', 'Có vi phạm'], warn: ['warn', 'Cảnh báo'], target: ['warn', 'Thiếu Mean/SD'],
  idle: ['none', 'Chưa chạy'], partial: ['none', 'Chưa đủ mức'], ok: ['ok', 'Đạt'],
} as const;

function DeviceNotes({ device }: { device: DashboardDevice }) {
  const notes = [
    { count: device.rejected, label: 'bị loại', tone: 'rej' },
    { count: device.warnings, label: 'cảnh báo', tone: 'warn' },
    { count: device.missing, label: 'thiếu Mean/SD', tone: 'warn' },
  ].filter(note => note.count > 0);
  if (!notes.length) return null;
  return <span className="dash-device-notes">
    {notes.map(({ count, label, tone }) =>
      <span key={label} className="dash-device-note" data-tone={tone}
        title={count + ' xét nghiệm ' + label + ' trên ' + device.name}>{count} {label}</span>)}
  </span>;
}

function DeviceTest({ test, today, canOpenEntry }: { test: DashboardTestItem; today: string; canOpenEntry: boolean }) {
  const { alertLevel: alert, missingTarget: missing, entry } = test;
  const note = alert ? (alert.latestVerdict === 'rej' ? 'Bị loại' : 'Cảnh báo')
    : missing ? 'Thiếu Mean/SD' : test.missingToday
      ? test.todayCount < test.levels.length ? 'Chưa nhập hôm nay' : 'Chưa đủ mức' : 'Đạt';
  const date = alert && entry.sheetDate;
  const rules = alert?.latestRules.join(' · ');
  const summary = (alert || missing || test.missingToday ? 'M' + entry.level : test.levels.length + ' mức') + ' · ' + note;
  const title = [test.testName, summary, date && viDate(date), rules].filter(Boolean).join(' · ');
  const details = <>
    <strong>{test.testName}</strong>
    <span data-tone={alert?.latestVerdict ?? (missing ? 'warn' : undefined)}>
      {summary}
      {date && date !== today && <> · <time dateTime={date}>{viDate(date)}</time></>}
      {rules && ' · ' + rules}
    </span>
  </>;
  return canOpenEntry
    ? <Link className="dash-device-test" title={title} to="/entry" state={entry}>{details}</Link>
    : <div className="dash-device-test" title={title}>{details}</div>;
}

function completionLabel(device: DashboardDevice) {
  return device.complete + '/' + device.tests.length + ' xét nghiệm đủ mức QC hôm nay';
}

function DeviceTestsDrawer({ device, today, canOpenEntry, onClose }: DeviceProps & { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const results = useRef<HTMLDivElement>(null);
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  // Lọc ngay trên danh sách đã xếp theo mức ưu tiên, giữ nguyên dữ liệu biểu đồ.
  const matches = terms.length ? device.tests.filter(test => {
    const text = normalizeSearchText(test.testName + ' ' + (test.testAbbreviation ?? ''));
    return terms.every(term => text.includes(term));
  }) : device.tests;
  return <Modal placement="right" className="dash-tests-drawer" title={'Xét nghiệm · ' + device.name}
    subtitle={completionLabel(device)} onClose={onClose} guardUnsaved={false}>
    <div className="dash-device-search">
      <input type="search" aria-label={'Tìm xét nghiệm trên ' + device.name} placeholder="Tìm tên, mã…"
        value={query} onChange={event => {
          setQuery(event.target.value);
          results.current?.scrollTo(0, 0);
        }} />
      <span role="status">{matches.length}/{device.tests.length}</span>
    </div>
    <div className="dash-device-tests" ref={results} role="region" aria-label={'Xét nghiệm trên ' + device.name}>
      {matches.map(test => <DeviceTest key={test.testId} test={test} today={today} canOpenEntry={canOpenEntry} />)}
      {!matches.length && <div className="dash-device-empty">Không tìm thấy xét nghiệm phù hợp.</div>}
    </div>
  </Modal>;
}

function DeviceCard({ device, today, canOpenEntry, selected, onSelect }: DeviceProps & {
  selected: boolean; onSelect: () => void;
}) {
  const [testsOpen, setTestsOpen] = useState(false);
  const [tone, status] = tags[device.state];
  const latest = device.latest ? 'Gần nhất ' + viDate(device.latest) : 'Chưa có điểm';
  const testsLabel = 'Xem xét nghiệm trên ' + device.name;
  return <article className="dash-device" data-tone={tone} data-selected={selected}>
    <button type="button" className="dash-device-button" title={device.name + ' · ' + latest}
      aria-current={selected} onClick={onSelect}>
      <span className="dash-split dash-device-label">
        <strong>{device.name}</strong>
        <span className={'tag ' + tone}>{status}</span>
      </span>
      <span className="dash-split">
        <span>{device.section || device.tests.length + ' xét nghiệm'}</span>
        {device.latest !== today && <span>{latest}</span>}
      </span>
      <span className="dash-split">
        <span title={completionLabel(device)}>
          <b>{device.complete}/{device.tests.length}</b> đủ mức QC
        </span>
        <DeviceNotes device={device} />
      </span>
      <QcProgress counts={device.progress} total={device.tests.length} />
    </button>
    <button type="button" className="row-action is-detail dash-device-more" title={testsLabel}
      aria-label={testsLabel} aria-haspopup="dialog" onClick={() => { onSelect(); setTestsOpen(true); }}>
      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" />
      </svg>
    </button>
    {testsOpen && <DeviceTestsDrawer device={device} today={today}
      canOpenEntry={canOpenEntry} onClose={() => setTestsOpen(false)} />}
  </article>;
}

export function DeviceOverview({ model, today }: { model: Model; today: string }) {
  const { devices, tests, kpi } = model;
  const started = devices.filter(device => device.started).length;
  const canOpenEntry = useAuthStore(state => canUserAccessPage('entry', state.user));
  const [filter, setFilter] = useState('all');
  const [machine, setMachine] = useState('');
  const options = [
    { key: 'all', name: 'Tất cả', rows: devices },
    { key: 'rej', name: 'Vi phạm', rows: devices.filter(d => d.rejected > 0) },
    { key: 'warn', name: 'Cảnh báo', rows: devices.filter(d => d.warnings > 0) },
    { key: 'partial', name: 'Chưa đủ mức', rows: devices.filter(d => d.started && d.complete < d.tests.length) },
    { key: 'idle', name: 'Chưa chạy', rows: devices.filter(d => !d.started) },
    { key: 'ok', name: 'Đạt', rows: devices.filter(d => d.state === 'ok') },
  ];
  const missing = devices.filter(d => d.missing > 0);
  if (missing.length || filter === 'target') options.push({ key: 'target', name: 'Thiếu Mean/SD', rows: missing });
  const active = options.find(option => option.key === filter) ?? options[0];
  const selected = active.rows.find(device => device.id === machine)
    ?? active.rows.find(device => device.latest) ?? active.rows[0];

  return <section className="dash-devices" aria-label="Giám sát theo máy">
    <div className="dash-split">
      <div className="dash-monitor-title">
        <h2>Giám sát theo máy</h2>
        <span role="status" title={model.moodText}>
          {started}/{devices.length} máy đã chạy · {kpi.completeTests}/{tests.length} XN đủ mức
        </span>
      </div>
      <div className="dash-device-filters" role="group" aria-label="Lọc máy">
        {options.map(option => <button type="button" key={option.key} aria-label={option.name + ', ' + option.rows.length + ' máy'}
          title={option.rows.length + ' máy · ' + option.name + '. Một máy có thể thuộc nhiều nhóm.'}
          className={filter === option.key ? 'on' : ''} aria-pressed={filter === option.key}
          onClick={() => setFilter(option.key)}>{option.name}<b className="count">{option.rows.length}</b></button>)}
      </div>
    </div>
    {selected ? <div className="dash-monitor">
      <section className="panel dash-machines" aria-label="Danh sách máy">
        <div className="panel-head">
          <h2 className="panel-title">Danh sách máy</h2>
          <time dateTime={today}>{viDate(today)}</time>
        </div>
        <div className="dash-devices-grid" key={active.key}>
          {active.rows.map(device => <DeviceCard key={device.id} device={device} today={today}
            canOpenEntry={canOpenEntry} selected={selected.id === device.id} onSelect={() => setMachine(device.id)} />)}
        </div>
      </section>
      <MachineZPanel key={selected.id} device={selected} today={today} canOpenEntry={canOpenEntry} />
    </div> : <EmptyState size="compact" title={filter === 'idle' ? 'Tất cả máy đã chạy QC hôm nay' : 'Không có máy phù hợp với bộ lọc'} />}
  </section>;
}
