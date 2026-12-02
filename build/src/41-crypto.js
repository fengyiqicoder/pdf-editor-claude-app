/* 41-crypto.js — PDF password protection: inspect an encrypted file without loading it, and protect a document.
 *
 * API
 *  PE.crypto.inspect(bytes) -> {
 *      encrypted: bool, filter: 'Standard'|other|null, V, R, P (signed int or null), keyBits,
 *      method: 'RC4-40'|'RC4-128'|'AES-128'|'AES-256'|null,
 *      encryptMetadata: bool,
 *      needsUserPassword: bool,      // false when the file opens with the empty password (as user, or as owner)
 *      emptyPasswordIs: 'user'|'owner'|null,
 *      permissions: {printing:'highResolution'|'lowResolution'|false, modifying, copying, annotating, fillingForms,
 *                    contentAccessibility, documentAssembly}   // decoded from /P (all allowed when not encrypted)
 *      note: string|undefined }     // e.g. "not a standard security handler", "trailer not found"
 *    Parses only the last trailer (classic `trailer` dict or cross-reference stream dict, found via startxref, with a
 *    backwards-scan fallback) and the /Encrypt dictionary; no full document load. Throws only when the bytes are not a
 *    PDF at all. Password checks: R2-R4 algorithm 6/7 (MD5 + RC4), R5 SHA-256, R6 ISO 32000-2 algorithm 2.B.
 *  PE.crypto.checkPassword(bytes, password) -> 'owner'|'user'|null   // which password this is (null: wrong)
 *  PE.crypto.protect(doc, {userPassword='', ownerPassword=random, algorithm:'AES-256'|'AES-128', permissions})
 *    Call it as the last step before doc.save(). Uses the fork's doc.encrypt() and then:
 *     - AES-256 is upgraded from the fork's R5 (deprecated Adobe extension level 3) to R6 (ISO 32000-2, algorithm 2.B
 *       hash): /U /UE /O /OE are recomputed from the same file key, /R 6, /Perms kept. Catalog gets
 *       /Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 8 >> >> (the fork always writes a %PDF-1.7 header).
 *     - AES-128 is V4 / R4 / AESV2 crypt filter, 128-bit.
 *     - The fork only encrypts stream data. Strings in objects written outside object streams (page dicts, catalog,
 *       stream dicts, any object when saving without object streams) would be left in clear text, which readers then
 *       "decrypt" into garbage. protect() fixes that by extending the writer's per-object encrypt step (PDFWriter
 *       .prototype.encrypt, patched once, active only for documents protected here) to encrypt every string of every
 *       uncompressed object except the /Encrypt dictionary and a signature's /Contents.
 *     - doc.save() is wrapped so that the in-memory document is restored after saving (the fork encrypts stream
 *       contents in place); saving twice produces two valid files.
 *    permissions: omitted keys default to ALLOWED (printing defaults to 'highResolution'; true = 'highResolution').
 *    userPassword '' = owner-only protection (opens without a password, restrictions apply).
 *    AES-128 passwords must be Latin-1 and at most 32 characters; AES-256 passwords are UTF-8 (NFKC) up to 127 bytes.
 *    Throws Error with a plain English message for bad options.
 *  PE.crypto.unprotect(doc)   removes encryption set by protect() (or left by the loader) so the next save is plain.
 *  PE.crypto._prim            low-level primitives (md5, sha256, sha384, sha512, aesEncryptCBC, rc4, hash2B) for tests.
 */
