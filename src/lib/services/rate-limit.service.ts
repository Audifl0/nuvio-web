// Fixed-window attempt counter, in memory: a restart forgets every window.
/** Past this many live windows the oldest go first, so memory stays bounded. */
export const MAX_WINDOWS = 50_000;
const SWEEP_EVERY_MS = 1000;

export class RateLimiter {
	readonly #windows = new Map<string, { count: number; resetAt: number }>();
	#nextSweep = 0;

	constructor(private readonly now: () => number = Date.now) {}

	attempt(key: string, limit: number, windowMs: number): boolean {
		const now = this.now();
		const current = this.#windows.get(key);
		if (current && current.resetAt > now) {
			current.count += 1;
			return current.count <= limit;
		}
		// At most once a second: sweeping on every new key would make a flood
		// of distinct keys quadratic.
		if (now >= this.#nextSweep) {
			this.#nextSweep = now + SWEEP_EVERY_MS;
			for (const [stale, entry] of this.#windows) {
				if (entry.resetAt <= now) {
					this.#windows.delete(stale);
				}
			}
		}
		if (this.#windows.size >= MAX_WINDOWS) {
			const oldest = this.#windows.keys().next().value;
			if (oldest !== undefined) {
				this.#windows.delete(oldest);
			}
		}
		this.#windows.set(key, { count: 1, resetAt: now + windowMs });
		return true;
	}
}
