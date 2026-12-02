// Dev only: fake listeners around Vienna. Log in as the demo user via /r/demo-token
import { createHash } from "node:crypto";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { onnotice: () => {} });

const city = async (name, cc) =>
  (await sql`SELECT id FROM cities WHERE name = ${name} AND country = ${cc} ORDER BY population DESC LIMIT 1`)[0].id;

const vienna = await city("Vienna", "AT");
const modling = await city("Mödling", "AT");
const bratislava = await city("Bratislava", "SK");
const graz = await city("Graz", "AT");

const connection = {
  artist_a: "Phoebe Bridgers", artist_b: "Bon Iver", genre: "Indie folk",
  song: "Motion Sickness", song_artist: "Phoebe Bridgers", play_threshold: 50,
};

const users = [
  {
    token: "demo-token", alias: "Velvet Otter", contact: "@velvet.otter", adult: true,
    twin: { city_id: vienna, age: 27, star_sign: "Libra", listens: "Late night", joined_month: 3, joined_year: 2014, ...connection,
      gifted_song: "Holocene", gifted_artist: "Bon Iver", gifted_plays: 212 },
    me: { city_id: modling, age: 25, star_sign: "Pisces", listens: "Early evening", joined_month: 9, joined_year: 2016 },
  },
  {
    // the true twin: mutual match with the demo user
    token: "twin-token", alias: "Midnight Heron", contact: "heron@example.com", adult: true,
    twin: { city_id: vienna, age: 25, star_sign: "Pisces", listens: "Early evening", joined_month: 9, joined_year: 2016, ...connection,
      gifted_song: "Kyoto", gifted_artist: "Phoebe Bridgers", gifted_plays: 88 },
    me: { city_id: vienna, age: 27, star_sign: "Libra", listens: "Late night", joined_month: 3, joined_year: 2014 },
  },
  {
    // fits one way, different connection screen
    token: "s1", alias: "Neon Fox", adult: true, contact: "@neonfox",
    twin: { city_id: vienna, age: 31, star_sign: "Leo", listens: "Morning", joined_month: 1, joined_year: 2012,
      artist_a: "Fred again..", artist_b: "Four Tet", genre: "House", song: "Delilah", song_artist: "Fred again..", play_threshold: 30 },
    me: { city_id: vienna, age: 27, star_sign: "Libra", joined_year: 2014 },
  },
  {
    token: "s2", alias: "Cosmic Moth", adult: false,
    twin: { city_id: bratislava, age: 19, star_sign: "Aries", listens: "Afternoon", joined_month: 6, joined_year: 2020,
      ...connection },
    me: { city_id: bratislava, age: 18, listens: "Late night" },
  },
  {
    token: "s3", alias: "Golden Koi", adult: true,
    twin: { city_id: vienna, age: 25, star_sign: "Gemini", listens: "Evening", joined_month: 2, joined_year: 2015,
      artist_a: "Bon Iver", artist_b: "Phoebe Bridgers", genre: "Indie folk", song: "Kyoto", song_artist: "Phoebe Bridgers", play_threshold: 40 },
    me: { city_id: vienna, age: 27, star_sign: "Libra", listens: "Late night" },
  },
  {
    // out of radius
    token: "s4", alias: "Static Raven", adult: true,
    twin: { city_id: graz, age: 27, star_sign: "Libra", listens: "Late night", joined_month: 3, joined_year: 2014, ...connection },
    me: { city_id: graz, age: 25, star_sign: "Pisces" },
  },
];

for (const u of users) {
  const tokenHash = createHash("sha256").update(u.token).digest("hex");
  await sql`DELETE FROM users WHERE token_hash = ${tokenHash}`;
  const [{ id }] = await sql`
    INSERT INTO users (token_hash, alias, contact, is_adult)
    VALUES (${tokenHash}, ${u.alias}, ${u.contact ?? null}, ${u.adult}) RETURNING id`;
  await sql`INSERT INTO profiles ${sql({ user_id: id, kind: "twin", ...u.twin })}`;
  await sql`INSERT INTO profiles ${sql({ user_id: id, kind: "me", ...u.me })}`;
}
console.log(`seeded ${users.length} users — open /r/demo-token`);
await sql.end();
