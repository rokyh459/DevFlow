import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

/*
 * The packages the app is made of, and what each may import. A package knows only those named here, never one that
 * builds on it: that is what keeps them apart. `npm run check:boundaries` holds everyone to it, and Vite and Vitest
 * find @devflow/<name> through `alias`. A new package goes here, in tsconfig.json's paths and in package.json's workspaces.
 */
export const PACKAGES = {
  core: [],
  ui: ['core'],
  backend: ['core'],
  kit: ['core', 'ui', 'backend'],
  modules: ['core', 'ui', 'backend', 'kit'],
  worker: ['core', 'backend', 'modules'],
  app: ['core', 'ui', 'backend', 'kit', 'modules'],
}
/** The apps start the packages: they may know all of them. */
export const APPS = ['extension', 'desktop', 'mobile']

export const repo = resolve(fileURLToPath(import.meta.url), '../../..')

/** @devflow/core/model/ids is packages/core/src/model/ids. */
export const alias = Object.keys(PACKAGES).map(name => ({ find: new RegExp(`^@devflow/${name}(?=/|$)`), replacement: resolve(repo, 'packages', name, 'src') }))
