const collator = new Intl.Collator('vi', { numeric: true });

/** Chỉ bổ sung mức còn thiếu của lần mới nhất. Các lần cũ phải được
 * chọn rõ ràng, không tự lấp chỗ trống của một lần đã huỷ. */
export function nextSharedRunId(date: string, currentLevelRunIds: readonly string[], allLevelRunIds: readonly string[],
  invalidated: readonly string[] = []): string {
  const latest = [...allLevelRunIds].sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)).at(-1);
  if (!latest) return date + '-1';
  const ordinal = latest.startsWith(date + '-') ? latest.slice(date.length + 1) : '';
  const standard = /^[1-9]\d*$/.test(ordinal) && Number.isSafeInteger(Number(ordinal) + 1);
  const followUp = /^(.*)~QC([1-9]\d*)$/.exec(latest);
  if ((standard || followUp) && !currentLevelRunIds.includes(latest) && !invalidated.includes(latest)) return latest;
  if (standard) return date + '-' + (Number(ordinal) + 1);
  // Giữ nguyên mã LIS và gắn số thứ tự vào lần nhập tay kế tiếp để
  // mọi nơi dùng compareRunId đều xếp nó ngay sau lần gốc.
  return followUp ? followUp[1] + '~QC' + (BigInt(followUp[2]) + 1n) : latest + '~QC1';
}


