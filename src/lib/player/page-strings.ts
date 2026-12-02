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
		resume: t("resume"),
		skipBack: t("skipBack"),
		skipForward: t("skipForward"),
		seek: t("seek"),
		sleep: t("sleep"),
		sleepOff: t("sleepOff"),
		// t.raw, not t(): the message is an ICU template ("{minutes} min") the
		// Player fills in at runtime (Player.tsx .replace). Plain t() lacks the
		// variable: dev renders the message KEY ("player.sleepMinutes") and
		// prod builds only recover via next-intl's error path — behaviour an
		// upgrade could change. t.raw is the template, deterministically,
		// in both modes (2026-11-28 critique hotfix).
		sleepMinutes: t.raw("sleepMinutes") as string,
		sleepEndOfEpisode: t("sleepEndOfEpisode"),
		lockedNextHint: t("lockedNextHint"),
		audioError: t("audioError"),
		narrationNote: t("narrationNote"),
		fallback: t("fallback"),
		// Templates filled in by the Player at runtime (the sleepMinutes
		// pattern above): t.raw keeps the placeholders intact.
		positionOf: t.raw("positionOf") as string,
		goodNight: t("goodNight"),
		listenAgain: t("listenAgain"),
		stopMusic: t("stopMusic"),
		musicAfterStory: t("musicAfterStory"),
		musicOff: t("musicOff"),
		musicHours: t.raw("musicHours") as string,
		bedtimeMusic: t("bedtimeMusic"),
	};
}

export async function getBedtimeStrings(): Promise<{
	label: string;
	short: string;
}> {
	const t = await getTranslations("player");
	return {
		label: t("bedtime"),
		short: t("bedtimeShort"),
	};
}
