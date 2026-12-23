import { describe, expect, it } from "vitest";
import { trustedGoogleEmail } from "../src/index.ts";

describe("trustedGoogleEmail", () => {
  it("trusts verified Gmail and Workspace addresses, lower-cased", () => {
    expect(trustedGoogleEmail("Ann@Gmail.com", true, undefined)).toBe("ann@gmail.com");
    expect(trustedGoogleEmail("bo@company.example", true, "company.example")).toBe("bo@company.example");
  });

  it("refuses unverified, missing and third-party addresses", () => {
    expect(trustedGoogleEmail("ann@gmail.com", false, undefined)).toBeNull();
    expect(trustedGoogleEmail("ann@gmail.com", undefined, undefined)).toBeNull();
    expect(trustedGoogleEmail(null, true, "company.example")).toBeNull();
    expect(trustedGoogleEmail("", true, undefined)).toBeNull();
    expect(trustedGoogleEmail("ann@outlook.example", true, undefined)).toBeNull();
  });
});
