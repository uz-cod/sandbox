// Starting points: main summits around Lecco, in display order.
// lat/lon are the OpenStreetMap summit nodes; tools/bake-dem.mjs snaps each one to the highest DEM sample
// within `radius` metres and stores the result in the baked metadata.
// `elev` is the official elevation (null = unknown, the UI then shows the DEM value).
// `look` is the point the camera faces on arrival.
const LECCO = { lat: 45.855, lon: 9.392 };

export const PEAKS = [
  { id: 'magnodeno', name: 'Magnodeno', lat: 45.83961, lon: 9.44072, elev: 1241, radius: 120, look: LECCO },
  { id: 'resegone', name: 'Resegone', lat: 45.85841, lon: 9.46886, elev: 1875, radius: 120, look: { lat: 45.862, lon: 9.39 } },
  { id: 'grigna-settentrionale', name: 'Grigna Settentrionale', lat: 45.95340, lon: 9.38768, elev: 2410, radius: 120, look: { lat: 45.88, lon: 9.372 } },
  { id: 'grigna-meridionale', name: 'Grigna Meridionale', lat: 45.92190, lon: 9.39072, elev: 2177, radius: 200, look: LECCO },
  { id: 'san-martino', name: 'Monte San Martino', lat: 45.87467, lon: 9.38729, elev: 1046, radius: 120, look: { lat: 45.845, lon: 9.40 } },
  { id: 'coltignone', name: 'Monte Coltignone', lat: 45.88561, lon: 9.38902, elev: 1471, radius: 450, look: { lat: 45.85, lon: 9.40 } },
  { id: 'monte-barro', name: 'Monte Barro', lat: 45.83079, lon: 9.38021, elev: 922, radius: 120, look: { lat: 45.87, lon: 9.40 } },
  { id: 'moregallo', name: 'Moregallo', lat: 45.86640, lon: 9.34006, elev: 1276, radius: 120, look: { lat: 45.885, lon: 9.40 } },
  { id: 'due-mani', name: 'Monte Due Mani', lat: 45.89936, lon: 9.44968, elev: 1666, radius: 150, look: LECCO },
  { id: 'corni-canzo', name: 'Corni di Canzo', lat: 45.86257, lon: 9.32315, elev: 1373, radius: 150, look: LECCO },
  { id: 'cornizzolo', name: 'Monte Cornizzolo', lat: 45.83707, lon: 9.30193, elev: 1241, radius: 150, look: LECCO },
  // marked routes pass ~300 m from the top (the last bit is an unnumbered path): reach = 350 m
  { id: 'pizzo-erna', name: "Pizzo d'Erna", lat: 45.86196, lon: 9.44471, elev: 1366, radius: 150, reach: 350, look: LECCO },
  { id: 'sasso-cavallo', name: 'Sasso Cavallo', lat: 45.94628, lon: 9.37065, elev: 1923, radius: 150, look: { lat: 45.90, lon: 9.33 } },
];

// Crop: 25 x 25 km square centred here (local equirectangular projection, metres).
export const CROP = { lat: 45.885, lon: 9.40, extent: 25000, samples: 2048 };

// Hero regions: fine 4 m mesh + 5 m DTM detail (crest patches). Local metres (x east, z south),
// multiples of 4 m. Must not overlap.
export const HERO_REGIONS = [
  { name: 'Resegone', min: [4300, 1300], max: [6600, 5600] },
  { name: 'Grigne', min: [-2700, -8400], max: [600, -3000] },
  { name: 'Magnodeno', min: [1700, 1500], max: [4300, 6600] },   // incl. Pizzo d'Erna, borders the Resegone
];

// Selectable trail hubs (not summits): every marked route passing here is listed with its
// destinations. Positions come from route ends in the OSM data; names are curated because the
// cable car (aerialway) is not in the current OSM extract.
export const PLACES = [
  { id: 'versasio', name: "Versasio · funivia Piani d'Erna", short: 'Versasio (funivia)', lat: 45.86068, lon: 9.43247, radius: 160 },
  { id: 'piani-erna', name: "Piani d'Erna", short: "Piani d'Erna", lat: 45.86630, lon: 9.45017, radius: 260 },
  { id: 'resinelli', name: 'Piani dei Resinelli', short: 'Piani dei Resinelli', lat: 45.90650, lon: 9.38900, radius: 1000 },
  { id: 'rosalba', name: 'Rifugio Rosalba', short: 'Rifugio Rosalba', lat: 45.92228, lon: 9.37616, radius: 150 },
  { id: 'erve', name: 'Erve', short: 'Erve', lat: 45.82550, lon: 9.45150, radius: 900 },
  { id: 'morterone', name: 'Morterone', short: 'Morterone', lat: 45.87320, lon: 9.48180, radius: 450 },
];

