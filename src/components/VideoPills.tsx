'use client'

import type { ExtraVideo } from '@/lib/videos'

/** Buttons to switch between an exercise's videos (only shows when there is more than one) */
export function VideoPills({ videos, index, onPick }: { videos: ExtraVideo[]; index: number; onPick: (i: number) => void }) {
  if (videos.length < 2) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {videos.map((v, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onPick(i)}
          className={`px-2.5 py-1 rounded-lg text-xs font-medium ${i === index ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:text-white'}`}
        >
          {v.label}
        </button>
      ))}
    </div>
  )
}
