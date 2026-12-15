/**
 * dsh-session-work-title — browser half.
 *
 * Adds a Retitle button in conversation.session.header.actions. Clicking it
 * calls Host sessionWorkTitle.summarize(sessionId) over Typert Remote and
 * shows whether the title updated, stayed the same, or failed.
 *
 * This is __ModuleLoader__ static-package JavaScript (no JSX/TS).
 * @module dsh-session-work-title/client
 */

window.__ModuleLoader__.load({
  id: "dsh-session-work-title",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");

    function asText(value) {
      return typeof value === "string" ? value : "";
    }

    function parseWorkTitleResult(value) {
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
    }

    const workTitleResultSchema = Object.freeze({
      parse: parseWorkTitleResult,
      _zod: { traits: new Set(["$ZodType"]) },
    });
    const sessionIdSchema = Object.freeze({
      parse(value) {
        const id = asText(value).trim();
        if (!id) throw new TypeError("dsh-session-work-title: sessionId is required");
        return id;
      },
      _zod: { traits: new Set(["$ZodType"]) },
    });

    const SUMMARIZE_DESCRIPTOR = Object.freeze({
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
            // 0.1.7-rc.1+ typert-loader 要求 strict codec 必须带 create() 工厂。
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

    const WORK_TITLE_REMOTE = Object.freeze({
      package: "dsh-session-work-title",
      descriptors: Object.freeze([SUMMARIZE_DESCRIPTOR]),
    });

    const BUTTON_CSS = [
      ".dsh-work-title{display:inline-flex;align-items:center;gap:6px;max-width:min(420px,46vw)}",
      ".dsh-work-title button{min-height:28px;padding:3px 8px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary);font:600 12px/18px ui-sans-serif,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;cursor:pointer;flex:none}",
      ".dsh-work-title button:hover,.dsh-work-title button:focus-visible{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);outline:none}",
      ".dsh-work-title button:disabled{opacity:.55;cursor:progress}",
      ".dsh-work-title-status{min-width:0;color:var(--dsw-alias-label-secondary);font:12px/18px ui-sans-serif,system-ui,sans-serif;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}",
      '.dsh-work-title-status[data-kind="error"]{color:var(--dsw-alias-label-primary)}',
      '.dsh-work-title-status[data-kind="same"]{color:var(--dsw-alias-label-tertiary)}',
    ].join("");

    function statusOf(result) {
      if (!result || typeof result !== "object") {
        return { kind: "error", text: "Title update failed." };
      }
      if (result.ok && result.unchanged) {
        return { kind: "same", text: result.message ? String(result.message) : "Title already matched the generated summary." };
      }
      if (result.ok) {
        return { kind: "ok", text: result.message ? String(result.message) : "Title set to: " + String(result.title || "") };
      }
      return { kind: "error", text: result.message ? String(result.message) : "Title update failed." };
    }

    function TitleAction(props) {
      const sessionId = props.sessionId;
      const remote = props.remote;
      const currentTitle = props.useSessions(function (state) {
        const row = state.byId && state.byId[sessionId];
        return row && row.displayTitle ? row.displayTitle : "";
      });
      const [busy, setBusy] = React.useState(false);
      const [status, setStatus] = React.useState(null);

      const onClick = function () {
        if (busy) return;
        const api = remote && remote.sessionWorkTitle;
        if (!api || typeof api.summarize !== "function") {
          setStatus({ kind: "error", text: "Title service is not mounted." });
          return;
        }
        setBusy(true);
        setStatus({ kind: "busy", text: "Summarizing…" });
        let done = false;
        const timer = setTimeout(function () {
          if (done) return;
          done = true;
          setBusy(false);
          setStatus({ kind: "error", text: "Title generation timed out." });
        }, 60000);
        function settle(fn) {
          return function (value) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            setBusy(false);
            fn(value);
          };
        }
        api.summarize(sessionId).then(
          settle(function (wired) {
            if (!wired || wired.ok === false) {
              const err = wired && wired.error;
              setStatus({
                kind: "error",
                text: err && err.message ? String(err.message) : "Title update failed.",
              });
              return;
            }
            setStatus(statusOf(wired.value));
          }),
          settle(function (error) {
            setStatus({ kind: "error", text: error && error.message ? String(error.message) : "Title update failed." });
          }),
        );
      };

      const label = busy ? "Titling" : "Retitle";
      const title = status && status.text
        ? status.text
        : currentTitle
          ? "Summarize this session as a title. Current: " + currentTitle
          : "Summarize this session as a title";

      return React.createElement(
        "div",
        { className: "dsh-work-title" },
        React.createElement(
          "button",
          {
            type: "button",
            onClick: onClick,
            disabled: busy,
            title: title,
            "aria-label": title,
          },
          label,
        ),
        status
          ? React.createElement(
              "span",
              {
                className: "dsh-work-title-status",
                "data-kind": status.kind,
                title: status.text,
              },
              status.text,
            )
          : null,
      );
    }

    const inject = ["slots", "remote", "sessions"];

    async function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-dsh-session-work-title", "");
        style.textContent = BUTTON_CSS;
        (document.head || document.documentElement).appendChild(style);
        return () => {
          if (style.parentNode !== null) style.parentNode.removeChild(style);
        };
      }, "dsh-session-work-title: styles");

      await ctx.remote.$mount(WORK_TITLE_REMOTE);

      ctx.inject(["slots", "remote.sessionWorkTitle", "sessions"], (scope) => {
        const slots = scope.slots;
        slots.inject("conversation.session.header.actions", () =>
          slots.register(
            {
              name: "conversation.session.header.actions",
              id: "work-title",
              order: 8,
              label: "Retitle",
            },
            (props) => React.createElement(TitleAction, Object.assign({}, props, { remote: scope.remote })),
          ),
        );
      });
    }

    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
