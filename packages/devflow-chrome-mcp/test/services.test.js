import { test } from 'node:test'
import assert from 'node:assert/strict'
import { credentials, dockerState, fromContainer, imageKind } from '../src/db/discover.js'
import { changeSql } from '../src/db/admin.js'
import { handleDb } from '../src/db/index.js'
import { whereSql } from '../src/db/where.js'
import { encodeCommand, parseReply } from '../src/db/redis.js'
import { presign } from '../src/db/s3.js'
import { mysqlName, mysqlValue } from '../src/db/mysql.js'
import { pgName, pgValue } from '../src/db/pg.js'

const pg = { name: pgName, value: pgValue }, my = { name: mysqlName, value: mysqlValue }

test('images are told apart, and the tools around a server are not one', () => {
  for (const [image, engine] of [['postgres:17', 'postgres'], ['pgvector/pgvector:pg17', 'postgres'], ['mariadb:11', 'mariadb'], ['valkey/valkey:8', 'redis'], ['mongo:7', 'mongodb'], ['rustfs/rustfs:1.1.0', 's3'], ['minio/minio', 's3']]) assert.equal(imageKind(image)?.engine, engine, image)
  for (const image of ['prometheuscommunity/postgres-exporter', 'edoburu/pgbouncer', 'bitnamilegacy/minio-client', 'minio/mc:latest', 'mongo-express', 'rediscommander/redis-commander', 'dpage/pgadmin4', 'nginx']) assert.equal(imageKind(image), undefined, image)
})

test('a container’s sign-in is read from its environment or its command', () => {
  assert.equal(credentials('redis', {}, 'redis-server --requirepass s3cret --appendonly yes').password, 's3cret')
  assert.equal(credentials('redis', { REDIS_PASSWORD: 'env' }, 'sh -c redis-server --requirepass "$REDIS_PASSWORD"').password, 'env')
  assert.deepEqual(credentials('s3', { MINIO_ROOT_USER: 'a', MINIO_ROOT_PASSWORD: 'b' }), { user: 'a', password: 'b', database: 'us-east-1' })
  assert.deepEqual(credentials('mongodb', { MONGO_INITDB_ROOT_USERNAME: 'root', MONGO_INITDB_ROOT_PASSWORD: 'x' }), { user: 'root', password: 'x', database: '' })
  assert.equal(credentials('mysql', { MYSQL_ROOT_PASSWORD: 'r', MYSQL_USER: 'app', MYSQL_PASSWORD: 'p' }).user, 'root')
})

test('a container that publishes no port is reached at its own address, on Linux', () => {
  const c = { Name: '/cache', Config: { Image: 'redis:7', Env: [] }, State: { Running: true }, NetworkSettings: { Ports: { '6379/tcp': null }, Networks: { app: { IPAddress: '172.18.0.4' } } } }
  assert.deepEqual([fromContainer(c, 'linux').host, fromContainer(c, 'linux').port], ['172.18.0.4', 6379])
  assert.equal(fromContainer(c, 'darwin').port, null)
})

test('Redis replies are read whole, in order, and only once all of it is there', () => {
  assert.equal(encodeCommand(['SET', 'k', 'é']).toString(), '*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$2\r\né\r\n')
  const reply = Buffer.from('*4\r\n$2\r\nhi\r\n:42\r\n$-1\r\n*1\r\n-ERR no\r\n+OK\r\n')
  assert.deepEqual(parseReply(reply), { message: ['hi', 42, null, [{ error: 'ERR no' }]], used: reply.length - 5 })
  for (let i = 0; i < reply.length - 5; i++) assert.equal(parseReply(reply.subarray(0, i)), null)
})

test('a link to an object is signed as Amazon’s documentation has it', () => {
  const url = presign({ host: 's3.amazonaws.com', port: 443, tls: 'verify', user: 'AKIAIOSFODNN7EXAMPLE', password: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', database: 'us-east-1' }, { bucket: 'examplebucket', key: 'test.txt', expires: 86400, now: new Date('2013-05-24T00:00:00Z') })
  assert.match(url, /^https:\/\/examplebucket\.s3\.amazonaws\.com\/test\.txt\?/)
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/)
})

test('filters quote what they are given', () => {
  assert.equal(whereSql('postgres', pg, [{ column: 'a"b', op: 'eq', value: "x' OR 1=1" }]), ` WHERE "a""b" = 'x'' OR 1=1'`)
  assert.equal(whereSql('postgres', pg, [{ column: 'n', op: 'has', value: '50%' }, { column: 'd', op: 'null' }]), ` WHERE "n"::text ILIKE '%50\\%%' AND "d" IS NULL`)
  assert.equal(whereSql('mysql', my, []), '')
  assert.throws(() => whereSql('mysql', my, [{ column: 'a', op: '; DROP' }]))
})

test('a change to a table is written in the engine’s own SQL', () => {
  const ref = (s, t) => `${pgName(s)}.${pgName(t)}`
  assert.deepEqual(changeSql('postgres', pg, ref, { action: 'changeColumn', schema: 'public', table: 't', was: { name: 'a', type: 'text', nullable: true, default: null }, column: { name: 'b', type: 'integer', nullable: false, default: '0' } }),
    ['ALTER TABLE "public"."t" ALTER COLUMN "a" TYPE integer USING "a"::integer, ALTER COLUMN "a" SET DEFAULT 0, ALTER COLUMN "a" SET NOT NULL', 'ALTER TABLE "public"."t" RENAME COLUMN "a" TO "b"'])
  assert.throws(() => changeSql('sqlite', pg, ref, { action: 'addForeignKey', schema: 'm', table: 't' }), /SQLite can't/)
})

test('a read-only connection refuses changes before the server is asked', async () => {
  const at = engine => ({ engine, host: '127.0.0.1', port: 1, readOnly: true })
  await assert.rejects(handleDb({ op: 'dropTable', server: at('postgres'), table: 't' }), /read-only/)
  await assert.rejects(handleDb({ op: 's3.delete', server: at('s3'), bucket: 'b', keys: ['k'] }), /read-only/)
  await assert.rejects(handleDb({ op: 'documents', server: at('mongodb'), action: 'aggregate', json: '[{"$out":"x"}]' }), /read-only/)
  await assert.rejects(handleDb({ op: 'constructor', server: at('s3') }), /Unknown database request/)
})

test('Docker that is installed but not running is told apart from no Docker', () => {
  const failed = new Error('exit 1')
  assert.equal(dockerState(null), 'on')
  assert.equal(dockerState(failed, 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?'), 'off')
  assert.equal(dockerState(failed, 'failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running'), 'off')
  assert.equal(dockerState(failed, 'permission denied while trying to connect to the Docker daemon socket'), 'none')
  assert.equal(dockerState(Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' })), 'none')
})
