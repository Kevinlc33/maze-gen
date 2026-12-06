export interface ExactRational {
  numerator: bigint;
  denominator: bigint;
}

function greatestCommonDivisor(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function rational(numerator: bigint, denominator: bigint): ExactRational {
  if (denominator === 0n) {
    throw new RangeError("An exact rational denominator cannot be zero.");
  }
  const sign = denominator < 0n ? -1n : 1n;
  const divisor = greatestCommonDivisor(numerator, denominator);
  return {
    numerator: (numerator / divisor) * sign,
    denominator: (denominator / divisor) * sign,
  };
}

export function exactRationalFromNumber(value: number): ExactRational {
  if (!Number.isFinite(value)) {
    throw new RangeError("Exact rational inputs must be finite numbers.");
  }
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const negative = bits >> 63n !== 0n;
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const significand = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  const exponent = exponentBits === 0 ? -1074 : exponentBits - 1075;
  const signedSignificand = negative ? -significand : significand;
  return exponent >= 0
    ? rational(signedSignificand << BigInt(exponent), 1n)
    : rational(signedSignificand, 1n << BigInt(-exponent));
}

export function exactRationalFromString(value: string): ExactRational {
  const match = /^(-?\d+)\/(\d+)$/.exec(value);
  if (!match) {
    throw new RangeError(
      "Exact rational strings must use numerator/denominator form.",
    );
  }
  const numerator = BigInt(match[1]);
  const denominator = BigInt(match[2]);
  if (denominator <= 0n) {
    throw new RangeError(
      "Exact rational strings require a positive denominator.",
    );
  }
  return rational(numerator, denominator);
}

export function exactRationalAdd(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  return rational(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

export function exactRationalMultiply(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  return rational(
    left.numerator * right.numerator,
    left.denominator * right.denominator,
  );
}

export function exactRationalDivide(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  if (right.numerator === 0n) {
    throw new RangeError("Cannot divide by an exact rational zero.");
  }
  return rational(
    left.numerator * right.denominator,
    left.denominator * right.numerator,
  );
}

export function compareExactRationals(
  left: ExactRational,
  right: ExactRational,
): number {
  const leftCross = left.numerator * right.denominator;
  const rightCross = right.numerator * left.denominator;
  return leftCross < rightCross ? -1 : leftCross > rightCross ? 1 : 0;
}

export function exactRationalToNumber(value: ExactRational): number {
  if (value.numerator === 0n) return 0;
  const numerator = value.numerator < 0n ? -value.numerator : value.numerator;
  const numeratorShift = Math.max(0, numerator.toString(2).length - 53);
  const denominatorShift = Math.max(
    0,
    value.denominator.toString(2).length - 53,
  );
  const leadingNumerator = Number(numerator >> BigInt(numeratorShift));
  const leadingDenominator = Number(
    value.denominator >> BigInt(denominatorShift),
  );
  const magnitude =
    (leadingNumerator / leadingDenominator) *
    2 ** (numeratorShift - denominatorShift);
  return value.numerator < 0n ? -magnitude : magnitude;
}

export function exactRationalToString(value: ExactRational): string {
  return `${value.numerator}/${value.denominator}`;
}
