// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type G726State = {|
  bits: number,
  yl: number,
  yu: number,
  dms: number,
  dml: number,
  ap: number,
  a: [number, number],
  b: [number, number, number, number, number, number],
  pk: [number, number],
  dq: [number, number, number, number, number, number],
  sr: [number, number],
  td: number,
|};

const POWER2 = [1, 2, 4, 8, 0x10, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x4000];

const TABLES = {
  2: {
    quant: [261],
    iquant: [116, 365, 365, 116],
    wi: [-704, 14048, 14048, -704],
    fi: [0, 0x700, 0x700, 0],
  },
  3: {
    quant: [8, 218, 331],
    iquant: [-2048, 135, 273, 373, 373, 273, 135, -2048],
    wi: [-128, 960, 4384, 18624, 18624, 4384, 960, -128],
    fi: [0, 0x200, 0x400, 0xe00, 0xe00, 0x400, 0x200, 0],
  },
  4: {
    quant: [-124, 80, 178, 246, 300, 349, 400],
    iquant: [-2048, 4, 135, 213, 273, 323, 373, 425, 425, 373, 323, 273, 213, 135, 4, -2048],
    wi: [-384, 576, 1312, 2048, 3584, 6336, 11360, 35904, 35904, 11360, 6336, 3584, 2048, 1312, 576, -384],
    fi: [0, 0, 0, 0x200, 0x200, 0x200, 0x600, 0xe00, 0xe00, 0x600, 0x200, 0x200, 0x200, 0, 0, 0],
  },
  5: {
    quant: [-122, -16, 68, 139, 198, 250, 298, 339, 378, 413, 445, 475, 502, 528, 553],
    iquant: [
      -2048,
      -66,
      28,
      104,
      169,
      224,
      274,
      318,
      358,
      395,
      429,
      459,
      488,
      514,
      539,
      566,
      566,
      539,
      514,
      488,
      459,
      429,
      395,
      358,
      318,
      274,
      224,
      169,
      104,
      28,
      -66,
      -2048,
    ],
    wi: [
      -16,
      304,
      496,
      672,
      848,
      1008,
      1184,
      1392,
      1552,
      1712,
      1904,
      2112,
      2320,
      2544,
      2784,
      3072,
      3392,
      3776,
      4096,
      4576,
      5120,
      5760,
      6528,
      8192,
      8192,
      6528,
      5760,
      5120,
      4576,
      4096,
      3776,
      3392,
    ],
    fi: [
      0,
      0,
      0,
      0,
      0,
      0,
      0x200,
      0x200,
      0x200,
      0x200,
      0x200,
      0x400,
      0x400,
      0x400,
      0x600,
      0x800,
      0x800,
      0x600,
      0x400,
      0x400,
      0x400,
      0x200,
      0x200,
      0x200,
      0x200,
      0x200,
      0,
      0,
      0,
      0,
      0,
      0,
    ],
  },
};

function quan(val: number, table: number[]): number {
  for (let i = 0; i < table.length; i++) {
    if (val < table[i]) {
      return i;
    }
  }
  return table.length;
}

function fmult(an: number, srn: number): number {
  const anmag = an > 0 ? an : -an & 0x1fff;
  const anexp = quan(anmag, POWER2) - 6;
  const anmant = anmag === 0 ? 32 : anexp >= 0 ? anmag >> anexp : anmag << -anexp;
  const wanexp = anexp + ((srn >> 6) & 0xf) - 13;
  const wanmant = (anmant * (srn & 0o77) + 0x30) >> 4;
  const retval = wanexp >= 0 ? (wanmant << wanexp) & 0x7fff : wanmant >> -wanexp;
  return (an ^ srn) < 0 ? -retval : retval;
}

function predictorZero(state: G726State): number {
  let sezi = 0;
  for (let i = 0; i < 6; i++) {
    sezi += fmult(state.b[i] >> 2, state.dq[i]);
  }
  return sezi;
}

function predictorPole(state: G726State): number {
  return fmult(state.a[1] >> 2, state.sr[1]) + fmult(state.a[0] >> 2, state.sr[0]);
}

function stepSize(state: G726State): number {
  if (state.ap >= 256) {
    return state.yu;
  }
  const y = state.yl >> 6;
  const dif = state.yu - y;
  const al = state.ap >> 2;
  if (dif > 0) {
    return y + ((dif * al) >> 6);
  }
  if (dif < 0) {
    return y + ((dif * al + 0x3f) >> 6);
  }
  return y;
}

