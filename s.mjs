// Fastest Phone Normalizer: one pass over the input bytes, no per-line
// strings. Each line's digits are collected into a small fixed array,
// the calling code is looked up in tables indexed by its numeric value,
// and the answer is written straight into a preallocated output buffer.
//
// Table entry encoding: bit L of the value is set when a national number
// of L digits is allowed (L from 6 to 11); bit 12 is set when the country
// has trunk prefix 0. So 0x400 = {10}, 0x700 = {8,9,10}, 0xFC0 = {6..11}.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const T2 = new Int32Array(100);   // two-digit calling codes
const T3 = new Int32Array(1000);  // three-digit calling codes
function def(code, trunk, lens) {
  const info = lens | (trunk << 12);
  if (code < 100) T2[code] = info;
  else T3[code] = info;
}
// The 46 calling codes of the task table (code 1 is handled inline:
// no trunk, national length 10, first national digit 2-9).
def(20, 1, 0x700); def(27, 1, 0x200); def(30, 0, 0x400); def(31, 1, 0x200);
def(32, 1, 0x300); def(33, 1, 0x200); def(34, 0, 0x200); def(39, 0, 0xFC0);
def(40, 1, 0x200); def(41, 1, 0x200); def(44, 1, 0x600); def(45, 0, 0x100);
def(46, 1, 0x380); def(47, 0, 0x100); def(48, 0, 0x200); def(49, 1, 0xFC0);
def(51, 1, 0x300); def(52, 0, 0x400); def(55, 1, 0xC00); def(56, 0, 0x200);
def(60, 1, 0x700); def(61, 1, 0x200); def(64, 1, 0x700); def(65, 0, 0x100);
def(66, 1, 0x300); def(81, 1, 0x600); def(82, 1, 0x700); def(84, 1, 0x600);
def(86, 1, 0xC00); def(90, 1, 0x400); def(91, 1, 0x400); def(92, 1, 0x600);
def(94, 1, 0x200);
def(212, 1, 0x200); def(234, 1, 0x500); def(254, 1, 0x200);
def(351, 0, 0x200); def(353, 1, 0x380); def(380, 1, 0x200);
def(420, 0, 0x200); def(852, 0, 0x100); def(886, 1, 0x300);
def(966, 1, 0x200); def(971, 1, 0x300); def(972, 1, 0x300);

// Noise bytes of the number part: tab, space, ( ) - . /
const NOISE = new Uint8Array(128);
NOISE[9] = NOISE[32] = NOISE[40] = NOISE[41] = 1;
NOISE[45] = NOISE[46] = NOISE[47] = 1;

const INV = new Uint8Array([73, 78, 86, 65, 76, 73, 68, 10]); // "INVALID\n"

