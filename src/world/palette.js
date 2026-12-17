export const PALETTE = [
  {
    id: 'terracotta',
    name: 'Terracotta',
    hex: '#d8724e',
    roofHex: '#b44c32',
    shutterHex: '#507268',
    key: '1',
  },
  {
    id: 'ochre',
    name: 'Ochre',
    hex: '#e7b159',
    roofHex: '#be5a38',
    shutterHex: '#46677c',
    key: '2',
  },
  {
    id: 'ivory',
    name: 'Ivory',
    hex: '#f2e8d9',
    roofHex: '#c25b3e',
    shutterHex: '#5b8278',
    key: '3',
  },
  {
    id: 'seafoam',
    name: 'Seafoam',
    hex: '#89bfb0',
    roofHex: '#576d7c',
    shutterHex: '#ebe0cf',
    key: '4',
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    hex: '#5785b8',
    roofHex: '#495f75',
    shutterHex: '#f0e5d5',
    key: '5',
  },
  {
    id: 'coral',
    name: 'Coral',
    hex: '#e28379',
    roofHex: '#b9533a',
    shutterHex: '#4d7474',
    key: '6',
  },
];

export const PALETTE_BY_ID = Object.fromEntries(PALETTE.map((p, i) => [p.id, { ...p, index: i }]));