// Classic itineraries of the area (panel section "Itinerari classici"), matched by the exact name
// of the OSM hiking relation (tools/bake-osm.mjs rebuilds the track). loop: start = end.
export const CLASSICS = [
  { group: 'Grigne', title: 'Traversata Alta delle Grigne', osm: 'Traversata Alta delle Grigne', note: 'Grignetta → Bocchetta di Campione → Grignone' },
  { group: 'Grigne', title: 'Cresta Cermenati', osm: 'Sentiero Cermenati' },
  { group: 'Grigne', title: 'Direttissima', osm: 'Direttissima' },
  { group: 'Grigne', title: 'Cresta Sinigaglia', osm: 'Cresta Sinigaglia' },
  { group: 'Grigne', title: 'Sentiero Cecilia', osm: 'Sentiero Cecilia' },
  { group: 'Grigne', title: 'Canalone Porta', osm: 'Canalone Porta' },
  { group: 'Grigne', title: 'Canalone Angelina', osm: 'Canalone Angelina' },
  { group: 'Grigne', title: 'Cresta di Piancaformia', osm: 'Cresta di Piancaformia - Rifugio Brioschi' },
  { group: 'Grigne', title: 'Esino → Rifugio Brioschi', osm: 'Esino - Rifugio Brioschi' },
  { group: 'Grigne', title: 'Cainallo → Rifugio Bietti', osm: 'Cainallo - Rifugio Bietti' },
  { group: 'Grigne', title: 'Via Guzzi', osm: 'Via Guzzi', note: 'da Mandello verso il Grignone' },
  { group: 'Grigne', title: 'Ferrata del Sasso Carbonari', osm: 'Ferrata del Sasso Carbonari' },
  { group: 'Grigne', title: 'Traversata Bassa delle Grigne', osm: 'Traversata Bassa delle Grigne' },
  { group: 'Grigne', title: 'Pasturo → Grignone (via estiva)', osm: 'Pasturo - Grignone (via estiva)' },
  { group: 'Grigne', title: 'Sentiero delle Foppe', osm: 'Sentiero delle Foppe' },
  { group: 'Resegone', title: 'Anello del Resegone', osm: 'Anello del Resegone', loop: true },
  { group: 'Resegone', title: 'Canalone Comera', osm: 'Canalone Comera' },
  { group: 'Resegone', title: 'Sentiero delle Creste Nord', osm: 'Sentiero delle Creste Nord' },
  { group: 'Resegone', title: 'Sentiero della Staffa', osm: 'Sentiero della Staffa' },
  { group: 'Resegone', title: 'Sentiero del Passo del Cammello', osm: 'Sentiero del Passo del Cammello' },
  { group: 'Resegone', title: 'Sentiero Rotary', osm: 'Sentiero Rotary' },
  { group: 'San Martino e Coltignone', title: 'Sentiero Silva', osm: 'Sentiero Silva' },
  { group: 'San Martino e Coltignone', title: 'Sentiero Costantino Fiocchi', osm: 'Sentiero Costantino Fiocchi' },
  { group: 'Lago e Lecco', title: 'Sentiero del Viandante · Lecco → Abbadia', osm: 'Sentiero del Viandante (Lecco - Abbadia Lariana)', keepDirection: true },
  { group: 'Lago e Lecco', title: 'Sentiero del Viandante · Abbadia → Lierna', osm: 'Sentiero del Viandante (Mandello del Lario - Lierna)', keepDirection: true },
  { group: 'Lago e Lecco', title: 'Sentiero del Viandante · Lierna → Varenna', osm: 'Sentiero del Viandante (Lierna - Perledo) (variante bassa)', keepDirection: true },
  { group: 'Lago e Lecco', title: 'Sentiero Rotary Lecco', osm: 'Sentiero Rotary Lecco' },
  { group: 'Corni di Canzo e Triangolo Lariano', title: 'Sentiero Geologico Alto', osm: 'Sentiero Geologico Alto' },
  { group: 'Corni di Canzo e Triangolo Lariano', title: 'Sentiero Geologico Giorgio Achermann', osm: 'Sentiero Geologico Giorgio Achermann' },
  { group: 'Corni di Canzo e Triangolo Lariano', title: 'Dorsale del Triangolo Lariano', osm: 'Dorsale del Triangolo Lariano' },
  { group: 'Corni di Canzo e Triangolo Lariano', title: 'Dorsale del Triangolo Lariano per cresta', osm: 'Dorsale del Triangolo Lariano per cresta' },
  { group: 'Lunghi percorsi', title: 'Dorsale Orobica Lecchese · alta', osm: 'Dorsale Orobica Lecchese (percorso alto)' },
  { group: 'Lunghi percorsi', title: 'Dorsale Orobica Lecchese · bassa', osm: 'Dorsale Orobica Lecchese (percorso basso)' },
  { group: 'Lunghi percorsi', title: 'Alta Via della Valsassina · tappa 3', osm: 'Alta Via della Valsassina - Tappa 3' },
  { group: 'Lunghi percorsi', title: 'Sentiero delle Orobie Occidentali · tappa 1', osm: 'Sentiero delle Orobie Occidentali - Tappa 1' },
  { group: 'Lunghi percorsi', title: 'Sentiero delle Orobie Occidentali · tappa 2', osm: 'Sentiero delle Orobie Occidentali - Tappa 2' },
  { group: 'Lunghi percorsi', title: 'Sentiero dei Giganti', osm: 'Sentiero dei Giganti', loop: true },
  { group: 'Altri classici', title: 'Anello dei Campelli', osm: 'Anello dei Campelli', loop: true },
  { group: 'Altri classici', title: 'Sentiero del 70° UOEI', osm: 'Sentiero del 70° UOEI' },
  { group: 'Altri classici', title: 'Senterun', osm: 'Senterun' },
  { group: 'Altri classici', title: 'Sentiero della Marmotta', osm: 'Sentiero della Marmotta' },
];
