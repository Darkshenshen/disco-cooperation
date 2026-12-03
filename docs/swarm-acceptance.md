# Swarm layout and motion acceptance — 1.2.0

Implemented against the four user-supplied Antigravity Swarm screenshots, preserving the requested Disco Elysium visual style and original skill portraits. The compact copyright entry and structural textures from source skill 1.0.2 remain.

- Four Chinese tabs: 概览、看板、成员、关系图. Default overview includes goal, recorded member progress, expandable workstreams, coordinator and portrait selector.
- Full supplied viewport width, tested at 360, 720 and 1100 px; compact message/member rows and honeycomb workstreams.
- Page transitions, new-record entrance, keyed graph member movement, directed message packets and finite recent-member indicator. No repeated animation on unchanged polling. Reduced motion disables motion.
- Completion requires explicit recorded evidence; reports/archive alone are not completion. Replay uses only evidence up to the selected point.
- Coordination button/dialog and sendMessage path removed. Artwork copyright remains available through compact details/link entry.

## Verification

Root ran final npm run build and npm test: 50/50 passed, exit 0. Includes source and isolated bundled MCP protocol, data boundaries, portrait hashes, texture/contrast, overview, replay, activity and display-mode behavior.

Root browser acceptance used an explicitly labeled local QA host, not the Codex native host: 720 light overview/members/graph; 360 dark Board and details; 1100 dark overview. New-message control produced one graph packet, unchanged refresh produced zero; roster reordering preserved member identity. Members showed one recent-activity indicator/pulse after a new own message, then retained the indicator without a repeated pulse on refresh. Arrow-key tab navigation, detail open/close, timeline origin (no future statuses/edges) and historical blocked status verified.

Independent review found and resolved replay status reconstruction; final review reported no remaining blockers. Original image bytes are preserved. Supported fullscreen is requested once through the host SDK; actual native panel width remains controlled by Codex. Browser fixture verification does not establish native frame resizing.

Installation uses the existing official CLI local marketplace update. Refresh/restart Codex and reopen the panel to load the updated plugin process/resource when needed.

Installed version 1.2.0 confirmed. SHA-256 hashes of installed HTML, server and plugin manifest match the built marketplace artifacts. Task-owned QA server stopped and its listener closed. Team records archived with explicit per-member acceptance evidence retained.
