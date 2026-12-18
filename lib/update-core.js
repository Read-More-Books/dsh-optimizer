/**
 * Pure helpers for dsh-optimizer's small GitHub updater.
 *
 * No filesystem or network calls live here: version selection, preference
 * validation and the tar.gz reader can be unit-tested without touching the
 * installed plugin. The updater is intentionally GitHub-main based because
 * dsh-optimizer is installed from this repository as a DSH link package.
 */
import { gunzipSync } from 'node:zlib'

export const PLUGIN_NAME = 'dsh-optimizer'
export const REPO_URL = 'https://github.com/Read-More-Books/dsh-optimizer'
export const PACKAGE_URL = 'https://raw.githubusercontent.com/Read-More-Books/dsh-optimizer/main/package.json'
export const ARCHIVE_URL = 'https://codeload.github.com/Read-More-Books/dsh-optimizer/tar.gz/refs/heads/main'

export const DEFAULT_UPDATE_PREFS = Object.freeze({
  autoUpdate: true,
  intervalMinutes: 360,
})
export const UPDATE_INTERVAL_OPTIONS = Object.freeze([30, 60, 180, 360, 720, 1440])

// A generous ceiling for a source tarball of this tiny plugin. The limits are
// here so a mistaken URL or a hostile reply cannot exhaust memory during an
// unattended background check.
export const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
export const MAX_UNPACKED_BYTES = 32 * 1024 * 1024
export const MAX_ARCHIVE_FILES = 2000

/** Keep user preferences strict; a bad JSON value falls back safely. */
export function sanitizeUpdatePrefs(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    autoUpdate: typeof input.autoUpdate === 'boolean' ? input.autoUpdate : DEFAULT_UPDATE_PREFS.autoUpdate,
    intervalMinutes: UPDATE_INTERVAL_OPTIONS.includes(input.intervalMinutes)
      ? input.intervalMinutes
      : DEFAULT_UPDATE_PREFS.intervalMinutes,
  }
}

/** Persisted host file: preferences plus last check/applied markers. */
export function sanitizePersistedUpdate(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const lastInstalled = input.lastInstalled
  return {
    ...sanitizeUpdatePrefs(input),
    lastCheckAt: Number.isFinite(input.lastCheckAt) && input.lastCheckAt > 0 ? input.lastCheckAt : null,
    lastInstalled: lastInstalled !== null && typeof lastInstalled === 'object'
      && typeof lastInstalled.version === 'string'
      && Number.isFinite(lastInstalled.at)
      ? { version: lastInstalled.version, at: lastInstalled.at }
      : null,
  }
}

/** Semver precedence including prerelease ordering. Returns null for bad input. */
export function compareVersions(left, right) {
  const parse = (value) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(value ?? '').trim())
    if (!match) return null
    return {
      core: [Number(match[1]), Number(match[2]), Number(match[3])],
      pre: match[4] ? match[4].split('.') : [],
    }
  }
  const a = parse(left)
  const b = parse(right)
  if (!a || !b) return null
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i] ? 1 : -1
  }
  if (!a.pre.length && !b.pre.length) return 0
  if (!a.pre.length) return 1
  if (!b.pre.length) return -1
  const length = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < length; i++) {
    if (a.pre[i] === undefined) return -1
    if (b.pre[i] === undefined) return 1
    if (a.pre[i] === b.pre[i]) continue
    const aNumber = /^\d+$/.test(a.pre[i])
    const bNumber = /^\d+$/.test(b.pre[i])
    if (aNumber && bNumber) return Number(a.pre[i]) > Number(b.pre[i]) ? 1 : -1
    if (aNumber !== bNumber) return aNumber ? -1 : 1
    return a.pre[i] > b.pre[i] ? 1 : -1
  }
  return 0
}

function readTarString(buffer, start, length) {
  const end = buffer.indexOf(0, start)
  const sliceEnd = end === -1 || end > start + length ? start + length : end
  return buffer.subarray(start, sliceEnd).toString('utf8')
}

function readTarSize(buffer, start) {
  // Standard octal encoding. The archives this updater fetches contain only
  // normal repository files far below this range; GNU base-256 is not needed.
  const field = readTarString(buffer, start, 12).trim()
  if (!/^[0-7]+$/.test(field)) throw new Error('更新包包含无法识别的文件长度')
  const size = Number.parseInt(field, 8)
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('更新包文件长度无效')
  return size
}

