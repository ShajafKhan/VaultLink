import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeProps {
  value: string;
  size?: number;
}

export function QrCode({ value, size = 160 }: QrCodeProps) {
  const pathData = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const modules = qr.modules;
    const count = modules.size;
    const quiet = 2;
    const total = count + quiet * 2;
    let d = '';
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (modules.get(y, x)) {
          d += `M${x + quiet},${y + quiet}h1v1h-1z`;
        }
      }
    }
    return { d, total };
  }, [value]);

  return (
    <div
      className="inline-block p-2 radius-token border"
      style={{
        backgroundColor: 'oklch(0.985 0.004 85)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${pathData.total} ${pathData.total}`}
        role="img"
        aria-label={`QR code for ${value}`}
        shapeRendering="crispEdges"
      >
        <rect width={pathData.total} height={pathData.total} fill="oklch(0.985 0.004 85)" />
        <path d={pathData.d} fill="oklch(0.14 0.01 255)" />
      </svg>
    </div>
  );
}
