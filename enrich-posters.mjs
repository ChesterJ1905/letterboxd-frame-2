import { normalizeTitle, getPosterForMovie } from "./tmdb.mjs";
import fs from "node:fs/promises";

const DATA_PATH =
  "./data/letterboxd-export.json";

const TMDB_API_KEY =
  process.env.TMDB_API_KEY;

const CONCURRENCY = 4;
const DELAY_MS = 250;
const SAVE_EVERY = 25;

if (!TMDB_API_KEY) {
  console.error(
    "Missing TMDB_API_KEY"
  );

  console.error(
    "Run with: set TMDB_API_KEY=your_key_here"
  );

  process.exit(1);
}


function sleep(ms) {
  return new Promise(
    resolve =>
      setTimeout(
        resolve,
        ms
      )
  );
}


async function saveData(data) {
  await fs.writeFile(
    DATA_PATH,
    JSON.stringify(
      data,
      null,
      2
    ),
    "utf8"
  );
}


async function main() {
  const raw =
    await fs.readFile(
      DATA_PATH,
      "utf8"
    );

  const data =
    JSON.parse(raw);

  const films = new Map(data.movies.map(movie => [movie.filmUrl, movie]));
  for (const list of Object.values(data.lists)) {
    for (const item of list.items) {
      if (!films.has(item.url)) films.set(item.url, item);
    }
  }
  const pending = [...films.values()].filter(movie => !movie.poster);
  console.log(`Looking up ${pending.length} missing posters`);

  let nextIndex = 0;
  let processed = 0;
  let fixed = 0;
  let missing = 0;


  async function worker() {
    while (true) {
      const index =
        nextIndex++;

      if (
        index >=
        pending.length
      ) {
        return;
      }

      const movie =
        pending[
          index
        ];

      const title =
        movie.name ||
        movie.title ||
        "Unknown";

      try {
        const result =
          await getPosterForMovie(
            movie
          );

        if (
          result?.poster
        ) {
          movie.poster =
            result.poster;

          if (result.tmdbTvId) movie.tmdbTvId = result.tmdbTvId;
          else movie.tmdbId = result.tmdbId;

          fixed++;

          console.log(
            `[${index + 1}/${pending.length}] OK   ${title} -> ${result.matchedTitle} (${result.matchedYear || "?"})`
          );
        } else {
          missing++;

          console.log(
            `[${index + 1}/${pending.length}] NONE ${title}`
          );
        }

      } catch (error) {
        missing++;

        console.log(
          `[${index + 1}/${pending.length}] FAIL ${title}: ${error.message}`
        );
      }

      processed++;

      if (
        processed %
        SAVE_EVERY ===
        0
      ) {
        await saveData(
          data
        );

        console.log(
          `Saved progress: ${processed}/${pending.length}`
        );
      }

      await sleep(
        DELAY_MS
      );
    }
  }


  await Promise.all(
    Array.from(
      {
        length:
          CONCURRENCY
      },
      () =>
        worker()
    )
  );


  const posterMap =
    new Map();

  for (
    const movie
    of films.values()
  ) {
    if (
      movie.poster
    ) {
      const key =
        `${normalizeTitle(
          movie.name ||
          movie.title
        )}||${movie.year}`;

      posterMap.set(
        key,
        movie.poster
      );
    }
  }


  function updateList(
    list
  ) {
    if (
      !list?.items
    ) {
      return;
    }

    for (
      const item
      of list.items
    ) {
      const key =
        `${normalizeTitle(
          item.name ||
          item.title
        )}||${item.year}`;

      const poster =
        posterMap.get(
          key
        );

      if (poster) {
        item.poster =
          poster;
      }
    }
  }


  for (
    const list
    of Object.values(
      data.yearLists ||
      {}
    )
  ) {
    updateList(
      list
    );
  }


  for (const list of Object.values(data.lists)) {
    updateList(list);
  }

  await saveData(
    data
  );


  console.log("");
  console.log("DONE");
  console.log(
    `Updated posters: ${fixed}`
  );
  console.log(
    `Still missing: ${missing}`
  );
}


main()
  .catch(
    error => {
      console.error(
        error
      );

      process.exit(
        1
      );
    }
  );
