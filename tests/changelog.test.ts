import { describe, expect, it } from 'vitest'
import { changelog } from '../src/data/changelog'

describe('novidades', () => {
  it('mantém as entradas da mais nova para a mais antiga', () => {
    const dates = changelog.map((entry) => entry.date)
    expect(dates).toEqual([...dates].sort().reverse())
  })

  it('tem ids únicos e conteúdo em todas as entradas', () => {
    expect(new Set(changelog.map((entry) => entry.id)).size).toBe(changelog.length)
    for (const entry of changelog) {
      expect(entry.title.trim()).not.toBe('')
      expect(entry.items.length).toBeGreaterThan(0)
      expect(entry.items.every((item) => item.trim() !== '')).toBe(true)
    }
  })
})
