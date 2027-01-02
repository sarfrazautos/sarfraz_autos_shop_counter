export function pageNumber(value: string | null) {
  const page = Number(value)
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100000000) : 1
}

export function pagination(requested: number, totalCount: number, pageSize = 25) {
  const totalPages = Math.ceil(totalCount / pageSize)
  const page = Math.min(requested, totalPages || 1)
  return { page, totalPages, totalCount, pageSize, hasNextPage: page < totalPages, hasPrevPage: page > 1 }
}
