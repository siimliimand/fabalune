import { getTranslations } from "next-intl/server";
import type { PlayerStrings } from "@/components/player/Player";

/**
 * The player's and bedtime toggle's pre-formatted strings (add-audio-player
 * task 2.5). Client components receive strings as props — there is no
 * client-side next-intl provider (the established catalog-browser pattern);
 * the tale and episode pages call these server-side and pass the results
 * down. All labels live in the `player` message namespace, the bedtime ones
 * included.
 */
export async function getPlayerStrings(): Promise<PlayerStrings> {
	const t = await getTranslations("player");
	return {
		play: t("play"),
		pause: t("pause"),
		seek: t("seek"),
		sleep: t("sleep"),
		sleepOff: t("sleepOff"),
		sleepMinutes: t("sleepMinutes"),
		sleepEndOfEpisode: t("sleepEndOfEpisode"),
		narrationNote: t("narrationNote"),
		fallback: t("fallback"),
	};
}

export async function getBedtimeStrings(): Promise<{
	label: string;
	on: string;
	off: string;
}> {
	const t = await getTranslations("player");
	return {
		label: t("bedtime"),
		on: t("bedtimeOn"),
		off: t("bedtimeOff"),
	};
}
