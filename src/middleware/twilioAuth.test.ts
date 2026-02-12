import { describe, it, expect, vi } from "vitest";
import { Request, Response } from "express";
import { twilioAuthMiddleware } from "./twilioAuth.js";

vi.mock("twilio", () => ({
  validateRequest: vi.fn(),
}));

import { validateRequest } from "twilio";

function createMockReq(res: Partial<Request> = {}): Request {
  return {
    headers: {},
    path: "/voice/inbound",
    protocol: "https",
    hostname: "example.com",
    originalUrl: "/voice/inbound",
    ip: "1.2.3.4",
    body: {},
    ...res,
  } as Request;
}

function createMockRes(): Response {
  const res = {} as Response;
  res.status = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  return res;
}

describe("twilioAuthMiddleware", () => {
  it("returns 403 when X-Twilio-Signature is missing", () => {
    const next = vi.fn();
    const req = createMockReq();
    const res = createMockRes();

    twilioAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.send).toHaveBeenCalledWith("Missing Twilio signature");
  });

  it("calls next() when signature is valid", () => {
    vi.mocked(validateRequest).mockReturnValue(true);
    const next = vi.fn();
    const req = createMockReq({
      headers: { "x-twilio-signature": "valid-sig" },
      body: { CallSid: "CA123" },
    });
    const res = createMockRes();

    twilioAuthMiddleware(req, res, next);

    expect(validateRequest).toHaveBeenCalledWith(
      "test-twilio-auth-token",
      "valid-sig",
      "https://example.com/voice/inbound",
      { CallSid: "CA123" }
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("returns 403 when signature is invalid", () => {
    vi.mocked(validateRequest).mockReturnValue(false);
    const next = vi.fn();
    const req = createMockReq({ headers: { "x-twilio-signature": "bad-sig" } });
    const res = createMockRes();

    twilioAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.send).toHaveBeenCalledWith("Invalid Twilio signature");
  });

  it("uses X-Forwarded-Proto when present", () => {
    vi.mocked(validateRequest).mockReturnValue(true);
    const next = vi.fn();
    const req = createMockReq({
      headers: {
        "x-twilio-signature": "sig",
        "x-forwarded-proto": "https",
      },
      protocol: "http", // would be wrong without x-forwarded-proto
    });
    const res = createMockRes();

    twilioAuthMiddleware(req, res, next);

    expect(validateRequest).toHaveBeenCalledWith(
      expect.any(String),
      "sig",
      "https://example.com/voice/inbound",
      expect.any(Object)
    );
    expect(next).toHaveBeenCalled();
  });
});
