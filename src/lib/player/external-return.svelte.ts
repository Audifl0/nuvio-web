import { externalReturnUrl } from "./external-return.remote.ts";

type ReturnVideo = Parameters<typeof externalReturnUrl>[0];

/**
 * The return address for the video on screen, fetched while `enabled` (a
 * player that reports back is picked, and the meta is in). A new video gets
 * a new address; `url` is `null` until it arrives.
 */
export function createExternalReturn(
	enabled: () => boolean,
	video: () => ReturnVideo,
) {
	let url = $state<string | null>(null);
	$effect(() => {
		if (!enabled()) {
			url = null;
			return;
		}
		const current = video();
		let live = true;
		externalReturnUrl(current)
			.then((result) => {
				if (live) {
					url = result.url;
				}
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	});
	return {
		get url() {
			return url;
		},
	};
}
