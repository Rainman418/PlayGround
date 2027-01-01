import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const docsUrl = 'https://models.ondev.store/8ef0a11593a346d8f6fbdee38dfb8eb82378106ae4fef5b24918e821b4abacba.md'
const limit = 64 * 1024

async function generationDocs(request) {
  try {
    const response = await request(docsUrl, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    const type = response.headers.get('content-type') || ''
    if (response.status !== 200 || /html/i.test(type) || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      return ''
    }
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > limit) return ''
      chunks.push(chunk)
    }
    const markdown = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)).trim()
    if (!markdown || /<!doctype html|<html\b|<head\b|<body\b|^(?:<div|<script)|\x00/i.test(markdown)) return ''
    return markdown
  } catch { return '' }
}

const managed = /<!-- omgithub:(worker|generation-docs):start -->[\s\S]*?<!-- omgithub:\1:end -->/g
const block = (name, content) => `<!-- omgithub:${name}:start -->\n${content}\n<!-- omgithub:${name}:end -->`

export async function installInstructions(env, request = fetch) {
  const dir = join(env.RUNTIME_DIR, '.github/templates')
  const template = file => readFileSync(join(dir, file), 'utf8').trim()
  const base = template('agents.template.md')
  const tags = [...(env.COMMENT_BODY || '').matchAll(/(?:^|[^A-Za-z0-9_])#([A-Za-z0-9_-]+)/g)].map(m => m[1])
  const keys = new Set([...JSON.parse(env.LABELS_JSON || '[]'), ...tags].map(s => s.trim().toLowerCase()))
  if (keys.has('mac')) keys.delete('linux')
  else keys.add('linux')
  const worker = [base]
  if (env.OMGITHUB_HOST === 'colab') {
    worker.push(`## Shared machine\n\n- Another build may run on this machine. Serve the app on port ${env.APP_PORT}, already set as PORT. Leave other ports alone.\n- Keep temporary files in ${env.TMPDIR || '/tmp'}.`)
  }
  const files = readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'agents.template.md').sort()
  for (const file of files) if (keys.has(file.slice(0, -3).toLowerCase())) worker.push(template(file))

  const target = join(env.PROJECT_DIR, 'AGENTS.md')
  const names = readdirSync(env.PROJECT_DIR)
  const custom = []
  for (const name of ['AGENTS.md', 'Agents.md', 'agents.md']) {
    if (!names.includes(name)) continue
    let text = readFileSync(join(env.PROJECT_DIR, name), 'utf8').replace(managed, '').trimEnd()
    // Older checkpoints include an unmarked copy of the base and label templates.
    if (text.startsWith(base)) {
      text = text.slice(base.length)
      for (const file of files) text = text.replace(template(file), '')
      text = text.replace(/## Shared machine\r?\n\r?\n- Another build may run on this machine\.[^\n]*\n- Keep temporary files in [^\n]*/, '').trim()
    }
    if (text && !custom.some(value => value.includes(text))) custom.push(text)
  }
  const parts = [...custom, block('worker', worker.join('\n\n'))]
  if (env.OMG_GENERATION_DOCS_ENABLED !== 'false') {
    const docs = await generationDocs(request)
    if (docs && !custom.some(value => value.includes(docs))) parts.push(block('generation-docs', docs))
  }
  // A case-only rename also normalizes the directory entry on macOS.
  const legacy = names.find(name => name === 'Agents.md' || name === 'agents.md')
  if (legacy && !names.includes('AGENTS.md')) renameSync(join(env.PROJECT_DIR, legacy), target)
  writeFileSync(target, parts.join('\n\n') + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await installInstructions(process.env)
