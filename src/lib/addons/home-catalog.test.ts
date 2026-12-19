import { describe, expect, it } from "vitest";
import { validateManifest } from "./manifest.ts";
import { isHomeCatalog } from "./types.ts";

function catalogs(list: unknown[]) {
	const manifest = validateManifest({
		id: "org.test",
		version: "1.0.0",
		name: "Test",
		resources: ["catalog"],
		types: ["movie"],
		catalogs: list,
	});
	return manifest.catalogs;
}

describe("isHomeCatalog", () => {
	it("keeps a plain catalog and one whose extras are all optional", () => {
		const [plain, optional] = catalogs([
			{ type: "movie", id: "top" },
			{
				type: "movie",
				id: "new",
				extra: [{ name: "genre" }, { name: "skip" }],
			},
		]);
		expect(isHomeCatalog(plain)).toBe(true);
		expect(isHomeCatalog(optional)).toBe(true);
	});

	it("drops one that needs a genre, a year or a search, either spelling", () => {
		const list = catalogs([
			{
				type: "movie",
				id: "year",
				extra: [{ name: "genre", isRequired: true }],
			},
			{
				type: "movie",
				id: "search",
				extra: [{ name: "search", isRequired: true }],
			},
			{ type: "movie", id: "legacy", extraRequired: ["genre"] },
		]);
		expect(list.map(isHomeCatalog)).toEqual([false, false, false]);
	});

	it("drops one its addon keeps off home screens", () => {
		const [off, on] = catalogs([
			{ type: "movie", id: "off", showInHome: false },
			{ type: "movie", id: "on", showInHome: true },
		]);
		expect(isHomeCatalog(off)).toBe(false);
		expect(isHomeCatalog(on)).toBe(true);
	});
});
