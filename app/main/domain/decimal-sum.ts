// Dùng dạng thập phân gốc của mỗi số khi tổng có thể triệt tiêu hoặc nằm sát ngưỡng.
export type DecimalInput = number | string;
export function decimalParts(value: DecimalInput) {
  const [digits, power] = value.toString().trim().toLowerCase().split('e');
  const [whole, fraction = ''] = digits.split('.');
  const integer = BigInt(whole + fraction);
  return { integer, power: integer === 0n ? 0 : Number(power ?? 0) - fraction.length };
}

export function decimalSum(values: readonly DecimalInput[]) {
  const parts = values.map(decimalParts);
  const power = parts.reduce((min, part) => Math.min(min, part.power), 0);
  const integer = parts.reduce((sum, part) => sum + part.integer * 10n ** BigInt(part.power - power), 0n);
  return { integer, power };
}
