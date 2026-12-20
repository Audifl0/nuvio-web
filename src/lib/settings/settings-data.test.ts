import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NuvioClient } from "#lib/nuvio/index.js";
import { MemoryCache } from "#lib/services/cache.service.js";
import {
	forgetHomeLayout,
	forgetShellSettings,
	pullHomeLayout,
	pullSettingsBlob,
	pullShellSettings,
} from "./settings-data.ts";
import { DEFAULT_UI_SETTINGS } from "./ui-settings.ts";

function nuvioWith(result: unknown | Error): NuvioClient {
	return {
		settings: {
			pull: vi
				.fn()
				.mockImplementation(() =>
					result instanceof Error
						? Promise.reject(result)
						: Promise.resolve(result),
				),
		},
	} as unknown as NuvioClient;
}

describe("pullSettingsBlob", () => {
	it("returns the first blob's settings_json", async () => {
		const nuvio = nuvioWith([{ settings_json: { ui: { accent: "rose" } } }]);
		expect(await pullSettingsBlob(nuvio, 1)).toEqual({
			ui: { accent: "rose" },
		});
	});

	it("returns {} when there is no blob or the pull fails", async () => {
		expect(await pullSettingsBlob(nuvioWith([]), 1)).toEqual({});
		expect(await pullSettingsBlob(nuvioWith(new Error("x")), 1)).toEqual({});
	});
});

describe("pullShellSettings", () => {
	let cache = new MemoryCache();
	beforeEach(() => {
		cache = new MemoryCache();
	});
	let account = 0;
	// A fresh account per test: the cache is process-wide.
	const owner = () => `account-${++account}`;

	/** Answers `web` and `mobile` pulls with their own blob, or an error. */
	function nuvioByPlatform(blobs: Record<string, unknown>) {
		const pull = vi.fn(async ({ p_platform }: { p_platform: string }) => {
			const blob = blobs[p_platform];
			if (blob instanceof Error) {
				throw blob;
			}
			return blob === undefined ? [] : [{ settings_json: blob }];
		});
		return { nuvio: { settings: { pull } } as unknown as NuvioClient, pull };
	}

	afterEach(() => {
		vi.useRealTimers();
	});

	it("parses the web ui block and the mobile app's audio languages", async () => {
		const { nuvio } = nuvioByPlatform({
			web: { ui: { accent: "green", watchRegion: "ZZ" } },
			mobile: {
				features: {
					player_settings: {
						preferred_audio_language: " fr ",
						secondary_preferred_audio_language: "",
					},
				},
			},
		});
		const { ui, appAudio } = await pullShellSettings(nuvio, cache, owner(), 1);
		expect(ui.accent).toBe("green");
		expect(ui.watchRegion).toBe("auto");
		expect(ui.mode).toBe(DEFAULT_UI_SETTINGS.mode);
		expect(appAudio).toEqual({ preferred: "fr", secondary: null });
	});

	it("pulls once per account and profile until it expires", async () => {
		vi.useFakeTimers();
		const { nuvio, pull } = nuvioByPlatform({});
		const account = owner();
		await pullShellSettings(nuvio, cache, account, 1);
		await pullShellSettings(nuvio, cache, account, 1);
		expect(pull).toHaveBeenCalledTimes(2);
		await pullShellSettings(nuvio, cache, account, 2);
		await pullShellSettings(nuvio, cache, owner(), 1);
		expect(pull).toHaveBeenCalledTimes(6);
		vi.advanceTimersByTime(5 * 60_000);
		await pullShellSettings(nuvio, cache, account, 1);
		expect(pull).toHaveBeenCalledTimes(8);
	});

	it("falls back to defaults on a failed pull and doesn't keep them", async () => {
		const { nuvio, pull } = nuvioByPlatform({
			web: new Error("down"),
			mobile: new Error("down"),
		});
		const account = owner();
		expect(await pullShellSettings(nuvio, cache, account, 1)).toEqual({
			ui: DEFAULT_UI_SETTINGS,
			appAudio: { preferred: null, secondary: null },
		});
		await pullShellSettings(nuvio, cache, account, 1);
		expect(pull).toHaveBeenCalledTimes(4);
	});

	it("doesn't keep a pull that a save overtook", async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const { nuvio, pull } = nuvioByPlatform({});
		pull.mockImplementationOnce(async () => {
			await gate;
			return [];
		});
		const account = owner();
		const stale = pullShellSettings(nuvio, cache, account, 1);
		await vi.waitFor(() => expect(pull).toHaveBeenCalled());
		await forgetShellSettings(cache, account, 1);
		release();
		await stale;
		await pullShellSettings(nuvio, cache, account, 1);
		expect(pull).toHaveBeenCalledTimes(4);
	});

	it("pulls again once forgotten", async () => {
		const { nuvio, pull } = nuvioByPlatform({});
		const account = owner();
		await pullShellSettings(nuvio, cache, account, 1);
		await forgetShellSettings(cache, account, 1);
		await pullShellSettings(nuvio, cache, account, 1);
		expect(pull).toHaveBeenCalledTimes(4);
	});
});

