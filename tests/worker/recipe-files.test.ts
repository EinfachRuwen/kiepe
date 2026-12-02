import { describe, expect, it } from 'vitest';
import { deflateRawSync, gzipSync, crc32 } from 'node:zlib';
import { importFiles } from '../../shared/recipe/files';

const CRUMB = { name: 'Spaghetti Napoli', uuid: 'ABC-1', folderIDs: [], images: [], tags: [], steps: [{ order: 0, isSection: false, step: 'Kochen.' }], ingredients: [{ order: 0, quantity: { quantityType: 'GRAMS', amount: 500 }, ingredient: { name: 'Spaghetti' } }] };

function makeZip(files: Array<[string, Buffer]>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const comp = deflateRawSync(data);
    const nameB = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameB.length, 26);
    locals.push(lh, nameB, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, nameB);
    offset += 30 + nameB.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const asFile = (name: string, b: Buffer) => Object.assign(new Blob([new Uint8Array(b)]), { name });

describe('Dateien und Archive', () => {
  it('liest ZIP mit .crumb-Dateien und gezippte Paprika-Sammlungen', async () => {
    const paprika = makeZip([['Brot.paprikarecipe', gzipSync(Buffer.from(JSON.stringify({ name: 'Brot', ingredients: '500 g Mehl', directions: 'Backen.', uid: 'p' })))]]);
    const zip = makeZip([['Spaghetti Napoli-1.crumb', Buffer.from(JSON.stringify(CRUMB))], ['__MACOSX/._x', Buffer.from('x')], ['Sammlung.paprikarecipes', paprika], ['notiz.md', Buffer.from('# Tee\n\n## Zutaten\n- 1 Beutel Tee\n\n## Zubereitung\n1. Aufgießen.')]]);
    const res = await importFiles([asFile('export.zip', zip)]);
    expect(res.recipes.map((r) => r.title)).toEqual(['Spaghetti Napoli', 'Brot', 'Tee']);
  });
  it('liest einzelne JSON-LD- und Textdateien', async () => {
    const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', name: 'Tee', recipeIngredient: ['1 Beutel Tee'], recipeInstructions: 'Aufgießen.' });
    const res = await importFiles([asFile('tee.json', Buffer.from(ld)), asFile('leer.txt', Buffer.from('nichts'))]);
    expect(res.recipes.map((r) => r.title)).toEqual(['Tee']);
    expect(res.skipped).toEqual(['leer.txt']);
  });
});
