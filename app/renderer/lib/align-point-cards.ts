// Luật, ghi chú loại và tên lô có thể xuống dòng ở một mức. Chỉ đồng bộ
// các thẻ nằm cạnh nhau, đo chiều cao tự nhiên trước khi áp cho cả hàng.
export function alignPointCards(container: HTMLDivElement, cardSelector: string, rowSelector: string) {
  const cards = Array.from(container.querySelectorAll<HTMLElement>(cardSelector), card => ({
    card, rows: Array.from(card.querySelectorAll<HTMLElement>(rowSelector)),
  }));
  let width = 0;
  function align() {
    width = container.clientWidth;
    for (const { rows } of cards) for (const row of rows) row.style.removeProperty('height');
    const lines = new Map<number, HTMLElement[][]>();
    for (const { card, rows } of cards) {
      const top = card.getBoundingClientRect().top;
      const line = lines.get(top) ?? [];
      line.push(rows);
      lines.set(top, line);
    }
    const updates = new Map<HTMLElement, number>();
    for (const line of lines.values()) {
      if (line.length < 2) continue;
      // Mức chưa có dữ liệu có thể chỉ có phần tiêu đề.
      const longest = line.reduce((a, b) => a.length >= b.length ? a : b);
      longest.forEach((_, index) => {
        const cells = line.flatMap(rows => rows[index] ? [rows[index]] : []);
        const heights = cells.map(cell => cell.getBoundingClientRect().height);
        const max = Math.max(...heights);
        cells.forEach((cell, i) => {
          if (heights[i] < max) updates.set(cell, max);
        });
      });
    }
    updates.forEach((height, row) => { row.style.height = `${height}px`; });
  }
  align();
  const observer = new ResizeObserver(() => {
    if (container.clientWidth !== width) align();
  });
  observer.observe(container);
  document.fonts.addEventListener('loadingdone', align);
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', align);
  };
}
