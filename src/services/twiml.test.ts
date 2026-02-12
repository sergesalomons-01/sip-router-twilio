import { describe, it, expect } from "vitest";
import { buildBridgeTwiml, buildRejectTwiml } from "./twiml.js";
import type { PhoneAgentMapping } from "../types/index.js";
import { Timestamp } from "@google-cloud/firestore";

function createMapping(overrides: Partial<PhoneAgentMapping> = {}): PhoneAgentMapping {
  const now = Timestamp.now();
  return {
    phoneNumber: "+31201234567",
    agentId: "agent_abc",
    sipIdentifier: "+31201234567",
    enabled: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("buildBridgeTwiml", () => {
  it("produces valid TwiML with Dial and SIP", () => {
    const mapping = createMapping();
    const xml = buildBridgeTwiml(mapping, "+31612345678");

    expect(xml).toContain("<?xml");
    expect(xml).toContain("<Response>");
    expect(xml).toContain("<Dial");
    expect(xml).toContain("callerId=\"+31612345678\"");
    expect(xml).toContain("answerOnBridge=\"true\"");
    expect(xml).toContain("<Sip "); // Twilio outputs <Sip attr="..." > with attributes
    expect(xml).toContain("sip:+31201234567@");
    expect(xml).toContain("sip.rtc.elevenlabs.io");
    expect(xml).toContain(":5060");
    expect(xml).toContain("transport=tcp");
    expect(xml).toContain("statusCallback");
    expect(xml).toContain("</Response>");
  });

  it("uses per-number sipUsername and sipPassword when set", () => {
    const mapping = createMapping({
      sipUsername: "custom-user",
      sipPassword: "custom-pass",
    });
    const xml = buildBridgeTwiml(mapping, "+31612345678");
    // Twilio embeds creds in the SIP URI or as attributes
    expect(xml).toContain("custom-user");
    expect(xml).toContain("custom-pass");
  });

  it("falls back to sipIdentifier when different from phoneNumber", () => {
    const mapping = createMapping({
      sipIdentifier: "+31987654321",
    });
    const xml = buildBridgeTwiml(mapping, "+31612345678");
    expect(xml).toContain("sip:+31987654321@");
  });
});

describe("buildRejectTwiml", () => {
  it("produces valid TwiML with Say and Hangup", () => {
    const xml = buildRejectTwiml();

    expect(xml).toContain("<?xml");
    expect(xml).toContain("<Response>");
    expect(xml).toContain("<Say");
    expect(xml).toContain("This number is not configured. Goodbye.");
    expect(xml).toContain("<Hangup");
    expect(xml).toContain("</Response>");
  });
});
