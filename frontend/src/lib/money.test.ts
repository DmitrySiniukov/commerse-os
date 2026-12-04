import { centsToDecimal, decimalToCents, formatMoney, lineCents, sumCents } from "./money";

describe("money", () => {
  it("keeps decimal strings exact in cents", () => {
    expect(decimalToCents("10.10")).toBe(1010);
    expect(decimalToCents("0.01")).toBe(1);
    expect(centsToDecimal(1010)).toBe("10.10");
    expect(formatMoney("34.00")).toBe("$34.00");
  });

  it("multiplies a line without floating-point drift", () => {
    expect(sumCents([lineCents("10.10", 3), lineCents("0.10", 1)])).toBe(3040);
    expect(centsToDecimal(3040)).toBe("30.40");
  });
});
