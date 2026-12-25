/**
 * Minimal geometric Abhinava / ISTE mark — clean, sharp, non-generic.
 */
export default function BrandMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#E5A93C" />
      <path d="M16 6.5L24.5 23.5H20.4L16 14.3L11.6 23.5H7.5L16 6.5Z" fill="#0E0F11" />
      <rect x="12.5" y="19.5" width="7" height="3" rx="1" fill="#0E0F11" />
    </svg>
  );
}
