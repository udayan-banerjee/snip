import { Router } from "express";
import { isValidShortCodeFormat } from "../domain/short-code.js";
import { validateUrlInput } from "../domain/validate-url.js";
import * as repo from "../db/short-urls.js";

const NOT_FOUND = { errors: ["Short URL not found"] };

export function shortUrlRoutes(pool) {
  const router = Router();

  router.post("/shorten", async (req, res) => {
    const check = validateUrlInput(req.body);
    if (!check.ok) {
      res.status(400).json({ errors: check.errors });
      return;
    }
    const record = await repo.createShortUrl(pool, check.url);
    res.status(201).json(record);
  });

  router.get("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isValidShortCodeFormat(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const record = await repo.findAndCountAccess(pool, shortCode);
    if (!record) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    res.json(record);
  });

  // PUT /shorten/:shortCode, DELETE /shorten/:shortCode, GET /shorten/:shortCode/stats: your turn

  router.put("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isValidShortCodeFormat(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const check = validateUrlInput(req.body);
    if (!check.ok) {
      res.status(400).json({ errors: check.errors });
      return;
    }
    const updated = await repo.updateUrl(pool, shortCode, check.url);
    if (!updated) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    res.status(200).json(updated);
  });

  router.delete("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isValidShortCodeFormat(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const result = await repo.deleteShortUrl(pool, shortCode);
    if (!result)
        return res.status(404).json(NOT_FOUND);
    res.status(204).end();
  })

  router.get("/shorten/:shortCode/stats", async (req, res) => {
    const { shortCode } = req.params;
    if (!isValidShortCodeFormat(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const stats = await repo.getStats(pool, shortCode);
    if (!stats)
        return res.status(404).json(NOT_FOUND);
    res.json(stats);
  });

  return router;
}
