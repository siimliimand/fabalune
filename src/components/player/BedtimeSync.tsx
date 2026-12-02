"use client";

import { useLayoutEffect } from "react";
import { applyBedtimeFromDevice } from "@/lib/player/bedtime";

/**
 * Applies bedtime mode on the client for the error pages that arrive as a
 * browser-rendered shell (see applyBedtimeFromDevice). A layout effect, so it
 * runs before the first paint of the rendered page.
 */
export function BedtimeSync() {
	useLayoutEffect(() => {
		applyBedtimeFromDevice();
	}, []);
	return null;
}
