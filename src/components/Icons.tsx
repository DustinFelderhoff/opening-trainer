import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6 6.2 6.2M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
    </Svg>
  );
}

export function BookIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 6.6C10.3 5.3 7.7 4.9 4.5 5.1v12.5c3.2-.2 5.8.2 7.5 1.5 1.7-1.3 4.3-1.7 7.5-1.5V5.1c-3.2-.2-5.8.2-7.5 1.5Z" />
      <path d="M12 6.6v12.5" />
    </Svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="var(--color-paper, #f5f1e6)" />
      <circle cx="15" cy="12" r="2" fill="var(--color-paper, #f5f1e6)" />
      <circle cx="8" cy="18" r="2" fill="var(--color-paper, #f5f1e6)" />
    </Svg>
  );
}

export function FlameIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12.2 3c1 3-2 4.4-2 7.7a2.1 2.1 0 0 0 4.2.1c0-1 .4-1.9.9-2.5 1.6 1.8 2.7 3.8 2.7 6.1A5.9 5.9 0 0 1 6.2 14c0-4 3.1-6.2 6-11Z" />
    </Svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 5.5v13l10-6.5Z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m14.5 5-7 7 7 7" />
    </Svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m9.5 5 7 7-7 7" />
    </Svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 9.5 7 7 7-7" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.5v11.5M7.5 10.5 12 15l4.5-4.5M5 20.5h14" />
    </Svg>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5M5 20.5h14" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />
    </Svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15.2 15.2 4.3 4.3" />
    </Svg>
  );
}

export function PuzzleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.5 4.5a1.8 1.8 0 0 1 3.6 0c0 .8-.5 1.3-.5 2.1h3.4a1.5 1.5 0 0 1 1.5 1.5v3.4c.8 0 1.3-.5 2.1-.5a1.8 1.8 0 0 1 0 3.6c-.8 0-1.3-.5-2.1-.5v3.4a1.5 1.5 0 0 1-1.5 1.5h-3.4c0-.8.5-1.3.5-2.1a1.8 1.8 0 0 0-3.6 0c0 .8.5 1.3.5 2.1H6.6a1.5 1.5 0 0 1-1.5-1.5V10.1c.8 0 1.3.5 2.1.5a1.8 1.8 0 0 0 0-3.6c-.8 0-1.3.5-2.1.5V6.6a1.5 1.5 0 0 1 1.5-1.5h2.9c0-.8-.5-1.3-.5-2.1Z" />
    </Svg>
  );
}

export function HintIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="10" r="5" />
      <path d="M9 18h6M10 21h4" />
    </Svg>
  );
}

export function LotusIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4l3 8H9z" />
    </Svg>
  );
}

export function CrushIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1.8v2.7M12 19.5v2.7M1.8 12h2.7M19.5 12h2.7" />
    </Svg>
  );
}
