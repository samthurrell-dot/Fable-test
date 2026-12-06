# 06 – the glass lightbulb: rounds

A clear filament bulb on a studio cove, path traced live in one fragment shader: thin-shell globe,
solid glass stem and pinch, dispersion in the thick glass only, a coiled filament that warms from
red to white, soft boxes seen in the glass. The switch and the dimmer never reset the picture: the
studio light and the filament light accumulate in two layers and are mixed at display.

## v1 (6 Dec 2026)
Fixed during v1, each seen in a still: white dots (NaN in the running average), a smoky globe (the
wrong medium inside the inner shell), a hard horizon (now a cove), grainy reflections of the soft
boxes (looked up along the mirror direction), rainbow speckle (dispersion only in thick glass),
the filament tint (now the colour of the temperature scaled by its brightness).

**How it was checked:** stills at five views read one by one in headless Edge on this PC.
Not yet: frame rate at 1920×1080, the phone, rounds.
