import { Router, Request, Response } from "express";
import { routingService } from "../services/routing.js";
import { buildBridgeTwiml, buildRejectTwiml } from "../services/twiml.js";

const router = Router();

/**
 * POST /voice/inbound
 *
 * Main webhook called by Twilio when a SIP call arrives at the SIP Domain.
 * Looks up the dialed number in Firestore and returns TwiML to either
 * bridge the call to ElevenLabs or reject it.
 */
router.post("/voice/inbound", async (req: Request, res: Response): Promise<void> => {
  const { To, From, CallSid, SipCallId, SipSourceIp } = req.body;

  const dialedNumber = routingService.extractPhoneNumber(To);

  console.info("Inbound call received", {
    callSid: CallSid,
    to: To,
    from: From,
    dialedNumber,
    sipCallId: SipCallId,
    sipSourceIp: SipSourceIp,
    timestamp: new Date().toISOString(),
  });

  if (!dialedNumber) {
    console.warn("Could not extract phone number from SIP URI", { to: To, callSid: CallSid });
    res.type("text/xml").send(buildRejectTwiml());
    return;
  }

  try {
    const mapping = await routingService.lookup(dialedNumber);

    if (!mapping || !mapping.enabled) {
      console.info("Routing decision: REJECT", {
        callSid: CallSid,
        dialedNumber,
        reason: !mapping ? "not_found" : "disabled",
      });
      res.type("text/xml").send(buildRejectTwiml());
      return;
    }

    console.info("Routing decision: BRIDGE", {
      callSid: CallSid,
      dialedNumber,
      agentId: mapping.agentId,
      label: mapping.label,
    });

    const twiml = buildBridgeTwiml(mapping, From);
    res.type("text/xml").send(twiml);
  } catch (error) {
    console.error("Error processing inbound call", {
      callSid: CallSid,
      dialedNumber,
      error: error instanceof Error ? error.message : error,
    });
    // Return reject TwiML rather than letting Twilio timeout
    res.type("text/xml").send(buildRejectTwiml());
  }
});

export default router;
