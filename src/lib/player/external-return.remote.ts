import * as v from "valibot";
import { requireProfile } from "#lib/server/guards.js";
import { SESSION_SECRET } from "#lib/services/tokens.js";
import { command } from "$app/server";
import { RETURN_TTL_MS, sealTicket } from "./external-return.ts";

const slot = v.optional(v.nullable(v.pipe(v.number(), v.integer())), null);

/**
 * The address an external player calls back when the viewer closes it, bound
 * to this account, profile and video (see `external-return.ts`).
 */
export const externalReturnUrl = command(
	v.object({
		contentId: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
		contentType: v.picklist(["movie", "series"]),
		videoId: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
		season: slot,
		episode: slot,
	}),
	(video) => {
		const { event, profileId, accountKey } = requireProfile();
		const ticket = sealTicket(event.locals.services.get(SESSION_SECRET), {
			...video,
			userId: accountKey,
			profileId,
			expiresAt: Date.now() + RETURN_TTL_MS,
		});
		const url = new URL("/api/external-return", event.url.origin);
		url.searchParams.set("r", ticket);
		return { url: url.href };
	},
);
