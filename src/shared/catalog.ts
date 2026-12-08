import type {
  AiProLevelId,
  ArenaId,
  BoardId,
  BotDifficulty,
  PieceSetId,
  TableId,
} from './chessTypes';

export interface PieceSetSpec {
  id: PieceSetId;
  name: string;
  nameId: string;
  subtitle: string;
  whitePrimary: string;
  whiteAccent: string;
  blackPrimary: string;
  blackAccent: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  transmission?: number;
  styleVariant:
    | 'sovereign'
    | 'platinum'
    | 'heritage'
    | 'aristocrat'
    | 'emerald'
    | 'roman'
    | 'obsidian'
    | 'renaissance'
    | 'diamond'
    | 'tournament'
    | 'dynasty'
    | 'executive';
  description: string;
}

export interface BoardSpec {
  id: BoardId;
  name: string;
  nameId: string;
  subtitle: string;
  lightHex: string;
  darkHex: string;
  veinLightHex: string;
  veinDarkHex: string;
  borderHex: string;
  inlayHex: string;
  coordColor: string;
  finish: 'marble' | 'wood' | 'stone' | 'metal';
  roughness: number;
  metalness: number;
  clearcoat: number;
  soundMaterial: 'wood' | 'marble' | 'crystal' | 'metal';
  description: string;
}

export interface TableSpec {
  id: TableId;
  name: string;
  nameId: string;
  subtitle: string;
  surfaceHex: string;
  surfaceGrainHex: string;
  frameHex: string;
  trimHex: string;
  traySurfaceHex: string;
  trayRimHex: string;
  legStyle: 'pedestal' | 'tapered_four' | 'column_carved' | 'cantilever' | 'sabre' | 'turret';
  finish: 'wood' | 'marble' | 'stone' | 'metal';
  roughness: number;
  metalness: number;
  description: string;
}

export interface ArenaSpec {
  id: ArenaId;
  name: string;
  nameId: string;
  subtitle: string;
  skyTopHex: string;
  skyBottomHex: string;
  fogHex: string;
  ambientHex: string;
  keyLightHex: string;
  keyIntensity: number;
  rimLightHex: string;
  ambientSound: 'club' | 'palace' | 'library' | 'fireplace' | 'garden' | 'salon' | 'hall';
  themeType:
    | 'grandmaster_club'
    | 'royal_palace_hall'
    | 'oxford_private_library'
    | 'heritage_lounge'
    | 'european_royal_castle'
    | 'world_championship_hall'
    | 'gentlemans_study'
    | 'victorian_mansion'
    | 'parisian_chess_salon'
    | 'classical_garden_pavilion';
  description: string;
}

