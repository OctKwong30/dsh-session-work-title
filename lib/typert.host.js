/**
 * Host Typert manifest for dsh-session-work-title.
 * Exported as ./typert so the harness typert-loader registers the
 * sessionWorkTitle/summarize invocation when this plugin mounts.
 * @module dsh-session-work-title/typert
 */

import { WORK_TITLE_INVOCATIONS } from "./schema.js";

export const TYPERT = Object.freeze({
  package: "dsh-session-work-title",
  face: "host",
  schemas: Object.freeze([]),
  invocations: WORK_TITLE_INVOCATIONS,
  model: Object.freeze({
    services: Object.freeze([]),
    events: Object.freeze([]),
    objects: Object.freeze([]),
  }),
});
