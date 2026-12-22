import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * Backing up and restoring: what comes back is what was there, byte for byte, and what goes wrong changes nothing.
 * SQLite runs everywhere; the servers need DB_LIVE=1 and the throwaway containers named below. Files go to a home of the test's own.
 */
const HOME = mkdtempSync(path.join(tmpdir(), 'devflow-backup-'))
const DOCKER_CONFIG = process.env.DOCKER_CONFIG ?? path.join(process.env.HOME ?? '', '.docker')
Object.assign(process.env, { HOME, USERPROFILE: HOME, DEVFLOW_HOME: path.join(HOME, '.devflow'), DOCKER_CONFIG })
const { closeAll, handleDb } = await import('../src/db/index.js')
after(() => { closeAll(); rmSync(HOME, { recursive: true, force: true }) })

const only = engine => ({ skip: !process.env.DB_LIVE || (process.env.DB_ONLY && process.env.DB_ONLY !== engine) })
const at = (engine, port, user, password, container) => ({ engine, host: '127.0.0.1', port, user, password, database: '', container })
const PG = at('postgres', 15432, 'postgres', 'pgpass', 'devflow-test-pg'), PG16 = at('postgres', 15433, 'postgres', 'pgpass', 'devflow-test-pg16')
const MARIA = at('mariadb', 13306, 'root', 'mariapass', 'devflow-test-maria'), MYSQL = at('mysql', 13307, 'root', 'mysqlpass', 'devflow-test-mysql')
const MONGO = at('mongodb', 17017, 'root', 'mongopass', 'devflow-test-mongo')
const ask = (server, op, more = {}) => handleDb({ op, server, ...more })
const run = async (s, database, ...list) => {
  let r
  for (const sql of list) { r = await ask(s, 'query', { database, sql }); if (r.error) throw new Error(`${r.error.message} in: ${sql.slice(0, 90)}`) }
  return r.results.at(-1)?.rows
}
const fresh = async (s, ...names) => { for (const name of names) { await ask(s, 'dropDatabase', { name }).catch(() => {}); await ask(s, 'createDatabase', { name }) } }
/** As the page does it: the file in pieces, then a job that is asked about until it ends. */
async function restore(server, database, bytes, more = {}) {
  const { upload } = await ask(server, 'restoreStart')
  for (let i = 0; i < bytes.length; i += 700_001) await ask(server, 'restorePart', { upload, data: bytes.subarray(i, i + 700_001).toString('base64') })
  return job(server, await ask(server, 'startRestore', { database, upload, ...more }))
}
async function job(server, { job: id }) {
  const steps = []
  for (let step = ''; ;) {
    const now = await ask(server, 'job', { job: id, step })
    if (now.step !== step) steps.push(step = now.step)
    if (now.done) { if (now.error) throw new Error(now.error); return { ...now.result, steps } }
  }
}
const backup = async (server, database, more = {}) => job(server, await ask(server, 'startBackup', { database, ...more }))
const save = async (...a) => readFileSync((await backup(...a)).file)
/** A dump without what differs from run to run. */
const same = dump => dump.toString('latin1').split('\n').filter(l => !/^\\(un)?restrict|^--/.test(l)).join('\n')
/** Says where two dumps part, not all of both. */
const alike = (a, b, what) => { if (a === b) return; const [x, y] = [a, b].map(v => v.split('\n')), i = x.findIndex((l, n) => l !== y[n]); assert.fail(`${what ?? 'changed'}: line ${i} is ${x[i]?.slice(0, 200)} and not ${y[i]?.slice(0, 200)}`) }
const inside = (container, args, input) => execFileSync('docker', ['exec', '-i', container, ...args], { input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] })
const clean = () => { assert.deepEqual(readdirSync(path.join(HOME, 'Downloads')).filter(f => f.endsWith('.part')), []); assert.deepEqual(readdirSync(path.join(HOME, '.devflow', 'restore')), []) }

