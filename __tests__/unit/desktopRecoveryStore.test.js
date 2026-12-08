const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createRecoveryStore } = require('../../desktop/recoveryStore.cjs');

describe('desktop recovery store', () => {
  let dir;
  let store;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-recovery-'));
    store = createRecoveryStore(dir);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('commits archive and matching metadata together; failed replacement preserves prior commit', async () => {
    const old = { meta: { revision: 1 }, graph: Buffer.from('old archive') };
    await store.write(old.meta, old.graph);
    const rename = jest.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('interrupted replacement'));
    await expect(store.write({ revision: 2 }, Buffer.from('new archive'))).rejects.toThrow('interrupted replacement');
    rename.mockRestore();
    expect(await store.read()).toEqual(old);
    expect(await fs.readdir(dir)).toEqual(['active-recovery.bin']);
    const latest = { meta: { revision: 2 }, graph: Buffer.from('new archive') };
    await store.write(latest.meta, latest.graph);
    expect(await store.read()).toEqual(latest);
    await store.clear();
    expect(await store.read()).toBeNull();
  });

  test('serializes overlapping writes, reads and clear requests at the native boundary', async () => {
    const first = store.write({ revision: 1 }, Buffer.from('one'));
    const second = store.write({ revision: 2 }, Buffer.from('two'));
    const read = store.read();
    const clear = store.clear();
    await Promise.all([first, second]);
    expect(await read).toEqual({ meta: { revision: 2 }, graph: Buffer.from('two') });
    await clear;
    expect(await store.read()).toBeNull();
  });

  test('abrupt process termination before replacement preserves the previous committed pair', async () => {
    const original = { meta: { revision: 1 }, graph: Buffer.from('committed') };
    await store.write(original.meta, original.graph);
    const childScript = [
      "const fs = require('node:fs/promises');",
      "const { createRecoveryStore } = require(process.argv[2]);",
      "fs.rename = async () => { process.send('before-rename'); await new Promise(() => {}); };",
      "createRecoveryStore(process.argv[1]).write({ revision: 2 }, Buffer.from('interrupted'));",
      "setInterval(() => {}, 1000);"
    ].join('\n');
    const child = spawn(process.execPath, [
      '-e', childScript, dir, require.resolve('../../desktop/recoveryStore.cjs')
    ], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const exited = once(child, 'exit');
    try {
      const [message] = await Promise.race([
        once(child, 'message'),
        exited.then(() => { throw new Error('Child exited before the atomic replacement'); })
      ]);
      expect(message).toBe('before-rename');
    } finally {
      child.kill('SIGKILL');
      await exited;
    }
    expect(await store.read()).toEqual(original);
    await store.write({ revision: 3 }, Buffer.from('replacement'));
    expect(await store.read()).toEqual({ meta: { revision: 3 }, graph: Buffer.from('replacement') });
    expect(await fs.readdir(dir)).toEqual(['active-recovery.bin']);
  }, 15_000);

  test('reads legacy pair, prefers migrated atomic snapshot, and clears both', async () => {
    await fs.writeFile(path.join(dir, 'active-recovery.graph'), 'legacy');
    await fs.writeFile(path.join(dir, 'active-recovery.json'), JSON.stringify({ revision: 3 }));
    expect(await store.read()).toEqual({ meta: { revision: 3 }, graph: Buffer.from('legacy') });
    await store.write({ revision: 4 }, Buffer.from('current'));
    expect(await store.read()).toEqual({ meta: { revision: 4 }, graph: Buffer.from('current') });
    await store.clear();
    expect(await store.read()).toBeNull();
    expect(await fs.readdir(dir)).toEqual([]);
  });

  test('rejects a corrupt committed envelope', async () => {
    await fs.writeFile(path.join(dir, 'active-recovery.bin'), 'truncated');
    await expect(store.read()).rejects.toThrow('Invalid recovery snapshot header');
  });
});
