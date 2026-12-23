export function normalizeTitle(
  value = ""
) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(
      /['’]/g,
      ""
    )
    .replace(
      /[^a-z0-9]+/g,
      " "
    )
    .trim();
}


async function tmdbFetch(url, signal) {
  const separator =
    url.includes("?")
      ? "&"
      : "?";

  const finalUrl =
    `${url}${separator}api_key=${encodeURIComponent(
      process.env.TMDB_API_KEY
    )}`;

  const response =
    await fetch(finalUrl, {
      signal: signal || AbortSignal.timeout(5000),
      headers: {
        accept:
          "application/json"
      }
    });

  if (!response.ok) {
    throw new Error(
      `TMDb HTTP ${response.status}`
    );
  }

  return response.json();
}


async function searchMovie(
  title,
  year,
  signal
) {
  const params =
    new URLSearchParams({
      query:
        title,
      include_adult:
        "false",
      language:
        "en-US"
    });

  if (year) {
    params.set(
      "year",
      String(year)
    );
  }

  const url =
    `https://api.themoviedb.org/3/search/movie?${params.toString()}`;

  const data =
    await tmdbFetch(url, signal);

  return (
    data.results ||
    []
  );
}


function chooseBestMatch(
  results,
  title,
  year
) {
  if (!results.length) {
    return null;
  }

  const normalizedTarget =
    normalizeTitle(title);

  const targetYear =
    Number(year);

  let best =
    null;

  let bestScore =
    -Infinity;

  for (
    const result
    of results
  ) {
    const resultTitle =
      normalizeTitle(
        result.title ||
        result.original_title ||
        ""
      );

    const releaseYear =
      result.release_date
        ? Number(
            result.release_date
              .slice(
                0,
                4
              )
          )
        : null;

    let score = 0;

    if (
      resultTitle ===
      normalizedTarget
    ) {
      score += 100;
    }

    if (
      targetYear &&
      releaseYear ===
      targetYear
    ) {
      score += 50;
    }

    if (
      targetYear &&
      releaseYear &&
      Math.abs(
        releaseYear -
        targetYear
      ) === 1
    ) {
      score += 10;
    }

    if (
      result.poster_path
    ) {
      score += 20;
    }

    score +=
      Number(
        result.popularity ||
        0
      ) / 100;

    if (
      score >
      bestScore
    ) {
      bestScore =
        score;

      best =
        result;
    }
  }

  return best;
}


export async function getPosterForMovie(
  movie,
  signal
) {
  const title =
    movie.name ||
    movie.title ||
    "";

  const year =
    movie.year ||
    "";

  let results =
    await searchMovie(
      title,
      year,
      signal
    );

  let best =
    chooseBestMatch(
      results,
      title,
      year
    );

  if (
    !best ||
    !best.poster_path
  ) {
    results =
      await searchMovie(
        title,
        null,
        signal
      );

    best =
      chooseBestMatch(
        results,
        title,
        year
      );
  }

  if (!best?.poster_path) {
    if (!year) return null;
    const params = new URLSearchParams({ query: title, first_air_date_year: String(year) });
    const tv = await tmdbFetch("https://api.themoviedb.org/3/search/tv?" + params, signal);
    const series = tv.results.find(show =>
      show.poster_path && show.first_air_date?.slice(0, 4) === String(year) &&
      normalizeTitle(show.name) === normalizeTitle(title)
    );
    if (!series) return null;
    return {
      poster: "https://image.tmdb.org/t/p/w780" + series.poster_path,
      tmdbTvId: series.id,
      matchedTitle: series.name,
      matchedYear: year
    };
  }

  return {
    poster:
      `https://image.tmdb.org/t/p/w780${best.poster_path}`,

    tmdbId:
      best.id,

    matchedTitle:
      best.title,

    matchedYear:
      best.release_date
        ? best.release_date.slice(
            0,
            4
          )
        : null
  };
}


