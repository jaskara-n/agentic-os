import { consoleNotifier } from "./console.ts";
import { telegramConfig, telegramNotifier } from "./telegram.ts";
import type { Notifier } from "./types.ts";

/** Telegram when configured, otherwise the console. */
export function notifierFromEnv(): Notifier {
  const config = telegramConfig();
  return config ? telegramNotifier(config) : consoleNotifier;
}
