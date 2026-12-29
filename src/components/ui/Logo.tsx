/** A plain letter M. The icon files are made from public/icon.svg, which has the same shape. */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
    <rect width="32" height="32" rx="7" fill="#2455e6" />
    <path d="M7.5 23.5v-15h3.9L16 16.6l4.6-8.1h3.9v15h-3.7v-8.4L17 21.6h-2l-3.8-6.5v8.4z" fill="#fff" />
  </svg>
);
