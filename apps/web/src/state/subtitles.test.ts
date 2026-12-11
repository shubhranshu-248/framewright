import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import { isSubtitleFile, parseSubtitles } from "./subtitles";

const ms = (n: number) => (n * FLICKS_PER_SECOND) / 1000;

describe("parseSubtitles", () => {
  it("reads SubRip cues with formatting removed", () => {
    const srt = "﻿1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> there\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,250\r\n{\\an8}Two\r\nlines &amp; more\r\n";
    expect(parseSubtitles(srt)).toEqual([
      { start: ms(1000), duration: ms(1500), text: "Hello there" },
      { start: ms(3000), duration: ms(2250), text: "Two\nlines & more" },
    ]);
  });

  it("reads WebVTT with short times and cue settings", () => {
    const vtt = "WEBVTT\n\nNOTE hi\n\nintro\n00:01.000 --> 00:02.000 align:start\nOne\n\n01:00:00.5 --> 01:00:01.000\nTwo";
    const cues = parseSubtitles(vtt);
    expect(cues.map((c) => c.text)).toEqual(["One", "Two"]);
    expect(cues[1]?.start).toBe(ms(3_600_500));
  });

  it("sorts cues, cuts overlaps and skips empty or broken ones", () => {
    const srt = [
      "1\n00:00:05,000 --> 00:00:06,000\nlater",
      "2\n00:00:01,000 --> 00:00:05,500\nfirst",
      "3\n00:00:07,000 --> 00:00:07,000\nzero",
      "4\n00:00:08,000 --> 00:00:09,000\n<b></b>",
      "5\nnonsense --> 00:00:10,000\nbad",
    ].join("\n\n");
    expect(parseSubtitles(srt)).toEqual([
      { start: ms(1000), duration: ms(4000), text: "first" },
      { start: ms(5000), duration: ms(1000), text: "later" },
    ]);
  });

  it("knows subtitle files by extension", () => {
    expect(isSubtitleFile({ name: "talk.SRT" })).toBe(true);
    expect(isSubtitleFile({ name: "talk.vtt" })).toBe(true);
    expect(isSubtitleFile({ name: "talk.mp4" })).toBe(false);
  });
});
