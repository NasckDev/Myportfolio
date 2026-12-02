import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchJson, MAX_ORIGIN_BYTES, OriginError, type FetchLike } from "./fetch-json.js";

const ORIGIN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams";

function streamOf(chunks: number, chunkSize: number): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      if (sent >= chunks) return controller.close();
      sent += 1;
      controller.enqueue(new Uint8Array(chunkSize).fill(0x20));
    },
  });
}

function recorder(responses: Response[]) {
  const calls: { url: string; redirect?: string }[] = [];
  const fetcher: FetchLike = async (input, init) => {
    calls.push({ url: input, redirect: init?.redirect });
    const next = responses.shift();
    if (!next) throw new Error("sem resposta");
    return next;
  };
  return { calls, fetcher };
}

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof OriginError, String(error));
    return error.reason;
  }
  return "ok";
}

test("lê o JSON sem seguir redirecionamento sozinho", async () => {
  const { calls, fetcher } = recorder([Response.json({ ok: true })]);
  assert.deepEqual(await fetchJson(fetcher, ORIGIN), { ok: true });
  assert.equal(calls[0]!.redirect, "manual");
});

test("corpo maior que o limite é recusado mesmo sem Content-Length", async () => {
  const chunk = 512 * 1024;
  const chunks = MAX_ORIGIN_BYTES / chunk + 2;
  let pulled = 0;
  const body = streamOf(chunks, chunk).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(value, controller) {
        pulled += 1;
        controller.enqueue(value);
      },
    }),
  );
  const { fetcher } = recorder([new Response(body, { status: 200 })]);
  assert.equal(await reason(fetchJson(fetcher, ORIGIN)), "payload");
  assert.ok(pulled <= chunks - 1, "para de ler assim que passa do limite");
});

test("Content-Length acima do limite é recusado antes de ler", async () => {
  const { fetcher } = recorder([new Response("{}", { status: 200, headers: { "content-length": String(MAX_ORIGIN_BYTES + 1) } })]);
  assert.equal(await reason(fetchJson(fetcher, ORIGIN)), "payload");
});

test("segue redirecionamento só para host da lista", async () => {
  const inside = recorder([
    new Response(null, { status: 302, headers: { location: "https://sports.core.api.espn.com/v2/x" } }),
    Response.json({ fim: 1 }),
  ]);
  assert.deepEqual(await fetchJson(inside.fetcher, ORIGIN), { fim: 1 });
  assert.equal(inside.calls[1]!.url, "https://sports.core.api.espn.com/v2/x");

  for (const location of ["https://evil.example/x", "http://site.api.espn.com/x", "file:///etc/passwd", ""]) {
    const outside = recorder([new Response(null, { status: 301, headers: { location } }), Response.json({ nunca: true })]);
    assert.equal(await reason(fetchJson(outside.fetcher, ORIGIN)), "host", location);
    assert.equal(outside.calls.length, 1, `não chama ${location}`);
  }
});

test("para depois de alguns redirecionamentos", async () => {
  const loop = () => new Response(null, { status: 302, headers: { location: ORIGIN } });
  const { calls, fetcher } = recorder([loop(), loop(), loop(), loop(), loop(), loop()]);
  assert.equal(await reason(fetchJson(fetcher, ORIGIN)), "host");
  assert.equal(calls.length, 4);
});

test("URL fora da lista nem é chamada", async () => {
  const { calls, fetcher } = recorder([Response.json({})]);
  assert.equal(await reason(fetchJson(fetcher, "https://evil.example/apis")), "host");
  assert.equal(calls.length, 0);
});
