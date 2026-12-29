import React from 'react';

export default function BrandLogo({ compact = false }) {
  return (
    <div className={`brand-logo ${compact ? 'compact' : ''}`} aria-label="순공 10 스터디 플래너">
      <svg
        className="brand-logo-mark"
        width="34"
        height="34"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="wspLogoGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--accent)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--accent-strong)' }} />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="12" fill="url(#wspLogoGrad)" />
        {/* Soft inner sheen */}
        <rect x="1.5" y="1.5" width="37" height="37" rx="10.5" stroke="rgba(255,255,255,0.32)" strokeWidth="1" />
        {/* Open study book */}
        <path
          d="M11 16.5C11 15.67 11.67 15 12.5 15H17C18.66 15 20 16.34 20 18V27.5C19.2 26.55 18 26 16.7 26H12.5C11.67 26 11 25.33 11 24.5V16.5Z"
          fill="rgba(255,255,255,0.95)"
        />
        <path
          d="M29 16.5C29 15.67 28.33 15 27.5 15H23C21.34 15 20 16.34 20 18V27.5C20.8 26.55 22 26 23.3 26H27.5C28.33 26 29 25.33 29 24.5V16.5Z"
          fill="rgba(255,255,255,0.82)"
        />
        {/* Winter sparkle star */}
        <path
          d="M20 7.2L20.95 9.85L23.6 10.8L20.95 11.75L20 14.4L19.05 11.75L16.4 10.8L19.05 9.85L20 7.2Z"
          fill="#FFFFFF"
        />
        <circle cx="29.5" cy="9.5" r="1.2" fill="rgba(255,255,255,0.75)" />
      </svg>

      {!compact && (
        <div className="brand-logo-text">
          <span className="brand-logo-title">순공 10</span>
          <span className="brand-logo-sub">WINTER PLANNER</span>
        </div>
      )}
    </div>
  );
}
