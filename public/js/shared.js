// Gemeinsame Daten für Server und Browser.
export const W = 13, H = 9, MAX_PLAYERS = 4;
export const DIRS = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] };
export const OPPOSITE = { l: 'r', r: 'l', u: 'd', d: 'u' };

export const AVATARS = [
  { id: 'zack', name: 'Zack', color: '#ef5a4c' },
  { id: 'mampf', name: 'Mampf', color: '#9a6bef' },
  { id: 'fussel', name: 'Fussel', color: '#ffc83c' },
  { id: 'glotz', name: 'Glotz', color: '#23a896' },
  { id: 'blubb', name: 'Blubb', color: '#3fb8e0' },
  { id: 'stachel', name: 'Stachel', color: '#6fc04a' },
  { id: 'knorr', name: 'Knorr', color: '#b07a48' },
  { id: 'flocke', name: 'Flocke', color: '#dbe7f5' },
  { id: 'motte', name: 'Motte', color: '#f0a3c4' },
  { id: 'rosti', name: 'Rosti', color: '#9fb0bc' },
  { id: 'schnecko', name: 'Schnecko', color: '#c5dd4e' },
  { id: 'krah', name: 'Krah', color: '#6d79a8' },
];

// '#' = Säule (unzerstörbar). Kisten werden pro Runde zufällig verteilt.
// Die vier Ecken sind Startplätze und müssen samt Nachbarfeldern frei bleiben.
export const LEVELS = [
  { id: 'vorrat', name: 'Vorratskeller', wall: 'wallVent', floor: ['#2b8790', '#32949c'], crack: '#26777f', frame: '#e0c79f', crates: 0.68,
    map: ['.............', '.#.#.#.#.#.#.', '.............', '.#.#.#.#.#.#.', '.............', '.#.#.#.#.#.#.', '.............', '.#.#.#.#.#.#.', '.............'] },
  { id: 'wasch', name: 'Waschküche', wall: 'wallWash', floor: ['#6fa9c4', '#7cb5cf'], crack: '#5f98b3', frame: '#f3f0e6', crates: 0.66,
    map: ['.............', '.#.##.#.##.#.', '.#.........#.', '....#.#.#....', '.#.#.....#.#.', '....#.#.#....', '.#.........#.', '.#.##.#.##.#.', '.............'] },
  { id: 'wein', name: 'Weinkeller', wall: 'wallWine', floor: ['#7a3d56', '#864761'], crack: '#69324a', frame: '#d8a870', crates: 0.66,
    map: ['.............', '.#.#..#..#.#.', '...#.....#...', '.#...#.#...#.', '...#..#..#...', '.#...#.#...#.', '...#.....#...', '.#.#..#..#.#.', '.............'] },
  { id: 'heiz', name: 'Heizungskeller', wall: 'wallHeat', floor: ['#4d5480', '#565e8c'], crack: '#424870', frame: '#e39a5b', crates: 0.7,
    map: ['.............', '.##.#.#.#.##.', '.....#.#.....', '.#.#.....#.#.', '.#...###...#.', '.#.#.....#.#.', '.....#.#.....', '.##.#.#.#.##.', '.............'] },
];
export const LEVEL_MIX = 'mix';
export const DIFFICULTIES = [['leicht', 'Leicht'], ['mittel', 'Mittel'], ['schwer', 'Schwer']];
export const ITEM_TYPES = ['bomb', 'range', 'speed', 'shield'];
