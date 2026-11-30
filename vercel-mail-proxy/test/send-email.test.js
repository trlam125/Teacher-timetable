import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import nodemailer from "nodemailer";
import handler from "../api/send-email.js";

const originalEnv = { ...process.env };
const originalCreateTransport = nodemailer.createTransport;
let sent;
let transportOptions;
let sendError;

nodemailer.createTransport = (options) => {
  transportOptions = options;
  return {
    async sendMail(message) {
      if (sendError) throw sendError;
      sent = message;
      return { messageId: "test-message-id" };
    },
  };
};

beforeEach(() => {
  process.env = {
    ...originalEnv,
    MAIL_API_SECRET: "test-secret",
    SMTP_HOST: "smtp.example.invalid",
    SMTP_PORT: "587",
    SMTP_SSL: "false",
    SMTP_STARTTLS: "true",
    SMTP_TIMEOUT_SECONDS: "30",
    SMTP_USER: "sender@example.invalid",
    SMTP_PASSWORD: "test-password",
    SMTP_FROM: "sender@example.invalid",
    EMAIL_FROM_NAME: "Smart TKB",
  };
  sent = undefined;
  sendError = undefined;
});

after(() => {
  process.env = originalEnv;
  nodemailer.createTransport = originalCreateTransport;
});

const payload = {
  to: "recipient@example.invalid",
  subject: "Mã xác nhận Smart TKB",
  text: "Mã của bạn: 123456",
  html: "<p>Mã của bạn: <strong>123456</strong></p>",
};

async function invoke(overrides = {}) {
  const request = {
    method: "POST",
    headers: { authorization: "Bearer test-secret" },
    body: { ...payload },
    ...overrides,
  };
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler(request, response);
  assert.equal(response.headers["Cache-Control"], "no-store");
  return response;
}

test("rejects methods other than POST", async () => {
  const response = await invoke({ method: "GET" });
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, "POST");
  assert.equal(sent, undefined);
});

test("rejects missing, incorrect and malformed authorization", async () => {
  for (const headers of [{}, { authorization: "Bearer wrong-secret" },
    { authorization: ["Bearer test-secret"] }]) {
    const response = await invoke({ headers });
    assert.equal(response.statusCode, 401);
  }
  assert.equal(sent, undefined);
});

test("fails closed when the API secret is missing", async () => {
  delete process.env.MAIL_API_SECRET;
  assert.equal((await invoke()).statusCode, 401);
  assert.equal(sent, undefined);
});

test("reports missing SMTP credentials", async () => {
  delete process.env.SMTP_PASSWORD;
  const response = await invoke();
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.ok, false);
  assert.equal(sent, undefined);
});

test("rejects invalid JSON", async () => {
  const response = await invoke({ body: "{broken" });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error, "Invalid JSON");
  assert.equal(sent, undefined);
});

test("rejects invalid recipients and oversized or missing content", async () => {
  for (const body of [null, [], { ...payload, to: "invalid" },
    { ...payload, subject: "" }, { ...payload, subject: "x".repeat(201) },
    { ...payload, text: "" }, { ...payload, text: "x".repeat(20001) },
    { ...payload, html: "x".repeat(100001) }]) {
    assert.equal((await invoke({ body })).statusCode, 400);
    assert.equal(sent, undefined);
  }
});

test("sends parsed JSON with Vietnamese text and HTML via STARTTLS", async () => {
  const response = await invoke();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { ok: true, messageId: "test-message-id" });
  assert.deepEqual(sent, { ...payload, from: "Smart TKB <sender@example.invalid>" });
  assert.equal(transportOptions.port, 587);
  assert.equal(transportOptions.secure, false);
  assert.equal(transportOptions.requireTLS, true);
});

test("accepts raw JSON strings and buffers with optional HTML omitted", async () => {
  const body = { ...payload };
  delete body.html;
  for (const raw of [JSON.stringify(body), Buffer.from(JSON.stringify(body))]) {
    assert.equal((await invoke({ body: raw })).statusCode, 200);
    assert.equal(sent.text, payload.text);
    assert.equal(Object.hasOwn(sent, "html"), false);
  }
});

test("supports SMTP over SSL on port 465", async () => {
  process.env.SMTP_PORT = "465";
  process.env.SMTP_SSL = "true";
  assert.equal((await invoke()).statusCode, 200);
  assert.equal(transportOptions.port, 465);
  assert.equal(transportOptions.secure, true);
  assert.equal(transportOptions.requireTLS, false);
});

test("returns 502 when SMTP fails without exposing credentials", async () => {
  sendError = new Error("simulated SMTP failure");
  const response = await invoke();
  assert.equal(response.statusCode, 502);
  assert.deepEqual(response.body, { ok: false, error: "SMTP send failed" });
  assert.equal(sent, undefined);
});
