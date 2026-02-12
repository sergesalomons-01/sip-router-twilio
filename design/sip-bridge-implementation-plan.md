# SIP Bridge: Twilio SIP Domain → ElevenLabs Conversational AI

## Overview

Build a webhook service that sits between a Twilio SIP Domain and ElevenLabs Conversational AI. The client's SIP provider forwards inbound calls to Twilio, Twilio hits our webhook, and we return TwiML that bridges the call to the correct ElevenLabs agent with SIP digest authentication.

### Call flow

```
Caller → Client's SIP Provider → Twilio SIP Domain (IP ACL) → Webhook → TwiML → ElevenLabs sip.rtc.elevenlabs.io (digest auth, TCP)
```

## Tech stack

- **Runtime:** Node.js (TypeScript)
- **Framework:** Express
- **Deployment:** Google Cloud Run
- **Database:** Firestore (for phone-to-agent mapping)
- **Infrastructure as code:** gcloud CLI scripts

### Dependencies

```json
{
  "dependencies": {
    "express": "^4.18",
    "twilio": "^5.0",
    "@google-cloud/firestore": "^7.0",
    "zod": "^3.22"
  },
  "devDependencies": {
    "typescript": "^5.3",
    "@types/express": "^4.17",
    "@types/node": "^20"
  }
}
```

## Project structure

```
sip-bridge/
├── src/
│   ├── index.ts                 # Express app entry point
│   ├── middleware/
│   │   ├── twilioAuth.ts        # Twilio signature validation
│   │   └── apiKeyAuth.ts        # API key auth for management endpoints
│   ├── routes/
│   │   ├── inbound.ts           # POST /voice/inbound - main webhook
│   │   ├── status.ts            # POST /voice/status - call status callback
│   │   └── mappings.ts          # CRUD /api/mappings - phone-to-agent management
│   ├── services/
│   │   ├── routing.ts           # Phone number → agent lookup (with cache)
│   │   ├── mappings.ts          # Firestore CRUD operations
│   │   └── twiml.ts             # TwiML response builder
│   ├── validation/
│   │   └── mappings.ts          # Request validation schemas (zod)
│   ├── config/
│   │   └── index.ts             # Environment config with validation
│   └── types/
│       └── index.ts             # Type definitions
├── scripts/
│   ├── setup-twilio.ts          # Create SIP Domain, IP ACL via Twilio API
│   └── test-call.ts             # Send a test SIP INVITE
├── Dockerfile
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

## Implementation details

### 1. Environment configuration (`src/config/index.ts`)

Required environment variables:

```
# Twilio (for setup scripts only, not needed at runtime)
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_SIP_DOMAIN_NAME=clientname    # becomes clientname.sip.us1.twilio.com

# ElevenLabs SIP credentials (default/fallback credentials)
ELEVENLABS_SIP_USERNAME=configured-in-elevenlabs
ELEVENLABS_SIP_PASSWORD=configured-in-elevenlabs
ELEVENLABS_SIP_HOST=sip.rtc.elevenlabs.io
ELEVENLABS_SIP_PORT=5060
ELEVENLABS_SIP_TRANSPORT=tcp

# API authentication for management endpoints
API_KEY=a-strong-random-key-for-crud-endpoints

# GCP
GCP_PROJECT_ID=your-project-id
FIRESTORE_COLLECTION=phone-agent-mappings

