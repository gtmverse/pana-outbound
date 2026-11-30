export type BannerGeometry = {
  width: number;
  height: number;
  qr: { x: number; y: number; size: number };
};

const REF_W = 400;

function u(width: number, value: number) {
  return (value / REF_W) * width;
}

function qrWindow(width: number) {
  const inset = 30 + 28;
  const size = u(width, 340 - 28 * 2);
  return { x: u(width, inset), y: u(width, inset), size };
}

export function bannerGeometry(width: number): BannerGeometry {
  return {
    width,
    height: Math.round(width * (480 / REF_W)),
    qr: qrWindow(width),
  };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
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
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, size, size);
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

export function drawBannerFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) {
  const p = (value: number) => u(width, value);
  const box = bannerGeometry(width);
  const qr = box.qr;

  ctx.clearRect(0, 0, box.width, box.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  roundRect(ctx, p(30), p(30), p(340), p(340), p(20));
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = p(14);
  ctx.strokeStyle = "#000000";
  ctx.stroke();

  if (options.qrImage) {
    ctx.drawImage(options.qrImage, qr.x, qr.y, qr.size, qr.size);
  } else if (options.miniQr) {
    drawMiniQr(ctx, qr.x, qr.y, qr.size);
  }

  roundRect(ctx, p(30), p(390), p(340), p(70), p(15));
  ctx.fillStyle = "#000000";
  ctx.fill();

  roundRect(ctx, p(60), p(412), p(38), p(26), p(6));
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(p(60 + 15), p(412 + 7));
  ctx.lineTo(p(60 + 26), p(412 + 13));
  ctx.lineTo(p(60 + 15), p(412 + 19));
  ctx.closePath();
  ctx.fillStyle = "#000000";
  ctx.fill();

  const label = (options.text || "Scan me!").slice(0, 18);
  ctx.fillStyle = options.textColor || "#ffffff";
  ctx.font = `700 ${Math.round(p(24))}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p(30 + 340 / 2 + 15), p(390 + 70 / 2));
}
