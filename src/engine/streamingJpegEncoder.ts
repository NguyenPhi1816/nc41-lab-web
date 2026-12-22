// Standard ISO/IEC 10918-1 Annex K baseline 4:4:4 streaming JPEG encoder.
// Processes top-down RGBA8 strips directly into chunked JPEG bytes with < 2 MB
// working memory (no full-frame RGBA8 copy, no WASM heap growth).

const STD_LUMINANCE_QUANT_TBL = new Uint8Array([
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
]);

const STD_CHROMINANCE_QUANT_TBL = new Uint8Array([
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
]);

const ZIGZAG = new Uint8Array([
  0, 1, 5, 6, 14, 15, 27, 28,
  2, 4, 7, 13, 16, 26, 29, 42,
  3, 8, 12, 17, 25, 30, 41, 43,
  9, 11, 18, 24, 31, 40, 44, 53,
  10, 19, 23, 32, 39, 45, 52, 54,
  20, 22, 33, 38, 46, 51, 55, 60,
  21, 34, 37, 47, 50, 56, 59, 61,
  35, 36, 48, 49, 57, 58, 62, 63,
]);

// Annex K.3.3 standard Huffman tables
const STD_DC_LUMINANCE_NRCODES = [0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUMINANCE_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const STD_AC_LUMINANCE_NRCODES = [0, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const STD_AC_LUMINANCE_VALUES = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
  0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
  0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const STD_DC_CHROMINANCE_NRCODES = [0, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHROMINANCE_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const STD_AC_CHROMINANCE_NRCODES = [0, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const STD_AC_CHROMINANCE_VALUES = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
  0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
  0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
  0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
  0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
  0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const AAN_SCALE = [
  1.0,
  1.387039845,
  1.306562965,
  1.175875602,
  1.0,
  0.785694958,
  0.5411961,
  0.275899379,
];

interface HuffmanTable {
  codes: Uint16Array;
  lengths: Uint8Array;
}

function buildHuffmanTable(
  nrCodes: readonly number[],
  values: readonly number[]
): HuffmanTable {
  const codes = new Uint16Array(256);
  const lengths = new Uint8Array(256);
  let pos = 0;
  let code = 0;
  for (let len = 1; len <= 16; len++) {
    for (let j = 0; j < nrCodes[len]; j++) {
      const sym = values[pos++];
      codes[sym] = code;
      lengths[sym] = len;
      code++;
    }
    code <<= 1;
  }
  return { codes, lengths };
}

const YDC_HT = buildHuffmanTable(STD_DC_LUMINANCE_NRCODES, STD_DC_LUMINANCE_VALUES);
const YAC_HT = buildHuffmanTable(STD_AC_LUMINANCE_NRCODES, STD_AC_LUMINANCE_VALUES);
const UVDC_HT = buildHuffmanTable(
  STD_DC_CHROMINANCE_NRCODES,
  STD_DC_CHROMINANCE_VALUES
);
const UVAC_HT = buildHuffmanTable(
  STD_AC_CHROMINANCE_NRCODES,
  STD_AC_CHROMINANCE_VALUES
);

const CATEGORY = new Uint8Array(65535);
const BITCODE = new Uint16Array(65535);
(function initCategoryTables() {
  let nrLower = 1;
  let nrUpper = 2;
  for (let cat = 1; cat <= 15; cat++) {
    for (let nr = nrLower; nr < nrUpper; nr++) {
      CATEGORY[32767 + nr] = cat;
      BITCODE[32767 + nr] = nr;
      CATEGORY[32767 - nr] = cat;
      BITCODE[32767 - nr] = nrUpper - 1 - nr;
    }
    nrLower <<= 1;
    nrUpper <<= 1;
  }
})();

// Precomputed BT.601 full-range RGB -> YCbCr (shifted by -128 for DCT)
const RGB_Y_R = new Float32Array(256);
const RGB_Y_G = new Float32Array(256);
const RGB_Y_B = new Float32Array(256);
const RGB_CB_R = new Float32Array(256);
const RGB_CB_G = new Float32Array(256);
const RGB_CB_B = new Float32Array(256);
const RGB_CR_R = new Float32Array(256);
const RGB_CR_G = new Float32Array(256);
const RGB_CR_B = new Float32Array(256);

for (let i = 0; i < 256; i++) {
  RGB_Y_R[i] = 0.299 * i - 128.0;
  RGB_Y_G[i] = 0.587 * i;
  RGB_Y_B[i] = 0.114 * i;
  RGB_CB_R[i] = -0.168736 * i;
  RGB_CB_G[i] = -0.331264 * i;
  RGB_CB_B[i] = 0.5 * i;
  RGB_CR_R[i] = 0.5 * i;
  RGB_CR_G[i] = -0.418688 * i;
  RGB_CR_B[i] = -0.081312 * i;
}

const CHUNK_SIZE = 65536;

export class StreamingJpegEncoder {
  private readonly width: number;
  private readonly height: number;
  private readonly rowStrideBytes: number;
  private readonly chunks: Uint8Array[] = [];
  private chunk = new Uint8Array(CHUNK_SIZE);
  private chunkPos = 0;
  private bitBuf = 0;
  private bitCount = 0;

  private readonly yQuant = new Uint8Array(64);
  private readonly uvQuant = new Uint8Array(64);
  private readonly yInvQuant = new Float32Array(64);
  private readonly uvInvQuant = new Float32Array(64);

  private readonly yBlock = new Float32Array(64);
  private readonly cbBlock = new Float32Array(64);
  private readonly crBlock = new Float32Array(64);
  private readonly du = new Int32Array(64);

  // Rolling 8-row RGBA8 band buffer for partial MCU rows across strip boundaries
  private readonly bandBuf: Uint8Array;
  private bandRows = 0;

  private prevDcY = 0;
  private prevDcCb = 0;
  private prevDcCr = 0;
  private finished = false;

  constructor(width: number, height: number, quality = 1) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.rowStrideBytes = this.width * 4;
    this.bandBuf = new Uint8Array(this.rowStrideBytes * 8);

    const q = Math.max(1, Math.min(100, Math.round(quality * 100)));
    const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;

    for (let i = 0; i < 64; i++) {
      const yv = Math.max(
        1,
        Math.min(255, Math.floor((STD_LUMINANCE_QUANT_TBL[i] * scale + 50) / 100))
      );
      const uvv = Math.max(
        1,
        Math.min(255, Math.floor((STD_CHROMINANCE_QUANT_TBL[i] * scale + 50) / 100))
      );
      this.yQuant[ZIGZAG[i]] = yv;
      this.uvQuant[ZIGZAG[i]] = uvv;
    }

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const idx = row * 8 + col;
        const zig = ZIGZAG[idx];
        const denom = AAN_SCALE[row] * AAN_SCALE[col] * 8.0;
        this.yInvQuant[idx] = 1.0 / (this.yQuant[zig] * denom);
        this.uvInvQuant[idx] = 1.0 / (this.uvQuant[zig] * denom);
      }
    }

    this.writeHeaders();
  }

  private writeByte(byte: number): void {
    this.chunk[this.chunkPos++] = byte & 0xff;
    if (this.chunkPos >= CHUNK_SIZE) {
      this.chunks.push(this.chunk);
      this.chunk = new Uint8Array(CHUNK_SIZE);
      this.chunkPos = 0;
    }
  }

  private writeWord(word: number): void {
    this.writeByte((word >> 8) & 0xff);
    this.writeByte(word & 0xff);
  }

  private writeEntropyByte(byte: number): void {
    this.writeByte(byte);
    if ((byte & 0xff) === 0xff) {
      this.writeByte(0x00);
    }
  }

  private writeBits(code: number, length: number): void {
    this.bitBuf = (this.bitBuf << length) | (code & ((1 << length) - 1));
    this.bitCount += length;
    while (this.bitCount >= 8) {
      this.bitCount -= 8;
      this.writeEntropyByte((this.bitBuf >> this.bitCount) & 0xff);
    }
  }

  private flushBits(): void {
    if (this.bitCount > 0) {
      const pad = 8 - this.bitCount;
      this.bitBuf = (this.bitBuf << pad) | ((1 << pad) - 1);
      this.writeEntropyByte(this.bitBuf & 0xff);
      this.bitBuf = 0;
      this.bitCount = 0;
    }
  }

  private writeDht(
    classAndId: number,
    nrCodes: readonly number[],
    values: readonly number[]
  ): void {
    this.writeWord(0xffc4);
    this.writeWord(2 + 1 + 16 + values.length);
    this.writeByte(classAndId);
    for (let i = 1; i <= 16; i++) {
      this.writeByte(nrCodes[i]);
    }
    for (let i = 0; i < values.length; i++) {
      this.writeByte(values[i]);
    }
  }

  private writeHeaders(): void {
    // SOI
    this.writeWord(0xffd8);

    // APP0 (JFIF 1.01)
    this.writeWord(0xffe0);
    this.writeWord(16);
    this.writeByte(0x4a); // J
    this.writeByte(0x46); // F
    this.writeByte(0x49); // I
    this.writeByte(0x46); // F
    this.writeByte(0x00);
    this.writeByte(1);
    this.writeByte(1);
    this.writeByte(0);
    this.writeWord(1);
    this.writeWord(1);
    this.writeByte(0);
    this.writeByte(0);

    // DQT (Y = 0, CbCr = 1)
    this.writeWord(0xffdb);
    this.writeWord(132);
    this.writeByte(0);
    for (let i = 0; i < 64; i++) this.writeByte(this.yQuant[i]);
    this.writeByte(1);
    for (let i = 0; i < 64; i++) this.writeByte(this.uvQuant[i]);

    // SOF0 (Baseline DCT, 8-bit, 3 components, 4:4:4 sampling 0x11)
    this.writeWord(0xffc0);
    this.writeWord(17);
    this.writeByte(8);
    this.writeWord(this.height);
    this.writeWord(this.width);
    this.writeByte(3);
    this.writeByte(1);
    this.writeByte(0x11);
    this.writeByte(0);
    this.writeByte(2);
    this.writeByte(0x11);
    this.writeByte(1);
    this.writeByte(3);
    this.writeByte(0x11);
    this.writeByte(1);

    // DHT
    this.writeDht(0x00, STD_DC_LUMINANCE_NRCODES, STD_DC_LUMINANCE_VALUES);
    this.writeDht(0x10, STD_AC_LUMINANCE_NRCODES, STD_AC_LUMINANCE_VALUES);
    this.writeDht(0x01, STD_DC_CHROMINANCE_NRCODES, STD_DC_CHROMINANCE_VALUES);
    this.writeDht(0x11, STD_AC_CHROMINANCE_NRCODES, STD_AC_CHROMINANCE_VALUES);

    // SOS
    this.writeWord(0xffda);
    this.writeWord(12);
    this.writeByte(3);
    this.writeByte(1);
    this.writeByte(0x00);
    this.writeByte(2);
    this.writeByte(0x11);
    this.writeByte(3);
    this.writeByte(0x11);
    this.writeByte(0);
    this.writeByte(63);
    this.writeByte(0);
  }

  private forwardDctAndQuantize(
    data: Float32Array,
    invQuant: Float32Array
  ): void {
    // Pass 1: rows (AAN fast 1D DCT)
    for (let i = 0; i < 8; i++) {
      const o = i * 8;
      const d0 = data[o];
      const d1 = data[o + 1];
      const d2 = data[o + 2];
      const d3 = data[o + 3];
      const d4 = data[o + 4];
      const d5 = data[o + 5];
      const d6 = data[o + 6];
      const d7 = data[o + 7];

      const tmp0 = d0 + d7;
      const tmp7 = d0 - d7;
      const tmp1 = d1 + d6;
      const tmp6 = d1 - d6;
      const tmp2 = d2 + d5;
      const tmp5 = d2 - d5;
      const tmp3 = d3 + d4;
      const tmp4 = d3 - d4;

      const tmp10 = tmp0 + tmp3;
      const tmp13 = tmp0 - tmp3;
      const tmp11 = tmp1 + tmp2;
      const tmp12 = tmp1 - tmp2;

      data[o] = tmp10 + tmp11;
      data[o + 4] = tmp10 - tmp11;

      const z1 = (tmp12 + tmp13) * 0.707106781;
      data[o + 2] = tmp13 + z1;
      data[o + 6] = tmp13 - z1;

      const t10 = tmp4 + tmp5;
      const t11 = tmp5 + tmp6;
      const t12 = tmp6 + tmp7;

      const z5 = (t10 - t12) * 0.382683433;
      const z2 = 0.5411961 * t10 + z5;
      const z4 = 1.306562965 * t12 + z5;
      const z3 = t11 * 0.707106781;

      const z11 = tmp7 + z3;
      const z13 = tmp7 - z3;

      data[o + 5] = z13 + z2;
      data[o + 3] = z13 - z2;
      data[o + 1] = z11 + z4;
      data[o + 7] = z11 - z4;
    }

    // Pass 2: columns
    for (let i = 0; i < 8; i++) {
      const d0 = data[i];
      const d1 = data[i + 8];
      const d2 = data[i + 16];
      const d3 = data[i + 24];
      const d4 = data[i + 32];
      const d5 = data[i + 40];
      const d6 = data[i + 48];
      const d7 = data[i + 56];

      const tmp0 = d0 + d7;
      const tmp7 = d0 - d7;
      const tmp1 = d1 + d6;
      const tmp6 = d1 - d6;
      const tmp2 = d2 + d5;
      const tmp5 = d2 - d5;
      const tmp3 = d3 + d4;
      const tmp4 = d3 - d4;

      const tmp10 = tmp0 + tmp3;
      const tmp13 = tmp0 - tmp3;
      const tmp11 = tmp1 + tmp2;
      const tmp12 = tmp1 - tmp2;

      data[i] = tmp10 + tmp11;
      data[i + 32] = tmp10 - tmp11;

      const z1 = (tmp12 + tmp13) * 0.707106781;
      data[i + 16] = tmp13 + z1;
      data[i + 48] = tmp13 - z1;

      const t10 = tmp4 + tmp5;
      const t11 = tmp5 + tmp6;
      const t12 = tmp6 + tmp7;

      const z5 = (t10 - t12) * 0.382683433;
      const z2 = 0.5411961 * t10 + z5;
      const z4 = 1.306562965 * t12 + z5;
      const z3 = t11 * 0.707106781;

      const z11 = tmp7 + z3;
      const z13 = tmp7 - z3;

      data[i + 40] = z13 + z2;
      data[i + 24] = z13 - z2;
      data[i + 8] = z11 + z4;
      data[i + 56] = z11 - z4;
    }

    // Quantize & zigzag reorder
    const du = this.du;
    for (let i = 0; i < 64; i++) {
      du[ZIGZAG[i]] = Math.round(data[i] * invQuant[i]);
    }
  }

  private encodeDu(
    data: Float32Array,
    invQuant: Float32Array,
    prevDc: number,
    dcHt: HuffmanTable,
    acHt: HuffmanTable
  ): number {
    this.forwardDctAndQuantize(data, invQuant);
    const du = this.du;

    // DC coefficient
    const dc = du[0];
    const diff = dc - prevDc;
    if (diff === 0) {
      this.writeBits(dcHt.codes[0], dcHt.lengths[0]);
    } else {
      const idx = 32767 + diff;
      const cat = CATEGORY[idx];
      this.writeBits(dcHt.codes[cat], dcHt.lengths[cat]);
      this.writeBits(BITCODE[idx], cat);
    }

    // AC coefficients
    let endPos = 63;
    while (endPos > 0 && du[endPos] === 0) {
      endPos--;
    }

    if (endPos === 0) {
      this.writeBits(acHt.codes[0x00], acHt.lengths[0x00]); // EOB
      return dc;
    }

    const zrlCode = acHt.codes[0xf0];
    const zrlLen = acHt.lengths[0xf0];
    let i = 1;
    while (i <= endPos) {
      const start = i;
      while (du[i] === 0 && i <= endPos) {
        i++;
      }
      let zeroRun = i - start;
      while (zeroRun >= 16) {
        this.writeBits(zrlCode, zrlLen);
        zeroRun -= 16;
      }
      const val = du[i];
      const idx = 32767 + val;
      const cat = CATEGORY[idx];
      const sym = (zeroRun << 4) | cat;
      this.writeBits(acHt.codes[sym], acHt.lengths[sym]);
      this.writeBits(BITCODE[idx], cat);
      i++;
    }

    if (endPos !== 63) {
      this.writeBits(acHt.codes[0x00], acHt.lengths[0x00]); // EOB
    }

    return dc;
  }

  private encodeMcuRow(rgba: Uint8Array, baseRowOffset: number): void {
    const w = this.width;
    const stride = this.rowStrideBytes;
    const yBlock = this.yBlock;
    const cbBlock = this.cbBlock;
    const crBlock = this.crBlock;

    for (let x0 = 0; x0 < w; x0 += 8) {
      let blockIdx = 0;
      for (let by = 0; by < 8; by++) {
        const rowStart = baseRowOffset + by * stride;
        for (let bx = 0; bx < 8; bx++) {
          const px = x0 + bx < w ? x0 + bx : w - 1;
          const off = rowStart + px * 4;
          const r = rgba[off];
          const g = rgba[off + 1];
          const b = rgba[off + 2];

          yBlock[blockIdx] = RGB_Y_R[r] + RGB_Y_G[g] + RGB_Y_B[b];
          cbBlock[blockIdx] = RGB_CB_R[r] + RGB_CB_G[g] + RGB_CB_B[b];
          crBlock[blockIdx] = RGB_CR_R[r] + RGB_CR_G[g] + RGB_CR_B[b];
          blockIdx++;
        }
      }

      this.prevDcY = this.encodeDu(
        yBlock,
        this.yInvQuant,
        this.prevDcY,
        YDC_HT,
        YAC_HT
      );
      this.prevDcCb = this.encodeDu(
        cbBlock,
        this.uvInvQuant,
        this.prevDcCb,
        UVDC_HT,
        UVAC_HT
      );
      this.prevDcCr = this.encodeDu(
        crBlock,
        this.uvInvQuant,
        this.prevDcCr,
        UVDC_HT,
        UVAC_HT
      );
    }
  }

  /**
   * Feeds a contiguous block of top-down RGBA8 rows (`width * rowCount * 4` bytes).
   */
  pushRgbaStrip(rgba: Uint8Array, rowCount: number): void {
    if (this.finished) {
      throw new Error('StreamingJpegEncoder already finished');
    }
    const stride = this.rowStrideBytes;
    let srcRow = 0;

    // Complete any partial 8-row band carried over from the previous strip
    if (this.bandRows > 0) {
      const needed = 8 - this.bandRows;
      const take = Math.min(needed, rowCount);
      this.bandBuf.set(
        rgba.subarray(0, take * stride),
        this.bandRows * stride
      );
      this.bandRows += take;
      srcRow += take;
      if (this.bandRows === 8) {
        this.encodeMcuRow(this.bandBuf, 0);
        this.bandRows = 0;
      }
    }

    // Encode full 8-row MCU bands directly from the input strip (zero copy)
    while (srcRow + 8 <= rowCount) {
      this.encodeMcuRow(rgba, srcRow * stride);
      srcRow += 8;
    }

    // Buffer leftover < 8 rows for the next strip
    const rem = rowCount - srcRow;
    if (rem > 0) {
      this.bandBuf.set(
        rgba.subarray(srcRow * stride, rowCount * stride),
        0
      );
      this.bandRows = rem;
    }
  }

  /**
   * Pads the last partial MCU row by repeating its bottom edge row and returns
   * the completed JPEG Blob.
   */
  finish(): Blob {
    if (this.finished) {
      throw new Error('StreamingJpegEncoder already finished');
    }
    this.finished = true;

    if (this.bandRows > 0) {
      const stride = this.rowStrideBytes;
      const lastRow = this.bandBuf.subarray(
        (this.bandRows - 1) * stride,
        this.bandRows * stride
      );
      for (let r = this.bandRows; r < 8; r++) {
        this.bandBuf.set(lastRow, r * stride);
      }
      this.encodeMcuRow(this.bandBuf, 0);
      this.bandRows = 0;
    }

    this.flushBits();
    this.writeWord(0xffd9); // EOI

    if (this.chunkPos > 0) {
      this.chunks.push(this.chunk.subarray(0, this.chunkPos));
    }

    return new Blob(this.chunks as BlobPart[], { type: 'image/jpeg' });
  }
}
