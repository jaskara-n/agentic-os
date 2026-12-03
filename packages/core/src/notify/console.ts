import type { Notifier } from "./types.ts";

export const consoleNotifier: Notifier = {
  async send(text) {
    console.log(`[aos] ${text}`);
  },
};
