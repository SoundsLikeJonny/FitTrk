import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  APK_URL_PREFIX,
  parseBuildTag,
  pickLatestBuild,
  resolveUpdateStatus,
  type Release,
} from '../mobile/src/utils/appUpdate'

// mobile/ has no test runner, so the pure update logic is pinned here. The fixtures carry the
// list shape from GET /repos/SoundsLikeJonny/FitTrk/releases, never the /releases/latest shape:
// every release sets prerelease: true, so the "latest" endpoint answers 404.

const APK_22 = 'https://github.com/SoundsLikeJonny/FitTrk/releases/download/build-22/FitTracker-build-22-release.apk'
const APK_18 = 'https://github.com/SoundsLikeJonny/FitTrk/releases/download/build-18/FitTracker-build-18-release.apk'
const APK_9 = 'https://github.com/SoundsLikeJonny/FitTrk/releases/download/build-9/FitTracker-build-9-release.apk'
// A release asset URL that a compromised repository or a broken TLS path can return. Linking
// .openURL turns any https host into an ACTION_VIEW intent, so the picker must reject it.
const HOSTILE_APK = 'https://evil.example/FitTracker-build-99-release.apk'

function release(tag: string, apkUrl: string, extra: Partial<Release> = {}): Release {
  return {
    tag_name: tag,
    draft: false,
    prerelease: true,
    assets: [{ name: `FitTracker-${tag}-release.apk`, browser_download_url: apkUrl }],
    ...extra,
  }
}

describe('parseBuildTag', () => {
  it('reads the number out of a build tag', () => {
    expect(parseBuildTag('build-22')).toBe(22)
    expect(parseBuildTag('build-9')).toBe(9)
    expect(parseBuildTag('build-0')).toBe(0)
  })

  it('returns null for a tag that is not build-<n>', () => {
    expect(parseBuildTag('v1.0.0')).toBeNull()
    expect(parseBuildTag('build-')).toBeNull()
    expect(parseBuildTag('build-22-rc1')).toBeNull()
    expect(parseBuildTag('Build-22')).toBeNull()
    expect(parseBuildTag('')).toBeNull()
  })
})

describe('pickLatestBuild', () => {
  it('compares build numbers, not tag text', () => {
    const picked = pickLatestBuild([release('build-9', APK_9), release('build-22', APK_22)])
    expect(picked).toEqual({ build: 22, tag: 'build-22', apkUrl: APK_22 })
  })

  it('skips a malformed tag and uses the next release', () => {
    const picked = pickLatestBuild([release('v1.0.0', APK_22), release('build-18', APK_18)])
    expect(picked).toEqual({ build: 18, tag: 'build-18', apkUrl: APK_18 })
  })

  it('skips a release with no tag_name and uses the next release', () => {
    const missingTag = { assets: [{ name: 'FitTracker-release.apk', browser_download_url: APK_22 }] } as unknown as Release
    const picked = pickLatestBuild([missingTag, release('build-18', APK_18)])
    expect(picked).toEqual({ build: 18, tag: 'build-18', apkUrl: APK_18 })
  })

  it('skips a release with no .apk asset and uses the next release', () => {
    const noApk = release('build-22', APK_22, {
      assets: [{ name: 'FitTracker-build-22-release.aab', browser_download_url: APK_22 }],
    })
    const picked = pickLatestBuild([noApk, release('build-18', APK_18)])
    expect(picked).toEqual({ build: 18, tag: 'build-18', apkUrl: APK_18 })
  })

  it('skips a draft release and keeps a prerelease', () => {
    const picked = pickLatestBuild([
      release('build-30', APK_22, { draft: true }),
      release('build-22', APK_22, { prerelease: true }),
    ])
    expect(picked).toEqual({ build: 22, tag: 'build-22', apkUrl: APK_22 })
  })

  it('returns null for an empty release list', () => {
    expect(pickLatestBuild([])).toBeNull()
  })

  it('skips a higher build whose APK asset URL is not on the FitTrk releases host', () => {
    const picked = pickLatestBuild([release('build-99', HOSTILE_APK), release('build-22', APK_22)])
    expect(picked).toEqual({ build: 22, tag: 'build-22', apkUrl: APK_22 })
  })

  it('returns null when the only release carries a hostile APK asset URL', () => {
    expect(pickLatestBuild([release('build-99', HOSTILE_APK)])).toBeNull()
  })

  it('pins the accepted APK asset URL prefix', () => {
    expect(APK_URL_PREFIX).toBe('https://github.com/SoundsLikeJonny/FitTrk/releases/download/')
  })
})

