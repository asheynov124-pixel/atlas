// Drawn marks, engraved rather than iconic: one weight of line, slightly uneven, for places where a word will not fit.
const S = (vb: string, body: string, w: number, h: number, c = ''): string => `<svg class="gl ${c}" viewBox="${vb}" width="${w}" height="${h}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
/** The nine kinds of business, as small engravings (24 x 24). */
const TYPE = [
  // kiosk: a round street kiosk with a dome
  '<path d="M7 20.500V10.500H17V20.500M5.500 20.500H18.500M6 10.400C6.500 7 9 5.300 12 5 15 5.300 17.500 7 18 10.400ZM12 5V2.800M9.700 13.200H14.300V16.200H9.700ZM7 18H17"/>',
  // homes: three gables
  '<path d="M2.800 20.500H21.200M4 20.500V11L7.500 7.300 11 11V20.500M11 11V8.500L15.500 4 20 8.500V20.500M6.500 13.300H8.500M6.500 16.300H8.500M14 11H17M14 14H17M14.200 20.300V17H16.800V20.300"/>',
  // café: a cup with steam
  '<path d="M5 10.500H16.500C16.500 15.500 15 18.300 10.700 18.300 6.500 18.300 5 15.500 5 10.500ZM16.300 11.600C19.500 11 20.200 15.200 15.500 15.600M4 20.600H17.800M8.300 8C7.300 6.700 9.300 5.800 8.300 4.200M12 8C11 6.700 13 5.800 12 4.200"/>',
  // workshop: saw-tooth roof and chimney
  '<path d="M3 20.500V12L8 8.500V12L13 8.500V12L18 8.500V20.500ZM18 20.500H21.500M18 9V3.500H20.800V20.500M5.700 15H7.700M10.500 15H12.500M15 15H16.500"/>',
  // market: striped awning
  '<path d="M3.500 9.500 5.500 4.500H18.500L20.500 9.500C20.500 11.500 17.200 11.500 17.200 9.500 17.200 11.500 13.700 11.500 13.700 9.500 13.700 11.500 10.300 11.500 10.300 9.500 10.300 11.500 6.900 11.500 6.900 9.500 6.900 11.500 3.500 11.500 3.500 9.500ZM5 12V20.500H19V12M6.900 9.300 8.200 4.600M17.100 9.300 15.800 4.600M10.300 9.300 10.800 4.600M13.700 9.300 13.200 4.600M7.500 15.500H16.500"/>',
  // theatre: a proscenium with drawn curtains
  '<path d="M3 20.500H21M4.500 20.500V6.500C8 3 16 3 19.500 6.500V20.500M4.500 8.500C8 10.500 8.500 14 7.500 17.500M19.500 8.500C16 10.500 15.500 14 16.500 17.500M4.500 8.500C9.500 7.300 14.500 7.300 19.500 8.500M9 20.300C9.500 18.700 14.500 18.700 15 20.300"/>',
  // depot: two big doors
  '<path d="M2.800 20.500V10L12 4.500 21.200 10V20.500ZM6 20.300V13H11.300V20.300M12.700 20.300V13H18V20.300M6 16H11.300M12.700 16H18M9.500 9.700H14.500"/>',
  // hotel: a corner tower with a flag
  '<path d="M4.500 20.500V9H16.500V20.500M3 20.500H21M16.500 12H19.500V20.500M4.500 9 6.500 6H14.500L16.500 9M10.500 6V2.500L13.800 3.500 10.500 4.600M7.500 12V13.500M10.500 12V13.500M13.500 12V13.500M7.500 16V17.500M13.500 16V17.500M9.500 20.300V17.500H11.500V20.300"/>',
  // tower: setbacks and a mast
  '<path d="M7 20.500V13.500H8.800V8.500H10.500V5.500H13.500V8.500H15.200V13.500H17V20.500M5 20.500H19M12 5.300V1.800M12 8.500V20.300M10.500 11V13M13.500 11V13M9.500 16V18M14.500 16V18"/>',
]
export const typeGlyph = (k: number, size = 24, c = ''): string => S('0 0 24 24', TYPE[k] || '', size, size, c)
export const tick = (z = 18): string => S('0 0 20 20', '<path d="M4 10.800C6 12.300 7 13.800 8 15.800 10 10.800 12.500 7.300 16.500 4.200" stroke-width="1.800"/>', z, z, 'yes')
export const cross = (z = 18): string => S('0 0 20 20', '<path d="M5 5.200C8 8 11.500 11.500 15 15M15 5.200C11.500 8.500 8.500 11.500 5 15"/>', z, z, 'no')
export const up = (z = 20): string => S('0 0 20 20', '<path d="M10 16.500V4M5 8.800C7 7.800 9 6 10 3.800 11 6 13 7.800 15 8.800"/>', z, z)
export const bin = (z = 20): string => S('0 0 20 20', '<path d="M5.2 5.2L14.8 14.8M14.8 5.2L5.2 14.8"/>', z, z)
export const plus = (z = 20): string => S('0 0 20 20', '<path d="M4 10H16M10 4V16"/>', z, z)
export const chevron = (z = 16): string => S('0 0 16 16', '<path d="M3.500 6C5.500 7.500 7 9 8 10.800 9 9 10.500 7.500 12.500 6"/>', z, z)
/** An arched window, lit or dark. Used for badges, district counts and floors. */
export const lamp = (on: 'amber' | 'ice' | 'dark', w = 10, h = 16): string => `<svg class="lw ${on === 'dark' ? 'unlit' : on}" viewBox="0 0 10 16" width="${w}" height="${h}" aria-hidden="true"><path d="M1 15.300V5.600C1 2.700 2.700 1 5 1S9 2.700 9 5.600V15.300Z"/><path class="bar" d="M5 1V15M1 8.500H9"/></svg>`
/** The clock on the night: hands are set with setClock. */
export const CLOCK = `<svg class="dial" viewBox="-24 -24 48 48" aria-hidden="true"><defs><radialGradient id="cf" cx=".4" cy=".35"><stop offset="0" stop-color="#fff0cb"/><stop offset=".7" stop-color="#f3c67c"/><stop offset="1" stop-color="#b87732"/></radialGradient></defs><circle r="22" fill="#0b101a" opacity=".75"/><circle r="20" fill="url(#cf)"/><g stroke="#3a2512" stroke-width="1.6"><path d="M0-18V-14M0 18V14M18 0H14M-18 0H-14"/><path stroke-width=".8" d="M9-15.600 7.600-13.200M15.600-9 13.200-7.600M15.600 9 13.200 7.600M9 15.600 7.600 13.200M-9 15.600-7.600 13.200M-15.600 9-13.200 7.600M-15.600-9-13.200-7.600M-9-15.600-7.600-13.200"/></g><path class="hh" d="M-1.600 3 0-10.500 1.600 3Z" fill="#23150a"/><path class="mh" d="M-1.100 4 0-15.500 1.100 4Z" fill="#23150a"/><circle r="1.800" fill="#7a2c12"/></svg>`
