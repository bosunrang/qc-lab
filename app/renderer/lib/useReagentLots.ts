import { useEffect, useState } from 'react';
import type { InventoryData } from '../../shared/qc-api';
import { lotLinks } from '../view-models/lot-comparison';
import { useAuthStore } from '../store/auth-store';
import { canUserAccessPage } from './permissions';
import { useStoreInvalidation } from './useStoreInvalidation';

function lotOptions(data: InventoryData) {
  const items = new Map(data.items.filter(i => i.active && i.track_lot).map(i => [i.id, i]));
  return data.lots.flatMap(lot => {
    const item = items.get(lot.item_id);
    return !item || !lot.lot ? [] : [{
      value: lot.id, label: item.name + ' · Lô ' + lot.lot, detail: item.code, keywords: item.source_code,
      code: lot.lot, itemId: lot.item_id, expiry: lot.expiry,
    }];
  });
}

export type ReagentLot = ReturnType<typeof lotOptions>[number];

type Directory = ReturnType<typeof lotLinks> & {
  lots: ReturnType<typeof lotOptions>;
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
      if (active) setState({ data: { lots: stock ? lotOptions(stock.data) : [], ...lotLinks(rows, changes) } });
    }
    void load().catch(() => { if (active) setState({ error: 'Chưa đọc được dữ liệu liên kết lô.' }); });
    return () => { active = false; };
  }, [mode, enabled, events, revision]);
  return { ...state, enabled, retry };
}
