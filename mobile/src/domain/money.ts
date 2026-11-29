/**
 * Immutable Value Object representing Egyptian Pounds in integer piastres (1 EGP = 100 piastres).
 * Eliminates IEEE-754 floating-point drift across shared platters, service charges, and VAT.
 */
export class Piastres {
  readonly amount: number;

  private constructor(amount: number) {
    if (!Number.isSafeInteger(amount)) {
      throw new RangeError(`Piastres must be a safe integer, got ${amount}`);
    }
    this.amount = amount;
  }

  static zero(): Piastres {
    return new Piastres(0);
  }

  static fromPiastres(minorUnits: number): Piastres {
    if (!Number.isSafeInteger(minorUnits)) {
      throw new RangeError(`fromPiastres requires an exact safe integer, got ${minorUnits}`);
    }
    return new Piastres(minorUnits);
  }

  static fromEgp(egp: number): Piastres {
    if (!Number.isFinite(egp)) {
      throw new RangeError("EGP value must be finite.");
    }
    return new Piastres(Math.round(egp * 100));
  }

  add(other: Piastres): Piastres {
    return new Piastres(this.amount + other.amount);
  }

  subtract(other: Piastres): Piastres {
    return new Piastres(this.amount - other.amount);
  }

  isZero(): boolean {
    return this.amount === 0;
  }

  toEgpString(): string {
    const sign = this.amount < 0 ? "-" : "";
    const abs = Math.abs(this.amount);
    const whole = Math.floor(abs / 100);
    const frac = String(abs % 100).padStart(2, "0");
    return `${sign}${whole.toLocaleString("en-US")}.${frac}`;
  }
}

/**
 * Distributes `total` proportionally across `weights` using Hamilton's
 * Largest-Remainder method with exact BigInt remainder arithmetic for integer weights,
 * guaranteeing zero leftover piastres and deterministic tie-breaking.
 */
export function allocateProportionally(
  total: Piastres,
  weights: readonly number[]
): readonly Piastres[] {
  if (weights.length === 0) {
    return [];
  }
  const cleanWeights = weights.map((w) => (w > 0 && Number.isFinite(w) ? w : 0));
  const weightSum = cleanWeights.reduce((acc, val) => acc + val, 0);

  if (total.amount === 0) {
    return cleanWeights.map(() => Piastres.zero());
  }

  const sign = total.amount < 0 ? -1 : 1;
  const absTotal = Math.abs(total.amount);

  if (weightSum <= 0) {
    const base = Math.floor(absTotal / cleanWeights.length);
    const rem = absTotal % cleanWeights.length;
    return cleanWeights.map((_, idx) =>
      Piastres.fromPiastres(sign * (base + (idx < rem ? 1 : 0)))
    );
  }

  if (cleanWeights.every((w) => Number.isSafeInteger(w))) {
    const bigTotal = BigInt(absTotal);
    const bigSum = cleanWeights.reduce((acc, w) => acc + BigInt(w), 0n);
    const floors = cleanWeights.map((w) =>
      Number((bigTotal * BigInt(w)) / bigSum)
    );
    const allocatedSoFar = floors.reduce((a, b) => a + b, 0);
    const remainderCount = absTotal - allocatedSoFar;

    const rems = cleanWeights
      .map((w, idx) => ({ idx, rem: (bigTotal * BigInt(w)) % bigSum }))
      .sort((a, b) =>
        b.rem !== a.rem ? (b.rem > a.rem ? 1 : -1) : a.idx - b.idx
      );

    const result = [...floors];
    for (let i = 0; i < remainderCount; i += 1) {
      const winner = rems[i];
      if (winner !== undefined) {
        result[winner.idx] += 1;
      }
    }
    return result.map((val) => Piastres.fromPiastres(sign * val));
  }

  const exactQuotas = cleanWeights.map((w) => (absTotal * w) / weightSum);
  const floors = exactQuotas.map((q) => Math.floor(q + 1e-12));
  const allocatedSoFar = floors.reduce((a, b) => a + b, 0);
  const remainderCount = absTotal - allocatedSoFar;

  const rankedIndices = exactQuotas
    .map((q, idx) => ({ idx, frac: Math.max(0, q - floors[idx]) }))
    .sort((a, b) =>
      Math.abs(b.frac - a.frac) > 1e-12 ? b.frac - a.frac : a.idx - b.idx
    );

  const result = [...floors];
  for (let i = 0; i < remainderCount; i += 1) {
    const winner = rankedIndices[i];
    if (winner !== undefined) {
      result[winner.idx] += 1;
    }
  }
  return result.map((val) => Piastres.fromPiastres(sign * val));
}
