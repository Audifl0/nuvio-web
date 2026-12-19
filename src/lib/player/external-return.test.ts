import { describe, expect, it } from "vitest";
import {
	openTicket,
	type ReturnTicket,
	returnedProgress,
	sealTicket,
} from "./external-return.ts";

const SECRET = "a".repeat(64);
const NOW = 1_800_000_000_000;
const TICKET: ReturnTicket = {
	userId: "user-1",
	profileId: 2,
	contentId: "tt0944947",
	contentType: "series",
	videoId: "tt0944947:1:3",
	season: 1,
	episode: 3,
	expiresAt: NOW + 60_000,
};

describe("return tickets", () => {
	it("round-trips, and the sealed form names nothing in clear", () => {
		const sealed = sealTicket(SECRET, TICKET);
		expect(openTicket(SECRET, sealed, NOW)).toEqual(TICKET);
		expect(sealed).not.toContain("user-1");
		expect(sealed).not.toContain("tt0944947");
	});

	it("refuses another server's key, tampering, junk and expiry", () => {
		const sealed = sealTicket(SECRET, TICKET);
		expect(openTicket("b".repeat(64), sealed, NOW)).toBeNull();
		const flipped = `${sealed.slice(0, -2)}${sealed.endsWith("A") ? "B" : "A"}${sealed.slice(-1)}`;
		expect(openTicket(SECRET, flipped, NOW)).toBeNull();
		expect(openTicket(SECRET, "nope", NOW)).toBeNull();
		expect(openTicket(SECRET, null, NOW)).toBeNull();
		expect(openTicket(SECRET, sealed, TICKET.expiresAt)).toBeNull();
	});

	it("refuses a well-sealed ticket with the wrong shape", () => {
		const bad = sealTicket(SECRET, {
			...TICKET,
			contentType: "channel",
		} as unknown as ReturnTicket);
		expect(openTicket(SECRET, bad, NOW)).toBeNull();
	});
});

describe("returnedProgress", () => {
	it("saves where the viewer stopped, in milliseconds", () => {
		expect(returnedProgress("stopped", "1234.5", "5400")).toEqual({
			position: 1_234_500,
			duration: 5_400_000,
		});
	});

	it("never saves past the end", () => {
		expect(returnedProgress("stopped", "6000", "5400")).toEqual({
			position: 5_400_000,
			duration: 5_400_000,
		});
	});

	it("counts played-to-the-end as watched, length known or not", () => {
		expect(returnedProgress("finished", null, "5400")).toEqual({
			position: 5_400_000,
			duration: 5_400_000,
		});
		expect(returnedProgress("finished", null, null)).toEqual({
			position: 60_000,
			duration: 60_000,
		});
	});

	it("saves nothing without a usable position", () => {
		expect(returnedProgress("stopped", null, "5400")).toBeNull();
		expect(returnedProgress("stopped", "0", "5400")).toBeNull();
		expect(returnedProgress("stopped", "abc", "5400")).toBeNull();
		expect(returnedProgress("stopped", "60", "0")).toBeNull();
		expect(returnedProgress(null, "-5", "5400")).toBeNull();
	});
});