# App
PORT=8080
NODE_ENV=production
LOG_LEVEL=info
```

Validate all required vars at startup. Fail fast if any are missing.

### 2. Phone-to-agent routing (`src/services/routing.ts`)

Firestore collection `phone-agent-mappings` with documents structured as:

```typescript
interface PhoneAgentMapping {
  phoneNumber: string;      // E.164 format: "+31201234567"
  agentId: string;          // ElevenLabs agent ID (for logging/reference)
  sipIdentifier: string;    // What to put in the SIP URI (usually same as phoneNumber)
  enabled: boolean;         // Kill switch per number
  label?: string;           // Human-readable name, e.g. "Sales NL"
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

The routing service:
- Accepts the dialed number from the Twilio webhook (`To` parameter)
- Strips the SIP URI format: `sip:+31201234567@domain.sip.twilio.com` → `+31201234567`
- Looks up the phone number in Firestore
- Returns the mapping or null if not found
- **Cache mappings in memory with a 60-second TTL** to avoid Firestore reads on every call. Use a simple Map with expiry — no need for Redis. The dataset is small (tens of numbers, not thousands).

### 3. TwiML builder (`src/services/twiml.ts`)

Build the TwiML response that bridges to ElevenLabs. Uses per-number credentials if set on the mapping, otherwise falls back to global defaults:

```typescript
import twilio from 'twilio';

function buildBridgeTwiml(mapping: PhoneAgentMapping, callerNumber: string): string {
  const response = new twilio.twiml.VoiceResponse();
  
  const sipUser = mapping.sipUsername || config.ELEVENLABS_SIP_USERNAME;
  const sipPass = mapping.sipPassword || config.ELEVENLABS_SIP_PASSWORD;
  const sipIdentifier = mapping.sipIdentifier || mapping.phoneNumber;

  const dial = response.dial({
    callerId: callerNumber,
    timeout: 30,
    answerOnBridge: true,  // Don't answer until ElevenLabs picks up
  });

  dial.sip(
    {
      username: sipUser,
      password: sipPass,
      statusCallbackEvent: 'initiated ringing answered completed',
      statusCallback: '/voice/status',
    },
    `sip:${sipIdentifier}@${config.ELEVENLABS_SIP_HOST}:${config.ELEVENLABS_SIP_PORT};transport=${config.ELEVENLABS_SIP_TRANSPORT}`
  );

  return response.toString();
}

function buildRejectTwiml(reason: string): string {
  const response = new twilio.twiml.VoiceResponse();
  response.say('This number is not configured. Goodbye.');
  response.hangup();
  return response.toString();
}
```

### 4. Inbound webhook (`src/routes/inbound.ts`)

`POST /voice/inbound` — This is the Voice URL configured on the Twilio SIP Domain.

Twilio sends these relevant parameters for SIP-originated calls:
- `To`: The dialed SIP URI, e.g. `sip:+31201234567@clientname.sip.us1.twilio.com`
- `From`: Caller's number or SIP URI
- `CallSid`: Twilio's unique call identifier
- `SipCallId`: Original SIP Call-ID header
- `SipSourceIp`: IP of the sending SIP server
- `SipHeader_X-*`: Any custom X-headers from the original INVITE

Handler logic:
1. Extract the dialed number from `To`
2. Look up the phone-to-agent mapping
3. If found and enabled → return bridge TwiML
4. If not found or disabled → return reject TwiML
5. Log: CallSid, dialed number, caller, routing decision, timestamp

**Important:** Respond with `Content-Type: text/xml`. Twilio expects a TwiML response. If the webhook fails or times out (default 15 seconds), Twilio will return a 502-style error to the caller.

### 5. Status callback (`src/routes/status.ts`)

`POST /voice/status` — Receives call lifecycle events.

Log these for debugging and monitoring:
- `CallStatus`: initiated, ringing, answered, completed, busy, no-answer, canceled, failed
- `CallSid`, `Duration`, `SipResponseCode`

On `failed` status: log the `SipResponseCode` — this tells you if ElevenLabs rejected the call (401 = bad credentials, 404 = number not found, 503 = service unavailable).

### 6. API key authentication middleware (`src/middleware/apiKeyAuth.ts`)

Simple API key auth for the management endpoints. The key is passed via the `X-API-Key` header.

```typescript
function apiKeyAuthMiddleware(req, res, next) {
  const apiKey = req.headers['x-api-key'] as string;
  if (!apiKey || apiKey !== config.API_KEY) {
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }
  next();
}
```

Apply this to all `/api/*` routes. This is adequate for an internal service. If this endpoint will be exposed to external clients or a UI, consider upgrading to OAuth2/JWT later.

### 7. Request validation (`src/validation/mappings.ts`)

Use zod for request body validation:

```typescript
import { z } from 'zod';

const e164Regex = /^\+[1-9]\d{1,14}$/;

export const createMappingSchema = z.object({
  phoneNumber: z.string().regex(e164Regex, 'Must be E.164 format, e.g. +31201234567'),
  agentId: z.string().min(1, 'Agent ID is required'),
  sipIdentifier: z.string().optional(),  // Defaults to phoneNumber if not set
  sipUsername: z.string().optional(),     // Per-number credential override
  sipPassword: z.string().optional(),     // Per-number credential override
  enabled: z.boolean().default(true),
  label: z.string().optional(),
});

export const updateMappingSchema = createMappingSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
);
```

### 8. Mappings CRUD service (`src/services/mappings.ts`)

Firestore operations for managing phone-to-agent mappings. Use the phoneNumber (E.164) as the Firestore document ID — it's naturally unique and makes lookups fast.

```typescript
interface PhoneAgentMapping {
  phoneNumber: string;      // E.164 format: "+31201234567" — also the document ID
  agentId: string;          // ElevenLabs agent ID
  sipIdentifier: string;    // What goes in the SIP URI (defaults to phoneNumber)
  sipUsername?: string;      // Per-number credential override
  sipPassword?: string;      // Per-number credential override (encrypted at rest via KMS)
  enabled: boolean;
  label?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

Service methods:

- `create(data)` — Creates a new mapping. Fails with 409 if phoneNumber already exists.
- `getById(phoneNumber)` — Returns single mapping or null.
- `list(options)` — Returns all mappings, with optional filters on `enabled` and pagination via `limit`/`startAfter` cursor.
- `update(phoneNumber, data)` — Partial update. Fails with 404 if not found. Sets `updatedAt`.
- `delete(phoneNumber)` — Deletes mapping. Fails with 404 if not found.

**On any write operation (create/update/delete), invalidate the in-memory routing cache** so the next inbound call picks up the change immediately instead of waiting up to 60 seconds.

### 9. Mappings CRUD routes (`src/routes/mappings.ts`)

All routes prefixed with `/api/mappings`, protected by API key middleware.

**`POST /api/mappings`** — Create a new mapping

Request body:
```json
{
  "phoneNumber": "+31201234567",
  "agentId": "agent_abc123",
  "label": "Sales NL",
  "enabled": true,
  "sipUsername": "optional-per-number-user",
  "sipPassword": "optional-per-number-pass"
}
```

Response `201`:
```json
{
  "phoneNumber": "+31201234567",
  "agentId": "agent_abc123",
  "sipIdentifier": "+31201234567",
  "label": "Sales NL",
  "enabled": true,
  "createdAt": "2026-02-11T14:30:00Z",
  "updatedAt": "2026-02-11T14:30:00Z"
}
```

Response `409` if phone number already exists.

Note: `sipPassword` is never returned in any response. `sipUsername` is returned to confirm it's set, but the password is write-only.

**`GET /api/mappings`** — List all mappings

Query parameters:
- `enabled` (optional): `true` or `false` to filter
- `limit` (optional): max results, default 50, max 200
- `startAfter` (optional): phoneNumber cursor for pagination

Response `200`:
```json
{
  "mappings": [
    {
      "phoneNumber": "+31201234567",
      "agentId": "agent_abc123",
      "sipIdentifier": "+31201234567",
      "sipUsername": "optional-per-number-user",
      "label": "Sales NL",
      "enabled": true,
      "createdAt": "2026-02-11T14:30:00Z",
      "updatedAt": "2026-02-11T14:30:00Z"
    }
  ],
  "nextCursor": "+31207654321"
}
```

`nextCursor` is null if no more results.

**`GET /api/mappings/:phoneNumber`** — Get single mapping

URL parameter: phoneNumber must be URL-encoded since it contains `+`, e.g. `/api/mappings/%2B31201234567`

Response `200`: Single mapping object.
Response `404` if not found.

**`PATCH /api/mappings/:phoneNumber`** — Update mapping

Request body (partial — only include fields to change):
```json
{
  "agentId": "agent_new456",
  "enabled": false
}
```

Response `200`: Updated mapping object.
Response `404` if not found.

To clear per-number credentials (fall back to global), send:
```json
{
  "sipUsername": null,
  "sipPassword": null
}
```

**`DELETE /api/mappings/:phoneNumber`** — Delete mapping

Response `204` (no content).
Response `404` if not found.

### 10. Routing service cache invalidation (`src/services/routing.ts`)

The routing service from section 2 needs a `clearCache()` method that the mappings service calls on every write operation:

```typescript
class RoutingService {
  private cache = new Map<string, { mapping: PhoneAgentMapping; expiresAt: number }>();

