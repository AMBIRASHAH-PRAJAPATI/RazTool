export interface VideoOut {
  itag: string;
  quality: string;
  filesize: number | undefined;
  mimeType: string;
  ext: string;
  url: string;
  type: string;
}

export class YoutubeHelper {
  static dedupeFormats(formats: VideoOut[]) {
    const map = new Map<string, VideoOut>();
    formats.forEach((f) => {
      const key = `${f.quality}|${f.ext}|${f.type}`;
      if (!map.has(key)) {
        map.set(key, f);
      }
    });
    return Array.from(map.values());
  }
}
