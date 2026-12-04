const SCALE = 100;

export function decimalToCents(value: string): number {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole = "0", fraction = ""] = unsigned.split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) {
    throw new Error(`Invalid money value: ${value}`);
  }
  const cents = Number(whole) * SCALE + Number(fraction.padEnd(2, "0"));
  return negative ? -cents : cents;
}

export function centsToDecimal(cents: number): string {
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / SCALE);
  const fraction = String(absolute % SCALE).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

export function formatMoney(value: string): string {
  const negative = value.trim().startsWith("-");
  const formatted = `$${centsToDecimal(Math.abs(decimalToCents(value)))}`;
  return negative ? `-${formatted}` : formatted;
}

export function lineCents(unitPrice: string, quantity: number): number {
  return decimalToCents(unitPrice) * quantity;
}

export function sumCents(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
