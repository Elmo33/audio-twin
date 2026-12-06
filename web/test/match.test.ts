import { describe, expect, it } from "vitest";
import { birthdayOff, isPerfect, matchDots, scoreMatch } from "@/lib/match";
import { emptyProfile, type Profile } from "@/lib/types";

const profile = (p: Partial<Profile>): Profile => ({ ...emptyProfile(), ...p });
const card = { artist_a: "Suki Waterhouse", artist_b: "PiNKII" };

describe("connection scoring", () => {
  it("compares top-artist overlap and listening age when both cards have them", () => {
    const a = profile({ ...card, shared_artists: 19, listening_age: "20s" });
    const r = scoreMatch(a, profile({}), profile({ ...card, shared_artists: 19, listening_age: "20s" }), profile({}), null, null);
    expect(r.connection.map((f) => [f.key, f.ok])).toEqual([
      ["artists", true],
      ["shared_artists", true],
      ["listening_age", true],
    ]);
    const miss = scoreMatch(a, profile({}), profile({ ...card, shared_artists: 13 }), profile({}), null, null);
    expect(miss.connection.find((f) => f.key === "shared_artists")?.ok).toBe(false);
  });

  it("tells apart titles in non-Latin scripts", () => {
    for (const [x, y] of [
      ["사랑", "이별"],
      ["Αγάπη", "Φως"],
      ["حب", "نور"],
      ["אהבה", "אור"],
      ["รัก", "ฝน"],
    ]) {
      const r = scoreMatch(profile({ song: x }), profile({}), profile({ song: y }), profile({}), null, null);
      expect(r.connection.find((f) => f.key === "song")?.ok).toBe(false);
      const same = scoreMatch(profile({ song: x }), profile({}), profile({ song: ` ${x}! ` }), profile({}), null, null);
      expect(same.connection.find((f) => f.key === "song")?.ok).toBe(true);
    }
  });

  it("tells apart titles and artists with no letters left after cleanup", () => {
    const song = (x: string, y: string) =>
      scoreMatch(profile({ song: x }), profile({}), profile({ song: y }), profile({}), null, null).connection.find(
        (f) => f.key === "song",
      )?.ok;
    expect(song("🔥🔥", "💀")).toBe(false);
    expect(song("(Intro)", "[Live]")).toBe(false);
    expect(song("🔥🔥", " 🔥🔥 ")).toBe(true);
    expect(song("!!!", "?")).toBe(false);

    const artists = (x: string, y: string) =>
      scoreMatch(
        profile({ artist_a: x, artist_b: "Suki Waterhouse" }),
        profile({}),
        profile({ artist_a: y, artist_b: "Suki Waterhouse" }),
        profile({}),
        null,
        null,
      ).connection.find((f) => f.key === "artists");
    // only "Suki Waterhouse" is shared, so a false match would show up as weight 8
    expect(artists("!!!", "???")).toMatchObject({ ok: true, weight: 4, detail: "Suki Waterhouse" });
    expect(artists("!!!", "!!!")).toMatchObject({ ok: true, weight: 8 });
  });

  it("skips fields one card doesn't show", () => {
    const r = scoreMatch(profile({ ...card, song: "Ribs" }), profile({}), profile(card), profile({}), null, null);
    expect(r.connection.map((f) => f.key)).toEqual(["artists"]);
  });
});

