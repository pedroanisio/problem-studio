// SPECFORGE:GENERATED
// Source: non_functional
// Spec path: /non_functional
// Server entrypoint

import { buildApp } from "./buildApp.js";
import { log } from "./middleware/observability.js";

const app = await buildApp({ log });
const port = Number(process.env.PORT || 8080);
app.listen({ host: "0.0.0.0", port }).then(() => {
  log.info({ port }, "server listening");
});
