import React from 'react';

export interface NovumIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  light?: boolean;
}

export function NovumIcon({ size = 32, light = false, className = '', ...props }: NovumIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <defs>
        <linearGradient id="novumIconGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>
      <rect
        width="48"
        height="48"
        rx="13"
        fill={light ? 'rgba(255, 255, 255, 0.18)' : 'url(#novumIconGrad)'}
      />
      <text
        x="24"
        y="33"
        fontFamily="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontSize="26"
        fontWeight="700"
        fill="#ffffff"
        textAnchor="middle"
      >
        n
      </text>
    </svg>
  );
}

export function NovumBrandWordmark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <NovumIcon size={size} className="shrink-0 shadow-sm rounded-xl" />
      <span className="text-[1rem] font-bold tracking-tight text-foreground">
        NOV<span className="text-primary font-bold">UM</span>{' '}
        <span className="font-semibold text-foreground/90">Triage</span>
      </span>
    </div>
  );
}
