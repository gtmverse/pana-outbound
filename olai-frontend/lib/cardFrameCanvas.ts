export type CardGeometry = {
  width: number;
  height: number;
  qr: { x: number; y: number; size: number };
};

const REF = 540;

const STROKES: Array<[number, number, number, number]> = [
  [121, 81, 144, 65],
  [188, 94, 229, 62],
  [212, 101, 237, 81],
  [255, 69, 264, 63],
  [351, 78, 374, 50],
  [354, 94, 376, 80],
  [72, 169, 93, 151],
  [82, 184, 102, 166],
  [94, 145, 112, 137],
  [62, 300, 91, 278],
  [81, 311, 101, 296],
  [82, 416, 96, 405],
  [71, 494, 91, 478],
  [91, 501, 109, 486],
  [375, 190, 398, 171],
  [390, 206, 414, 185],
  [404, 194, 426, 176],
  [393, 319, 416, 299],
  [407, 335, 428, 316],
  [394, 415, 414, 399],
  [376, 472, 397, 455],
  [112, 499, 130, 483],
  [218, 503, 239, 483],
  [348, 502, 371, 482],
];

function u(width: number, value: number) {
  return (value / REF) * width;
}

export function cardGeometry(width: number): CardGeometry {
  return {
    width,
    height: width,
    qr: { x: u(width, 131), y: u(width, 123), size: u(width, 232) },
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

export function drawCardFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) {
  const p = (value: number) => u(width, value);
  const qr = cardGeometry(width).qr;

  ctx.clearRect(0, 0, width, width);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.fillStyle = "#000000";
  roundRect(ctx, p(94), p(86), p(306), p(397), p(17));
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(p(109), p(101), p(276), p(277));

  if (options.qrImage) {
    ctx.drawImage(options.qrImage, qr.x, qr.y, qr.size, qr.size);
  } else if (options.miniQr) {
    drawMiniQr(ctx, qr.x, qr.y, qr.size);
  } else {
    ctx.fillStyle = "#fdfdfd";
    ctx.fillRect(qr.x, qr.y, qr.size, qr.size);
  }

  ctx.fillStyle = "#000000";
  ctx.fillRect(p(109), p(378), p(276), p(105));

  const label = (options.text || "Scan me!").slice(0, 18);
  ctx.fillStyle = options.textColor || "#ffffff";
  ctx.font = `700 ${Math.round(p(36))}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p(247), p(430));

  ctx.lineWidth = p(7);
  ctx.strokeStyle = "#000000";
  for (const [x1, y1, x2, y2] of STROKES) {
    ctx.beginPath();
    ctx.moveTo(p(x1), p(y1));
    ctx.lineTo(p(x2), p(y2));
    ctx.stroke();
  }
}
