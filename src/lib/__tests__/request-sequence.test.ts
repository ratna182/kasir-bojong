import { describe, expect, it } from 'vitest'
import { createRequestSequence } from '../request-sequence'

describe('createRequestSequence', () => {
  it('ignores a stale response after a newer request has started', () => {
    const sequence = createRequestSequence()

    const older = sequence.next()
    const newer = sequence.next()

    expect(sequence.isCurrent(newer)).toBe(true)
    expect(sequence.isCurrent(older)).toBe(false)
  })

  it('treats an unknown request as stale', () => {
    const sequence = createRequestSequence()

    expect(sequence.next()).toBe(1)
    expect(sequence.isCurrent(0)).toBe(false)
  })
})
