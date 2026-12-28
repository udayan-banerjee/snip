import express from "express";
import { shortUrlRoutes } from "./routes/short-urls.js";

export function createApp(pool) {
  const app = express();
  app.use(express.json({ limit: "10kb" }));
  app.use(shortUrlRoutes(pool));

  // Error middleware has four parameters; that's how Express recognizes it.
  app.use((err, req, res, next) => {
    // your logic: malformed JSON → 400; everything else → log and 500
    if (err.type === "entity.parse.failed") {
      return res.status(err.status).json({
        errors: ["Invalid JSON in request body"],
      });
    }
    if (err.type === "entity.too.large") {
      return res.status(err.status).json({
        errors: ["Request body is too large"],
      });
    }
    console.error(err);
    return res.status(500).json({
      errors: ["Internal server error"],
    });
  });
  return app;
}
