/**
 * Session-work digest and LLM title generation.
 * @module dsh-session-work-title/title
 */

import { BlockAssembler, createUserMessage } from "@deepseek-ai/dsh-llm";

const MAX_CHARS = 12000;
const MAX_USER = 24;
const MAX_ASSISTANT = 8;
const MAX_RECENT_TOOLS = 12;
const TARGET_CJK = 30;
const TARGET_WORDS = 16;
const SHORT_OUTPUT_TOKENS = 256;
const THINKING_OUTPUT_TOKENS = 2048;
const LARGE_OUTPUT_TOKENS = 8192;
const ATTEMPT_TIMEOUT_MS = 30000;
// Preferred reasoning-effort ids, cheapest first. The first one the adapter
// advertises for the route is attached to every title attempt so thinking
// models keep their reasoning short when they cannot skip it entirely.
const LOW_EFFORT_IDS = ["off", "low", "minimal"];

export function asText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}

export function clip(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + "…";
}

export function errorText(error) {
  if (error && typeof error === "object") {
    const code = asText(error.code);
    const message = asText(error.message);
    if (code && message) return code + ": " + message;
    if (message) return message;
    if (code) return code;
  }
  return String(error);
}

function finishDetail(finish) {
  if (!finish || typeof finish !== "object") return "";
  const failure = finish.failure;
  if (failure && typeof failure === "object") return errorText(failure);
  return asText(finish.kind);
}

function isUnsupportedEffort(detail) {
  const text = asText(detail);
  return (
    text.indexOf("UNSUPPORTED_REASONING_EFFORT") !== -1 ||
    text.indexOf("does not support reasoning effort") !== -1 ||
    text.indexOf("unsupported reasoning") !== -1
  );
}

function blockText(block) {
  if (!block || typeof block !== "object") return "";
  if (block.type === "text") return asText(block.text);
  if (block.type === "reasoning") return "";
  if (block.type === "image") return "[image]";
  if (block.type === "tool-call") return asText(block.name) ? "[" + asText(block.name) + "]" : "";
  return "";
}

function contentText(content) {
  if (typeof content === "string") return asText(content);
  if (!Array.isArray(content)) return "";
  return asText(content.map(blockText).filter(Boolean).join(" "));
}

function messageRecord(data) {
  if (!data || typeof data !== "object") return undefined;
  if (data.message && typeof data.message === "object") return data.message;
  return data;
}

function keepEnds(items, max, head) {
  if (items.length <= max) return items;
  const headCount = Math.min(head, max);
  const tailCount = max - headCount;
  return items.slice(0, headCount).concat(items.slice(items.length - tailCount));
}

export function collectDigest(session) {
  const users = [];
  const assistants = [];
  const toolCounts = {};
  const recentTools = [];
  let todos = [];
  let events;
  try {
    if (session && typeof session.snapshotEvents === "function") {
      events = session.snapshotEvents();
    }
  } catch {
    events = undefined;
  }
  if (!events && session && session.events) events = session.events;
  if (!events) {
    return { users, assistants, toolCounts, recentTools, todos };
  }
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (!event || typeof event !== "object") continue;
    const type = event.type;
    const data = event.data;
    if (type === "user/message") {
      const message = messageRecord(data);
      const sourceKind = message && message.source && message.source.kind;
      if (sourceKind && sourceKind !== "user") continue;
      const text = clip(contentText(message && message.content), 400);
      if (!text) continue;
      users.push({ seq: event.seq, text });
    } else if (type === "assistant/message") {
      const message = messageRecord(data);
      const text = clip(contentText(message && message.content), 280);
      if (!text) continue;
      assistants.push({ seq: event.seq, text });
    } else if (type === "tool/call") {
      const name = asText(data && data.name) || "tool";
      toolCounts[name] = (toolCounts[name] || 0) + 1;
      recentTools.push(name);
      if (recentTools.length > 80) recentTools.shift();
    } else if (type === "todo/write") {
      const list = data && Array.isArray(data.todos) ? data.todos : [];
      const lines = [];
      for (let t = 0; t < list.length; t++) {
        const todo = list[t];
        const content = asText(todo && todo.content);
        if (!content) continue;
        lines.push((asText(todo && todo.status) || "pending") + ": " + clip(content, 80));
      }
      if (lines.length > 0) todos = lines;
    }
  }
  return {
    users: keepEnds(users, MAX_USER, 8),
    assistants: keepEnds(assistants, MAX_ASSISTANT, 2),
    toolCounts,
    recentTools: recentTools.slice(-MAX_RECENT_TOOLS),
    todos: todos.slice(0, 8),
  };
}

