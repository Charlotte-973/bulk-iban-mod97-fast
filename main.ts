import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Fastest bulk IBAN checksum validator.
//
// One pass over the raw input bytes. Per line the first four cleaned
// characters (CC + check digits) are parsed by a small head loop; the
// rest feed a running mod-97 accumulator directly in rearranged order
// (characters from position 4 on), and the head is appended at the end
// as a 6-digit number (10^6 mod 97 = 27). As soon as a line is known
// to be invalid (bad leading letters, a letter among the check
// digits, punctuation / non-ASCII inside, or a 35th cleaned
// character) the rest of the line is skipped with Buffer.indexOf,
// a native memchr, instead of a per-byte loop.
//
// The accumulator is reduced mod 97 whenever it passes 10^7, which
// keeps every intermediate a small integer (rem * 100 + 35 < 2^31);
// letting it grow into a large double measured ~3x slower.
//
// Non-ASCII bytes (>= 128) are never ASCII letters or digits, so any
// line containing one fails the pattern and, in the first two cleaned
// positions, yields XX -- exactly as the brief requires, without
// decoding UTF-8. Only a-z is upper-cased, so '[' and '{' are not
// mistaken for letters.
//
// Graded runs mount /input and /output; grade-local's process driver
// hands the same directories over as MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR (per RULES.txt), so read those first and fall
// back to the graded paths.
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const id = name.endsWith('.in') ? name.slice(0, -3) : name;
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;
const u = new Uint8Array(buf.buffer, buf.byteOffset, n);

// Answers are at most 11 bytes; this is enough unless the input is
// mostly empty/short lines, in which case the buffer doubles.
let out = Buffer.allocUnsafe(n + 65536);
let op = 0;
let i = 0;

while (i < n) {
  let c0 = 88, c1 = 88; // 'X', 'X' until two leading letters are seen
  let head = 0;         // first 4 chars as expanded digits: CCdd -> 6 digits
  let rem = 0;          // mod-97 accumulator over chars from position 4 on
  let pos = 0;          // cleaned characters seen on this line
  let valid = 0;
  let done = 0;         // line already decided (or ended) in the head loop

  // Head: CC + two check digits.
  while (i < n) {
    let c = u[i++];
    if (c === 10) { done = 1; break; }        // LF
    if (c === 32) continue;                   // strip spaces
    if (pos < 2) {
      if (c >= 97 && c <= 122) c -= 32;       // upper-case a-z only
      if (c < 65 || c > 90) {                 // not a leading letter -> XX
        c0 = 88;
        i = buf.indexOf(10, i) + 1 || n;
        done = 1;
        break;
      }
      if (pos === 0) c0 = c; else c1 = c;
      head = head * 100 + c - 55;             // A-Z -> 10-35
    } else {
      if (c < 48 || c > 57) {                 // check digits must be digits
        i = buf.indexOf(10, i) + 1 || n;
        done = 1;
        break;
      }
      head = head * 10 + c - 48;
    }
    if (++pos === 4) break;
  }

  // Tail: account characters, accumulated in rearranged order.
  if (!done) {
    let bad = 0;
    while (i < n) {
      const c = u[i++];
      if (c >= 48 && c <= 57) rem = rem * 10 + c - 48;
      else if (c === 32) continue;
      else if (c >= 65 && c <= 90) rem = rem * 100 + c - 55;
      else if (c >= 97 && c <= 122) rem = rem * 100 + c - 87;
      else if (c === 10) break;
      else {                                  // punctuation / non-ASCII
        bad = 1;
        i = buf.indexOf(10, i) + 1 || n;
        break;
      }
      if (rem > 10000000) rem %= 97;
      if (++pos === 35) {                     // too long
        bad = 1;
        i = buf.indexOf(10, i) + 1 || n;
        break;
      }
    }
    // Append the head's 6 digits: (rem * 10^6 + head) mod 97, 10^6 mod 97 = 27.
    if (!bad && pos >= 15 && ((rem % 97) * 27 + head) % 97 === 1) valid = 1;
  }

  if (pos < 2) { c0 = 88; c1 = 88; }          // fewer than 2 leading letters
  if (op + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, op);
    out = bigger;
  }
  out[op++] = c0;
  out[op++] = c1;
  out[op++] = 32;
  if (valid) {
    out[op++] = 86; out[op++] = 65; out[op++] = 76; out[op++] = 73; out[op++] = 68;
  } else {
    out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
    out[op++] = 76; out[op++] = 73; out[op++] = 68;
  }
  out[op++] = 10;
}

writeFileSync(outDir + '/' + id + '.out', out.subarray(0, op));
