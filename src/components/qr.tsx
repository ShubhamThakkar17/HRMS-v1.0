import qrcode from 'qrcode-generator';

/** A QR code as one SVG path (works in server and client components). */
export function QrSvg({
  text,
  className,
  color = '#0b2e25',
  label,
}: {
  text: string;
  className?: string;
  color?: string;
  label?: string;
}) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} className={className} role="img" aria-label={label ?? 'QR code'}>
      <rect x={-1} y={-1} width={n + 2} height={n + 2} fill="#fff" />
      <path d={d} fill={color} />
    </svg>
  );
}
