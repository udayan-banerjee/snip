import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rateLimit } from "express-rate-limit";
import { shortUrlRoutes } from "./routes/short-urls.js";

const webDir = fileURLToPath(new URL("../web/dist", import.meta.url));

const limiter = (limit) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { errors: ["Too many requests, please try again in a minute"] },
  });

export function createApp(pool, { allowCreate = true, rateLimit: limitRequests = true } = {}) {
  const app = express();
  app.set("trust proxy", 1); // Render sits behind one proxy; rate limits need the visitor's real IP
  app.use(express.json({ limit: "10kb" }));

  if (limitRequests) {
    app.post("/shorten", limiter(10));
    app.put("/shorten/:shortCode", limiter(20));
    app.delete("/shorten/:shortCode", limiter(20));
    app.get("/aliases/:alias", limiter(60)); // higher: the form checks names while people type
  }

  app.get("/health", async (req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use(shortUrlRoutes(pool, { allowCreate }));

  // Built React app: every non-API GET gets index.html so the browser router handles it.
  if (existsSync(webDir)) {
    app.use(express.static(webDir));
    app.use((req, res, next) => {
      const isApi = req.path.startsWith("/shorten") || req.path.startsWith("/aliases") || req.path === "/health";
      if (req.method === "GET" && !isApi) res.sendFile(path.join(webDir, "index.html"));
      else next();
    });
  }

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