// =====================================================
// 12 LUXURY CHESS PIECE COLLECTIONS (Default: Royal Sovereign)
// =====================================================
export const PIECE_SETS: PieceSetSpec[] = [
  {
    id: 'royal_sovereign',
    name: 'Royal Sovereign',
    nameId: 'Royal Sovereign',
    subtitle: 'Ivory & Obsidian Stone with Champagne Gold Ornaments',
    whitePrimary: '#E8DFCF',
    whiteAccent: '#D9AE54',
    blackPrimary: '#2A2F36',
    blackAccent: '#D9AE54',
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.42,
    styleVariant: 'sovereign',
    description: 'Signature Royal Chess carved ivory & slate-obsidian stone set crowned with champagne gold collars and medallions.',
  },
  {
    id: 'imperial_platinum',
    name: 'Imperial Platinum',
    nameId: 'Platinum Kekaisaran',
    subtitle: 'Polished Platinum & Black Titanium',
    whitePrimary: '#E7ECF2',
    whiteAccent: '#FFFFFF',
    blackPrimary: '#1D2129',
    blackAccent: '#9AA4B2',
    roughness: 0.14,
    metalness: 0.9,
    clearcoat: 0.5,
    styleVariant: 'platinum',
    description: 'CNC-turned mirror platinum and gunmetal black titanium with sleek chamfered crowns.',
  },
  {
    id: 'grandmaster_heritage',
    name: 'Grandmaster Heritage',
    nameId: 'Warisan Grandmaster',
    subtitle: 'African Ebony & Museum Ivory',
    whitePrimary: '#F2E7CF',
    whiteAccent: '#C59A45',
    blackPrimary: '#1B1815',
    blackAccent: '#A67C37',
    roughness: 0.3,
    metalness: 0.06,
    clearcoat: 0.35,
    styleVariant: 'heritage',
    description: 'Hand-lathed genuine ebony & aged boxwood-ivory inspired by 19th-century London club championships.',
  },
  {
    id: 'british_aristocrat',
    name: 'British Aristocrat',
    nameId: 'Aristokrat Inggris',
    subtitle: 'Dark English Walnut & Light Maple',
    whitePrimary: '#EAD8B9',
    whiteAccent: '#8C6239',
    blackPrimary: '#3D2516',
    blackAccent: '#B5894C',
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.25,
    styleVariant: 'aristocrat',
    description: 'Warm satin-oiled walnut and golden rock maple with tall aristocratic finials.',
  },
  {
    id: 'emerald_monarch',
    name: 'Emerald Monarch',
    nameId: 'Monarki Zamrud',
    subtitle: 'Emerald Marble & Refined Gold',
    whitePrimary: '#ECF0EA',
    whiteAccent: '#D4AF37',
    blackPrimary: '#103C32',
    blackAccent: '#E8D5A3',
    roughness: 0.22,
    metalness: 0.14,
    clearcoat: 0.65,
    styleVariant: 'emerald',
    description: 'Deep forest emerald marble paired with pale alabaster stone and gilded royal collars.',
  },
  {
    id: 'roman_emperor',
    name: 'Roman Emperor',
    nameId: 'Kaisar Romawi',
    subtitle: 'Aged Imperial Bronze & Polished Silver',
    whitePrimary: '#DCE2E8',
    whiteAccent: '#B98C4E',
    blackPrimary: '#4F3822',
    blackAccent: '#D4AF37',
    roughness: 0.28,
    metalness: 0.84,
    clearcoat: 0.22,
    styleVariant: 'roman',
    description: 'Architectural column silhouettes cast in sterling silver and patinated Roman bronze.',
  },
  {
    id: 'obsidian_elite',
    name: 'Obsidian Elite',
    nameId: 'Obsidian Elit',
    subtitle: 'Sculpted Black & White Marble',
    whitePrimary: '#F7F7F9',
    whiteAccent: '#CFD5DF',
    blackPrimary: '#101319',
    blackAccent: '#5C6473',
    roughness: 0.16,
    metalness: 0.08,
    clearcoat: 0.72,
    styleVariant: 'obsidian',
    description: 'High-contrast Carrara white marble and volcanic glass-black obsidian with faceted pedestals.',
  },
  {
    id: 'renaissance_royal',
    name: 'Renaissance Royal',
    nameId: 'Renaisans Kerajaan',
    subtitle: 'Hand-Carved Rosewood & Boxwood',
    whitePrimary: '#E3CFA9',
    whiteAccent: '#8C6239',
    blackPrimary: '#361A16',
    blackAccent: '#C99B53',
    roughness: 0.38,
    metalness: 0.05,
    clearcoat: 0.38,
    styleVariant: 'renaissance',
    description: 'Flared Baroque curves, scalloped coronets, and deep turned rings in Florentine wood.',
  },
  {
    id: 'diamond_prestige',
    name: 'Diamond Prestige',
    nameId: 'Prestise Berlian',
    subtitle: 'Lead Crystal & Rhodium Metallic Bases',
    whitePrimary: '#EEF6FF',
    whiteAccent: '#D4AF37',
    blackPrimary: '#242B38',
    blackAccent: '#C0CFE6',
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 0.95,
    transmission: 0.42,
    styleVariant: 'diamond',
    description: 'Refractive smoked sapphire crystal and clear rock crystal anchored in weighted rhodium bases.',
  },
  {
    id: 'championship_classic',
    name: 'Championship Classic',
    nameId: 'Klasik Kejuaraan',
    subtitle: 'Official FIDE World Championship Staunton',
    whitePrimary: '#F0DEC0',
    whiteAccent: '#D7B98E',
    blackPrimary: '#201915',
    blackAccent: '#42362D',
    roughness: 0.36,
    metalness: 0.03,
    clearcoat: 0.3,
    styleVariant: 'tournament',
    description: 'Precision-weighted 1849 Staunton tournament proportions crafted for ultra-clear tactical recognition.',
  },
  {
    id: 'golden_dynasty',
    name: 'Golden Dynasty',
    nameId: 'Dinasti Emas',
    subtitle: 'Brushed 24K Gold & Lacquered Black',
    whitePrimary: '#DFBA58',
    whiteAccent: '#FFF1C2',
    blackPrimary: '#15171E',
    blackAccent: '#D4AF37',
    roughness: 0.2,
    metalness: 0.92,
    clearcoat: 0.4,
    styleVariant: 'dynasty',
    description: 'Satin brushed 24-karat gold paired with piano-lacquered ebony and engraved sovereign rings.',
  },
  {
    id: 'midnight_executive',
    name: 'Midnight Executive',
    nameId: 'Eksekutif Tengah Malam',
    subtitle: 'Carbon Slate & Brushed Sterling Silver',
    whitePrimary: '#CFD6DF',
    whiteAccent: '#F4F4F5',
    blackPrimary: '#161920',
    blackAccent: '#8E99A8',
    roughness: 0.24,
    metalness: 0.72,
    clearcoat: 0.35,
    styleVariant: 'executive',
    description: 'Precision-milled satin aluminum and matte carbon-graphite with architectural geometric lines.',
  },
];

