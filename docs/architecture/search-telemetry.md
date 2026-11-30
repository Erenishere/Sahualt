# Search telemetry

Migration `20261121_013_search_telemetry_v1` adds anonymous search, result-position,
and click events. Catalog searches and the experimental FashionCLIP search paths
return a `searchId` when recording succeeds. The storefront sends the identifier
with a product click; the database records the click only when that product was
returned by that search. Each paginated response has its own identifier and positions
start at one for that response.

Events contain the search mode, presence of text/image/voice, product IDs, positions,
and timestamps. They contain no query or transcript text, audio, image, account ID,
or IP address. Consequently these events alone cannot reconstruct queries for relevance
judging. Voice provenance is caller-supplied and click events are anonymous and
unverified; neither should be interpreted as proof of a human action or conversion.
The `semantic` and `hybrid` mode labels describe legacy API modes; they do not establish
that a dense model or rank fusion ran.

The API uses the existing catalog-writer connection and narrowly granted database
functions. Search remains available if that connection or telemetry is unavailable;
in that case no `searchId` is returned and the API logs a warning on write failures.
This is best-effort telemetry, not a complete audit trail. Monitor those warnings
and provision the catalog writer and migrations before relying on coverage. The API
cleans up search events older than 30 days by default, including their results and
clicks. `SearchTelemetry:RetentionDays` can be set from 1 to 365. Cleanup runs on
startup and hourly, in batches of at most 5,000; monitor retention warnings for
failures or a backlog. The cleanup worker requires a configured catalog writer and
migration 014, and can fall behind under sustained volume. Operators should confirm
that the configured period fits their retention policy before deployment.

Telemetry does not validate ranking quality. The registered text evaluation remains
blocked until genuine human queries and independent relevance judgments are frozen.
FashionCLIP is experimental; neither its similarity nor click volume is an accuracy
measurement. The vector(3) prototype is not a production dense retriever.
