import { Router } from "express";
import { isPossibleShortCode } from "../domain/short-code.js";
import { validateUrlInput } from "../domain/validate-url.js";
import * as repo from "../db/short-urls.js";
import { validateCreateInput } from "../domain/validate-create.js";
import { validateAlias } from "../domain/alias.js";

const NOT_FOUND = { errors: ["Short URL not found"] };

export function shortUrlRoutes(pool, { allowCreate = true } = {}) {
  const router = Router();

  router.post("/shorten", async (req, res) => {
    if (!allowCreate) {
      res.status(503).json({ errors: ["Creating new links is temporarily disabled"] });
      return;
    }
    const check = validateCreateInput(req.body);
    if (!check.ok) {
      res.status(400).json({ errors: check.errors });
      return;
    }
    try {
      const record = await repo.createShortUrl(pool, check.url, check.alias);
      res.status(201).json(record);
    } catch (err) {
      if (err instanceof repo.AliasTakenError) {
        res.status(409).json({ errors: ["That name is already taken"] });
        return;
      }
      throw err; // anything else: let the error handler deal with it
    }
  });

  router.get("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isPossibleShortCode(shortCode)) {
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

  router.put("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isPossibleShortCode(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    if (req.body?.alias !== undefined)
      return res
        .status(400)
        .json({ errors: ["alias can't be changed after a link is created"] });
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
    res.json(updated);
  });

  router.delete("/shorten/:shortCode", async (req, res) => {
    const { shortCode } = req.params;
    if (!isPossibleShortCode(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const result = await repo.deleteShortUrl(pool, shortCode);
    if (!result) return res.status(404).json(NOT_FOUND);
    res.status(204).end();
  });

  router.get("/shorten/:shortCode/stats", async (req, res) => {
    const { shortCode } = req.params;
    if (!isPossibleShortCode(shortCode)) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    const stats = await repo.getStats(pool, shortCode);
    if (!stats) return res.status(404).json(NOT_FOUND);
    res.json(stats);
  });

  router.get("/aliases/:alias", async (req, res) => {
    const check = validateAlias(req.params.alias);
    if (!check.ok) {
      res.status(400).json({ errors: check.errors });
      return;
    }
    const taken = await repo.isShortCodeTaken(pool, check.alias);
    res.json({ alias: check.alias, available: !taken });
  });
  return router;
}
