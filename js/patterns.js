// Pattern library (RLE). "catalog: true" patterns are also used to name objects found on the board.
export const PATTERNS = [
  // Still lifes
  { name: 'Block', group: 'Still life', rle: '2o$2o!', catalog: true },
  { name: 'Beehive', group: 'Still life', rle: 'b2o$o2bo$b2o!', catalog: true },
  { name: 'Loaf', group: 'Still life', rle: 'b2o$o2bo$bobo$2bo!', catalog: true },
  { name: 'Boat', group: 'Still life', rle: '2o$obo$bo!', catalog: true },
  { name: 'Ship', group: 'Still life', rle: '2o$obo$b2o!', catalog: true },
  { name: 'Tub', group: 'Still life', rle: 'bo$obo$bo!', catalog: true },
  { name: 'Pond', group: 'Still life', rle: 'b2o$o2bo$o2bo$b2o!', catalog: true },
  { name: 'Barge', group: 'Still life', rle: 'bo$obo$bobo$2bo!', catalog: true },
  { name: 'Long boat', group: 'Still life', rle: 'bo$obo$bobo$2b2o!', catalog: true },
  { name: 'Eater 1', group: 'Still life', rle: '2o$obo$2bo$2b2o!', catalog: true },
  { name: 'Snake', group: 'Still life', rle: '2obo$ob2o!', catalog: true },
  // Oscillators
  { name: 'Blinker', group: 'Oscillator', rle: '3o!', catalog: true },
  { name: 'Toad', group: 'Oscillator', rle: 'b3o$3o!', catalog: true },
  { name: 'Beacon', group: 'Oscillator', rle: '2o$2o$2b2o$2b2o!', catalog: true },
  { name: 'Pulsar', group: 'Oscillator', rle: '2b3o3b3o2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2$2b3o3b3o$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!', catalog: true },
  { name: 'Pentadecathlon', group: 'Oscillator', rle: '2bo4bo$2ob4ob2o$2bo4bo!', catalog: true },
  { name: 'Clock', group: 'Oscillator', rle: '2bo$obo$bobo$bo!', catalog: true },
  // Spaceships
  { name: 'Glider', group: 'Spaceship', rle: 'bo$2bo$3o!', catalog: true },
  { name: 'LWSS', group: 'Spaceship', rle: 'bo2bo$o$o3bo$4o!', catalog: true },
  { name: 'MWSS', group: 'Spaceship', rle: '3bo$bo3bo$o$o4bo$5o!', catalog: true },
  { name: 'HWSS', group: 'Spaceship', rle: '3b2o$bo4bo$o$o5bo$6o!', catalog: true },
  // Methuselahs and guns (not in naming catalog)
  { name: 'R-pentomino', group: 'Methuselah', rle: 'b2o$2o$bo!' },
  { name: 'Acorn', group: 'Methuselah', rle: 'bo$3bo$2o2b3o!' },
  { name: 'Diehard', group: 'Methuselah', rle: '6bo$2o$bo3b3o!' },
  { name: 'Pi-heptomino', group: 'Methuselah', rle: '3o$obo$obo!' },
  { name: 'Gosper glider gun', group: 'Gun', rle: '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!' },
];
