/**
 * DSH-side auto-update service for dsh-optimizer.
 *
 * The installed plugin is normally a link to a local checkout. DSH's official
 * updateBundle() only replaces registry/git installations, so the link path is
 * updated here from the repository's codeload tarball, with validation and a
 * per-file backup. Registry installs still use DSH's own plugin manager.
 */
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../src/client/version.js'
import {
  ARCHIVE_URL, DEFAULT_UPDATE_PREFS, MAX_ARCHIVE_BYTES, PACKAGE_URL, PLUGIN_NAME, REPO_URL,
  UPDATE_INTERVAL_OPTIONS, compareVersions, extractArchiveFiles, sanitizePersistedUpdate,
  sanitizeUpdatePrefs, validateReleaseFiles,
} from './update-core.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API_MARKER = '/dsh-optimizer/api/update'
const MAX_REQUEST_BYTES = 16 * 1024
const USER_AGENT = `dsh-optimizer/${VERSION} (auto-update)`

function messageOf(error) {
  let message = String(error?.message ?? error ?? '未知错误')
  const detail = error?.cause?.code ?? error?.cause?.message
  if (detail && !message.includes(String(detail))) message += ` (${detail})`
  return message.replace(/\s+/g, ' ').slice(0, 400)
}

function timeoutSignal(ms) {
  try { return AbortSignal.timeout(ms) } catch { return undefined }
}

/** Read just the latest package manifest from GitHub's raw main branch. */
export async function fetchLatestVersion(fetchImpl = globalThis.fetch, timeoutMs = 10000) {
  if (typeof fetchImpl !== 'function') throw new Error('当前运行时没有 fetch，无法检查更新')
  const response = await fetchImpl(PACKAGE_URL, {
    headers: { accept: 'application/json', 'user-agent': USER_AGENT },
    redirect: 'follow',
    signal: timeoutSignal(timeoutMs),
  })
  if (!response?.ok) throw new Error(`更新清单请求失败（HTTP ${response?.status ?? '未知'}）`)
  let manifest
  try { manifest = await response.json() } catch { throw new Error('更新清单不是有效的 JSON') }
  const version = String(manifest?.version ?? '').trim()
  if (manifest?.name !== PLUGIN_NAME || compareVersions(version, version) !== 0) {
    throw new Error('更新清单不属于有效的 dsh-optimizer 版本')
  }
  return version
}

function readJsonFile(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback }
}

function writeJsonFile(file, value) {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  try {
    renameSync(temp, file)
  } catch {
    // Some Windows handles do not allow rename-over-existing; a direct write
    // is fine for this tiny prefs file and still leaves valid JSON.
    writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
    try { rmSync(temp, { force: true }) } catch { /* best effort */ }
  }
}

function safeInstallFiles(root, files, backupDir) {
  const resolvedRoot = path.resolve(root)
  const records = []
  mkdirSync(backupDir, { recursive: true })
  try {
    for (const [relative, data] of files) {
      const target = path.resolve(resolvedRoot, relative)
      if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
        throw new Error(`拒绝越界写入：${relative}`)
      }
      const existed = existsSync(target)
      const backup = path.join(backupDir, relative)
      if (existed) {
        mkdirSync(path.dirname(backup), { recursive: true })
        copyFileSync(target, backup)
      }
      records.push({ relative, target, backup, existed })
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, data)
    }
    const manifest = JSON.parse(readFileSync(path.join(resolvedRoot, 'package.json'), 'utf8'))
    if (manifest.name !== PLUGIN_NAME) throw new Error('安装目录不是 dsh-optimizer')
    return records
  } catch (error) {
    for (const record of records.reverse()) {
      try {
        if (record.existed) copyFileSync(record.backup, record.target)
        else rmSync(record.target, { force: true })
      } catch { /* keep restoring the remaining files */ }
    }
    throw error
  }
}

/**
 * Create the updater. Dependencies are injected so the complete install path
 * (prefs, checks, archive validation, backup restore, reload) is testable.
 */
