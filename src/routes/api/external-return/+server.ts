import { m } from "#lib/i18n/index.js";
import { openTicket, returnedProgress } from "#lib/player/external-return.js";
import { SESSION_SECRET } from "#lib/services/index.js";
import { SESSION_STORE } from "#lib/services/session-store.service.js";
import { localWrites } from "#lib/userdata/merge.js";
import { NUVIO_SYNC, USER_DATA_STORE } from "#lib/userdata/tokens.js";
import type { RequestHandler } from "./$types";

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
}

function page(title: string, body: string, status: number): Response {
	const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0a;color:#fafafa;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px}p{margin:0;color:#a1a1a1}</style></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p></main></body></html>`;
	return new Response(html, {
		status,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"content-security-policy":
				"default-src 'none'; style-src 'unsafe-inline'",
		},
	});
}

/**
 * Called by an external player (Outplayer's x-callback) when the viewer closes
 * the video. There is no session here : Safari opens it, not the installed
 * app : so the sealed ticket in `r` says whose progress this is (see
 * `#lib/player/external-return.ts`).
 */
export const GET: RequestHandler = ({ locals, url }) => {
	const services = locals.services;
	const ticket = openTicket(
		services.get(SESSION_SECRET),
		url.searchParams.get("r"),
		Date.now(),
	);
	// Signed out since (or evicted by the instance lock): the ticket dies with
	// the account's last session.
	if (!(ticket && services.get(SESSION_STORE).hasLiveSession(ticket.userId))) {
		return page(
			m.external_return_invalid_title(),
			m.external_return_invalid_body(),
			400,
		);
	}
	const progress = returnedProgress(
		url.searchParams.get("state"),
		url.searchParams.get("position"),
		url.searchParams.get("duration"),
	);
	if (progress) {
		const now = Date.now();
		services.get(USER_DATA_STORE).applyWrites(
			ticket.userId,
			ticket.profileId,
			localWrites(
				{
					libraryUpserts: [],
					libraryDeletes: [],
					progressPushes: [
						{
							content_id: ticket.contentId,
							content_type: ticket.contentType,
							video_id: ticket.videoId,
							season: ticket.season ?? undefined,
							episode: ticket.episode ?? undefined,
							position: progress.position,
							duration: progress.duration,
							last_watched: now,
						},
					],
					progressDeletes: [],
					historyDeletes: [],
					historyRestores: [],
				},
				now,
			),
		);
		// On to Nuvio right away, so the phone and TV apps see it too.
		void services.get(NUVIO_SYNC).syncUser(ticket.userId);
	}
	return page(
		progress
			? m.external_return_saved_title()
			: m.external_return_nothing_title(),
		m.external_return_back_body(),
		200,
	);
};
