import { app, config } from "./app.js";

app.listen(config.PORT, () => {
  console.info(`SIP Bridge listening on port ${config.PORT}`, {
    env: config.NODE_ENV,
    logLevel: config.LOG_LEVEL,
  });
});

export default app;
