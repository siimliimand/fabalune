"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
	type CatalogFilterState,
	type FilterableStory,
	filterStories,
	isFilterEmpty,
	presentStoryTypes,
	showCatalogFilters,
} from "@/lib/catalog-filters";
import { CoverThumb } from "./CoverThumb";

/**
 * The catalog's interactive layer (task 3.2, design decision 4): the page
 * server-renders the full published list of the language into the initial
 * HTML — this component renders that same list (client components are
 * server-rendered too, so nothing depends on scripts for discovery) and
 * adds the filters over the payload without any network call. Strings arrive
 * as props: there is no client-side next-intl provider (design decision 5).
 */

/** Pre-formatted label strings the catalog page passes down. */
export type CatalogBrowserStrings = {
	legend: string;
	clear: string;
	/** The phone-width disclosure button's label, and its "{count}" variant. */
	filterToggle: string;
	filterToggleActive: string;
	typeLabel: string;
	typeAll: string;
	typeTale: string;
	typeBook: string;
	collectionLabel: string;
	collectionAll: string;
	ageLabel: string;
	ageAny: string;
	ageFrom: string;
	ageTo: string;
	lengthLabel: string;
	lengthAll: string;
	lengthShort: string;
	lengthMedium: string;
	lengthLong: string;
	resultNone: string;
	resultOne: string;
	resultMany: string;
	empty: string;
	/** The no-results state's one action: clear every filter. */
	emptyClear: string;
	storyTypeTale: string;
	storyTypeBook: string;
	storyAges: string;
	storyMinutes: string;
};

/** Minimal "{placeholder}" replacement for the few templated labels. */
function format(template: string, vars: Record<string, string | number>): string {
	return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}

