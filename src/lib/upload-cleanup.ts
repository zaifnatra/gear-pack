const memory = new Map<string, string[]>();
const memoryOnly = new Set<string>();
const filename =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$/i;
function validPath(ownerId: string, path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.startsWith(`${ownerId}/`) &&
    filename.test(path.slice(ownerId.length + 1))
  );
}
function read(ownerId: string): string[] {
  if (memoryOnly.has(ownerId)) return memory.get(ownerId) || [];
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(`gearpack-upload-cleanup:${ownerId}`) || "[]",
    );
    return Array.isArray(value)
      ? value.filter((path) => validPath(ownerId, path)).slice(-500)
      : [];
  } catch {
    return memory.get(ownerId) || [];
  }
}
function write(ownerId: string, paths: string[]) {
  memory.set(ownerId, paths);
  try {
    if (paths.length)
      localStorage.setItem(
        `gearpack-upload-cleanup:${ownerId}`,
        JSON.stringify(paths),
      );
    else localStorage.removeItem(`gearpack-upload-cleanup:${ownerId}`);
    memoryOnly.delete(ownerId);
  } catch {
    memoryOnly.add(
      ownerId,
    ); /* Keep the newest retry queue when writes fail but reads still work. */
  }
}

/** Retry only queued draft paths; the server authenticates ownership and checks saved references. */
export async function discardQueuedUploads(
  ownerId: string,
  paths: string[],
  discard: (paths: string[]) => Promise<{ success: boolean }>,
) {
  write(
    ownerId,
    [
      ...new Set([
        ...read(ownerId),
        ...paths.filter((path) => validPath(ownerId, path)),
      ]),
    ].slice(-500),
  );
  const pending = read(ownerId);
  for (let index = 0; index < pending.length; index += 20) {
    const batch = pending.slice(index, index + 20);
    try {
      if (!(await discard(batch)).success) return false;
      const completed = new Set(batch);
      write(
        ownerId,
        read(ownerId).filter((path) => !completed.has(path)),
      );
    } catch {
      return false;
    }
  }
  return true;
}
