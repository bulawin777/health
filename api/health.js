const crypto = require("crypto");
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

function sameKey(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

function num(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const n = parseFloat(String(v).replace(",", "."));
  return isNaN(n) ? undefined : n;
}

function today() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const key = req.headers["x-key"] || (req.query && req.query.key);
  if (!process.env.HEALTH_KEY || !sameKey(key, process.env.HEALTH_KEY)) {
    return res.status(401).json({ error: "bad key" });
  }
  if (!URL_ || !TOKEN) return res.status(500).json({ error: "storage not connected" });
  try {
    if (req.method === "POST") {
      let b = req.body;
      if (typeof b === "string") {
        try { b = JSON.parse(b); } catch (e) { return res.status(400).json({ error: "bad json" }); }
      }
      b = b || {};
      const date = /^\d{4}-\d\d-\d\d$/.test(b.date || "") ? b.date : today();
      const k = "day:" + date;
      const old = await redis(["GET", k]);
      const rec = old ? JSON.parse(old) : {};
      ["hr", "rhr", "sleep", "steps"].forEach((f) => {
        const v = num(b[f]);
        if (v !== undefined) rec[f] = v;
      });
      if (typeof b.samples === "string" && b.samples.trim()) rec.samples = b.samples.slice(0, 60000);
      rec.updated = new Date().toISOString();
      await redis(["SET", k, JSON.stringify(rec)]);
      return res.status(200).json({ ok: true, date });
    }
    if (req.method === "GET") {
      const n = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 60);
      const dates = [];
      for (let i = 0; i < n; i++) {
        dates.push(new Date(Date.now() + 5 * 3600 * 1000 - i * 86400000).toISOString().slice(0, 10));
      }
      const vals = await redis(["MGET"].concat(dates.map((d) => "day:" + d)));
      const days = {};
      dates.forEach((d, i) => { if (vals[i]) days[d] = JSON.parse(vals[i]); });
      return res.status(200).json({ days });
    }
    return res.status(405).json({ error: "method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: "server error" });
  }
};
