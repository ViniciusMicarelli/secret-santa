import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { api } from "../src/shared/api/client.ts";

function browser(t, fetch) {
  class Button {
    disabled = false;
    isConnected = true;
  }
  const button = new Button();
  for (const [name, value] of Object.entries({ fetch, document: { activeElement: button }, HTMLButtonElement: Button })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  return button;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("identical consecutive POSTs share a promise and one fetch", async (t) => {
  const pending = deferred();
  const fetch = t.mock.fn(() => pending.promise);
  browser(t, fetch);
  const first = api("/client-test/dedupe", "POST", { value: 1 });
  const second = api("/client-test/dedupe", "POST", { value: 1 });
  assert.strictEqual(first, second);
  assert.equal(fetch.mock.callCount(), 1);
  pending.resolve(response({ saved: true }));
  assert.deepEqual(await first, { saved: true });
  await setImmediate();
});

test("repeated GETs make separate fetches", async (t) => {
  const fetch = t.mock.fn(async () => response({ value: 2 }));
  browser(t, fetch);
  const first = api("/client-test/get");
  const second = api("/client-test/get");
  assert.notStrictEqual(first, second);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(await Promise.all([first, second]), [{ value: 2 }, { value: 2 }]);
  await setImmediate();
});

for (const [label, body, status, message] of [
  ["server-error", { error: "Pedido inválido." }, 422, "Pedido inválido."],
  ["fallback", {}, 503, "Algo deu errado."],
]) {
  test(`non-ok response uses ${label} message and HTTP status`, async (t) => {
    browser(t, async () => response(body, status));
    await assert.rejects(api(`/client-test/${label}`, "POST", { label }), {
      name: "Error", message, status,
    });
    await setImmediate();
  });
}

test("failed POST is removed so an identical retry makes a new fetch", async (t) => {
  let attempts = 0;
  const fetch = t.mock.fn(async () => ++attempts === 1
    ? response({ error: "Tente novamente." }, 500)
    : response({ saved: true }));
  browser(t, fetch);
  const failed = api("/client-test/retry", "POST", { value: 5 });
  await assert.rejects(failed, { message: "Tente novamente.", status: 500 });
  const retry = api("/client-test/retry", "POST", { value: 5 });
  assert.notStrictEqual(retry, failed);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(await retry, { saved: true });
  await setImmediate();
});

for (const outcome of ["success", "http-error", "network-error"]) {
  test(`focused button is disabled during POST and restored after ${outcome}`, async (t) => {
    const pending = deferred();
    const button = browser(t, () => pending.promise);
    const request = api(`/client-test/button-${outcome}`, "POST", { outcome });
    assert.equal(button.disabled, true);
    if (outcome === "success") {
      pending.resolve(response({ saved: true }));
      await request;
    } else if (outcome === "http-error") {
      pending.resolve(response({ error: "Falha." }, 500));
      await assert.rejects(request, { message: "Falha.", status: 500 });
    } else {
      pending.reject(new Error("Offline"));
      await assert.rejects(request, { message: "Offline" });
    }
    // Cleanup runs in a chained finally after the returned request settles.
    await setImmediate();
    assert.equal(button.disabled, false);
  });
}
