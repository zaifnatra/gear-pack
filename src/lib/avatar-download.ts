const GOOGLE_AVATAR_HOSTS = ["googleusercontent.com", "google.com"];
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function isGoogleHostedAvatar(
  value: string | null | undefined,
): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      GOOGLE_AVATAR_HOSTS.some(
        (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
      )
    );
  } catch {
    return false;
  }
}

/** Bound OAuth image downloads and never follow redirects outside trusted hosts. */
export async function downloadGoogleAvatar(value: string): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(5_000);
  let url = value;
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (!isGoogleHostedAvatar(url)) throw new Error("Untrusted avatar URL");
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        accept: "image/avif,image/webp,image/png,image/jpeg,image/gif",
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) throw new Error("Avatar redirect missing location");
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Avatar download failed: ${response.status}`);
    }
    const length = Number(response.headers.get("content-length"));
    if (length > MAX_AVATAR_BYTES) {
      await response.body?.cancel();
      throw new Error("Avatar exceeds 5 MB");
    }
    if (!response.body) throw new Error("Avatar response is empty");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        total += chunk.length;
        if (total > MAX_AVATAR_BYTES) throw new Error("Avatar exceeds 5 MB");
        chunks.push(chunk);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }
  throw new Error("Too many avatar redirects");
}