describe("perfect match", () => {
  const conn = { ...card, song: "Ribs", song_artist: "Lorde", play_threshold: 295 };
  // two people whose twin cards name each other's city, age and sign (distances are 0)
  const score = (theirTwin: Partial<Profile>, theirs: Partial<Profile> = conn, dist: number | null = 0, back: number | null = 0) =>
    scoreMatch(
      profile({ ...conn, age: 24, star_sign: "Capricorn" }),
      profile({ age: 20, star_sign: "Aquarius" }),
      profile({ ...theirs, ...theirTwin, age: 20, star_sign: "Aquarius" }),
      profile({ age: 24, star_sign: "Capricorn" }),
      dist,
      back,
    );

  it("needs every compared field to agree", () => {
    const r = score({});
    expect(r.connection.map((f) => f.key)).toEqual(["song", "artists", "plays"]);
    expect(r.way).toBe("both");
    expect(isPerfect(r)).toBe(true);
  });

  it("ignores the order of the two artists", () => {
    expect(isPerfect(score({ artist_a: card.artist_b, artist_b: card.artist_a }))).toBe(true);
  });

  it("stays perfect when optional fields are blank: only filled-in fields are judged", () => {
    const r = score({}, card);
    expect(r.strong).toBe(true);
    expect(r.connection.map((f) => f.key)).toEqual(["artists"]);
    expect(isPerfect(r)).toBe(true);
  });

  it("isn't perfect when a filled-in field that counts disagrees", () => {
    const r = score({ song: "Another Song" });
    expect(r.strong).toBe(false);
    expect(isPerfect(r)).toBe(false);
  });

  it("stays perfect when the cards name different artists or play counts: those only add", () => {
    const r = score({ artist_a: "Someone", artist_b: "Else", play_threshold: 296 });
    expect(r.connection.filter((f) => !f.ok).map((f) => f.key)).toEqual(["artists", "plays"]);
    expect(isPerfect(r)).toBe(true);
  });

  it("isn't perfect when neither card's location is in range", () => {
    expect(isPerfect(score({}, conn, 500, 500))).toBe(false);
    expect(isPerfect(score({}, conn, null, null))).toBe(false);
  });

  it("needs two fields that can count on the card that fits, not just a city and a sign", () => {
    const score = (card: Partial<Profile>, self: Partial<Profile>) =>
      scoreMatch(profile({ genre: "Pop", ...card }), profile({}), profile({ genre: "Pop" }), profile(self), 0, null);
    const one = score({ star_sign: "Leo" }, { star_sign: "Leo" });
    expect(one.mineToThem.fits).toBe(false);
    expect(one.strong).toBe(false);
    expect(isPerfect(one)).toBe(false);
    // listening time only adds, so it doesn't make up the second field
    expect(score({ star_sign: "Leo", listens: "Morning" }, { star_sign: "Leo", listens: "Morning" }).strong).toBe(false);
    expect(isPerfect(score({ star_sign: "Leo", age: 30 }, { star_sign: "Leo", age: 31 }))).toBe(true);
  });
});

describe("birthday hint", () => {
  const card = { age: 30, star_sign: "Leo", joined_year: 2016, genre: "Pop" };
  const score = (self: Partial<Profile>, dist = 0, theirTwin: Partial<Profile> = { genre: "Pop" }) =>
    scoreMatch(profile(card), profile({}), profile(theirTwin), profile(self), dist, null);

  it("shows when only the age or star sign stands between a card and a strong match", () => {
    expect(birthdayOff(score({ age: 30, star_sign: "Virgo", joined_year: 2016 }))).toBe(true);
    expect(birthdayOff(score({ age: 41, star_sign: "Virgo", joined_year: 2016 }))).toBe(true);
  });

  it("doesn't show on a strong match, a weak one, out of range, or with a connection miss", () => {
    expect(birthdayOff(score(card))).toBe(false);
    expect(birthdayOff(score({ age: 41, star_sign: "Virgo", joined_year: 2010 }))).toBe(false);
    expect(birthdayOff(score({ age: 41, star_sign: "Virgo" }))).toBe(false); // nothing else agrees
    expect(birthdayOff(score({ age: 30, star_sign: "Virgo", joined_year: 2016 }, 500))).toBe(false);
    // no music in common: fixing the birthday wouldn't make them twins
    expect(birthdayOff(score({ age: 30, star_sign: "Virgo", joined_year: 2016 }, 0, { genre: "Metal" }))).toBe(false);
    const songMiss = scoreMatch(
      profile({ ...card, song: "A" }),
      profile({}),
      profile({ song: "B", genre: "Pop" }),
      profile({ age: 30, star_sign: "Virgo", joined_year: 2016 }),
      0,
      null,
    );
    expect(birthdayOff(songMiss)).toBe(false);
  });
});

