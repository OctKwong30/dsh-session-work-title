/**
 * Typert wire schemas for sessionWorkTitle.summarize.
 * Host and Client share the same field names. The objects look like zod v4
 * enough for typert-loader (`_zod` + `parse`) without bundling zod itself.
 * @module dsh-session-work-title/schema
 */

function asText(value) {
  return typeof value === "string" ? value : "";
}

function zodLike(parse) {
  return Object.freeze({
    parse,
    _zod: Object.freeze({ traits: new Set(["$ZodType"]) }),
  });
}

export const sessionIdSchema = zodLike((value) => {
  const id = asText(value).trim();
  if (!id) throw new TypeError("dsh-session-work-title: sessionId is required");
  return id;
});

export const workTitleResultSchema = zodLike((value) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("dsh-session-work-title: result must be an object");
  }
  const raw = value;
  const result = {
    ok: raw.ok === true,
    unchanged: raw.unchanged === true,
    sessionId: asText(raw.sessionId),
    previousTitle: asText(raw.previousTitle),
    title: asText(raw.title),
    message: asText(raw.message),
  };
  const error = asText(raw.error);
  if (error) result.error = error;
  const source = asText(raw.source);
  if (source) result.source = source;
  if (typeof raw.itemCount === "number" && Number.isFinite(raw.itemCount)) {
    result.itemCount = Math.floor(raw.itemCount);
  }
  return result;
});

export const SUMMARIZE_DESCRIPTOR = Object.freeze({
  id: "dsh-session-work-title#sessionWorkTitle/summarize",
  service: "sessionWorkTitle",
  namespace: "sessionWorkTitle",
  method: "summarize",
  invocation: Object.freeze({ kind: "direct" }),
  parameters: Object.freeze([
    Object.freeze({
      name: "sessionId",
      wire: "sessionId",
      source: "json",
      codec: Object.freeze({
        mode: "strict",
        typeSymbol: "dsh-session-work-title#SessionId",
        schema: sessionIdSchema,
        // 0.1.7-rc.1+ typert-loader 要求 strict codec 必须带 create() 工厂，
        // 返回带 .parse() 的 schema 实例（网关用 codec.create().parse(value) 校验）。
        create: () => sessionIdSchema,
      }),
    }),
  ]),
  result: Object.freeze({
    mode: "strict",
    typeSymbol: "dsh-session-work-title#WorkTitleResult",
    schema: workTitleResultSchema,
    create: () => workTitleResultSchema,
  }),
  sourceLocation: Object.freeze({
    file: "lib/schema.js",
    line: 1,
    column: 1,
  }),
});

export const WORK_TITLE_INVOCATIONS = Object.freeze([SUMMARIZE_DESCRIPTOR]);
