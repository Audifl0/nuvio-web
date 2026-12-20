import { handleAllowlistRequest } from "#lib/admin/allowlist-api.js";
import { DATABASE } from "#lib/services/index.js";
import { NUVIO_ALLOWLIST_TOKEN } from "$app/env/private";
import type { RequestHandler } from "./$types";

/** See `handleAllowlistRequest`: a 404 unless `NUVIO_ALLOWLIST_TOKEN` is set. */
export const POST: RequestHandler = ({ locals, request }) =>
	handleAllowlistRequest(request, NUVIO_ALLOWLIST_TOKEN, () =>
		locals.services.get(DATABASE).tryConnect(),
	);
