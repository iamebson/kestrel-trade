import fs from 'fs';
import path from 'path';
import { getDb } from './db.ts';
import type { LogLevel } from './models.ts';

const LOG_FILE_PATH = path.resolve(process.cwd(), 'trading_bot.log');

export function logEvent(level: LogLevel, source: string, message: string): void {
  const safeSource = source.slice(0, 64);
  const safeMessage = message.slice(0, 1000);

  try {
    const db = getDb();
    db.prepare('INSERT INTO system_logs (level, source, message) VALUES (?, ?, ?)').run(
      level,
      safeSource,
      safeMessage
    );
  } catch (err) {
    console.error('[logger] Failed writing to system_logs:', err);
  }

  try {
    const line = `${new Date().toISOString()} [${level}] (${safeSource}) ${safeMessage}\n`;
    fs.appendFile(LOG_FILE_PATH, line, () => {});
  } catch {
    // Non-fatal file logging fallback
  }
}
