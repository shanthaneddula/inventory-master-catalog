// Supplier prices are numeric(10,2) and can arrive as strings or numbers.
export function priceInCents(value) {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

export function formatCents(cents) {
  const digits = String(cents).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

export function boxQuantity(value) {
  const boxes = Number(value);
  return Number.isInteger(boxes) && boxes > 0 && boxes <= 2147483647 ? boxes : 0;
}

export function unitsPerBox(value) {
  return typeof value === 'number' ? boxQuantity(value) || null : null;
}
