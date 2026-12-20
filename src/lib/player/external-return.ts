/**
 * Where an external player reports back to when the viewer closes it.
 *
 * Outplayer (iOS) opens its `x-cancel` URL with `position` and `duration`
 * appended when a video is closed, and its `x-success` URL when it played to
 * the end. An installed iOS web app can't receive that: iOS hands every https
 * link to Safari, a separate storage container with no session cookie. So the
 * return address carries its own proof instead : a sealed ticket naming the
 * account, profile and video, readable only by this server. The endpoint
 * (`/api/external-return`) saves the position into the profile's store, and
 * the usual background sync takes it to Nuvio, so "Continue watching" picks it
 * up on every device : the installed app included, on its next pull.
 */

import { SecretBox } from "#lib/server/secret-box.js";
import type { ContentType } from "#lib/sync/types.js";

const PURPOSE = "nuvio-web external return v1";
const CONTEXT = "external-return";
/**
 * Long enough for a long film and a pause. Short, because the address can
 * leak (Safari's history, a proxy log) and anyone holding it can move that
 * one title's position until it expires.
 */
export const RETURN_TTL_MS = 12 * 3600 * 1000;
const MIN_DURATION_MS = 60_000;

export interface ReturnTicket {
	userId: string;
	profileId: number;
	contentId: string;
	contentType: ContentType;
	videoId: string;
	season: number | null;
	episode: number | null;
	expiresAt: number;
}

export function sealTicket(secret: string, ticket: ReturnTicket): string {
	return new SecretBox(secret, PURPOSE).seal(CONTEXT, JSON.stringify(ticket));
}

const isText = (value: unknown, max: number): value is string =>
	typeof value === "string" && value.length > 0 && value.length <= max;
const isSlot = (value: unknown): value is number | null =>
	value === null || (Number.isSafeInteger(value) && (value as number) >= 0);

/** The ticket, or `null` when it is forged, tampered with, malformed or expired. */
export function openTicket(
	secret: string,
	value: string | null,
	now: number,
): ReturnTicket | null {
	if (!value || value.length > 2048) {
		return null;
	}
	let ticket: ReturnTicket;
	try {
		ticket = JSON.parse(new SecretBox(secret, PURPOSE).open(CONTEXT, value));
	} catch {
		return null;
	}
	const valid =
		isText(ticket?.userId, 200) &&
		Number.isSafeInteger(ticket.profileId) &&
		isText(ticket.contentId, 300) &&
		(ticket.contentType === "movie" || ticket.contentType === "series") &&
		isText(ticket.videoId, 300) &&
		isSlot(ticket.season) &&
		isSlot(ticket.episode) &&
		Number.isSafeInteger(ticket.expiresAt);
	return valid && ticket.expiresAt > now ? ticket : null;
}

/** Seconds from a player's query string, or `null`. */
function seconds(value: string | null): number | null {
	if (value === null || value.trim() === "") {
		return null;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 && parsed < 1e7 ? parsed : null;
}

/**
 * The progress to save, in milliseconds, or `null` when the player reported
 * nothing usable. Played to the end counts as watched (as `markWatched` does
 * when the length is unknown); closed early saves where it stopped.
 */
export function returnedProgress(
	state: string | null,
	position: string | null,
	duration: string | null,
): { position: number; duration: number } | null {
	const at = seconds(position);
	const length = seconds(duration);
	if (state === "finished") {
		const total = Math.max((length ?? 0) * 1000, MIN_DURATION_MS);
		return { position: total, duration: total };
	}
	if (at === null || length === null || length <= 0 || at <= 0) {
		return null;
	}
	return {
		position: Math.min(at, length) * 1000,
		duration: length * 1000,
	};
}
