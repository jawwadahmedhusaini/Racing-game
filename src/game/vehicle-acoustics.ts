export type EngineBank = 'v8f' | 'v12d' | 'b-v8' | 'b-i6r';
export type PowertrainType = 'ev-quad' | 'na-flat6' | 'tt-v6' | 'na-v8' | 'fp-v8' | 'na-v12' | 'hybrid-v12' | 'tt-v12';
export type OverrunStyle = 'none' | 'burble' | 'gt3-crack' | 'gunshot' | 'hyper-pop';

export interface VehicleAcousticProfile {
  id: string;
  bank: EngineBank;
  powertrain: PowertrainType;
  cylinders: number;
  idleRpm: number;
  redline: number;
  upshiftRpm: number;
  downshiftRpm: number;
  gearRatios: readonly number[];
  /** Wheel speed (m/s) -> crank RPM scale factor before gear ratio multiplication. */
  finalDrive: number;
  /** Pitch scale applied on top of sample bank so distinct engines sit in their authentic register. */
  samplePitchScale: number;
  /** Sample bank gain multiplier (0 for pure EV). */
  sampleMix: number;
  /** Harmonic firing-order synth reinforcement level (0..1). */
  harmonicMix: number;
  /** Exhaust nonlinear saturation drive (0..1). */
  drive: number;
  /** Shift duration in seconds (controls ignition cut & torque gap). */
  shiftCutSec: number;
  /** Downshift throttle-blip RPM spike. */
  downshiftBlip: number;
  /** 3-band exhaust formant EQ. */
  eq: {
    lowFreq: number; lowGain: number;
    midFreq: number; midGain: number; midQ: number;
    hiFreq: number; hiGain: number;
    lpfBias: number;
  };
  /** Straight-cut racing gearbox whine (0 = street helical, 0.4..0.95 = GT3/GT1 sequential). */
  gearboxWhine: number;
  /** Pure EV or hybrid electric motor/inverter whine (0 = none, 0.3..0.5 = hybrid, 1.0 = pure EV). */
  electricDrive: number;
  /** Authentic turbocharger spool & BOV flutter (only enabled on genuinely turbocharged cars). */
  turbo: {
    enabled: boolean;
    spoolRate: number;
    minFreq: number;
    maxFreq: number;
    whineGain: number;
    bovGain: number;
    flutterPulses: number;
  };
  overrunStyle: OverrunStyle;
}

const NO_TURBO = {enabled: false, spoolRate: 2, minFreq: 2000, maxFreq: 4500, whineGain: 0, bovGain: 0, flutterPulses: 0} as const;

