export type MugGeometry = {
  width: number;
  height: number;
  qr: { x: number; y: number; size: number };
};

const REF_W = 612;
const REF_H = 548;

function u(width: number, value: number) {
  return (value / REF_W) * width;
}

export function mugGeometry(width: number): MugGeometry {
  return {
    width,
    height: Math.round(width * (REF_H / REF_W)),
    qr: { x: u(width, 221), y: u(width, 162), size: u(width, 204) },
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

export function drawMugFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) {
  const p = (value: number) => u(width, value);
  const box = mugGeometry(width);
  const qr = box.qr;

  ctx.clearRect(0, 0, box.width, box.height);
  ctx.strokeStyle = "#000000";
  ctx.fillStyle = "#000000";
  ctx.lineWidth = p(9);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(p(438), p(179));
  ctx.lineTo(p(462), p(179));
  ctx.bezierCurveTo(p(483), p(179), p(497), p(192), p(497), p(213));
  ctx.lineTo(p(497), p(325));
  ctx.bezierCurveTo(p(497), p(346), p(484), p(359), p(463), p(359));
  ctx.lineTo(p(438), p(359));
  ctx.closePath();
  ctx.stroke();

  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.moveTo(p(445), p(210));
  ctx.lineTo(p(462), p(210));
  ctx.bezierCurveTo(p(472), p(210), p(478), p(216), p(478), p(227));
  ctx.lineTo(p(478), p(312));
  ctx.bezierCurveTo(p(478), p(323), p(472), p(329), p(462), p(329));
  ctx.lineTo(p(445), p(329));
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "#000000";
  ctx.lineWidth = p(9);
  ctx.beginPath();
  ctx.moveTo(p(226), p(96));
  ctx.bezierCurveTo(p(247), p(68), p(277), p(45), p(305), p(44));
  ctx.bezierCurveTo(p(330), p(42), p(350), p(53), p(365), p(73));
  ctx.bezierCurveTo(p(378), p(63), p(395), p(67), p(409), p(80));
  ctx.bezierCurveTo(p(426), p(96), p(426), p(114), p(420), p(130));
  ctx.lineTo(p(226), p(130));
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p(228), p(96));
  ctx.bezierCurveTo(p(199), p(96), p(176), p(108), p(166), p(131));
  ctx.bezierCurveTo(p(155), p(154), p(162), p(177), p(169), p(199));
  ctx.bezierCurveTo(p(175), p(218), p(160), p(237), p(153), p(255));
  ctx.bezierCurveTo(p(144), p(278), p(153), p(298), p(172), p(302));
  ctx.bezierCurveTo(p(189), p(305), p(201), p(291), p(199), p(271));
  ctx.bezierCurveTo(p(197), p(249), p(207), p(226), p(216), p(207));
  ctx.bezierCurveTo(p(227), p(185), p(235), p(162), p(234), p(135));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p(262), p(97));
  ctx.bezierCurveTo(p(278), p(77), p(298), p(68), p(315), p(69));
  ctx.bezierCurveTo(p(321), p(69), p(327), p(70), p(332), p(72));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p(237), p(121));
  ctx.bezierCurveTo(p(242), p(139), p(258), p(150), p(275), p(150));
  ctx.bezierCurveTo(p(292), p(150), p(304), p(141), p(310), p(129));
  ctx.stroke();

  ctx.fillStyle = "#000000";
  roundRect(ctx, p(191), p(132), p(264), p(331), p(17));
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(p(202), p(143), p(242), p(244));

  if (options.qrImage) {
    ctx.drawImage(options.qrImage, qr.x, qr.y, qr.size, qr.size);
  } else if (options.miniQr) {
    drawMiniQr(ctx, qr.x, qr.y, qr.size);
  } else {
    ctx.fillStyle = "#fdfdfd";
    ctx.fillRect(qr.x, qr.y, qr.size, qr.size);
  }

  ctx.fillStyle = "#000000";
  ctx.fillRect(p(202), p(387), p(242), p(76));

  const label = (options.text || "Scan me!").slice(0, 18);
  ctx.fillStyle = options.textColor || "#ffffff";
  ctx.font = `${Math.round(p(32))}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, p(323), p(425));
}