// =====================================================
// 10 MODERN LUXURY CHESSBOARD DESIGNS (Default: Obsidian Gold Marble)
// =====================================================
export const CHESS_BOARDS: BoardSpec[] = [
  {
    id: 'obsidian_gold_marble',
    name: 'Obsidian Gold Marble',
    nameId: 'Marmer Emas Obsidian',
    subtitle: 'Refined Light Stone & Dark Slate with Gold Frame',
    lightHex: '#D8CEBC',
    darkHex: '#353C45',
    veinLightHex: '#B6A88F',
    veinDarkHex: '#1F242B',
    borderHex: '#25211E',
    inlayHex: '#C8A45C',
    coordColor: '#D8C59A',
    finish: 'marble',
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.45,
    soundMaterial: 'marble',
    description: 'Warm travertine stone and dark charcoal slate bordered in walnut and champagne gold.',
  },
  {
    id: 'carrara_platinum',
    name: 'Carrara Platinum',
    nameId: 'Carrara Platinum',
    subtitle: 'White Italian Carrara & Brushed Platinum',
    lightHex: '#EEF1F4',
    darkHex: '#2C333F',
    veinLightHex: '#C5CCD6',
    veinDarkHex: '#171B22',
    borderHex: '#1B1F27',
    inlayHex: '#D6DCE5',
    coordColor: '#D6DCE5',
    finish: 'marble',
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 0.72,
    soundMaterial: 'marble',
    description: 'Honed Carrara stone paired with cool storm-slate and platinum hairline trim.',
  },
  {
    id: 'ebony_ivory_heritage',
    name: 'Ebony and Ivory Heritage',
    nameId: 'Eboni & Gading Klasik',
    subtitle: 'African Ebony & Warm Ivory Maple',
    lightHex: '#E9D6B5',
    darkHex: '#201814',
    veinLightHex: '#C8AF82',
    veinDarkHex: '#0F0B09',
    borderHex: '#291D16',
    inlayHex: '#D4AF37',
    coordColor: '#E5CE9A',
    finish: 'wood',
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.36,
    soundMaterial: 'wood',
    description: 'Quarter-sawn Macassar ebony and cream maple with inlaid brass mitred corners.',
  },
  {
    id: 'emerald_royal_marble',
    name: 'Emerald Royal Marble',
    nameId: 'Marmer Zamrud Kerajaan',
    subtitle: 'Verde Alpi Emerald & Cream Parchment Stone',
    lightHex: '#E2DFD3',
    darkHex: '#103C32',
    veinLightHex: '#B9B5A4',
    veinDarkHex: '#09241D',
    borderHex: '#142620',
    inlayHex: '#D4AF37',
    coordColor: '#E8D5A3',
    finish: 'marble',
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 0.68,
    soundMaterial: 'marble',
    description: 'Italian Verde Alpi green marble squares framed with royal 24K brass fillets.',
  },
  {
    id: 'modern_titanium',
    name: 'Modern Titanium',
    nameId: 'Titanium Modern',
    subtitle: 'Brushed Silver Titanium & Graphite Alloy',
    lightHex: '#BDC5D1',
    darkHex: '#232832',
    veinLightHex: '#9AA4B2',
    veinDarkHex: '#15181E',
    borderHex: '#181B22',
    inlayHex: '#8E99A8',
    coordColor: '#CBD5E1',
    finish: 'metal',
    roughness: 0.24,
    metalness: 0.78,
    clearcoat: 0.32,
    soundMaterial: 'metal',
    description: 'Precision CNC-brushed titanium alloy tiles engineered with micro-bevelled seams.',
  },
  {
    id: 'imperial_walnut',
    name: 'Imperial Walnut',
    nameId: 'Kenari Kekaisaran',
    subtitle: 'Burled Walnut & Golden Birdseye Maple',
    lightHex: '#DFBE8C',
    darkHex: '#4E2D1A',
    veinLightHex: '#BD9763',
    veinDarkHex: '#2E190D',
    borderHex: '#331D10',
    inlayHex: '#8C6239',
    coordColor: '#E8D5A3',
    finish: 'wood',
    roughness: 0.36,
    metalness: 0.04,
    clearcoat: 0.34,
    soundMaterial: 'wood',
    description: 'Rich tournament-grade burl walnut and birdseye maple with hand-rubbed shellac sheen.',
  },
  {
    id: 'black_onyx',
    name: 'Black Onyx',
    nameId: 'Onyx Hitam',
    subtitle: 'Nero Marquina Onyx & Smoked Alabaster',
    lightHex: '#CFC9BF',
    darkHex: '#13151B',
    veinLightHex: '#ABA397',
    veinDarkHex: '#2C313B',
    borderHex: '#0A0C10',
    inlayHex: '#D4AF37',
    coordColor: '#D4AF37',
    finish: 'stone',
    roughness: 0.14,
    metalness: 0.1,
    clearcoat: 0.8,
    soundMaterial: 'marble',
    description: 'Deep volcanic onyx and smoked pearl alabaster with hairline gold framing.',
  },
  {
    id: 'champagne_prestige',
    name: 'Champagne Prestige',
    nameId: 'Prestise Sampanye',
    subtitle: 'Champagne Quartz & Espresso Bronze',
    lightHex: '#E8D5B5',
    darkHex: '#423326',
    veinLightHex: '#CBB48C',
    veinDarkHex: '#241B14',
    borderHex: '#281F17',
    inlayHex: '#E8D5A3',
    coordColor: '#E8D5A3',
    finish: 'marble',
    roughness: 0.22,
    metalness: 0.18,
    clearcoat: 0.56,
    soundMaterial: 'marble',
    description: 'Champagne limestone and espresso bronze marble curated for palace salons.',
  },
  {
    id: 'championship_professional',
    name: 'Championship Professional',
    nameId: 'Profesional Kejuaraan',
    subtitle: 'FIDE Regulation Walnut & Satin Maple',
    lightHex: '#E8D4AF',
    darkHex: '#6E472B',
    veinLightHex: '#D2B98D',
    veinDarkHex: '#4D301B',
    borderHex: '#3B2516',
    inlayHex: '#B8955A',
    coordColor: '#EADBC0',
    finish: 'wood',
    roughness: 0.44,
    metalness: 0.02,
    clearcoat: 0.18,
    soundMaterial: 'wood',
    description: 'Glare-free satin championship tournament board calibrated for prolonged focus.',
  },
  {
    id: 'executive_minimalist',
    name: 'Executive Minimalist',
    nameId: 'Eksekutif Minimalis',
    subtitle: 'Matte Limestone & Architectural Basalt',
    lightHex: '#D2D5D9',
    darkHex: '#262A32',
    veinLightHex: '#B5BAC2',
    veinDarkHex: '#181B21',
    borderHex: '#12141A',
    inlayHex: '#A1A8B3',
    coordColor: '#9CA3AF',
    finish: 'stone',
    roughness: 0.52,
    metalness: 0.08,
    clearcoat: 0.12,
    soundMaterial: 'marble',
    description: 'Architectural honed basalt and pale Portland limestone with crisp monochrome precision.',
  },
];

