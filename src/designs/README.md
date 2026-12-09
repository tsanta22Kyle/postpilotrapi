# Design preview rendering

`renderPreview` renders a deliberately limited subset to lossless WebP. It is
not wired to the preview HTTP route: that route still returns 501 until a real
generation and asset-storage gateway is implemented and tested. The renderer
fails explicitly when a visible layer or property is not supported; saving a
design does not imply that it can currently be rendered.

The supported background is empty (white) or `{ "color": "#RRGGBB" }`.
Visible layers use absolute integer `x`, `y`, `width`, and `height` canvas
coordinates and must fit inside the canvas. They are drawn by ascending
`zIndex`; hidden layers are not rendered.

- `IMAGE` and `ILLUSTRATION`: require an asset ID and rectangle geometry;
  optional `fit` is `contain` (default) or `cover`.
- `SHAPE`: supports only `shape: "RECTANGLE"` and a `fill: "#RRGGBB"`.
- `TEXT`: requires `text`, with optional `fontSize` (default 32) and
  `fill: "#RRGGBB"` (default black). Text is escaped before Pango rendering.
  Actual glyphs depend on fonts installed in the runtime image.

Other visible layer types, transformations, font selection, opacity, external
URLs and unrecognized properties are rejected. `LOW` and `STANDARD` limit the
longest output edge to 1024 and 2048 pixels respectively. The renderer limits
visible layers, total layer pixels, source bytes and decoded input pixels. It
accepts only PNG, JPEG and WebP originals, not SVG or animated inputs.

`createPreviewHandler` defines the integration seam, but is not registered in
the queue. A real gateway must resolve the claimed Generation and immutable
design version, check each asset is READY and belongs to the brand, enforce
streaming byte limits, upload output through the Assets module, and atomically
link the output and generation result under the durable job lease/fence.
External upload retries and orphan cleanup need an idempotent recovery policy.
Until those pieces, cancellation, failure reporting, polling and secure
temporary preview URLs are implemented and verified, US #14 remains incomplete.
