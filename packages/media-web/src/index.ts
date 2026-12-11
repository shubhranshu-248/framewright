/**
 * @framewright/media-web
 *
 * WebCodecs decode, Mediabunny demux/mux and proxy pipeline.
 * This is the spike version (P1-02); it proves the decode path works.
 */

export { type DecodedFrame, type DecodeResult, type DecodeStats } from "./types.js";
export { createDecodeWorker } from "./decode-worker-host.js";
export { demuxFile, type DemuxResult, type TrackInfo } from "./demux.js";