function parsePaxRecords(buffer) {
  const records = {}
  let offset = 0
  while (offset < buffer.length) {
    const space = buffer.indexOf(0x20, offset)
    if (space === -1) break
    const length = Number.parseInt(buffer.subarray(offset, space).toString('ascii'), 10)
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > buffer.length) break
    const record = buffer.subarray(space + 1, offset + length - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1)
    offset += length
  }
  return records
}

function safeRelativePath(name) {
  let clean = String(name).replaceAll('\\', '/').replace(/^\.\/+/, '')
  if (!clean || clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.includes('\0')) {
    throw new Error('更新包包含不安全的文件路径')
  }
  const parts = clean.split('/').filter((part) => part !== '' && part !== '.')
  if (parts.some((part) => part === '..')) throw new Error('更新包包含不安全的文件路径')
  if (parts[0]?.toLowerCase() === '.git') throw new Error('更新包不应写入 .git')
  return parts.join('/')
}

/**
 * Parse the inner files from a GitHub codeload tar.gz. Only regular files are
 * accepted; the single archive-root folder is stripped so callers get paths
 * such as package.json, index.js and dist/client.js.
 */
export function extractArchiveFiles(gzipped) {
  let tar
  try {
    tar = gunzipSync(gzipped, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch (error) {
    throw new Error(`更新包解压失败：${error?.message ?? '压缩数据损坏'}`)
  }
  if (!Buffer.isBuffer(tar)) tar = Buffer.from(tar)
  const files = new Map()
  let offset = 0
  let nextPath = null
  let pendingPax = null
  let totalBytes = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    let name = readTarString(header, 0, 100)
    const prefix = readTarString(header, 345, 155)
    if (prefix) name = `${prefix}/${name}`
    const size = readTarSize(header, 124)
    const type = String.fromCharCode(header[156] || 0x30)
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (dataEnd > tar.length) throw new Error('更新包在读取文件时提前结束')
    const content = tar.subarray(dataStart, dataEnd)

    if (type === 'x' || type === 'g') {
      const records = parsePaxRecords(content)
      if (type === 'x') pendingPax = records
      // global headers do not describe a file; ignore their path key
    } else if (type === 'L') {
      nextPath = content.toString('utf8').replace(/\0+$/, '')
    } else if (type === '0' || type === '\0') {
      if (pendingPax?.path) name = pendingPax.path
      else if (nextPath) name = nextPath
      const clean = safeRelativePath(name)
      const parts = clean.split('/')
      if (parts.length < 2 || !/^dsh-optimizer-[^/]+$/.test(parts[0])) {
        throw new Error('更新包顶层目录不符合预期')
      }
      const relative = parts.slice(1).join('/')
      if (!relative) throw new Error('更新包包含无效文件')
      const previous = files.get(relative)?.length ?? 0
      if (files.size + (files.has(relative) ? 0 : 1) > MAX_ARCHIVE_FILES) {
        throw new Error('更新包文件数量超过安全上限')
      }
      totalBytes += content.length - previous
      if (totalBytes > MAX_UNPACKED_BYTES) throw new Error('更新包解压后超过安全上限')
      files.set(relative, Buffer.from(content))
      pendingPax = null
      nextPath = null
    } else if (type === '1' || type === '2') {
      throw new Error('更新包包含不允许的链接文件')
    }
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  if (files.size === 0) throw new Error('更新包中没有文件')
  return files
}

/** Validate the downloaded tree before any installed file is overwritten. */
export function validateReleaseFiles(files, expectedVersion) {
  const get = (name) => files.get(name)
  const manifestBytes = get('package.json')
  if (!manifestBytes) throw new Error('更新包缺少 package.json')
  let manifest
  try { manifest = JSON.parse(manifestBytes.toString('utf8')) } catch { throw new Error('更新包的 package.json 无法解析') }
  if (manifest.name !== PLUGIN_NAME) throw new Error('更新包不是 dsh-optimizer')
  if (manifest.version !== expectedVersion) throw new Error('更新包清单版本与检查结果不一致')
  for (const required of ['index.js', 'cordis.patch.yml', 'dist/client.js']) {
    if (!get(required)?.length) throw new Error(`更新包缺少 ${required}`)
  }
  const visibleVersion = get('src/client/version.js')?.toString('utf8')
  if (!visibleVersion || !visibleVersion.includes(`'${expectedVersion}'`)) {
    throw new Error('更新包中的可见版本与清单不一致')
  }
  return manifest
}
