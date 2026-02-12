import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Firestore before importing routing – constructor creates Firestore at load time
const mockGet = vi.fn();
vi.mock("@google-cloud/firestore", () => ({
  Firestore: function (this: unknown) {
    return {
      collection: () => ({
        doc: () => ({
          get: mockGet,
        }),
      }),
    };
  },
}));

// Import after mock – routingService will use mocked Firestore
import { routingService } from "./routing.js";

describe("RoutingService.extractPhoneNumber", () => {
  it("extracts phone number from standard SIP URI", () => {
    expect(
      routingService.extractPhoneNumber("sip:+31201234567@clientname.sip.us1.twilio.com")
    ).toBe("+31201234567");
  });

  it("extracts US number from SIP URI", () => {
    expect(
      routingService.extractPhoneNumber("sip:+12125551234@domain.sip.twilio.com")
    ).toBe("+12125551234");
  });

  it("returns null for non-SIP URI", () => {
    expect(routingService.extractPhoneNumber("+31201234567")).toBeNull();
    expect(routingService.extractPhoneNumber("tel:+31201234567")).toBeNull();
    expect(routingService.extractPhoneNumber("")).toBeNull();
  });

  it("returns null for malformed SIP URI without @", () => {
    expect(routingService.extractPhoneNumber("sip:+31201234567")).toBeNull();
  });

  it("extracts identifier part before @", () => {
    expect(
      routingService.extractPhoneNumber("sip:custom-id@example.com")
    ).toBe("custom-id");
  });
});

describe("RoutingService.lookup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routingService.clearCache();
  });

  it("returns null when Firestore doc does not exist", async () => {
    mockGet.mockResolvedValue({ exists: false });
    const result = await routingService.lookup("+31201234567");
    expect(result).toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("returns mapping when Firestore doc exists", async () => {
    const mockData = {
      agentId: "agent_abc",
      sipIdentifier: "+31201234567",
      enabled: true,
      createdAt: { toDate: () => new Date() },
      updatedAt: { toDate: () => new Date() },
    };
    mockGet.mockResolvedValue({
      exists: true,
      id: "+31201234567",
      data: () => mockData,
    });

    const result = await routingService.lookup("+31201234567");
    expect(result).toEqual({
      phoneNumber: "+31201234567",
      ...mockData,
    });
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("uses cache on second lookup within TTL", async () => {
    mockGet.mockResolvedValue({
      exists: true,
      id: "+31201234567",
      data: () => ({ agentId: "agent_x", enabled: true }),
    });

    await routingService.lookup("+31201234567");
    await routingService.lookup("+31201234567");
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("invalidates cache for specific number", async () => {
    mockGet
      .mockResolvedValueOnce({
        exists: true,
        id: "+31201234567",
        data: () => ({ agentId: "v1", enabled: true }),
      })
      .mockResolvedValueOnce({
        exists: true,
        id: "+31201234567",
        data: () => ({ agentId: "v2", enabled: true }),
      });

    const r1 = await routingService.lookup("+31201234567");
    routingService.clearCache("+31201234567");
    const r2 = await routingService.lookup("+31201234567");
    expect(r1?.agentId).toBe("v1");
    expect(r2?.agentId).toBe("v2");
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});