// =====================================================
// 8 PREMIUM 3D CHESS TABLES (Default: Royal Executive Table)
// =====================================================
export const CHESS_TABLES: TableSpec[] = [
  {
    id: 'royal_executive_table',
    name: 'Royal Executive Table',
    nameId: 'Meja Eksekutif Kerajaan',
    subtitle: 'Sculpted Pedestal with Brass-Rimmed Side Trays',
    surfaceHex: '#1E2127',
    surfaceGrainHex: '#13151A',
    frameHex: '#6E4C2F',
    trimHex: '#D4AF37',
    traySurfaceHex: '#282C33',
    trayRimHex: '#7B5A3C',
    legStyle: 'pedestal',
    finish: 'wood',
    roughness: 0.34,
    metalness: 0.16,
    description: 'Signature Royal Chess executive table with dark slate felt inlays and symmetrical solid wood trays.',
  },
  {
    id: 'grandmaster_walnut_table',
    name: 'Grandmaster Walnut Table',
    nameId: 'Meja Kenari Grandmaster',
    subtitle: 'Tapered English Walnut & Leather Trays',
    surfaceHex: '#2C1B11',
    surfaceGrainHex: '#1A0F09',
    frameHex: '#4F2E1A',
    trimHex: '#C49A50',
    traySurfaceHex: '#1F1510',
    trayRimHex: '#6A4126',
    legStyle: 'tapered_four',
    finish: 'wood',
    roughness: 0.38,
    metalness: 0.08,
    description: 'Hand-joined English walnut cabinetwork with recessed oxblood-dark leather captured trays.',
  },
  {
    id: 'imperial_marble_table',
    name: 'Imperial Marble Table',
    nameId: 'Meja Marmer Kekaisaran',
    subtitle: 'Carved Nero Marquina Plinth & Fluted Columns',
    surfaceHex: '#14171D',
    surfaceGrainHex: '#262C37',
    frameHex: '#1D222B',
    trimHex: '#E8D5A3',
    traySurfaceHex: '#1A1E26',
    trayRimHex: '#C5A256',
    legStyle: 'column_carved',
    finish: 'marble',
    roughness: 0.16,
    metalness: 0.14,
    description: 'Architectural stone salon table supported by classical fluted marble plinths and gold bevels.',
  },
  {
    id: 'british_heritage_table',
    name: 'British Heritage Table',
    nameId: 'Meja Warisan Inggris',
    subtitle: 'Antique Mahogany, Emerald Felt & Turned Legs',
    surfaceHex: '#261411',
    surfaceGrainHex: '#140907',
    frameHex: '#49221A',
    trimHex: '#8C6239',
    traySurfaceHex: '#10352C',
    trayRimHex: '#5E3224',
    legStyle: 'tapered_four',
    finish: 'wood',
    roughness: 0.42,
    metalness: 0.06,
    description: 'Mayfair club mahogany table featuring deep British racing emerald baize side trays.',
  },
  {
    id: 'modern_platinum_table',
    name: 'Modern Platinum Table',
    nameId: 'Meja Platinum Modern',
    subtitle: 'Cantilevered Titanium Frame & Smoked Glass',
    surfaceHex: '#1C2028',
    surfaceGrainHex: '#12151B',
    frameHex: '#8A94A3',
    trimHex: '#E5E9F0',
    traySurfaceHex: '#242933',
    trayRimHex: '#B6C0CE',
    legStyle: 'cantilever',
    finish: 'metal',
    roughness: 0.2,
    metalness: 0.82,
    description: 'Architectural satin platinum cantilever chassis with charcoal aniline trays.',
  },
  {
    id: 'renaissance_masterpiece_table',
    name: 'Renaissance Masterpiece Table',
    nameId: 'Meja Karya Renaisans',
    subtitle: 'Florentine Carved Pedestal & Gilded Bronze',
    surfaceHex: '#331D12',
    surfaceGrainHex: '#1C0E08',
    frameHex: '#59331C',
    trimHex: '#D4AF37',
    traySurfaceHex: '#24140D',
    trayRimHex: '#9C713C',
    legStyle: 'column_carved',
    finish: 'wood',
    roughness: 0.36,
    metalness: 0.18,
    description: 'Ornate European palace cabinetwork accented with antiqued bronze medallions.',
  },
  {
    id: 'obsidian_private_club_table',
    name: 'Obsidian Private Club Table',
    nameId: 'Meja Klub Obsidian',
    subtitle: 'Matte Black Oak, Gold Fillets & Sabre Legs',
    surfaceHex: '#101217',
    surfaceGrainHex: '#08090D',
    frameHex: '#1E222A',
    trimHex: '#D4AF37',
    traySurfaceHex: '#171A21',
    trayRimHex: '#8C6E32',
    legStyle: 'sabre',
    finish: 'stone',
    roughness: 0.26,
    metalness: 0.2,
    description: 'Stealthy ebonised oak club table framed in thin gold brass and leather-padded side trays.',
  },
  {
    id: 'world_championship_table',
    name: 'World Championship Table',
    nameId: 'Meja Kejuaraan Dunia',
    subtitle: 'Precision Stage Desk & Acoustic Wood Trays',
    surfaceHex: '#221B15',
    surfaceGrainHex: '#15100C',
    frameHex: '#3A2D22',
    trimHex: '#E8D5A3',
    traySurfaceHex: '#2A221B',
    trayRimHex: '#6F5844',
    legStyle: 'turret',
    finish: 'wood',
    roughness: 0.38,
    metalness: 0.08,
    description: 'Official championship stage console engineered for balanced acoustics and zero glare.',
  },
];

