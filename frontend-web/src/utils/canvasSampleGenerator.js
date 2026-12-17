/**
 * Generates genuine raster PNG files via HTML5 Canvas so the .NET magic-byte validator,
 * Python Pillow, and PyTorch SAM 3 model train and infer on real PNG pixel arrays.
 */
export function generateFintechSamplePng({ fileName, primaryColor, accentColor = '#10B981', title, subtitle, shape = 'card' }) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 260;
    const ctx = canvas.getContext('2d');

    // Background slate surface (creates real segmentation contrast around the object)
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 400; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 260);
      ctx.stroke();
    }

    // Main financial asset rectangle (aligned with default bounding box [0.12, 0.15, 0.88, 0.85])
    const bx = 48;
    const by = 38;
    const bw = 304;
    const bh = 184;

    const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    grad.addColorStop(0, primaryColor);
    grad.addColorStop(1, '#111827');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Distinct visual features per asset class so SAM 3 learns genuine visual separation
    if (shape === 'card') {
      // EMV chip
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(bx + 24, by + 56, 42, 32);
      // Card number blocks
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(bx + 24 + i * 64, by + 118, 48, 8);
      }
    } else if (shape === 'id') {
      // Portrait photo box
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(bx + 20, by + 52, 68, 86);
      // Document lines
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(bx + 104, by + 60 + i * 20, 170, 7);
      }
    } else if (shape === 'receipt') {
      // Receipt barcode stripes
      ctx.fillStyle = '#FFFFFF';
      for (let i = 0; i < 24; i++) {
        ctx.fillRect(bx + 36 + i * 10, by + 132, i % 3 === 0 ? 5 : 2, 30);
      }
    } else if (shape === 'banknote') {
      // Currency emblem circle
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bx + bw / 2, by + bh / 2, 54, 0, Math.PI * 2);
      ctx.stroke();
    } else if (shape === 'signature') {
      // Signature wave
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx + 40, by + 135);
      ctx.bezierCurveTo(bx + 90, by + 95, bx + 150, by + 165, bx + 260, by + 125);
      ctx.stroke();
    }

    // Typography
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 200, by + 34);

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '12px monospace';
    ctx.fillText(subtitle, 200, by + bh - 14);

    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to render PNG canvas blob.'));
        return;
      }
      const safeName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
      resolve(new File([blob], safeName, { type: 'image/png' }));
    }, 'image/png');
  });
}
