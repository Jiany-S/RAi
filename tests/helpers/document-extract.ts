import { createHash } from 'node:crypto';

const padding = Buffer.from(
  '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
  'hex',
);
const md5 = (value: Uint8Array) => createHash('md5').update(value).digest();
function rc4(key: Uint8Array, input: Uint8Array): Buffer {
  const state = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + state[i]! + key[i % key.length]!) % 256;
    [state[i], state[j]] = [state[j]!, state[i]!];
  }
  let i = 0;
  j = 0;
  return Buffer.from(
    input.map((value) => {
      i = (i + 1) % 256;
      j = (j + state[i]!) % 256;
      [state[i], state[j]] = [state[j]!, state[i]!];
      return value ^ state[(state[i]! + state[j]!) % 256]!;
    }),
  );
}
/** A minimal PDF producer, not an extraction/parser implementation. */
export function pdfFixture(
  pages: string[],
  options: { password?: string; script?: boolean; fontSize?: number } = {},
): Uint8Array {
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  let fileKey: Buffer | undefined;
  let encrypt = '';
  const encryptNumber = 4 + pages.length * 2;
  if (options.password !== undefined) {
    const userPad = Buffer.concat([
      Buffer.from(options.password),
      padding,
    ]).subarray(0, 32);
    const ownerKey = md5(
      Buffer.concat([Buffer.from('fixture-owner'), padding]).subarray(0, 32),
    ).subarray(0, 5);
    const owner = rc4(ownerKey, userPad);
    const permissions = Buffer.alloc(4);
    permissions.writeInt32LE(-4);
    fileKey = md5(Buffer.concat([userPad, owner, permissions, id])).subarray(
      0,
      5,
    );
    const user = rc4(fileKey, padding);
    encrypt = `<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${owner.toString('hex')}> /U <${user.toString('hex')}> /P -4 >>`;
  }
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${options.script ? '/OpenAction << /S /JavaScript /JS (while\(true\){};) >>' : ''} >>`,
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ].map((value) => Buffer.from(value));
  pages.forEach((text, index) => {
    const page = 4 + index * 2;
    const content = page + 1;
    objects.push(
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
    let stream: Buffer = Buffer.from(
      text
        ? `BT /F1 ${options.fontSize ?? 12} Tf 20 700 Td (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`
        : '',
    );
    if (fileKey) {
      const suffix = Buffer.from([
        content & 255,
        (content >> 8) & 255,
        (content >> 16) & 255,
        0,
        0,
      ]);
      const objectKey = md5(Buffer.concat([fileKey, suffix])).subarray(0, 10);
      stream = rc4(objectKey, stream);
    }
    objects.push(
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),
        stream,
        Buffer.from('\nendstream'),
      ]),
    );
  });
  if (encrypt) objects.push(Buffer.from(encrypt));
  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(chunks.reduce((sum, value) => sum + value.length, 0));
    chunks.push(
      Buffer.concat([
        Buffer.from(`${index + 1} 0 obj\n`),
        object,
        Buffer.from('\nendobj\n'),
      ]),
    );
  });
  const xref = chunks.reduce((sum, value) => sum + value.length, 0);
  chunks.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join(
          '',
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encrypt ? `/Encrypt ${encryptNumber} 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]` : ''} >>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  return Uint8Array.from(Buffer.concat(chunks));
}
