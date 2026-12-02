import { noStore, type RequestLike, type ResponseLike } from "./_redis.js";

export type NotFoundBody = { error: "not_found" };

/** Destino do último rewrite do vercel.json: rota de /api sem Function responde JSON, não a página da Vercel. */
export default function notFound(_request: RequestLike, response: ResponseLike<NotFoundBody>) {
  noStore(response);
  response.status(404).json({ error: "not_found" });
}