describe("pullHomeLayout", () => {
	function homeNuvio(rows: unknown[] | Error) {
		const pull = vi.fn(() =>
			rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows),
		);
		return {
			nuvio: { homeCatalog: { pull } } as unknown as NuvioClient,
			pull,
		};
	}

	it("parses the saved layout and keeps it until forgotten", async () => {
		const cache = new MemoryCache();
		const { nuvio, pull } = homeNuvio([
			{ settings_json: { rows: ["a|movie|top"], hidden_catalogs: [] } },
		]);
		const layout = await pullHomeLayout(nuvio, cache, "u", 1);
		expect(layout.rows).toEqual(["a|movie|top"]);
		await pullHomeLayout(nuvio, cache, "u", 1);
		expect(pull).toHaveBeenCalledTimes(1);
		await forgetHomeLayout(cache, "u", 1);
		await pullHomeLayout(nuvio, cache, "u", 1);
		expect(pull).toHaveBeenCalledTimes(2);
	});

	it("is the empty layout on a failure or no row, and skips the cache without an account", async () => {
		const cache = new MemoryCache();
		const failing = homeNuvio(new Error("down"));
		expect((await pullHomeLayout(failing.nuvio, cache, "u", 1)).rows).toEqual(
			[],
		);
		await pullHomeLayout(failing.nuvio, cache, "u", 1);
		expect(failing.pull).toHaveBeenCalledTimes(2);

		// No layout of its own: the apps' shared one is asked for too.
		const empty = homeNuvio([]);
		await pullHomeLayout(empty.nuvio, cache, undefined, 1);
		await pullHomeLayout(empty.nuvio, cache, undefined, 1);
		expect(empty.pull).toHaveBeenCalledTimes(4);
	});

	it("does not keep a layout read while the shared one failed", async () => {
		const pull = vi.fn((params: { p_platform: string }) =>
			params.p_platform === "home_catalog_shared"
				? Promise.reject(new Error("down"))
				: Promise.resolve([]),
		);
		const nuvio = { homeCatalog: { pull } } as unknown as NuvioClient;
		const cache = new MemoryCache();
		await pullHomeLayout(nuvio, cache, "u", 1);
		await pullHomeLayout(nuvio, cache, "u", 1);
		expect(pull).toHaveBeenCalledTimes(4);
	});

	it("falls back to the layout the Nuvio apps share", async () => {
		const pull = vi.fn((params: { p_platform: string }) =>
			Promise.resolve(
				params.p_platform === "home_catalog_shared"
					? [
							{
								settings_json: {
									items: [
										{ addon_id: "b", type: "movie", catalog_id: "x", order: 1 },
										{
											addon_id: "a",
											type: "movie",
											catalog_id: "top",
											order: 0,
											enabled: false,
										},
									],
								},
							},
						]
					: [],
			),
		);
		const nuvio = { homeCatalog: { pull } } as unknown as NuvioClient;
		const layout = await pullHomeLayout(nuvio, new MemoryCache(), "u", 1);
		expect(layout).toEqual({
			rows: ["a|movie|top", "b|movie|x"],
			hidden_catalogs: ["a|movie|top"],
			shared: true,
		});
	});
});
