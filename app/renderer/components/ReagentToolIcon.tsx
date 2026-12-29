type ReagentToolIconType = 'report' | 'sample' | 'user' | 'date';

export function ReagentToolIcon({ type }: { type: ReagentToolIconType }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {type === 'date' && <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></>}
      {type === 'report' && <><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M8.5 13h7" /><path d="M8.5 17h7" /></>}
      {type === 'sample' && (
        <g transform="rotate(35 12 12)">
          <rect x="7" y="2" width="10" height="4" rx="1" />
          <path d="M8.5 6v12a3.5 3.5 0 0 0 7 0V6M8.5 15l7-4.9" />
        </g>
      )}
      {type === 'user' && <><circle cx="12" cy="7.5" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>}
    </svg>
  );
}


