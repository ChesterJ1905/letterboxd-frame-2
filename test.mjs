import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import handler, { combineHistory, getTopReview, runtime } from "./api/data.js";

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
assert.equal(runtime('<p class="text-footer"> 108&nbsp;mins </p>'), 108);
assert.equal(runtime(null), null);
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
assert.deepEqual(replay.movies.map(movie => movie.watchCount), payload.movies.map(movie => movie.watchCount));
assert.deepEqual(replay.diary.map(entry => entry.runtime), payload.diary.map(entry => entry.runtime));
const repeated = await request([1, 2].map(id => `<item><guid>test-${id}</guid>
  <letterboxd:filmTitle>Same day rewatch</letterboxd:filmTitle>
  <letterboxd:filmYear>2025</letterboxd:filmYear>
  <letterboxd:watchedDate>2026-12-20</letterboxd:watchedDate></item>`).join(""));
assert.equal(repeated.diary.length, payload.diary.length + 2);
assert.equal(repeated.movies.find(m => m.title === "Same day rewatch").watchCount, 2);
assert.equal(payload.favorites.length, 4);
assert.ok(Object.keys(payload.yearLists).length);
assert.ok(read("index.html").includes('id="listModes"'));
for (const list of Object.values(snapshot.lists)) {
  assert.equal(payload.lists.find(l => l.id === list.url).items.length, list.items.length);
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
vm.runInContext(read("frame-import.js"), context);
vm.runInContext(read("script.js").split("// Start the frame.")[0] + `
  data = payload;
  data = { diary: ["2025-12-31", "2026-01-01", "2026-07-19", "2026-07-19", "2026-07-20"]
    .map(watchedDate => ({ watchedDate })) };
  renderYearToDate("2026-07-19");
  assert.match(slideRoot.innerHTML, />3<.*\\n.*>200</);
  renderYearToDate("2024-12-31");
  assert.ok(slideRoot.innerHTML.includes(">366<"));
  data.diary.forEach(entry => entry.runtime = 95);
  data.diary[1].runtime = null;
  renderWatchTime("2026-07-19");
  assert.ok(slideRoot.innerHTML.includes("3<small>h</small> 10<small>m"));
  assert.ok(slideRoot.innerHTML.includes("Missing runtimes for 1"));
  const film = { title: "New watch", year: 2026, watchedDate: "2026-07-19" };
  data = { movies: [film, { ...film, title: "Older", watchCount: 3 },
    { ...film, title: "Leader", watchCount: 5 }] };
  renderMostRewatched();
  assert.ok(slideRoot.innerHTML.includes("5 watches"));
  assert.ok(slideRoot.innerHTML.indexOf("Leader") < slideRoot.innerHTML.indexOf("Older"));
  assert.ok(!slideRoot.innerHTML.includes("New watch"));
  data = { movies: [film] };
  film.topReview = { author: "critic", text: "A & B" };
  buildSlideQueue();
  assert.ok(slideQueue.includes("recentWatchedPlus"));
  showSlide(slideQueue.indexOf("recentWatchedPlus"));
  assert.ok(slideRoot.innerHTML.includes("RECENTLY WATCHED +"));
  assert.ok(slideRoot.innerHTML.includes("New watch"));
  assert.ok(slideRoot.innerHTML.includes("@critic"));
  assert.ok(slideRoot.innerHTML.includes("A &amp; B"));
  const savedModes = settings.modes;
  settings.modes = { yearAgoToday: true };
  const today = todayInNewYork();
  const lastYear = (Number(today.slice(0, 4)) - 1) + today.slice(4);
  data = { diary: [film, { ...film, title: "Second film" }].map(movie =>
    ({ ...movie, watchedDate: lastYear })) };
  data.diary.push({ ...film, watchedDate: today });
  buildSlideQueue();
  assert.equal(slideQueue.length, 2);
  showSlide(slideQueue.findIndex(item => item.movie.title === "Second film"));
  assert.ok(slideRoot.innerHTML.includes("Second film"));
  assert.ok(slideRoot.innerHTML.includes("WATCHED A YEAR AGO"));
  data.diary = [];
  buildSlideQueue();
  assert.equal(slideQueue[0], "noYearAgo");
  settings.modes = savedModes;
  data = payload;
  settings.modes.favorites = true;
  buildSlideQueue();
  assert.ok(slideQueue.includes("mostRewatched"));
  assert.ok(slideQueue.includes("recentWatchedPlus"));
  assert.ok(slideQueue.includes("yearToDate"));
  slideQueue.forEach((mode, index) => {
    slideRoot.innerHTML = "";
    showSlide(index);
    assert.ok(slideRoot.innerHTML.includes("<section"), String(mode));
  });
  for (const list of data.lists) {
    if (!list.items.length) continue;
    for (const key in settings.modes) settings.modes[key] = false;
    for (const other of data.lists) settings.modes[listMode(other)] = other === list;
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

const profile = "https://letterboxd.com/thegoodolddais/";
const yearURL = profile + "list/2027/";
const yearPage = '<meta property="og:title" content="2027">' +
  '<div data-list-identifier=\'{&#034;lid&#034;:&#034;abc2027&#034;}\'></div>' +
  page([original.items[2], original.items[0]]);
const publicPages = new Map([
  [profile + "lists/", '<a href="/thegoodolddais/list/2027/">2027</a><a rel="next" href="/thegoodolddais/lists/page/2/">Next</a>'],
  [profile + "lists/page/2/", '<a href="/thegoodolddais/list/new/">New</a>'],
  [yearURL, yearPage],
  [profile + "list/new/", '<meta property="og:title" content="New &amp; Good">' + page([])]
]);
const simulate = async url => ({
  ok: publicPages.has(url), url, status: url === original.url ? 404 : 503,
  text: async () => publicPages.get(url)
});
const discovered = await request(null, simulate);
assert.ok(discovered.listDirectoryComplete);
assert.ok(discovered.removedLists.includes(original.url));
assert.deepEqual(discovered.lists.map(l => l.name), ["2027", "New & Good"]);
assert.equal(discovered.lists[0].id, "https://boxd.it/abc2027");
assert.deepEqual(discovered.lists[0].items.map(i => i.link), [original.items[2].url, original.items[0].url]);
context.discovered = discovered;
vm.runInContext('data = discovered; settings = cloneSettings(DEFAULT_SETTINGS); buildSlideQueue()', context);
const controls = {
  labels: [],
  append(label) { this.labels.push(label); },
  set textContent(value) { this.labels = []; },
  querySelectorAll() { return this.labels.map(label => label.children[1]); }
};
context.document.getElementById = id => id === "listModes" ? controls : element;
const createElement = context.document.createElement;
context.document.createElement = tag => tag === "textarea" ? createElement() :
  { dataset: {}, append(...children) { this.children = children; } };
vm.runInContext("renderListSettings()", context);
assert.equal(controls.labels.length, 2);
assert.equal(controls.labels[1].children[0].textContent, "New & Good");
const toggle = controls.labels[0].children[1];
assert.equal(toggle.checked, true);
assert.equal(toggle.dataset.mode, "list:https://boxd.it/abc2027");
toggle.checked = false;
vm.runInContext("renderListSettings(true)", context);
assert.equal(controls.labels[0].children[1].checked, false);
assert.equal(vm.runInContext('slideQueue.includes(data.lists[0])', context), true);
assert.equal(vm.runInContext('recapLists()["2027"]', context), discovered.lists[0].items);
vm.runInContext('renderYearRecap("2027"); settings.modes[listMode(data.lists[0])] = false', context);
assert.ok(element.innerHTML.includes("IN LIST ORDER"));
publicPages.delete(profile + "lists/");
publicPages.set(profile + "rss/", '<item><title>2027</title><link>' + yearURL + '</link></item>');
publicPages.set(yearURL, yearPage.replace('content="2027"', 'content="Renamed"'));
const fromFeed = await request(null, simulate);
assert.equal(fromFeed.listDirectoryComplete, false);
assert.ok(fromFeed.lists.some(list => list.name === "Renamed"));
context.fromFeed = fromFeed;
assert.equal(vm.runInContext('listEnabled(fromFeed.lists.find(l => l.name === "Renamed"))', context), false);
publicPages.clear();
context.outage = await request(null, simulate);
vm.runInContext('preserveListCache(outage, fromFeed)', context);
assert.ok(context.outage.lists.some(list => list.name === "Renamed"));
console.log("Directory pagination, RSS discovery, renames, removal, year order and outages passed.");

import { createRequire } from "node:module";
import filmInfo from "./api/film-info.js";
const require = createRequire(import.meta.url);
const fflate = require("./vendor/fflate.min.js");
const storage = new Map();
Object.assign(context, { fflate, Papa:require("./vendor/papaparse.min.js"), TextDecoder,
  localStorage:{getItem:key => storage.get(key), setItem:(key,value) => storage.set(key,value)} });
const importer = vm.runInContext("FrameImport", context);
const header = "Name,Year,Letterboxd URI";
const film = '"Film, One",2024,https://boxd.it/a';
function zipFor(username) {
  const csv = {
    "profile.csv":"Username,Favorite Films\n" + username + ",https://boxd.it/a",
    "watched.csv":header + "\n" + film,
    "ratings.csv":header + ",Rating\n" + film + ",4.5",
    "watchlist.csv":header,
    "diary.csv":header + ",Date,Watched Date\n" + film + ",2025-12-01,2025-12-01",
    "reviews.csv":header + ",Date,Watched Date,Review\n" + film + ',2025-12-01,2025-12-01,"Great, fun"',
    "lists/2027.csv":"Letterboxd list export\nName,URL\n2027,list1\nPosition,Name,Year,URL\n1," + film
  };
  return fflate.zipSync(Object.fromEntries(Object.entries(csv).map(([k,v]) => [k,fflate.strToU8(v)])));
}
const filename = "letterboxd-thegoodolddais-2026-12-01-12-00-utc.zip";
const imported = importer.readExport(zipFor("thegoodolddais"), filename);
importer.save(imported);
assert.throws(() => importer.readExport(zipFor("another"), filename), /thegoodolddais/);
assert.throws(() => importer.readExport(new Uint8Array(), filename), /ZIP/);
const entry = {title:"Film, One",year:2024,watchedDate:"2026-12-01",pubDate:"2026-12-01T13:00:00Z"};
const source = {movies:[{...entry,runtime:100}], lists:[{id:"list1",live:true,name:"Renamed",items:[]}],
  feedMovies:[{...entry,id:"old",pubDate:imported.exportedAt},{...entry,id:"a"},{...entry,id:"b"}]};
const merged = importer.merge(importer.saved(), source, null, "2026-12-01");
const refreshed = importer.merge(imported, source, merged, "2026-12-01");
assert.equal(refreshed.diary.length, 3);
assert.equal(refreshed.yearAgoToday.length, 1);
assert.equal(refreshed.facts.thisYear, 2);
assert.equal(refreshed.movies[0].watchCount, 3);
assert.equal(refreshed.favorites[0].review, "Great, fun");
assert.equal(refreshed.diary[0].runtime, 100);
assert.equal(refreshed.lists[0].name, "Renamed");
assert.equal(refreshed.lists[0].items.length, 0);
for (const [method,body,expected] of [["GET",[],405],["POST",["https://example.com"],400]]) {
  await filmInfo({method,body},{status(n){assert.equal(n,expected);return this},end(){}});
}
console.log("ZIP import, account checks, storage, rewatches and live refresh passed.");
