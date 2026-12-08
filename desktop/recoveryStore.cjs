const fs = require('node:fs/promises');
const path = require('node:path');

// Metadata and archive must become visible in the same filesystem commit.
const MAGIC = Buffer.from('GTXR0001');
const HEADER_SIZE = MAGIC.length + 4;

function createRecoveryStore(dir) {
  const snapshot = path.join(dir, 'active-recovery.bin');
  const legacyGraph = path.join(dir, 'active-recovery.graph');
  const legacyMeta = path.join(dir, 'active-recovery.json');
  const temporary = path.join(dir, '.active-recovery.tmp');
  let tail = Promise.resolve();
  const enqueue = operation => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  async function write(meta, graph) {
    const metadata = Buffer.from(JSON.stringify(meta), 'utf8');
    const header = Buffer.alloc(HEADER_SIZE);
    MAGIC.copy(header);
    header.writeUInt32BE(metadata.length, MAGIC.length);
    await fs.mkdir(dir, { recursive: true });
    try {
      const file = await fs.open(temporary, 'w');
      try {
        await file.writeFile(header);
        await file.writeFile(metadata);
        await file.writeFile(graph);
        await file.sync();
      } finally {
        await file.close();
      }
      await fs.rename(temporary, snapshot);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  async function read() {
    let bytes;
    try {
      bytes = await fs.readFile(snapshot);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // Old installations wrote two files. Read them for migration only.
      try {
        const [graph, metadata] = await Promise.all([
          fs.readFile(legacyGraph),
          fs.readFile(legacyMeta, 'utf8')
        ]);
        return { graph, meta: JSON.parse(metadata) };
      } catch (legacyError) {
        if (legacyError.code === 'ENOENT') return null;
        throw legacyError;
      }
    }
    if (bytes.length < HEADER_SIZE || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error('Invalid recovery snapshot header.');
    }
    const graphOffset = HEADER_SIZE + bytes.readUInt32BE(MAGIC.length);
    if (graphOffset >= bytes.length) throw new Error('Incomplete recovery snapshot.');
    const meta = JSON.parse(bytes.toString('utf8', HEADER_SIZE, graphOffset));
    return { meta, graph: bytes.subarray(graphOffset) };
  }

  async function clear() {
    // Remove legacy files first so a crash cannot resurrect them after the
    // authoritative snapshot is removed.
    await Promise.all([
      fs.rm(legacyGraph, { force: true }), fs.rm(legacyMeta, { force: true }), fs.rm(temporary, { force: true })
    ]);
    await fs.rm(snapshot, { force: true });
  }

  return {
    write: (meta, graph) => enqueue(() => write(meta, graph)),
    read: () => enqueue(read),
    clear: () => enqueue(clear)
  };
}

module.exports = { createRecoveryStore };
