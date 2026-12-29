const COMMON = {
  className: 'btn-ico',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export function InfoIcon() {
  return (
    <svg {...COMMON} data-icon="info">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 11v5M12 7.5v.25" strokeWidth="2.2" />
    </svg>
  );
}

export function ChevronDownIcon() {
  return <svg {...COMMON} data-icon="chevron-down"><path d="m6 9 6 6 6-6" /></svg>;
}

export function SpreadsheetImportIcon() {
  return (
    <svg {...COMMON} data-icon="spreadsheet-import" strokeLinecap="butt" strokeLinejoin="miter">
      <path d="M12 15V2m-5 5 5-5 5 5M4 16v4h16v-4" />
    </svg>
  );
}

export function SpreadsheetIcon() {
  return (
    <svg {...COMMON} data-icon="spreadsheet" strokeLinecap="butt" strokeLinejoin="miter">
      <path d="M12 2v13m-5-5 5 5 5-5M4 16v4h16v-4" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg {...COMMON}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1={12} y1={15} x2={12} y2={3} />
    </svg>
  );
}

export function ImagePlusIcon() {
  return (
    <svg {...COMMON}>
      <path d="M13 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8" />
      <circle cx={9} cy={9} r={2} />
      <path d="m6 21 9-9a2 2 0 0 1 2.8 0l3.2 3.2M19 2v6M16 5h6" />
    </svg>
  );
}

export function RestoreIcon() {
  return (
    <svg {...COMMON}>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <polyline points="3 3 3 9 9 9" />
    </svg>
  );
}

export function CalcIcon() {
  return (
    <svg {...COMMON}>
      <rect x={4} y={2} width={16} height={20} rx={2} />
      <line x1={8} y1={6} x2={16} y2={6} />
      <circle cx={8} cy={12} r={0.6} fill="currentColor" stroke="none" />
      <circle cx={12} cy={12} r={0.6} fill="currentColor" stroke="none" />
      <circle cx={16} cy={12} r={0.6} fill="currentColor" stroke="none" />
      <circle cx={8} cy={16} r={0.6} fill="currentColor" stroke="none" />
      <circle cx={12} cy={16} r={0.6} fill="currentColor" stroke="none" />
      <circle cx={16} cy={16} r={0.6} fill="currentColor" stroke="none" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg {...COMMON}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="m6.5 7 .8 13h9.4l.8-13" />
      <path d="M10 11v5M14 11v5" />
    </svg>
  );
}