export function digestHasWork(digest) {
  return digest.users.length > 0 || digest.assistants.length > 0 || digest.todos.length > 0 || digest.recentTools.length > 0;
}

export function frameWork(digest, previousTitle) {
  const tools = [];
  const names = Object.keys(digest.toolCounts);
  names.sort((a, b) => digest.toolCounts[b] - digest.toolCounts[a]);
  for (let i = 0; i < names.length && i < 16; i++) {
    tools.push(names[i] + " ×" + String(digest.toolCounts[names[i]]));
  }
  const envelope = {
    currentTitle: previousTitle || "",
    userRequests: digest.users,
    assistantStart: digest.assistants.slice(0, Math.min(2, digest.assistants.length)),
    assistantLatest: digest.assistants.length > 2 ? digest.assistants.slice(-Math.min(6, digest.assistants.length - 2)) : [],
    tools,
    recentTools: digest.recentTools,
    latestTodos: digest.todos,
  };
  let framed =
    "Summarize the FULL session arc from this JSON. Cover the original user request and later work, not only the latest turn.\n" +
    JSON.stringify(envelope);
  if (framed.length <= MAX_CHARS) return framed;
  envelope.userRequests = digest.users.map((item) => ({ seq: item.seq, text: clip(item.text, 180) }));
  envelope.assistantStart = envelope.assistantStart.map((item) => ({ seq: item.seq, text: clip(item.text, 120) }));
  envelope.assistantLatest = envelope.assistantLatest.map((item) => ({ seq: item.seq, text: clip(item.text, 120) }));
  framed =
    "Summarize the FULL session arc from this JSON. Cover the original user request and later work, not only the latest turn.\n" +
    JSON.stringify(envelope);
  if (framed.length <= MAX_CHARS) return framed;
  return clip(framed, MAX_CHARS);
}