(()=>{"use strict"; const PE = window.PE = window.PE || {};
const L = () => window.PDFLib;

// ================================================================ byte helpers
const enc = new TextEncoder();
function concat(...parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function eq(a, b, n) {
  if (a.length < n || b.length < n) return false;
  let d = 0; for (let i = 0; i < n; i++) d |= a[i] ^ b[i];
  return d === 0;
}
function randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }

// ================================================================ MD5
const MD5K = new Int32Array(64);
for (let i = 0; i < 64; i++) MD5K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
const MD5S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
function md5(data) {
  const len = data.length, nBlocks = ((len + 8) >>> 6) + 1;
  const m = new Uint8Array(nBlocks * 64); m.set(data); m[len] = 0x80;
  const bitLen = len * 8;
  m[nBlocks * 64 - 8] = bitLen & 0xff; m[nBlocks * 64 - 7] = (bitLen >>> 8) & 0xff;
  m[nBlocks * 64 - 6] = (bitLen >>> 16) & 0xff; m[nBlocks * 64 - 5] = (bitLen >>> 24) & 0xff;
  const hiLen = Math.floor(len / 536870912);
  m[nBlocks * 64 - 4] = hiLen & 0xff; m[nBlocks * 64 - 3] = (hiLen >>> 8) & 0xff;
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const X = new Int32Array(16);
  for (let blk = 0; blk < nBlocks; blk++) {
    for (let j = 0; j < 16; j++) { const o = blk * 64 + j * 4; X[j] = m[o] | (m[o + 1] << 8) | (m[o + 2] << 16) | (m[o + 3] << 24); }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      const s = MD5S[(i >> 4) * 4 + (i & 3)];
      const t = (A + F + MD5K[i] + X[g]) | 0;
      A = D; D = C; C = B; B = (B + ((t << s) | (t >>> (32 - s)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16); const w = [a0, b0, c0, d0];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out[i * 4 + j] = (w[i] >>> (8 * j)) & 0xff;
  return out;
}

// ================================================================ RC4
function rc4(key, data) {
  const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

// ================================================================ SHA-2 (constants derived with BigInt once)
let SHA = null;
function shaConsts() {
  if (SHA) return SHA;
  const primes = []; for (let n = 2; primes.length < 80; n++) { let p = true; for (const q of primes) { if (q * q > n) break; if (n % q === 0) { p = false; break; } } if (p) primes.push(n); }
  const M64 = (1n << 64n) - 1n;
  const iroot = (n, k) => { // floor(n^(1/k)) for k = 2|3
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / k) + 1);
    for (let i = 0; i < 400; i++) { const y = k === 2 ? (x + n / x) >> 1n : (2n * x + n / (x * x)) / 3n; if (y >= x) break; x = y; }
    while (x ** BigInt(k) > n) x -= 1n;
    while ((x + 1n) ** BigInt(k) <= n) x += 1n;
    return x;
  };
  const frac = (p, k) => iroot(BigInt(p) << (64n * BigInt(k)), k) & M64;
  const K512 = new Int32Array(160);
  primes.forEach((p, i) => { const v = frac(p, 3); K512[2 * i] = Number(v >> 32n) | 0; K512[2 * i + 1] = Number(v & 0xffffffffn) | 0; });
  const H512 = new Int32Array(16), H384 = new Int32Array(16);
  for (let i = 0; i < 8; i++) {
    const a = frac(primes[i], 2), b = frac(primes[i + 8], 2);
    H512[2 * i] = Number(a >> 32n) | 0; H512[2 * i + 1] = Number(a & 0xffffffffn) | 0;
    H384[2 * i] = Number(b >> 32n) | 0; H384[2 * i + 1] = Number(b & 0xffffffffn) | 0;
  }
  const K256 = new Int32Array(64); for (let i = 0; i < 64; i++) K256[i] = K512[2 * i];
  const H256 = new Int32Array(8); for (let i = 0; i < 8; i++) H256[i] = H512[2 * i];
  SHA = {K512, H512, H384, K256, H256};
  return SHA;
}
function pad(data, blockBytes, lenBytes) {
  const len = data.length, n = Math.ceil((len + 1 + lenBytes) / blockBytes) * blockBytes;
  const m = new Uint8Array(n); m.set(data); m[len] = 0x80;
  const bits = len * 8; // < 2^53
  const hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
  m[n - 8] = hi >>> 24; m[n - 7] = (hi >>> 16) & 255; m[n - 6] = (hi >>> 8) & 255; m[n - 5] = hi & 255;
  m[n - 4] = lo >>> 24; m[n - 3] = (lo >>> 16) & 255; m[n - 2] = (lo >>> 8) & 255; m[n - 1] = lo & 255;
  return m;
}
function sha256(data) {
  const {K256, H256} = shaConsts();
  const m = pad(data, 64, 8), H = Int32Array.from(H256), w = new Int32Array(64);
  for (let off = 0; off < m.length; off += 64) {
    for (let i = 0; i < 16; i++) { const o = off + i * 4; w[i] = (m[o] << 24) | (m[o + 1] << 16) | (m[o + 2] << 8) | m[o + 3]; }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) { out[i * 4] = H[i] >>> 24; out[i * 4 + 1] = (H[i] >>> 16) & 255; out[i * 4 + 2] = (H[i] >>> 8) & 255; out[i * 4 + 3] = H[i] & 255; }
  return out;
}
function sha512core(data, init, outLen) {
  const {K512} = shaConsts();
  const m = pad(data, 128, 16), H = Int32Array.from(init), W = new Int32Array(160);
  for (let off = 0; off < m.length; off += 128) {
    for (let i = 0; i < 32; i++) { const o = off + i * 4; W[i] = (m[o] << 24) | (m[o + 1] << 16) | (m[o + 2] << 8) | m[o + 3]; }
    for (let i = 16; i < 80; i++) {
      // sigma0(w[i-15]) : rotr1 ^ rotr8 ^ shr7
      let xh = W[(i - 15) * 2], xl = W[(i - 15) * 2 + 1];
      const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
      const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
      // sigma1(w[i-2]) : rotr19 ^ rotr61 ^ shr6
      xh = W[(i - 2) * 2]; xl = W[(i - 2) * 2 + 1];
      const s1h = ((xh >>> 19) | (xl << 13)) ^ ((xl >>> 29) | (xh << 3)) ^ (xh >>> 6);
      const s1l = ((xl >>> 19) | (xh << 13)) ^ ((xh >>> 29) | (xl << 3)) ^ ((xl >>> 6) | (xh << 26));
      let lo = (W[(i - 16) * 2 + 1] >>> 0) + (s0l >>> 0) + (W[(i - 7) * 2 + 1] >>> 0) + (s1l >>> 0);
      let hi = W[(i - 16) * 2] + s0h + W[(i - 7) * 2] + s1h + Math.floor(lo / 4294967296);
      W[i * 2] = hi | 0; W[i * 2 + 1] = lo | 0;
    }
    let ah = H[0], al = H[1], bh = H[2], bl = H[3], ch = H[4], cl = H[5], dh = H[6], dl = H[7];
    let eh = H[8], el = H[9], fh = H[10], fl = H[11], gh = H[12], gl = H[13], hh = H[14], hl = H[15];
    for (let i = 0; i < 80; i++) {
      // Sigma1(e): rotr14 ^ rotr18 ^ rotr41
      const S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & fh) ^ (~eh & gh), chl = (el & fl) ^ (~el & gl);
      let lo = (hl >>> 0) + (S1l >>> 0) + (chl >>> 0) + (K512[i * 2 + 1] >>> 0) + (W[i * 2 + 1] >>> 0);
      let hi = hh + S1h + chh + K512[i * 2] + W[i * 2] + Math.floor(lo / 4294967296);
      const t1h = hi | 0, t1l = lo | 0;
      // Sigma0(a): rotr28 ^ rotr34 ^ rotr39
      const S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const mjh = (ah & bh) ^ (ah & ch) ^ (bh & ch), mjl = (al & bl) ^ (al & cl) ^ (bl & cl);
      lo = (S0l >>> 0) + (mjl >>> 0); hi = S0h + mjh + Math.floor(lo / 4294967296);
      const t2h = hi | 0, t2l = lo | 0;
      hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
      lo = (dl >>> 0) + (t1l >>> 0); hi = dh + t1h + Math.floor(lo / 4294967296); eh = hi | 0; el = lo | 0;
      dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
      lo = (t1l >>> 0) + (t2l >>> 0); hi = t1h + t2h + Math.floor(lo / 4294967296); ah = hi | 0; al = lo | 0;
    }
    const v = [ah, al, bh, bl, ch, cl, dh, dl, eh, el, fh, fl, gh, gl, hh, hl];
    for (let i = 0; i < 16; i += 2) {
      const lo = (H[i + 1] >>> 0) + (v[i + 1] >>> 0);
      H[i] = (H[i] + v[i] + Math.floor(lo / 4294967296)) | 0; H[i + 1] = lo | 0;
    }
  }
  const out = new Uint8Array(outLen);
  for (let i = 0; i < outLen / 4; i++) { out[i * 4] = H[i] >>> 24; out[i * 4 + 1] = (H[i] >>> 16) & 255; out[i * 4 + 2] = (H[i] >>> 8) & 255; out[i * 4 + 3] = H[i] & 255; }
  return out;
}
const sha512 = (d) => sha512core(d, shaConsts().H512, 64);
const sha384 = (d) => sha512core(d, shaConsts().H384, 48);

// ================================================================ AES (encrypt only; 128/192/256-bit keys)
let AESC = null;
function aesConsts() {
  if (AESC) return AESC;
  const SBOX = new Uint8Array(256), T0 = new Int32Array(256), T1 = new Int32Array(256), T2 = new Int32Array(256), T3 = new Int32Array(256);
  const d = new Uint8Array(256); for (let i = 0; i < 256; i++) d[i] = i < 128 ? i << 1 : (i << 1) ^ 0x11b;
  let x = 0, xi = 0;
  for (let i = 0; i < 256; i++) {
    let sx = xi ^ (xi << 1) ^ (xi << 2) ^ (xi << 3) ^ (xi << 4);
    sx = (sx >>> 8) ^ (sx & 0xff) ^ 0x63;
    SBOX[x] = sx;
    const x2 = d[x], x4 = d[x2], x8 = d[x4];
    const t = (d[sx] * 0x101) ^ (sx * 0x1010100);
    T0[x] = (t << 24) | (t >>> 8); T1[x] = (t << 16) | (t >>> 16); T2[x] = (t << 8) | (t >>> 24); T3[x] = t;
    if (!x) { x = xi = 1; } else { x = x2 ^ d[d[d[x8 ^ x2]]]; xi ^= d[d[xi]]; }
  }
  AESC = {SBOX, T0, T1, T2, T3, RCON: [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]};
  return AESC;
}
function aesKeySchedule(key) {
  const {SBOX, RCON} = aesConsts();
  const nk = key.length / 4; if (![4, 6, 8].includes(nk)) throw new Error('Bad AES key length.');
  const nr = nk + 6, ks = new Int32Array((nr + 1) * 4);
  for (let r = 0; r < ks.length; r++) {
    if (r < nk) ks[r] = (key[r * 4] << 24) | (key[r * 4 + 1] << 16) | (key[r * 4 + 2] << 8) | key[r * 4 + 3];
    else {
      let t = ks[r - 1];
      if (!(r % nk)) {
        t = (t << 8) | (t >>> 24);
        t = (SBOX[t >>> 24] << 24) | (SBOX[(t >>> 16) & 0xff] << 16) | (SBOX[(t >>> 8) & 0xff] << 8) | SBOX[t & 0xff];
        t ^= RCON[(r / nk) | 0] << 24;
      } else if (nk > 6 && r % nk === 4) {
        t = (SBOX[t >>> 24] << 24) | (SBOX[(t >>> 16) & 0xff] << 16) | (SBOX[(t >>> 8) & 0xff] << 8) | SBOX[t & 0xff];
      }
      ks[r] = ks[r - nk] ^ t;
    }
  }
  return {ks, nr};
}
function aesBlock(sched, s, out) { // s: Int32Array(4) in, out Int32Array(4)
  const {SBOX, T0, T1, T2, T3} = aesConsts(); const {ks, nr} = sched;
  let s0 = s[0] ^ ks[0], s1 = s[1] ^ ks[1], s2 = s[2] ^ ks[2], s3 = s[3] ^ ks[3], k = 4;
  for (let r = 1; r < nr; r++) {
    const t0 = T0[s0 >>> 24] ^ T1[(s1 >>> 16) & 255] ^ T2[(s2 >>> 8) & 255] ^ T3[s3 & 255] ^ ks[k++];
    const t1 = T0[s1 >>> 24] ^ T1[(s2 >>> 16) & 255] ^ T2[(s3 >>> 8) & 255] ^ T3[s0 & 255] ^ ks[k++];
    const t2 = T0[s2 >>> 24] ^ T1[(s3 >>> 16) & 255] ^ T2[(s0 >>> 8) & 255] ^ T3[s1 & 255] ^ ks[k++];
    const t3 = T0[s3 >>> 24] ^ T1[(s0 >>> 16) & 255] ^ T2[(s1 >>> 8) & 255] ^ T3[s2 & 255] ^ ks[k++];
    s0 = t0; s1 = t1; s2 = t2; s3 = t3;
  }
  out[0] = ((SBOX[s0 >>> 24] << 24) | (SBOX[(s1 >>> 16) & 255] << 16) | (SBOX[(s2 >>> 8) & 255] << 8) | SBOX[s3 & 255]) ^ ks[k++];
  out[1] = ((SBOX[s1 >>> 24] << 24) | (SBOX[(s2 >>> 16) & 255] << 16) | (SBOX[(s3 >>> 8) & 255] << 8) | SBOX[s0 & 255]) ^ ks[k++];
  out[2] = ((SBOX[s2 >>> 24] << 24) | (SBOX[(s3 >>> 16) & 255] << 16) | (SBOX[(s0 >>> 8) & 255] << 8) | SBOX[s1 & 255]) ^ ks[k++];
  out[3] = ((SBOX[s3 >>> 24] << 24) | (SBOX[(s0 >>> 16) & 255] << 16) | (SBOX[(s1 >>> 8) & 255] << 8) | SBOX[s2 & 255]) ^ ks[k++];
}
// CBC without padding (data length multiple of 16); iv null = ECB
function aesEncrypt(key, iv, data) {
  if (data.length % 16) throw new Error('AES data must be a multiple of 16 bytes.');
  const sched = aesKeySchedule(key), out = new Uint8Array(data.length);
  const st = new Int32Array(4), o = new Int32Array(4);
  let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
  if (iv) { p0 = (iv[0] << 24) | (iv[1] << 16) | (iv[2] << 8) | iv[3]; p1 = (iv[4] << 24) | (iv[5] << 16) | (iv[6] << 8) | iv[7]; p2 = (iv[8] << 24) | (iv[9] << 16) | (iv[10] << 8) | iv[11]; p3 = (iv[12] << 24) | (iv[13] << 16) | (iv[14] << 8) | iv[15]; }
  for (let off = 0; off < data.length; off += 16) {
    for (let j = 0; j < 4; j++) { const b = off + j * 4; st[j] = (data[b] << 24) | (data[b + 1] << 16) | (data[b + 2] << 8) | data[b + 3]; }
    if (iv) { st[0] ^= p0; st[1] ^= p1; st[2] ^= p2; st[3] ^= p3; }
    aesBlock(sched, st, o);
    p0 = o[0]; p1 = o[1]; p2 = o[2]; p3 = o[3];
    for (let j = 0; j < 4; j++) { const b = off + j * 4, v = o[j]; out[b] = v >>> 24; out[b + 1] = (v >>> 16) & 255; out[b + 2] = (v >>> 8) & 255; out[b + 3] = v & 255; }
  }
  return out;
}

// ================================================================ password algorithms
const PAD = Uint8Array.from([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
  0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
function padPw(pw) { // pw: Uint8Array (latin-1 bytes)
  const out = new Uint8Array(32); const n = Math.min(32, pw.length);
  out.set(pw.subarray(0, n)); out.set(PAD.subarray(0, 32 - n), n);
  return out;
}
function latin1Bytes(s) { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255; return out; }
function utf8Pw(s) { let t = String(s); try { t = t.normalize('NFKC'); } catch (e) { /* keep */ } const b = enc.encode(t); return b.length > 127 ? b.subarray(0, 127) : b; }

function hash2B(pw, salt, udata) {
  let K = sha256(concat(pw, salt, udata));
  for (let i = 0; i < 1000; ) {
    const unit = concat(pw, K, udata), K1 = new Uint8Array(unit.length * 64);
    for (let j = 0; j < 64; j++) K1.set(unit, j * unit.length);
    const E = aesEncrypt(K.subarray(0, 16), K.subarray(16, 32), K1);
    let sum = 0; for (let j = 0; j < 16; j++) sum += E[j];
    const m = sum % 3;
    K = m === 0 ? sha256(E) : m === 1 ? sha384(E) : sha512(E);
    i++;
    if (i >= 64 && E[E.length - 1] <= i - 32) break;
  }
  return K.subarray(0, 32);
}
function hashRev(R, pw, salt, udata) { return R >= 6 ? hash2B(pw, salt, udata) : sha256(concat(pw, salt, udata)); }

// R2-R4 helpers (ISO 32000-1 algorithms 2, 4/5, 7)
function fileKeyR4(E, pwBytes) {
  const n = E.R === 2 ? 5 : Math.max(5, Math.min(16, (E.Length || 40) >> 3));
  const P = E.P | 0;
  const parts = [padPw(pwBytes), E.O.subarray(0, 32), Uint8Array.from([P & 255, (P >>> 8) & 255, (P >>> 16) & 255, (P >>> 24) & 255]), E.ID0 || new Uint8Array(0)];
  if (E.R >= 4 && E.encryptMetadata === false) parts.push(Uint8Array.from([255, 255, 255, 255]));
  let h = md5(concat(...parts));
  if (E.R >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
  return h.subarray(0, n);
}
function checkUserR4(E, pwBytes) {
  const key = fileKeyR4(E, pwBytes);
  if (E.R === 2) return eq(rc4(key, PAD), E.U, 32);
  let x = rc4(key, md5(concat(PAD, E.ID0 || new Uint8Array(0))));
  for (let i = 1; i <= 19; i++) { const k = key.map((b) => b ^ i); x = rc4(k, x); }
  return eq(x, E.U, 16);
}
function checkOwnerR4(E, pwBytes) {
  const n = E.R === 2 ? 5 : Math.max(5, Math.min(16, (E.Length || 40) >> 3));
  let h = md5(padPw(pwBytes));
  if (E.R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
  const key = h.subarray(0, n);
  let x = E.O.subarray(0, 32);
  if (E.R === 2) x = rc4(key, x);
  else for (let i = 19; i >= 0; i--) { const k = key.map((b) => b ^ i); x = rc4(k, x); }
  return checkUserR4(E, x); // x is the padded user password
}
function checkPw(E, password) {
  password = password == null ? '' : String(password);
  if (E.R >= 5) {
    if (!E.U || E.U.length < 48 || !E.O || E.O.length < 48) return null;
    const pw = utf8Pw(password);
    if (eq(hashRev(E.R, pw, E.O.subarray(32, 40), E.U.subarray(0, 48)), E.O, 32)) return 'owner';
    if (eq(hashRev(E.R, pw, E.U.subarray(32, 40), new Uint8Array(0)), E.U, 32)) return 'user';
    return null;
  }
  if (!E.U || E.U.length < 16 || !E.O || E.O.length < 32) return null;
  const pw = latin1Bytes(password);
  if (checkOwnerR4(E, pw)) return 'owner';
  if (checkUserR4(E, pw)) return 'user';
  return null;
}

// ================================================================ minimal PDF object parser (for inspect)
const latin1 = (u8, a, b) => { let s = ''; for (let i = a; i < b; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(b, i + 0x8000))); return s; };
const WS = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const DELIM = (c) => WS(c) || c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
class Parser {
  constructor(s) { this.s = s; this.i = 0; }
  ws() { const s = this.s; for (;;) { while (this.i < s.length && WS(s.charCodeAt(this.i))) this.i++; if (s[this.i] === '%') { while (this.i < s.length && s[this.i] !== '\n' && s[this.i] !== '\r') this.i++; } else break; } }
  tok() { this.ws(); const a = this.i; while (this.i < this.s.length && !DELIM(this.s.charCodeAt(this.i))) this.i++; return this.s.slice(a, this.i); }
  obj(depth = 0) {
    if (depth > 32) throw new Error('nesting');
    this.ws(); const s = this.s, c = s[this.i];
    if (c === undefined) throw new Error('eof');
    if (c === '<' && s[this.i + 1] === '<') {
      this.i += 2; const d = {__d: true};
      for (let n = 0; n < 4096; n++) {
        this.ws(); if (s[this.i] === '>' && s[this.i + 1] === '>') { this.i += 2; return d; }
        const k = this.obj(depth + 1); if (!k || k.n === undefined) throw new Error('key');
        d[k.n] = this.obj(depth + 1);
      }
      throw new Error('dict');
    }
    if (c === '<') {
      const e = s.indexOf('>', this.i); if (e < 0) throw new Error('hex');
      let h = s.slice(this.i + 1, e).replace(/[^0-9a-fA-F]/g, ''); if (h.length % 2) h += '0';
      this.i = e + 1; const b = new Uint8Array(h.length / 2); for (let k = 0; k < b.length; k++) b[k] = parseInt(h.substr(k * 2, 2), 16);
      return {b};
    }
    if (c === '(') {
      this.i++; const out = []; let lvl = 1;
      while (this.i < s.length && out.length < 1e6) {
        const ch = s[this.i++];
        if (ch === '\\') {
          const e = s[this.i++];
          const map = {n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92};
          if (e in map) out.push(map[e]);
          else if (e >= '0' && e <= '7') { let o = e; for (let k = 0; k < 2 && s[this.i] >= '0' && s[this.i] <= '7'; k++) o += s[this.i++]; out.push(parseInt(o, 8) & 255); }
          else if (e === '\r') { if (s[this.i] === '\n') this.i++; }
          else if (e === '\n') { /* line continuation */ }
          else if (e !== undefined) out.push(e.charCodeAt(0));
        } else if (ch === '(') { lvl++; out.push(40); }
        else if (ch === ')') { if (--lvl === 0) break; out.push(41); }
        else out.push(ch.charCodeAt(0) & 255);
      }
      return {b: Uint8Array.from(out)};
    }
    if (c === '[') {
      this.i++; const a = [];
      for (let n = 0; n < 100000; n++) { this.ws(); if (s[this.i] === ']') { this.i++; return a; } a.push(this.obj(depth + 1)); }
      throw new Error('array');
    }
    if (c === '/') {
      this.i++; const a = this.i; while (this.i < s.length && !DELIM(s.charCodeAt(this.i))) this.i++;
      return {n: s.slice(a, this.i).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))};
    }
    const t = this.tok();
    if (t === '') { this.i++; return null; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) {
      if (/^\d+$/.test(t)) { // maybe a reference "n g R"
        const save = this.i; const g = this.tok();
        if (/^\d+$/.test(g)) { const r = this.tok(); if (r === 'R') return {r: [+t, +g]}; }
        this.i = save;
      }
      return +t;
    }
    if (t === 'true') return true; if (t === 'false') return false; if (t === 'null') return null;
    return {kw: t};
  }
}

const isName = (v, n) => v && typeof v === 'object' && v.n === n;
// windows-1252 decode keeps one UTF-16 unit per byte: fine for locating ASCII keywords (never for string values)
const dec1252 = new TextDecoder('windows-1252');
function lastIndex(bytes, re, from, to) { // last regex match position in bytes[from,to), scanned in chunks
  const CH = 4 << 20, OV = 256; let end = to;
  for (let guard = 0; end > from && guard < 10000; guard++) {
    const start = Math.max(from, end - CH);
    const s = dec1252.decode(bytes.subarray(start, end));
    re.lastIndex = 0; let m, last = -1;
    const g = new RegExp(re.source, 'g');
    for (let k = 0; (m = g.exec(s)) && k < 1e6; k++) { last = m.index; if (m[0].length === 0) g.lastIndex++; }
    if (last >= 0) return start + last;
    if (start === from) break;
    end = start + OV;
  }
  return -1;
}
function parseAt(bytes, pos, len = 1 << 16) {
  const p = new Parser(latin1(bytes, pos, Math.min(bytes.length, pos + len)));
  return p;
}
function findObject(bytes, num, gen) {
  const re = new RegExp('(?:^|[^0-9])' + num + '[\\x00\\t\\n\\f\\r ]+' + gen + '[\\x00\\t\\n\\f\\r ]+obj\\b');
  let pos = lastIndex(bytes, re, 0, bytes.length);
  if (pos < 0) return undefined;
  const p = parseAt(bytes, pos, 1 << 17);
  if (!/^\d/.test(p.s)) p.i = 1; // skip the leading non-digit matched by the regex
  p.tok(); p.tok(); if (p.tok() !== 'obj') return undefined;
  try { return p.obj(); } catch (e) { return undefined; }
}
function findTrailer(bytes) {
  const n = bytes.length;
  // 1) startxref
  const sx = lastIndex(bytes, /startxref/, Math.max(0, n - 4096), n);
  if (sx >= 0) {
    try {
      const p = parseAt(bytes, sx + 9, 64); const off = +p.tok();
      if (Number.isFinite(off) && off >= 0 && off < n) {
        const head = latin1(bytes, off, Math.min(n, off + 32));
        if (/^\s*xref/.test(head)) {
          const t = bytes.indexOf ? findForward(bytes, 'trailer', off, Math.min(n, off + (64 << 20))) : -1;
          if (t >= 0) { const q = parseAt(bytes, t + 7); const d = q.obj(); if (d && d.__d) return d; }
        } else if (/^\s*\d+\s+\d+\s+obj/.test(head)) {
          const q = parseAt(bytes, off); q.tok(); q.tok(); q.tok(); const d = q.obj();
          if (d && d.__d && isName(d.Type, 'XRef')) return d;
        }
      }
    } catch (e) { /* fall through */ }
  }
  // 2) backwards scan: last "trailer" keyword or last xref-stream dictionary
  const tpos = lastIndex(bytes, /trailer/, 0, n);
  const xpos = lastIndex(bytes, /\/Type\s*\/XRef\b/, 0, n);
  const tryTrailer = () => { if (tpos < 0) return null; try { const d = parseAt(bytes, tpos + 7).obj(); return d && d.__d ? d : null; } catch (e) { return null; } };
  const tryX = () => {
    if (xpos < 0) return null;
    const o = lastIndex(bytes, /\d+\s+\d+\s+obj/, Math.max(0, xpos - 8192), xpos);
    if (o < 0) return null;
    try { const q = parseAt(bytes, o); q.tok(); q.tok(); q.tok(); const d = q.obj(); return d && d.__d ? d : null; } catch (e) { return null; }
  };
  const order = tpos > xpos ? [tryTrailer, tryX] : [tryX, tryTrailer];
  for (const f of order) { const d = f(); if (d) return d; }
  return null;
}
function findForward(bytes, word, from, to) {
  const w = enc.encode(word);
  outer: for (let i = from; i <= to - w.length; i++) {
    for (let j = 0; j < w.length; j++) if (bytes[i + j] !== w[j]) continue outer;
    return i;
  }
  return -1;
}

const ALL = {printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true};
function decodePerms(P, R) {
  const b = (n) => !!(P & (1 << (n - 1)));
  if (R < 3) return {printing: b(3) ? 'highResolution' : false, modifying: b(4), copying: b(5), annotating: b(6), fillingForms: b(6), contentAccessibility: b(5), documentAssembly: b(4)};
  return {printing: b(3) ? (b(12) ? 'highResolution' : 'lowResolution') : false, modifying: b(4), copying: b(5), annotating: b(6),
    fillingForms: b(9), contentAccessibility: b(10), documentAssembly: b(11)};
}

function toU8(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  throw new Error('Expected the PDF file as bytes (Uint8Array or ArrayBuffer).');
}

function readEncrypt(bytes) {
  bytes = toU8(bytes);
  const headPos = findForward(bytes, '%PDF-', 0, Math.min(bytes.length, 1024));
  if (headPos < 0) throw new Error('This file is not a PDF (no %PDF header).');
  const tr = findTrailer(bytes);
  if (!tr) return {trailer: null};
  let E = tr.Encrypt;
  if (E && E.r) E = findObject(bytes, E.r[0], E.r[1]);
  let ID0 = null;
  if (Array.isArray(tr.ID) && tr.ID[0] && tr.ID[0].b) ID0 = tr.ID[0].b;
  return {trailer: tr, E: E && E.__d ? E : (tr.Encrypt ? 'unresolved' : null), ID0};
}

function inspect(bytes) {
  const res = {encrypted: false, filter: null, V: null, R: null, P: null, keyBits: null, method: null, encryptMetadata: true,
    needsUserPassword: false, emptyPasswordIs: null, permissions: Object.assign({}, ALL)};
  const {trailer, E: raw, ID0} = readEncrypt(bytes);
  if (!trailer) { res.note = 'The file trailer could not be found; the file may be damaged.'; return res; }
  if (!raw) return res;
  res.encrypted = true; res.needsUserPassword = true;
  if (raw === 'unresolved') { res.note = 'The encryption dictionary could not be read.'; return res; }
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const filter = raw.Filter && raw.Filter.n || null;
  res.filter = filter;
  const V = num(raw.V, 0), R = num(raw.R, 2), P = num(raw.P, -1) | 0;
  res.V = V; res.R = R; res.P = P;
  res.encryptMetadata = raw.EncryptMetadata !== false;
  res.permissions = decodePerms(P, R);
  if (filter !== 'Standard') { res.note = 'Not the standard password security handler (' + (filter || 'none') + ').'; return res; }
  // method
  let cfm = null;
  if (V >= 4) {
    const cf = raw.CF && raw.CF.__d ? raw.CF : null;
    const stmf = raw.StmF && raw.StmF.n || 'Identity';
    const f = cf && cf[stmf] && cf[stmf].__d ? cf[stmf] : null;
    cfm = f && f.CFM && f.CFM.n || (stmf === 'Identity' ? 'None' : null);
    if (cfm === 'AESV3') { res.method = 'AES-256'; res.keyBits = 256; }
    else if (cfm === 'AESV2') { res.method = 'AES-128'; res.keyBits = 128; }
    else if (cfm === 'V2') { const len = num(f && f.Length, num(raw.Length, 128)); res.keyBits = len <= 16 ? len * 8 : len; res.method = res.keyBits <= 40 ? 'RC4-40' : 'RC4-128'; }
  } else if (V === 1 || V === 2 || V === 3) {
    res.keyBits = V === 1 ? 40 : num(raw.Length, 40); res.method = res.keyBits <= 40 ? 'RC4-40' : 'RC4-128';
  }
  const E = {R, P, Length: R === 2 ? 40 : (res.keyBits && res.keyBits <= 128 ? res.keyBits : num(raw.Length, 128)),
    O: raw.O && raw.O.b, U: raw.U && raw.U.b, ID0, encryptMetadata: res.encryptMetadata};
  try {
    const who = checkPw(E, '');
    if (who) { res.needsUserPassword = false; res.emptyPasswordIs = who; }
  } catch (e) { res.note = 'The password check failed: ' + (e && e.message || e); }
  return res;
}

function checkPassword(bytes, password) {
  const {E: raw, ID0} = readEncrypt(bytes);
  if (!raw || raw === 'unresolved' || !(raw.Filter && raw.Filter.n === 'Standard')) return null;
  const R = typeof raw.R === 'number' ? raw.R : 2, V = typeof raw.V === 'number' ? raw.V : 0;
  let len = typeof raw.Length === 'number' ? raw.Length : 40;
  if (V >= 4 && raw.CF && raw.StmF && raw.CF[raw.StmF.n] && raw.CF[raw.StmF.n].CFM && raw.CF[raw.StmF.n].CFM.n === 'AESV2') len = 128;
  return checkPw({R, P: (typeof raw.P === 'number' ? raw.P : -1) | 0, Length: V === 1 ? 40 : len, O: raw.O && raw.O.b, U: raw.U && raw.U.b, ID0,
    encryptMetadata: raw.EncryptMetadata !== false}, password);
}

// ================================================================ protect
const PERM_KEYS = ['printing', 'modifying', 'copying', 'annotating', 'fillingForms', 'contentAccessibility', 'documentAssembly'];
function normPerms(p) {
  if (p == null) p = {};
  if (typeof p !== 'object') throw new Error('Permissions must be an object such as {printing: "lowResolution", copying: false}.');
  for (const k of Object.keys(p)) if (!PERM_KEYS.includes(k)) throw new Error('Unknown permission "' + k + '". Use: ' + PERM_KEYS.join(', ') + '.');
  const out = {};
  const pr = p.printing === undefined ? 'highResolution' : p.printing;
  if (pr === true || pr === 'highResolution') out.printing = 'highResolution';
  else if (pr === 'lowResolution') out.printing = 'lowResolution';
  else if (pr === false || pr === null) out.printing = false;
  else throw new Error('Permission "printing" must be "highResolution", "lowResolution" or false.');
  for (const k of PERM_KEYS.slice(1)) {
    const v = p[k] === undefined ? true : p[k];
    if (typeof v !== 'boolean') throw new Error('Permission "' + k + '" must be true or false.');
    out[k] = v;
  }
  return out;
}
function randomPassword() { const b = randomBytes(18); let s = ''; for (const x of b) s += 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[x % 57]; return s; }
function waBytes(wa) { // CryptoJS WordArray -> Uint8Array
  const n = wa.sigBytes, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (wa.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 255;
  return out;
}

let writerPatched = false;
function patchWriter() {
  if (writerPatched) return;
  const {PDFWriter, PDFStream, PDFDict, PDFArray, PDFString, PDFHexString, PDFName, PDFObjectStream} = L();
  const orig = PDFWriter.prototype.encrypt;
  if (typeof orig !== 'function') throw new Error('This pdf-lib build cannot encrypt documents.');
  PDFWriter.prototype.encrypt = function (ref, object, security) {
    const pe = security && security.__pe;
    if (!pe) return orig.call(this, ref, object, security);
    if (ref === this.context.trailerInfo.Encrypt) return undefined;
    const undo = pe.undo;
    if (object instanceof PDFStream && !(PDFObjectStream && object instanceof PDFObjectStream)) {
      const before = object.getContents();
      undo.push(() => object.updateContents(before));
    }
    orig.call(this, ref, object, security);
    // strings
    const root = object instanceof PDFStream ? object.dict : object;
    if (!(root instanceof PDFDict || root instanceof PDFArray)) return undefined;
    const isSig = root instanceof PDFDict && root.get(PDFName.of('Type')) === PDFName.of('Sig');
    const seen = new Set();
    const encStr = (s) => {
      const fn = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
      return PDFHexString.fromBytes(fn(s.asBytes()));
    };
    const walk = (c, depth) => {
      if (depth > 64 || seen.has(c)) return; seen.add(c);
      if (c instanceof PDFDict) {
        for (const [k, v] of c.entries()) {
          if (v instanceof PDFString || v instanceof PDFHexString) {
            if (isSig && c === root && k === PDFName.of('Contents')) continue;
            c.set(k, encStr(v)); undo.push(() => c.set(k, v));
          } else if (v instanceof PDFDict || v instanceof PDFArray) walk(v, depth + 1);
        }
      } else if (c instanceof PDFArray) {
        for (let i = 0; i < c.size(); i++) {
          const v = c.get(i);
          if (v instanceof PDFString || v instanceof PDFHexString) { c.set(i, encStr(v)); undo.push(() => c.set(i, v)); }
          else if (v instanceof PDFDict || v instanceof PDFArray) walk(v, depth + 1);
        }
      }
    };
    walk(root, 0);
    return undefined;
  };
  writerPatched = true;
}

function wrapSave(doc) {
  if (doc.__peCryptoSaveWrapped) return;
  const inner = doc.save;
  doc.save = async function (opts) {
    const sec = this.context && this.context.security;
    try { return await inner.call(this, opts); }
    finally {
      if (sec && sec.__pe) { const u = sec.__pe.undo; for (let i = u.length - 1; i >= 0; i--) { try { u[i](); } catch (e) { /* ignore */ } } u.length = 0; }
    }
  };
  Object.defineProperty(doc, '__peCryptoSaveWrapped', {value: true});
}

function unprotect(doc) {
  if (!doc || !doc.context) throw new Error('unprotect() needs a loaded PDF document.');
  const ctx = doc.context;
  const old = ctx.trailerInfo.Encrypt;
  if (old instanceof L().PDFRef) { try { ctx.delete(old); } catch (e) { /* ignore */ } }
  delete ctx.trailerInfo.Encrypt;
  ctx.security = undefined;
}

function protect(doc, opts) {
  const {PDFDocument, PDFName, PDFDict, PDFHexString, PDFNumber, PDFRef} = L();
  if (!doc || !(doc instanceof PDFDocument) || !doc.context) throw new Error('protect() needs a loaded PDF document.');
  opts = opts || {};
  if (typeof opts !== 'object') throw new Error('protect() options must be an object.');
  const alg = opts.algorithm == null ? 'AES-256' : opts.algorithm;
  if (alg !== 'AES-256' && alg !== 'AES-128') throw new Error('Unknown encryption algorithm "' + alg + '". Use "AES-256" or "AES-128".');
  if (opts.userPassword != null && typeof opts.userPassword !== 'string') throw new Error('The open password must be text.');
  if (opts.ownerPassword != null && typeof opts.ownerPassword !== 'string') throw new Error('The permissions password must be text.');
  const user = opts.userPassword || '';
  const owner = opts.ownerPassword ? opts.ownerPassword : randomPassword();
  const perms = normPerms(opts.permissions);
  if (alg === 'AES-128') {
    for (const [label, pw] of [['open', user], ['permissions', owner]]) {
      if (/[^\x00-\xff]/.test(pw)) throw new Error('The ' + label + ' password can only use Latin letters, digits and symbols with AES-128. Use AES-256 for other characters.');
      if (pw.length > 32) throw new Error('The ' + label + ' password is too long for AES-128 (at most 32 characters).');
    }
  } else {
    for (const [label, pw] of [['open', user], ['permissions', owner]]) {
      let t = pw; try { t = t.normalize('NFKC'); } catch (e) { /* keep */ }
      if (enc.encode(t).length > 127) throw new Error('The ' + label + ' password is too long (at most 127 bytes in UTF-8).');
    }
  }
  if (user && owner === user) { /* allowed: same password gives full access */ }

  patchWriter();
  const ctx = doc.context;
  // drop a previous encryption dictionary (e.g. protect() called twice)
  const old = ctx.trailerInfo.Encrypt;
  if (old instanceof PDFRef) { try { ctx.delete(old); } catch (e) { /* ignore */ } }
  delete ctx.trailerInfo.Encrypt;
  ctx.security = undefined;

  const hdr = ctx.header, saveMajor = hdr.major, saveMinor = hdr.minor;
  try {
    hdr.major = '1'; hdr.minor = alg === 'AES-256' ? '7ext3' : '6';
    // AES-256: the fork's own U/O are replaced below, so it only gets placeholder passwords
    doc.encrypt(alg === 'AES-256' ? {userPassword: 'u', ownerPassword: 'o', permissions: perms} : {userPassword: user, ownerPassword: owner, permissions: perms});
  } catch (e) {
    throw new Error('Could not set up encryption: ' + (e && e.message || e));
  } finally { hdr.major = saveMajor; hdr.minor = saveMinor; }
  const sec = ctx.security;
  if (!sec || !sec.encryption) throw new Error('Could not set up encryption.');
  const Edict = ctx.lookup(ctx.trailerInfo.Encrypt, PDFDict);
  const catalog = doc.catalog;
  if (alg === 'AES-256') {
    const K = waBytes(sec.encryptionKey);
    if (K.length !== 32) throw new Error('Could not set up encryption (bad key).');
    const up = utf8Pw(user), op = utf8Pw(owner);
    const uvs = randomBytes(8), uks = randomBytes(8), ovs = randomBytes(8), oks = randomBytes(8);
    const U = concat(hash2B(up, uvs, new Uint8Array(0)), uvs, uks);
    const UE = aesEncrypt(hash2B(up, uks, new Uint8Array(0)), new Uint8Array(16), K);
    const O = concat(hash2B(op, ovs, U), ovs, oks);
    const OE = aesEncrypt(hash2B(op, oks, U), new Uint8Array(16), K);
    Edict.set(PDFName.of('R'), PDFNumber.of(6));
    Edict.set(PDFName.of('U'), PDFHexString.fromBytes(U));
    Edict.set(PDFName.of('UE'), PDFHexString.fromBytes(UE));
    Edict.set(PDFName.of('O'), PDFHexString.fromBytes(O));
    Edict.set(PDFName.of('OE'), PDFHexString.fromBytes(OE));
    sec.encryption.R = 6;
    // Adobe extension level 8 = AES-256 R6 on a PDF 1.7 header
    let ext = catalog.lookup(PDFName.of('Extensions'));
    if (!(ext instanceof PDFDict)) { ext = ctx.obj({}); catalog.set(PDFName.of('Extensions'), ext); }
    let adbe = ext.lookup(PDFName.of('ADBE'));
    const curLevel = adbe instanceof PDFDict ? adbe.lookup(PDFName.of('ExtensionLevel')) : null;
    if (!(adbe instanceof PDFDict) || !(curLevel instanceof PDFNumber) || curLevel.asNumber() < 8) {
      ext.set(PDFName.of('ADBE'), ctx.obj({BaseVersion: PDFName.of('1.7'), ExtensionLevel: 8}));
    }
  }
  // the fork always writes a 1.7 header; a lower catalog /Version is harmless, a missing one fine
  Object.defineProperty(sec, '__pe', {value: {undo: [], algorithm: alg}, configurable: true});
  wrapSave(doc);
  return {algorithm: alg, R: alg === 'AES-256' ? 6 : 4, V: alg === 'AES-256' ? 5 : 4, ownerPassword: opts.ownerPassword ? undefined : owner, permissions: perms};
}

PE.crypto = {inspect, checkPassword, protect, unprotect,
  _prim: {md5, sha256, sha384, sha512, rc4, aesEncrypt, hash2B, decodePerms}};
})();
