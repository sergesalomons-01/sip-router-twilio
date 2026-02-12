/**
 * Test call script.
 *
 * Originates a test call via the Twilio API that simulates the SIP flow.
 * Run with: npm run test-call
 *
 * Required env vars: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
 */

import twilio from "twilio";

const ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;

// The SIP URI to dial (should match a configured mapping)
const TO_SIP_URI = process.env.TEST_TO_SIP_URI; // e.g. "sip:+31201234567@clientname.sip.us1.twilio.com"
const FROM_NUMBER = process.env.TEST_FROM_NUMBER; // e.g. "+31612345678"
const WEBHOOK_BASE_URL = process.env.WEBHOOK_BASE_URL; // e.g. "https://sip-bridge-xxxxxxxx.a.run.app"

if (!ACCOUNT_SID || !AUTH_TOKEN || !TO_SIP_URI || !FROM_NUMBER || !WEBHOOK_BASE_URL) {
  console.error("Missing required environment variables:");
  console.error("  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,");
  console.error("  TEST_TO_SIP_URI, TEST_FROM_NUMBER, WEBHOOK_BASE_URL");
  process.exit(1);
}

const client = twilio(ACCOUNT_SID, AUTH_TOKEN);

async function testCall() {
  console.log("Initiating test call...");
  console.log(`  To:   ${TO_SIP_URI}`);
  console.log(`  From: ${FROM_NUMBER}`);
  console.log(`  URL:  ${WEBHOOK_BASE_URL}/voice/inbound`);

  const call = await client.calls.create({
    to: TO_SIP_URI,
    from: FROM_NUMBER,
    url: `${WEBHOOK_BASE_URL}/voice/inbound`,
  });

  console.log(`\nCall initiated!`);
  console.log(`  CallSid: ${call.sid}`);
  console.log(`  Status:  ${call.status}`);
  console.log(`\nMonitor at: https://www.twilio.com/console/calls/${call.sid}`);
}

testCall().catch((error) => {
  console.error("Test call failed:", error);
  process.exit(1);
});
