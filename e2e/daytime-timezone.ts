/**
 * The e2e suites' default time zone (refine-bedtime-ritual task 7.1).
 *
 * Pages now open in bedtime mode between 19:00 and 06:00 on the DEVICE's
 * local clock when no choice is stored (player "Bedtime preference
 * remembered"). Suites that assert the daylight presentation would flip
 * whenever CI happens to run in the evening. Instead of freezing the clock
 * (the player's sleep-timer tests need real time to pass), every browser
 * context gets a fixed-offset zone chosen so its local time is around noon
 * when the run starts — leaving ~7 hours before 19:00. Tests of the evening
 * default override `timezoneId` to "UTC" and fix the clock explicitly.
 *
 * Etc/GMT zones carry an INVERTED sign: "Etc/GMT-3" is UTC+3.
 */
export function daytimeTimezone(now: Date = new Date()): string {
	const offset = 12 - now.getUTCHours(); // -11 … +12
	if (offset === 0) {
		return "UTC";
	}
	return offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}
