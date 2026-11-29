export interface RequestSequence {
  next(): number
  isCurrent(requestId: number): boolean
}

export function createRequestSequence(): RequestSequence {
  let latest = 0

  return {
    next() {
      latest += 1
      return latest
    },
    isCurrent(requestId) {
      return requestId === latest
    },
  }
}
