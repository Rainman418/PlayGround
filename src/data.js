// Shared world constants (also used by the illustrated minimap).
export const TOWN = { x: 0, z: -2, r: 28, name: 'Sanctuary of Aelthir', sub: 'The Hearth of Twilight' };
export const TREE = { x: 0, z: -6 };
export const FOREST = { x: 44, z: -38, r: 30, name: 'Gloamcap Grove', sub: 'Bioluminescent Twilight Forest' };
export const RUINS = { x: -44, z: -34, r: 27, name: 'Sunken Ruins', sub: 'Weathered Stones of the First Age' };
export const POND = { x: 46.5, z: -40, r: 5.0 };
export const WARDSTONE_POS = { x: -44, z: -38.0 };
export const GROVE_HEART_POS = { x: 43.4, z: -36.2 };
export const MAREN_POS = { x: 2.8, z: 5.8 };
export const PLAYER_START = { x: 0, z: 12.6 };

export const HOUSE_DEFS = [
  { x: -14.8, z: 7.8, w: 6.4, d: 5.2, wallH: 3.1, roofH: 2.5, roof: 'slate', plaster: '#ead7bb', roofColor: '#5e6288', accent: 0, chimney: true },
  { x: 15.2, z: 7.2, w: 6.0, d: 5.2, wallH: 3.0, roofH: 2.4, roof: 'clay', plaster: '#debdb0', roofColor: '#b7776a', accent: 1, chimney: true },
  { x: -18.4, z: -8.6, w: 6.8, d: 5.6, wallH: 3.5, roofH: 2.7, roof: 'clay', plaster: '#e6d0a8', roofColor: '#b77a66', accent: 2, chimney: true },
  { x: 18.8, z: -8.0, w: 6.6, d: 5.4, wallH: 3.3, roofH: 2.6, roof: 'slate', plaster: '#d8c9b3', roofColor: '#60648c', accent: 3, chimney: false },
  { x: -10.2, z: -22.4, w: 6.2, d: 5.2, wallH: 3.0, roofH: 2.4, roof: 'slate', plaster: '#ddc8b9', roofColor: '#5c6086', accent: 4, chimney: true },
  { x: 11.0, z: -22.6, w: 6.4, d: 5.2, wallH: 3.0, roofH: 2.5, roof: 'clay', plaster: '#ecd7b6', roofColor: '#bf7f6c', accent: 5, chimney: true },
  { x: -26.2, z: 1.6, w: 5.8, d: 5.0, wallH: 2.9, roofH: 2.3, roof: 'clay', plaster: '#d9c2ad', roofColor: '#b37767', accent: 6, chimney: false },
  { x: 26.0, z: 0.6, w: 6.0, d: 5.0, wallH: 2.9, roofH: 2.3, roof: 'slate', plaster: '#e5d2ba', roofColor: '#5d6187', accent: 7, chimney: true },
];

export const ROADS = [
  [[0, 30], [0, 22], [0, 15], [0, 8], [0, 2]],
  [[14, -12], [20, -16], [25, -21], [31, -25], [37, -30], [41, -34]],
  [[-14, -12], [-20, -16], [-25, -20], [-31, -24], [-37, -26], [-42, -27]],
  [[0, 26], [9, 28], [18, 27], [27, 22], [34, 15]],
];