describe('resolveUpdateStatus', () => {
  it('reports current when the latest build equals the installed build', () => {
    const status = resolveUpdateStatus('22', { ok: true, releases: [release('build-22', APK_22)] })
    expect(status).toEqual({ kind: 'current', currentBuild: 22, latestBuild: 22 })
  })

  it('reports current when the installed build is newer than the latest release', () => {
    const status = resolveUpdateStatus('30', { ok: true, releases: [release('build-22', APK_22)] })
    expect(status).toEqual({ kind: 'current', currentBuild: 30, latestBuild: 22 })
  })

  it('reports available with the tag and the APK asset URL', () => {
    const status = resolveUpdateStatus('1', { ok: true, releases: [release('build-22', APK_22)] })
    expect(status).toEqual({
      kind: 'available',
      currentBuild: 1,
      latestBuild: 22,
      tag: 'build-22',
      apkUrl: APK_22,
    })
  })

  it('reports unavailable with no-release for an empty release list', () => {
    expect(resolveUpdateStatus('1', { ok: true, releases: [] })).toEqual({
      kind: 'unavailable',
      reason: 'no-release',
    })
  })

  it('reports unavailable with no-release when no release carries a build tag', () => {
    expect(resolveUpdateStatus('1', { ok: true, releases: [release('v1.0.0', APK_22)] })).toEqual({
      kind: 'unavailable',
      reason: 'no-release',
    })
  })

  it('reports unavailable for an HTTP failure', () => {
    expect(resolveUpdateStatus('1', { ok: false, reason: 'http' })).toEqual({
      kind: 'unavailable',
      reason: 'http',
    })
  })

  it('reports unavailable for a network failure', () => {
    expect(resolveUpdateStatus('1', { ok: false, reason: 'network' })).toEqual({
      kind: 'unavailable',
      reason: 'network',
    })
  })

  it('reports unavailable for a failed check even when the installed build is unknown', () => {
    expect(resolveUpdateStatus(undefined, { ok: false, reason: 'http' })).toEqual({
      kind: 'unavailable',
      reason: 'http',
    })
    expect(resolveUpdateStatus('', { ok: false, reason: 'network' })).toEqual({
      kind: 'unavailable',
      reason: 'network',
    })
  })

  it('reports unknown-build when the installed build is absent or empty', () => {
    expect(resolveUpdateStatus(undefined, { ok: true, releases: [release('build-22', APK_22)] })).toEqual({
      kind: 'unknown-build',
    })
    expect(resolveUpdateStatus('', { ok: true, releases: [release('build-22', APK_22)] })).toEqual({
      kind: 'unknown-build',
    })
    expect(resolveUpdateStatus('  ', { ok: true, releases: [release('build-22', APK_22)] })).toEqual({
      kind: 'unknown-build',
    })
    expect(resolveUpdateStatus('abc', { ok: true, releases: [release('build-22', APK_22)] })).toEqual({
      kind: 'unknown-build',
    })
  })
})

// Source-text assertions for the screen, because mobile/ has no test runner and settings.tsx
// imports React Native. Precedent: lib/nutrition.mobile-screens.test.ts.
const settingsScreen = readFileSync(new URL('../mobile/app/tabs/settings.tsx', import.meta.url), 'utf8')

describe('Settings screen update check lifecycle', () => {
  it('holds the in-flight controller and its timer in a ref', () => {
    expect(settingsScreen).toContain('const updateCheckRef = useRef')
    expect(settingsScreen).toMatch(/updateCheckRef\.current = \{ controller, timer \}/)
  })

  it('aborts the in-flight check and clears its timer when the screen unmounts', () => {
    const mountEffect = settingsScreen.match(
      /useEffect\(\(\) => \{\s*void runUpdateCheck\(\);([\s\S]*?)\}, \[runUpdateCheck\]\)/,
    )
    expect(mountEffect).not.toBeNull()
    const cleanup = mountEffect?.[1] ?? ''
    expect(cleanup).toContain('return () => {')
    expect(cleanup).toContain('.abort()')
    expect(cleanup).toContain('clearTimeout(')
  })
})

describe('Settings screen update status line', () => {
  it('omits the status line for the unknown-build state', () => {
    // The installed-build line already reads "Installed build unknown", so a second status line
    // with the same text would print it twice.
    expect(settingsScreen).toMatch(/\{updateStatus\?\.kind !== 'unknown-build' && \(/)
  })
})

describe('Settings screen update status announcement', () => {
  it('marks the status line as a polite live region', () => {
    const statusLine = settingsScreen.match(/<Text style=\{styles\.updateStatus\}[^>]*>/)
    expect(statusLine).not.toBeNull()
    expect(statusLine?.[0]).toContain('accessibilityLiveRegion="polite"')
  })
})
