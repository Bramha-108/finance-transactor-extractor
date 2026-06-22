import { extractTransaction } from "../src/lib/extractor.js";

describe("extractTransaction", () => {
  test("Sample 1: labeled fields format", () => {
    const text = `Date: 11 Dec 2025
Description: STARBUCKS COFFEE MUMBAI
Amount: -420.00
Balance after transaction: 18,420.50`;

    const result = extractTransaction(text);

    expect(result.amount).toBe(420);
    expect(result.direction).toBe("debit");
    expect(result.balance).toBe(18420.5);
    expect(result.merchant).toMatch(/STARBUCKS/i);
    expect(result.category).toBe("Food & Drink");
    expect(result.date).toBe(new Date(Date.UTC(2025, 11, 11)).toISOString());
    expect(result.confidence).toBeGreaterThan(0.6);
  });

  test("Sample 2: narrative SMS-style format", () => {
    const text = `Uber Ride * Airport Drop
12/11/2025 → ₹1,250.00 debited
Available Balance → ₹17,170.50`;

    const result = extractTransaction(text);

    expect(result.amount).toBe(1250);
    expect(result.direction).toBe("debit");
    expect(result.balance).toBe(17170.5);
    expect(result.merchant).toMatch(/Uber/i);
    expect(result.category).toBe("Transport");
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  test("Sample 3: messy single-line dump", () => {
    const text = `txn123 2025-12-10 Amazon.in Order #403-1234567-8901234 ₹2,999.00 Dr Bal 14171.50 Shopping`;

    const result = extractTransaction(text);

    expect(result.amount).toBe(2999);
    expect(result.direction).toBe("debit");
    expect(result.balance).toBe(14171.5);
    expect(result.merchant).toMatch(/Amazon/i);
    expect(result.category).toBe("Shopping");
    expect(result.confidence).toBeGreaterThan(0.4);
  });

  test("gracefully handles unparseable garbage with low confidence and no throw", () => {
    const result = extractTransaction("asdkjhaskjdh not a transaction at all");
    expect(result.confidence).toBeLessThan(0.2);
    expect(result.amount).toBe(0);
  });

  test("infers credit direction from 'credited' keyword", () => {
    const result = extractTransaction("Salary ₹50,000.00 credited\nAvailable Balance ₹62,000.00");
    expect(result.direction).toBe("credit");
    expect(result.category).toBe("Income");
  });

  test("confidence never exceeds 1 and is rounded to 2 decimals", () => {
    const result = extractTransaction(`Date: 01 Jan 2025
Description: TEST MERCHANT
Amount: -100.00
Balance after transaction: 1,000.00`);
    expect(result.confidence).toBeLessThanOrEqual(1);
    expect(Number.isInteger(result.confidence * 100)).toBe(true);
  });
});
