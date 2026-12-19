/**
 * Handing a stream to whatever plays video on this device.
 *
 * There is no web API for "open in the OS default player", and a scheme can't
 * simply be glued in front of a URL : `vlc://https://host/path` parses as
 * authority `https:` and the browser drops the colon, which is why the old
 * `vlc://` button produced `vlc://https//host/path` and did nothing. Each
 * platform needs its own correctly-encoded form:
 *
 * - **Android** : an Intent URL with `action=VIEW` + `type=video/*`, which is
 *   the one case where the OS really does offer the user's video apps (or
 *   goes straight to their default).
 * - **iOS / iPadOS** : no chooser exists, so the link targets one app : the
 *   one picked in Settings when it runs on iOS, else VLC. Schemes match
 *   stremio-core's.
 * - **Mac** : only the picked app, and only one that registers a scheme there
 *   (Infuse, VidHub, IINA). VLC for Mac registers none.
 * - **Elsewhere** : nothing reliable, so callers fall back to copying the link.
 *
 * Settings sync across a profile's devices, so a picked app only takes over
 * playback on a platform it exists on (`prefersExternal`).
 */

import type { ExternalPlayer } from "#lib/settings/ui-settings.js";

export function isAndroid(userAgent: string): boolean {
	return /android/i.test(userAgent);
}

export function isIos(userAgent: string): boolean {
	// iPadOS 13+ reports itself as a Mac, distinguished by touch support; the
	// caller passes that in rather than this module poking at the DOM.
	return /iphone|ipad|ipod/i.test(userAgent);
}

/** An `intent://` URL : Android resolves it to the user's video app. */
function androidIntent(target: URL): string {
	const scheme = target.protocol.replace(":", "");
	// `#` and `;` delimit the Intent's own syntax, so only host + path +
	// query may precede the fragment.
	const rest = `${target.host}${target.pathname}${target.search}`;
	return [
		`intent://${rest}#Intent`,
		`scheme=${scheme}`,
		"action=android.intent.action.VIEW",
		"type=video/*",
		"end",
	].join(";");
}

type App = Exclude<ExternalPlayer, "browser">;

const IOS_APPS: ReadonlySet<ExternalPlayer> = new Set<App>([
	"vlc",
	"infuse",
	"outplayer",
	"vidhub",
]);
const MAC_APPS: ReadonlySet<ExternalPlayer> = new Set<App>([
	"infuse",
	"vidhub",
	"iina",
]);

function isMac(userAgent: string): boolean {
	return /macintosh/i.test(userAgent);
}

/** Whether the picked app takes over playback on this device. */
export function prefersExternal(
	player: ExternalPlayer,
	userAgent: string,
): boolean {
	if (player === "browser") {
		return false;
	}
	if (isAndroid(userAgent)) {
		return true;
	}
	if (isIos(userAgent)) {
		return IOS_APPS.has(player);
	}
	return isMac(userAgent) && MAC_APPS.has(player);
}

/**
 * What a player can be told besides the stream. Only Outplayer uses it: it can
 * start at a position, and it reports back where the viewer stopped.
 */
export interface HandoffOptions {
	/** Where to start, in seconds. */
	startSeconds?: number;
	/** This server's return address (`/api/external-return?r=…`). */
	returnUrl?: string | null;
}

/** Whether this player, here, reports where the viewer stopped. */
export function reportsBack(
	player: ExternalPlayer,
	userAgent: string,
): boolean {
	return isIos(userAgent) && player === "outplayer";
}

/**
 * Outplayer's x-callback form. `x-cancel` fires when the video is closed,
 * with `position` and `duration` (seconds) appended; `x-success` when it
 * played to the end. The bare `outplayer://<host>/<path>` form plays but
 * neither resumes nor reports anything.
 */
