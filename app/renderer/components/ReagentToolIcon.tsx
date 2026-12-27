type ReagentToolIconType = 'report' | 'sample' | 'user' | 'date' | 'criteria';

export function ReagentToolIcon({ type }: { type: ReagentToolIconType }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {type === 'date' && <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></>}
      {type === 'criteria' && <path d="M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11M9 4v4m6 2v4m-7 2v4" />}
      {type === 'report' && <><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M8.5 13h7" /><path d="M8.5 17h7" /></>}
      {type === 'sample' && <><path d="M9 5h6" /><path d="M9 3h6v4H9z" /><rect x={6} y={5} width={12} height={16} rx={2} /><path d="M9 11h6M9 15h6" /></>}
      {type === 'user' && <><path d="M16 11a4 4 0 1 0-8 0" /><path d="M4 21a8 8 0 0 1 16 0" /><path d="M17.5 7.5a3 3 0 0 1 2.6 4.5" /><path d="M20.5 21a6 6 0 0 0-3-5.2" /></>}
    </svg>
  );
}