  async lookup(phoneNumber: string): Promise<PhoneAgentMapping | null> {
    const cached = this.cache.get(phoneNumber);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.mapping;
    }
    const mapping = await this.fetchFromFirestore(phoneNumber);
    if (mapping) {
      this.cache.set(phoneNumber, { mapping, expiresAt: Date.now() + 60_000 });
    }
    return mapping;
  }

  clearCache(phoneNumber?: string) {
    if (phoneNumber) {
      this.cache.delete(phoneNumber);
    } else {
      this.cache.clear();
    }
  }
}
```

Export as a singleton so both the routing and mappings service share the same instance.

### 11. Twilio SIP Domain setup script (`scripts/setup-twilio.ts`)
Use the Twilio Node.js SDK to automate setup:

```typescript
// 1. Create an IP Access Control List
const acl = await client.sip.ipAccessControlLists.create({
  friendlyName: 'Client SIP Provider IPs'
});

// 2. Add the provider's sending IPs (get these from the client)
await client.sip.ipAccessControlLists(acl.sid)
  .ipAddresses.create({
    friendlyName: 'Provider IP 1',
    ipAddress: 'x.x.x.x',  // Exact IP, no CIDR
  });

// 3. Create the SIP Domain
const domain = await client.sip.domains.create({
  domainName: 'clientname',  // becomes clientname.sip.us1.twilio.com
  voiceUrl: 'https://sip-bridge-xxxxxxxx.a.run.app/voice/inbound',
  voiceMethod: 'POST',
  voiceStatusCallbackUrl: 'https://sip-bridge-xxxxxxxx.a.run.app/voice/status',
  voiceStatusCallbackMethod: 'POST',
});

