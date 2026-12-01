// Claude through Claude Code on this PC, signed in with your Claude subscription, instead of an API key (the same way
// Praxis does it). Arete runs `claude -p` with no tools, no project files and a JSON schema, and reads the structured
// answer. Started without a shell, so nothing passed to it can be read as a command.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as v from 'valibot'
import { ClaudeCodeOutput } from '../shared/claudeAnswers.ts'

export interface ClaudeCodeStatus {
  installed: boolean
  loggedIn: boolean
  version: string
}

interface Launcher {
  cmd: string
  pre: string[]
}

const isWin = process.platform === 'win32'
const exists = (p: string) => {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

/** Every place `claude` might be: PATH, then the usual install folders (Arete may have started before PATH changed). */
function candidates(): string[] {
  const home = os.homedir()
  const dirs = (process.env['PATH'] || '').split(path.delimiter).filter(Boolean)
  dirs.push(path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'))
  if (isWin && process.env['APPDATA']) dirs.push(path.join(process.env['APPDATA'], 'npm'))
  if (isWin && process.env['LOCALAPPDATA']) {
    const winget = path.join(process.env['LOCALAPPDATA'], 'Microsoft', 'WinGet')
    dirs.push(path.join(winget, 'Links'))
    try {
      for (const d of fs.readdirSync(path.join(winget, 'Packages')))
        if (/^Anthropic\.ClaudeCode/i.test(d)) dirs.push(path.join(winget, 'Packages', d))
    } catch {
      // no WinGet packages
    }
  }
  const names = isWin ? ['claude.exe', 'claude.cmd'] : ['claude']
  const out: string[] = []
  for (const d of dirs) for (const n of names) {
    const p = path.join(d, n)
    if (exists(p) && !out.includes(p)) out.push(p)
  }
  return out
}

function launcher(): Launcher | null {
  const forced = process.env['ARETE_CLAUDE_BIN'] // tests (and unusual installs) can point at a specific binary
  if (forced) return exists(forced) ? { cmd: forced, pre: [] } : null
  for (const p of candidates()) {
    if (!p.endsWith('.cmd')) return { cmd: p, pre: [] }
    // npm's Windows shim: run the script it points at with Node directly.
    try {
      const m = fs.readFileSync(p, 'utf8').match(/"%~?dp0%?\\([^"]+\.js)"/i)
      const script = m && path.join(path.dirname(p), m[1])
      if (script && exists(script)) return { cmd: 'node', pre: [script] }
    } catch {
      // try the next one
    }
  }
  return null
}

function run(l: Launcher, args: string[], input: string, timeoutMs: number): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    // An API key in the environment would make Claude Code bill the API instead of the subscription.
    const env = { ...process.env }
    delete env['ANTHROPIC_API_KEY']
    delete env['ANTHROPIC_AUTH_TOKEN']
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'arete-claude-')) // empty folder: no project files or settings
    const child = spawn(l.cmd, [...l.pre, ...args], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Claude took too long to answer. Try again.'))
    }, timeoutMs)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(new Error(`Couldn't start Claude Code: ${e.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      fs.rm(cwd, { recursive: true, force: true }, () => undefined)
      resolve({ code: code ?? 1, out, err })
    })
    child.stdin.end(input)
  })
}

let cache: { at: number; status: ClaudeCodeStatus } | null = null

/** Claude Code's JSON output, read without assuming its shape: not JSON, null or a list all read as nothing. */
export function outputOf(text: string): v.InferOutput<typeof ClaudeCodeOutput> {
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    // not JSON
  }
  const r = v.safeParse(ClaudeCodeOutput, json && typeof json === 'object' && !Array.isArray(json) ? json : {})
  return r.success ? r.output : {}
}

/** Is Claude Code installed and signed in? (Cached for 5 minutes.) */
export async function claudeCodeStatus(fresh = false): Promise<ClaudeCodeStatus> {
  if (!fresh && cache && Date.now() - cache.at < 5 * 60_000) return cache.status
  const l = launcher()
  const status: ClaudeCodeStatus = { installed: !!l, loggedIn: false, version: '' }
  if (l) {
    try {
      const v = await run(l, ['--version'], '', 20_000)
      status.version = (v.out.match(/\d+\.\d+\.\d+/) || [''])[0]
      const a = await run(l, ['auth', 'status'], '', 20_000)
      const j = outputOf(a.out.trim())
      status.loggedIn = a.code === 0 && (j.authMethod ?? 'unknown') !== 'none'
    } catch {
      // installed, but couldn't tell: treat as not signed in
    }
  }
  cache = { at: Date.now(), status }
  return status
}

/** One structured answer from Claude via Claude Code. */
export async function askClaudeCode(system: string, user: string, schema: object): Promise<Record<string, unknown>> {
  const l = launcher()
  if (!l) throw new Error("Claude Code isn't installed on this PC.")
  const sysFile = path.join(os.tmpdir(), `arete-system-${process.pid}-${Date.now()}.txt`)
  fs.writeFileSync(sysFile, system)
  try {
    const r = await run(
      l,
      [
        '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
        '--system-prompt-file', sysFile,
        '--model', process.env['ARETE_CLI_MODEL'] || 'sonnet',
        '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--disable-slash-commands',
        '--no-session-persistence', '--max-turns', '4'
      ],
      user,
      120_000
    )
    const j = outputOf(r.out.trim().split('\n').filter(Boolean).pop() || '')
    if (j.structured_output) return j.structured_output
    const msg = String(j.result || r.err || r.out || '').trim()
    if (/log ?in|logged in|authenticat|\/login/i.test(msg)) {
      cache = null
      throw new Error("Claude Code isn't signed in. Open a terminal, run `claude`, and sign in with your Claude account.")
    }
    if (/limit|usage|credit/i.test(msg)) throw new Error(`Claude Code says: ${msg.slice(0, 200)}`)
    throw new Error(msg ? `Claude Code couldn't do that: ${msg.slice(0, 240)}` : `Claude Code exited without an answer (code ${r.code}).`)
  } finally {
    fs.rm(sysFile, { force: true }, () => undefined)
  }
}
