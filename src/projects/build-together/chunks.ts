/**
 * The world's chunks: columns of the world 32 studs square, the size of the toy system's big baseplate. The world is
 * stored, loaded and drawn by chunk, its bricks by the chunk of their corner stud and its ground's paint by the chunk
 * of each cell.
 */

export const CHUNK_STUDS = 32;

/** A chunk's name, `"cx,cz"`: on the wire, in the database and as a map key. */
export type ChunkKey = string;

export function chunkKey(cx: number, cz: number): ChunkKey {
  return `${cx},${cz}`;
}

/** The chunk holding a stud cell: for a brick, the one holding its corner stud. */
export function chunkOf(cell: { x: number; z: number }): ChunkKey {
  return chunkKey(Math.floor(cell.x / CHUNK_STUDS), Math.floor(cell.z / CHUNK_STUDS));
}

/** Every chunk within `radius` studs of `point` along each axis. */
export function chunksAround(point: { x: number; z: number }, radius: number): ChunkKey[] {
  const keys: ChunkKey[] = [];
  const cx0 = Math.floor((point.x - radius) / CHUNK_STUDS);
  const cx1 = Math.floor((point.x + radius) / CHUNK_STUDS);
  const cz0 = Math.floor((point.z - radius) / CHUNK_STUDS);
  const cz1 = Math.floor((point.z + radius) / CHUNK_STUDS);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) keys.push(chunkKey(cx, cz));
  return keys;
}
