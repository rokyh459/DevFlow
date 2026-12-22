import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MongoClient, ObjectId, Long } from 'mongodb'
import { handleDb, closeAll } from '../src/db/index.js'

test('MongoDB keeps BSON ids and large numbers through the document editor', async t => {
  const server = { engine: 'mongodb', host: 'localhost', port: 27017, user: 'editor', database: 'users' }
  const original = { _id: new ObjectId(), value: Long.fromString('9007199254740993') }
  const docs = [original]
  const collection = {
    find: () => ({ sort() { return this }, skip() { return this }, limit() { return this }, toArray: () => docs }),
    estimatedDocumentCount: async () => docs.length,
    insertOne(doc) { docs.push(doc) },
    replaceOne(filter, doc) {
      assert.ok(filter._id.$eq.equals(original._id))
      docs[0] = doc
      return { matchedCount: 1 }
    },
    deleteOne(filter) {
      assert.ok(filter._id.$eq.equals(original._id))
      docs.shift()
      return { deletedCount: 1 }
    },
  }
  t.mock.method(MongoClient.prototype, 'db', function () {
    assert.equal(this.options.credentials.source, 'users')
    return { command: () => ({}), collection: () => collection }
  })
  const run = (action, json = '{}', documentId) => handleDb({ op: 'documents', server, database: 'app', table: 'items', action, json, documentId, id: 'db123' })
  try {
    const [row] = (await run('find')).documents
    await assert.rejects(run('replace', '{}', row.id), /original _id/)
    await run('replace', row.json, row.id)
    assert.equal(docs[0].value.toString(), '9007199254740993')
    await run('insert', '{"name":"Ada"}')
    await run('delete', '{}', row.id)
    assert.deepEqual(docs, [{ name: 'Ada' }])
  } finally { closeAll() }
})
