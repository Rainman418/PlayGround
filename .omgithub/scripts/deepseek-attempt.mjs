import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepSeek } from './opencode-plugins/fusion-policy/deepseek.mjs'

function read(file) {
  try { return readFileSync(file, 'utf8').trim() } catch { return null }
}

// Capture the live server's route, not the requested route. A failed WARP
// setup, subsequent models and tunnel retries can all use different exits.
export function beginDeepSeek({ directory, env, model, started, warpStarted }) {
  if (!isDeepSeek(model)) return
  const proxy = read(join(directory, 'opencode-proxy'))
  const mux = name => proxy === 'http://127.0.0.1:' + read(join(env.RUNNER_TEMP || '/tmp', name, 'mux.port'))
  const direct = proxy === '' || (!warpStarted && (mux('egress-mux') || mux('egress-mux-lazy')))
  const warp = Boolean(proxy && warpStarted)
  const ip = read(join(directory, warp ? 'warp-ip' : 'direct-ip'))
  const file = join(directory, 'deepseek-http.ndjson')
  let ready = false
  try { writeFileSync(file, ''); ready = true } catch {}
  return (session, failure) => {
    const result = { started_at: started }
    if (Number(failure?.status) === 429 && !/Fusion|Copilot/i.test(failure.message || '')) result.http_429 = true
    const requests = [], responses = []
    const observations = session && ready ? read(file) : ''
    for (const line of (observations || '').split('\n')) {
      if (!line) continue
      try {
        const [id, name, host, status] = JSON.parse(line)
        if (session !== id || model !== name) continue
        if (status === null) requests.push(host)
        else responses.push(status)
      } catch { return result }
    }
    if (requests.length) result.requests = requests.length
    if (responses.includes(429)) result.http_429 = true
    else if (requests.length && responses.length === requests.length) result.http_429 ??= false
    // Phone-only destinations and relay providers do not share the worker's IP.
    const knownRoute = requests.length
      ? requests.every(host => host === 'models.opencode.ai' || host === 'api.deepseek.com')
      : model.startsWith('opencode/')
    if (knownRoute && (direct || warp)) {
      result.egress = direct ? 'direct' : 'warp'
      if (ip) result.ip = ip
    }
    return result
  }
}