// 4. Associate the IP ACL with the domain
await client.sip.domains(domain.sid)
  .auth.calls.ipAccessControlListMappings.create({
    ipAccessControlListSid: acl.sid,
  });

// NOTE: Do NOT add a credentialListMapping — we want IP-only auth
```

### 12. ElevenLabs configuration (manual steps)

This must be done in the ElevenLabs dashboard or via their API. Document as README steps:

1. Go to ElevenLabs dashboard → Phone Numbers → SIP Trunking
2. For each phone number:
   - Click "Import Phone Number"
   - Enter the phone number in E.164 format (e.g., `+31201234567`)
   - Set SIP authentication to "Digest Authentication"
   - Enter a username and password — **these become ELEVENLABS_SIP_USERNAME and ELEVENLABS_SIP_PASSWORD**
   - Assign the agent that should handle calls to this number
3. Note: If all numbers share the same credentials, the global `ELEVENLABS_SIP_USERNAME`/`ELEVENLABS_SIP_PASSWORD` env vars are used. For per-number credentials, set `sipUsername` and `sipPassword` via the CRUD API when creating the mapping.

**Critical detail:** The phone number string imported into ElevenLabs must **exactly match** the `sipIdentifier` used in the SIP URI. Including the `+` prefix. If ElevenLabs has `+31201234567` but you send `sip:31201234567@...`, the call will fail.

### 13. Deployment (Cloud Run)

Dockerfile:

```dockerfile
FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist/ ./dist/
EXPOSE 8080
CMD ["node", "dist/index.js"]
```

Deploy command:

```bash
gcloud run deploy sip-bridge \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 1 \
  --max-instances 5 \
  --set-env-vars "NODE_ENV=production,LOG_LEVEL=info" \
  --set-secrets "ELEVENLABS_SIP_USERNAME=elevenlabs-sip-username:latest,ELEVENLABS_SIP_PASSWORD=elevenlabs-sip-password:latest,API_KEY=sip-bridge-api-key:latest"
