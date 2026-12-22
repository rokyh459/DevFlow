/** An open, checked connection. */
export async function open({ host, port, user, password, database, tls, srv }) {
  const { MongoClient, BSON } = await import('mongodb')
  if (!/^[a-zA-Z0-9._-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a MongoDB hostname and port.')
  const client = new MongoClient(srv ? 'mongodb+srv://' + host : 'mongodb://' + host + ':' + port, {
    ...(tls ? { tls: true, tlsAllowInvalidCertificates: tls !== 'verify' } : {}), ...(srv ? {} : { directConnection: true }),
    ...(user ? { auth: { username: user, password }, authSource: database || 'admin' } : {}),
    serverSelectionTimeoutMS: 8000, maxPoolSize: 2,
  })
  try {
    await client.db('admin').command({ ping: 1 })
  } catch (e) { await client.close(); throw e }
  return { client, BSON }
}

export async function connect(server) {
  const { client, BSON } = await open(server)
  const { EJSON } = BSON
  let info = null
  try { info = await client.db('admin').command({ buildInfo: 1 }) } catch { /* not allowed to ask */ }
  const parse = (json, what) => {
    let v
    try { v = EJSON.parse(json?.trim() || '{}', { relaxed: false }) } catch (e) { throw new Error(`${what} is not valid JSON: ${e.message}`) }
    return v
  }
  const format = v => EJSON.stringify(v, { relaxed: false })
  return {
    version: info?.version ?? '',
    close: () => client.close(),
    async databases() {
      const { databases } = await client.db().admin().listDatabases({ authorizedDatabases: true })
      return { databases: databases.map(({ name, sizeOnDisk }) => ({ name, size: sizeOnDisk ?? null, tables: null, encoding: null, system: ['admin','local','config'].includes(name) })) }
    },
    async tables(database) {
      const list = await client.db(database).listCollections({}, { nameOnly: true, authorizedCollections: true }).toArray()
      const tables = await Promise.all(list.map(async ({ name, type }) => {
        const [stats] = type === 'view' ? [] : await client.db(database).collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray().catch(() => [])
        return { name, kind: type === 'view' ? 'view' : 'table', schema: null, rows: stats?.storageStats?.count ?? null, size: stats?.storageStats ? Number(stats.storageStats.storageSize) + Number(stats.storageStats.totalIndexSize) : null, comment: '' }
      }))
      return { tables: tables.sort((a, b) => a.name.localeCompare(b.name)) }
    },
    /** Collections, databases and indexes: made and dropped. */
    async manage({ database, table, action, name, json, unique }) {
      const base = client.db(database)
      if (action === 'createCollection') await base.createCollection(name)
      else if (action === 'renameCollection') await base.collection(table).rename(name)
      else if (action === 'dropCollection') await base.collection(table).drop()
      else if (action === 'dropDatabase') await base.dropDatabase()
      else if (action === 'indexes') return { indexes: (await base.collection(table).indexes()).map(i => ({ name: i.name, unique: !!i.unique, primary: i.name === '_id_', definition: JSON.stringify(i.key) })) }
      else if (action === 'createIndex') await base.collection(table).createIndex(parse(json, 'The index'), { unique: !!unique, ...(name ? { name } : {}) })
      else if (action === 'dropIndex') await base.collection(table).dropIndex(name)
      else throw new Error('Unknown collection operation. Update the helper.')
      return {}
    },
    async documents({ database, table, action, json, offset, documentId: id, sort, projection }) {
      if (!database || !table) throw new Error('Choose a database and collection.')
      const collection = client.db(database).collection(table)
      if (action === 'aggregate') {
        const stages = parse(json, 'The pipeline')
        if (!Array.isArray(stages)) throw new Error('Write the pipeline as a JSON array of stages.')
        const docs = await collection.aggregate(stages, { maxTimeMS: 60000, promoteValues: false }).limit(201).toArray()
        return { documents: docs.slice(0, 200).map(d => ({ id: null, json: format(d) })), more: docs.length > 200, total: null }
      }
      const doc = parse(json, 'The JSON')
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('Enter a JSON object.')
      if (action === 'find') {
        const docs = await collection.find(doc, { maxTimeMS: 30000, promoteValues: false, projection: parse(projection, 'The projection') }).sort(sort?.trim() ? parse(sort, 'The sort') : { _id: 1 }).skip(offset || 0).limit(26).toArray()
        return { documents: docs.slice(0, 25).map(d => ({ id: d._id === undefined ? null : format(d._id), json: format(d) })), more: docs.length > 25,
          total: await (Object.keys(doc).length ? collection.countDocuments(doc, { maxTimeMS: 5000 }) : collection.estimatedDocumentCount()).catch(() => null) }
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
