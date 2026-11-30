export type BubbleGeometry = {
  width: number;
  height: number;
  qr: { x: number; y: number; size: number };
};

const REF_W = 580;
const REF_H = 540;

function u(width: number, value: number) {
  return (value / REF_W) * width;
}

export function bubbleGeometry(width: number): BubbleGeometry {
  return {
    width,
    height: Math.round(width * (REF_H / REF_W)),
    qr: { x: u(width, 78), y: u(width, 181), size: u(width, 298) },
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMiniQr(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = "#111111";
  const n = 9;
  const cell = size / n;
  const finder = (col: number, row: number) =>
    (col < 3 && row < 3) || (col > n - 4 && row < 3) || (col < 3 && row > n - 4);
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      if (!finder(col, row) && (col * 2 + row) % 3 !== 0) continue;
      ctx.fillRect(x + col * cell, y + row * cell, cell * 0.78, cell * 0.78);
    }
  }
}

export function drawBubbleFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) {
  const p = (value: number) => u(width, value);
  const box = bubbleGeometry(width);
  const qr = box.qr;

  ctx.clearRect(0, 0, box.width, box.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.fillStyle = "#000000";
  roundRect(ctx, p(48), p(36), p(358), p(83), p(15));
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(p(320), p(119));
  ctx.lineTo(p(360), p(119));
  ctx.lineTo(p(340), p(145));
  ctx.closePath();
  ctx.fill();

  const label = (options.text || "Scan me!").slice(0, 18);
  ctx.fillStyle = options.textColor || "#ffffff";
  ctx.font = `700 ${Math.round(p(34))}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p(227), p(77));

  ctx.fillStyle = "#000000";
  roundRect(ctx, p(48), p(151), p(358), p(357), p(16));
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(p(63), p(166), p(328), p(327));

  if (options.qrImage) {
    ctx.drawImage(options.qrImage, qr.x, qr.y, qr.size, qr.size);
  } else if (options.miniQr) {
    drawMiniQr(ctx, qr.x, qr.y, qr.size);
  } else {
    ctx.fillStyle = "#fdfdfd";
    ctx.fillRect(qr.x, qr.y, qr.size, qr.size);
  }

  ctx.strokeStyle = "#eeeeee";
  ctx.lineWidth = Math.max(1, p(1));
  ctx.strokeRect(qr.x, qr.y, qr.size, qr.size);
}