// =====================================================
// 10 IMMERSIVE CLASSICAL 3D ARENAS (Default: The Grandmaster Club)
// =====================================================
export const CHESS_ARENAS: ArenaSpec[] = [
  {
    id: 'grandmaster_club',
    name: 'The Grandmaster Club',
    nameId: 'Klub Grandmaster',
    subtitle: 'Walnut Walls, Fireplace & Brass Reading Lamps',
    skyTopHex: '#16110D',
    skyBottomHex: '#0B0908',
    fogHex: '#120E0B',
    ambientHex: '#D8C5A0',
    keyLightHex: '#FFF0D6',
    keyIntensity: 2.35,
    rimLightHex: '#D4AF37',
    ambientSound: 'club',
    themeType: 'grandmaster_club',
    description: 'Exclusive London chess club with walnut panelling, Chesterfield armchairs, hearth glow, and library shelves.',
  },
  {
    id: 'royal_palace_hall',
    name: 'Royal Palace Hall',
    nameId: 'Aula Istana Kerajaan',
    subtitle: 'Marble Columns, Crystal Chandelier & Crimson Drapes',
    skyTopHex: '#1B1612',
    skyBottomHex: '#0E0B09',
    fogHex: '#16120E',
    ambientHex: '#F3DFBA',
    keyLightHex: '#FFF4DC',
    keyIntensity: 2.45,
    rimLightHex: '#E8D5A3',
    ambientSound: 'palace',
    themeType: 'royal_palace_hall',
    description: 'Grand European state room with veined marble colonnades and warm gilded chandelier illumination.',
  },
  {
    id: 'oxford_private_library',
    name: 'Oxford Private Library',
    nameId: 'Perpustakaan Privat Oxford',
    subtitle: 'Floor-to-Ceiling Bookshelves & Dark Academia Hearth',
    skyTopHex: '#14100C',
    skyBottomHex: '#090706',
    fogHex: '#110D0A',
    ambientHex: '#DCC8A6',
    keyLightHex: '#FFE8C2',
    keyIntensity: 2.25,
    rimLightHex: '#C59A45',
    ambientSound: 'library',
    themeType: 'oxford_private_library',
    description: 'Scholarly oak gallery lined with leather-bound volumes, antique globes, and amber study lamps.',
  },
  {
    id: 'heritage_lounge',
    name: 'The Heritage Lounge',
    nameId: 'Lounge Warisan',
    subtitle: 'Art Deco Dark Marble & Champagne Gold Symmetry',
    skyTopHex: '#12151C',
    skyBottomHex: '#080A0F',
    fogHex: '#101319',
    ambientHex: '#D7DCE6',
    keyLightHex: '#FFF5E4',
    keyIntensity: 2.35,
    rimLightHex: '#E8D5A3',
    ambientSound: 'club',
    themeType: 'heritage_lounge',
    description: 'Architectural Art Deco members lounge featuring fluted brass pilasters and onyx floor borders.',
  },
  {
    id: 'european_royal_castle',
    name: 'European Royal Castle',
    nameId: 'Kastil Kerajaan Eropa',
    subtitle: 'Arched Stone Gallery & Warm Hearth Light',
    skyTopHex: '#171514',
    skyBottomHex: '#0A0909',
    fogHex: '#141210',
    ambientHex: '#D9C7AE',
    keyLightHex: '#FFDFB3',
    keyIntensity: 2.3,
    rimLightHex: '#8C6239',
    ambientSound: 'fireplace',
    themeType: 'european_royal_castle',
    description: 'Historic limestone vaulted hall bathed in warm torchlight sconces and twilight window glow.',
  },
  {
    id: 'world_championship_hall',
    name: 'World Championship Hall',
    nameId: 'Aula Kejuaraan Dunia',
    subtitle: 'Prestigious Tournament Stage & Overhead Spotlights',
    skyTopHex: '#0F131A',
    skyBottomHex: '#07090D',
    fogHex: '#0D1016',
    ambientHex: '#DCE3EE',
    keyLightHex: '#FFFFFF',
    keyIntensity: 2.5,
    rimLightHex: '#D4AF37',
    ambientSound: 'hall',
    themeType: 'world_championship_hall',
    description: 'Restrained championship auditorium focused purely on the tournament stage and balanced clarity.',
  },
  {
    id: 'gentlemans_study',
    name: "The Gentleman's Study",
    nameId: 'Ruang Kerja Klasik',
    subtitle: 'Afternoon Daylight, Walnut Cabinetry & Globe',
    skyTopHex: '#1E1A16',
    skyBottomHex: '#110E0B',
    fogHex: '#1A1612',
    ambientHex: '#EFE0C6',
    keyLightHex: '#FFF3DA',
    keyIntensity: 2.45,
    rimLightHex: '#B89457',
    ambientSound: 'library',
    themeType: 'gentlemans_study',
    description: 'Sunlit private collector study with tall casement windows, Persian rugs, and brass astronomy globe.',
  },
  {
    id: 'victorian_mansion',
    name: 'Victorian Mansion',
    nameId: 'Mansion Victoria',
    subtitle: 'Wainscoted Parlor, Velvet Drapes & Brass Chandelier',
    skyTopHex: '#191311',
    skyBottomHex: '#0B0807',
    fogHex: '#15100E',
    ambientHex: '#E5CFAF',
    keyLightHex: '#FFEBD0',
    keyIntensity: 2.3,
    rimLightHex: '#D4AF37',
    ambientSound: 'fireplace',
    themeType: 'victorian_mansion',
    description: 'Opulent 19th-century manor drawing room with dark emerald velvet curtains and herringbone parquet.',
  },
  {
    id: 'parisian_chess_salon',
    name: 'Parisian Chess Salon',
    nameId: 'Salon Catur Paris',
    subtitle: 'Haussmann Mouldings, Tall Windows & Checkered Marble',
    skyTopHex: '#201E1B',
    skyBottomHex: '#11100E',
    fogHex: '#1B1916',
    ambientHex: '#EDE6D8',
    keyLightHex: '#FFF8EB',
    keyIntensity: 2.45,
    rimLightHex: '#D8C292',
    ambientSound: 'salon',
    themeType: 'parisian_chess_salon',
    description: 'Refined Parisian gallery inspired by Café de la Régence with gilded wainscot and marble floors.',
  },
  {
    id: 'classical_garden_pavilion',
    name: 'Classical Garden Pavilion',
    nameId: 'Paviliun Taman Klasik',
    subtitle: 'Stone Colonnade, Topiary & Golden Afternoon Sun',
    skyTopHex: '#24313C',
    skyBottomHex: '#131C18',
    fogHex: '#1C2624',
    ambientHex: '#EDF2EA',
    keyLightHex: '#FFF6DE',
    keyIntensity: 2.55,
    rimLightHex: '#9DC4A2',
    ambientSound: 'garden',
    themeType: 'classical_garden_pavilion',
    description: 'Neoclassical open-air stone rotunda overlooking manicured boxwood hedges and golden-hour trees.',
  },
];

