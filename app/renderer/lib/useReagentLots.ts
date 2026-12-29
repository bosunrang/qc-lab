import { useEffect, useState } from 'react';
import type { InventoryData, ReagentComparisonView } from '../../shared/qc-api';
import { useAuthStore } from '../store/auth-store';
import { canUserAccessPage } from './permissions';
import { useStoreInvalidation } from './useStoreInvalidation';
import { normalizeSearchText } from './search-options';

export function isReagentGroup(category: string) {
  return /\b(hoa chat|thuoc thu|reagent)\b/.test(normalizeSearchText(category));
}

export function lotStatus(row?: ReagentComparisonView, exempt = false) {
  if (!row) return exempt ? 'Đã có sự kiện miễn so sánh' : 'Chưa so sánh';
  if (!row.review) return 'Đang so sánh';
  return row.result?.passScreen ? 'Đạt sàng lọc' : 'Không đạt sàng lọc';
}

function lotOptions(data: InventoryData) {
  const items = new Map(data.items.filter(i => i.active && i.track_lot).map(i => [i.id, i]));
  return data.lots.flatMap(lot => {
    const item = items.get(lot.item_id);
    return !item || !lot.lot ? [] : [{
      value: lot.id, label: item.name + ' · Lô ' + lot.lot, detail: item.code, keywords: item.source_code,
      code: lot.lot, itemId: lot.item_id,
    }];
  });
}

type Directory = {
  lots: ReturnType<typeof lotOptions>;
  byLot: Map<string, ReagentComparisonView>;
  exemptions: Set<string>;
};

/** Chỉ đọc dữ liệu chéo khi người dùng có quyền và đang mở đúng màn hình. */
export function useReagentLots(mode: 'stock' | 'event' | 'comparison' | null) {
  const user = useAuthStore(s => s.user);
  const enabled = !!mode && canUserAccessPage('inventory', user) && canUserAccessPage('reagent', user);
  const events = mode === 'stock' && canUserAccessPage('events', user);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ data?: Directory; error?: string }>({});
  const retry = () => setRevision(n => n + 1);
  const watched = mode === 'comparison' ? ['inventory_commands']
    : mode === 'event' ? ['inventory_commands', 'reagent_tests'] : ['reagent_tests', 'instrument_events'];
  useStoreInvalidation(enabled ? watched : [], undefined, retry);
  useEffect(() => {
    let active = true;
    if (!enabled) { setState({}); return; }
    async function load() {
      const [stock, rows, changes] = await Promise.all([
        mode !== 'stock' ? window.qcApi.getInventory() : undefined,
        mode !== 'comparison' ? window.qcApi.listReagentComparisons() : [],
        events ? window.qcApi.listInstrumentEvents() : [],
      ]);
      if (stock && !stock.ok) throw new Error(stock.error.message);
      // Cùng thứ tự mới nhất trước với latestLotComparison ở máy chính.
      const byLot = new Map<string, ReagentComparisonView>();
      for (const row of rows) {
        if (row.inventory_lot_id && row.review?.state !== 'cancelled' && !byLot.has(row.inventory_lot_id)) {
          byLot.set(row.inventory_lot_id, row);
        }
      }
      const exemptions = new Set(changes.filter(event => !event.voided && event.exemption_reason).map(event => event.inventory_lot_id));
      if (active) setState({ data: { lots: stock ? lotOptions(stock.data) : [], byLot, exemptions } });
    }
    void load().catch(() => { if (active) setState({ error: 'Chưa đọc được dữ liệu liên kết lô.' }); });
    return () => { active = false; };
  }, [mode, enabled, events, revision]);
  return { ...state, enabled, retry };
}