export function createUpdateService(options = {}) {
  const env = options.env ?? process.env
  const dshHome = options.dshHome ?? env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
  const prefsFile = options.prefsFile ?? path.join(dshHome, PLUGIN_NAME, 'update.json')
  const backupRoot = options.backupRoot ?? path.join(dshHome, PLUGIN_NAME, 'backups')
  const installRoot = options.installDir ?? ROOT
  const fetchImpl = options.fetch ?? globalThis.fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? 10000
  const startupDelayMs = options.startupDelayMs ?? 20000
  const reloadDelayMs = options.reloadDelayMs ?? 600
  const currentVersion = options.currentVersion ?? VERSION
  const getManager = () => {
    if ('manager' in options) return options.manager
    try { return options.ctx?.get?.('pluginManager') ?? null } catch { return null }
  }

  let saved = sanitizePersistedUpdate(readJsonFile(prefsFile, null))
  let prefs = sanitizeUpdatePrefs(saved)
  let disposed = false
  let timer = null
  let reloadTimer = null
  let checkTask = null
  let installTask = null
  const state = {
    status: saved.lastInstalled?.version === currentVersion ? 'updated' : 'idle',
    latestVersion: null,
    updateAvailable: false,
    error: null,
    checkedAt: saved.lastCheckAt,
    nextCheckAt: null,
    lastInstalled: saved.lastInstalled,
    backupDir: null,
  }

  function persist() {
    saved = sanitizePersistedUpdate({ ...saved, ...prefs })
    writeJsonFile(prefsFile, saved)
  }

  function snapshot(settled = false) {
    return {
      currentVersion,
      latestVersion: state.latestVersion,
      updateAvailable: state.updateAvailable,
      status: state.status,
      error: state.error,
      checkedAt: state.checkedAt,
      nextCheckAt: state.nextCheckAt,
      autoUpdate: prefs.autoUpdate,
      intervalMinutes: prefs.intervalMinutes,
      intervalOptions: [...UPDATE_INTERVAL_OPTIONS],
      busy: settled ? false : Boolean(checkTask || installTask),
      lastInstalled: state.lastInstalled,
      backupDir: state.backupDir,
      repoUrl: REPO_URL,
    }
  }

  function clearTimer() {
    if (timer) clearTimeout(timer)
    timer = null
    state.nextCheckAt = null
  }

  function scheduleNext() {
    clearTimer()
    if (disposed || !prefs.autoUpdate) return
    const intervalMs = prefs.intervalMinutes * 60 * 1000
    // First run: check once shortly after DSH starts. Later runs: respect the
    // user's interval even across restarts, but never fire during the brief
    // startup settle window.
    const delay = saved.lastCheckAt === null
      ? startupDelayMs
      : Math.max(startupDelayMs, saved.lastCheckAt + intervalMs - now())
    state.nextCheckAt = now() + delay
    timer = setTimeout(() => {
      timer = null
      if (!disposed && prefs.autoUpdate) void checkNow({ install: true })
    }, delay)
    timer.unref?.()
  }

  async function detectInstallMode() {
    const manager = await getManager()
    if (manager?.listBundles) {
      const listed = await manager.listBundles({ names: [PLUGIN_NAME] })
      const bundle = (Array.isArray(listed) ? listed : []).find((item) => item?.name === PLUGIN_NAME)
      if (bundle?.source && /^(link|file):/.test(bundle.source)) {
        return { mode: 'local', manager }
      }
      if (bundle?.update === 'registry' && typeof manager.updateBundle === 'function') {
        return { mode: 'registry', manager }
      }
      if (bundle?.update === 'git') return { mode: 'unsupported', manager }
    } else if (options.installDir) {
      return { mode: 'local', manager: null }
    }
    return { mode: 'unsupported', manager }
  }

  function markInstalled(version) {
    state.latestVersion = version
    state.updateAvailable = false
    state.lastInstalled = { version, at: now() }
    saved = sanitizePersistedUpdate({ ...saved, lastInstalled: state.lastInstalled })
    persist()
  }

  function scheduleReload() {
    if (disposed) return
    if (reloadTimer) clearTimeout(reloadTimer)
    reloadTimer = setTimeout(() => {
      reloadTimer = null
      void (async () => {
        const manager = await getManager()
        if (typeof manager?.listPlugins !== 'function' || typeof manager.setPluginEnabled !== 'function') {
          state.status = 'restart-required'
          state.error = '更新已写入，但当前宿主没有提供插件管理器；请重启 DSH 完成载入。'
          return
        }
        let row
        try {
          const rows = await manager.listPlugins()
          row = rows.find((item) => item.moduleName === PLUGIN_NAME) ?? rows.find((item) => item.name === PLUGIN_NAME)
          if (!row?.entryId) {
            state.status = 'restart-required'
            state.error = '更新已写入，但没有找到正在运行的本插件条目；请重启 DSH 完成载入。'
            return
          }
          // Asking for the already-enabled state is DSH's documented
          // recomposition path for a locally linked package after its files
          // changed. Calling false here would unnecessarily remove the
          // working client for a moment, and the true call may run after this
          // old plugin instance has already been disposed.
          const result = await manager.setPluginEnabled(row.entryId, true)
          if (result?.application === 'restart-required') {
            state.status = 'restart-required'
          } else if (result?.application === 'failed' || result?.application === 'overridden' || result?.application === 'cancelled') {
            state.status = 'restart-required'
            state.error = `更新已写入，但自动重新载入未生效：${result?.error?.diagnostic ?? result?.application}。请重启 DSH。`
          }
        } catch (error) {
          state.status = 'restart-required'
          state.error = `更新已写入，但自动重新载入失败：${messageOf(error)}。请重启 DSH。`
        }
      })()
    }, reloadDelayMs)
    reloadTimer.unref?.()
  }

  async function installVersion(version) {
    if (installTask) return installTask
    installTask = (async () => {
      state.status = 'installing'
      state.error = null
      try {
        const target = await detectInstallMode()
        if (target.mode === 'registry') {
          const update = await target.manager.updateBundle(PLUGIN_NAME, version)
          const result = update?.result
          if (!result || result.application === 'failed' || result.application === 'cancelled' || result.application === 'overridden') {
            throw new Error(`DSH 插件管理器未能更新：${result?.error?.diagnostic ?? result?.error?.code ?? result?.application ?? update?.step ?? '无结果'}`)
          }
          markInstalled(version)
          state.status = result.application === 'restart-required' ? 'restart-required' : 'updated'
          scheduleReload()
          return snapshot(true)
        }
        if (target.mode !== 'local') {
          throw new Error('当前安装方式不支持插件内自动安装；请在 DSH 插件管理器中手动更新')
        }
        const response = await fetchImpl(ARCHIVE_URL, {
          headers: { accept: 'application/gzip', 'user-agent': USER_AGENT },
          redirect: 'follow',
          signal: timeoutSignal(timeoutMs),
        })
        if (!response?.ok) throw new Error(`更新包下载失败（HTTP ${response?.status ?? '未知'}）`)
        const announced = Number(response.headers?.get?.('content-length') ?? 0)
        if (announced > MAX_ARCHIVE_BYTES) throw new Error('更新包超过安全大小限制')
        const archive = Buffer.from(await response.arrayBuffer())
        if (archive.length > MAX_ARCHIVE_BYTES) throw new Error('更新包超过安全大小限制')
        const files = extractArchiveFiles(archive)
        validateReleaseFiles(files, version)
        const slug = new Date(now()).toISOString().replace(/[:.]/g, '-')
        const stamp = `${slug}-${process.pid}`
        let nonce = 0
        while (existsSync(path.join(backupRoot, `${version}-${stamp}${nonce ? `-${nonce}` : ''}`))) nonce++
        const backupDir = path.join(backupRoot, `${version}-${stamp}${nonce ? `-${nonce}` : ''}`)
        safeInstallFiles(installRoot, files, backupDir)
        markInstalled(version)
        state.backupDir = backupDir
        state.status = 'updated'
        scheduleReload()
        return snapshot()
      } catch (error) {
        state.status = 'error'
        state.error = messageOf(error)
        return snapshot()
      } finally {
        installTask = null
        scheduleNext()
      }
    })()
    return installTask
  }

  function checkNow({ install = false } = {}) {
    if (checkTask) return checkTask
    let finish
    const task = new Promise((resolve) => { finish = resolve })
    checkTask = task
    void (async () => {
      try {
        clearTimer()
        state.status = 'checking'
        state.error = null
        // Record the attempt, not just successful replies: if GitHub is offline
        // the next automatic attempt must still wait for the configured interval
        // instead of retrying every startupDelayMs forever.
        state.checkedAt = now()
        saved = sanitizePersistedUpdate({ ...saved, lastCheckAt: state.checkedAt })
        persist()
        const latest = await fetchLatestVersion(fetchImpl, timeoutMs)
        state.latestVersion = latest
        const order = compareVersions(latest, currentVersion)
        if (order === null) throw new Error(`无法比较版本：远端 ${latest}，本地 ${currentVersion}`)
        if (order > 0) {
          state.updateAvailable = true
          if (install) await installVersion(latest)
          else state.status = 'available'
        } else {
          state.updateAvailable = false
          state.status = 'up-to-date'
        }
      } catch (error) {
        state.status = 'error'
        state.error = messageOf(error)
      } finally {
        checkTask = null
        scheduleNext()
        // Build the reply only after the timer has been re-armed. Otherwise a
        // manual check returns nextCheckAt:null and the UI claims auto-update is off.
        finish(snapshot())
      }
    })()
    return task
  }

  function setPrefs(patch) {
    prefs = sanitizeUpdatePrefs({ ...prefs, ...(patch ?? {}) })
    persist()
    scheduleNext()
    return snapshot()
  }

  function start() {
    disposed = false
    scheduleNext()
    return () => {
      disposed = true
      clearTimer()
      if (reloadTimer) clearTimeout(reloadTimer)
      reloadTimer = null
    }
  }

  return {
    getState: snapshot,
    checkNow,
    setPrefs,
    start,
    // exposed for tests / diagnostics
    inspectEnvironment: () => ({ prefsFile, backupRoot, installRoot }),
  }
}

