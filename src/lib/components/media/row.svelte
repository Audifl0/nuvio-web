<script lang="ts">
	import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
	import { fly } from "svelte/transition";
	import type { MetaPreview } from "#lib/addons/index.js";
	import ScrollRail from "#lib/components/layout/scroll-rail.svelte";
	import { reduced } from "#lib/core/motion.js";
	import { m } from "#lib/i18n/index.js";
	import MediaPoster from "./poster.svelte";

	let {
		title,
		items,
		href,
		titleHidden = false,
		preload = "hover",
	}: {
		title: string;
		items: MetaPreview[];
		href?: string;
		/** Keep the heading for screen readers but don't show it. */
		titleHidden?: boolean;
		preload?: "hover" | "tap";
	} = $props();
</script>

{#if items.length > 0}
	<section class="group/row flex flex-col gap-3">
		<div class="flex items-baseline justify-between gap-4 max-md:items-center">
			<h2 class={titleHidden ? "sr-only" : "text-xl font-semibold tracking-tight"}>
				{title}
			</h2>
			{#if href}
				<a
					{href}
					aria-label={m.media_see_all()}
					class="flex shrink-0 items-center gap-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground max-md:size-9 max-md:justify-center max-md:rounded-full max-md:bg-foreground/10 max-md:text-foreground"
				>
					<span class="max-md:hidden">{m.media_see_all()}</span>
					<ChevronRightIcon class="size-4 max-md:size-5" />
				</a>
			{/if}
		</div>

		<ScrollRail label={title} trackClass="snap-x scroll-px-2 gap-4 pt-1 pb-2">
			{#each items as item, i (`${item.type}:${item.id}`)}
				<!-- A card scrolled out to the side is never painted, so it keeps
				     its first-paint height guess and stretches the whole row: the
				     guess stays below the real card height here. -->
				<div
					class="w-40 shrink-0 snap-start content-auto [contain-intrinsic-size:auto_16rem] sm:w-44"
					in:fly={reduced({
						y: 10,
						duration: 240,
						delay: Math.min(i, 10) * 30,
					})}
				>
					<MediaPoster {item} {preload} class="w-full" />
				</div>
			{/each}
		</ScrollRail>
	</section>
{/if}
