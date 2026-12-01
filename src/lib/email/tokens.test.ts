import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
process.env.EMAIL_LINK_SECRET = "test-secret";
const { signLink, verifyLink } = await import("./tokens");
const id = "11111111-2222-3333-4444-555555555555";

describe("signed email links", () => {
  it("round-trips", () => expect(verifyLink("unsub-sub", signLink("unsub-sub", id))).toBe(id));
  it("scope is bound", () => expect(verifyLink("unsub-user", signLink("unsub-sub", id))).toBeNull());
  it("tampering fails", () => {
    const t = signLink("confirm", id);
    expect(verifyLink("confirm", t.replace("1111", "9999"))).toBeNull();
    expect(verifyLink("confirm", `${t}x`)).toBeNull();
    expect(verifyLink("confirm", "garbage")).toBeNull();
    expect(verifyLink("confirm", null)).toBeNull();
  });
});
