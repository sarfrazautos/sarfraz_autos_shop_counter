import { Button } from "@/components/ui/button"

type Page = { page: number; totalPages: number; totalCount: number }

export function ReportPager({ info, onChange, label }: {
  info?: Page
  onChange: (page: number) => void
  label: string
}) {
  if (!info || info.totalPages < 2) return null
  const { page, totalPages } = info
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-2 py-2 text-xs">
      <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
      <span aria-live="polite" className="tabular-nums">{page} / {totalPages}</span>
      <Button type="button" size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</Button>
    </nav>
  )
}
