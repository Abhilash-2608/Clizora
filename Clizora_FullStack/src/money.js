function toCents(value) {
  const text = String(value ?? '').trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return NaN;
  if (match[3] && match[3].length > 2) return NaN;
  const whole = Number(match[2]);
  const fraction = match[3] || '';
  const cents = whole * 100
    + Number((fraction + '00').slice(0, 2))
    + (Number(fraction[2] || 0) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(cents)) return NaN;
  return match[1] ? -cents : cents;
}

function fromCents(cents) {
  return Number((Number(cents || 0) / 100).toFixed(2));
}

function fromAmount(amount) {
  return Number(Number(amount || 0).toFixed(2));
}

module.exports = { toCents, fromCents, fromAmount };
