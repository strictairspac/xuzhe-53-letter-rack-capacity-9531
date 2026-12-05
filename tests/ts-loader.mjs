// 仅用于 Node 测试：源码面向 Vite 使用无扩展名 ESM 导入，这里补上 .ts 解析。
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[cm]?[a-z]+$/i.test(specifier)) {
    const candidate = new URL(specifier + '.ts', context.parentURL)
    if (existsSync(fileURLToPath(candidate))) return nextResolve(specifier + '.ts', context)
  }
  return nextResolve(specifier, context)
}
