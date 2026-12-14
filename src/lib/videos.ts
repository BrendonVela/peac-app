// Exercises have one main video (video_url) plus any number of extra videos (extra_videos).

export type ExtraVideo = { url: string; label: string | null }

export function getYouTubeEmbedUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const match = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|studio\.youtube\.com\/video\/)([a-zA-Z0-9_-]{11})/
  )
  return match ? `https://www.youtube.com/embed/${match[1]}` : null
}

/** Clean up whatever is stored in exercises.extra_videos */
export function parseExtraVideos(raw: unknown): ExtraVideo[] {
  let list: unknown = raw
  if (typeof raw === 'string') { try { list = JSON.parse(raw) } catch { return [] } }
  if (!Array.isArray(list)) return []
  return list
    .map(v => (typeof v === 'string' ? { url: v, label: null } : v as { url?: unknown; label?: unknown }))
    .map(v => ({ url: String(v?.url ?? '').trim(), label: String(v?.label ?? '').trim() || null }))
    .filter(v => /^https?:\/\//i.test(v.url))
    .slice(0, 10)
}

/** Main video first, then the extras, each with a label for the switcher */
export function videoList(main: string | null | undefined, extras: unknown): ExtraVideo[] {
  const out: ExtraVideo[] = []
  if (main?.trim()) out.push({ url: main.trim(), label: 'Main' })
  for (const v of parseExtraVideos(extras)) out.push({ url: v.url, label: v.label || `Video ${out.length + 1}` })
  return out
}
