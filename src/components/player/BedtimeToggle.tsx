"use client";

import { useEffect, useState } from "react";
import { isBedtimeOn, setBedtime, storeBedtime } from "@/lib/player/bedtime";

/**
 * The bedtime toggle (add-audio-player task 2.4, design decision 7): a
 * plain push button rendered beside the player that flips the
 * `[data-bedtime]` theme on <html> and persists the choice device-locally
 * (the ADDED "Bedtime preference remembered" requirement). The pre-paint
 * bootstrap in the [lang] layout re-applies it before first paint on later
 * visits. Strings arrive as props (no client-side next-intl provider).
 */
export function BedtimeToggle({
	strings,
}: {
	strings: { label: string; on: string; off: string };
}) {
	const [on, setOn] = useState(false);

	// Read the applied theme on mount (the bootstrap may already have set it).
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
			className="rounded border border-neutral-300 px-2 py-1 text-sm hover:bg-neutral-100"
		>
			{on ? strings.on : strings.off}
		</button>
	);
}
