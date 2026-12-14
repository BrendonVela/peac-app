'use client'

import { useState } from 'react'
import { Play, VideoOff, X, ExternalLink } from 'lucide-react'
import { getYouTubeEmbedUrl, videoList } from '@/lib/videos'
import { VideoPills } from './VideoPills'

export function ExerciseVideo({ url, extras, title, className = 'mt-1.5' }: {
  url?: string | null
  extras?: unknown
  title?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const videos = videoList(url, extras)

  if (videos.length === 0) {
    return (
      <span className={`flex items-center gap-1.5 text-xs text-amber-400 ${className}`}>
        <VideoOff className="w-3 h-3" />
        No video
      </span>
    )
  }

  const current = videos[Math.min(idx, videos.length - 1)]
  const embed = getYouTubeEmbedUrl(current.url)

  // One video that isn't on YouTube: open it in a new tab
  if (videos.length === 1 && !embed) {
    return (
      <a href={current.url} target="_blank" rel="noopener noreferrer"
        className={`flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 w-fit ${className}`}>
        <Play className="w-3 h-3" />
        Watch demo
      </a>
    )
  }

  return (
    <div className={className}>
      <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300">
        {open ? <X className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        {open ? 'Hide demo' : videos.length > 1 ? `Watch demo (${videos.length} videos)` : 'Watch demo'}
      </button>

      {open && (
        <div className="mt-2 space-y-2 max-w-md">
          <VideoPills videos={videos} index={idx} onPick={setIdx} />
          {embed ? (
            <div className="aspect-video w-full overflow-hidden rounded-lg">
              <iframe
                key={embed}
                src={embed}
                title={`${title ?? 'Exercise'} demo`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <a href={current.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 w-fit">
              <ExternalLink className="w-3 h-3" /> Open this video
            </a>
          )}
        </div>
      )}
    </div>
  )
}
