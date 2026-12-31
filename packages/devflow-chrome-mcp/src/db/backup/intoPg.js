import { tool, pgDatabase, sqlText } from './tools.js'
import { createReadStream, createWriteStream, renameSync } from 'node:fs'
import { lines, MARKS, isUnknownMark } from './lines.js'
import { Readable } from 'node:stream'

/* PostgreSQL: all of it in one transaction, so a failure changes nothing. */

export async function intoPg({ server, database }, file, kind, replace, on) {
  const t = await tool(server, ['psql'])
  if (kind === 'pgdump') {
    const reader = await tool(server, ['pg_restore'])
    await reader.go(['--no-owner', '--no-privileges', '-f', '-'], { input: createReadStream(file), output: createWriteStream(`${file}.sql`, { mode: 0o600 }) })
    renameSync(`${file}.sql`, file)
  }
  const old = parseInt(on.version) < 17
  let after = ''
  if (replace) {
    // Who owned what and who may use it isn't in the file; it is put back on whatever has the same name.
    const dump = await tool(server, ['pg_dump'])
    const now = await dump.go([...dump.signIn, '--schema-only', ...pgDatabase(database)])
    const rights = now.split('\n').filter(l => /^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES) .*;$|^ALTER [A-Z ]+ .* OWNER TO .*;$/.test(l))
    after = rights.map(l => `DO ${sqlText(`BEGIN EXECUTE ${sqlText(l.slice(0, -1))}; EXCEPTION WHEN OTHERS THEN NULL; END`)};\n`).join('')
  }
  const script = async function* (marks) {
    yield `BEGIN;\n${replace ? CLEAR : ''}`

    if (marks && !old) yield* createReadStream(file)
    else yield* lines(file, l => (marks || !MARKS.test(l)) && !(old && /^SET transaction_timeout = /.test(l)))
    yield `\nSET standard_conforming_strings = on;\n${after}COMMIT;\n`
  }
  const go = marks => t.go([...t.signIn, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...pgDatabase(database), '-f', '-'], { input: Readable.from(script(marks), { objectMode: false }) })
  try { await go(true) } catch (error) { if (!isUnknownMark(error)) throw error; await go(false) }
  await on.ask('ANALYZE', database).catch(() => {})
}

/** Empties a PostgreSQL database but keeps the database itself, with its settings and who may connect. */
const CLEAR = `SET LOCAL lock_timeout = '15s';
SET LOCAL client_min_messages = warning;
SET LOCAL standard_conforming_strings = on;
DO $devflow$
DECLARE s record; g record;
BEGIN
  FOR s IN SELECT p.pubname AS name FROM pg_publication p LOOP EXECUTE format('DROP PUBLICATION %I', s.name); END LOOP;
  FOR s IN SELECT e.evtname AS name FROM pg_event_trigger e WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_event_trigger'::regclass AND d.objid = e.oid AND d.deptype = 'e') LOOP EXECUTE format('DROP EVENT TRIGGER %I', s.name); END LOOP;
  PERFORM lo_unlink(l.oid) FROM pg_largeobject_metadata l;
  FOR s IN SELECT n.nspname AS name, n.nspowner AS owner, pg_get_userbyid(n.nspowner) AS owned, coalesce(n.nspacl, acldefault('n', n.nspowner)) AS acl FROM pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_namespace'::regclass AND d.objid = n.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', s.name);
    IF s.name = 'public' THEN
      CREATE SCHEMA public;
      COMMENT ON SCHEMA public IS 'standard public schema';
      FOR g IN SELECT a.privilege_type AS may, a.is_grantable AS pass, CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS who FROM aclexplode(s.acl) a WHERE a.grantee <> s.owner LOOP
        EXECUTE format('GRANT %s ON SCHEMA public TO %s%s', g.may, g.who, CASE WHEN g.pass THEN ' WITH GRANT OPTION' ELSE '' END);
      END LOOP;
      IF s.owned <> current_user THEN EXECUTE format('ALTER SCHEMA public OWNER TO %I', s.owned); END IF;
    END IF;
  END LOOP;
END $devflow$;
SET LOCAL lock_timeout = 0;
`
