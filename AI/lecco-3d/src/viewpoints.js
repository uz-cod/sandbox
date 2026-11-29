// The 8 fixed viewpoints of the handoff (also used for the reference-photo checks).
// pos/look: lat, lon; h = metres above ground (or absolute 'alt'); hfov = horizontal field of view (deg);
// aim = where the look target's ground sits in the frame (0 = centre, +0.3 = 30% of the half-height above).
export const VIEWPOINTS = [
  { name: 'Lungolago di Lecco', note: 'Piazza Cermenati, verso il Resegone', pos: [45.8551, 9.3893], h: 1.7, look: [45.8584, 9.4689], aim: -0.45, hfov: 60 },
  { name: 'Pescarenico', note: 'dal Ponte Azzone Visconti verso nord', pos: [45.8479, 9.3930], h: 9, look: [45.905, 9.367], lookUp: 2, hfov: 65 },
  { name: "Sopra i Piani d'Erna", note: 'verso ovest, lago e città', pos: [45.8660, 9.4530], alt: 1520, look: [45.855, 9.385], lookUp: -6, hfov: 70 },
  { name: 'Vetta della Grignetta', note: 'verso nord, il Grignone', pos: [45.9219, 9.3907], h: 3, look: [45.9534, 9.3877], lookUp: 2, hfov: 70 },
  { name: 'San Martino', note: 'verso sud, Barro e laghi briantei', pos: [45.8747, 9.3873], h: 3, look: [45.825, 9.375], lookUp: -6, hfov: 70 },
  { name: 'Sul lago', note: 'a pelo d\'acqua verso Lecco', pos: [45.8860, 9.3690], h: 12, look: [45.851, 9.392], lookUp: 3, hfov: 70 },
  { name: 'Galbiate', note: 'teleobiettivo sul Resegone (foto)', pos: [45.8160, 9.3760], h: 6, look: [45.8584, 9.4689], aim: 0.15, hfov: 17, photo: 'resegone-da-galbiate.jpg' },
  { name: 'Lecco al tramonto', note: 'enrosadira sul Resegone (foto)', pos: [45.8530, 9.3920], h: 25, look: [45.8584, 9.4689], aim: 0.5, hfov: 30, sunset: true, photo: 'resegone-tramonto-da-lecco.jpg' },
];