// =====================================================
// 5 AI PRO INTELLIGENCE LEVELS
// =====================================================
export interface AiProLevelSpec {
  id: AiProLevelId;
  code: string;
  name: string;
  nameId: string;
  targetDepthRange: string;
  targetDepth: number;
  maxTimeMs: number;
  multiPv: number;
  summary: string;
}

export const AI_PRO_LEVELS: AiProLevelSpec[] = [
  {
    id: 1,
    code: '01',
    name: 'Instant Analysis',
    nameId: 'Analisis Instan',
    targetDepthRange: '8–12',
    targetDepth: 11,
    maxTimeMs: 450,
    multiPv: 3,
    summary: 'Rapid Stockfish NNUE tactical scan for immediate candidate checks.',
  },
  {
    id: 2,
    code: '02',
    name: 'Smart Analysis',
    nameId: 'Analisis Cerdas',
    targetDepthRange: '14–18',
    targetDepth: 16,
    maxTimeMs: 1200,
    multiPv: 4,
    summary: 'Balanced calculation evaluating multi-move threats and defensive refutations.',
  },
  {
    id: 3,
    code: '03',
    name: 'Grandmaster Analysis',
    nameId: 'Analisis Grandmaster',
    targetDepthRange: '20–25',
    targetDepth: 22,
    maxTimeMs: 2600,
    multiPv: 4,
    summary: 'Deep strategic tree calculation across top GM variations.',
  },
  {
    id: 4,
    code: '04',
    name: 'Super Grandmaster',
    nameId: 'Super Grandmaster',
    targetDepthRange: '26–32',
    targetDepth: 28,
    maxTimeMs: 4800,
    multiPv: 5,
    summary: 'Tournament preparation calculation exposing deep endgame and positional imbalances.',
  },
  {
    id: 5,
    code: '05',
    name: 'Maximum Strength',
    nameId: 'Kekuatan Maksimal',
    targetDepthRange: '33+ when practical',
    targetDepth: 34,
    maxTimeMs: 8500,
    multiPv: 5,
    summary: 'Maximum Stockfish NNUE search depth up to device time/CPU budget.',
  },
];

// =====================================================
// VERIFIED ECO OPENING BOOK (For Explorer & Detection)
// =====================================================
export interface VerifiedOpeningEntry {
  eco: string;
  name: string;
  nameId: string;
  moves: string[];
  plan: string;
  planId: string;
  keyIdeas: string[];
  commonTraps: string[];
}

