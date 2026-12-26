/**
 * How often one visitor may send something. Addresses are never kept: only a keyed hash of them, in memory, with a key
 * that lives as long as the process.
 */
export class Limits {
  private key = crypto.getRandomValues(new Uint8Array(32))
  private seen = new Map<string, number[]>()

  constructor(private hourly: number, private daily: number) {}

  allow(visitor: string, now = Date.now()): boolean {
    const id = new Bun.CryptoHasher('sha256', this.key).update(visitor).digest('base64')
    const times = (this.seen.get(id) ?? []).filter((t) => now - t < 86_400_000)
    const hour = times.filter((t) => now - t < 3_600_000).length
    if (hour >= this.hourly || times.length >= this.daily) return false
    if (this.seen.size > 20_000) this.seen.clear()
    this.seen.set(id, [...times, now])
    return true
  }
}
