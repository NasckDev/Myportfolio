import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitStatements } from "./migrate";

describe("splitStatements", () => {
  it("separa a migração do painel em comandos inteiros, sem comentários", () => {
    const statements = splitStatements(readFileSync(resolve(__dirname, "../db/migrations/001_analytics.sql"), "utf8"));
    expect(statements[0]).toBe("create schema if not exists analytics");
    expect(statements.filter((s) => s.startsWith("create table"))).toHaveLength(5);
    expect(statements.filter((s) => s.startsWith("create index"))).toHaveLength(7);
    for (const statement of statements) expect(statement.endsWith(";")).toBe(false);
  });

  it("ignora linhas de comentário e o fim sem quebra de linha", () => {
    expect(splitStatements("-- nota\ncreate table a (id int);\ncreate table b (id int)")).toEqual(["create table a (id int)", "create table b (id int)"]);
  });
});
