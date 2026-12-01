import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = path.resolve(process.cwd(), 'bot.db');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');

  runMigrations(db);
  seedDefaults(db);

  dbInstance = db;
  return db;
}

function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      bot_mode TEXT NOT NULL DEFAULT 'paper' CHECK (bot_mode IN ('backtest', 'paper', 'live')),
      is_running INTEGER NOT NULL DEFAULT 0 CHECK (is_running IN (0, 1)),
      live_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (live_confirmed IN (0, 1)),
      max_position_pct REAL NOT NULL DEFAULT 5.0,
      max_open_positions INTEGER NOT NULL DEFAULT 3,
      max_daily_drawdown_pct REAL NOT NULL DEFAULT 3.0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS strategies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      timeframe TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_enabled IN (0, 1)),
      params_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS balances (
      mode TEXT NOT NULL CHECK (mode IN ('paper', 'live')),
      asset TEXT NOT NULL,
      free REAL NOT NULL DEFAULT 0.0,
      locked REAL NOT NULL DEFAULT 0.0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (mode, asset)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL CHECK (mode IN ('backtest', 'paper', 'live')),
      strategy_id INTEGER NOT NULL,
      exchange_order_id TEXT,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
      qty REAL NOT NULL,
      price REAL NOT NULL,
      fee REAL NOT NULL DEFAULT 0.0,
      status TEXT NOT NULL CHECK (status IN ('open', 'filled', 'canceled', 'rejected')),
      pnl REAL,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (strategy_id) REFERENCES strategies(id)
    );

    CREATE TABLE IF NOT EXISTS daily_metrics (
      trade_date TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('paper', 'live')),
      starting_equity REAL NOT NULL,
      realized_pnl REAL NOT NULL DEFAULT 0.0,
      kill_switch_triggered INTEGER NOT NULL DEFAULT 0 CHECK (kill_switch_triggered IN (0, 1)),
      PRIMARY KEY (trade_date, mode)
    );

    CREATE TABLE IF NOT EXISTS system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL CHECK (level IN ('INFO', 'WARN', 'ERROR')),
      source TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_orders_mode_created ON orders(mode, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON system_logs(created_at DESC);
  `);

  const strategyCols = db.prepare('PRAGMA table_info(strategies)').all() as { name: string }[];
  const colNames = new Set(strategyCols.map((c) => c.name));
  if (!colNames.has('strategy_type')) {
    db.exec("ALTER TABLE strategies ADD COLUMN strategy_type TEXT NOT NULL DEFAULT 'trend_follow'");
    db.exec("UPDATE strategies SET strategy_type = 'mean_reversion' WHERE name = 'mean_reversion'");
  }
  if (!colNames.has('is_custom')) {
    db.exec('ALTER TABLE strategies ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0');
  }
}

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function seedDefaults(db: Database.Database): void {
  const existingConfig = db.prepare('SELECT id FROM bot_config WHERE id = 1').get();
  if (!existingConfig) {
    db.prepare(`
      INSERT INTO bot_config (
        id, bot_mode, is_running, live_confirmed,
        max_position_pct, max_open_positions, max_daily_drawdown_pct
      ) VALUES (1, 'paper', 0, 0, 10.0, 3, 3.0)
    `).run();
  }

  const strategyCount = (db.prepare('SELECT COUNT(*) as count FROM strategies').get() as { count: number }).count;
  if (strategyCount === 0) {
    const insertStrategy = db.prepare(`
      INSERT INTO strategies (name, display_name, symbol, timeframe, is_enabled, params_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertStrategy.run(
      'trend_follow',
      'Trend Following (Moving Average Crossover)',
      'BTC-USD',
      '1h',
      1,
      JSON.stringify({
        fast_period: 9,
        slow_period: 21,
        stop_loss_pct: 2.5,
        take_profit_pct: 5.0,
      })
    );

    insertStrategy.run(
      'mean_reversion',
      'Mean Reversion (Bollinger + RSI)',
      'ETH-USD',
      '15m',
      1,
      JSON.stringify({
        lookback_period: 20,
        std_dev: 2.0,
        rsi_period: 14,
        rsi_oversold: 32,
        rsi_overbought: 68,
      })
    );
  }

  const paperBalanceCount = (
    db.prepare("SELECT COUNT(*) as count FROM balances WHERE mode = 'paper'").get() as { count: number }
  ).count;
  if (paperBalanceCount === 0) {
    const insertBalance = db.prepare(`
      INSERT INTO balances (mode, asset, free, locked) VALUES (?, ?, ?, ?)
    `);
    insertBalance.run('paper', 'USD', 10000.0, 0.0);
    insertBalance.run('paper', 'BTC', 0.0, 0.0);
    insertBalance.run('paper', 'ETH', 0.0, 0.0);
    insertBalance.run('paper', 'SOL', 0.0, 0.0);
  }

  const liveBalanceCount = (
    db.prepare("SELECT COUNT(*) as count FROM balances WHERE mode = 'live'").get() as { count: number }
  ).count;
  if (liveBalanceCount === 0) {
    const insertBalance = db.prepare(`
      INSERT INTO balances (mode, asset, free, locked) VALUES (?, ?, ?, ?)
    `);
    insertBalance.run('live', 'USD', 0.0, 0.0);
    insertBalance.run('live', 'BTC', 0.0, 0.0);
    insertBalance.run('live', 'ETH', 0.0, 0.0);
    insertBalance.run('live', 'SOL', 0.0, 0.0);
  }

  const today = getTodayUtcDate();
  const todayMetrics = db
    .prepare("SELECT trade_date FROM daily_metrics WHERE trade_date = ? AND mode = 'paper'")
    .get(today);
  if (!todayMetrics) {
    db.prepare(`
      INSERT INTO daily_metrics (trade_date, mode, starting_equity, realized_pnl, kill_switch_triggered)
      VALUES (?, 'paper', 10000.0, 0.0, 0)
    `).run(today);
  }

  const logCount = (db.prepare('SELECT COUNT(*) as count FROM system_logs').get() as { count: number }).count;
  if (logCount === 0) {
    db.prepare(`
      INSERT INTO system_logs (level, source, message)
      VALUES ('INFO', 'system', 'Database initialized in WAL mode with paper trading defaults ($10,000.00 starting equity).')
    `).run();
  }
}
