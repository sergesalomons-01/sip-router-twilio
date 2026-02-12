# SIP Bridge: Twilio SIP Domain → ElevenLabs Conversational AI

A webhook service that bridges inbound SIP calls from a Twilio SIP Domain to ElevenLabs Conversational AI agents. The client's SIP provider forwards calls to Twilio, Twilio hits this webhook, and the service returns TwiML that routes the call to the correct ElevenLabs agent via SIP with digest authentication.

## Call Flow

```
Caller → SIP Provider → Twilio SIP Domain (IP ACL) → This Service → TwiML → ElevenLabs sip.rtc.elevenlabs.io (digest auth, TCP)
```

## Tech Stack

- **Runtime:** Node.js 20+ (TypeScript)
- **Framework:** Express
- **Deployment:** Google Cloud Run
- **Database:** Firestore (phone-to-agent mapping)

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your actual values
```

See `.env.example` for all required environment variables.

### 3. Configure ElevenLabs (manual)

This must be done in the ElevenLabs dashboard:

1. Go to **Phone Numbers → SIP Trunking**
2. For each phone number:
   - Click **Import Phone Number**
   - Enter the phone number in E.164 format (e.g., `+31201234567`)
   - Set SIP authentication to **Digest Authentication**
   - Enter a username and password — these become `ELEVENLABS_SIP_USERNAME` and `ELEVENLABS_SIP_PASSWORD`
   - Assign the agent that should handle calls to this number

**Critical:** The phone number string in ElevenLabs must **exactly match** the `sipIdentifier` used in the SIP URI, including the `+` prefix.

### 4. Set up Twilio SIP Domain

```bash
# Set additional env vars for the script:
export SIP_PROVIDER_IPS="1.2.3.4,5.6.7.8"  # Client's SIP provider IPs
export WEBHOOK_BASE_URL="https://sip-bridge-xxxxxxxx.a.run.app"

npm run setup-twilio
```

### 5. Build and run

```bash
npm run build
npm start
```

## Deployment (Cloud Run)

```bash
gcloud run deploy sip-bridge \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 1 \
  --max-instances 5 \
  --set-env-vars "NODE_ENV=production,LOG_LEVEL=info" \
  --set-secrets "TWILIO_AUTH_TOKEN=twilio-auth-token:latest,ELEVENLABS_SIP_USERNAME=elevenlabs-sip-username:latest,ELEVENLABS_SIP_PASSWORD=elevenlabs-sip-password:latest,API_KEY=sip-bridge-api-key:latest"
```

**Notes:**
- `--min-instances 1` keeps one instance warm to avoid cold-start latency on voice calls.
- `--allow-unauthenticated` is required for Twilio to reach the webhook. Routes are protected by Twilio signature validation and API key auth.

## API Reference

All management endpoints require the `X-API-Key` header.

### Create mapping

```bash
curl -X POST https://your-service/api/mappings \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key" \
  -d '{
    "phoneNumber": "+31201234567",
    "agentId": "agent_abc123",
    "label": "Sales NL",
    "enabled": true
  }'
```

### List mappings

```bash
curl https://your-service/api/mappings \
  -H "X-API-Key: your-api-key"

# With filters
curl "https://your-service/api/mappings?enabled=true&limit=10" \
  -H "X-API-Key: your-api-key"
```

### Get single mapping

```bash
curl https://your-service/api/mappings/%2B31201234567 \
  -H "X-API-Key: your-api-key"
```

### Update mapping

```bash
curl -X PATCH https://your-service/api/mappings/%2B31201234567 \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key" \
  -d '{"enabled": false}'
```

### Delete mapping

```bash
curl -X DELETE https://your-service/api/mappings/%2B31201234567 \
  -H "X-API-Key: your-api-key"
```

### Per-number SIP credentials

To override the global ElevenLabs credentials for a specific number:

```bash
curl -X POST https://your-service/api/mappings \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key" \
  -d '{
    "phoneNumber": "+31201234567",
    "agentId": "agent_abc123",
    "sipUsername": "custom-user",
    "sipPassword": "custom-pass"
  }'
```

To clear per-number credentials (revert to global defaults):

```bash
curl -X PATCH https://your-service/api/mappings/%2B31201234567 \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key" \
  -d '{"sipUsername": null, "sipPassword": null}'
```

## Local Development

1. Start the service:
   ```bash
   npm run dev
   ```

2. Expose via ngrok:
   ```bash
   ngrok http 8080
   ```

3. Update the Twilio SIP Domain's Voice URL to the ngrok URL.

4. Send a test call:
   ```bash
   export TEST_TO_SIP_URI="sip:+31201234567@clientname.sip.us1.twilio.com"
   export TEST_FROM_NUMBER="+31612345678"
   export WEBHOOK_BASE_URL="https://xxxx.ngrok.io"
   npm run test-call
   ```

## Health Check

```bash
curl https://your-service/health
# {"status":"ok","timestamp":"2026-02-11T14:30:00.000Z"}
```

## Monitoring

- **Cloud Run metrics:** Request count, latency p50/p95/p99, error rate (built-in)
- **Structured logging:** Every routing decision is logged with CallSid, dialed number, and outcome
- **Twilio debugger:** https://www.twilio.com/console/debugger for SIP-level errors