export function cleanTitle(raw) {
  let title = asText(raw).replace(/^[\s\u201c\u201d\u2018\u2019'"`]+|[\s\u201c\u201d\u2018\u2019'"`]+$/g, "");
  title = title.replace(/^title\s*[:：]\s*/i, "");
  title = title.split("\n")[0];
  title = asText(title);
  if (!title) return "";
  const hasCjk = /[\u3400-\u9fff]/.test(title);
  if (hasCjk) return clip(title, TARGET_CJK);
  const words = title.split(" ").filter(Boolean);
  if (words.length > TARGET_WORDS) title = words.slice(0, TARGET_WORDS).join(" ");
  return clip(title, TARGET_CJK);
}

function routeFromConfig(config) {
  if (!config || !asText(config.provider) || !asText(config.model)) return undefined;
  return { provider: config.provider, model: config.model };
}

function uniqueRoutes(routes) {
  const seen = {};
  const out = [];
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    if (!route) continue;
    const key = asText(route.provider) + "/" + asText(route.model);
    if (!key || key === "/" || seen[key]) continue;
    seen[key] = true;
    out.push({ provider: route.provider, model: route.model });
  }
  return out;
}

export function resolveRoutes(session, agents, defaults) {
  const header = session && typeof session.requestHeader === "function" ? session.requestHeader() : undefined;
  const sessionRoute = routeFromConfig(header && header.config);
  const agent = agents && typeof agents.get === "function" && session ? agents.get(session.id) : undefined;
  const agentRoute = routeFromConfig(agent && agent.options);
  const defaultRoute = routeFromConfig(
    defaults && typeof defaults.currentSelection === "function" ? defaults.currentSelection() : undefined,
  );
  return uniqueRoutes([defaultRoute, sessionRoute, agentRoute]);
}

function makeMessage(text) {
  return createUserMessage({
    content: [{ type: "text", text }],
    source: { kind: "plugin", plugin: "dsh-session-work-title" },
  });
}

function titleSystem() {
  return [
    "Create a concise title for an AI coding-assistant session from the supplied work log.",
    "Cover the overall session, not only the latest turn: start from the original user request, then later requests, assistant progress, tools, and todos.",
    "If later messages only debug, retitle, or tweak the same work, keep the original task in the title.",
    "If currentTitle only restates the first prompt or only the latest tweak, replace it with a title of the whole session.",
    "Return only the title on one line, in plain text of natural language, with no quotes, prefix, explanation, Markdown, XML, or code.",
    "Use the language of the work.",
    "Use at most " + String(TARGET_CJK) + " characters. English titles may use up to " + String(TARGET_WORDS) + " words if that is shorter.",
  ].join("\n");
}

async function collectStream(llm, options) {
  const assembler = new BlockAssembler();
  for await (const chunk of llm.stream(options)) assembler.push(chunk);
  const text = assembler
    .blocks()
    .filter((block) => block && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
  return { text, finish: assembler.finish };
}

async function attemptTitle(llm, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("title attempt timed out")), ATTEMPT_TIMEOUT_MS);
  // shortcut: an adapter ignoring signal leaves a dangling iterator, but the
  // race still ends this attempt and lets the next rung proceed.
  const aborted = new Promise((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
  });
  try {
    return await Promise.race([collectStream(llm, { ...options, signal: controller.signal }), aborted]);
  } catch (error) {
    if (controller.signal.aborted) {
      return {
        text: "",
        finish: {
          kind: "error",
          failure: { code: "TIMEOUT", message: errorText(controller.signal.reason) },
        },
      };
    }
    return {
      text: "",
      finish: {
        kind: "error",
        failure: {
          code: error && error.code ? String(error.code) : "THROWN",
          message: errorText(error),
        },
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function inspectRoute(llm, route) {
  if (!llm || typeof llm.resolveModelInfo !== "function") {
    return { thinking: false, effort: "off", efforts: [] };
  }
  try {
    const info = await llm.resolveModelInfo(route.provider, route.model);
    const reasoning = info && info.reasoning;
    if (!reasoning) return { thinking: false, effort: undefined, efforts: [] };
    const efforts = Array.isArray(reasoning.efforts)
      ? reasoning.efforts.map((item) => (item && item.id ? String(item.id) : "")).filter(Boolean)
      : [];
    let effort;
    for (let i = 0; i < LOW_EFFORT_IDS.length; i++) {
      if (efforts.indexOf(LOW_EFFORT_IDS[i]) !== -1) {
        effort = LOW_EFFORT_IDS[i];
        break;
      }
    }
    return { thinking: true, effort, efforts };
  } catch {
    return { thinking: false, effort: "off", efforts: [] };
  }
}

function callOptions(route, framed, sessionId, maxTokens, effort) {
  const options = {
    provider: route.provider,
    model: route.model,
    messages: [makeMessage(framed)],
    system: titleSystem(),
    maxTokens,
    purpose: "session-title",
    sessionId,
  };
  if (effort) options.reasoningEffort = effort;
  return options;
}

// Output-token ladder per route. maxTokens caps the WHOLE output, reasoning
// included, so a thinking model can burn the entire budget before its first
// text token. A 30-char title never justifies a reasoning budget, so thinking
// routes stop at 2048 and fall through to the next route; only non-thinking
// routes keep the full escalation to LARGE_OUTPUT_TOKENS.
function budgetLadder(inspect) {
  if (inspect.thinking) {
    return inspect.effort ? [SHORT_OUTPUT_TOKENS, THINKING_OUTPUT_TOKENS] : [THINKING_OUTPUT_TOKENS];
  }
  return [SHORT_OUTPUT_TOKENS, THINKING_OUTPUT_TOKENS, LARGE_OUTPUT_TOKENS];
}

export async function streamTitle(llm, routes, framed, sessionId) {
  if (!routes || routes.length === 0) throw new Error("no model route is available");
  let lastError = "";
  // Non-thinking routes first (stable sort keeps equal classes in order): a
  // cheap direct answer beats waiting on any reasoning route.
  const inspected = [];
  for (const route of routes) inspected.push({ route, inspect: await inspectRoute(llm, route) });
  inspected.sort((a, b) => Number(a.inspect.thinking) - Number(b.inspect.thinking));
  for (let r = 0; r < inspected.length; r++) {
    const { route, inspect } = inspected[r];
    const budgets = budgetLadder(inspect);
    let effort = inspect.effort;
    let b = 0;
    while (b < budgets.length) {
      const budget = budgets[b];
      b += 1;
      const collected = await attemptTitle(llm, callOptions(route, framed, sessionId, budget, effort));
      const finish = collected.finish;
      const kind = finish && finish.kind;
      // Only a clean finish yields a title. A max-tokens finish means the
      // output was cut mid-title — thinking models spend the budget on
      // reasoning before the first text token, so partial text (even a single
      // CJK character) is never an acceptable title and must fall through to
      // the budget escalation below instead of being returned.
      const title = kind === "stop" ? cleanTitle(collected.text) : "";
      if (title) return title;
      const detail = finishDetail(finish);
      if (kind === "error" || kind === "aborted") {
        lastError = detail || kind;
        if (effort && isUnsupportedEffort(lastError)) {
          effort = undefined; // adapter rejected the effort: retry this budget without it
          b -= 1;
          continue;
        }
        break;
      }
      if (kind === "max-tokens") {
        lastError =
          "title model " +
          asText(route.provider) +
          "/" +
          asText(route.model) +
          " spent its " +
          String(budget) +
          "-token output budget on reasoning and produced no complete title text";
        continue; // escalate the budget
      }
      lastError = detail || (kind ? "title model finished with " + kind : "title model produced no text");
      break;
    }
  }
  throw new Error(lastError || "title model produced no text");
}

export function fail(sessionId, previousTitle, error, message) {
  return {
    ok: false,
    unchanged: true,
    error,
    message,
    sessionId,
    previousTitle,
    title: previousTitle,
  };
}

export async function summarizeSession(ctx, sessionId) {
  const sessions = ctx.get("sessions");
  const sessionTitle = ctx.get("sessionTitle");
  const llm = ctx.get("llm");
  const agents = ctx.get("agents");
  const defaults = ctx.get("agentDefaultModel");
  if (sessions === undefined) throw new Error("sessions service is unavailable");
  if (sessionTitle === undefined) throw new Error("sessionTitle service is unavailable");
  const id = asText(sessionId);
  if (!id) throw new Error("sessionId is required");
  const session = sessions.get(id);
  if (session === undefined) {
    return fail(
      id,
      "",
      "not-live",
      "This session is not live in memory, so its title cannot be rewritten. Open it first, then click Retitle again.",
    );
  }
  const previous = sessionTitle.get(session);
  const previousTitle = previous && asText(previous.title) ? previous.title : "";
  const digest = collectDigest(session);
  if (!digestHasWork(digest)) {
    return fail(id, previousTitle, "no-work", "This session has no user, assistant, tool, or todo work to summarize yet.");
  }
  if (llm === undefined) {
    return fail(id, previousTitle, "no-model", "No LLM service is available to summarize this session.");
  }
  const routes = resolveRoutes(session, agents, defaults);
  if (routes.length === 0) {
    return fail(id, previousTitle, "no-route", "This session has no model route yet, so a title cannot be generated.");
  }
  let title;
  try {
    title = await streamTitle(llm, routes, frameWork(digest, previousTitle), id);
  } catch (error) {
    return fail(id, previousTitle, "generate-failed", "Title model failed: " + errorText(error));
  }
  if (!title) {
    return fail(id, previousTitle, "empty-title", "Could not derive a title from the session work.");
  }
  if (title === previousTitle) {
    return {
      ok: true,
      unchanged: true,
      sessionId: id,
      title,
      previousTitle,
      source: "model",
      itemCount: digest.users.length + digest.assistants.length,
      message: "Generated the same title: " + title,
    };
  }
  const snapshot = sessionTitle.rename(session, title);
  return {
    ok: true,
    unchanged: false,
    sessionId: id,
    title: snapshot.title,
    previousTitle,
    source: "model",
    itemCount: digest.users.length + digest.assistants.length,
    message: previousTitle ? "Updated: " + previousTitle + " → " + snapshot.title : "Title set to: " + snapshot.title,
  };
}