export const VEHICLE_ACOUSTICS: Record<string, VehicleAcousticProfile> = {
  // 1. Lamborghini Terzo Millennio — Pure Quad-Motor All-Electric EV (zero ICE, zero exhaust pops)
  'terzo-millennio': {
    id: 'terzo-millennio',
    bank: 'v12d',
    powertrain: 'ev-quad',
    cylinders: 0,
    idleRpm: 0,
    redline: 14500,
    upshiftRpm: 13800,
    downshiftRpm: 6200,
    gearRatios: [2.25, 1.32],
    finalDrive: 108,
    samplePitchScale: 1,
    sampleMix: 0,
    harmonicMix: 0,
    drive: 0.12,
    shiftCutSec: 0.04,
    downshiftBlip: 0,
    eq: {lowFreq: 160, lowGain: 2, midFreq: 1800, midGain: 3, midQ: 1.2, hiFreq: 5200, hiGain: 4, lpfBias: 1200},
    gearboxWhine: 0.18,
    electricDrive: 1.0,
    turbo: NO_TURBO,
    overrunStyle: 'none',
  },

  // 2. Porsche 992 GT3 R — 4.2L Naturally Aspirated Flat-Six + 6-speed Sequential
  'porsche-992-gt3': {
    id: 'porsche-992-gt3',
    bank: 'b-i6r',
    powertrain: 'na-flat6',
    cylinders: 6,
    idleRpm: 1350,
    redline: 9250,
    upshiftRpm: 8950,
    downshiftRpm: 5600,
    gearRatios: [3.24, 2.38, 1.82, 1.44, 1.18, 0.96],
    finalDrive: 95,
    samplePitchScale: 1.09,
    sampleMix: 1.0,
    harmonicMix: 0.34,
    drive: 0.36,
    shiftCutSec: 0.062,
    downshiftBlip: 820,
    eq: {lowFreq: 165, lowGain: 1.8, midFreq: 1950, midGain: 5.5, midQ: 1.45, hiFreq: 4300, hiGain: 4.6, lpfBias: 950},
    gearboxWhine: 0.88,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'gt3-crack',
  },

  // 3. Ferrari 296 GT3 — 3.0L 120° Twin-Turbo V6 + 6-speed Sequential + BOV/Wastegate Flutter
  'ferrari-296-gt3': {
    id: 'ferrari-296-gt3',
    bank: 'b-i6r',
    powertrain: 'tt-v6',
    cylinders: 6,
    idleRpm: 1200,
    redline: 8200,
    upshiftRpm: 7900,
    downshiftRpm: 4850,
    gearRatios: [3.16, 2.30, 1.76, 1.38, 1.12, 0.92],
    finalDrive: 89,
    samplePitchScale: 0.93,
    sampleMix: 1.0,
    harmonicMix: 0.26,
    drive: 0.30,
    shiftCutSec: 0.055,
    downshiftBlip: 720,
    eq: {lowFreq: 145, lowGain: 3.8, midFreq: 1320, midGain: 4.2, midQ: 1.15, hiFreq: 3800, hiGain: 1.2, lpfBias: -420},
    gearboxWhine: 0.78,
    electricDrive: 0,
    turbo: {enabled: true, spoolRate: 4.6, minFreq: 2100, maxFreq: 6900, whineGain: 0.048, bovGain: 0.145, flutterPulses: 4},
    overrunStyle: 'gt3-crack',
  },

  // 4. Ford Mustang GT3 2024 — 5.4L NA Coyote Cross-Plane V8 + 6-speed Xtrac Transaxle
  'ford-mustang-gt3': {
    id: 'ford-mustang-gt3',
    bank: 'b-v8',
    powertrain: 'na-v8',
    cylinders: 8,
    idleRpm: 1050,
    redline: 8250,
    upshiftRpm: 7950,
    downshiftRpm: 4700,
    gearRatios: [3.05, 2.20, 1.66, 1.30, 1.05, 0.86],
    finalDrive: 94,
    samplePitchScale: 1.06,
    sampleMix: 1.05,
    harmonicMix: 0.38,
    drive: 0.50,
    shiftCutSec: 0.072,
    downshiftBlip: 760,
    eq: {lowFreq: 132, lowGain: 6.4, midFreq: 2150, midGain: 4.4, midQ: 1.1, hiFreq: 4100, hiGain: 2.0, lpfBias: 320},
    gearboxWhine: 0.82,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'gunshot',
  },

  // 5. Ferrari LaFerrari — 6.3L F140 NA V12 Screamer + HY-KERS Electric Torque Fill
  'ferrari-laferrari': {
    id: 'ferrari-laferrari',
    bank: 'v12d',
    powertrain: 'hybrid-v12',
    cylinders: 12,
    idleRpm: 1150,
    redline: 9250,
    upshiftRpm: 8980,
    downshiftRpm: 5400,
    gearRatios: [3.26, 2.34, 1.78, 1.39, 1.12, 0.91, 0.76],
    finalDrive: 104,
    samplePitchScale: 1.08,
    sampleMix: 1.0,
    harmonicMix: 0.28,
    drive: 0.26,
    shiftCutSec: 0.045,
    downshiftBlip: 860,
    eq: {lowFreq: 185, lowGain: -1.6, midFreq: 2850, midGain: 5.4, midQ: 1.35, hiFreq: 5200, hiGain: 4.8, lpfBias: 1150},
    gearboxWhine: 0.14,
    electricDrive: 0.32,
    turbo: NO_TURBO,
    overrunStyle: 'hyper-pop',
  },

  // 6. Lamborghini Revuelto — 6.5L NA V12 + 3-Motor HPEV + 8-speed DCT
  'lamborghini-revuelto': {
    id: 'lamborghini-revuelto',
    bank: 'v12d',
    powertrain: 'hybrid-v12',
    cylinders: 12,
    idleRpm: 1100,
    redline: 9500,
    upshiftRpm: 9200,
    downshiftRpm: 5600,
    gearRatios: [3.42, 2.54, 1.96, 1.54, 1.24, 1.02, 0.85, 0.72],
    finalDrive: 108,
    samplePitchScale: 1.02,
    sampleMix: 1.0,
    harmonicMix: 0.30,
    drive: 0.42,
    shiftCutSec: 0.048,
    downshiftBlip: 840,
    eq: {lowFreq: 152, lowGain: 4.0, midFreq: 1080, midGain: 4.8, midQ: 1.15, hiFreq: 4500, hiGain: 3.2, lpfBias: 650},
    gearboxWhine: 0.12,
    electricDrive: 0.44,
    turbo: NO_TURBO,
    overrunStyle: 'hyper-pop',
  },

  // 7. Valkyrie V12 Apex (Veneno) — Raw 6.5L NA V12 + 7-speed ISR Single-Clutch Kick
  'veneno': {
    id: 'veneno',
    bank: 'v12d',
    powertrain: 'na-v12',
    cylinders: 12,
    idleRpm: 1050,
    redline: 8600,
    upshiftRpm: 8320,
    downshiftRpm: 4950,
    gearRatios: [3.16, 2.26, 1.70, 1.33, 1.07, 0.88, 0.74],
    finalDrive: 98,
    samplePitchScale: 0.96,
    sampleMix: 1.02,
    harmonicMix: 0.28,
    drive: 0.48,
    shiftCutSec: 0.105,
    downshiftBlip: 780,
    eq: {lowFreq: 140, lowGain: 4.8, midFreq: 1650, midGain: 3.6, midQ: 1.1, hiFreq: 4200, hiGain: 2.2, lpfBias: 420},
    gearboxWhine: 0.16,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'hyper-pop',
  },

  // 8. Cavallo 575 GT-R — Front-Engined 6.0L GT1 NA V12 + 6-speed Sequential
  'cavallo-575': {
    id: 'cavallo-575',
    bank: 'v12d',
    powertrain: 'na-v12',
    cylinders: 12,
    idleRpm: 1000,
    redline: 8000,
    upshiftRpm: 7750,
    downshiftRpm: 4600,
    gearRatios: [3.08, 2.22, 1.67, 1.31, 1.06, 0.87],
    finalDrive: 90,
    samplePitchScale: 0.86,
    sampleMix: 1.02,
    harmonicMix: 0.24,
    drive: 0.34,
    shiftCutSec: 0.088,
    downshiftBlip: 680,
    eq: {lowFreq: 128, lowGain: 5.8, midFreq: 920, midGain: 2.6, midQ: 1.0, hiFreq: 3500, hiGain: -1.2, lpfBias: -550},
    gearboxWhine: 0.62,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'burble',
  },

  // 9. Aurelia LF GT — Refined Soaring V12 Grand Tourer
  'lf-gt': {
    id: 'lf-gt',
    bank: 'v12d',
    powertrain: 'na-v12',
    cylinders: 12,
    idleRpm: 1020,
    redline: 9000,
    upshiftRpm: 8720,
    downshiftRpm: 5150,
    gearRatios: [3.20, 2.28, 1.72, 1.35, 1.09, 0.89, 0.75],
    finalDrive: 102,
    samplePitchScale: 1.04,
    sampleMix: 0.98,
    harmonicMix: 0.20,
    drive: 0.20,
    shiftCutSec: 0.058,
    downshiftBlip: 620,
    eq: {lowFreq: 170, lowGain: 1.2, midFreq: 2250, midGain: 3.4, midQ: 1.2, hiFreq: 4600, hiGain: 2.5, lpfBias: 520},
    gearboxWhine: 0.06,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'burble',
  },

  // 10. Aurelia LF Works — Stripped-Out Endurance Race V12
  'lf-works': {
    id: 'lf-works',
    bank: 'v12d',
    powertrain: 'na-v12',
    cylinders: 12,
    idleRpm: 1250,
    redline: 9200,
    upshiftRpm: 8920,
    downshiftRpm: 5500,
    gearRatios: [3.22, 2.34, 1.79, 1.42, 1.15, 0.94],
    finalDrive: 96,
    samplePitchScale: 1.06,
    sampleMix: 1.04,
    harmonicMix: 0.30,
    drive: 0.44,
    shiftCutSec: 0.060,
    downshiftBlip: 840,
    eq: {lowFreq: 155, lowGain: 2.2, midFreq: 3000, midGain: 5.0, midQ: 1.3, hiFreq: 5000, hiGain: 4.0, lpfBias: 1050},
    gearboxWhine: 0.84,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'gt3-crack',
  },

  // 11. Novara Spectre S — Twin-Turbo V12 Long-Tail Hyper-GT
  'spectre': {
    id: 'spectre',
    bank: 'v12d',
    powertrain: 'tt-v12',
    cylinders: 12,
    idleRpm: 980,
    redline: 8400,
    upshiftRpm: 8120,
    downshiftRpm: 4700,
    gearRatios: [3.04, 2.18, 1.64, 1.28, 1.03, 0.85, 0.71],
    finalDrive: 97,
    samplePitchScale: 0.92,
    sampleMix: 1.0,
    harmonicMix: 0.22,
    drive: 0.28,
    shiftCutSec: 0.068,
    downshiftBlip: 580,
    eq: {lowFreq: 140, lowGain: 4.6, midFreq: 1450, midGain: 2.4, midQ: 1.0, hiFreq: 4000, hiGain: 0.8, lpfBias: -280},
    gearboxWhine: 0.08,
    electricDrive: 0,
    turbo: {enabled: true, spoolRate: 3.6, minFreq: 1850, maxFreq: 5600, whineGain: 0.038, bovGain: 0.115, flutterPulses: 2},
    overrunStyle: 'burble',
  },

  // 12. Kairos Stratos R — 9,000 RPM NA Flat-Plane V8 Track Weapon
  'stratos': {
    id: 'stratos',
    bank: 'v8f',
    powertrain: 'fp-v8',
    cylinders: 8,
    idleRpm: 1250,
    redline: 9000,
    upshiftRpm: 8740,
    downshiftRpm: 5300,
    gearRatios: [3.22, 2.34, 1.78, 1.40, 1.13, 0.93, 0.78],
    finalDrive: 103,
    samplePitchScale: 1.05,
    sampleMix: 1.0,
    harmonicMix: 0.32,
    drive: 0.36,
    shiftCutSec: 0.056,
    downshiftBlip: 780,
    eq: {lowFreq: 165, lowGain: 0.8, midFreq: 2450, midGain: 5.0, midQ: 1.4, hiFreq: 4900, hiGain: 3.8, lpfBias: 850},
    gearboxWhine: 0.44,
    electricDrive: 0,
    turbo: NO_TURBO,
    overrunStyle: 'gt3-crack',
  },
};

