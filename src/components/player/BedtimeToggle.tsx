"use client";

import { useEffect, useState } from "react";
import { isBedtimeOn, setBedtime, storeBedtime } from "@/lib/player/bedtime";

/**
 * The bedtime toggle (add-audio-player task 2.4; moved to the site header by
 * refine-bedtime-ritual decision 2): a compact push button on EVERY public
 * page that flips the `[data-bedtime]` theme on <html> and persists the
 * EXPLICIT choice device-locally ("on" or "off" — an explicit choice always
 * beats the evening default; player "Bedtime preference remembered"). The
 * pre-paint bootstrap applies the remembered choice or the clock before
 * first paint on later visits, so this button never causes a theme flash.
 *
 * The visible text names the action ("Bedtime"), never a status (the
 * 2026-12-01 critique: "Bedtime mode is off" read as a status line);
 * `aria-pressed` carries the state. Glyph-only below `sm`; the hit area is
 * 44×44 px everywhere. Strings arrive as props (no client-side next-intl).
 */
export function BedtimeToggle({ strings }: { strings: { label: string; short: string } }) {
	const [on, setOn] = useState(false);

	// Read the applied theme on mount (the bootstrap has already decided it).
	useEffect(() => {
		setOn(isBedtimeOn());
	}, []);

	const toggle = () => {
		const next = !on;
		setOn(next);
		setBedtime(next);
		storeBedtime(next);
	};

	return (
		<button
			type="button"
			onClick={toggle}
			aria-pressed={on}
			aria-label={strings.label}
			data-testid="bedtime-toggle"
			className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded border border-neutral-300 px-2 text-sm text-neutral-600 transition-colors hover:bg-neutral-100"
		>
			{/* A plain crescent — the one glyph besides play and heart (DESIGN.md). */}
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				className="h-4 w-4"
				fill={on ? "currentColor" : "none"}
				stroke="currentColor"
				strokeWidth="1.5"
			>
				<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
			</svg>
			<span className="hidden sm:inline">{strings.short}</span>
		</button>
	);
}
