import { ENABLED_LANGUAGES } from "@/lib/languages";
import { llmsTxt } from "@/lib/seo/llms-txt";

// The site guide for AI assistants (seo-discovery "Site guide for AI
// assistants"). Static, like robots.txt: baked at build with the fixed
// production origin. A build without ALLOW_INDEXING still serves it, and the
// global `X-Robots-Tag: noindex` header (next.config.ts) covers it like every
// other response, so a dark site advertises nothing.
export const dynamic = "force-static";

const BUILD_ORIGIN = "https://fabaluna.com";

export function GET(): Response {
	return new Response(llmsTxt({ origin: BUILD_ORIGIN, languages: ENABLED_LANGUAGES }), {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=3600",
		},
	});
}
