interface LogoProps {
  size?: number;
}

export default function Logo({ size = 30 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="logo-mark"
    >
      <rect width="32" height="32" rx="9" fill="#e8560d" />
      <path
        d="M6.5 22.5 L10.5 9.5 L16 17 L21.5 9.5 L25.5 22.5"
        stroke="#faf7f1"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
