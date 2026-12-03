# Disco theme adaptation

The native panel uses the user-selected `disco-elysium-ui` system's **nocturne** palette, compact layout and host-controlled light/dark theme. Source is the local export whose README identifies `Darkshenshen/disco-elysium-ui-skill`, from the repository's local source export.

The two palettes now copy source **1.0.2** `tokens.json` values unchanged, including the corrected nocturne light ink/muted/accent/line colors. Backgrounds are muted paper or plum-black; narrative text uses Georgia/Chinese serif fallbacks; controls retain system sans-serif. Only the two retained structural paper SVGs are copied unchanged under `ui/textures` and inlined by the offline build. These are opaque images: light uses `multiply`, dark uses `soft-light` on body, Graph and dialog backgrounds. No opacity reduction or transparent-overlay interpretation is applied. Source portraits are not tinted, cropped or filtered.

The dialogue transcript uses voice labels and serif previews separated by fine rules; each record opens its full text through a labeled detail action. Factual lifecycle/status entries use smaller system notes, rather than pretending to be spoken dialogue. Members and Graph share the same portrait source. Portrait containers keep 720:1000 proportions. Rectangular controls, visible keyboard focus and 48px action targets replace rounded dashboard cards; long words and Chinese text wrap within the native panel.

CSS follows `data-theme` supplied by the MCP host, with system preference as the startup fallback. There is no external font request, independent theme script, persistent animation or page overflow clipping. Reduced-motion preference disables transitions and entrance effects. The existing interaction code and product wording remain owned by the UI module.

`tests/theme-contrast.test.mjs` computes WCAG luminance contrast for both actual CSS palettes: body/muted/accent text on both paper and surface, primary action labels, and necessary control boundaries. It additionally checks source 1.0.2's conservative light texture RGB minima `[180,171,156]` after multiply: the lowest nocturne text ratio is 4.633:1 and the lowest necessary boundary ratio is 3.110:1. Dark texture channels remain below neutral gray, so soft-light darkens the base; plain-background checks conservatively bound contrast for light foregrounds. Hash checks tie these assumptions to the exact texture bytes. Native rendering and responsive visual checks remain part of root's final acceptance.

Retained source assets:

| File | Bytes | SHA256 |
|---|---:|---|
| paper-light.svg | 77252 | a955f1fd095d8d0ca4f68c3661a5d6c797a78c6b2c38f15f64d57fbb9b252e37 |
| paper-dark.svg | 77240 | bc3bff4e9f0b163dd185b4d4376995dc854d7313b3a4ab86f2a35cadccdc99e0 |

The previous footer portrait-credit styles were removed when attribution moved into the copyright dialog. Existing text-button styles keep that entry accessible without displaying a permanent credit block.

## Swarm composition (1.2.0)

The provided Antigravity screenshots guide information hierarchy while Disco colors, paper and original portraits remain. The app fills the width granted by the native host, with 720px as the primary composition and responsive layouts at 360px and 1100px; CSS never forces the host wider with a minimum width or hidden overflow. A compact toolbar combines brand, team selector and refresh. Four tabs lead to Overview, dialogue Board, compact member roster and the graph.

Overview uses goal, recorded completion details, expandable member workstreams, coordinator summary and a horizontal portrait selector. Desktop workstreams can use two columns above 900px; narrow layouts stay single-column. Only the portrait selector has its own horizontal scroll. Compact Board rows keep author/recipient together and sequence/time on the right, with an explicit full-detail action for truncated previews. Member rows put identity, role and recent-message context together; coordinator stays first.

Motion is finite and evidence-driven: a 180ms tab entrance, 260ms new-event/new-member entrance and one 900ms recent-activity emphasis. The UI applies these classes only to actual new records or tab changes, never every poll. Reduced-motion disables them. No looping decorative activity implies agents are working.

The Graph uses responsive SVG honeycomb cells with original portraits, visible keyboard focus, text status and distinct historical/blocked outlines. Its renderer owns evidence-triggered position and message motion; CSS provides no repeating graph animation. The SVG has no fixed maximum height, allowing larger layouts to retain their geometry within the available host width. The edge detail list remains available below the visualization.
