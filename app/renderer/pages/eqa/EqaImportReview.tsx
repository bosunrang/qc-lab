import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEqaStore } from '../../store/eqa-store';
import { useManageStore } from '../../store/manage-store';
import { BackButton } from '../../components/BackButton';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import type { SearchSelectOption } from '../../lib/search-options';
import type { EqaImportPreview } from '../../../shared/qc-api';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { Facts, roundLabel } from './shared';
import { EqaMappingTable } from './EqaMappingTable';
import { EqaResultsSummary } from './EqaResultsSummary';
import { EMPTY_IMPORT_DRAFT, groupImportMappings, importInput, IMPORT_TITLE, suggestedMappings, type EqaBatchItem, type ImportDraft, type ImportDraftUpdate } from './import-model';

export function EqaImportReview({ item, draft = EMPTY_IMPORT_DRAFT, onDraft, onClose, onBack, onImported, backLabel = 'Quay lại chọn máy' }: {
  item: EqaBatchItem; draft?: ImportDraft; onDraft: ImportDraftUpdate; onClose: () => void; onBack: () => void; onImported: (roundId: string, instrumentId: string) => void; backLabel?: string;
}) {
  const { source, sourceName } = item;
  const { preview: runPreview, importRound } = useEqaStore(useShallow((s) => ({ preview: s.preview, importRound: s.importRound })));
  const { tests, instruments } = useManageStore(useShallow((s) => ({ tests: s.tests, instruments: s.instruments })));
  const { mappings, replaceReason } = draft;
  const setMappings = useCallback((change: (mappings: ImportDraft['mappings']) => ImportDraft['mappings']) =>
    onDraft(item.key, (d) => ({ ...d, mappings: change(d.mappings) })), [item.key, onDraft]);
  const [showFacts, setShowFacts] = useState(false);
  const [preview, setPreview] = useState<EqaImportPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seeded = useRef(false);

  const testOptions = useMemo(() => {
    const instrumentName = new Map(instruments.filter((i) => i.active).map((i) => [i.id, i.name]));
    const byInstrument = new Map<string, SearchSelectOption[]>();
    for (const test of tests) {
      const machine = instrumentName.get(test.instrument_id);
      if (!test.active || !machine) continue;
      const options = byInstrument.get(test.instrument_id) ?? [];
      options.push({ value: test.id, label: `${test.name} · ${machine}`, keywords: `${test.name} ${machine} ${test.unit} ${test.method}` });
      byInstrument.set(test.instrument_id, options);
    }
    for (const options of byInstrument.values()) options.sort((a, b) => a.label.localeCompare(b.label, 'vi'));
    return byInstrument;
  }, [tests, instruments]);

  const previewInput = useMemo(() => importInput(item, mappings), [item, mappings]);

  useEffect(() => {
    let alive = true;
    // Giữ bản xem trước cũ trong lúc kiểm lại: xoá đi thì bảng ánh xạ bị gỡ khỏi
    // DOM sau mỗi lần chọn, ô vừa chọn mất focus và vị trí cuộn. Nút ghi vẫn
    // khoá khi `loading`, nên không ghi được theo bản cũ.
    setLoading(true); setError('');
    void runPreview(previewInput).then((result) => {
      if (!alive) return;
      setLoading(false);
      if (!result.ok) { setError(result.error.message); return; }
      setError(''); setPreview(result.data);
      // Cặp chưa ánh xạ có đúng MỘT gợi ý thì điền sẵn; người dùng vẫn xem và đổi được trước khi ghi.
      if (!seeded.current) {
        seeded.current = true;
        const initial = suggestedMappings(result.data.pairs);
        if (Object.keys(initial).length) {
          setLoading(true);
          setMappings((current) => ({ ...initial, ...current }));
        }
      }
    }).catch((e) => { if (alive) { setLoading(false); setError(e instanceof Error ? e.message : 'Không xem trước được dữ liệu.'); } });
    return () => { alive = false; };
  }, [previewInput, runPreview, setMappings]);

  const needsReplaceReason = !!preview?.existing?.needs_reason && replaceReason.trim().length < 10;
  const review = useMemo(() => preview && groupImportMappings(preview), [preview]);
  const canImport = !!preview && !loading && !busy && !error && preview.blocking === 0 && !needsReplaceReason && source.errors.length === 0;

  async function submit() {
    setBusy(true); setError('');
    try {
      const result = await importRound({ ...previewInput, replaceReason, expectedVersion: preview?.existing?.row_version,
        expectedMappingFingerprint: preview?.mapping_fingerprint });
      setBusy(false);
      if (!result.ok) {
        await errorDialog(result.error.message, { title: 'Chưa nhập được đợt ngoại kiểm' });
        if (result.error.code === 'stale-mapping' || result.error.code === 'stale') setMappings(previous => ({ ...previous }));
        return;
      }
      if (!preview?.existing?.unchanged) showToast(`Đã ghi ${roundLabel(source.round)}.`);
      // Đợt có thể chứa cả máy nhập từ trước. Chỉ mở thẳng khi lượt này có đúng một máy.
      const machines = new Set(previewInput.rows.map(row => row.instrumentId));
      onImported(result.data.round.id, machines.size === 1 ? previewInput.rows[0].instrumentId || '' : '');
    } catch (e) {
      setBusy(false);
      await errorDialog(e instanceof Error ? e.message : 'Không ghi được đợt ngoại kiểm.', { title: 'Chưa nhập được đợt ngoại kiểm' });
    }
  }

  return (
    <Modal title={IMPORT_TITLE} size="xl" busy={busy} onClose={onClose}
      footer={<>
        {review && review.pairs.length > 0 && <div className="eqa-mapping-progress" role="status">
          {error ? 'Chưa kiểm tra được ánh xạ' : <>Đã ánh xạ <b>{review.mapped}/{review.pairs.length}</b>
            <span className="eqa-accept-bar" aria-hidden="true">
              <i className="is-ok" style={{ width: `${review.mapped / review.pairs.length * 100}%` }} />
            </span>
          </>}
        </div>}
        <BackButton label={backLabel} disabled={busy} onBack={onBack} />
        <button type="button" className="btn teal" disabled={!canImport} onClick={() => void submit()}>{busy ? 'Đang ghi…' : preview?.existing?.unchanged ? 'Giữ nguyên đợt' : preview?.existing?.needs_reason ? 'Nhập lại đợt này' : preview?.existing ? 'Bổ sung vào đợt' : 'Ghi đợt ngoại kiểm'}</button>
      </>}>
      <div className="eqa-import-review">
        <section className="eqa-import-block" aria-label="Thông tin đợt trong báo cáo">
          <div className="eqa-import-heading">
            <h3>{source.round.program || 'Chưa có tên chương trình'} · {roundLabel(source.round)}</h3>
            <button type="button" className="btn ghost sm" aria-expanded={showFacts} onClick={() => setShowFacts(!showFacts)}>
              {showFacts ? 'Thu gọn thông tin' : 'Thông tin báo cáo'}
            </button>
          </div>
          {showFacts && <Facts items={[
            ['Đơn vị tổ chức', source.round.provider], ['Mã chương trình', source.round.programCode], ['Mã đơn vị', source.round.unitCode],
            ['Mã báo cáo', source.round.reportCode], ['Số kết quả', String(source.rows.length)], ['Tệp', sourceName],
          ]} />}
          {preview && <EqaResultsSummary totals={{ ...preview.counts, acceptPct: preview.counts.accept_pct }}
            ariaLabel="Kết quả ngoại kiểm trên PDF" description="Kết quả trên PDF" />}
          {source.errors.length > 0 && <div className="alert rej eqa-pre" role="alert">{source.errors.join('\n')}</div>}
          {!!source.warnings?.length && <div className="alert warn eqa-pre">{source.warnings.join('\n')}</div>}
          {preview?.waiting_last_year && <div className="alert warn">Lịch {preview.waiting_last_year} của chương trình này đang chờ báo cáo, còn tệp đang chọn năm {source.round.year}. Nếu đây là báo cáo của {preview.waiting_last_year}, quay lại sửa năm trước khi ghi.</div>}
          {preview?.complete_provider && <div className="alert warn">Chương trình cùng tên chưa có đơn vị tổ chức. Ghi đợt này sẽ bổ sung đơn vị “{preview.round.provider}” từ PDF vào chương trình đã có. Hãy đối chiếu trước khi ghi.</div>}
          {preview?.existing && !preview.round_errors.length && (
            <div className="eqa-replace">
              {preview.existing.unchanged ? (
                <div className="alert info">Số liệu trùng khớp kết quả đang lưu của đợt này. Ghi sẽ không tạo phiên bản mới và không làm thay đổi phiếu xem xét đã ký.</div>
              ) : preview.existing.needs_reason ? (
                <div className="alert warn">
                  {preview.existing.renamed.map(({ instrument, from, to, from_instrument }) => <div key={instrument + from}>{from_instrument
                    ? `Tệp PDF này đã nhập cho ${from_instrument}. Ghi sẽ chuyển kết quả mẫu ${to} sang ${instrument} và không giữ ở ${from_instrument}. Phiếu đã ký hoặc hồ sơ khắc phục của ${from_instrument} cho kết quả này cần xem lại.`
                    : `Tệp PDF này đã nhập trên ${instrument} với mã mẫu ${from}. Ghi sẽ đổi mã mẫu ${from} thành ${to}, không cộng thêm mẫu. Nếu đã ký phiếu có mẫu này, cần ký lại.`}</div>)}
                  {preview.existing.dropped.map((label) => <div key={label}>Không giữ lại kết quả cũ của {label}.</div>)}
                  {preview.existing.status === 'cancelled'
                    ? `Đợt này đã có trong app nhưng đã huỷ. Nhập lại sẽ mở lại đợt với phiên bản ${preview.existing.version + 1}${preview.existing.instruments.length ? `; kết quả cũ của ${preview.existing.instruments.join(', ')} được giữ, trừ đúng máy và mẫu có trong lần nhập này` : ''}.`
                    : preview.existing.replaces.length > 0 && `Đợt này đã có kết quả của ${preview.existing.replaces.join(', ')}. Nhập lại thay kết quả của đúng máy và mẫu đó bằng phiên bản ${preview.existing.version + 1}; phiên bản cũ vẫn được giữ trong CSDL.`}
                </div>
              ) : (
                <div className="alert info">Đợt này đã có trong app (đang có: {preview.existing.instruments.join(', ') || 'chưa có máy nào'}).
                  {preview.existing.updated_instruments.length
                    ? ` Bổ sung mẫu trên ${preview.existing.updated_instruments.join(', ')}. Nếu đã ký phiếu riêng cho máy được bổ sung mẫu, cần ký lại phiếu đó.`
                    : ' Lần nhập này bổ sung máy mới, kết quả của các máy đã có giữ nguyên.'}
                  {preview.existing.reviewed_all && ' Phiếu xem xét "Tất cả máy" đã ký của đợt sẽ cần ký lại.'}</div>
              )}
              {preview.existing.needs_reason && (
                <div className="field">
                  <label htmlFor="eqaReplaceReason">Lý do nhập lại (ít nhất 10 ký tự)</label>
                  <input id="eqaReplaceReason" value={replaceReason} onChange={(e) => { const reason = e.target.value; onDraft(item.key, (d) => ({ ...d, replaceReason: reason })); }} />
                </div>
              )}
            </div>
          )}
        </section>

        {error && <div className="alert rej" role="alert">{error}</div>}
        {!preview ? <EmptyState size="compact" title={loading ? 'Đang kiểm tra dữ liệu…' : 'Chưa xem trước được dữ liệu'} /> : (
          <>
            {preview.round_errors.length > 0 && <div className="alert rej" role="alert"><ul className="eqa-list">{preview.round_errors.map((m) => <li key={m}>{m}</li>)}</ul></div>}

            {review && <EqaMappingTable review={review} selections={mappings} options={testOptions} loading={loading} failed={!!error}
              onSelect={({ key, pair }, testId) => {
                // Hiện lựa chọn mới và khoá ghi ngay trong lần cập nhật này, trước khi kiểm lại.
                setLoading(true);
                setMappings((m) => ({ ...m, [key]: { code: pair.code, instrument: pair.instrument, testId, origin: 'manual' } }));
              }} />}
          </>
        )}
      </div>
    </Modal>
  );
}
