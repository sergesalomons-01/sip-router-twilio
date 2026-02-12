import { Router, Request, Response } from "express";

const router = Router();

/**
 * POST /voice/status
 *
 * Receives call lifecycle events from Twilio.
 * Used for debugging and monitoring — logs all status transitions,
 * with extra detail on failures.
 */
router.post("/voice/status", (req: Request, res: Response): void => {
  const { CallSid, CallStatus, Duration, SipResponseCode, To, From } = req.body;

  const logData = {
    callSid: CallSid,
    status: CallStatus,
    duration: Duration,
    sipResponseCode: SipResponseCode,
    to: To,
    from: From,
    timestamp: new Date().toISOString(),
  };

  if (CallStatus === "failed") {
    // SipResponseCode helps diagnose why:
    //   401 = bad credentials
    //   404 = number not found at ElevenLabs
    //   503 = ElevenLabs service unavailable
    console.error("Call failed", logData);
  } else if (CallStatus === "busy" || CallStatus === "no-answer") {
    console.warn("Call not answered", logData);
  } else {
    console.info("Call status update", logData);
  }

  // Twilio expects 200 OK
  res.sendStatus(200);
});

export default router;
