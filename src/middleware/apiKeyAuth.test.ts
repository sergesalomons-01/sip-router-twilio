import { describe, it, expect, vi } from "vitest";
import { Request, Response } from "express";
import { apiKeyAuthMiddleware } from "./apiKeyAuth.js";

function createMockReq(res: Partial<Request> = {}): Request {
  return {
    headers: {},
    ...res,
  } as Request;
}

function createMockRes(): Response & { statusCode?: number; body?: unknown } {
  const res = { statusCode: 0, body: undefined } as Response & {
    statusCode?: number;
    body?: unknown;
  };
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockImplementation((data) => {
    res.body = data;
    return res;
  });
  return res as Response & { statusCode?: number; body?: unknown };
}

describe("apiKeyAuthMiddleware", () => {
  it("calls next() when X-API-Key matches config", () => {
    const next = vi.fn();
    const req = createMockReq({ headers: { "x-api-key": "test-api-key" } });
    const res = createMockRes();

    apiKeyAuthMiddleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("returns 401 when X-API-Key is missing", () => {
    const next = vi.fn();
    const req = createMockReq();
    const res = createMockRes();

    apiKeyAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect((res as { json?: (v: unknown) => void }).json).toHaveBeenCalledWith({
      error: "Invalid or missing API key",
    });
  });

  it("returns 401 when X-API-Key does not match", () => {
    const next = vi.fn();
    const req = createMockReq({ headers: { "x-api-key": "wrong-key" } });
    const res = createMockRes();

    apiKeyAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect((res as { json?: (v: unknown) => void }).json).toHaveBeenCalledWith({
      error: "Invalid or missing API key",
    });
  });
});