describe("one-way matches", () => {
  // My card describes them; their card describes someone else (a different age, sign, place).
  // Both cards show the same top genre: the music field that makes them twins, not just lookalikes.
  const mine = profile({ age: 24, star_sign: "Capricorn", joined_year: 2015, artist_a: "Mitski", artist_b: "Lorde", genre: "Indie Pop" });
  const me = profile({ age: 31, star_sign: "Gemini" });
  const theirs = profile({ age: 45, star_sign: "Pisces", artist_a: "Phoebe Bridgers", artist_b: "Clairo", genre: "Indie Pop" });
  const them = profile({ age: 24, star_sign: "Capricorn", joined_year: 2015 });

  it("is a strong match when only my card describes them, wherever their card points", () => {
    for (const back of [null, 3000, 20]) {
      const r = scoreMatch(mine, me, theirs, them, 0, back);
      expect(r.way).toBe("mine");
      expect(r.used).toEqual(["mine"]);
      expect(r.strong).toBe(true);
      expect(r.perfect).toBe(false); // twins, but only one way
      expect(isPerfect(r)).toBe(true);
      // their card's misses and the different artists don't lower the score
      expect(r.ratio).toBe(1);
      expect(r.compared).toBe(4);
    }
  });

  it("is a strong match when only their card describes me", () => {
    const r = scoreMatch(theirs, them, mine, me, 3000, 0);
    expect(r.way).toBe("theirs");
    expect(r.used).toEqual(["theirs"]);
    expect(r.strong).toBe(true);
    expect(r.ratio).toBe(1);
  });

  it("is two-way when each card describes the other, and both count", () => {
    const r = scoreMatch(mine, me, profile({ age: 31, star_sign: "Gemini", genre: "Indie Pop" }), them, 0, 0);
    expect(r.way).toBe("both");
    expect(r.used).toEqual(["mine", "theirs"]);
    expect(r.compared).toBe(6);
    expect(r.perfect).toBe(true);
  });

  it("isn't a perfect twin when both cards fit but something on the connection screen disagrees", () => {
    const r = scoreMatch(
      profile({ ...mine, genre: "Indie" }),
      me,
      profile({ age: 31, star_sign: "Gemini", genre: "Metal" }),
      them,
      0,
      0,
    );
    expect(r.way).toBe("both");
    expect(r.strong).toBe(false);
    expect(r.perfect).toBe(false);
  });

  it("offers cousins only on shared taste: a genre, an artist or the song, not the same top-artist count", () => {
    const bare = { ...card, artist_a: "Mitski", artist_b: "Lorde" };
    const other = { artist_a: "Phoebe Bridgers", artist_b: "Clairo" };
    const counts = scoreMatch(
      profile({ ...bare, shared_artists: 8, shared_songs: 3, listening_age: "20s" }),
      me,
      profile({ ...other, shared_artists: 8, shared_songs: 3, listening_age: "20s" }),
      them,
      null,
      null,
    );
    expect(counts.music).toBe(true); // still counts toward a twin match
    expect(counts.taste).toBe(false);
    for (const shared of [{ genre: "Indie Pop" }, { artist_a: "Lorde" }, { song: "Ribs" }]) {
      const r = scoreMatch(
        profile({ ...bare, genre: "Indie Pop", song: "Ribs" }),
        me,
        profile({ ...other, genre: "Metal", song: "Other", ...shared }),
        them,
        null,
        null,
      );
      expect(r.taste).toBe(true);
    }
  });

  it("isn't a twin on age, sign and city alone: the cards must share something musical", () => {
    const lookalike = scoreMatch(profile({ ...mine, genre: null }), me, profile({ ...theirs, genre: null }), them, 0, null);
    expect(lookalike.way).toBe("mine");
    expect(lookalike.music).toBe(false);
    expect(lookalike.strong).toBe(false);
    expect(isPerfect(lookalike)).toBe(false);
    for (const shared of [{ artist_a: "Lorde" }, { song: "Ribs" }, { shared_artists: 19 }]) {
      const cards = [profile({ ...mine, genre: null, song: "Ribs", shared_artists: 19 }), profile({ ...theirs, genre: null, ...shared })];
      expect(scoreMatch(cards[0], me, cards[1], them, 0, null).strong).toBe(true);
    }
  });

  it("still counts my card's misses when neither card fits", () => {
    const r = scoreMatch(mine, me, theirs, profile({ age: 60, star_sign: "Capricorn" }), 0, 3000);
    expect(r.way).toBeNull();
    expect(r.used).toEqual(["mine"]);
    expect(r.strong).toBe(false);
    expect(r.ratio).toBeLessThan(1);
  });

  it("adds shared artists, but never holds different ones against a pair", () => {
    const base = scoreMatch(mine, me, theirs, them, 0, null);
    const one = scoreMatch(mine, me, profile({ ...theirs, artist_a: "Lorde" }), them, 0, null);
    const both = scoreMatch(mine, me, profile({ ...theirs, artist_a: "Lorde", artist_b: "Mitski" }), them, 0, null);
    expect(base.connection[0]).toMatchObject({ key: "artists", ok: false, bonus: true });
    expect(one.connection[0]).toMatchObject({ ok: true, weight: 4, detail: "Lorde" });
    expect(both.connection[0]).toMatchObject({ ok: true, weight: 8 });
    expect([base.compared, one.compared, both.compared]).toEqual([4, 5, 5]);
  });

  it("doesn't hold a different usual listening time against a pair", () => {
    const r = scoreMatch(profile({ ...mine, listens: "Morning" }), me, theirs, profile({ ...them, listens: "Evening" }), 0, null);
    expect(r.strong).toBe(true);
    expect(r.ratio).toBe(1);
  });
});