```

**`--min-instances 1` is important.** Cold starts on Cloud Run can take 2-5 seconds. Twilio's webhook timeout is 15 seconds, so a cold start won't kill the call, but it adds unnecessary delay to a latency-sensitive voice pipeline. Keep one instance warm.

**`--allow-unauthenticated` is required.** Twilio needs to reach this endpoint without GCP IAM auth. The voice routes are protected by Twilio signature validation and the API routes by API key — so no unauthenticated access is actually possible despite the Cloud Run setting.

### 14. Twilio signature validation middleware (`src/middleware/twilioAuth.ts`)

Validate that incoming requests are actually from Twilio:

```typescript
import { validateRequest } from 'twilio';

function twilioAuthMiddleware(req, res, next) {
  const signature = req.headers['x-twilio-signature'] as string;
  const url = `https://${req.hostname}${req.originalUrl}`;
  const isValid = validateRequest(
    config.TWILIO_AUTH_TOKEN,
    signature,
    url,
    req.body
  );
  if (!isValid) {
    return res.status(403).send('Invalid signature');
  }
  next();
}
```

Apply this to `/voice/inbound` and `/voice/status` routes.

## Testing

### Local development

1. Use ngrok to expose local server: `ngrok http 8080`
2. Update the Twilio SIP Domain's Voice URL to the ngrok URL
3. Have the SIP provider send a test call (or use a SIP client like Olek/Olek to send a SIP INVITE directly to the Twilio SIP Domain)

### Test call script (`scripts/test-call.ts`)

Use the Twilio API to originate a test call that simulates the SIP flow:

```typescript
const call = await client.calls.create({
  to: 'sip:+31201234567@clientname.sip.us1.twilio.com',
  from: '+31612345678',
  url: 'https://sip-bridge-xxxxxxxx.a.run.app/voice/inbound',
});
```

### Validation checklist

- [ ] Webhook responds with valid TwiML for a configured number
- [ ] Webhook returns reject TwiML for an unconfigured number
- [ ] Twilio signature validation rejects unsigned requests
- [ ] API key auth rejects requests without valid key
- [ ] CRUD: Create mapping, verify it appears in list
- [ ] CRUD: Update mapping (e.g. disable), verify inbound call is now rejected
- [ ] CRUD: Delete mapping, verify inbound call is now rejected
- [ ] CRUD: Create with duplicate phoneNumber returns 409
- [ ] CRUD: Phone number validation rejects non-E.164 formats
- [ ] Cache invalidation: Create a mapping, call immediately (no 60s wait)
- [ ] ElevenLabs receives the call and the correct agent picks up
- [ ] Status callbacks are logged with SIP response codes
- [ ] Call quality is acceptable (no audio issues, acceptable latency)
- [ ] Per-number credentials work when set (overrides global default)

## Monitoring

Minimum viable monitoring:
- **Cloud Run metrics:** Request count, latency p50/p95/p99, error rate (built-in)
- **Structured logging:** Log every routing decision with CallSid, dialed number, outcome
- **Alert on:** 5xx error rate > 1% over 5 minutes, or p99 latency > 5 seconds
- **Twilio debugger:** Check https://www.twilio.com/console/debugger for SIP-level errors

## Cost estimate

- **Twilio SIP:** ~$0.004/min for SIP-to-SIP (inbound to domain + outbound via Dial). Check current pricing.
- **Cloud Run:** Minimal — one warm instance at ~$15/month, request-based scaling beyond that
- **Firestore:** Negligible — a few hundred reads per day at most
- **ElevenLabs:** Their per-minute pricing applies on top (depends on plan)
