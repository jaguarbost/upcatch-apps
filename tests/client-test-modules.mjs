import { readFile } from 'node:fs/promises'
import ts from 'typescript'
export async function clientModule(path) {
  const exports = {}
  new Function('exports', ts.transpileModule(await readFile(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(exports)
  return exports
}
export const networkWork = await clientModule('lib/network-work.ts')
export const messageDelivery = await clientModule('lib/message-delivery.ts')