describe("shown score", () => {
  const me = profile({ age: 24, star_sign: "Leo", joined_year: 2016 });

  it("holds back a pair that agrees on only a few fields", () => {
    // age, sign and genre: all agree, but weight 14 of FULL_EVIDENCE's 24
    const r = scoreMatch(profile({ age: 24, star_sign: "Leo", genre: "Pop" }), profile({}), profile({ genre: "Pop" }), me, 0, null);
    expect(r.strong).toBe(true);
    expect(r.ratio).toBe(1);
    expect(r.score).toBeCloseTo(14 / 24);
  });

  it("reaches 100% once enough agrees", () => {
    const card = { age: 24, star_sign: "Leo", joined_year: 2016, song: "Ribs", shared_artists: 19 };
    const r = scoreMatch(profile(card), profile({}), profile({ song: "Ribs", shared_artists: 19 }), me, 0, null);
    expect(r.score).toBe(1);
  });

  it("ranks a well-filled match above a thin one", () => {
    const thin = scoreMatch(profile({ age: 24, star_sign: "Leo", genre: "Pop" }), profile({}), profile({ genre: "Pop" }), me, 0, null);
    const rich = scoreMatch(
      profile({ age: 24, star_sign: "Leo", joined_year: 2016, genre: "Pop", song: "Ribs" }),
      profile({}),
      profile({ genre: "Pop", song: "Ribs" }),
      me,
      0,
      null,
    );
    expect(rich.score).toBeGreaterThan(thin.score);
  });
});