function outplayerLink(target: URL, options: HandoffOptions): string {
	const start = Math.floor(options.startSeconds ?? 0);
	if (!(options.returnUrl || start > 0)) {
		return target.href.replace(/^https?:\/\//, "outplayer://");
	}
	const query = new URLSearchParams({ url: target.href });
	if (start > 0) {
		query.set("position", String(start));
	}
	if (options.returnUrl) {
		const back = (state: string) => {
			const url = new URL(options.returnUrl as string);
			url.searchParams.set("state", state);
			return url.href;
		};
		query.set("x-success", back("finished"));
		query.set("x-cancel", back("stopped"));
	}
	return `outplayer://x-callback-url/play?${query.toString()}`;
}

function appLink(
	player: App,
	target: URL,
	options: HandoffOptions = {},
): string {
	const encoded = encodeURIComponent(target.href);
	const links: Record<App, string> = {
		infuse: `infuse://x-callback-url/play?url=${encoded}`,
		outplayer: outplayerLink(target, options),
		vidhub: `open-vidhub://x-callback-url/open?url=${encoded}`,
		iina: `iina://weblink?url=${encoded}`,
		vlc: `vlc-x-callback://x-callback-url/stream?url=${encoded}`,
	};
	return links[player];
}

/**
 * A deep link that hands `url` to an external player, or `null` when this
 * platform has none (desktop) or the URL isn't something a player can take
 * (a magnet link, say : `magnetLink` covers those).
 */
export function externalPlayerLink(
	url: string | null | undefined,
	userAgent: string,
	player: ExternalPlayer = "browser",
	options: HandoffOptions = {},
): string | null {
	if (!url) {
		return null;
	}
	let target: URL;
	try {
		target = new URL(url);
	} catch {
		return null;
	}
	if (target.protocol !== "http:" && target.protocol !== "https:") {
		return null;
	}
	if (isAndroid(userAgent)) {
		return androidIntent(target);
	}
	if (isIos(userAgent)) {
		return appLink(
			IOS_APPS.has(player) ? (player as App) : "vlc",
			target,
			options,
		);
	}
	if (isMac(userAgent) && MAC_APPS.has(player)) {
		return appLink(player as App, target);
	}
	return null;
}

/**
 * A `magnet:` URI for a P2P stream. Addons hand these back as an `infoHash`
 * (the `magnet:` url itself is dropped upstream, since it isn't an http URL),
 * and every desktop and mobile OS routes `magnet:` to whatever torrent app the
 * viewer has set as default : so this is the one handoff that works the same
 * everywhere.
 */
export function magnetLink(
	infoHash: string | null | undefined,
	displayName?: string | null,
): string | null {
	const hash = infoHash?.trim();
	if (!(hash && /^[a-f0-9]{40}$|^[a-z2-7]{32}$/i.test(hash))) {
		return null;
	}
	const magnet = `magnet:?xt=urn:btih:${hash.toLowerCase()}`;
	return displayName
		? `${magnet}&dn=${encodeURIComponent(displayName)}`
		: magnet;
}

/**
 * What the "play in an external player" button should actually do for this
 * stream on this device:
 *
 * - `link` : navigate; the OS hands it to a player (or torrent app).
 * - `copy` : no scheme is registered here (desktop + a direct URL), so the
 *   best we can do is put the URL on the clipboard for the viewer to paste.
 * - `null` : there is genuinely nothing to hand over, and the caller should
 *   not promise one.
 */
export type ExternalHandoff =
	| { kind: "link"; href: string }
	| { kind: "copy"; url: string }
	| null;

export function externalPlayerHandoff(
	stream: {
		url?: string | null;
		externalUrl?: string | null;
		infoHash?: string | null;
		name?: string | null;
	},
	userAgent: string,
	player: ExternalPlayer = "browser",
	options: HandoffOptions = {},
): ExternalHandoff {
	const direct = stream.url ?? stream.externalUrl ?? null;
	if (direct) {
		const deepLink = externalPlayerLink(direct, userAgent, player, options);
		return deepLink
			? { kind: "link", href: deepLink }
			: { kind: "copy", url: direct };
	}
	const magnet = magnetLink(stream.infoHash, stream.name);
	return magnet ? { kind: "link", href: magnet } : null;
}
