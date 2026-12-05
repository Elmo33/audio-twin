import { describe, expect, it } from "vitest";
import { keepEdits, parseCardText, pickCity, type OcrLine } from "@/lib/cardText";
import { emptyProfile, type City } from "@/lib/types";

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

  it("keeps album-cover text and texture out of the song title", () => {
    // Real Tesseract lines, confidences and tops for an Android "Heartbeat" screenshot (443px, upscaled).
    const sized: OcrLine[] = [
      { text: "From your twin’s", size: 35, conf: 91, top: 554, bottom: 615 },
      { text: "library", size: 34, conf: 95, top: 628, bottom: 690 },
      { text: "CHILDISH GAMBIND", size: null, conf: 93, top: 805, bottom: 848 },
      { text: "F) SN iE 1-5", size: null, conf: 14, top: 893, bottom: 1009 },
      { text: "3 i LH Q ob", size: 13, conf: 41, top: 953, bottom: 1037 },
      { text: "A) SY", size: null, conf: 17, top: 1058, bottom: 1095 },
      { text: "Eo py’ ¥", size: 15, conf: 33, top: 1090, bottom: 1167 },
      { text: "2", size: null, conf: 36, top: 1126, bottom: 1228 },
      { text: "— X = = od", size: 21, conf: 33, top: 1202, bottom: 1234 },
      { text: "a i ’", size: 35, conf: 16, top: 1231, bottom: 1266 },
      { text: "CAMP", size: null, conf: 96, top: 1318, bottom: 1360 },
      { text: "Heartbeat", size: 35, conf: 96, top: 1493, bottom: 1542 },
      { text: "Childish Gambino", size: 25, conf: 95, top: 1585, bottom: 1618 },
      { text: "They've played it 29 times. We think you might like it", size: 25, conf: 89, top: 1676, bottom: 1717 },
    ];
    expect(parseCardText(sized.map((l) => l.text).join("\n"), sized).fields).toEqual({
      gifted_song: "Heartbeat",
      gifted_artist: "Childish Gambino",
      gifted_plays: 29,
    });
  });

  it("takes a now-playing \"Close to Me\" for neither the profile heading nor the city", () => {
    const text = CONNECTION.replace("11 The Mind Electric - Miracle Mus", "Close to Me - The Cure");
    expect(parseCardText(text)).toMatchObject({ screen: "connection", city: null, fields: { artist_a: "Moriarty" } });
  });

  it("reads profile values only under the heading, not from the now-playing bar", () => {
    const text = PROFILE.replace("< = Db", "Aries - Gorillaz\nLate Night Feelings\nAge of Love")
      .replace("33 Gemini", "33 Leo");
    expect(parseCardText(text).fields).toEqual({ age: 33, star_sign: "Leo", listens: "Early evening", joined_month: 2, joined_year: 2017 });
  });

  it("takes the sign that comes first on the card, not one in the city name", () => {
    expect(parseCardText("Your audio twin is close to\nLeo, Spain\nAge Star sign\n30 Virgo Leo").fields.star_sign).toBe("Virgo");
  });

  it("reads an age of 100", () => {
    expect(parseCardText("Your audio twin is close to\nOslo, Norway\nAge Star sign\n100 Leo").fields.age).toBe(100);
  });

  it("finds the heading when OCR merges \"twin is\" into \"twins\"", () => {
    // Tesseract output for a 16:9 crop of the real profile screenshot.
    expect(parseCardText(PROFILE.replace("twinis", "twins")).fields).toMatchObject({ age: 33, star_sign: "Gemini" });
  });

  it("finds a heading that wraps onto two lines", () => {
    const text = `Your audio twin is\nclose to Vienna, Austria\nAge Star sign\n29 Leo`;
    expect(parseCardText(text)).toMatchObject({ screen: "profile", city: { name: "Vienna", country: "Austria" }, fields: { age: 29 } });
  });

  it("leaves a join year out when the form can't show it", () => {
    const text = PROFILE.replace("2017", "2003");
    expect(parseCardText(text).fields).toMatchObject({ joined_month: 2 });
    expect(parseCardText(text).fields.joined_year).toBeUndefined();
  });

  it("keeps a period inside an artist name and \" by \" inside a song title", () => {
    const text = `How you're connected\nYou two hop from Daft Punk to Mr. Oizo without missing a beat. You each played Stand by Me by\nBen E. King more than 30 times.`;
    expect(parseCardText(text).fields).toEqual({
      artist_a: "Daft Punk",
      artist_b: "Mr. Oizo",
      song: "Stand by Me",
      song_artist: "Ben E. King",
      play_threshold: 30,
    });
  });

  it("doesn't read the genre from a now-playing song with \"Share\" in it", () => {
    const text = CONNECTION.replace("11 The Mind Electric - Miracle Mus", "Share the Land - The Guess Who");
    expect(parseCardText(text).fields.genre).toBe("French Indie Pop");
  });

  it("ends the hop at the sentence when \"without\" isn't there", () => {
    expect(parseCardText("You two hop from Björk to Grimes. Your listening ages are both in the 20s.").fields).toEqual({
      artist_a: "Björk",
      artist_b: "Grimes",
      listening_age: "20s",
    });
  });

  // Wordings copied from real screenshots (Spotify Community and Tumblr posts, Dec 2026).
  describe("real connection wordings", () => {
    const read = (text: string) => parseCardText(text).fields;

    it("reads the shared top-songs count", () => {
      expect(
        read("How you're connected\nYou two hop from The Crane Wives to Big Time Rush without missing a beat. Your listening ages are both in the 30s. And you share 13 top songs. Uncanny."),
      ).toEqual({ artist_a: "The Crane Wives", artist_b: "Big Time Rush", listening_age: "30s", shared_songs: 13 });
    });

    it("reads a song played an exact number of times", () => {
      expect(
        read("How you're connected\nYou two hop from lexycat to Piero Piccioni without missing a beat. You share Krushclub as a top genre. And you each played Winkles Twinkle by Goreshit 37 times. Parallel lives."),
      ).toEqual({
        artist_a: "lexycat", artist_b: "Piero Piccioni", genre: "Krushclub",
        song: "Winkles Twinkle", song_artist: "Goreshit", play_threshold: 37,
      });
    });

    it("reads \"overlap with N top artists\"", () => {
      expect(
        read("How you're connected\nYou two hop from Diplo to MBNel without missing a beat. Your listening ages are both in the 20s. And you overlap with 12 top artists. *Chills*"),
      ).toEqual({ artist_a: "Diplo", artist_b: "MBNel", listening_age: "20s", shared_artists: 12 });
    });

    it("reads the shared image's wording", () => {
      expect(parseCardText("How We're Connected\nWe both jump from SZA to YNGVIE without missing a beat.\nWe both have Trap Soul as a top genre. We each played 1400IYONGMULTO by YNGVIE more than 61 times.")).toEqual({
        screen: "connection",
        city: null,
        fields: { artist_a: "SZA", artist_b: "YNGVIE", genre: "Trap Soul", song: "1400IYONGMULTO", song_artist: "YNGVIE", play_threshold: 61 },
      });
      expect(read("How We're Connected\nWe both jump from Lemon Demon to LilyPichu without missing a beat.\nWe both have Hyperpop as a top genre. We overlap with 25 of the same top artists.")).toEqual({
        artist_a: "Lemon Demon", artist_b: "LilyPichu", genre: "Hyperpop", shared_artists: 25,
      });
      expect(read("How We're Connected\nWe both jump from Will Wood to Steven Rodriguez without missing a beat.\n18 of our top artists are the same. We both have Dark Cabaret as a top genre.")).toEqual({
        artist_a: "Will Wood", artist_b: "Steven Rodriguez", genre: "Dark Cabaret", shared_artists: 18,
      });
    });

    it("reads the shared image's profile", () => {
      expect(parseCardText("My Audio Twin\nLocated close to:\nWinnipeg, Canada\nAge Star sign\n23 Aries\nUsually listens Joined Spotify\nEvening October\n2020")).toEqual({
        screen: "profile",
        city: { name: "Winnipeg", country: "Canada" },
        fields: { age: 23, star_sign: "Aries", listens: "Evening", joined_month: 10, joined_year: 2020 },
      });
    });
  });

  it("recognizes nothing in a screenshot that isn't the card", () => {
    expect(parseCardText("Top artists\n1 Björk\n2 Grimes")).toEqual({ screen: null, city: null, fields: {} });
  });
});