export const VERIFIED_OPENINGS: VerifiedOpeningEntry[] = [
  {
    eco: 'D30',
    name: "Queen's Gambit",
    nameId: 'Gambit Menteri',
    moves: ['d4', 'd5', 'c4'],
    plan: 'Challenge Black central pawn on d5 immediately to gain central space and open c-file pressure.',
    planId: 'Menekan pion pusat d5 sejak awal untuk menguasai ruang dan jalur c.',
    keyIdeas: ['Play Nc3 and e3/e4', 'Target c5 or e4 central breaks', 'Develop dark-squared bishop actively'],
    commonTraps: ['Elephant Trap (...Bb4+ winning queen)', 'Albin Countergambit Lasker Trap'],
  },
  {
    eco: 'C30',
    name: "King's Gambit",
    nameId: 'Gambit Raja',
    moves: ['e4', 'e5', 'f4'],
    plan: 'Sacrifice the f-pawn to deflect e5, seize the center with d4, and attack f7 rapidly.',
    planId: 'Mengorbankan pion f untuk membuka lajur f dan menyerang petak lemah f7.',
    keyIdeas: ['Rapid Bc4 and Nf3 development', 'Control e4/d4 center', 'Castle kingside for rook on open f-file'],
    commonTraps: ['Falkbeer Countergambit center counter-strike', 'Early ...Qh4+ check on uncastled king'],
  },
  {
    eco: 'B20',
    name: 'Sicilian Defence',
    nameId: 'Pertahanan Sisilia',
    moves: ['e4', 'c5'],
    plan: 'Create an asymmetrical battleground fighting for d4 with c-pawn and aiming for queenside counterplay.',
    planId: 'Menciptakan posisi asimetris dengan menekan petak d4 dan serangan balik di sayap menteri.',
    keyIdeas: ['Exchange c-pawn for White d-pawn', 'Half-open c-file pressure', 'Minor piece activity on e5/c4'],
    commonTraps: ['Magnus Smith Trap', 'Fried Liver style e5 sacrifices if Black delays ...d6'],
  },
  {
    eco: 'B90',
    name: 'Sicilian Najdorf',
    nameId: 'Sisilia Najdorf',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    plan: 'Prevent White pieces from using b5 while preparing ...e5 or ...e6 and dynamic queenside expansion.',
    planId: 'Mengamankan petak b5 sebelum ekspansi di sayap menteri serta fleksibilitas di pusat.',
    keyIdeas: ['Control b5 square', 'Counterattack along c-file with ...Rc8', 'Prepare ...b5 or ...e5 break'],
    commonTraps: ['6.Bg5 e6 7.f4 Poisoned Pawn traps', 'Sacrifices on e6/f7'],
  },
  {
    eco: 'C00',
    name: 'French Defence',
    nameId: 'Pertahanan Prancis',
    moves: ['e4', 'e6', 'd4', 'd5'],
    plan: 'Build a resilient e6-d5 pawn chain and undermine White center with ...c5 and ...f6.',
    planId: 'Membangun rantai pion kokoh e6-d5 lalu menyerang basis pusat Putih melalui ...c5.',
    keyIdeas: ['Counterattack d4 with ...c5 and ...Nc6', 'Activate dark-squared bishop via ...Bb4', 'Trade light-squared bishop if cramped'],
    commonTraps: ['Greek Gift Bxh7+ sacrifice after 0-0', 'Winawer ...Bxc3 doubling pawns'],
  },
  {
    eco: 'B10',
    name: 'Caro-Kann Defence',
    nameId: 'Pertahanan Caro-Kann',
    moves: ['e4', 'c6', 'd4', 'd5'],
    plan: 'Challenge e4 solidly while preserving the light-squared bishop path outside the pawn chain.',
    planId: 'Menantang pusat Putih secara solid sambil tetap memberi ruang gajah putih keluar.',
    keyIdeas: ['Develop ...Bf5 or ...Bg4 before ...e6', 'Maintain solid endgame pawn structure', 'Break with ...c5'],
    commonTraps: ['Smothered mate Nd6# in Fantasy/Two Knights lines'],
  },
  {
    eco: 'C60',
    name: 'Ruy Lopez (Spanish Game)',
    nameId: 'Pembukaan Spanyol (Ruy Lopez)',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    plan: 'Apply enduring pressure against Black defender on c6 and prepare c3-d4 central dominance.',
    planId: 'Menekan kuda c6 yang menjaga pion e5 sambil membangun pusat kuat c3-d4.',
    keyIdeas: ['c3 and d4 pawn center', 'Manoeuvre Nbd2-f1-g3', 'Maintain bishop tension on a4/b3'],
    commonTraps: ['Noah Ark Trap trapping White light-squared bishop on b3'],
  },
  {
    eco: 'C50',
    name: 'Italian Game',
    nameId: 'Permainan Italia',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
    plan: 'Target f7 directly while building a flexible d3/c3 or d4 center and rapid castling.',
    planId: 'Mengarahkan gajah ke titik lemah f7 sekaligus mempercepat rokade dan kontrol pusat.',
    keyIdeas: ['c3-d4 center expansion or quiet c3-d3 Giuoco Pianissimo', 'Watch f7 tactical motifs'],
    commonTraps: ['Fried Liver Attack (Ng5 + Nxf7)', 'Blackburne Shilling Gambit'],
  },
  {
    eco: 'D02',
    name: 'London System',
    nameId: 'Sistem London',
    moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4'],
    plan: 'Deploy a harmonious dark-squared pyramid (d4-e3-c3) with active bishop outside on f4.',
    planId: 'Membentuk piramida pion solid d4-e3-c3 dengan gajah aktif di luar rantai pion.',
    keyIdeas: ['Control e5 outpost with Ne5', 'Prepare h3 to retreat bishop to h2', 'Launch kingside or queenside expansion cleanly'],
    commonTraps: ['Early ...Qb6 hitting b2 when c4/b3 is neglected'],
  },
  {
    eco: 'E60',
    name: "King's Indian Defence",
    nameId: 'Pertahanan India Raja',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'],
    plan: 'Fianchetto the dark-squared bishop and strike the White center with ...e5 or ...c5.',
    planId: 'Menggunakan gajah fianchetto g7 untuk menggempur pusat Putih dengan ...e5 atau ...c5.',
    keyIdeas: ['Castle early and push ...e5', 'Initiate kingside pawn storm ...f5-f4 against locked center', 'Active Bg7 diagonal'],
    commonTraps: ['Sämisch / Bayonet Attack queenside breakthrough races'],
  },
  {
    eco: 'A10',
    name: 'English Opening',
    nameId: 'Pembukaan Inggris',
    moves: ['c4'],
    plan: 'Control d5 asymmetrically from the flank and transpose flexibly into Catalan or Reversed Sicilian structures.',
    planId: 'Mengontrol petak d5 dari sayap sambil menjaga fleksibilitas struktur bidak pusat.',
    keyIdeas: ['Fianchetto g3-Bg2 aiming down long h1-a8 diagonal', 'Support d5 outpost control', 'Queenside b4 push'],
    commonTraps: ['Early central ...e5-e4 thrusts if c4-d3 are uncoordinated'],
  },
  {
    eco: 'B01',
    name: 'Scandinavian Defence',
    nameId: 'Pertahanan Skandinavia',
    moves: ['e4', 'd5'],
    plan: 'Immediately liquidate White e4 pawn to create clear open lines and solid Caro-like structure.',
    planId: 'Menghancurkan pion pusat e4 sejak langkah pertama untuk membuka garis perwira.',
    keyIdeas: ['Recapture with ...Qxd5-a5 or ...Nf6', 'Solidify with ...c6 and ...Bf5'],
    commonTraps: ['Queen harassed on d5/c6 losing crucial tempi'],
  },
];

