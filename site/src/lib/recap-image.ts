import type { Recap } from "./recap";

export async function saveRecap(recap: Recap) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image rendering is unavailable.");

  const highlights = recap.highlights.slice(0, 8);
  const highlightImages = await Promise.all(
    highlights.map(
      (item) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          if (!item.image) return resolve(null);
          const image = new Image();
          image.crossOrigin = "anonymous";
          image.onload = () => resolve(image);
          image.onerror = () => resolve(null);
          image.src = item.image;
        }),
    ),
  );
  const columns = 3;
  const gap = 16;
  const margin = 72;
  const gridWidth = canvas.width - margin * 2;
  const cardWidth = (gridWidth - gap * (columns - 1)) / columns;
  const labelSize = 18;
  const valueSize = 34;
  const padding = 24;
  const labelLineHeight = labelSize * 1.4;
  const valueLineHeight = valueSize * 1.3;
  const textGap = 8;
  const cardHeight = padding * 2 + labelLineHeight + textGap + valueLineHeight;
  const rows = Math.ceil(highlights.length / columns);
  const firstCardY = 340;
  const footerSpace = 64;
  canvas.height =
    firstCardY + rows * cardHeight + Math.max(0, rows - 1) * gap + footerSpace;

  const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#191919");
  gradient.addColorStop(1, "#0a0a0a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.save();
  ctx.translate(1010, 150);
  ctx.rotate(-0.45);
  ctx.strokeStyle = "#9c9c9c";
  ctx.globalAlpha = 0.45;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 95 + i * 36, 155 + i * 38, 0, 0, Math.PI * 2);
    ctx.lineWidth = 12;
    ctx.stroke();
  }
  ctx.restore();

  const write = (
    value: string,
    x: number,
    y: number,
    size: number,
    color: string,
    maxWidth: number,
  ) => {
    ctx.fillStyle = color;
    ctx.font = "800 " + size + "px Geist, system-ui, sans-serif";
    while (ctx.measureText(value).width > maxWidth && size > 22) {
      size -= 2;
      ctx.font = "800 " + size + "px Geist, system-ui, sans-serif";
    }
    ctx.fillText(value, x, y, maxWidth);
  };

  write("UNII.DEV / CHAT STATS RECAP", 72, 70, 26, "#9c9c9c", 750);
  write(String(recap.year), 72, 160, 66, "#7c5cfc", 650);
  write(recap.name, 72, 255, 78, "#ffffff", 920);
  write(
    recap.type == "user" ? "Viewer recap" : "Streamer recap",
    72,
    300,
    28,
    "#9c9c9c",
    900,
  );

  highlights.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = margin + column * (cardWidth + gap);
    const y = firstCardY + row * (cardHeight + gap);
    const emoteImage = highlightImages[index];
    ctx.fillStyle = "#111316";
    ctx.beginPath();
    ctx.roundRect(x, y, cardWidth, cardHeight, 22);
    ctx.fill();
    ctx.strokeStyle = "#333333";
    ctx.lineWidth = 2;
    ctx.stroke();
    write(
      item.label.toUpperCase(),
      x + padding,
      y + padding + labelLineHeight,
      labelSize,
      "#9c9c9c",
      cardWidth - padding * 2,
    );
    if (emoteImage) {
      const imageSize = 72;
      ctx.drawImage(
        emoteImage,
        x + cardWidth - padding - imageSize,
        y + padding + labelLineHeight + 2,
        imageSize,
        imageSize,
      );
    }
    write(
      item.value,
      x + padding,
      y + padding + labelLineHeight + textGap + valueLineHeight,
      valueSize,
      "#ffffff",
      emoteImage ? cardWidth - padding * 2 - 84 : cardWidth - padding * 2,
    );
  });

  write(
    "unii.dev/chatStats/recap",
    margin,
    canvas.height - 28,
    22,
    "#9c9c9c",
    800,
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Could not create the image."));
    }, "image/png");
  });

  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    const name = recap.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
    link.download = name + "-" + recap.year + "-recap.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
