/**
 * Demux a media file using Mediabunny.
 *
 * Mediabunny (MPL-2.0) handles MP4, MOV, WebM, MKV, MP3, WAV, Ogg, FLAC.
 * This spike version works with ArrayBuffer input; the full version (P2)
 * will work with File System Access handles and streaming.
 *
 * NOTE: Mediabunny is not yet wired in the spike. This module defines the
 * interface and provides a stub that extracts info from the file header.
 * P1-02 uses WebCodecs directly with the full file data; Mediabunny demux
 * is integrated when the real pipeline is built in P2.
 */

/** Information about a track in the container. */
export interface TrackInfo {
  id: number;
  type: "video" | "audio" | "subtitle" | "other";
  codec: string;
  /** Duration in microseconds. */
  durationUs: number;
  /** Video: width in pixels. */
  width?: number;
  /** Video: height in pixels. */
  height?: number;
  /** Video: frame rate as num/den. */
  fpsNum?: number;
  fpsDen?: number;
  /** Audio: sample rate in Hz. */
  sampleRate?: number;
  /** Audio: number of channels. */
  channels?: number;
}

/** Result of demuxing a file. */
export interface DemuxResult {
  /** Container format detected. */
  format: string;
  /** Duration of the file in microseconds. */
  durationUs: number;
  /** Tracks found. */
  tracks: TrackInfo[];
}

/**
 * Demux a media file from an ArrayBuffer.
 *
 * In the P1 spike this is a stub that returns minimal track info
 * extracted from WebCodecs' own configuration. The real Mediabunny
 * integration comes in P2.
 */
export async function demuxFile(_data: ArrayBuffer): Promise<DemuxResult> {
  // Stub — in P2 this uses Mediabunny to parse the container and
  // return packets. For the spike, the decode worker gets the full
  // file and uses WebCodecs' built-in demuxing via mp4box or similar.
  return {
    format: "mp4 (stub — Mediabunny in P2)",
    durationUs: 0,
    tracks: [],
  };
}