// Step 1: the tail from the first letter or # (at s) to the line end (e,
// CR already excluded) must be exactly an extension: marker x, ext, ext.,
// extension or # (letters any case), blanks, 1-6 digits, blanks, end.
// Reading a byte or two past e is safe: it is the LF, or past the buffer
// (undefined), and neither can complete a marker.
function tailOk(buf, s, e) {
  let j = s;
  const c = buf[j] | 32; // letters fold to lower case
  if (buf[j] === 35 || c === 120) { // # or x
    j++;
  } else if (c === 101) { // e: must be ext, ext. or extension
    if ((buf[j + 1] | 32) !== 120 || (buf[j + 2] | 32) !== 116) return false;
    j += 3;
    if (buf[j] === 46) { // ext.
      j++;
    } else if ((buf[j] | 32) === 101) { // extension: "ension" must follow
      if ((buf[j + 1] | 32) !== 110 || (buf[j + 2] | 32) !== 115 ||
          (buf[j + 3] | 32) !== 105 || (buf[j + 4] | 32) !== 111 ||
          (buf[j + 5] | 32) !== 110) return false;
      j += 6;
    }
  } else {
    return false;
  }
  while (j < e && (buf[j] === 32 || buf[j] === 9)) j++;
  let cnt = 0;
  while (j < e && buf[j] >= 48 && buf[j] <= 57) { j++; cnt++; }
  if (cnt < 1 || cnt > 6) return false;
  while (j < e && (buf[j] === 32 || buf[j] === 9)) j++;
  return j === e;
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;
// Worst case per input line is an empty line: 1 byte in, "INVALID\n" out.
const out = Buffer.allocUnsafe(n * 8 + 16);
const dig = new Uint8Array(128); // digits of the current line, as values
let op = 0;
let i = 0;

while (i < n) {
  let nd = 0;   // digits collected
  let plus = 0; // a + was seen (before any digit, and only one)
  let bad = 0;
  // Scan one line: collect digits, skip noise, validate any extension
  // tail, and stop just past the LF (or at end of input).
  for (;;) {
    if (i >= n) break;
    const c = buf[i];
    const d = c - 48;
    if ((d >>> 0) < 10) { // digit: one unsigned comparison
      dig[nd++] = d;
      i++;
    } else if (c === 32 || NOISE[c]) { // space first: the commonest noise
      i++;
    } else if (c === 10) { // LF: line done
      i++;
      break;
    } else if (c === 43) { // +
      if (plus || nd) { // second +, or a digit before it
        bad = 1;
        const e = buf.indexOf(10, i);
        i = e < 0 ? n : e + 1;
        break;
      }
      plus = 1;
      i++;
    } else if (c === 13) { // CR of a CR LF line end: not part of the line
      i++;
    } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 35) {
      // First letter or #: the rest of the line must be an extension.
      let e = buf.indexOf(10, i);
      if (e < 0) e = n;
      let ee = e;
      if (ee > i && buf[ee - 1] === 13) ee--; // drop CR of CR LF
      if (!tailOk(buf, i, ee)) bad = 1;
      i = e < n ? e + 1 : n;
      break;
    } else { // any other character
      bad = 1;
      const e = buf.indexOf(10, i);
      i = e < 0 ? n : e + 1;
      break;
    }
  }

  // Steps 3-7 on the collected digits.
  let ok = 0;
  let start = 0; // index in dig where the calling code begins
  let clen = 0;  // calling code length
  let ns = 0;    // index in dig where the national number begins
  if (!bad && nd > 0) {
    if (plus) {
      ok = 1;
    } else if (dig[0] === 0) {
      if (nd > 1 && dig[1] === 0) { start = 2; ok = 1; }        // 00 prefix
      else if (nd > 2 && dig[1] === 1 && dig[2] === 1) { start = 3; ok = 1; } // 011
      // any other leading 0: trunk with no country, INVALID
    } else if (nd === 10 && dig[0] >= 2) {
      // Ten digits, first 2-9, no prefix: North American national number.
      out[op++] = 43; // +
      out[op++] = 49; // 1
      for (let k = 0; k < 10; k++) out[op++] = dig[k] + 48;
      out[op++] = 10;
      continue;
    } else {
      ok = 1; // calling code and national part, as if a + stood in front
    }
  }
  if (ok) {
    const rem = nd - start;
    let info = 0;
    if (rem >= 1 && dig[start] === 1) { clen = 1; info = 0x400; }
    else if (rem >= 2 && (info = T2[dig[start] * 10 + dig[start + 1]])) clen = 2;
    else if (rem >= 3 && (info = T3[dig[start] * 100 + dig[start + 1] * 10 + dig[start + 2]])) clen = 3;
    if (!info) {
      ok = 0; // no calling code of the table fits
    } else {
      ns = start + clen;
      let nlen = nd - ns;
      if ((info & 4096) && nlen > 0 && dig[ns] === 0) { ns++; nlen--; } // trunk 0
      if (nlen > 11 || !((info >> nlen) & 1)) {
        ok = 0; // national length not allowed for this code
      } else if (clen === 1) {
        if (dig[ns] < 2) ok = 0; // +1 national number begins 2-9
      } else if (dig[ns] === 0 &&
                 !(clen === 2 && dig[start] === 3 && dig[start + 1] === 9)) {
        ok = 0; // national number begins with 0 (Italy +39 keeps its 0)
      }
    }
  }
  if (ok) {
    out[op++] = 43; // +
    for (let k = start; k < start + clen; k++) out[op++] = dig[k] + 48;
    for (let k = ns; k < nd; k++) out[op++] = dig[k] + 48;
    out[op++] = 10;
  } else {
    out.set(INV, op);
    op += 8;
  }
}

writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out.subarray(0, op));
