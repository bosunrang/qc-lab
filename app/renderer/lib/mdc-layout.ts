// Hình học chung cho SVG và ảnh MDC nhúng trong Excel/PDF.
// Gom theo tỷ lệ gốc, không làm tròn theo điểm ảnh hoặc thay đổi toạ độ đo.
type MdcValue = { cvRatio: number; biasRatio: number; level: number; periodIndex: number };

export function groupMdcPoints<T extends MdcValue>(points: T[]) {
  const groups = new Map<string, T[]>();
  for (const point of points) {
    const key = point.cvRatio + '/' + point.biasRatio;
    const members = groups.get(key);
    if (members) members.push(point);
    else groups.set(key, [point]);
  }
  return Array.from(groups, ([key, members]) => {
    const levels = [...new Set(members.map(p => p.level))].sort((a, b) => a - b);
    const { cvRatio, biasRatio } = members[0];
    return { key, cvRatio, biasRatio, levels, members };
  });
}

export function mdcRadius(group: { levels: number[]; members: MdcValue[] }, periodCount: number) {
  const latest = group.members.some(p => p.periodIndex === periodCount - 1);
  return group.levels.length > 1 ? (latest ? 7 : 6) : (latest ? 5 : 3.5);
}

export function mdcSectors(levels: number[]) {
  const step = 2 * Math.PI / levels.length;
  return levels.map((level, i) => ({
    level, start: i * step - Math.PI / 2, end: (i + 1) * step - Math.PI / 2,
  }));
}

export function mdcAxis(observed: number, floor: number) {
  const target = Math.max(floor, observed);
  const raw = target / 6;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(value => value >= raw) ?? 10 * pow;
  const max = Math.ceil(target / step) * step;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => Number((i * step).toFixed(4)));
  return { max, ticks };
}

/** Cùng thang trục cho SVG và ảnh xuất. Chỉ xét các điểm gần nhau sau
 * khi chuyển sang toạ độ của khung vẽ tương ứng. */
export function mdcPlot<T extends MdcValue>(series: { points: T[] }[], periodCount: number,
  left: number, baseline: number, width: number, height: number) {
  const points = series.flatMap(row => row.points);
  const xAxis = mdcAxis(Math.max(0, ...points.map(p => p.cvRatio)), 60);
  const yAxis = mdcAxis(Math.max(0, ...points.map(p => p.biasRatio)), 100);
  const px = (value: number) => left + value / xAxis.max * width;
  const py = (value: number) => baseline - value / yAxis.max * height;
  return { xAxis, yAxis, px, py, groups: mdcMarkers(points, periodCount, px, py) };
}

// Ưu tiên chân đường, lùi dần dọc theo đường khi thiếu chỗ. Mỗi nhãn
// có khoảng đệm cho viền chữ. Không dịch đường quyết định hoặc điểm QC.
export function mdcBounds(lines: ReadonlyArray<[number, string]>, px: (x: number) => number,
  py: (y: number) => number, fontSize: number, points: { x: number; y: number }[],
  measure?: (text: string) => number) {
  const boxes: { x: number; y: number; width: number }[] = [];
  return lines.map(([sigma, color]) => {
    const label = sigma + 'σ';
    const width = Math.max(measure?.(label) ?? 0, fontSize * 1.6);
    // Trục X luôn đạt tối thiểu 60%, mọi đường từ 2σ đều cắt trục X.
    const endX = px(100 / sigma), endY = py(0);
    const height = endY - py(100);
    let best = { x: endX, y: endY, score: Infinity };
    for (let i = 0; i < lines.length + 2; i++) {
      const rise = 6 + i * (fontSize + 6);
      const y = endY - rise;
      // Căn tâm chữ ngay trên đường tương ứng, tránh đặt nhầm lên
      // đường lân cận khi trục X mở rộng.
      const center = endX - (endX - px(0)) * Math.min(1, (rise + fontSize * .35) / height);
      const x = Math.max(px(0) + 3, center - width / 2);
      if (boxes.some(b => Math.abs(b.y - y) < fontSize + 5 && x < b.x + b.width + 4 && b.x < x + width + 4)) continue;
      const hits = points.filter(p => p.x > x - 10 && p.x < x + width + 10 && p.y > y - fontSize - 10 && p.y < y + 10).length;
      if (hits < best.score) best = { x, y, score: hits };
      if (!hits) break;
    }
    const { x, y } = best;
    boxes.push({ x, y, width });
    return { sigma, color, label, endX, endY, x: x + width / 2, y };
  });
}

// Tách riêng việc trùng số và việc hình vẽ che nhau. Tìm trực tiếp các
// điểm kề nhau, tránh nối dây chuyền nhiều điểm xa thành một giá trị.
export function mdcMarkers<T extends MdcValue>(points: T[], periodCount: number,
  px: (v: number) => number, py: (v: number) => number) {
  const markers = groupMdcPoints(points).map(group => ({
    ...group, x: px(group.cvRatio), y: py(group.biasRatio), radius: mdcRadius(group, periodCount),
  }));
  return markers.map(mark => {
    const neighbours = markers.filter(other => other !== mark
      && Math.hypot(mark.x - other.x, mark.y - other.y) < mark.radius + other.radius);
    const visible = [mark, ...neighbours];
    const nearbyLevels = [...new Set(visible.flatMap(g => g.levels))].sort((a, b) => a - b);
    return { ...mark, nearbyLevels, nearby: neighbours.length > 0, results: visible.flatMap(g => g.members) };
  });
}
