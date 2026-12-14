import { useMemo } from 'react';
import { encode } from 'uqr';

/** A QR code drawn as one SVG path. Always dark on white, so every camera reads it, in any theme. */
export function QrCode({ text, size = 176, label }: { text: string; size?: number; label: string }) {
  const { n, d } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 2 });
    let path = '';
    qr.data.forEach((row, y) => row.forEach((dark, x) => dark && (path += `M${x} ${y}h1v1h-1z`)));
    return { n: qr.size, d: path };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
