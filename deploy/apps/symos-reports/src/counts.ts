import { readdir } from 'node:fs/promises'

export interface Day {
  day: string
  files: Record<string, number>
}

/** Downloads by day, the newest first, from the site's nginx: a file for each day, a line for each download, the file's path alone. */
export async function downloads(dir: string): Promise<{ total: Record<string, number>; days: Day[] }> {
  const names = (await readdir(dir).catch(() => [])).filter((n) => /^\d{4}-\d{2}-\d{2}\.log$/.test(n)).sort().reverse()
  const total: Record<string, number> = {}
  const days: Day[] = []
  for (const name of names) {
    const files: Record<string, number> = {}
    for (const line of (await Bun.file(`${dir}/${name}`).text()).split('\n')) {
      const file = /^\/(?:files|kit)\/([\w.-]+)$/.exec(line)?.[1]
      if (!file) continue
      files[file] = (files[file] ?? 0) + 1
      total[file] = (total[file] ?? 0) + 1
    }
    days.push({ day: name.slice(0, 10), files })
  }
  return { total, days }
}