const AGE_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function CatalogBrowser({
	stories,
	collections,
	strings,
	storyBasePath,
}: {
	stories: FilterableStory[];
	collections: Array<{ slug: string; name: string }>;
	strings: CatalogBrowserStrings;
	/** e.g. "/en/stories" — item hrefs are built from it (absolute, never relative). */
	storyBasePath: string;
}) {
	const [state, setState] = useState<CatalogFilterState>({});
	const filtered = useMemo(() => filterStories(stories, state), [stories, state]);
	// Small catalogs show the whole list and no controls; the type filter only
	// exists while both types do (content-catalog "Catalog browsing").
	const showFilters = showCatalogFilters(stories.length);
	const types = presentStoryTypes(stories);
	const dirty = !isFilterEmpty(state);
	// Phones see a single "Filter" disclosure instead of five selects above
	// the first story (refine-bedtime-ritual task 5.1); from `sm` up the panel
	// is always visible. The age range counts as one active filter.
	const [filtersOpen, setFiltersOpen] = useState(false);
	const activeCount = [
		state.type,
		state.collectionSlug,
		state.ageMin ?? state.ageMax,
		state.lengthBucket,
	].filter((value) => value !== undefined).length;

	const resultLabel =
		filtered.length === 0
			? strings.resultNone
			: filtered.length === 1
				? strings.resultOne
				: format(strings.resultMany, { count: filtered.length });

	return (
		<div>
			{showFilters && (
				<>
					<button
						type="button"
						onClick={() => setFiltersOpen((open) => !open)}
						aria-expanded={filtersOpen}
						aria-controls="catalog-filters"
						className="my-3 inline-flex min-h-11 items-center gap-2 rounded border border-neutral-300 px-3 text-sm font-medium transition-colors hover:bg-neutral-100 sm:hidden"
					>
						{activeCount > 0
							? format(strings.filterToggleActive, { count: activeCount })
							: strings.filterToggle}
						<span aria-hidden="true" className="text-neutral-500">
							{filtersOpen ? "▴" : "▾"}
						</span>
					</button>
					<form
						id="catalog-filters"
						aria-label={strings.legend}
						className={`${filtersOpen ? "grid" : "hidden"} my-4 gap-3 rounded-lg border border-neutral-200 p-3 sm:grid sm:grid-cols-2 lg:grid-cols-4`}
					>
						{types.length > 1 && (
							<label className="text-sm">
								<span className="mb-1 block font-medium">{strings.typeLabel}</span>
								<select
									value={state.type ?? ""}
									onChange={(event) =>
										setState((current) => ({
											...current,
											type:
												event.target.value === ""
													? undefined
													: (event.target.value as "tale" | "book"),
										}))
									}
									className="min-h-11 w-full rounded border border-neutral-500 bg-white p-1.5"
								>
									<option value="">{strings.typeAll}</option>
									{types.includes("tale") && <option value="tale">{strings.typeTale}</option>}
									{types.includes("book") && <option value="book">{strings.typeBook}</option>}
								</select>
							</label>
						)}

						<label className="text-sm">
							<span className="mb-1 block font-medium">{strings.collectionLabel}</span>
							<select
								value={state.collectionSlug ?? ""}
								onChange={(event) =>
									setState((current) => ({
										...current,
										collectionSlug: event.target.value === "" ? undefined : event.target.value,
									}))
								}
								className="min-h-11 w-full rounded border border-neutral-500 bg-white p-1.5"
							>
								<option value="">{strings.collectionAll}</option>
								{collections.map((collection) => (
									<option key={collection.slug} value={collection.slug}>
										{collection.name}
									</option>
								))}
							</select>
						</label>

						<fieldset className="text-sm">
							<legend className="mb-1 font-medium">{strings.ageLabel}</legend>
							<div className="flex items-center gap-1">
								<select
									aria-label={strings.ageFrom}
									value={state.ageMin ?? ""}
									onChange={(event) =>
										setState((current) => ({
											...current,
											ageMin: event.target.value === "" ? undefined : Number(event.target.value),
										}))
									}
									className="min-h-11 w-full rounded border border-neutral-500 bg-white p-1.5"
								>
									<option value="">{strings.ageAny}</option>
									{AGE_OPTIONS.map((age) => (
										<option key={age} value={age}>
											{age}
										</option>
									))}
								</select>
								<span aria-hidden="true">–</span>
								<select
									aria-label={strings.ageTo}
									value={state.ageMax ?? ""}
									onChange={(event) =>
										setState((current) => ({
											...current,
											ageMax: event.target.value === "" ? undefined : Number(event.target.value),
										}))
									}
									className="min-h-11 w-full rounded border border-neutral-500 bg-white p-1.5"
								>
									<option value="">{strings.ageAny}</option>
									{AGE_OPTIONS.map((age) => (
										<option key={age} value={age}>
											{age}
										</option>
									))}
								</select>
							</div>
						</fieldset>

						<label className="text-sm">
							<span className="mb-1 block font-medium">{strings.lengthLabel}</span>
							<select
								value={state.lengthBucket ?? ""}
								onChange={(event) =>
									setState((current) => ({
										...current,
										lengthBucket:
											event.target.value === ""
												? undefined
												: (event.target.value as "short" | "medium" | "long"),
									}))
								}
								className="min-h-11 w-full rounded border border-neutral-500 bg-white p-1.5"
							>
								<option value="">{strings.lengthAll}</option>
								<option value="short">{strings.lengthShort}</option>
								<option value="medium">{strings.lengthMedium}</option>
								<option value="long">{strings.lengthLong}</option>
							</select>
						</label>
					</form>
				</>
			)}

			<div className="flex items-center justify-between">
				<p aria-live="polite" className="text-sm text-neutral-500">
					{resultLabel}
				</p>
				{dirty && (
					<button
						type="button"
						onClick={() => setState({})}
						className="inline-flex min-h-11 items-center text-sm underline hover:no-underline"
					>
						{strings.clear}
					</button>
				)}
			</div>

			{filtered.length === 0 ? (
				<div className="my-8 text-center">
					<p className="text-neutral-600">{strings.empty}</p>
					<button
						type="button"
						onClick={() => setState({})}
						className="mt-3 inline-flex min-h-11 items-center rounded border border-neutral-900 bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
					>
						{strings.emptyClear}
					</button>
				</div>
			) : (
				<ul className="card-grid my-4 grid gap-3 sm:grid-cols-2">
					{filtered.map((story) => (
						<li
							key={story.slug}
							className="relative rounded-lg border border-neutral-200 p-4 transition-colors hover:border-neutral-400"
						>
							<CoverThumb
								src={story.coverSrc}
								alt={story.coverAlt}
								title={story.title}
								className="mb-3"
							/>
							<h2 className="font-semibold">
								<Link
									href={`${storyBasePath}/${story.slug}`}
									className="hover:underline after:absolute after:inset-0 after:rounded-lg"
								>
									{story.title}
								</Link>
							</h2>
							<p className="mt-1 text-sm text-neutral-500">
								{story.totalMinutes !== null && (
									<>
										{format(strings.storyMinutes, { minutes: story.totalMinutes })}
										{" · "}
									</>
								)}
								{story.type === "tale" ? strings.storyTypeTale : strings.storyTypeBook}
								{" · "}
								{format(strings.storyAges, { min: story.ageMin, max: story.ageMax })}
							</p>
							<p className="mt-2 text-sm text-neutral-700">{story.summary}</p>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
