// Board-tape colours: one lightness, sixteen hues, so dark ink reads on all of them.
export const TAPE = {
  coral: '#e58a78', brick: '#cf7f6d', peach: '#e6a274', amber: '#dba85a', straw: '#cfb75e', olive: '#afb95f',
  moss: '#8dbb6b', fern: '#6fbd87', jade: '#5fbda2', teal: '#5bb8bb', sky: '#6cb2d6', denim: '#86a6df',
  iris: '#a49be2', orchid: '#c093d6', rose: '#db8fb6', chalk: '#cfc8b9',
};
export const COLORS = Object.keys(TAPE);
/** Colour a new track gets from what it plays. */
export const ROLE_COLOR = {
  drums: 'amber', perc: 'straw', bass: 'denim', keys: 'fern', piano: 'jade', pad: 'iris', strings: 'orchid', lead: 'coral', pluck: 'peach', bell: 'sky',
  organ: 'brick', guitar: 'olive', brass: 'peach', vocal: 'rose', sfx: 'rose', audio: 'teal', bus: 'chalk', master: 'chalk', arp: 'teal',
};
export const colorHex = (c) => TAPE[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : TAPE.chalk);