function jsonResponse(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

async function readBody(req) {
  let length = 0
  const chunks = []
  for await (const chunk of req) {
    length += chunk.length
    if (length > MAX_REQUEST_BYTES) throw new Error('request too large')
    chunks.push(Buffer.from(chunk))
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
}

/** Register the service's same-origin JSON route on DSH's Web server. */
export function createUpdateRoute(service) {
  return async function updateRoute(req, res) {
    const pathname = new URL(req.url ?? '/', 'http://dsh.local').pathname
    const at = pathname.indexOf(API_MARKER)
    const action = (at >= 0 ? pathname.slice(at + API_MARKER.length) : pathname).replace(/^\/+|\/+$/g, '')
    if (req.method !== 'POST') return jsonResponse(res, 405, { ok: false, error: 'method-not-allowed' })
    try {
      if (action === 'status') return jsonResponse(res, 200, { ok: true, state: service.getState() })
      if (action === 'prefs') {
        const body = await readBody(req)
        const patch = {}
        if (typeof body.autoUpdate === 'boolean') patch.autoUpdate = body.autoUpdate
        if (body.intervalMinutes !== undefined) patch.intervalMinutes = body.intervalMinutes
        return jsonResponse(res, 200, { ok: true, state: service.setPrefs(patch) })
      }
      if (action === 'check') {
        const body = await readBody(req)
        const state = await service.checkNow({ install: body.install === true })
        return jsonResponse(res, 200, { ok: true, state })
      }
      return jsonResponse(res, 404, { ok: false, error: 'not-found' })
    } catch (error) {
      return jsonResponse(res, 400, { ok: false, error: messageOf(error) })
    }
  }
}
