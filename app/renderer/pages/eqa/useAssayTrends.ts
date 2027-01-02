import { useMemo } from 'react';
import { useEqaStore } from '../../store/eqa-store';
import { activeProgramRounds } from './useEqaScope';
import { assayTrends } from './series-model';
import { useEqaGrid } from './useEqaRead';

export function useAssayTrends(programId: string, year: number, instrumentId: string, revision: string) {
  const allRounds = useEqaStore(s => s.rounds);
  const grid = useEqaGrid(programId, year, instrumentId, revision);
  const data = useMemo(() => grid.data && assayTrends(grid.data, activeProgramRounds(allRounds, programId, year)),
    [grid.data, allRounds, programId, year]);
  return { ...grid, data };
}
