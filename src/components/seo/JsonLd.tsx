import { type JsonLdNode, serializeJsonLd } from "@/lib/seo/jsonld";

/**
 * One structured-data script (add-seo-base task 2.2, design decision 3).
 * A native `<script>` tag — JSON-LD is data, not executable code — rendered
 * server-side so the markup never depends on client scripts (seo-discovery).
 *
 * dangerouslySetInnerHTML is the mechanism (file-scoped linter override in
 * biome.json): the payload is a builder output scrubbed of `<` by
 * serializeJsonLd, and no user input reaches it unescaped.
 */
export function JsonLd({ node }: { node: JsonLdNode }) {
	return (
		<script
			type="application/ld+json"
			dangerouslySetInnerHTML={{ __html: serializeJsonLd(node) }}
		/>
	);
}
