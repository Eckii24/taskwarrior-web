const fs = require('fs/promises');
const path = require('path');

const { Database } = require('bun:sqlite');

async function ensureSettingsDbDirExists(settingsDbPath) {
    await fs.mkdir(path.dirname(settingsDbPath), { recursive: true });
}

function ensureSqliteColumnExists(db, table, column, columnDefSql) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    const exists = columns.some((col) => String(col?.name || '') === column);
    if (exists) return;

    db.exec(`ALTER TABLE ${table} ADD COLUMN ${columnDefSql}`);
}

function openSettingsDb(settingsDbPath) {
    const db = new Database(settingsDbPath);
    db.exec('PRAGMA journal_mode = WAL');

    db.exec(`
        CREATE TABLE IF NOT EXISTS filters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            filter TEXT NOT NULL,
            icon TEXT,
            "order" INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_filters_order ON filters("order", id);

        CREATE TABLE IF NOT EXISTS builtin_filters (
            key TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            filter TEXT NOT NULL,
            visible INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
    `);

    // Lightweight migrations for existing installs.
    ensureSqliteColumnExists(db, 'filters', 'icon', 'icon TEXT');
    ensureSqliteColumnExists(db, 'filters', 'group_by', 'group_by TEXT');
    ensureSqliteColumnExists(db, 'builtin_filters', 'group_by', 'group_by TEXT');

    const now = new Date().toISOString();
    const seedBuiltin = db.prepare(`
        INSERT INTO builtin_filters (key, name, filter, visible, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(key) DO NOTHING
    `);

    // Taskwarrior 3.6 iterative tasks have status `iterative`; `+PENDING` matches them too.
    // Only rewrite builtin filters the user has not edited.
    const migrateBuiltin = db.prepare('UPDATE builtin_filters SET filter = ?, updated_at = ? WHERE key = ? AND filter = ?');
    migrateBuiltin.run('due:today +PENDING', now, 'today', 'due:today status:pending');
    migrateBuiltin.run('+PENDING project:', now, 'inbox', 'status:pending project:');
    migrateBuiltin.run('+PENDING limit:page', now, 'next', 'status:pending limit:page');

    seedBuiltin.run('today', 'Today', 'due:today +PENDING', 1, now, now);
    seedBuiltin.run('inbox', 'Inbox', '+PENDING project:', 1, now, now);
    seedBuiltin.run('next', 'Next', '+PENDING limit:page', 1, now, now);
    seedBuiltin.run('all', 'All', '', 1, now, now);

    return db;
}

// Lazily opens (and migrates) the settings database on first use.
function createSettingsDbAccessor(settingsDbPath) {
    let settingsDb;

    return async function ensureSettingsDb() {
        if (settingsDb) return settingsDb;
        await ensureSettingsDbDirExists(settingsDbPath);
        settingsDb = openSettingsDb(settingsDbPath);
        return settingsDb;
    };
}

module.exports = {
    createSettingsDbAccessor,
};
