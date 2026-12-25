import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import handler, { combineHistory, getTopReview } from "./api/data.js";

const read = file => fs.readFileSync(file, "utf8");
const snapshot = JSON.parse(read("data/letterboxd-export.json"));
async function request(xml, mock) {
  global.fetch = mock || (async url => ({
    status: 503,
    ok: Boolean(xml && url === "https://letterboxd.com/thegoodolddais/rss/"),
    text: async () => xml
  }));
  let result;
  await handler({}, {
    setHeader() {},
    status(n) { assert.equal(n, 200); return this; },
    json(value) { result = value; }
  });
  return result;
}
const payload = await request();
global.fetch = async url => {
  assert.equal(url, "https://letterboxd.com/film/test/");
  return { ok: true, text: async () => 'Popular reviews</a><article data-person="critic"><div class="js-review-body"><p>A &amp; B</p></div></article><article data-person="second"></article>' };
};
assert.deepEqual(await getTopReview("https://letterboxd.com/user/film/test/2/"),
  { author: "critic", text: "A & B" });
assert.equal(payload.username, "thegoodolddais");
const archive = JSON.parse(read("data/activity.json"));
const additions = archive.filter(item => Date.parse(item.pubDate) > Date.parse(snapshot.exportedAt));
assert.deepEqual(combineHistory(archive, archive), archive);
assert.deepEqual(combineHistory(archive, []), archive);
const titles = new Set(snapshot.movies.map(m => m.name.toLowerCase() + m.year));
for (const item of additions) titles.add(item.title.toLowerCase() + item.year);
assert.equal(payload.movies.length, titles.size);
assert.equal(payload.facts.ratings, payload.movies.filter(m => m.rating).length);
assert.equal(payload.facts.diaryEntries,
  snapshot.diary.length + additions.filter(item => item.watchedDate).length);
for (const item of additions) {
  assert.ok(payload.movies.some(movie => movie.title === item.title && movie.year === item.year));
}
const replay = await request(archive.map(item => `<item>
  <guid>${item.guid}</guid><letterboxd:filmTitle>${item.title}</letterboxd:filmTitle>
  <letterboxd:filmYear>${item.year}</letterboxd:filmYear>
  <letterboxd:watchedDate>${item.watchedDate}</letterboxd:watchedDate>
  <pubDate>${item.pubDate}</pubDate></item>`).join(""));
assert.equal(replay.diary.length, payload.diary.length);
const repeated = await request([1, 2].map(id => `<item><guid>test-${id}</guid>
  <letterboxd:filmTitle>Same day rewatch</letterboxd:filmTitle>
  <letterboxd:filmYear>2025</letterboxd:filmYear>
  <letterboxd:watchedDate>2026-12-20</letterboxd:watchedDate></item>`).join(""));
assert.equal(repeated.diary.length, payload.diary.length + 2);
assert.equal(repeated.movies.find(m => m.title === "Same day rewatch").watchCount, 2);
assert.equal(payload.favorites.length, 4);
assert.ok(Object.keys(payload.yearLists).length);
for (const list of payload.lists) {
  assert.equal(list.items.length, snapshot.lists[list.name].items.length);
  assert.ok(read("index.html").includes('data-mode="' + list.name + '"'));
}
const live = await request(`<item><letterboxd:filmTitle>Test film</letterboxd:filmTitle>
<letterboxd:filmYear>2026</letterboxd:filmYear>
<letterboxd:watchedDate>2026-12-18</letterboxd:watchedDate>
<letterboxd:memberRating>4.5</letterboxd:memberRating></item>`);
assert.equal(live.movies.find(m => m.title === "Test film").rating, 4.5);
assert.equal(live.diary.length, payload.diary.length + 1);

