import "dotenv/config";
import { z } from "zod";

const configSchema = z.object({
  // Twilio
  TWILIO_AUTH_TOKEN: z.string().min(1, "TWILIO_AUTH_TOKEN is required"),

  // ElevenLabs SIP credentials (default/fallback)
  ELEVENLABS_SIP_USERNAME: z.string().min(1, "ELEVENLABS_SIP_USERNAME is required"),
  ELEVENLABS_SIP_PASSWORD: z.string().min(1, "ELEVENLABS_SIP_PASSWORD is required"),
  ELEVENLABS_SIP_HOST: z.string().default("sip.rtc.elevenlabs.io"),
  ELEVENLABS_SIP_PORT: z.coerce.number().default(5060),
  ELEVENLABS_SIP_TRANSPORT: z.string().default("tcp"),

  // API authentication
  API_KEY: z.string().min(1, "API_KEY is required"),

  // GCP
  GCP_PROJECT_ID: z.string().min(1, "GCP_PROJECT_ID is required"),
  FIRESTORE_COLLECTION: z.string().default("phone-agent-mappings"),

  // App
  PORT: z.coerce.number().default(8080),
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const result = configSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    console.error(`❌ Invalid environment configuration:\n${errors}`);
    process.exit(1);
  }

  return result.data;
}

export const config = loadConfig();
