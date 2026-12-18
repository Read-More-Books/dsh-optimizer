import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
  ARCHIVE_URL, PACKAGE_URL, compareVersions, extractArchiveFiles, sanitizePersistedUpdate,
  sanitizeUpdatePrefs, validateReleaseFiles,
} from '../lib/update-core.js'
import { createUpdateRoute, createUpdateService, fetchLatestVersion } from '../lib/update-host.js'
import { createUpdateClient } from '../src/client/update-client.js'

const BASE_TIME = 1_700_000_000_000
const temp = () => mkdtempSync(path.join(tmpdir(), 'dsh-optimizer-update-test-'))
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const manifest = (version) => ({
  name: 'dsh-optimizer', version, private: true, type: 'module',
  description: 'test release', files: ['lib', 'src/client/version.js'],
})

function tarFile(name, content, type = '0') {
  const data = Buffer.from(content)
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100, 8, 'ascii')
  header.write('0000000\0', 108, 8, 'ascii')
  header.write('0000000\0', 116, 8, 'ascii')
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii')
  header.write('00000000000\0', 136, 12, 'ascii')
  header.fill(0x20, 148, 156)
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  const checksum = header.reduce((sum, value) => sum + value, 0)
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([header, data, padding])
}

function tarGz(entries, { root = 'dsh-optimizer-main' } = {}) {
  const blocks = []
  for (const [name, content, type] of entries) {
    blocks.push(tarFile(`${root}/${name}`, content, type))
  }
  blocks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(blocks))
}

function releaseEntries(version, extras = []) {
  return [
    ['package.json', JSON.stringify(manifest(version), null, 2)],
    ['index.js', '// new host\n'],
    ['cordis.patch.yml', '- insert: []\n'],
    ['dist/client.js', '// new client\n'],
    ['src/client/version.js', `export const VERSION = '${version}'\n`],
    ['docs/changed.md', `# ${version}\n`],
    ...extras,
  ]
}

function writeInstall(root, version) {
  mkdirSync(path.join(root, 'dist'), { recursive: true })
  mkdirSync(path.join(root, 'src', 'client'), { recursive: true })
  writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest(version), null, 2))
  writeFileSync(path.join(root, 'index.js'), `// old host ${version}\n`)
  writeFileSync(path.join(root, 'cordis.patch.yml'), '- old\n')
  writeFileSync(path.join(root, 'dist', 'client.js'), `// old client ${version}\n`)
  writeFileSync(path.join(root, 'src', 'client', 'version.js'), `export const VERSION = '${version}'\n`)
}

function jsonRequest(version) {
  const calls = []
  return {
    calls,
    async fetch(url) {
      calls.push(url)
      return new Response(JSON.stringify(manifest(version)), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
}

function updateFetch(version, archive = tarGz(releaseEntries(version))) {
  const calls = []
  return {
    calls,
    async fetch(url) {
      calls.push(url)
      if (url === PACKAGE_URL) {
        return new Response(JSON.stringify(manifest(version)), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      }
      if (url === ARCHIVE_URL) {
        return new Response(archive, {
          status: 200, headers: { 'content-type': 'application/gzip', 'content-length': String(archive.length) },
        })
      }
      throw new Error(`unexpected URL ${url}`)
    },
  }
}

function managerFor(source, { registryResult = { application: 'applied' }, registryError = null } = {}) {
  const calls = []
  return {
    calls,
    async listBundles(options) {
      calls.push(['listBundles', options])
      return [{ name: 'dsh-optimizer', source, update: source === 'registry-source' ? 'registry' : undefined }]
    },
    async listPlugins() {
      calls.push(['listPlugins'])
      return [{ name: 'dsh-optimizer', moduleName: 'dsh-optimizer', entryId: 'desktop:dsh-optimizer' }]
    },
    async setPluginEnabled(entryId, enabled) {
      calls.push(['setPluginEnabled', entryId, enabled])
      return { application: 'applied' }
    },
    async updateBundle(name, version) {
      calls.push(['updateBundle', name, version])
      if (registryError) throw registryError
      return { from: '0.4.0', to: version, step: 'replace', result: registryResult }
    },
  }
}

function routeRequest(route, method, pathname, body) {
  return new Promise((resolve, reject) => {
    const input = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))])
    input.method = method
    input.url = pathname
    let status = 0
    const chunks = []
    const res = {
      writeHead(value) { status = value },
      end(value) { if (value !== undefined) chunks.push(Buffer.from(value)); resolve({ status, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null }) },
    }
    Promise.resolve(route(input, res)).catch(reject)
  })
}

