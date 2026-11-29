import { describe, expect, it } from "vitest";
import { contentionKind, contentionResponse } from "../../src/lib/db-contention.ts";

function pgError(code: string): Error {
  return Object.assign(new Error("pg"), { code });
}

function request(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, { method: "POST", headers });
}

describe("contentionKind", () => {
  it.each([
    ["40P01", "deadlock"],
    ["55P03", "lock_timeout"],
    ["57014", "statement_timeout"],
  ])("reconoce %s como %s", (code, kind) => {
    expect(contentionKind(pgError(code))).toBe(kind);
  });

  it("recorre la cadena de causas que arma Drizzle", () => {
    const wrapped = new Error("Failed query", {
      cause: new Error("x", { cause: pgError("55P03") }),
    });
    expect(contentionKind(wrapped)).toBe("lock_timeout");
  });

  it("no confunde otros errores ni se cuelga con una causa circular", () => {
    const loop: { cause?: unknown } = {};
    loop.cause = loop;
    expect(contentionKind(pgError("23505"))).toBeNull();
    expect(contentionKind(new Error("boom"))).toBeNull();
    expect(contentionKind(loop)).toBeNull();
    expect(contentionKind(null)).toBeNull();
    expect(contentionKind({ code: 40 })).toBeNull();
  });
});

describe("contentionResponse", () => {
  it("responde 409 en HTML, sin caché y con Retry-After, a una página", async () => {
    const response = contentionResponse(request("/taller/ventas/nueva"), "lock_timeout");
    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("retry-after")).toBe("2");
    const body = await response.text();
    expect(body).toContain('role="alert"');
    expect(body).toContain('<a href="/taller/ventas/nueva">Volver</a>');
  });

  it("un deadlock también es 409 y un tiempo límite de consulta es 503", () => {
    expect(contentionResponse(request("/taller"), "deadlock").status).toBe(409);
    expect(contentionResponse(request("/taller"), "statement_timeout").status).toBe(503);
  });

  it("responde JSON con el código busy en /api y cuando se pide JSON", async () => {
    const api = contentionResponse(request("/api/reservas"), "deadlock");
    expect(api.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await api.json()).toMatchObject({ code: "busy" });
    const asked = contentionResponse(
      request("/taller/ordenes/1/fotos", { accept: "application/json" }),
      "lock_timeout",
    );
    expect(await asked.json()).toMatchObject({ code: "busy" });
  });

  it("escapa la ruta en el enlace de vuelta", async () => {
    const response = contentionResponse(request('/taller/"><script>'), "lock_timeout");
    expect(await response.text()).not.toContain("<script>");
  });

  it("el enlace de vuelta nunca sale del sitio", async () => {
    const response = contentionResponse(request("//otro.example/x"), "lock_timeout");
    expect(await response.text()).toContain('<a href="/otro.example/x">');
  });
});
