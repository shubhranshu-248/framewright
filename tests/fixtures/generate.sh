#!/usr/bin/env bash
# Generate test fixture clips for Framewright.
#
# These clips are deterministic and reproducible — never downloaded (R4).
# Each has SMPTE colour bars, a burnt-in frame counter (drawtext) and a
# 1 kHz stereo sine tone. They are used for decode verification, golden
# frame tests and A/V drift measurement.
#
# Requirements: FFmpeg with libx264, libx265 and aac encoders.
#
# Usage:
#   cd tests/fixtures
#   bash generate.sh           # generate all clips
#   bash generate.sh bars-1080p30   # generate one clip by name

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${SCRIPT_DIR}/generated"
mkdir -p "$OUT_DIR"

# Common filter: SMPTE colour bars + burnt-in frame counter.
# The frame counter uses drawtext with %{n} (frame number, 0-based).
bars_filter() {
  local w="$1" h="$2" fps="$3"
  # smptebars source, then overlay frame number in white on black box
  echo "smptebars=size=${w}x${h}:rate=${fps},drawtext=text='%{n}':fontsize=72:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=10:x=(w-text_w)/2:y=h-th-40"
}

# Audio: 1 kHz stereo sine at 48 kHz sample rate.
tone_filter() {
  echo "sine=frequency=1000:sample_rate=48000,aformat=channel_layouts=stereo"
}

generate_clip() {
  local name="$1" w="$2" h="$3" fps="$4" duration="$5" vcodec="$6" pix_fmt="$7"
  local outfile="${OUT_DIR}/${name}.mp4"

  if [ -f "$outfile" ]; then
    echo "  skip: ${name}.mp4 already exists"
    return
  fi

  echo "  generating: ${name}.mp4 (${w}x${h} @ ${fps} fps, ${duration}s, ${vcodec})"

  local vf
  vf="$(bars_filter "$w" "$h" "$fps")"
  local af
  af="$(tone_filter)"

  local extra_args=()

  case "$vcodec" in
    libx264)
      extra_args+=(-c:v libx264 -profile:v high -preset veryfast -bf 2 -crf 18 -pix_fmt "$pix_fmt")
      ;;
    libx265)
      extra_args+=(-c:v libx265 -preset ultrafast -crf 20 -pix_fmt "$pix_fmt"
                   -tag:v hvc1)
      ;;
  esac

  ffmpeg -y -hide_banner -loglevel warning \
    -f lavfi -i "$vf" \
    -f lavfi -i "$af" \
    -t "$duration" \
    "${extra_args[@]}" \
    -c:a aac -b:a 128k \
    -movflags +faststart \
    "$outfile"

  echo "  done: ${name}.mp4 ($(du -h "$outfile" | cut -f1))"
}

# --- Fixture definitions (from PHASE-01.md section 3.2) ---

generate_bars_1080p30() {
  generate_clip "bars-1080p30" 1920 1080 30 10 libx264 yuv420p
}

generate_bars_1080p2997() {
  # 29.97 fps = 30000/1001
  generate_clip "bars-1080p2997" 1920 1080 "30000/1001" 10 libx264 yuv420p
}

generate_bars_4k60() {
  generate_clip "bars-4k60" 3840 2160 60 10 libx264 yuv420p
}

generate_bars_10bit() {
  # HEVC 10-bit, BT.2020 / PQ (HDR10 signalling)
  local name="bars-10bit"
  local outfile="${OUT_DIR}/${name}.mp4"

  if [ -f "$outfile" ]; then
    echo "  skip: ${name}.mp4 already exists"
    return
  fi

  echo "  generating: ${name}.mp4 (1920x1080 @ 30 fps, 10s, HEVC 10-bit)"

  local vf
  vf="$(bars_filter 1920 1080 30)"
  local af
  af="$(tone_filter)"

  ffmpeg -y -hide_banner -loglevel warning \
    -f lavfi -i "$vf" \
    -f lavfi -i "$af" \
    -t 10 \
    -c:v libx265 -preset ultrafast -crf 20 \
    -pix_fmt yuv420p10le \
    -color_primaries bt2020 \
    -color_trc smpte2084 \
    -colorspace bt2020nc \
    -tag:v hvc1 \
    -c:a aac -b:a 128k \
    -movflags +faststart \
    "$outfile"

  echo "  done: ${name}.mp4 ($(du -h "$outfile" | cut -f1))"
}

generate_bars_1080p30_long() {
  generate_clip "bars-1080p30-long" 1920 1080 30 600 libx264 yuv420p
}

# --- Main ---

ALL_FIXTURES=(
  bars-1080p30
  bars-1080p2997
  bars-4k60
  bars-10bit
  bars-1080p30-long
)

main() {
  echo "Framewright fixture generator"
  echo "Output: ${OUT_DIR}"
  echo ""

  if [ $# -eq 0 ]; then
    # Generate all
    for name in "${ALL_FIXTURES[@]}"; do
      "generate_${name//-/_}"
    done
  else
    # Generate specific
    for name in "$@"; do
      local fn="generate_${name//-/_}"
      if declare -f "$fn" > /dev/null 2>&1; then
        "$fn"
      else
        echo "  error: unknown fixture '${name}'"
        echo "  available: ${ALL_FIXTURES[*]}"
        exit 1
      fi
    done
  fi

  echo ""
  echo "Done. Generated files:"
  ls -lh "$OUT_DIR"/*.mp4 2>/dev/null || echo "  (none)"
}

main "$@"
