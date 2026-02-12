/**
 * Twilio SIP Domain setup script.
 *
 * Creates the SIP Domain, IP Access Control List, and associates them.
 * Run with: npm run setup-twilio
 *
 * Required env vars: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SIP_DOMAIN_NAME
 * Plus the Cloud Run service URL to use as the webhook.
 */

import twilio from "twilio";

// --- Configuration ---
const ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const DOMAIN_NAME = process.env.TWILIO_SIP_DOMAIN_NAME;
const WEBHOOK_BASE_URL = process.env.WEBHOOK_BASE_URL; // e.g. https://sip-bridge-xxxxxxxx.a.run.app

// IP addresses of the client's SIP provider (comma-separated)
const SIP_PROVIDER_IPS = process.env.SIP_PROVIDER_IPS; // e.g. "1.2.3.4,5.6.7.8"

if (!ACCOUNT_SID || !AUTH_TOKEN || !DOMAIN_NAME || !WEBHOOK_BASE_URL || !SIP_PROVIDER_IPS) {
  console.error("Missing required environment variables:");
  console.error("  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SIP_DOMAIN_NAME,");
  console.error("  WEBHOOK_BASE_URL, SIP_PROVIDER_IPS");
  process.exit(1);
}

const client = twilio(ACCOUNT_SID, AUTH_TOKEN);

async function setup() {
  console.log("Setting up Twilio SIP Domain...\n");

  // 1. Create an IP Access Control List
  console.log("1. Creating IP Access Control List...");
  const acl = await client.sip.ipAccessControlLists.create({
    friendlyName: `${DOMAIN_NAME} - SIP Provider IPs`,
  });
  console.log(`   ACL created: ${acl.sid}`);

  // 2. Add the provider's sending IPs
  console.log("2. Adding SIP provider IP addresses...");
  const ips = SIP_PROVIDER_IPS.split(",").map((ip) => ip.trim());
  for (let i = 0; i < ips.length; i++) {
    await client.sip
      .ipAccessControlLists(acl.sid)
      .ipAddresses.create({
        friendlyName: `Provider IP ${i + 1}`,
        ipAddress: ips[i],
      });
    console.log(`   Added IP: ${ips[i]}`);
  }

  // 3. Create the SIP Domain
  console.log("3. Creating SIP Domain...");
  const domain = await client.sip.domains.create({
    domainName: DOMAIN_NAME,
    voiceUrl: `${WEBHOOK_BASE_URL}/voice/inbound`,
    voiceMethod: "POST",
    voiceStatusCallbackUrl: `${WEBHOOK_BASE_URL}/voice/status`,
    voiceStatusCallbackMethod: "POST",
  });
  console.log(`   Domain created: ${domain.domainName}.sip.us1.twilio.com`);
  console.log(`   Domain SID: ${domain.sid}`);

  // 4. Associate the IP ACL with the domain
  console.log("4. Associating IP ACL with domain...");
  await client.sip
    .domains(domain.sid)
    .auth.calls.ipAccessControlListMappings.create({
      ipAccessControlListSid: acl.sid,
    });
  console.log("   ACL associated with domain.");

  console.log("\n--- Setup complete ---");
  console.log(`SIP Domain: ${domain.domainName}.sip.us1.twilio.com`);
  console.log(`Voice URL:  ${WEBHOOK_BASE_URL}/voice/inbound`);
  console.log(`Status URL: ${WEBHOOK_BASE_URL}/voice/status`);
  console.log(`IP ACL:     ${acl.sid} (${ips.length} IPs)`);
  console.log("\nNOTE: Do NOT add a credentialListMapping — IP-only auth is intended.");
}

setup().catch((error) => {
  console.error("Setup failed:", error);
  process.exit(1);
});
