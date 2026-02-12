/**
 * Integration tests for the Express app.
 * Mocks external services to test full request/response flow.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// Mock only validateRequest; keep real twilio for VoiceResponse in twiml
vi.mock("twilio", async (importOriginal) => {
  const actual = await importOriginal<typeof import("twilio")>();
  return { ...actual, validateRequest: vi.fn(() => true) };
});

// Mock routing service – inbound/status routes use it
const mockExtractPhoneNumber = vi.fn();
const mockLookup = vi.fn();
vi.mock("./services/routing.js", () => ({
  routingService: {
    extractPhoneNumber: (...args: unknown[]) => mockExtractPhoneNumber(...args),
    lookup: (...args: unknown[]) => mockLookup(...args),
    clearCache: vi.fn(),
  },
}));

// Mock mappings service – CRUD routes use it (avoids Firestore)
const mockCreate = vi.fn();
const mockGetById = vi.fn();
const mockList = vi.fn();
const mockUpdate = vi.fn();
const mockRemove = vi.fn();
vi.mock("./services/mappings.js", () => ({
  create: (...args: unknown[]) => mockCreate(...args),
  getById: (...args: unknown[]) => mockGetById(...args),
  list: (...args: unknown[]) => mockList(...args),
  update: (...args: unknown[]) => mockUpdate(...args),
  remove: (...args: unknown[]) => mockRemove(...args),
}));

import { app } from "./app.js";

const API_KEY = "test-api-key";

// All non-health requests pass through Twilio auth middleware first - must send signature
const TWILIO_HEADERS = { "x-twilio-signature": "test-sig" };

describe("GET /health", () => {
  it("returns 200 with status ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", timestamp: expect.any(String) });
  });
});

describe("POST /voice/inbound", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns reject TwiML when phone number cannot be extracted", async () => {
    mockExtractPhoneNumber.mockReturnValue(null);

    const res = await request(app)
      .post("/voice/inbound")
      .set(TWILIO_HEADERS)
      .type("form")
      .send({
        To: "invalid",
        From: "+31612345678",
        CallSid: "CA123",
      });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/xml/);
    expect(res.text).toContain("This number is not configured. Goodbye.");
  });

  it("returns reject TwiML when mapping not found", async () => {
    mockExtractPhoneNumber.mockReturnValue("+31201234567");
    mockLookup.mockResolvedValue(null);

    const res = await request(app)
      .post("/voice/inbound")
      .set(TWILIO_HEADERS)
      .type("form")
      .send({
        To: "sip:+31201234567@domain.sip.twilio.com",
        From: "+31612345678",
        CallSid: "CA123",
      });

    expect(res.status).toBe(200);
    expect(res.text).toContain("This number is not configured. Goodbye.");
  });

  it("returns reject TwiML when mapping is disabled", async () => {
    mockExtractPhoneNumber.mockReturnValue("+31201234567");
    mockLookup.mockResolvedValue({
      phoneNumber: "+31201234567",
      agentId: "agent_x",
      enabled: false,
      sipIdentifier: "+31201234567",
    });

    const res = await request(app)
      .post("/voice/inbound")
      .set(TWILIO_HEADERS)
      .type("form")
      .send({
        To: "sip:+31201234567@domain.sip.twilio.com",
        From: "+31612345678",
        CallSid: "CA123",
      });

    expect(res.status).toBe(200);
    expect(res.text).toContain("This number is not configured. Goodbye.");
  });

  it("returns bridge TwiML when mapping found and enabled", async () => {
    mockExtractPhoneNumber.mockReturnValue("+31201234567");
    mockLookup.mockResolvedValue({
      phoneNumber: "+31201234567",
      agentId: "agent_abc",
      sipIdentifier: "+31201234567",
      enabled: true,
    });

    const res = await request(app)
      .post("/voice/inbound")
      .set(TWILIO_HEADERS)
      .type("form")
      .send({
        To: "sip:+31201234567@domain.sip.twilio.com",
        From: "+31612345678",
        CallSid: "CA123",
      });

    expect(res.status).toBe(200);
    expect(res.text).toContain("<Dial");
    expect(res.text).toContain("<Sip "); // Twilio outputs <Sip attr="..."> with attributes
    expect(res.text).toContain("sip:+31201234567@");
  });
});

describe("POST /voice/status", () => {
  it("returns 200", async () => {
    const res = await request(app)
      .post("/voice/status")
      .set(TWILIO_HEADERS)
      .type("form")
      .send({
        CallSid: "CA123",
        CallStatus: "completed",
        Duration: "45",
      });

    expect(res.status).toBe(200);
  });
});

describe("API /api/mappings", () => {
  const auth = { "x-api-key": API_KEY };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 without API key", async () => {
    const res = await request(app)
      .get("/api/mappings")
      .set(TWILIO_HEADERS); // Still need Twilio sig to pass through voice middleware
    expect(res.status).toBe(401);
    expect(res.body.error).toContain("API key");
  });

  it("returns 401 with wrong API key", async () => {
    const res = await request(app)
      .get("/api/mappings")
      .set(TWILIO_HEADERS)
      .set("x-api-key", "wrong-key");
    expect(res.status).toBe(401);
  });

  it("POST creates mapping and returns 201", async () => {
    const created = {
      phoneNumber: "+31201234567",
      agentId: "agent_abc",
      sipIdentifier: "+31201234567",
      label: "Sales NL",
      enabled: true,
      createdAt: "2026-02-11T14:30:00Z",
      updatedAt: "2026-02-11T14:30:00Z",
    };
    mockCreate.mockResolvedValue(created);

    const res = await request(app)
      .post("/api/mappings")
      .set(auth)
      .send({
        phoneNumber: "+31201234567",
        agentId: "agent_abc",
        label: "Sales NL",
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(created);
    expect(mockCreate).toHaveBeenCalledWith({
      phoneNumber: "+31201234567",
      agentId: "agent_abc",
      label: "Sales NL",
      enabled: true,
    });
  });

  it("POST returns 400 for invalid E.164", async () => {
    const res = await request(app)
      .post("/api/mappings")
      .set(TWILIO_HEADERS)
      .set(auth)
      .send({
        phoneNumber: "31201234567",
        agentId: "agent_abc",
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("POST returns 409 when phone number already exists", async () => {
    const err = new Error("Phone number already exists") as Error & { status: number };
    err.status = 409;
    mockCreate.mockRejectedValue(err);

    const res = await request(app)
      .post("/api/mappings")
      .set(TWILIO_HEADERS)
      .set(auth)
      .send({
        phoneNumber: "+31201234567",
        agentId: "agent_abc",
      });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Phone number already exists");
  });

  it("GET list returns 200 with mappings", async () => {
    mockList.mockResolvedValue({
      mappings: [
        { phoneNumber: "+31201234567", agentId: "agent_1", enabled: true },
      ],
      nextCursor: null,
    });

    const res = await request(app).get("/api/mappings").set(TWILIO_HEADERS).set(auth);

    expect(res.status).toBe(200);
    expect(res.body.mappings).toHaveLength(1);
    expect(res.body.nextCursor).toBeNull();
  });

  it("GET by id returns 200 when found", async () => {
    const mapping = {
      phoneNumber: "+31201234567",
      agentId: "agent_abc",
      sipIdentifier: "+31201234567",
      enabled: true,
      createdAt: "2026-02-11T14:30:00Z",
      updatedAt: "2026-02-11T14:30:00Z",
    };
    mockGetById.mockResolvedValue(mapping);

    const res = await request(app)
      .get("/api/mappings/%2B31201234567")
      .set(TWILIO_HEADERS)
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(mapping);
    expect(mockGetById).toHaveBeenCalledWith("+31201234567");
  });

  it("GET by id returns 404 when not found", async () => {
    mockGetById.mockResolvedValue(null);

    const res = await request(app)
      .get("/api/mappings/%2B31999999999")
      .set(TWILIO_HEADERS)
      .set(auth);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Mapping not found");
  });

  it("PATCH returns 200 with updated mapping", async () => {
    const updated = {
      phoneNumber: "+31201234567",
      agentId: "agent_new",
      enabled: false,
      sipIdentifier: "+31201234567",
      createdAt: "2026-02-11T14:30:00Z",
      updatedAt: "2026-02-11T15:00:00Z",
    };
    mockUpdate.mockResolvedValue(updated);

    const res = await request(app)
      .patch("/api/mappings/%2B31201234567")
      .set(TWILIO_HEADERS)
      .set(auth)
      .send({ agentId: "agent_new", enabled: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updated);
    expect(mockUpdate).toHaveBeenCalledWith("+31201234567", {
      agentId: "agent_new",
      enabled: false,
    });
  });

  it("PATCH returns 404 when not found", async () => {
    const err = new Error("Mapping not found") as Error & { status: number };
    err.status = 404;
    mockUpdate.mockRejectedValue(err);

    const res = await request(app)
      .patch("/api/mappings/%2B31999999999")
      .set(TWILIO_HEADERS)
      .set(auth)
      .send({ enabled: false });

    expect(res.status).toBe(404);
  });

  it("DELETE returns 204 when successful", async () => {
    mockRemove.mockResolvedValue(undefined);

    const res = await request(app)
      .delete("/api/mappings/%2B31201234567")
      .set(TWILIO_HEADERS)
      .set(auth);

    expect(res.status).toBe(204);
    expect(mockRemove).toHaveBeenCalledWith("+31201234567");
  });

  it("DELETE returns 404 when not found", async () => {
    const err = new Error("Mapping not found") as Error & { status: number };
    err.status = 404;
    mockRemove.mockRejectedValue(err);

    const res = await request(app)
      .delete("/api/mappings/%2B31999999999")
      .set(TWILIO_HEADERS)
      .set(auth);

    expect(res.status).toBe(404);
  });
});
