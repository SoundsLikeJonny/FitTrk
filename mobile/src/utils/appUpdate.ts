// Pure update logic for the Expo app. No fetch, no Linking and no React import: mobile/ has no
// test runner, so lib/app-update.test.ts imports this file directly and pins every branch.

export type ReleaseAsset = { name: string; browser_download_url: string }

export type Release = {
  tag_name: string
  draft?: boolean
  prerelease?: boolean
  assets: ReleaseAsset[]
}

export type UpdateStatus =
  | { kind: 'current'; currentBuild: number; latestBuild: number }
  | { kind: 'available'; currentBuild: number; latestBuild: number; tag: string; apkUrl: string }
  | { kind: 'unknown-build' }
  | { kind: 'unavailable'; reason: 'http' | 'network' | 'no-release' }

const BUILD_TAG = /^build-(\d+)$/
const BUILD_NUMBER = /^\d+$/

// Linking.openURL turns any https host into an ACTION_VIEW intent, so the picker accepts only the
// FitTrk release download path. lib/app-update.test.ts pins this value.
export const APK_URL_PREFIX = 'https://github.com/SoundsLikeJonny/FitTrk/releases/download/'

export function parseBuildTag(tag: string): number | null {
  const match = BUILD_TAG.exec(tag)
  if (!match) return null
  const build = Number(match[1])
  return Number.isSafeInteger(build) ? build : null
}

function parseBuildNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const trimmed = raw.trim()
  if (!BUILD_NUMBER.test(trimmed)) return null
  const build = Number(trimmed)
  return Number.isSafeInteger(build) ? build : null
}

export function pickLatestBuild(
  releases: Release[],
): { build: number; tag: string; apkUrl: string } | null {
  let latest: { build: number; tag: string; apkUrl: string } | null = null
  for (const release of releases) {
    // Every APK release sets prerelease: true, so a prerelease is a normal release here.
    if (release.draft) continue
    const build = parseBuildTag(release.tag_name ?? '')
    if (build === null) continue
    const apk = (release.assets ?? []).find(
      (asset) => asset.name.endsWith('.apk') && asset.browser_download_url.startsWith(APK_URL_PREFIX),
    )
    if (!apk) continue
    // Numeric compare: 'build-9' sorts after 'build-22' as text.
    if (latest === null || build > latest.build) {
      latest = { build, tag: release.tag_name, apkUrl: apk.browser_download_url }
    }
  }
  return latest
}

export function resolveUpdateStatus(
  currentBuildRaw: string | undefined,
  result: { ok: true; releases: Release[] } | { ok: false; reason: 'http' | 'network' },
): UpdateStatus {
  // A failed check is reported before the installed build is read: a request that did not settle
  // says nothing about the build number.
  if (!result.ok) return { kind: 'unavailable', reason: result.reason }
  const currentBuild = parseBuildNumber(currentBuildRaw)
  if (currentBuild === null) return { kind: 'unknown-build' }
  const latest = pickLatestBuild(result.releases)
  if (latest === null) return { kind: 'unavailable', reason: 'no-release' }
  if (latest.build <= currentBuild) {
    return { kind: 'current', currentBuild, latestBuild: latest.build }
  }
  return {
    kind: 'available',
    currentBuild,
    latestBuild: latest.build,
    tag: latest.tag,
    apkUrl: latest.apkUrl,
  }
}
