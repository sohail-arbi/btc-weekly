import React from 'react';

/**
 * Minimalistic, ultra-crisp SVG icons for the BTC Bias Helper.
 * Clean 24x24 viewBox, stroke-based with 1.75 stroke-width.
 */

export function IconTrendUp({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
      <polyline points="17 6 23 6 23 12" />
    </svg>
  );
}

export function IconTrendDown({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
      <polyline points="17 18 23 18 23 12" />
    </svg>
  );
}

export function IconScale({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 3v18M4 7h16M7 7l-3 7h6l-3-7zm10 0l-3 7h6l-3-7z" />
    </svg>
  );
}

export function IconCalendar({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

export function IconRadar({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" />
      <path d="M12 3v9l6 6" />
    </svg>
  );
}

export function IconBarChart({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
      <line x1="2" y1="20" x2="22" y2="20" />
    </svg>
  );
}

export function IconSparkles({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2z" />
      <path d="M19 18l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z" />
    </svg>
  );
}

export function IconTarget({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

export function IconRefresh({ size = 15, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

export function IconLayers({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}

export function IconZap({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

export function IconClock({ size = 15, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

export function IconAlertTriangle({ size = 18, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export function IconShield({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

export function IconCheck({ size = 14, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function IconDatabase({ size = 15, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </svg>
  );
}

export function IconBlackFlag({ size = 18, className = '', color = 'currentColor' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ verticalAlign: 'middle', display: 'inline-block' }}
    >
      <defs>
        <linearGradient id="bf_pole" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="45%" stopColor="#cbd5e1" />
          <stop offset="75%" stopColor="#94a3b8" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <linearGradient id="bf_fabric" x1="0%" y1="0%" x2="100%" y2="25%">
          <stop offset="0%" stopColor="#050608" />
          <stop offset="22%" stopColor="#1e2129" />
          <stop offset="48%" stopColor="#0a0b0f" />
          <stop offset="74%" stopColor="#282c37" />
          <stop offset="95%" stopColor="#08090c" />
        </linearGradient>
        <linearGradient id="bf_sheen" x1="0%" y1="0%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="35%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="70%" stopColor="#ffffff" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.45" />
        </linearGradient>
      </defs>
      {/* Finial Ball */}
      <circle cx="3.8" cy="2.5" r="1.3" fill="#cbd5e1" />
      <circle cx="3.4" cy="2.1" r="0.4" fill="#ffffff" />
      {/* Mast */}
      <rect x="3.1" y="3.3" width="1.4" height="19.2" rx="0.7" fill="url(#bf_pole)" />
      <path d="M3 22.5 L4.6 22.5 L3.8 23.8 Z" fill="#334155" />
      {/* Grommets */}
      <circle cx="3.8" cy="4.8" r="0.9" fill="none" stroke="#94a3b8" strokeWidth="0.5" />
      <circle cx="3.8" cy="14.2" r="0.9" fill="none" stroke="#94a3b8" strokeWidth="0.5" />
      {/* Waving Black Flag Fabric */}
      <path
        d="M 4.5 4.6 C 8.5 3.3, 12.2 6.5, 16.2 5.0 C 18.8 4.0, 20.8 5.2, 22.6 4.3 C 22.0 8.0, 22.4 11.8, 21.4 15.2 C 19.5 16.2, 17.5 15.0, 15.2 16.0 C 11.2 17.6, 7.8 14.5, 4.5 15.6 Z"
        fill="url(#bf_fabric)"
        stroke="#383c48"
        strokeWidth="0.45"
        strokeLinejoin="round"
      />
      {/* 3D Wave Highlight Sheen */}
      <path
        d="M 4.5 4.6 C 8.5 3.3, 12.2 6.5, 16.2 5.0 C 18.8 4.0, 20.8 5.2, 22.6 4.3 C 22.0 8.0, 22.4 11.8, 21.4 15.2 C 19.5 16.2, 17.5 15.0, 15.2 16.0 C 11.2 17.6, 7.8 14.5, 4.5 15.6 Z"
        fill="url(#bf_sheen)"
      />
      {/* Inner Crease Depth Shadows & Light Ridges */}
      <path d="M 9.8 4.2 C 10.5 7.8, 9.8 12.5, 8.8 15.8" stroke="#000000" strokeWidth="0.9" strokeLinecap="round" opacity="0.8" />
      <path d="M 10.7 4.2 C 11.4 7.8, 10.8 12.5, 9.8 15.8" stroke="#474f61" strokeWidth="0.5" strokeLinecap="round" opacity="0.6" />
      <path d="M 16.8 5.2 C 17.3 8.6, 16.9 12.4, 15.8 15.8" stroke="#000000" strokeWidth="1.0" strokeLinecap="round" opacity="0.85" />
      <path d="M 17.7 5.2 C 18.2 8.6, 17.8 12.4, 16.7 15.8" stroke="#5a637a" strokeWidth="0.6" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

export const IconWolf = IconBlackFlag;

export function IconLevels({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="3" y1="5" x2="21" y2="5" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="16" y2="15" />
      <line x1="3" y1="20" x2="21" y2="20" />
      <polyline points="19 12 22 15 19 18" />
    </svg>
  );
}

export function IconX({ size = 16, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function IconMenu({ size = 20, className = '', color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}

/** Site mark: a W drawn as a price line, same drawing as src/app/icon.svg */
export function IconMark({ size = 36 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#24231f" />
      <path d="M9 18 L21 46 L32 27 L42 46 L52 17" fill="none" stroke="#efe9df" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="52" cy="17" r="7.5" fill="#d6a85f" />
    </svg>
  );
}
