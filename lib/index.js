/**
 * dsh-session-work-title — host half.
 *
 * Summarizes a live session’s full work (user requests, assistant progress,
 * tools, todos) into a sidebar title. Exposes:
 *   - Typert Remote `sessionWorkTitle.summarize(sessionId)` for the web button
 *   - `/title` command
 *   - `summarize_session_title` tool
 * @module dsh-session-work-title
 */

import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { asText, errorText, fail, summarizeSession } from "./title.js";

export const name = "dsh-session-work-title";
export const inject = ["sessions", "sessionTitle", "llm"];

class SessionWorkTitleService extends TypertRemoteService {
  static inject = ["sessions", "sessionTitle"];

  constructor(ctx) {
    super(ctx, "sessionWorkTitle");
  }

  async summarize(sessionId) {
    try {
      return await summarizeSession(this.ctx, sessionId);
    } catch (error) {
      return fail(asText(sessionId), "", "internal", errorText(error));
    }
  }
}

function requireSessionId(args, exec) {
  const requested = args && asText(args.sessionId);
  if (requested) return requested;
  const agent = exec && exec.agent;
  if (agent && agent.session && asText(agent.session.id)) return agent.session.id;
  throw new Error("sessionId is required");
}

export async function apply(ctx) {
  await ctx.plugin(SessionWorkTitleService);

  ctx.inject(["commands"], (scope) => {
    scope.effect(
      () =>
        scope.commands.register({
          name: "title",
          description: "Summarize this session’s work into a sidebar title.",
          async handler(invocation) {
            const result = await summarizeSession(scope, invocation.agent.session.id);
            if (!result.ok) return { kind: "error", text: result.message };
            return { kind: "success", text: result.message };
          },
        }),
      "dsh-session-work-title: /title",
    );
  });

  ctx.inject(["tools"], (scope) => {
    scope.effect(
      () =>
        scope.tools.register(
          defineTool({
            name: "summarize_session_title",
            description:
              "Summarize the current session’s full work (user requests, assistant progress, tools, todos) into a concise sidebar title and apply it.",
            parameters: {
              sessionId: {
                type: "string",
                description: "Optional live session id. Defaults to the calling session.",
              },
            },
            output: {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  ok: { type: "boolean", required: true },
                  unchanged: { type: "boolean", required: true },
                  sessionId: { type: "string", required: true },
                  previousTitle: { type: "string", required: true },
                  title: { type: "string", required: true },
                  message: { type: "string", required: true },
                  error: { type: "string" },
                  source: { type: "string" },
                  itemCount: { type: "integer" },
                },
              },
              render(_args, value) {
                if (!value || typeof value !== "object") return [{ type: "text", text: "Title update failed." }];
                return [
                  {
                    type: "text",
                    text: String(value.message || (value.ok ? "Title updated." : "Title update failed.")),
                  },
                ];
              },
            },
            async execute(args, exec) {
              return summarizeSession(scope, requireSessionId(args, exec));
            },
          }),
        ),
      "dsh-session-work-title: summarize_session_title",
    );
  });
}

export { SessionWorkTitleService };
