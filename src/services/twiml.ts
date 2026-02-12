import twilio from "twilio";
import { config } from "../config/index.js";
import type { PhoneAgentMapping } from "../types/index.js";

/**
 * Build TwiML that bridges the inbound call to ElevenLabs via SIP.
 * Uses per-number credentials if set, otherwise falls back to global defaults.
 */
export function buildBridgeTwiml(mapping: PhoneAgentMapping, callerNumber: string): string {
  const response = new twilio.twiml.VoiceResponse();

  const sipUser = mapping.sipUsername || config.ELEVENLABS_SIP_USERNAME;
  const sipPass = mapping.sipPassword || config.ELEVENLABS_SIP_PASSWORD;
  const sipIdentifier = mapping.sipIdentifier || mapping.phoneNumber;

  const dial = response.dial({
    callerId: callerNumber,
    timeout: 30,
    answerOnBridge: true, // Don't answer until ElevenLabs picks up
  });

  dial.sip(
    {
      username: sipUser,
      password: sipPass,
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      statusCallback: "/voice/status",
    },
    `sip:${sipIdentifier}@${config.ELEVENLABS_SIP_HOST}:${config.ELEVENLABS_SIP_PORT};transport=${config.ELEVENLABS_SIP_TRANSPORT}`
  );

  return response.toString();
}

/**
 * Build TwiML that rejects the call with a message.
 */
export function buildRejectTwiml(): string {
  const response = new twilio.twiml.VoiceResponse();
  response.say("This number is not configured. Goodbye.");
  response.hangup();
  return response.toString();
}