test('update version comparison follows semver precedence', () => {
  assert.equal(compareVersions('0.4.0', '0.3.9'), 1)
  assert.equal(compareVersions('0.4.0', '0.4.0'), 0)
  assert.equal(compareVersions('0.3.9', '0.4.0'), -1)
  assert.equal(compareVersions('1.10.0', '1.2.9'), 1)
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1)
  assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1)
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1)
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0)
  assert.equal(compareVersions('not-a-version', '1.0.0'), null)
  assert.equal(compareVersions('1.0', '1.0.0'), null)
})

test('update preferences accept only documented values and timestamps', () => {
  assert.deepEqual(sanitizeUpdatePrefs({ autoUpdate: false, intervalMinutes: 60 }), { autoUpdate: false, intervalMinutes: 60 })
  assert.deepEqual(sanitizeUpdatePrefs({ autoUpdate: 'yes', intervalMinutes: 42 }), { autoUpdate: true, intervalMinutes: 360 })
  assert.deepEqual(sanitizePersistedUpdate({ autoUpdate: false, intervalMinutes: 30, lastCheckAt: 123, lastInstalled: { version: '0.4.0', at: 456 } }), {
    autoUpdate: false, intervalMinutes: 30, lastCheckAt: 123, lastInstalled: { version: '0.4.0', at: 456 },
  })
  assert.deepEqual(sanitizePersistedUpdate({ lastCheckAt: -1, lastInstalled: { version: 2 } }).lastInstalled, null)
})

test('codeload tar.gz reader strips one root, keeps binaries, and validates releases', () => {
  const bytes = tarGz(releaseEntries('0.5.0', [['assets/demo.bin', Buffer.from([0, 1, 2, 255])]]))
  const files = extractArchiveFiles(bytes)
  assert.equal(files.size, 7)
  assert.equal(files.get('docs/changed.md').toString('utf8'), '# 0.5.0\n')
  assert.deepEqual([...files.get('assets/demo.bin')], [0, 1, 2, 255])
  assert.equal(validateReleaseFiles(files, '0.5.0').version, '0.5.0')
})

test('archive reader rejects traversal, links, unexpected roots and mismatched versions', () => {
  const good = releaseEntries('0.5.0')
  assert.throws(() => extractArchiveFiles(tarGz([['../escape.txt', 'x']])), /不安全的文件路径/)
  assert.throws(() => extractArchiveFiles(tarGz([['link', 'elsewhere', '2']])), /不允许的链接/)
  assert.throws(() => extractArchiveFiles(tarGz(good, { root: 'some-other-project' })), /顶层目录不符合预期/)
  assert.throws(() => extractArchiveFiles(gzipSync(Buffer.from('not a tar'))), /更新包中没有文件/)
  const files = extractArchiveFiles(tarGz(good))
  assert.throws(() => validateReleaseFiles(files, '0.5.1'), /清单版本与检查结果不一致/)
  files.set('src/client/version.js', Buffer.from("export const VERSION = '0.4.9'\n"))
  assert.throws(() => validateReleaseFiles(files, '0.5.0'), /可见版本与清单不一致/)
})

test('latest version reader sends the pinned GitHub manifest request and rejects bad replies', async () => {
  const fake = jsonRequest('0.5.0')
  let optionsSeen
  const fetchSpy = async (url, options) => { optionsSeen = options; return fake.fetch(url) }
  assert.equal(await fetchLatestVersion(fetchSpy, 1000), '0.5.0')
  assert.match(fake.calls[0], /raw\.githubusercontent\.com\/Read-More-Books\/dsh-optimizer\/main\/package\.json$/)
  assert.equal(optionsSeen.headers['user-agent'].startsWith('dsh-optimizer/'), true)
  assert.equal(optionsSeen.redirect, 'follow')
  assert.equal(optionsSeen.signal.aborted, false)
  await assert.rejects(() => fetchLatestVersion(async () => new Response('{}', { status: 200 })), /不属于有效/)
  await assert.rejects(() => fetchLatestVersion(async () => new Response('{}', { status: 500 })), /HTTP 500/)
  await assert.rejects(() => fetchLatestVersion(async () => { throw new Error('offline') }), /offline/)
})

test('first check is scheduled shortly after startup, then the chosen interval persists', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeInstall(path.join(root, 'install'), '0.4.0')
  const prefsFile = path.join(root, 'home', 'dsh-optimizer', 'update.json')
  let now = BASE_TIME
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: path.join(root, 'install'), manager: null,
    currentVersion: '0.4.0', now: () => now, startupDelayMs: 20000, fetch: jsonRequest('0.4.0').fetch,
  })
  const stop = svc.start()
  assert.equal(svc.getState().nextCheckAt, BASE_TIME + 20000)
  svc.setPrefs({ intervalMinutes: 30 })
  stop()
  assert.equal(svc.getState().nextCheckAt, null)
  assert.deepEqual(sanitizeUpdatePrefs(JSON.parse(readFileSync(prefsFile, 'utf8'))), { autoUpdate: true, intervalMinutes: 30 })
  const second = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: path.join(root, 'install'), manager: null,
    currentVersion: '0.4.0', now: () => now, startupDelayMs: 20000, fetch: jsonRequest('0.4.0').fetch,
  })
  // A fresh service has no record yet; a successful manual check writes one.
  await second.checkNow()
  assert.equal(second.getState().intervalMinutes, 30)
  assert.equal(second.getState().status, 'up-to-date')
  assert.equal(second.getState().nextCheckAt, BASE_TIME + 30 * 60 * 1000)
})

