// Grafico dei sensori negli ultimi 15 secondi, come il Serial Plotter dell'Arduino IDE.

const WINDOW_S = 15;

export class Plotter {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.clear(); }
  clear() { this.dist = []; this.line = []; this.draw(); }

  push(t, { distance, line }) {
    if (distance != null) this.dist.push([t, distance]);
    if (line) this.line.push([t, [...line]]);
    const min = t - WINDOW_S;
    while (this.dist.length && this.dist[0][0] < min) this.dist.shift();
    while (this.line.length && this.line[0][0] < min) this.line.shift();
    this.tNow = t;
  }

  draw() {
    const { ctx, canvas } = this, W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const t1 = this.tNow ?? WINDOW_S, t0 = t1 - WINDOW_S;
    const half = H / 2 - 10;
    this.#panel(0, half, 'Distanza (cm)', 0, 200, [[this.dist, '#12806F']], t0, t1, [20]);
    const series = [0, 1, 2].map(i => this.line.map(([t, v]) => [t, v[i]]).filter(p => p[1] != null && p[1] !== '–'));
    this.#panel(half + 20, half, 'Sensori di linea S · C · D (0–1023)', 0, 1023,
      [[series[0], '#2F5FC4'], [series[1], '#1B2230'], [series[2], '#B5560C']], t0, t1, [250, 850]);
  }

  #panel(y, h, title, vmin, vmax, series, t0, t1, guides) {
    const { ctx, canvas } = this, W = canvas.width, L = 56, R = 12, T = 28, B = 8;
    ctx.fillStyle = '#3D4757'; ctx.font = '600 20px Segoe UI, sans-serif'; ctx.fillText(title, L, y + 20);
    const px = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const py = (v) => y + T + (1 - (Math.min(vmax, Math.max(vmin, v)) - vmin) / (vmax - vmin)) * (h - T - B);
    ctx.strokeStyle = '#E3E8EF'; ctx.lineWidth = 1;
    ctx.font = '16px Segoe UI, sans-serif'; ctx.fillStyle = '#5A6578';
    for (const v of [vmin, (vmin + vmax) / 2, vmax]) {
      ctx.beginPath(); ctx.moveTo(L, py(v)); ctx.lineTo(W - R, py(v)); ctx.stroke();
      ctx.fillText(String(Math.round(v)), 6, py(v) + 5);
    }
    ctx.setLineDash([6, 5]); ctx.strokeStyle = '#B7C0CC';
    for (const g of guides) { ctx.beginPath(); ctx.moveTo(L, py(g)); ctx.lineTo(W - R, py(g)); ctx.stroke(); }
    ctx.setLineDash([]);
    for (const [pts, color] of series) {
      if (!pts.length) continue;
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
      pts.forEach(([t, v], i) => i ? ctx.lineTo(px(t), py(v)) : ctx.moveTo(px(t), py(v)));
      ctx.stroke();
    }
  }
}
