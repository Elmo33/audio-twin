import { describe, expect, it } from "vitest";
import { parseCardText, type OcrLine } from "@/lib/cardText";

// Real Tesseract output for iPhone screenshots, status bar, now-playing bar and buttons included.
const PROFILE = `20:29 \\ ull = @&
< = Db
Your audio twinis close to
Montpellier; France
Age Star sign
33 Gemini
Usually listens Joined Spotify
Early evening February
2017
Next SV oy
J Share this story`;

const CONNECTION = `21:22 \\ ull = @&&
< 11 The Mind Electric - Miracle Mus QP
How you’re connected
=
[| a. | m——
los rw, TXT
d ME TT $1 SA
4 4 . 4 1 ] 2 1) 1 ©)
a Ed F .
You two hop from Moriarty to Miracle
Musical without missing a beat. Your
listening ages are both in the 30s. And you
share French Indie Pop as a top genre.
Whoa.
Next
(V Share this story
J`;

const LIBRARY = `21:22 \\ wl T @

4 -ost Horse - Asaf Avidan, MC Solaar QP
From your
twin’s library
Lost Horse
Asaf Avidan, MC Solaar
They've played it 42 times. We think you might
like it too.

Next
NY Add to Liked Songs`;

describe("parseCardText", () => {
  it("reads every field of a real profile screenshot", () => {
    expect(parseCardText(PROFILE)).toEqual({
      screen: "profile",
      city: { name: "Montpellier", country: "France" },
      fields: { age: 33, star_sign: "Gemini", listens: "Early evening", joined_month: 2, joined_year: 2017 },
    });
  });

  it("reads a real connection screenshot", () => {
    expect(parseCardText(CONNECTION)).toEqual({
      screen: "connection",
      city: null,
      fields: { artist_a: "Moriarty", artist_b: "Miracle Musical", listening_age: "30s", genre: "French Indie Pop" },
    });
  });

  it("reads a real library screenshot", () => {
    expect(parseCardText(LIBRARY)).toEqual({
      screen: "library",
      city: null,
      fields: { gifted_song: "Lost Horse", gifted_artist: "Asaf Avidan, MC Solaar", gifted_plays: 42 },
    });
  });

  it("reads the shared song and shared artist count", () => {
    const text = `How you're connected\nYou each played Cherry Waves by Deftones more than\n1,200 times. 13 of your top artists are the same.`;
    expect(parseCardText(text).fields).toEqual({
      song: "Cherry Waves",
      song_artist: "Deftones",
      play_threshold: 1200,
      shared_artists: 13,
    });
  });

  it("prefers the longer listening time and joins a wrapped city name", () => {
    const text = `Your audio twin is close to\nRio de Janeiro,\nBrazil\nAge Star sign\n27 Sagittarius\nUsually listens Joined Spotify\nLate night March 2012`;
    expect(parseCardText(text)).toMatchObject({
      city: { name: "Rio de Janeiro", country: "Brazil" },
      fields: { age: 27, star_sign: "Sagittarius", listens: "Late night", joined_month: 3, joined_year: 2012 },
    });
  });

  it("does not take the year or the status-bar time for the age", () => {
    const text = `21:04\nYour audio twin is close to Vienna, Austria\nAge Star sign\nLeo\nUsually listens\nEvening\nJoined Spotify\nMay 2019`;
    expect(parseCardText(text).fields).toEqual({ star_sign: "Leo", listens: "Evening", joined_month: 5, joined_year: 2019 });
  });

  it("untangles two-column values that wrap on a narrow screen", () => {
    // Tesseract output for a 320dp-wide re-layout: each column's value wraps, and OCR interleaves them.
    const text = `Your audio twin is close to\nRio de Janeiro,\nBrazil\nAge Star sign\n41 Sagittarius\nUsually listens Joined Spotify\nEarly September\nmorning 2011`;
    expect(parseCardText(text)).toEqual({
      screen: "profile",
      city: { name: "Rio de Janeiro", country: "Brazil" },
      fields: { age: 41, star_sign: "Sagittarius", listens: "Early morning", joined_month: 9, joined_year: 2011 },
    });
  });

  it("uses line sizes to split a wrapped song title from wrapped artists", () => {
    // Tesseract lines and x-heights for a 280dp-wide re-layout, the play count wrapped too.
    const sized: OcrLine[] = [
      { text: "From your", size: 44 },
      { text: "twin's library", size: 44 },
      { text: "Everybody", size: 45 },
      { text: "Wants to Rule", size: 45 },
      { text: "the World", size: 45 },
      { text: "Asaf Avidan, MC Solaar,", size: 30 },
      { text: "Tears for Fears", size: 30 },
      { text: "They've played it 1,204", size: 28 },
      { text: "times. We think you might", size: 28 },
      { text: "like it too.", size: 28 },
    ];
    expect(parseCardText(sized.map((l) => l.text).join("\n"), sized).fields).toEqual({
      gifted_song: "Everybody Wants to Rule the World",
      gifted_artist: "Asaf Avidan, MC Solaar, Tears for Fears",
      gifted_plays: 1204,
    });
  });

  it("recognizes nothing in a screenshot that isn't the card", () => {
    expect(parseCardText("Top artists\n1 Björk\n2 Grimes")).toEqual({ screen: null, city: null, fields: {} });
  });
});
