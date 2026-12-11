/**
 * Encoder capability probe.
 *
 * Checks which video and audio codecs the device can encode, at what
 * resolutions, and whether hardware acceleration is available. Used by
 * the Deliver page to show honest presets (R24) and by the benchmark
 * to report what the device can do.
 */

export interface CodecCapability {
  codec: string;
  label: string;
  supported: boolean;
  hardwareAcceleration: "prefer-hardware" | "prefer-software" | "no-preference";
  /** Whether the probe confirmed HW acceleration. */
  confirmedHardware: boolean;
  maxWidth: number;
  maxHeight: number;
  maxFrameRate: number;
}

export interface CapabilityReport {
  video: CodecCapability[];
  audio: CodecCapability[];
  timestamp: string;
  userAgent: string;
}

/** Video codec configurations to probe. */
const VIDEO_PROBES: Array<{
  codec: string;
  label: string;
  configs: Array<{ width: number; height: number; fps: number }>;
}> = [
  {
    codec: "avc1.640028", // H.264 High Profile Level 4.0
    label: "H.264 (AVC)",
    configs: [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1920, height: 1080, fps: 60 },
      { width: 3840, height: 2160, fps: 30 },
      { width: 3840, height: 2160, fps: 60 },
    ],
  },
  {
    codec: "hvc1.1.6.L123.B0", // HEVC Main Profile Level 4.1
    label: "HEVC (H.265)",
    configs: [
      { width: 1920, height: 1080, fps: 30 },
      { width: 3840, height: 2160, fps: 30 },
      { width: 3840, height: 2160, fps: 60 },
    ],
  },
  {
    codec: "vp09.00.31.08", // VP9 Profile 0 Level 3.1
    label: "VP9",
    configs: [
      { width: 1920, height: 1080, fps: 30 },
      { width: 3840, height: 2160, fps: 30 },
    ],
  },
  {
    codec: "av01.0.08M.08", // AV1 Main Profile Level 4.0
    label: "AV1",
    configs: [
      { width: 1920, height: 1080, fps: 30 },
      { width: 3840, height: 2160, fps: 30 },
      { width: 3840, height: 2160, fps: 60 },
    ],
  },
];

/** Audio codec configurations to probe. */
const AUDIO_PROBES: Array<{ codec: string; label: string }> = [
  { codec: "mp4a.40.2", label: "AAC-LC" },
  { codec: "opus", label: "Opus" },
  { codec: "flac", label: "FLAC" },
];

/**
 * Probe video encoder capabilities.
 *
 * Tests each codec at multiple resolutions with hardware acceleration
 * preferred. Reports the highest resolution + frame rate that works.
 */
async function probeVideoCodec(
  codecStr: string,
  label: string,
  configs: Array<{ width: number; height: number; fps: number }>,
): Promise<CodecCapability> {
  let supported = false;
  let confirmedHardware = false;
  let maxWidth = 0;
  let maxHeight = 0;
  let maxFrameRate = 0;

  for (const { width, height, fps } of configs) {
    try {
      // Try hardware first
      const hwResult = await VideoEncoder.isConfigSupported({
        codec: codecStr,
        width,
        height,
        framerate: fps,
        bitrate: 10_000_000,
        hardwareAcceleration: "prefer-hardware",
      });

      if (hwResult.supported) {
        supported = true;
        confirmedHardware = true;
        maxWidth = Math.max(maxWidth, width);
        maxHeight = Math.max(maxHeight, height);
        maxFrameRate = Math.max(maxFrameRate, fps);
        continue;
      }

      // Fall back to software
      const swResult = await VideoEncoder.isConfigSupported({
        codec: codecStr,
        width,
        height,
        framerate: fps,
        bitrate: 10_000_000,
        hardwareAcceleration: "prefer-software",
      });

      if (swResult.supported) {
        supported = true;
        maxWidth = Math.max(maxWidth, width);
        maxHeight = Math.max(maxHeight, height);
        maxFrameRate = Math.max(maxFrameRate, fps);
      }
    } catch {
      // Codec not recognised at all — skip
    }
  }

  return {
    codec: codecStr,
    label,
    supported,
    hardwareAcceleration: confirmedHardware ? "prefer-hardware" : "prefer-software",
    confirmedHardware,
    maxWidth,
    maxHeight,
    maxFrameRate,
  };
}

/**
 * Probe audio encoder capabilities.
 */
async function probeAudioCodec(
  codecStr: string,
  label: string,
): Promise<CodecCapability> {
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec: codecStr,
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });

    return {
      codec: codecStr,
      label,
      supported: result.supported ?? false,
      hardwareAcceleration: "no-preference",
      confirmedHardware: false,
      maxWidth: 0,
      maxHeight: 0,
      maxFrameRate: 0,
    };
  } catch {
    return {
      codec: codecStr,
      label,
      supported: false,
      hardwareAcceleration: "no-preference",
      confirmedHardware: false,
      maxWidth: 0,
      maxHeight: 0,
      maxFrameRate: 0,
    };
  }
}

/**
 * Run the full capability probe.
 *
 * Returns a report of all tested codecs with their support status,
 * max resolution and whether hardware acceleration is available.
 */
export async function probeCapabilities(): Promise<CapabilityReport> {
  const video = await Promise.all(
    VIDEO_PROBES.map((p) => probeVideoCodec(p.codec, p.label, p.configs)),
  );

  const audio = await Promise.all(
    AUDIO_PROBES.map((p) => probeAudioCodec(p.codec, p.label)),
  );

  return {
    video,
    audio,
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent,
  };
}
