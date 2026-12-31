type P = { size?: number; color?: string };
const base = (size = 22) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true as const });

export const IconCheck = ({ size = 20, color = 'currentColor' }: P) => (
  <svg {...base(size)} stroke={color} stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
);
export const IconLock = ({ size = 15, color = 'currentColor' }: P) => (
  <svg {...base(size)} stroke={color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
);
export const IconBoard = ({ size = 22 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
);
export const IconTrophy = ({ size = 22 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4zM7 6H4v1a3 3 0 003 3M17 6h3v1a3 3 0 01-3 3" /></svg>
);
export const IconSliders = ({ size = 22 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
);
export const IconArrow = ({ size = 20 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
export const IconBell = ({ size = 18 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15L6 16zM10 20a2 2 0 004 0" /></svg>
);
export const IconFinger = ({ size = 20 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 9.5a7 7 0 0113 1.5c.3 2 .3 4-.1 6M5 13.5c.1 1.600-.1 3-.6 4.300M12 11c.2 3.500-.2 6.700-1.500 9.500M8.500 12.500a3.500 3.500 0 017-.5c.2 3 0 5.700-.8 8.300M8.400 16c-.2 1.300-.5 2.500-1 3.700" /></svg>
);
export const IconClose = ({ size = 24 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const IconPlus = ({ size = 16 }: P) => (
  <svg {...base(size)} stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
);