describe("pickCity", () => {
  const city = (id: number, name: string, country: string, region: string | null = null): City => ({ id, name, country, region });
  const austin = city(1, "Austin", "US", "Texas");
  const austinMN = city(2, "Austin", "US", "Minnesota");
  const portland = city(3, "Portland", "US", "Oregon");
  const london = city(4, "London", "GB", "England");
  const londonCA = city(5, "London", "CA", "Ontario");
  const montpellier = city(6, "Montpellier", "FR", "Occitanie");

  it("matches the English country name", () => {
    expect(pickCity({ name: "Montpellier", country: "France" }, [montpellier])).toBe(montpellier);
  });

  it("matches a state or region", () => {
    expect(pickCity({ name: "Austin", country: "Minnesota" }, [austin, austinMN])).toBe(austinMN);
  });

  it("matches short country names", () => {
    expect(pickCity({ name: "London", country: "UK" }, [londonCA, london])).toBe(london);
    expect(pickCity({ name: "Austin", country: "USA" }, [austin])).toBe(austin);
  });

  it("falls back to an exact name anywhere when the place matches nothing", () => {
    expect(pickCity({ name: "Portland", country: "OR" }, [portland])).toBe(portland);
  });

  it("takes no city when neither the place nor the name matches", () => {
    expect(pickCity({ name: "Springfield", country: "Narnia" }, [austin])).toBeNull();
  });
});

describe("keepEdits", () => {
  it("drops fields the user changed while the screenshots were read", () => {
    const before = { ...emptyProfile(), age: 30 };
    const now = { ...before, artist_a: "Moriarty (typed)", city: { id: 9, name: "Lyon", country: "FR" } };
    const read = { age: 33, artist_a: "Moriarty", artist_b: "Miracle Musical", city: { id: 6, name: "Montpellier", country: "FR" } };
    expect(keepEdits(now, before, read)).toEqual({ age: 33, artist_b: "Miracle Musical" });
  });
});
