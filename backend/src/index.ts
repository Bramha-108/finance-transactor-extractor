import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { auth } from "./auth.js";
import { transactions } from "./routes/transactions.js";

const app = new Hono();

app.use(logger());
app.use(
  "*",
  cors({
    origin: (process.env.TRUSTED_ORIGINS ?? "http://localhost:3000").split(","),
    credentials: true,
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

// Better Auth owns everything under /api/auth/** :
//   POST /api/auth/sign-up/email   (register)
//   POST /api/auth/sign-in/email   (login -> sets session + returns token)
//   POST /api/auth/sign-out
//   GET  /api/auth/get-session
//   ...plus organization + jwt plugin routes
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.route("/api/transactions", transactions);

app.get("/health", (c) => c.json({ ok: true }));

app.get("/", (c) =>
  c.json({
    status: "ok",
    message: "Vessify Finance API is running",
    endpoints: {
      health: "/health",
      auth: "/api/auth/*",
      transactions: "/api/transactions",
    },
  }),
);

if (!process.env.VERCEL && process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 4000);
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`Vessify Finance API listening on http://localhost:${info.port}`);
  });
}

export default app;