function reconstruct(sign: number, dqln: number, y: number): number {
  const dql = dqln + (y >> 2);
  if (dql < 0) {
    return sign ? -0x8000 : 0;
  }
  const dex = (dql >> 7) & 15;
  const dqt = 128 + (dql & 127);
  const dq = (dqt << 7) >> (14 - dex);
  return sign ? dq - 0x8000 : dq;
}

function update(state: G726State, y: number, wi: number, fi: number, dq: number, sr: number, dqsez: number) {
  const pk0 = dqsez < 0 ? 1 : 0;
  const mag = dq & 0x7fff;
  const ylint = state.yl >> 15;
  const ylfrac = (state.yl >> 10) & 0x1f;
  const thr1 = (32 + ylfrac) << ylint;
  const thr2 = ylint > 9 ? 31 << 10 : thr1;
  const dqthr = (thr2 + (thr2 >> 1)) >> 1;
  const tr = state.td === 0 ? 0 : mag > dqthr ? 1 : 0;

  state.yu = y + ((wi - y) >> 5);
  if (state.yu < 544) {
    state.yu = 544;
  } else if (state.yu > 5120) {
    state.yu = 5120;
  }
  state.yl += state.yu + (-state.yl >> 6);

  if (tr === 1) {
    state.a[0] = 0;
    state.a[1] = 0;
    state.b = [0, 0, 0, 0, 0, 0];
  } else {
    const pks1 = pk0 ^ state.pk[0];
    let a2 = state.a[1] - (state.a[1] >> 7);
    if (dqsez !== 0) {
      const fa1 = pks1 ? state.a[0] : -state.a[0];
      if (fa1 < -8191) {
        a2 -= 0x100;
      } else if (fa1 > 8191) {
        a2 += 0xff;
      } else {
        a2 += fa1 >> 5;
      }
      if (pk0 ^ state.pk[1]) {
        a2 -= 0x80;
        if (a2 < -12288) {
          a2 = -12288;
        }
      } else {
        a2 += 0x80;
        if (a2 > 12288) {
          a2 = 12288;
        }
      }
    }
    state.a[1] = a2;
    state.a[0] -= state.a[0] >> 8;
    if (dqsez !== 0) {
      state.a[0] += pks1 === 0 ? 192 : -192;
    }
    const a1ul = 15360 - state.a[1];
    if (state.a[0] < -a1ul) {
      state.a[0] = -a1ul;
    } else if (state.a[0] > a1ul) {
      state.a[0] = a1ul;
    }
    for (let i = 0; i < 6; i++) {
      state.b[i] -= state.b[i] >> (state.bits === 5 ? 9 : 8);
      if (mag !== 0) {
        const dqSign = dq < 0 || (dq & 0x8000) !== 0 ? 1 : 0;
        const prevSign = state.dq[i] < 0 ? 1 : 0;
        state.b[i] += dqSign === prevSign ? 128 : -128;
      }
    }
  }

  for (let i = 5; i > 0; i--) {
    state.dq[i] = state.dq[i - 1];
  }
  if (mag === 0) {
    state.dq[0] = dq >= 0 ? 0x20 : -0x3e0;
  } else {
    const exp = quan(mag, POWER2);
    const packed = (exp << 6) + ((mag << 6) >> exp);
    state.dq[0] = dq >= 0 ? packed : packed - 0x400;
  }

  state.sr[1] = state.sr[0];
  if (sr === 0) {
    state.sr[0] = 0x20;
  } else if (sr > 0) {
    const exp = quan(sr, POWER2);
    state.sr[0] = (exp << 6) + ((sr << 6) >> exp);
  } else if (sr > -32768) {
    const magSr = -sr;
    const exp = quan(magSr, POWER2);
    state.sr[0] = (exp << 6) + ((magSr << 6) >> exp) - 0x400;
  } else {
    state.sr[0] = -0x3e0;
  }

  state.pk[1] = state.pk[0];
  state.pk[0] = pk0;
  state.td = tr === 0 && state.a[1] < -11776 ? 1 : 0;
  state.dms += (fi - state.dms) >> 5;
  state.dml += ((fi << 2) - state.dml) >> 7;
  if (tr === 1) {
    state.ap = 256;
  } else if (y < 1536) {
    state.ap += (0x200 - state.ap) >> 4;
  } else if (state.td === 1) {
    state.ap += (0x200 - state.ap) >> 4;
  } else if (Math.abs((state.dms << 2) - state.dml) >= state.dml >> 3) {
    state.ap += (0x200 - state.ap) >> 4;
  } else {
    state.ap += -state.ap >> 4;
  }
}

