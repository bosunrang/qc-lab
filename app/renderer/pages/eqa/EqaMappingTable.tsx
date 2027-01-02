import { Fragment, useState } from 'react';
import { SearchSelect } from '../../components/SearchSelect';
import type { SearchSelectOption } from '../../lib/search-options';
import type { EqaCheckedRowDraft } from '../../../shared/qc-api';
import type { groupImportMappings, MappingDraft } from './import-model';

type MappingReview = ReturnType<typeof groupImportMappings>;
type MappingItem = MappingReview['pairs'][number];
type Filter = 'all' | 'action' | 'review';

function ReportPosition({ rows }: { rows: EqaCheckedRowDraft[] }) {
  if (rows.length === 1) {
    const { ref, sample } = rows[0];
    const page = ref.match(/trang (\d+)$/i)?.[1];
    return <span title={ref}>{page ? `Trang ${page}` : ref}
      {sample && <span className="eqa-sub">Mẫu {sample}</span>}
    </span>;
  }
  return <details>
    <summary>{rows.length} dòng</summary>
    {rows.map(({ ref, sample }, index) => <span className="eqa-sub" key={index}>{sample && `Mẫu ${sample} · `}{ref}</span>)}
  </details>;
}

const MAPPING_ORIGIN = {
  auto: ['Tự động', 'QC Lab tự chọn vì chỉ có một xét nghiệm phù hợp trên máy này.'],
  manual: ['Thủ công', 'Bạn đã chọn xét nghiệm trong lần nhập này.'],
  saved: ['Từ lần trước', 'Dùng lại ánh xạ đã lưu của chương trình trên máy này.'],
} as const;

function MappingStatus({ item, draft, pending, failed }: {
  item: MappingItem; draft?: MappingDraft; pending: boolean; failed: boolean;
}) {
  if (failed) return <span className="tag none">Chưa kiểm tra</span>;
  if (pending) return <span className="tag none">Đang kiểm tra</span>;
  if (item.pair.mappingIssue === 'duplicate') return <span className="tag rej">Trùng ánh xạ</span>;
  if (item.pair.mappingIssue === 'invalid') return <span className="tag warn">Cần chọn lại</span>;
  if (item.hasError) return <span className="tag rej">Lỗi dữ liệu</span>;
  if (!item.pair.test_id) return <span className="tag warn">Chưa chọn</span>;
  const [label, description] = MAPPING_ORIGIN[draft?.testId === item.pair.test_id ? draft.origin : 'saved'];
  return <><span className="tag ok">Đã ánh xạ</span><span className="eqa-sub" title={description}>{label}</span></>;
}

export function EqaMappingTable({ review, selections, options, onSelect, loading, failed }: {
  review: MappingReview; selections: Record<string, MappingDraft>; options: ReadonlyMap<string, SearchSelectOption[]>;
  onSelect: (item: MappingItem, testId: string) => void; loading: boolean; failed: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const { pairs, unpaired, needsAction, needsReview } = review;
  const visible = pairs.filter((item) => filter === 'action' ? item.needsAction : filter === 'review' ? item.hasWarning : true);
  const filters: [Filter, string, number][] = [['all', 'Tất cả', pairs.length], ['action', 'Cần xử lý', needsAction]];
  if (needsReview) filters.push(['review', 'Đối chiếu z', needsReview]);

  return <section className="eqa-import-block" aria-label="Ánh xạ xét nghiệm">
    <div className="eqa-import-heading">
      <h3>Ánh xạ sang xét nghiệm trong danh mục</h3>
      <div className="dayseg compact" role="group" aria-label="Lọc trạng thái ánh xạ">
        {filters.map(([id, label, count]) => <button type="button" key={id} className={filter === id ? 'on' : ''}
          aria-pressed={filter === id} onClick={() => { setFilter(id); setExpanded(null); }}>{label} ({count})</button>)}
      </div>
    </div>
    {unpaired.length > 0 && <div className="alert rej" role="alert">
      <ul className="eqa-list">{unpaired.map((row, index) => <li key={index}>
        {[row.ref, row.code, row.instrument, ...row.errors, ...row.warnings].filter(Boolean).join(' · ')}
      </li>)}</ul>
    </div>}
    {visible.length ? <div className="eqa-table-wrap eqa-map-table-wrap">
      <table className="eqa-table eqa-center-rest" aria-busy={loading}>
        <thead><tr><th>Mã thông số</th><th>Máy</th><th>Vị trí PDF</th><th>Xét nghiệm trong danh mục</th><th>Trạng thái</th></tr></thead>
        <tbody>
          {visible.map((item) => {
            const { key, pair, rows, issues } = item;
            const checked = pair.test_id ?? '';
            const value = !loading && pair.mappingIssue === 'invalid' ? checked : selections[key]?.testId ?? checked;
            const choices = options.get(pair.instrument_id ?? '') ?? [];
            const showIssues = item.hasError || filter === 'review' || expanded === key;
            return <Fragment key={key}>
              <tr>
                <td>
                  <b className="eqa-strong">{pair.code}</b>
                  {item.hasWarning && !item.hasError && filter !== 'review' &&
                    <button type="button" className="eqa-import-check" aria-expanded={showIssues}
                      aria-label={`Đối chiếu z của ${pair.code} trên ${pair.instrument}`}
                      onClick={() => setExpanded(showIssues ? null : key)}>{showIssues ? 'Thu gọn' : 'Đối chiếu z'}</button>}
                </td>
                <td>{pair.instrument}</td>
                <td><ReportPosition rows={rows} /></td>
                <td>
                  <SearchSelect ariaLabel={`Xét nghiệm cho ${pair.code} trên ${pair.instrument}`}
                    placeholder={choices.length ? 'Gõ tên hoặc mã xét nghiệm…' : 'Máy chưa có xét nghiệm đang dùng'} value={value}
                    options={choices} suggestedValues={pair.suggestions} onChange={(testId) => onSelect(item, testId)} />
                </td>
                <td><MappingStatus item={item} draft={selections[key]} pending={loading && value !== checked} failed={failed} /></td>
              </tr>
              {showIssues && issues.length > 0 && <tr><td colSpan={5}>
                {issues.map(({ ref, sample, errors, warnings }, index) => <div className="eqa-import-issue" key={index}>
                  {rows.length > 1 && <span>{[sample && `Mẫu ${sample}`, ref].filter(Boolean).join(' · ')}</span>}
                  {errors.length > 0 && <div className="eqa-import-error">{errors.join(' · ')}</div>}
                  {warnings.length > 0 && <div className="eqa-import-warning">{pair.code} · {warnings.join(' · ')} (không chặn ghi)</div>}
                </div>)}
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
      </table>
    </div> : pairs.length > 0 && <div className="eqa-import-heading" role="status">
      Không còn cặp mã và máy cần xử lý.
      <button type="button" className="btn ghost sm" onClick={() => setFilter('all')}>Xem tất cả</button>
    </div>}
  </section>;
}
