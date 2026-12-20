/**
 * Binary-searches lossy image quality [minQ..maxQ] to find the highest-quality
 * Blob that stays at or under `targetBytes`. Falls back cleanly to the smallest
 * candidate at `minQ` if the image cannot shrink below `targetBytes` at that resolution.
 */
export async function findBlobUnderTargetBytes(
  targetBytes: number,
  encodeAtQuality: (quality: number) => Promise<Blob>,
  minQ = 0.06,
  maxQ = 0.95
): Promise<Blob> {
  const highBlob = await encodeAtQuality(maxQ);
  if (highBlob.size <= targetBytes) return highBlob;

  const lowBlob = await encodeAtQuality(minQ);
  if (lowBlob.size > targetBytes) return lowBlob;

  let lo = minQ;
  let hi = maxQ;
  let best = lowBlob;

  for (let iter = 0; iter < 6; iter++) {
    const mid = Number(((lo + hi) / 2).toFixed(3));
    if (mid <= lo || mid >= hi) break;
    const candidate = await encodeAtQuality(mid);
    if (candidate.size <= targetBytes) {
      best = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return best;
}
