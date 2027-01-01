import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

export const isDeepSeek = model => typeof model === 'string' && /^(?:deepseek\/|[^/]+\/(?:[^/]+\/)*deepseek(?:[-.:/]|$))/i.test(model)

// The CLI can run many provider requests per execution. Only count primary
// traffic for the exact CLI session and model, never titles or helper calls.
export async function observeDeepSeek(session, directory) {
  if (!directory) return
  function record(event, status) {
    try {
      const model = event.model.providerID + '/' + event.model.id
      if (event.kind !== 'primary' || !isDeepSeek(model)) return
      const host = new URL(event.request.url).hostname
      appendFileSync(join(directory, 'deepseek-http.ndjson'), JSON.stringify([event.sessionID, model, host, status]) + '\n')
    } catch { /* Optional observations must not change request handling. */ }
  }
  await session.hook('http.request', event => record(event, null))
  await session.hook('http.response', event => record(event, event.response.status))
}
