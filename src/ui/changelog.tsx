import { useSyncExternalStore } from 'react'
import { changelog, type ChangelogEntry } from '@/data/changelog'
import { brDate } from '@/domain/time'
import { Card } from '@/ui/kit'

const SEEN_KEY = 'samuel-changelog-seen'
const SEEN_EVENT = 'samuel-changelog-seen-change'

function getSeenId(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY)
  } catch {
    return null
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener(SEEN_EVENT, listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener(SEEN_EVENT, listener)
  }
}

export function markChangelogSeen() {
  const latest = changelog[0]
  if (!latest) return
  try {
    localStorage.setItem(SEEN_KEY, latest.id)
    window.dispatchEvent(new Event(SEEN_EVENT))
  } catch {
    // O aviso continua utilizável mesmo quando o aparelho bloqueia o armazenamento.
  }
}

export function useUnseenChangelog(): ChangelogEntry[] {
  const seenId = useSyncExternalStore(subscribe, getSeenId, () => null)
  if (seenId === null) return changelog.slice(0, 1)
  const seenIndex = changelog.findIndex((entry) => entry.id === seenId)
  return seenIndex === -1 ? changelog : changelog.slice(0, seenIndex)
}

export function ChangelogEntries({ entries }: { entries: ChangelogEntry[] }) {
  return (
    <div className="space-y-3">
      {entries.map((entry) => (
        <Card key={entry.id} className="p-4">
          <time dateTime={entry.date} className="text-xs font-bold text-brass">{brDate(entry.date)}</time>
          <h2 className="mt-1 font-display text-lg font-semibold leading-snug">{entry.title}</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
            {entry.items.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </Card>
      ))}
    </div>
  )
}
