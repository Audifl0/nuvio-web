import type { Database } from "bun:sqlite";
import * as v from "valibot";
import { bearerOf, safeEqual } from "#lib/backend/http.js";
import { addToAllowlist } from "./admin-data.ts";

/** Recorded as `added_by`, so the admin page tells these apart from its own. */
export const ALLOWLIST_API_AUTHOR = "api";

const MAX_BODY_BYTES = 4096;

const bodySchema = v.object({
	email: v.pipe(v.string(), v.trim(), v.maxLength(254), v.email()),
});

function answer(status: number): Response {
	return new Response(null, {
		status,
		headers: { "cache-control": "no-store" },
	});
}

/**
 * `POST /api/allowlist`: lets a service the host trusts (a signup or billing
 * system) put an address on the allowlist, so a locked instance admits the
 * people it signs up without someone typing them in on /admin.
 *
 * Add-only: nothing here removes an address, lists them, or says whether one
 * was already there. Off unless `NUVIO_ALLOWLIST_TOKEN` is set, and then a
 * 404 like any unknown path, so an instance without it has no such surface.
 */
export async function handleAllowlistRequest(
	request: Request,
	token: string,
	connect: () => Database | null,
): Promise<Response> {
	if (!token) {
		return answer(404);
	}
	const given = bearerOf(request);
	if (!(given && safeEqual(given, token))) {
		return answer(401);
	}
	const text = await request.text();
	if (text.length > MAX_BODY_BYTES) {
		return answer(413);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return answer(400);
	}
	const body = v.safeParse(bodySchema, parsed);
	if (!body.success) {
		return answer(400);
	}
	const db = connect();
	if (!db) {
		return answer(503);
	}
	addToAllowlist(db, body.output.email, ALLOWLIST_API_AUTHOR);
	return answer(204);
}
