"""Build QareebGo logo assets (SVG) from vector shapes + Noto Sans ExtraBold glyph outlines.

Usage (needs fontTools):  python brand/scripts/build_logo.py
Writes SVGs into brand/. PNG exports are made by brand/scripts/export_png.sh.

The symbol is a vector redraw of the original supplied artwork (pin + shop + speed
lines + wheels). The wordmark text is converted to paths so it renders identically
everywhere without needing the font installed.
"""

from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

GREEN = '#16921B'
DARK = '#222F2C'
WHITE = '#FFFFFF'
FONT = '/usr/share/fonts/truetype/noto/NotoSans-ExtraBold.ttf'
OUT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------- symbol
# Drawn in the original artwork's coordinate space (1254 x 1254 canvas).
# Symbol bounds (square): x 300..880, y 230..810.
SYMBOL_BOX = (300, 230, 580, 580)

PIN = 'M668 722 L542.3 587.4 A172 172 0 1 1 793.7 587.4 Z'


def awning_path() -> str:
	# Top edge 575..762 at y=388, bottom 535..805 at y=460, five scallops.
	d = 'M575 388 L762 388 L805 460'
	x = 805
	for _ in range(5):
		d += f' A27 27 0 0 1 {x - 54} 460'
		x -= 54
	return d + ' Z'


def stripe(i: int) -> str:
	# White stripe in scallop segment i (0 = left), between top and bottom edges.
	def top_x(bx: float) -> float:
		return 575 + (bx - 535) * (187 / 270)

	left, right = 535 + 54 * i + 7, 535 + 54 * (i + 1) - 7
	return (
		f'M{top_x(left) + 2:.1f} 402 L{top_x(right) - 2:.1f} 402 '
		f'L{right:.1f} 460 A{(right - left) / 2:.1f} {(right - left) / 2:.1f} 0 0 1 {left:.1f} 460 Z'
	)


def symbol_group() -> str:
	return f'''<g id="symbol">
	<defs><clipPath id="pin-inside"><path d="{PIN}"/></clipPath></defs>
	<g fill="none" stroke="{GREEN}" stroke-width="30" stroke-linecap="round">
		<path d="M397 532 H462"/><path d="M338 582 H492"/><path d="M409 636 H533"/>
	</g>
	<path d="{PIN}" fill="{WHITE}"/>
	<g clip-path="url(#pin-inside)">
		<g stroke="{GREEN}" stroke-width="14" stroke-linecap="round">
			<path d="M586 470 V720"/><path d="M764 470 V720"/>
		</g>
		<rect x="637" y="524" width="62" height="84" rx="4" fill="{DARK}"/>
	</g>
	<path d="{awning_path()}" fill="{GREEN}" stroke="{GREEN}" stroke-width="12" stroke-linejoin="round"/>
	<path d="{stripe(1)}" fill="{WHITE}"/>
	<path d="{stripe(3)}" fill="{WHITE}"/>
	<path d="{PIN}" fill="none" stroke="{GREEN}" stroke-width="36" stroke-linejoin="round"/>
	<g fill="{WHITE}" stroke="{DARK}" stroke-width="26">
		<circle cx="556" cy="716" r="27"/><circle cx="756" cy="716" r="27"/>
	</g>
</g>'''


# ---------------------------------------------------------------- wordmark
def wordmark(x: float, baseline: float, size: float) -> tuple[str, float]:
	"""Return (svg group, total advance width) for 'QareebGo' at the given position."""
	font = TTFont(FONT)
	glyphs = font.getGlyphSet()
	cmap = font.getBestCmap()
	scale = size / font['head'].unitsPerEm
	tracking = -0.01 * size
	parts, cursor = [], x
	for i, ch in enumerate('QareebGo'):
		name = cmap[ord(ch)]
		pen = SVGPathPen(glyphs)
		glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, baseline)))
		colour = GREEN if i >= 6 else DARK
		parts.append(f'<path fill="{colour}" d="{pen.getCommands()}"/>')
		cursor += glyphs[name].width * scale + tracking
	return '<g id="wordmark">' + ''.join(parts) + '</g>', cursor - x - tracking


def svg(view_box: tuple[float, float, float, float], body: str, title: str) -> str:
	vb = ' '.join(f'{v:g}' for v in view_box)
	return (
		f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{title}">'
		f'<title>{title}</title>{body}</svg>\n'
	)


def main() -> None:
	sx, sy, sw, sh = SYMBOL_BOX

	# 1. Symbol only (square-ish, used for app icon, favicon, header).
	(OUT / 'qareebgo-symbol.svg').write_text(svg(SYMBOL_BOX, symbol_group(), 'QareebGo'))

	# 2. Stacked logo: symbol above wordmark (like the original artwork).
	size = 215
	_, width = wordmark(0, 0, size)
	wx = 570 - width / 2
	mark, _ = wordmark(wx, 985, size)
	left = min(sx, wx) - 40
	stacked_box = (left, sy - 40, max(sx + sw, wx + width) + 40 - left, 1040 - sy + 80)
	(OUT / 'qareebgo-logo-stacked.svg').write_text(
		svg(stacked_box, symbol_group() + mark, 'QareebGo'),
	)

	# 3. Horizontal logo: symbol left, wordmark right (website header, documents).
	hsize = 270
	mark_h, width_h = wordmark(sx + sw + 30, 615, hsize)
	horiz_box = (sx - 10, sy - 10, sw + 30 + width_h + 30, sh + 20)
	(OUT / 'qareebgo-logo-horizontal.svg').write_text(
		svg(horiz_box, symbol_group() + mark_h, 'QareebGo'),
	)


if __name__ == '__main__':
	main()
