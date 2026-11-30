export type EnvelopeGeometry = {
  width: number;
  height: number;
  qr: { x: number; y: number; size: number };
};

const REF = 606;

function u(width: number, value: number) {
  return (value / REF) * width;
}

function qrWindow(width: number) {
  const x = u(width, 218);
  const y = u(width, 86);
  const w = u(width, 266);
  const h = u(width, 244);
  const pad = u(width, 16);
  const size = Math.min(w, h) - pad * 2;
  return {
    x: x + (w - size) / 2,
    y: y + (h - size) / 2,
    size,
  };
}

export function envelopeGeometry(width: number): EnvelopeGeometry {
  return { width, height: width, qr: qrWindow(width) };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.fillStyle = color;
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
  ctx.fill();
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

export function drawEnvelopeFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) {
  const p = (value: number) => u(width, value);
  const black = "#000000";
  const white = "#ffffff";
  const qr = qrWindow(width);

  ctx.clearRect(0, 0, width, width);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(p(160), p(289));
  ctx.lineTo(p(206), p(252));
  ctx.lineTo(p(206), p(334));
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(p(496), p(252));
  ctx.lineTo(p(543), p(289));
  ctx.lineTo(p(496), p(334));
  ctx.closePath();
  ctx.fill();

  roundRect(ctx, p(160), p(289), p(383), p(256), p(18), white);

  ctx.strokeStyle = black;
  ctx.lineWidth = p(12);
  ctx.beginPath();
  ctx.moveTo(p(160), p(289));
  ctx.lineTo(p(160), p(519));
  ctx.quadraticCurveTo(p(160), p(539), p(180), p(539));
  ctx.lineTo(p(523), p(539));
  ctx.quadraticCurveTo(p(543), p(539), p(543), p(519));
  ctx.lineTo(p(543), p(289));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p(163), p(289));
  ctx.lineTo(p(298), p(401));
  ctx.lineTo(p(340), p(365));
  ctx.quadraticCurveTo(p(351), p(356), p(362), p(365));
  ctx.lineTo(p(404), p(401));
  ctx.lineTo(p(540), p(289));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p(164), p(505));
  ctx.lineTo(p(337), p(365));
  ctx.quadraticCurveTo(p(351), p(354), p(365), p(365));
  ctx.lineTo(p(540), p(505));
  ctx.stroke();

  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(p(165), p(310));
  ctx.lineTo(p(290), p(407));
  ctx.lineTo(p(165), p(505));
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(p(538), p(310));
  ctx.lineTo(p(412), p(407));
  ctx.lineTo(p(538), p(505));
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = black;
  ctx.lineWidth = p(12);
  ctx.beginPath();
  ctx.moveTo(p(164), p(505));
  ctx.lineTo(p(337), p(365));
  ctx.quadraticCurveTo(p(351), p(354), p(365), p(365));
  ctx.lineTo(p(540), p(505));
  ctx.stroke();

  roundRect(ctx, p(206), p(74), p(290), p(286), p(16), black);
  roundRect(ctx, p(218), p(86), p(266), p(244), p(3), white);

  if (options.qrImage) {
    ctx.drawImage(options.qrImage, qr.x, qr.y, qr.size, qr.size);
  } else if (options.miniQr) {
    drawMiniQr(ctx, qr.x, qr.y, qr.size);
  }

  const label = (options.text || "Scan me!").slice(0, 18);
  ctx.fillStyle = options.textColor || black;
  ctx.font = `700 ${Math.round(p(32))}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p(351), p(489));
}