const element = { addEventListener() {}, classList: { contains: () => true } };
const context = vm.createContext({
  document: { ...element, getElementById: () => element, createElement: () => ({ get value() { return this.innerHTML; } }) },
  window: element, payload, assert, clearTimeout() {}, setTimeout() {},
  console: { error(...args) { throw Error(args.join(" ")); } }
});
vm.runInContext(read("script.js").split("// Start the frame.")[0] + `
  data = payload;
  data = { diary: ["2025-12-31", "2026-01-01", "2026-07-19", "2026-07-19", "2026-07-20"]
    .map(watchedDate => ({ watchedDate })) };
  renderYearToDate("2026-07-19");
  assert.match(slideRoot.innerHTML, />3<.*\\n.*>200</);
  renderYearToDate("2024-12-31");
  assert.ok(slideRoot.innerHTML.includes(">366<"));
  const film = { title: "New watch", year: 2026, watchedDate: "2026-07-19" };
  data = { movies: [film] };
  film.topReview = { author: "critic", text: "A & B" };
  buildSlideQueue();
  assert.ok(slideQueue.includes("recentWatchedPlus"));
  showSlide(slideQueue.indexOf("recentWatchedPlus"));
  assert.ok(slideRoot.innerHTML.includes("RECENTLY WATCHED +"));
  assert.ok(slideRoot.innerHTML.includes("New watch"));
  assert.ok(slideRoot.innerHTML.includes("@critic"));
  assert.ok(slideRoot.innerHTML.includes("A &amp; B"));
  data = payload;
  settings.modes.favorites = true;
  buildSlideQueue();
  slideQueue.forEach((mode, index) => {
    slideRoot.innerHTML = "";
    showSlide(index);
    assert.ok(slideRoot.innerHTML.includes("<section"), String(mode));
  });
  for (const list of data.lists) {
    for (const key in settings.modes) settings.modes[key] = key === list.name;
    listSequenceIndex = 0;
    buildSlideQueue();
    assert.equal(slideQueue.length, 1);
    for (const item of list.items) {
      showSlide(0);
      assert.ok(slideRoot.innerHTML.includes("#" + item.position), list.name);
    }
  }
`, context);
console.log("Snapshot, RSS merge, slideshow and list order passed.");

const original = Object.values(snapshot.lists)[1];
const newFilm = { name: "Director&#039;s Cut", year: 2026, url: "https://boxd.it/test123" };
function page(entries, count = entries.length) {
  return `A list of ${count} films compiled on Letterboxd` + entries.map((film, i) =>
    `<li data-object-id="filmListEntry:${i}"><div data-item-name="${film.name} (${film.year})"
      data-postered-identifier='{&quot;lid&quot;:&quot;${film.url.split("/").pop()}&quot;}'></div></li>`
  ).join("");
}
let html = page([original.items[2], newFilm, original.items[0]]);
const previousKey = process.env.TMDB_API_KEY;
process.env.TMDB_API_KEY = "mock";
const mock = async url => {
  if (url.startsWith("https://api.themoviedb.org/")) {
    const title = new URL(url).searchParams.get("query");
    return { ok: true, json: async () => ({ results: [
      { title, release_date: "2026-01-01", poster_path: "/test.jpg" }
    ] }) };
  }
  return { ok: url === original.url, status: 503, text: async () => html };
};
const edited = await request(null, mock);
const changed = edited.lists[1];
assert.ok(changed.live);
assert.deepEqual(changed.items.map(item => item.link),
  [original.items[2].url, newFilm.url, original.items[0].url]);
assert.equal(changed.items[1].title, "Director's Cut");
assert.equal(changed.items[1].poster, "https://image.tmdb.org/t/p/w780/test.jpg");
assert.equal(changed.items[1].watchedDate, null);
assert.equal(edited.facts.totalFilms, payload.facts.totalFilms);
html = page([newFilm], 3);
const partial = await request(null, mock);
assert.equal(partial.lists[1].live, false);
context.partial = partial;
context.edited = edited;
vm.runInContext("preserveListCache(partial, edited)", context);
assert.deepEqual(partial.lists[1], changed);
html = page([]);
assert.deepEqual((await request(null, mock)).lists[1].items, []);
if (previousKey === undefined) delete process.env.TMDB_API_KEY;
else process.env.TMDB_API_KEY = previousKey;
console.log("List edits, unwatched posters, empty lists and cached fallback passed.");
