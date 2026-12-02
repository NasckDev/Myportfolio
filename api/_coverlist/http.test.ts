import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchJson, MAX_UPSTREAM_BYTES, UpstreamError, type FetchLike } from "./http.js";

const DEEZER = "https://api.deezer.com/playlist/1";

function recorder(responses: Response[]) {
  const calls: { url: string; redirect?: string }[] = [];
  const fetcher: FetchLike = async (input, init) => {
    calls.push({ url: input, redirect: init?.redirect });
    const next = responses.shift();
    if (!next) throw new Error("sem resposta");
    return next;
  };
  return { calls, options: { fetch: fetcher, retryDelayMs: 0 } };
}

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof UpstreamError, String(error));
    return `${error.failure}: ${error.message}`;
  }
  return "ok";
}

test("coverlist: lê o JSON com redirect manual", async () => {
  const { calls, options } = recorder([Response.json({ id: 1 })]);
  assert.deepEqual(await fetchJson("deezer", DEEZER, options), { id: 1 });
  assert.equal(calls[0]!.redirect, "manual");
});

test("coverlist: corpo maior que o limite é recusado mesmo sem Content-Length", async () => {
  let sent = 0;
  const chunk = 256 * 1024;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1;
      if (sent > 40) return controller.close();
      controller.enqueue(new Uint8Array(chunk).fill(0x20));
    },
  });
  const { options } = recorder([new Response(body, { status: 200 })]);
  assert.match(await failure(fetchJson("deezer", DEEZER, options)), /^invalid: .*too large/);
  assert.ok(sent * chunk < MAX_UPSTREAM_BYTES + 3 * chunk, "para de ler perto do limite");
});

test("coverlist: segue redirecionamento só dentro da lista de hosts", async () => {
  const inside = recorder([new Response(null, { status: 301, headers: { location: "/playlist/2" } }), Response.json({ id: 2 })]);
  assert.deepEqual(await fetchJson("deezer", DEEZER, inside.options), { id: 2 });
  assert.equal(inside.calls[1]!.url, "https://api.deezer.com/playlist/2");

  for (const location of ["https://evil.example/", "http://api.deezer.com/playlist/1", "https://169.254.169.254/latest/meta-data", ""]) {
    const outside = recorder([new Response(null, { status: 302, headers: { location } }), Response.json({})]);
    assert.match(await failure(fetchJson("deezer", DEEZER, outside.options)), /redirect not allowed/, location);
    assert.equal(outside.calls.length, 1);
  }
});

test("coverlist: URL fora da lista nem é chamada", async () => {
  const { calls, options } = recorder([Response.json({})]);
  assert.match(await failure(fetchJson("deezer", "https://evil.example/x", options)), /host not allowed/);
  assert.equal(calls.length, 0);
});