test('a local install downloads, validates, backs up, replaces files and reloads enabled state', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const install = path.join(root, 'install')
  writeInstall(install, '0.4.0')
  const manager = managerFor('link:D:\\work\\dsh-optimizer')
  const fake = updateFetch('0.5.0')
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: install, manager, fetch: fake.fetch,
    currentVersion: '0.4.0', now: () => BASE_TIME, startupDelayMs: 20000, reloadDelayMs: 10, timeoutMs: 1000,
  })
  const stop = svc.start()
  assert.equal(svc.getState().nextCheckAt, BASE_TIME + 20000)
  const updated = await svc.checkNow({ install: true })
  assert.equal(updated.status, 'updated')
  assert.equal(updated.available, undefined)
  assert.equal(updated.updateAvailable, false)
  assert.equal(updated.latestVersion, '0.5.0')
  assert.equal(updated.currentVersion, '0.4.0')
  assert.equal(updated.busy, false)
  assert.equal(updated.nextCheckAt, BASE_TIME + 360 * 60 * 1000)
  assert.deepEqual(updated.lastInstalled, { version: '0.5.0', at: BASE_TIME })
  assert.deepEqual(fake.calls, [PACKAGE_URL, ARCHIVE_URL])
  assert.equal(readFileSync(path.join(install, 'docs', 'changed.md'), 'utf8'), '# 0.5.0\n')
  assert.match(readFileSync(path.join(install, 'dist', 'client.js'), 'utf8'), /new client/)
  assert.ok(existsSync(path.join(updated.backupDir, 'package.json')))
  assert.match(readFileSync(path.join(updated.backupDir, 'package.json'), 'utf8'), /"version": "0\.4\.0"/)
  await pause(30)
  assert.deepEqual(manager.calls.filter((call) => call[0] === 'setPluginEnabled'), [
    ['setPluginEnabled', 'desktop:dsh-optimizer', true],
  ])
  assert.equal(svc.getState().status, 'updated')
  assert.equal(svc.getState().nextCheckAt, BASE_TIME + 360 * 60 * 1000)
  assert.equal(JSON.parse(readFileSync(path.join(root, 'home', 'dsh-optimizer', 'update.json'), 'utf8')).lastInstalled.version, '0.5.0')
  stop()
})

test('a failed local write restores replaced files and deletes new ones', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const install = path.join(root, 'install')
  writeInstall(install, '0.4.0')
  const oldPackage = readFileSync(path.join(install, 'package.json'), 'utf8')
  mkdirSync(path.join(install, 'zzz.txt')) // archive file meets a directory after two earlier writes
  const archive = tarGz(releaseEntries('0.5.0', [['new.txt', 'new file'], ['zzz.txt', 'blocked']]))
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: install, manager: managerFor('link:C:\\work\\dsh-optimizer'),
    fetch: updateFetch('0.5.0', archive).fetch, currentVersion: '0.4.0', now: () => BASE_TIME,
    reloadDelayMs: 10, timeoutMs: 1000,
  })
  const failed = await svc.checkNow({ install: true })
  assert.equal(failed.status, 'error')
  assert.ok(failed.error)
  assert.equal(readFileSync(path.join(install, 'package.json'), 'utf8'), oldPackage)
  assert.equal(existsSync(path.join(install, 'new.txt')), false)
  assert.equal(existsSync(path.join(install, 'docs', 'changed.md')), false)
  assert.equal(failed.lastInstalled, null)
  assert.equal(failed.busy, false)
})