export function createG726State(bits: number): G726State {
  return {
    bits,
    yl: 34816,
    yu: 544,
    dms: 0,
    dml: 0,
    ap: 0,
    a: [0, 0],
    b: [0, 0, 0, 0, 0, 0],
    pk: [0, 0],
    dq: [32, 32, 32, 32, 32, 32],
    sr: [32, 32],
    td: 0,
  };
}

function decodeCode(state: G726State, code: number): number {
  const table = TABLES[state.bits];
  const masked = code & ((1 << state.bits) - 1);
  const sign = masked >> (state.bits - 1);
  const y = stepSize(state);
  const sezi = predictorZero(state);
  const se = (sezi + predictorPole(state)) >> 1;
  const dq = reconstruct(sign, table.iquant[masked], y);
  let sr = (dq & 0x8000) !== 0 ? se - (dq & 0x7fff) : se + dq;
  if (sr > 8191) {
    sr = 8191;
  } else if (sr < -8192) {
    sr = -8192;
  }
  const dqsez = sr - (sezi >> 1);
  update(state, y, table.wi[masked], table.fi[masked], dq, sr, dqsez);
  let linear = sr << 2;
  if (linear > 32767) {
    linear = 32767;
  } else if (linear < -32768) {
    linear = -32768;
  }
  return linear;
}

function encodeSample(state: G726State, sl: number): number {
  const table = TABLES[state.bits];
  const y = stepSize(state);
  const sezi = predictorZero(state);
  const se = (sezi + predictorPole(state)) >> 1;
  const d = sl - se;
  const mag = Math.abs(d);
  const exp = quan(mag, POWER2);
  const mant = mag === 0 ? 0x20 : (mag << 7) >> exp;
  const dl = (exp << 7) + mant - (y >> 2);
  let i = quan(dl, table.quant);
  const max = (1 << state.bits) - 1;
  if (d < 0) {
    i = max - i;
  } else if (i === 0) {
    i = max;
  }
  decodeCode(state, i);
  return i;
}

export function unpackG726(data: Uint8Array, bits: number, aal2: boolean): number[] {
  const codes = [];
  let buffer = 0;
  let filled = 0;
  for (let n = 0; n < data.length; n++) {
    if (aal2) {
      buffer = (buffer << 8) | data[n];
      filled += 8;
      while (filled >= bits) {
        filled -= bits;
        codes.push((buffer >> filled) & ((1 << bits) - 1));
      }
    } else {
      buffer |= data[n] << filled;
      filled += 8;
      while (filled >= bits) {
        codes.push(buffer & ((1 << bits) - 1));
        buffer >>= bits;
        filled -= bits;
      }
    }
  }
  return codes;
}

export function packG726(codes: number[], bits: number, aal2: boolean): Uint8Array {
  const bytes = [];
  let buffer = 0;
  let filled = 0;
  for (const code of codes) {
    if (aal2) {
      buffer = (buffer << bits) | (code & ((1 << bits) - 1));
      filled += bits;
      while (filled >= 8) {
        filled -= 8;
        bytes.push((buffer >> filled) & 0xff);
      }
    } else {
      buffer |= (code & ((1 << bits) - 1)) << filled;
      filled += bits;
      while (filled >= 8) {
        bytes.push(buffer & 0xff);
        buffer >>= 8;
        filled -= 8;
      }
    }
  }
  return Uint8Array.from(bytes);
}

export function decodeG726Buffer(
  data: Uint8Array,
  bits: number,
  aal2: boolean,
  state?: G726State
): { samples: Int16Array, state: G726State } {
  const decoder = state || createG726State(bits);
  const codes = unpackG726(data, bits, aal2);
  const samples = new Int16Array(codes.length);
  for (let i = 0; i < codes.length; i++) {
    samples[i] = decodeCode(decoder, codes[i]);
  }
  return { samples, state: decoder };
}

export function encodeG726Buffer(
  samples: Int16Array,
  bits: number,
  aal2: boolean,
  state?: G726State
): { data: Uint8Array, state: G726State } {
  const encoder = state || createG726State(bits);
  const codes = [];
  for (let i = 0; i < samples.length; i++) {
    codes.push(encodeSample(encoder, samples[i] >> 2));
  }
  return { data: packG726(codes, bits, aal2), state: encoder };
}
