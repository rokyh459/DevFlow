export async function connect({ host, port, user, password, database }) {
  const { MongoClient, BSON } = await import('mongodb')
  if (!/^[a-zA-Z0-9._-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a MongoDB hostname and port.')
  const client = new MongoClient('mongodb://' + host + ':' + port, {
    ...(user ? { auth: { username: user, password }, authSource: database || 'admin' } : {}),
    serverSelectionTimeoutMS: 8000, maxPoolSize: 2,
  })
  try {
    await client.db('admin').command({ ping: 1 })
  } catch (e) { await client.close(); throw e }
  const { EJSON } = BSON
  const format = v => EJSON.stringify(v, { relaxed: false })
  return {
    version: '',
    close: () => client.close(),
    async databases() {
      const { databases } = await client.db().admin().listDatabases({ nameOnly: true, authorizedDatabases: true })
      return { databases: databases.map(({ name }) => ({ name, size: null, tables: null, encoding: null, system: ['admin','local','config'].includes(name) })) }
    },
    async tables(database) {
      const list = await client.db(database).listCollections({}, { nameOnly: true, authorizedCollections: true }).toArray()
      return { tables: list.map(({ name, type }) => ({ name, kind: type === 'view' ? 'view' : 'table', schema: null, rows: null, size: null, comment: '' })) }
    },
    async documents({ database, table, action, json, offset, documentId: id }) {
      if (!database || !table) throw new Error('Choose a database and collection.')
      const collection = client.db(database).collection(table)
      const doc = EJSON.parse(json, { relaxed: false })
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('Enter a JSON object.')
      if (action === 'find') {
        const docs = await collection.find(doc, { maxTimeMS: 15000, promoteValues: false }).sort({ _id: 1 }).skip(offset || 0).limit(26).toArray()
        return { documents: docs.slice(0, 25).map(d => ({ id: format(d._id), json: format(d) })), more: docs.length > 25 }
      }
      if (action === 'insert') await collection.insertOne(doc)
      else {
        const filter = { _id: { $eq: EJSON.parse(id, { relaxed: false }) } }
        if (action === 'replace') {
          if (format(doc._id) !== id) throw new Error('Keep the original _id.')
          if (!(await collection.replaceOne(filter, doc)).matchedCount) throw new Error('Document no longer exists.')
        } else if (action === 'delete') {
          if (!(await collection.deleteOne(filter)).deletedCount) throw new Error('Document no longer exists.')
        } else throw new Error('Unknown document operation.')
      }
      return { documents: [], more: false }
    },
  }
}
