/**
 * Runs before each test file. Sets env vars required for config validation
 * so that importing from src/config doesn't fail.
 */
Object.assign(process.env, {
  TWILIO_AUTH_TOKEN: "test-twilio-auth-token",
  ELEVENLABS_SIP_USERNAME: "test-elevenlabs-user",
  ELEVENLABS_SIP_PASSWORD: "test-elevenlabs-pass",
  API_KEY: "test-api-key",
  GCP_PROJECT_ID: "test-project-id",
  NODE_ENV: "test",
});
