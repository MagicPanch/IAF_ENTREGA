import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { AppError, assertBalance } from './domain.ts';

export function createStore(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS transfer (
      id TEXT PRIMARY KEY,
      contact TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      status TEXT NOT NULL CHECK(status IN ('draft','confirmed','cancelled')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
  `);
  const balance = () => (db.prepare("SELECT 5000000 - COALESCE(sum(amount), 0) AS balance FROM transfer WHERE status = 'confirmed'").get()!.balance as number);
  const history = () => db.prepare("SELECT id, contact, amount, created_at AS date FROM transfer WHERE status = 'confirmed' ORDER BY rowid DESC LIMIT 30").all();
  return {
    balance, history,
    draft(contact: string, amount: number) {
      assertBalance(amount, balance());
      const id = randomUUID();
      db.prepare("INSERT INTO transfer (id, contact, amount, status) VALUES (?, ?, ?, 'draft')").run(id, contact, amount);
      return id;
    },
    cancel(id: string) {
      db.prepare("UPDATE transfer SET status = 'cancelled' WHERE id = ? AND status = 'draft'").run(id);
    },
    confirm(id: string) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const transfer = db.prepare('SELECT status, amount FROM transfer WHERE id = ?').get(id);
        if (!transfer || transfer.status === 'cancelled') throw new AppError(404, 'El borrador ya no está disponible.');
        if (transfer.status === 'draft') {
          assertBalance(Number(transfer.amount), balance());
          db.prepare("UPDATE transfer SET status = 'confirmed' WHERE id = ?").run(id);
        }
        db.exec('COMMIT');
        return { balance: balance(), history: history() };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
