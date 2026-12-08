import { changelog } from '@/data/changelog'
import { Button, PageHeader } from '@/ui/kit'
import { ChangelogEntries, markChangelogSeen, useUnseenChangelog } from '@/ui/changelog'

export default function ChangelogPage() {
  const hasUnseenChanges = useUnseenChangelog().length > 0

  return (
    <>
      <PageHeader title="Novidades" sub="O que mudou no app" back />
      {hasUnseenChanges && (
        <div className="px-4 pb-3">
          <Button variant="primary" block onClick={markChangelogSeen}>Entendi</Button>
        </div>
      )}
      <div className="px-4 pb-6"><ChangelogEntries entries={changelog} /></div>
    </>
  )
}
