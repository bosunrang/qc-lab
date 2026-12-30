import { expiryBands } from './inventory/lot-expiry';
import { useLocation, useNavigate } from 'react-router-dom';
import { useReagentLots } from '../lib/useReagentLots';
import { firstIssueDays, stockLotStatus } from '../view-models/lot-comparison';
import { canWrite } from '../lib/permissions';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { InventoryData, InventoryItem, InventoryJournalQuery, InventoryVoucher } from '../../shared/qc-api';
import { catalogNames, JOURNAL_PAGE_SIZE, stockLedger } from '../../main/domain/inventory';
import type { JournalKind } from '../../main/domain/inventory-report-names';
import { uid } from '../../main/domain/text-utils';
import { useAsyncAction } from '../components/AsyncButton';
import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { RowActionButton, RowActionIcon } from '../components/RowActionButton';
import { TrashIcon } from '../components/BtnIcons';
import { useBusinessDay } from '../lib/useBusinessDay';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { normalizeSearchText } from '../lib/search-options';
import { isLanStation } from '../lib/runtime';
import { confirmDialog, errorDialog, infoDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { useAuthStore } from '../store/auth-store';
import { Editor, type EditorDraft, itemDraft } from './inventory/Editor';
import { CatalogActions } from './inventory/CatalogActions';
import { StockCounts } from './inventory/StockCounts';
import { CatalogDetail, ItemStatus } from './inventory/CatalogDetail';
import { StockCard, VoucherDetail } from './inventory/Details';
import { indexCatalog, journalEntries } from './inventory/catalog';
import { movementNote } from './inventory/movement-note';
import { Journal } from './inventory/Journal';
import { InventoryOverview } from './inventory/Overview';
import { StockExports } from './inventory/StockExports';
import { MovementEditor, type MovementStart } from './inventory/MovementEditor';
import { TableTitle } from '../components/TableTitle';
import { currentPeriod, date, groupStockLots, Icon, type Movement, movementIcons, PeriodPicker, periodValid, qty, Status, type StockRows, StockTable, tableRows } from './inventory/Shared';

const tabs = [
  { key: 'overview', label: 'Tổng quan' },
  { key: 'journal', label: 'Nhập xuất' },
  { key: 'stock', label: 'Tồn kho' },
  { key: 'counts', label: 'Kiểm kê' },
  { key: 'catalog', label: 'Danh mục' },
] as const;
type Tab = typeof tabs[number]['key'];
const itemFilters = { all:'Tất cả mặt hàng', active:'Đang quản lý', empty:'Hết tồn' };
type ItemFilter = keyof typeof itemFilters;
const lotFilters = { inStock:'Lô còn tồn', empty:'Lô hết tồn', all:'Tất cả lô' };
type LotFilter = keyof typeof lotFilters;
const alerts = [
  { label:lotFilters.inStock, tone:'success' },
  ...expiryBands,
];

function useInventoryData(today: string, request?: InventoryJournalQuery) {
  const [loaded,setLoaded] = useState<{data:InventoryData; request?:InventoryJournalQuery}>();
  const [error,setError] = useState('');
  const latest = useRef<Promise<void> | null>(null);
  const reload = useCallback(() => {
    // Sau khi lưu nháp, chỉ mở chi tiết khi đã có bản mới. Nếu thông báo đồng bộ
    // hoặc lấy lại tiêu điểm tạo lượt đọc kế tiếp, cùng chờ lượt đó hoàn thành.
    const task: Promise<void> = window.qcApi.getInventory(request).then(result => {
      if (latest.current !== task) return latest.current ?? undefined;
      if (!result.ok) { setError(result.error.message); return; }
      setError('');
      setLoaded({ data: result.data, request });
    }, (e: unknown) => {
      if (latest.current !== task) return latest.current ?? undefined;
      setError((e as Error).message);
    });
    latest.current = task;
    return task;
  }, [request]);
  useEffect(() => {
    void reload();
    window.addEventListener('focus',reload);
    return () => window.removeEventListener('focus',reload);
  },[reload,today]);
  useStoreInvalidation(['inventory_commands'],undefined,reload);
  // Chỉ dùng trang rút gọn khi vẫn đúng bộ lọc. Sổ đầy đủ có thể lọc ngay tại máy.
  const pending = !!loaded?.data.journal && loaded.request !== request;
  return { snapshot:loaded?.data, pending, error, reload };
}

export function InventoryPage() {
  const { today, clockError, refreshDay } = useBusinessDay();
  return <>
    <PageHeader title="Kho vật tư & hoá chất" />
    {clockError && <div className="alert rej" role="alert">{clockError} <button className="btn ghost" onClick={refreshDay}>Thử lại</button></div>}
    {today && <Inventory today={today} clockError={clockError} refreshDay={refreshDay} />}
  </>;
}

function Inventory({ today, clockError, refreshDay }: { today:string; clockError:string; refreshDay:() => Promise<string> }) {
  const user = useAuthStore(s => s.user);
  const admin = user?.role === 'admin' && !isLanStation();
  const write = canWrite(user?.role);
  const { state } = useLocation();
  const [tab,select] = useState<Tab>(state?.stock ? 'stock' : state?.catalog ? 'catalog' : tabs[0].key);
  const navigate = useNavigate();
  const [journalPeriod,setJournalPeriod] = useState(() => currentPeriod('today',today));
  const [stockPeriod,setStockPeriod] = useState(() => currentPeriod('all',today));
  const [page,setPage] = useState(1);
  const [controlOpen,setControlOpen] = useState(false);
  const selected = tab === 'journal' ? journalPeriod : stockPeriod;
  // Tổng quan và danh mục luôn phản ánh tồn hiện tại, độc lập với kỳ xem ở các thẻ khác.
  // Khi kho cập nhật sang ngày mới, chỉ các kỳ tương đối thay đổi theo.
  const period = tab !== 'journal' && tab !== 'stock' ? currentPeriod('all',today)
    : selected.mode === 'today' || selected.mode === 'all' ? currentPeriod(selected.mode,today) : selected;
  const [selectedGroup,setGroup] = useState('');
  const [query,setQuery] = useState<string>(state?.stock || state?.catalog || '');
  const [alert,filter] = useState(0);
  const [lotFilter,setLotFilter] = useState<LotFilter>('inStock');
  const [itemFilter,setItemFilter] = useState<ItemFilter>('all');
  const [kind,setKind] = useState<JournalKind>('');
  const [movement,start] = useState<MovementStart>();
  const { busy:opening, run:openMovement } = useAsyncAction(async (next: MovementStart) => {
    const day = await refreshDay();
    if (!day) return;
    detail('');
    start({ ...next, day });
  });
  const [latest,setLatest] = useState<{ voucherId:string; position:number }>();
  const [catalogId,inspect] = useState('');
  const [card,show] = useState<{itemId:string; lotId:string}>();
  const [{voucherId,lineId},setSelection] = useState({voucherId:'',lineId:''});
  function detail(voucherId: string, lineId = '') {
    setSelection({voucherId,lineId});
  }
  const [draft,edit] = useState<EditorDraft>();
  const valid = periodValid(period,today);
  const from = period.from;
  const to = valid ? period.to : '';
  // Tìm cả phiếu đã huỷ, lập sổ, xem chi tiết và kiểm tồn cần dữ liệu đầy đủ.
  const browse = tab === 'journal' && valid && !query.trim() && !movement && !voucherId && !controlOpen;
  const request = useMemo(() => browse ? {from,to,kind,page} : undefined,[browse,from,to,kind,page]);
  const { snapshot, pending, error, reload } = useInventoryData(today,request);
  const data = useMemo(() => snapshot && today !== snapshot.today ? { ...snapshot, today } : snapshot, [snapshot, today]);
  // Dùng cùng dấu Lô mới với nhật ký. Bảng tồn đọc đủ lịch sử, kể cả các lần xuất trước kỳ lọc.
  const issuedLots = useMemo(() => firstIssueDays(data), [data]);
  const comparisons = useReagentLots(tab === 'stock' || card || movement?.kind === 'out' ||
    (tab === 'journal' && issuedLots.size > 0) ? 'stock' : null);
  const ledger = useMemo(() => data && (data.journal ? journalEntries(data) : stockLedger(data,from,to)),[data,from,to]);
  const duplicateNames = useMemo(() => data && tab === 'catalog'
    ? [...catalogNames(data)].filter(([,items]) => items.length > 1) : [], [data,tab]);
  const catalog = useMemo(() => data && indexCatalog(data), [data]);
  const emptyItems = useMemo(() => {
    if (!data || !ledger || (tab !== 'overview' && tab !== 'catalog')) return [];
    const stocked = new Set(ledger.lots.filter(l => l.end > 0).map(l => l.item_id));
    return data.items.filter(i => i.active && !stocked.has(i.id));
  }, [data,ledger,tab]);
  const { busy:deleting, run:removeItem } = useAsyncAction(async (item: InventoryItem) => {
    if (!data || data.journal) return;
    await deleteItem(item, data);
  });
  const loadError = error && <div className="alert rej" role="alert">{error} <button className="btn ghost" onClick={reload}>Tải lại</button></div>;
  if (!data || !ledger || !catalog || (data.journal && tab !== 'journal')) {
    return loadError || <div className="hint">Đang tải kho…</div>;
  }
  const { items, groups, products } = catalog;
  // Nhóm cuối cùng có thể vừa được đổi tên hoặc xoá trên máy khác.
  const group = groups.includes(selectedGroup) ? selectedGroup : '';
  const catalogItem = items.get(catalogId)?.item;
  const cardItem = card && items.get(card.itemId)?.item;
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  function matches(id: string, lot = '', extra = '') {
    const entry = items.get(id);
    if (!entry || (group && entry.item.category !== group)) return false;
    if (!terms.length) return true;
    const haystack = entry.text + ' ' + normalizeSearchText(lot + ' ' + extra);
    return terms.every(term => haystack.includes(term));
  }
  const lots = tab === 'stock' ? ledger.lots.filter(l => matches(l.item_id,l.lot)) : [];
  const stockGroups = groupStockLots(lots,period.to);
  const filtered = lotFilter === 'all' ? lots
    : lotFilter === 'empty' ? lots.filter(l => l.end === 0) : stockGroups[alert];
  const originOf = (v: InventoryVoucher) => ledger.origins.get(v.id) ?? v;
  const entries = tab === 'journal' && !pending ? ledger.movements.filter(({voucher:v,line,lot}) =>
    matches(lot.item_id,lot.lot,[v.number,originOf(v).actor,line.item_name,v.recipient,movementNote(line,v.note)].join(' '))) : [];
  const current = !data.journal && data.vouchers.find(v => v.id === voucherId);
  function changeTab(next: Tab) {
    setItemFilter('all');
    select(next); setControlOpen(false); setPage(1); setQuery(''); setGroup(''); filter(0); setKind(''); setLatest(undefined); detail('');
  }
  async function deleteItem(item: InventoryItem, data: InventoryData) {
    if (data.lots.some(l => l.item_id === item.id)) {
      const hint = item.active ? ' Để ngừng dùng, chọn Sửa mặt hàng → Thiết lập nâng cao, bỏ chọn “Đang dùng” rồi lưu.' : ' Mặt hàng này đã ngừng dùng.';
      return infoDialog(`“${item.name}” đã có giao dịch trong kho.` + hint, { title:'Không thể xoá mặt hàng',type:'warn' });
    }
    const ok = await confirmDialog(`Xoá “${item.name}” (mã ${item.source_code || item.code}) khỏi danh mục? Thao tác này không thể hoàn tác.`, {
      title:'Xoá mặt hàng',intent:'delete',confirmLabel:'Xoá mặt hàng',cancelLabel:'Huỷ',danger:true,
    });
    if (!ok) return;
    try {
      const result = await window.qcApi.saveInventoryAdmin({
        requestId:uid() + uid(),revision:data.revision,draft:{kind:'deleteItem',id:item.id},
      });
      if (!result.ok) return errorDialog(result.error.message,{ title:'Chưa xoá được mặt hàng' });
      inspect('');
      showToast('Đã xoá ' + item.name + ' khỏi danh mục.');
      reload();
    } catch (e) { await errorDialog((e as Error).message,{ title:'Chưa xoá được mặt hàng' }); }
  }
  function savedMovement(id: string, day: string, again: boolean, message: string, serverDay: string) {
    if (!movement) return;
    if (movement.edit) detail('');
    showToast(message);
    if (tab === 'journal') {
      const position = movement.edit?.position ?? 1;
      setLatest({voucherId:id,position});
      setQuery('');
      if (kind !== movement.kind) setKind('');
      const outside = !valid || day < period.from || day > period.to || (period.mode === 'today' && day !== serverDay);
      if (outside) setJournalPeriod({ mode:'range',from:day,to:day });
      // Phiếu vừa ghi đứng đầu ngày của nó. Tính cả các dòng đứng trước dòng sửa trong cùng phiếu.
      const newer = outside || day === period.to ? 0 : ledger?.movements.reduce((count, {voucher:v}) =>
        v.day > day && v.id !== movement.edit?.voucherId && (kind !== movement.kind || kind === v.kind) ? count + 1 : count, 0) ?? 0;
      setPage(1 + Math.floor((newer + position - 1) / JOURNAL_PAGE_SIZE));
    }
    // Phiếu kế tiếp phải dùng số dư và phiên bản mới, đồng thời có mã lệnh ghi riêng.
    start(again ? { kind:movement.kind,day,after:id } : undefined);
    reload();
  }
  const add = <button className="btn teal" onClick={() => edit(itemDraft())}>+ Thêm mặt hàng</button>;
  const showComparisons = tab === 'stock' && comparisons.enabled;
  function comparisonLink(lot: Movement['lot']) {
    const links = comparisons.data;
    if (!comparisons.enabled || !lot.lot || !links) return null;
    const { id } = lot;
    const { row, eventExempt, notRequired, label, style } = stockLotStatus(lot, links);
    if (!row && !eventExempt && !issuedLots.has(id)) return null;
    if (notRequired) return <span className={style + ' stock-not-required'}>{label}</span>;
    if (!row && (!write || !lot.item.active)) return <span className={style}>{label}</span>;
    const title = row ? 'Mở hồ sơ mới nhất · ' + row.reagent + ' · ' + date(row.date) : 'Lập hồ sơ so sánh';
    return <button type="button" className={style + ' stock-comparison'} title={title}
      onClick={event => {
        event.stopPropagation();
        navigate(row ? '/reagent?record=' + encodeURIComponent(row.id) : '/reagent?lot=' + encodeURIComponent(id));
      }}>
      {label}<RowActionIcon kind="next" />
    </button>;
  }
  let headers: string[] = [];
  let catalogItems: InventoryItem[] = [];
  let rows: StockRows | undefined;
  let empty: ReactNode;
  if (tab === 'stock') {
    const adjusted = filtered.some(l => l.adjustment !== 0);
    const disposed = filtered.some(l => l.disposed !== 0);
    headers = ['Mặt hàng','Số lô','Hạn dùng','ĐVT','Đầu kỳ','Nhập','Xuất',...(disposed ? ['Huỷ'] : []),...(adjusted ? ['Điều chỉnh'] : []),'Cuối kỳ','Trạng thái',...(showComparisons ? ['So sánh lô'] : []),'Thẻ kho'];
    rows = tableRows(filtered, l => [
      <><b>{l.item.name}</b><div className="hint">{l.item.category}{!l.item.active && ' · Ngừng dùng'}</div></>,
      l.lot || '—',date(l.expiry),l.item.unit,qty(l.start),qty(l.incoming),qty(l.outgoing),
      ...(disposed ? [qty(l.disposed)] : []),...(adjusted ? [qty(l.adjustment)] : []),<b>{qty(l.end)}</b>,
      <Status lot={l} day={period.to} />, ...(showComparisons ? [comparisonLink(l) ?? '—'] : []),
      <RowActionButton kind="detail" label={'Thẻ kho ' + l.item.name + ' ' + l.lot}
        onClick={() => show({itemId:l.item_id,lotId:l.id})} />,
    ]);
    if (!data.items.length) empty = <><b>Kho chung chưa có mặt hàng</b>{admin && <><span>Thêm mặt hàng hoặc nhập danh mục từ Excel trước khi nhập kho.</span>
      <button className="btn ghost" onClick={() => changeTab('catalog')}>Mở danh mục</button></>}</>;
    else if (!data.lots.length) empty = 'Chưa có số dư. Phiếu nhập kho đầu tiên sẽ được ghi nhận ở đây.';
  } else if (tab === 'catalog') {
    headers = ['Mặt hàng','ĐVT','Mã hàng','Nhóm','Đơn vị cung cấp','Tình trạng',''];
    const candidates = itemFilter === 'empty' ? emptyItems : data.items;
    catalogItems = candidates.filter(i => (itemFilter !== 'active' || i.active) && matches(i.id));
    rows = tableRows(catalogItems, i => [
      <b>{i.name}</b>, i.unit, i.source_code || i.code, i.category, i.supplier || '—',
      <ItemStatus item={i} />,
      <RowActionButton kind="detail" className="stock-inspect" label={'Chi tiết ' + i.name}
        aria-haspopup="dialog" aria-expanded={catalogId === i.id} onClick={() => inspect(i.id)} />,
    ]);
    if (!data.items.length) empty = 'Chưa có mặt hàng trong danh mục.';
  }
  const canPost = products.length > 0;
  const savedLineId = latest && data.lines.find(l => l.voucher_id === latest.voucherId && l.position === latest.position)?.id;
  const actions = write && <>
    {admin && <button className="btn ghost" disabled={opening || !data.lots.length} onClick={() => openMovement({kind:'dispose',day:data.today})}><TrashIcon />Xuất huỷ</button>}
    <button className="btn ghost" disabled={opening || !canPost} onClick={() => openMovement({kind:'in',day:data.today})}><Icon path={movementIcons.in} />Nhập kho</button>
    <button className="btn teal" disabled={opening || !canPost || !data.lots.length} onClick={() => openMovement({kind:'out',day:data.today})}><Icon path={movementIcons.out} />Xuất kho</button>
  </>;
  return <div className="config-shell stock-page">
    {loadError}
    <nav className="config-shell-tabs" aria-label="Quản lý kho"><div className="config-shell-tabs-scroll">
      {tabs.map(({key,label}) => <button key={key} className={tab === key ? 'on' : ''} aria-pressed={tab === key} onClick={() => changeTab(key)}><b>{label}</b></button>)}
    </div></nav>
    {tab === 'stock' && <div className="stock-summary">{alerts.map(({label,tone},i) =>
      <button key={label} data-tone={tone} aria-pressed={alert === i && lotFilter === 'inStock'} onClick={() => { filter(i); setLotFilter('inStock'); }}>
        <StatCard label={label} value={valid ? stockGroups[i].length : '—'} />
      </button>)}</div>}
    {tab === 'overview' ? <InventoryOverview today={today} ledger={ledger} activeCount={products.length}
      emptyItems={emptyItems} hasItems={!!data.items.length} inspect={inspect} detail={detail}
      openLot={l => show({itemId:l.item_id,lotId:l.id})}
      openCatalog={value => { changeTab('catalog'); setItemFilter(value); }}
      openStock={value => {
        changeTab('stock'); setStockPeriod(currentPeriod('all',today)); setLotFilter('inStock'); filter(value);
      }}
      openJournal={() => { changeTab('journal'); setJournalPeriod(currentPeriod('all',today)); }} />
    : tab === 'counts' ? <StockCounts data={data} admin={admin} write={write} reload={reload} />
    : <section className="config-shell-main">
      {tab === 'journal' ? <Journal pending={pending} savedLineId={savedLineId} data={data} entries={entries} selectedLine={current ? lineId : ''} valid={valid} period={period} setPeriod={p => { setPage(1); setJournalPeriod(p); }}
        page={page} changePage={setPage} setControlOpen={setControlOpen}
        query={query} setQuery={q => { setPage(1); setQuery(q); }} kind={kind} setKind={k => { setPage(1); setKind(k); }} archive={ledger.archived} originOf={originOf} actions={actions}
        comparisonLink={comparisonLink} detail={detail} /> : <>
      <div className="rcfg-toolbar">
        <TableTitle>{tab === 'stock' ? 'Tồn theo lô' : 'Danh mục mặt hàng'}</TableTitle>
        {tab === 'stock' && comparisons.error && <button className="btn ghost sm" title={comparisons.error} onClick={comparisons.retry}>Tải lại so sánh</button>}
        {tab === 'catalog' && <select aria-label="Tình trạng mặt hàng" value={itemFilter}
          onChange={e => setItemFilter(e.target.value as ItemFilter)}>
          {Object.entries(itemFilters).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
        {tab === 'stock' && <PeriodPicker variant="stock" period={period} today={data.today} change={setStockPeriod} />}
        {tab === 'stock' && <select aria-label="Tình trạng tồn kho" value={lotFilter}
          onChange={e => { setLotFilter(e.target.value as LotFilter); filter(0); }}>
          {Object.entries(lotFilters).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
        <select aria-label="Nhóm mặt hàng" value={group} onChange={e => setGroup(e.target.value)}><option value="">Tất cả nhóm</option>{groups.map(g => <option key={g}>{g}</option>)}</select>
        <input type="search" className="search-input" aria-label="Tìm trong kho" placeholder={tab === 'catalog' ? 'Tìm tên, mã, đơn vị cung cấp…' : 'Tìm tên, mã, số lô…'} value={query} onChange={e => setQuery(e.target.value)} />
        {tab === 'stock' && <StockExports lots={filtered} period={period} valid={valid && !error && !clockError} group={group} query={query}
          filter={alert ? alerts[alert].label : lotFilters[lotFilter]} />}
        {tab === 'catalog' && <>
          {admin && add}
          <CatalogActions items={catalogItems} today={data.today} canImport={admin} reload={reload} />
        </>}
      </div>
      {!!duplicateNames.length && <div role="alert">Tên hoặc tên cũ trùng nhau. Kiểm tra các mã hàng trước khi giao dịch.
        {duplicateNames.map(([name,items]) => <div key={name}>{name} · {items.map(i => i.code).join(', ')}</div>)}
      </div>}
      <StockTable key={JSON.stringify([tab,period,group,query,alert,lotFilter,itemFilter])} variant={showComparisons ? 'stock-lots stock-with-comparisons' : tab === 'stock' ? 'stock-lots' : 'stock-catalog'}
        headers={headers} rows={valid ? rows : undefined} unit={tab === 'stock' ? 'lô' : 'mặt hàng'} active={tab === 'stock' && card ? filtered.findIndex(l => l.id === card.lotId) : -1}
        empty={valid ? empty : 'Kiểm tra khoảng ngày. Ngày kết thúc không được sau hôm nay.'} />
      </>}
    </section>}
    {catalogItem && <CatalogDetail item={catalogItem} ledger={ledger} today={data.today} close={() => inspect('')}
      actions={admin ? {edit:() => edit(itemDraft(catalogItem)),remove:() => removeItem(catalogItem),deleting} : undefined}
      openCard={lotId => show({itemId:catalogItem.id,lotId})} detail={detail} />}
    {card && cardItem && <StockCard data={data} item={cardItem} initialLotId={card.lotId}
      admin={admin} links={comparisons.enabled ? comparisons.data : undefined} reload={reload}
      initial={period} detail={detail} close={() => show(undefined)} />}
    {current && <VoucherDetail data={data} voucher={current} origin={originOf(current)} admin={admin} write={write} edit={edit} detail={detail}
      lineId={lineId} repeat={openMovement} revise={start}
      removed={() => { detail(''); reload(); }} close={() => detail('')} />}
    {!data.journal && movement && (!movement.after || data.vouchers.some(v => v.id === movement.after)) &&
      <MovementEditor comparisons={comparisons} issuedLots={issuedLots} refreshDay={refreshDay} key={movement.after}
        initial={movement} data={data} products={products} close={() => start(undefined)} saved={savedMovement} />}
    {draft && <Editor initial={draft} data={data} close={() => edit(undefined)} saved={() => {
      const confirmation = { item:'Đã lưu mặt hàng.', request:'Đã gửi đề nghị sửa phiếu.',
        reverse:'Đã ghi phiếu đảo.' };
      showToast(confirmation[draft.kind]);
      edit(undefined);
      reload();
    }} />}
  </div>;
}