const fallbackProfiles: Record<EngineBank, VehicleAcousticProfile> = {
  v8f: {
    id: 'vanta', bank: 'v8f', powertrain: 'fp-v8', cylinders: 8, idleRpm: 1000, redline: 9000, upshiftRpm: 8650, downshiftRpm: 4900,
    gearRatios: [3.10, 2.22, 1.66, 1.30, 1.05, 0.86, 0.73], finalDrive: 99, samplePitchScale: 1, sampleMix: 1, harmonicMix: 0.22,
    drive: 0.28, shiftCutSec: 0.075, downshiftBlip: 620,
    eq: {lowFreq: 160, lowGain: 1.5, midFreq: 2100, midGain: 2.5, midQ: 1.1, hiFreq: 4400, hiGain: 1.5, lpfBias: 200},
    gearboxWhine: 0.08, electricDrive: 0, turbo: NO_TURBO, overrunStyle: 'burble',
  },
  v12d: VEHICLE_ACOUSTICS['lf-gt'],
  'b-i6r': {
    id: 'solstice', bank: 'b-i6r', powertrain: 'na-flat6', cylinders: 6, idleRpm: 1000, redline: 8000, upshiftRpm: 7700, downshiftRpm: 4400,
    gearRatios: [3.10, 2.18, 1.62, 1.26, 1.02, 0.85, 0.72], finalDrive: 91, samplePitchScale: 1, sampleMix: 1, harmonicMix: 0.20,
    drive: 0.24, shiftCutSec: 0.085, downshiftBlip: 520,
    eq: {lowFreq: 165, lowGain: 2.0, midFreq: 1750, midGain: 2.8, midQ: 1.2, hiFreq: 4100, hiGain: 1.8, lpfBias: 150},
    gearboxWhine: 0.05, electricDrive: 0, turbo: NO_TURBO, overrunStyle: 'burble',
  },
  'b-v8': {
    id: 'bmw-m3', bank: 'b-v8', powertrain: 'na-v8', cylinders: 8, idleRpm: 950, redline: 7400, upshiftRpm: 7100, downshiftRpm: 4100,
    gearRatios: [3.02, 2.15, 1.60, 1.24, 1.00, 0.84], finalDrive: 88, samplePitchScale: 1.02, sampleMix: 1, harmonicMix: 0.28,
    drive: 0.35, shiftCutSec: 0.085, downshiftBlip: 580,
    eq: {lowFreq: 140, lowGain: 4.5, midFreq: 1650, midGain: 2.5, midQ: 1.0, hiFreq: 3800, hiGain: 1.0, lpfBias: 0},
    gearboxWhine: 0.12, electricDrive: 0, turbo: NO_TURBO, overrunStyle: 'burble',
  },
};

export function vehicleAcoustics(id: string): VehicleAcousticProfile {
  if (VEHICLE_ACOUSTICS[id]) return VEHICLE_ACOUSTICS[id];
  if (id === 'orion-r' || id === 'orion-cup' || id === 'peregrine') return fallbackProfiles.v12d;
  if (id === 'solstice' || id === 'rill' || id === 'sirocco' || id === 'tempest' || id === 'sirocco-cup' || id === 'tempest-works') return fallbackProfiles['b-i6r'];
  if (id === 'bmw-m3' || id === 'argent') return fallbackProfiles['b-v8'];
  return fallbackProfiles.v8f;
}
