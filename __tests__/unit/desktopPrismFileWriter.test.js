const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { commitPrismFileAtomic } = require('../../desktop/prismFileWriter.cjs');

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

describe('Desktop Prism atomic file transport', () => {
  let directory;
  let file;
  const original = Buffer.from('retained source project');
  const candidate = Buffer.from('validated candidate project');

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-prism-save-'));
    file = path.join(directory, 'study.prism');
    await fs.writeFile(file, original);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir())
      || !path.basename(directory).startsWith('graphitix-prism-save-')) {
      throw new Error('Refusing cleanup outside the generated Prism test directory');
    }
    for (const name of await fs.readdir(directory)) await fs.unlink(path.join(directory, name));
    await fs.rmdir(directory);
  });

  test.each(['prism', 'pzfx'])('legacy original update is rejected for %s without touching the file', async extension => {
    const target = path.join(directory, 'study.' + extension);
    if (target !== file) await fs.rename(file, target);
    const external = Buffer.from('external edit');
    await fs.writeFile(target, external);
    const rename = jest.spyOn(fs, 'rename');
    const write = jest.spyOn(fs, 'writeFile');
    const results = await Promise.allSettled([
      commitPrismFileAtomic(target, hash(original), candidate, hash(candidate)),
      commitPrismFileAtomic(target, hash(external), candidate, hash(candidate))
    ]);
    for (const result of results) expect(result).toMatchObject({
      status: 'rejected', reason: { code: 'PRISM_ATOMIC_REPLACE_UNAVAILABLE' }
    });
    expect(rename).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(await fs.readFile(target)).toEqual(external);
    expect(await fs.readdir(directory)).toEqual(['study.' + extension]);
  });
});