test('SQLite: a backup comes back whole, and nothing bad gets in', async t => {
  const sqlite = await import('node:sqlite').catch(() => null)
  if (!sqlite?.backup) return t.skip('SQLite backups need a recent Node')
  const file = path.join(HOME, 'my notes é.sqlite'), s = { engine: 'sqlite', host: file, port: 0 }
  const db = new sqlite.DatabaseSync(file)
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE a(id INTEGER PRIMARY KEY, t TEXT, b BLOB); CREATE INDEX a_t ON a(t); CREATE VIEW v AS SELECT t FROM a; CREATE TRIGGER tr AFTER INSERT ON a BEGIN UPDATE a SET t = t || '!' WHERE id = NEW.id; END; INSERT INTO a(t, b) VALUES ('é😀', x'00ff80fe')")
  const all = () => { const d = new sqlite.DatabaseSync(file, { readOnly: true }); try { return JSON.stringify([d.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY name').all(), d.prepare('SELECT id, t, hex(b) FROM a ORDER BY id').all()]) } finally { d.close() } }
  const was = all()
  const [one, two] = await Promise.all([backup(s, 'main'), backup(s, 'main')])
  assert.notEqual(one.file, two.file, 'two at once are two files')
  assert.equal(statSync(one.file).mode & 0o777, 0o600)
  db.exec("DELETE FROM a; CREATE TABLE later(x)")
  // With the app's own connection still open.
  const done = await restore(s, 'main', readFileSync(one.file))
  assert.equal(all(), was)
  assert.ok(existsSync(done.saved), 'what was there is saved first')
  assert.equal(db.prepare('SELECT count(*) n FROM a').get().n, 1)
  const kept = async (bytes, why, more) => { await assert.rejects(restore(s, 'main', bytes, more), why); assert.equal(all(), was) }
  const good = readFileSync(one.file)
  await kept(good.subarray(0, good.length - 5000), /damaged|cut short/)
  await kept(Buffer.alloc(0), /empty/)
  await kept(Buffer.from('CREATE TABLE z(a);\nINSERT INTO z VALUES (1);\nNOPE;'), /syntax error/)
  await kept(Buffer.from('BEGIN;\nCREATE TABLE z(a);\nNOPE;\nCOMMIT;'), /syntax error/)
  await kept(Buffer.from('CREATE TABLE z(a);\nNOPE;'), /syntax error.*as it was/, { replace: true })
  await kept(Buffer.from('-- PostgreSQL database dump\nSELECT 1;'), /PostgreSQL/)
  db.exec('BEGIN IMMEDIATE'); await kept(good, /Something else is writing/); db.exec('ROLLBACK')
  await restore(s, 'main', Buffer.from("CREATE TABLE added(a); INSERT INTO added VALUES ('x;y');"))
  await restore(s, 'main', gzipSync("PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE only(a);\nCOMMIT;"), { replace: true })
  assert.deepEqual((await ask(s, 'tables', { database: 'main' })).tables.map(x => x.name), ['only'])
  await assert.rejects(ask({ ...s, readOnly: true }, 'startRestore', { database: 'main' }), /read-only/)
  await assert.rejects(ask(s, 'job', { job: 'gone' }), /started again/)
  db.close(); clean()
})

test('PostgreSQL', only('postgres'), async () => {
  const s = PG
  await fresh(s, 'Bäck up', 'b2'); await fresh(PG16, 'b16')
  const name = 'Bäck up'
  for (const role of ['b_app', 'b_owner']) await run(s, 'postgres', `DO $$ BEGIN CREATE ROLE ${role}; EXCEPTION WHEN duplicate_object THEN NULL; END $$`)
  await run(s, name, 'CREATE EXTENSION pg_trgm', 'CREATE SCHEMA "My Schema"', "CREATE TYPE mood AS ENUM ('ok','sad')", 'CREATE DOMAIN positive AS int CHECK (VALUE > 0)',
    `CREATE TABLE a(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, t text, b bytea, m mood DEFAULT 'ok', j jsonb, arr text[], n numeric(30,10), at timestamptz DEFAULT now(), p positive, up text GENERATED ALWAYS AS (upper(t)) STORED)`,
    `INSERT INTO a(t,b,j,arr,n,p) SELECT E'é😀\\t\\\\N\\n''"' || i, decode('00ff80fe5c','hex'), '{"a":[1,null]}', ARRAY['x','{,}',NULL], 1.0000000001*i, i FROM generate_series(1,3000) i`,
    'INSERT INTO a DEFAULT VALUES', 'CREATE INDEX a_trgm ON a USING gin (t gin_trgm_ops)', 'CREATE TABLE "My Schema"."Odd ""name"""("Col" int REFERENCES a(id))',
    'CREATE TABLE parts(d date, v int) PARTITION BY RANGE (d)', "CREATE TABLE parts_26 PARTITION OF parts FOR VALUES FROM ('2026-01-01') TO ('2027-01-01')", "INSERT INTO parts VALUES ('2026-05-05', 1)",
    'CREATE VIEW v AS SELECT id, t FROM a', 'CREATE MATERIALIZED VIEW mv AS SELECT count(*) FROM a', 'CREATE SEQUENCE sq START 41', "SELECT nextval('sq')",
    "CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.t := NEW.t || ';--'; RETURN NEW; END $$", 'CREATE TRIGGER tr BEFORE UPDATE ON a FOR EACH ROW EXECUTE FUNCTION f()',
    'ALTER TABLE a ENABLE ROW LEVEL SECURITY', 'CREATE POLICY pol ON a USING (true)', "SELECT lo_from_bytea(0, 'large')", 'CREATE PUBLICATION pub FOR TABLE a', "COMMENT ON TABLE a IS 'it''s'",
    'GRANT SELECT ON a TO b_app', 'ALTER TABLE parts OWNER TO b_owner', 'GRANT CREATE ON SCHEMA public TO b_app', 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO b_app')
  const rights = () => run(s, name, "SELECT relname, pg_get_userbyid(relowner), relacl::text FROM pg_class WHERE relname IN ('a','parts') UNION ALL SELECT nspname, pg_get_userbyid(nspowner), (SELECT string_agg(x::text, ',' ORDER BY x::text) FROM unnest(nspacl) x) FROM pg_namespace WHERE nspname='public' UNION ALL SELECT 'default', '', defaclacl::text FROM pg_default_acl ORDER BY 1")
  const dump = await save(s, name), had = await rights()
  await restore(s, 'b2', dump)
  alike(same(await save(s, 'b2')), same(dump), 'into an empty database')
  await restore(PG16, 'b16', dump)
  assert.equal((await run(PG16, 'b16', 'SELECT count(*) FROM a'))[0][0], '3001', 'into an older server')
  await assert.rejects(restore(s, name, dump), /already exists/)
  await run(s, name, 'DELETE FROM "My Schema"."Odd ""name"""', 'DELETE FROM a WHERE id < 100', 'CREATE TABLE later(x int)', 'CREATE SCHEMA more', 'DROP VIEW v')
  const { saved } = await restore(s, name, dump, { replace: true })
  alike(same(await save(s, name)), same(dump), 'over itself')
  assert.deepEqual(await rights(), had, 'owners and rights stay')
  assert.match(readFileSync(saved, 'latin1'), /CREATE TABLE public\.later/)
  assert.equal((await run(s, name, 'INSERT INTO a(t) VALUES (1) RETURNING id'))[0][0], '3002', 'counting goes on where it was')
  await run(s, name, 'DELETE FROM a WHERE id = 3002')

  const now = same(await save(s, name)), kept = async (bytes, why, more) => { await assert.rejects(restore(s, name, bytes, more), why); alike(same(await save(s, name)), now) }
  const cut = dump.subarray(0, Math.floor(dump.length / 2))
  await kept(cut, /cut short/, { replace: true })
  await kept(gzipSync(dump).subarray(0, 4000), /damaged|cut short/, { replace: true })
  await kept(Buffer.from('CREATE TABLE half(a int);\nINSERT INTO half VALUES (1);\nSELECT nope;'), /nope.*as it was/, { replace: true })
  await kept(Buffer.from('CREATE TABLE half(a int);\nSELECT nope;'), /nope.*Nothing was changed/)
  await kept(Buffer.from('ALTER TABLE a OWNER TO nobody_here;'), /Users first/)
  await kept(Buffer.from('-- MySQL dump 10\nSELECT 1;'), /MySQL/)
  await kept(inside(s.container, ['pg_dump', '-U', 'postgres', '--create', name]), /own/, { replace: true })
  await assert.rejects(restore(s, 'template1', dump), /belongs to the server/)
  // Another app in the middle of something.
  const other = { ...s, database: 'x' }
  const slow = ask(other, 'query', { database: name, sql: 'BEGIN; SELECT count(*) FROM a; SELECT pg_sleep(80); COMMIT' })
  await new Promise(r => setTimeout(r, 300))
  await assert.rejects(restore(s, name, dump, { replace: true }), /Something else is using/)
  assert.equal((await ask(other, 'cancel', { database: name })).stopped, true, 'DevFlow’s own queries go on'); await slow; await ask(other, 'disconnect')
  alike(same(await save(s, name)), now)

  await restore(s, 'b2', inside(s.container, ['pg_dump', '-U', 'postgres', '-Fc', name]), { replace: true })
  alike(same(await save(s, 'b2')), now, 'pg_dump -Fc')
  await restore(s, 'b2', gzipSync(dump), { replace: true })
  alike(same(await save(s, 'b2')), same(dump), 'compressed')
  const local = { ...s, container: null }
  assert.match((await save(local, name)).toString('latin1'), /dump complete/, 'with this computer’s tools')
  await restore(s, 'b2', await save(local, name), { replace: true })
  alike(same(await save(s, 'b2')), now, 'made by newer tools')
  const table = await save(s, name, { schema: 'My Schema', table: 'Odd "name"' })
  assert.match(table.toString(), /CREATE TABLE "My Schema"\."Odd ""name"""/); assert.doesNotMatch(table.toString(), /public\.parts/)
  assert.doesNotMatch((await save(s, name, { data: false })).toString('latin1'), /^COPY/m)
  for (const n of [name, 'b2']) await ask(s, 'dropDatabase', { name: n })
  await run(s, 'postgres', 'DROP ROLE b_app', 'DROP ROLE b_owner'); clean()
})

for (const s of [MARIA, MYSQL]) {
  test(s.engine === 'mysql' ? 'MySQL' : 'MariaDB', only(s.engine), async () => {
    const name = 'back-up é', q = '`back-up é`'
    await fresh(s, name, 'b2')
    await run(s, null, `ALTER DATABASE ${q} CHARACTER SET latin1 COLLATE latin1_swedish_ci`)
    await run(s, name, "CREATE TABLE a(id int PRIMARY KEY AUTO_INCREMENT, t varchar(90) CHARACTER SET utf8mb4, l varchar(20) CHARACTER SET latin1, b varbinary(20), bi bit(3), j json, n decimal(30,10), at timestamp(6) NULL, up varchar(99) CHARACTER SET utf8mb4 AS (upper(t)) STORED, e enum('x','y'), KEY k(t)) ENGINE=InnoDB",
      `INSERT INTO a(t,l,b,bi,j,n,at,e) VALUES ${Array.from({ length: 2000 }, (_, i) => `('é😀\\n\\'"\\\\ ${i}','é',x'00ff80fe270a0d1a',b'101','{"a": [1, null]}',${i}.0000000001,'2026-01-02 03:04:05.678901','y')`).join(',')}`,
      'CREATE TABLE `odd ``name`(`c c` int, a_id int, CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES a(id))', 'INSERT INTO `odd ``name` VALUES (1, 1)', 'CREATE TABLE stamped(at timestamp NULL)', "INSERT INTO stamped VALUES ('2026-06-01 12:00:00')",
      'CREATE VIEW v AS SELECT id, t FROM a', 'CREATE TRIGGER tr BEFORE INSERT ON a FOR EACH ROW SET NEW.e = \'x\'', "CREATE FUNCTION f() RETURNS varchar(20) DETERMINISTIC RETURN 'USE x;'",
      'CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END', 'CREATE EVENT ev ON SCHEDULE EVERY 1 DAY DO DELETE FROM a WHERE id < 0')
    const dump = await save(s, name), charset = () => run(s, null, `SELECT DEFAULT_CHARACTER_SET_NAME, DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = '${name}'`)
    // Whose database it is shows in how its routines were made, and in nothing else.
    const norm = d => same(d).replace(/^ALTER DATABASE .*$/gm, '')
    const now = norm(dump), was = await charset()
    await run(s, null, 'ALTER DATABASE b2 CHARACTER SET latin1 COLLATE latin1_swedish_ci')
    await restore(s, 'b2', dump)
    alike(norm(await save(s, 'b2')), now, 'into an empty database')
    await run(s, name, 'DELETE FROM `odd ``name`', 'DELETE FROM a WHERE id < 100', 'CREATE TABLE later(x int)')
    const { saved } = await restore(s, name, dump, { replace: true })
    alike(norm(await save(s, name)), now, 'over itself')
    assert.deepEqual(await charset(), was)
    assert.match(readFileSync(saved, 'latin1'), /CREATE TABLE `later`/)
    const kept = async (bytes, why, more = { replace: true }) => { await assert.rejects(restore(s, name, bytes, more), why); alike(norm(await save(s, name)), now) }
    await kept(dump.subarray(0, Math.floor(dump.length / 2)), /cut short/)
    await kept(Buffer.from('CREATE TABLE half(a int);\nSELECT nope;'), /nope.*as it was/)
    await kept(Buffer.from('-- PostgreSQL database dump\nSELECT 1;'), /PostgreSQL/)
    await assert.rejects(restore(s, 'b2', Buffer.from('CREATE TABLE half(a int);\nSELECT nope;')), /What the file did before this stays/)
    await assert.rejects(restore(s, 'mysql', dump), /belongs to the server/)
    const other = { ...s, database: 'x' }
    const slow = ask(other, 'query', { database: name, sql: 'START TRANSACTION; SELECT count(*) FROM a; SELECT SLEEP(80); COMMIT' })
    await new Promise(r => setTimeout(r, 300))
    await assert.rejects(restore(s, name, dump, { replace: true }), /Something else is using/)
    assert.equal((await ask(other, 'cancel', { database: name })).stopped, true, 'DevFlow’s own queries go on'); await slow; await ask(other, 'disconnect')
    alike(norm(await save(s, name)), now)
    // A dump that names its own database goes into the one that was chosen.
    const tool = s.engine === 'mysql' ? 'mysqldump' : 'mariadb-dump', secret = `-p${s.password}`
    const naming = inside(s.container, [tool, '-uroot', secret, '--default-character-set=utf8mb4', '--routines', '--events', '--add-drop-database', '--databases', name])
    await restore(s, 'b2', naming, { replace: true })
    alike(norm(await save(s, 'b2')), now, '--databases, with raw bytes in it')
    alike(norm(await save(s, name)), now)
    await assert.rejects(restore(s, 'b2', inside(s.container, [tool, '-uroot', secret, '--databases', name, 'b2'])), /several databases/)
    await run(s, null, "CREATE USER IF NOT EXISTS b_plain@'%' IDENTIFIED BY 'p'", `GRANT SELECT, SHOW VIEW, LOCK TABLES, TRIGGER ON ${q}.* TO b_plain@'%'`)
    const plain = await backup({ ...s, user: 'b_plain', password: 'p' }, name)
    assert.match(readFileSync(plain.file, 'latin1'), /Dump completed/); assert.match(plain.left ?? '', /events/)
    await run(s, null, "DROP USER b_plain@'%'")
    for (const n of [name, 'b2']) await ask(s, 'dropDatabase', { name: n }); clean()
  })
}

test('MongoDB', only('mongodb'), async () => {
  const s = MONGO, shell = js => inside(s.container, ['mongosh', '-u', 'root', '-p', 'mongopass', '--quiet', '--eval', js]).toString().trim()
  shell(`for (const n of ['b1','b2','b3']) db.getSiblingDB(n).dropDatabase(); const d = db.getSiblingDB('b1');
    d.createCollection('people', { validator: { n: { $exists: false } }, collation: { locale: 'fr' } });
    d.people.insertMany([{ _id: 1, long: Long('9007199254740993'), dec: Decimal128('1.10'), dbl: Double(5), bin: BinData(0, 'AP+A/g=='), at: new Date(5), re: /a.b/i, ts: Timestamp(5, 6), nul: null, min: MinKey(), code: Code('x', { a: 1 }), nan: NaN, order: { '10': 1, '2': [{ b: 1, '1': 2 }], a: 3 }, neg: -0.0 }, { _id: ObjectId() }, { _id: 'é😀' }]);
    d.people.createIndex({ long: -1 }, { unique: true, sparse: true, name: 'by long' }); d.many.insertMany(Array.from({ length: 5000 }, (_, i) => ({ i, pad: 'x'.repeat(200) })));
    d.createCollection('cap', { capped: true, size: 4096 }); d.cap.insertOne({ a: 1 }); d.createCollection('empty'); d.createView('seen', 'people', [{ $match: { _id: 1 } }]);
    d.createCollection('weather', { timeseries: { timeField: 't', metaField: 'm' } }); d.weather.insertMany([{ t: new Date(1), m: 1, v: 2 }, { t: new Date(9e9), m: 2, v: 3 }]);`)
  const state = n => shell(`const d = db.getSiblingDB('${n}'); const out = {}; for (const c of d.getCollectionInfos().filter(c => !/^system/.test(c.name)).sort((a, b) => a.name < b.name ? -1 : 1)) out[c.name] = [c.type, c.options, c.type === 'view' ? 0 : d[c.name].getIndexes()]; EJSON.stringify([out, Object.entries(d.runCommand({ dbHash: 1 }).collections).filter(([n]) => n !== 'system.views'), d.weather.countDocuments(), d.seen.countDocuments()])`)
  const was = state('b1'), dump = await save(s, 'b1')
  assert.match(was, /people/)
  await restore(s, 'b2', dump)
  assert.equal(state('b2'), was, 'into an empty database')
  await assert.rejects(restore(s, 'b1', dump), /already here/)
  shell(`const d = db.getSiblingDB('b1'); d.many.drop(); d.people.deleteOne({ _id: 1 }); d.later.insertOne({})`)
  const { saved } = await restore(s, 'b1', dump, { replace: true })
  assert.equal(state('b1'), was, 'over itself')
  assert.ok(statSync(saved).size > 100)
  const kept = async (bytes, why) => { await assert.rejects(restore(s, 'b1', bytes, { replace: true }), why); assert.equal(state('b1'), was) }
  const { gunzipSync } = await import('node:zlib'), open = gunzipSync(dump), bad = Buffer.from(open)
  bad[bad.indexOf('xxxxxxxx') + 3] = 121
  await kept(open.subarray(0, open.length - 200_000), /cut short/)
  await kept(dump.subarray(0, dump.length - 500), /damaged|cut short/)
  await kept(bad, /damaged/)
  await kept(Buffer.from('SELECT 1'), /mongodump/)
  // mongorestore reads ours, and we read mongodump's.
  const auth = ['-u', 'root', '-p', 'mongopass', '--authenticationDatabase', 'admin']
  inside(s.container, ['mongorestore', ...auth, '--archive', '--gzip', '--nsFrom', 'b1.*', '--nsTo', 'b3.*'], dump)
  assert.equal(state('b3'), was, 'mongorestore')
  await restore(s, 'b3', inside(s.container, ['mongodump', ...auth, '--db', 'b1', '--archive']), { replace: true })
  assert.equal(state('b3'), was, 'mongodump')
  assert.match(gunzipSync(await save(s, 'b1', { table: 'cap' })).toString('latin1'), /cap/)
  for (const n of ['b1', 'b2', 'b3']) await ask(s, 'dropDatabase', { name: n })
  clean()
})
