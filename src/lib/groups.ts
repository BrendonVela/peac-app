import type { Group } from '@/app/actions/groups'

/** "FRC Baseball › Pitchers" for sub-groups, plain name for teams */
export function groupLabel(g: Group, all: Group[]): string {
  const p = g.parentId ? all.find(x => x.id === g.parentId) : null
  return p ? `${p.name} › ${g.name}` : g.name
}

/** The team a group belongs to (itself for a team) */
export function teamOf(id: string | null, all: Group[]): Group | null {
  const g = id ? all.find(x => x.id === id) : null
  if (!g) return null
  return g.parentId ? all.find(x => x.id === g.parentId) ?? g : g
}