test('registry installs use DSH pluginManager and preserve its failure diagnosis', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeInstall(path.join(root, 'install'), '0.4.0')
  const good = managerFor('registry-source')
  const fake = jsonRequest('0.5.0')
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: path.join(root, 'install'), manager: good,
    fetch: fake.fetch, currentVersion: '0.4.0', now: () => BASE_TIME, reloadDelayMs: 10, timeoutMs: 1000,
  })
  const applied = await svc.checkNow({ install: true })
  assert.equal(applied.status, 'updated')
  assert.equal(applied.lastInstalled.version, '0.5.0')
  assert.deepEqual(good.calls.filter((call) => call[0] === 'updateBundle'), [['updateBundle', 'dsh-optimizer', '0.5.0']])
  assert.equal(fake.calls.length, 1) // registry path never downloads our local tarball
  await pause(30)
  assert.deepEqual(good.calls.filter((call) => call[0] === 'setPluginEnabled'), [['setPluginEnabled', 'desktop:dsh-optimizer', true]])

  const bad = managerFor('registry-source', { registryResult: { application: 'failed', error: { diagnostic: '注册表写入被拒绝' } } })
  const failure = createUpdateService({
    dshHome: path.join(root, 'home2'), installDir: path.join(root, 'install'), manager: bad,
    fetch: jsonRequest('0.6.0').fetch, currentVersion: '0.5.0', now: () => BASE_TIME, reloadDelayMs: 10, timeoutMs: 1000,
  })
  const rejected = await failure.checkNow({ install: true })
  assert.equal(rejected.status, 'error')
  assert.match(rejected.error, /注册表写入被拒绝/)
  assert.equal(rejected.lastInstalled, null)
})

test('update route exposes status/prefs/check and maps invalid requests to JSON errors', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeInstall(path.join(root, 'install'), '0.4.0')
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: path.join(root, 'install'), manager: null,
    fetch: jsonRequest('0.4.0').fetch, currentVersion: '0.4.0', timeoutMs: 1000, reloadDelayMs: 10,
  })
  const route = createUpdateRoute(svc)
  const status = await routeRequest(route, 'POST', '/dsh-optimizer/api/update/status', {})
  assert.equal(status.status, 200)
  assert.equal(status.body.ok, true)
  assert.equal(status.body.state.currentVersion, '0.4.0')
  assert.equal(status.body.state.busy, false)
  const prefs = await routeRequest(route, 'POST', '/dsh-optimizer/api/update/prefs', { autoUpdate: false, intervalMinutes: 60 })
  assert.equal(prefs.body.state.autoUpdate, false)
  assert.equal(prefs.body.state.intervalMinutes, 60)
  assert.equal(svc.getState().nextCheckAt, null)
  const checked = await routeRequest(route, 'POST', '/dsh-optimizer/api/update/check', { install: false })
  assert.equal(checked.body.state.status, 'up-to-date')
  assert.equal(checked.body.state.busy, false)
  assert.equal((await routeRequest(route, 'GET', '/dsh-optimizer/api/update/status')).status, 405)
  assert.equal((await routeRequest(route, 'POST', '/dsh-optimizer/api/update/nope', {})).status, 404)
  assert.equal((await routeRequest(route, 'POST', '/dsh-optimizer/api/update/prefs', '{broken')).status, 400)
})

test('a written update without a live plugin manager asks for a DSH restart', async (t) => {
  const root = temp()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeInstall(path.join(root, 'install'), '0.4.0')
  const svc = createUpdateService({
    dshHome: path.join(root, 'home'), installDir: path.join(root, 'install'), manager: null,
    fetch: updateFetch('0.5.0').fetch, currentVersion: '0.4.0', now: () => BASE_TIME,
    reloadDelayMs: 10, timeoutMs: 1000,
  })
  const written = await svc.checkNow({ install: true })
  assert.equal(written.status, 'updated')
  assert.equal(written.busy, false)
  await pause(30)
  assert.equal(svc.getState().status, 'restart-required')
  assert.match(svc.getState().error, /重启 DSH/)
  assert.equal(svc.getState().nextCheckAt, BASE_TIME + 360 * 60 * 1000)
})

test('update client posts JSON endpoints and surfaces protocol errors', async () => {
  const seen = []
  const client = createUpdateClient(async (url, init) => {
    seen.push({ url, options: init })
    return new Response(JSON.stringify({ ok: true, state: { status: url.endsWith('/status') ? 'idle' : 'updated' } }), { status: 200 })
  })
  assert.equal((await client.status()).status, 'idle')
  assert.equal((await client.setPrefs({ autoUpdate: false })).status, 'updated')
  assert.equal((await client.check()).status, 'updated')
  assert.deepEqual(seen.map((item) => item.url), [
    '/dsh-optimizer/api/update/status', '/dsh-optimizer/api/update/prefs', '/dsh-optimizer/api/update/check',
  ])
  assert.equal(seen[1].options.method, 'POST')
  assert.deepEqual(JSON.parse(seen[1].options.body), { autoUpdate: false })
  assert.equal(seen[2].options.credentials, 'same-origin')
  assert.deepEqual(JSON.parse(seen[2].options.body), { install: true })
  await assert.rejects(() => createUpdateClient(async () => new Response('{"ok":false,"error":"offline"}', { status: 503 })).status(), /offline/)
  await assert.rejects(() => createUpdateClient(async () => new Response('nope', { status: 200 })).status(), /invalid JSON/)
})
