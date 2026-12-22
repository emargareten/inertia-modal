import path from 'node:path'

const file = (name) => path.join(import.meta.dirname, '../database', `${name}.sqlite`)

/**
 * Every worker has a server with a database of its own, so that tests can run at the same time.
 */
export const servers = Array.from({ length: 4 }, (_, index) => ({
  port: 8200 + index,
  database: file(`test-${index + 1}`),
}))

/**
 * The sample data that every test starts with.
 */
export const sampleData = file('test-sample')