export interface EndgameDrillSpec {
  id: string;
  title: string;
  titleId: string;
  goal: string;
  goalId: string;
  fen: string;
}

export const ENDGAME_DRILLS: EndgameDrillSpec[] = [
  {
    id: 'lucena_bridge',
    title: 'Lucena Position (Rook Endgame)',
    titleId: 'Posisi Lucena (Akhir Benteng)',
    goal: 'Escort pawn to promote by building a rook bridge on the 4th rank.',
    goalId: 'Promosikan pion ke petak ke-8 dengan membangun jembatan benteng di baris ke-4.',
    fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1',
  },
  {
    id: 'king_pawn_opposition',
    title: 'King Opposition Conversion',
    titleId: 'Konversi Oposisi Raja',
    goal: 'Use direct king opposition to outflank Black and promote the pawn.',
    goalId: 'Gunakan oposisi langsung untuk menembus pertahanan dan mempromosikan pion.',
    fen: '4k3/8/4K3/8/4P3/8/8/8 w - - 0 1',
  },
  {
    id: 'kq_vs_k',
    title: 'Queen & King Checkmate Technique',
    titleId: 'Teknik Skakmat Menteri & Raja',
    goal: 'Restrict the lone Black king to the edge without stalemate and deliver mate.',
    goalId: 'Kunci raja lawan di pinggir papan tanpa pat lalu selesaikan dengan skakmat.',
    fen: '7k/8/8/8/8/8/4Q3/4K3 w - - 0 1',
  },
];

export const BOT_LEVELS: {
  id: BotDifficulty;
  label: string;
  labelId: string;
  rating: number;
  depth: number;
  randomness: number;
  description: string;
}[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    labelId: 'Pemula',
    rating: 800,
    depth: 1,
    randomness: 0.75,
    description: 'Relaxed pace ideal for learning piece coordination and fundamentals.',
  },
  {
    id: 'casual',
    label: 'Casual',
    labelId: 'Santai',
    rating: 1100,
    depth: 2,
    randomness: 0.45,
    description: 'Conversational club opponent with natural occasional inaccuracies.',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    labelId: 'Menengah',
    rating: 1450,
    depth: 2,
    randomness: 0.12,
    description: 'Strong tactical player punishing hanging pieces and weak king safety.',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    labelId: 'Lanjutan',
    rating: 1850,
    depth: 3,
    randomness: 0.03,
    description: 'Deep lookahead calculation with clean positional sacrifices.',
  },
  {
    id: 'grandmaster',
    label: 'Grandmaster',
    labelId: 'Grandmaster',
    rating: 2300,
    depth: 3,
    randomness: 0,
    description: 'Zero-mercy tournament intensity with optimal tactical precision.',
  },
];

export const ACHIEVEMENT_DEFS = [
  { key: 'first_victory', title: 'First Triumph', description: 'Win your first match in Royal Chess.' },
  { key: 'checkmate_artist', title: 'Checkmate Artist', description: 'Deliver a clean checkmate on the 3D board.' },
  { key: 'blitz_specialist', title: 'Blitz Specialist', description: 'Reach 1300+ rating in Blitz.' },
  { key: 'rapid_tactician', title: 'Rapid Tactician', description: 'Reach 1350+ rating in Rapid.' },
  { key: 'collector', title: 'Grand Collector', description: 'Customise and play with luxury collections in Studio.' },
  { key: 'ten_matches', title: 'Seasoned Competitor', description: 'Complete 10 official online matches.' },
  { key: 'twenty_five_wins', title: 'Club Champion', description: 'Earn 25 victories across any time control.' },
];

export const TRANSLATIONS = {
  en: {
    brand: 'ROYAL CHESS',
    edition: 'Grandmaster Luxury Edition V6.0',
    tagline: 'Every Move Defines Your Legacy.',
    watermark: '@2026 - ROYAL CHESS BY ZAINPROJECT',
    signInGoogle: 'Sign In with Google',
    enterLobby: 'Enter Club Lobby',
    quickPlayBot: 'Play Against Computer',
    studio: 'Customisation Studio',
    friends: 'Friends',
    leaderboards: 'Leaderboards',
    profile: 'Player Profile',
    settings: 'Settings',
    lobby: 'Club Lobby',
    resign: 'Resign',
    offerDraw: 'Offer Draw',
    claimDraw: 'Claim Draw',
    rematch: 'Rematch',
    exitMatch: 'Exit Match',
  },
  id: {
    brand: 'ROYAL CHESS',
    edition: 'Grandmaster Luxury Edition V6.0',
    tagline: 'Every Move Defines Your Legacy.',
    watermark: '@2026 - ROYAL CHESS BY ZAINPROJECT',
    signInGoogle: 'Masuk dengan Google',
    enterLobby: 'Masuk Lobi Klub',
    quickPlayBot: 'Lawan Komputer',
    studio: 'Studio Kustomisasi',
    friends: 'Teman',
    leaderboards: 'Papan Peringkat',
    profile: 'Profil Pemain',
    settings: 'Pengaturan',
    lobby: 'Lobi Klub',
    resign: 'Menyerah',
    offerDraw: 'Tawar Remis',
    claimDraw: 'Klaim Remis',
    rematch: 'Tanding Ulang',
    exitMatch: 'Keluar',
  },
};
