import { describe, expect, it } from "vitest";
import { encryptSecret, decryptSecret, safeEqual } from "@/lib/crypto";
import { similarity } from "@/lib/text";
import { normalizeUrl } from "@/lib/webhooks/verify";
import { isProductionBaseUrl } from "@/lib/env";

const KEY = Buffer.alloc(32, 3).toString("base64");

describe("secret storage", () => {
  it("round-trips and never stores the plain secret", () => {
    const enc = encryptSecret("whsec_fictional", KEY);
    expect(enc).not.toContain("whsec_fictional");
    expect(decryptSecret(enc, KEY)).toBe("whsec_fictional");
  });
  it("fails loudly with the wrong key", () => {
    const enc = encryptSecret("whsec_fictional", KEY);
    expect(() => decryptSecret(enc, Buffer.alloc(32, 4).toString("base64"))).toThrow();
  });
  it("compares secrets in constant time without false matches", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("case-name similarity (citation check uses >= 0.8)", () => {
  it("matches the same case written differently", () => {
    expect(similarity("Brown v. Board of Education", "Brown v. Board of Education of Topeka")).toBeGreaterThanOrEqual(0.8);
    expect(similarity("Fictional Twp. v. Example Builders, LLC", "Fictional Twp. vs. Example Builders")).toBeGreaterThanOrEqual(0.8);
  });
  it("does not match a different case", () => {
    expect(similarity("Brown v. Board of Education", "Plessy v. Ferguson")).toBeLessThan(0.8);
  });
});

describe("URL normalisation for de-duplication", () => {
  it("drops tracking parameters, fragments, www and trailing slashes", () => {
    expect(normalizeUrl("https://www.Example.org/a/b/?utm_source=x&id=2#top")).toBe("example.org/a/b?id=2");
    expect(normalizeUrl("https://example.org/a/b")).toBe("example.org/a/b");
  });
});

describe("production URL guard", () => {
  it("refuses localhost, http and preview URLs", () => {
    expect(isProductionBaseUrl("https://kept-adi.vercel.app")).toBe(true);
    expect(isProductionBaseUrl("http://kept-adi.vercel.app")).toBe(false);
    expect(isProductionBaseUrl("https://localhost:3000")).toBe(false);
    expect(isProductionBaseUrl("https://kept-git-main-adi.vercel.app")).toBe(false);
  });
});
