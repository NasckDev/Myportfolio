/** Só o que os testes usam do jsdom (o pacote não traz tipos e @types/jsdom não está instalado). */
declare module "jsdom" {
  export interface JSDOMOptions {
    url?: string;
    referrer?: string;
    runScripts?: "dangerously" | "outside-only";
    pretendToBeVisual?: boolean;
  }
  export class JSDOM {
    constructor(html?: string, options?: JSDOMOptions);
    window: Window & typeof globalThis & { eval(code: string): unknown; close(): void };
  }
}