describe("match dots", () => {
  // my twin card describes them: same age and sign, 5 km away, and the cards share a genre
  const mine = profile({ age: 24, star_sign: "Libra", joined_year: 2016, genre: "Indie pop", song: "A" });
  const them = profile({ age: 24, star_sign: "Libra", joined_year: 2018 });
  const dotsOf = (r: ReturnType<typeof scoreMatch>) => matchDots(r);

  it("shows only what was compared: agrees, then disagrees, and nothing for blanks", () => {
    const r = scoreMatch(mine, profile({}), profile({ genre: "indie pop", song: "B" }), them, 5, null);
    const d = dotsOf(r);
    expect(d.about).toEqual(["ok", "ok", "ok", "bad"]); // location, age, sign | joined year
    expect(d.music).toEqual(["ok", "bad"]); // genre | song
    expect([d.ok, d.bad]).toEqual([4, 2]);
  });

  it("shows a match on a few fields as a few dots, not as a full score", () => {
    const r = scoreMatch(profile({ age: 30, genre: "Jazz" }), profile({}), profile({ genre: "jazz" }), profile({ age: 30 }), 2, null);
    const d = dotsOf(r);
    expect(d.ok).toBe(3);
    expect(d.bad).toBe(0);
    expect([...d.about, ...d.music]).toHaveLength(3);
  });

  it("gives the shared top-song count a dot", () => {
    const r = scoreMatch(profile({ age: 30, shared_songs: 13 }), profile({}), profile({ shared_songs: 13 }), profile({ age: 30 }), 2, null);
    expect(dotsOf(r).music).toEqual(["ok"]);
  });

  it("leaves a bonus field that doesn't agree empty instead of red", () => {
    const r = scoreMatch(
      profile({ ...card, listens: "Morning" }),
      profile({}),
      profile({ artist_a: "X", artist_b: "Y" }),
      profile({ listens: "Night" }),
      5,
      null,
    );
    const d = dotsOf(r);
    expect(d.bad).toBe(0);
    expect(d.music).toEqual([]);
  });

  it("marks a field red when either card misses it on a two-way match", () => {
    const me = profile({ age: 24, star_sign: "Libra" });
    const theirCard = profile({ age: 24, star_sign: "Libra", joined_year: 2015, genre: "Pop" });
    const myCard = profile({ age: 24, star_sign: "Libra", joined_year: 2016, genre: "pop" });
    const themSelf = profile({ age: 24, star_sign: "Libra", joined_year: 2016 });
    const r = scoreMatch(myCard, { ...me, joined_year: 2016 }, theirCard, themSelf, 5, 5);
    // their card's joined year misses me, so that direction doesn't fit and only mine is used
    expect(r.used).toEqual(["mine"]);
    expect(dotsOf(r).bad).toBe(0);
    const both = scoreMatch(myCard, { ...me, joined_year: 2016 }, { ...theirCard, joined_year: 2016 }, themSelf, 5, 5);
    expect(both.used).toEqual(["mine", "theirs"]);
    expect(dotsOf(both).about.slice(0, 4)).toEqual(["ok", "ok", "ok", "ok"]);
  });
});

describe("shared top songs", () => {
  it("counts like the shared-artist count: agrees, disagrees, or is skipped when blank", () => {
    const card = { age: 24, star_sign: "Leo", shared_songs: 13 };
    const field = (b: Partial<Profile>) =>
      scoreMatch(profile(card), profile({}), profile(b), profile({}), null, null).connection.find((f) => f.key === "shared_songs");
    expect(field({ shared_songs: 13 })?.ok).toBe(true);
    expect(field({ shared_songs: 12 })?.ok).toBe(false);
    expect(field({})).toBeUndefined();
  });
});


describe("Spotify's different-country rule", () => {
  const vienna = { id: 1, name: "Vienna", country: "AT" };
  const graz = { id: 2, name: "Graz", country: "AT" };
  const lisbon = { id: 3, name: "Lisbon", country: "PT" };
  const card = { city: vienna, age: 24, star_sign: "Leo", genre: "Indie pop" };
  const them = profile({ city: vienna, age: 24, star_sign: "Leo" });

  it("never calls two people in the same country twins", () => {
    const r = scoreMatch(profile(card), profile({ city: graz }), profile({ genre: "indie pop" }), them, 0, null);
    expect(r.way).toBe("mine");
    expect(r.strong).toBe(false);
    expect(r.perfect).toBe(false);
  });

  it("still finds twins across countries", () => {
    const r = scoreMatch(profile(card), profile({ city: lisbon }), profile({ genre: "indie pop" }), them, 0, null);
    expect(r.strong).toBe(true);
  });

  it("doesn't block anyone whose country is unknown", () => {
    const r = scoreMatch(profile(card), profile({}), profile({ genre: "indie pop" }), them, 0, null);
    expect(r.strong).toBe(true);
  });
});
