// The house photo with the rep's FINAL plotted points drawn on it, as one
// image, for "Print all" (user, 2026-10-15). Web only: drawn on a canvas.
// Points are 0-1 photo space (the camera's normalization), so they land on
// the same pixels the renderer read. Returns "" when the photo cannot be
// loaded or read (a cross-origin photo without CORS taints the canvas); the
// printout then simply leaves that page out.
export async function photoWithPoints(url: string, points: number[][]): Promise<string> {
  if (!url || typeof document === "undefined") return "";
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new window.Image();
      i.crossOrigin = "anonymous";
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    // Capped so a 12MP photo does not become a 30MB data uri in the print.
    const scale = Math.min(1, 1800 / img.naturalWidth);
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    if (!g) return "";
    g.drawImage(img, 0, 0, w, h);
    const r = Math.max(10, Math.round(w * 0.012));
    g.font = `bold ${Math.round(r * 1.1)}px Helvetica, Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    points.forEach(([x, y], i) => {
      const px = x * w;
      const py = y * h;
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fillStyle = "#D0312D";
      g.fill();
      g.lineWidth = Math.max(2, r * 0.22);
      g.strokeStyle = "#FFFFFF";
      g.stroke();
      g.fillStyle = "#FFFFFF";
      g.fillText(String(i + 1), px, py + 1);
    });
    return c.toDataURL("image/jpeg", 0.88);
  } catch {
    return "";
  }
}
