import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$app/env", () => ({ dev: false }));
vi.mock("$app/env/private", () => ({ NUVIO_DATA_DIR: "data" }));

import { DatabaseService } from "#lib/services/database.service.js";
import { isOnAllowlist, listAllowlist } from "./admin-data.ts";
import { handleAllowlistRequest } from "./allowlist-api.ts";

const TOKEN = "a".repeat(40);

function post(body: unknown, auth: string | null = `Bearer ${TOKEN}`) {
	const headers = new Headers({ "content-type": "application/json" });
	if (auth) {
		headers.set("authorization", auth);
	}
	return new Request("http://localhost/api/allowlist", {
		method: "POST",
		headers,
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

let db: Database;

beforeEach(() => {
	db = new Database(":memory:");
	DatabaseService.migrate(db);
});

describe("handleAllowlistRequest", () => {
	it("is a 404 when no token is configured", async () => {
		const response = await handleAllowlistRequest(
			post({ email: "a@b.co" }),
			"",
			() => db,
		);
		expect(response.status).toBe(404);
		expect(listAllowlist(db)).toEqual([]);
	});

	it("refuses a missing or wrong token", async () => {
		for (const auth of [null, "Bearer nope", `Basic ${TOKEN}`]) {
			const response = await handleAllowlistRequest(
				post({ email: "a@b.co" }, auth),
				TOKEN,
				() => db,
			);
			expect(response.status).toBe(401);
		}
		expect(listAllowlist(db)).toEqual([]);
	});

	it("adds the address, folded, and answers the same when it is already there", async () => {
		for (let i = 0; i < 2; i++) {
			const response = await handleAllowlistRequest(
				post({ email: "  New@Example.COM " }),
				TOKEN,
				() => db,
			);
			expect(response.status).toBe(204);
		}
		expect(isOnAllowlist(db, "new@example.com")).toBe(true);
		expect(listAllowlist(db)).toHaveLength(1);
		expect(listAllowlist(db)[0]?.addedBy).toBe("api");
	});

	it("rejects a body that is not one valid address", async () => {
		for (const body of ["{", { email: "nope" }, { email: 3 }, {}]) {
			const response = await handleAllowlistRequest(
				post(body),
				TOKEN,
				() => db,
			);
			expect(response.status).toBe(400);
		}
		const huge = await handleAllowlistRequest(
			post({ email: `${"x".repeat(5000)}@b.co` }),
			TOKEN,
			() => db,
		);
		expect(huge.status).toBe(413);
		expect(listAllowlist(db)).toEqual([]);
	});

	it("is a 503 without a database", async () => {
		const response = await handleAllowlistRequest(
			post({ email: "a@b.co" }),
			TOKEN,
			() => null,
		);
		expect(response.status).toBe(503);
	});
});
