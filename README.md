# thegoodolddais movie frame

Use a separate Vercel project connected to letterboxd-frame-2. Select Other as the framework and use the repository root. Set TMDB_API_KEY in the project environment before deploying. The build runs the existing TMDB lookup for missing movie and list posters. Without the key it uses saved artwork. Build-time poster changes stay in the deployment. To persist them locally, run npm run build with the key set and save the updated JSON.

Open the deployment's HTTPS root in kiFOSSk on Android 11 with JavaScript and local storage enabled. Check the landscape layout, settings hotspot, pause, resume and reload on the device. The app checks for new data every five minutes. Letterboxd RSS supplies recent activity. The four public lists refresh automatically, including additions, removals, reordering and unwatched films. Keep TMDB_API_KEY available to the Vercel function at runtime for new posters. When a list refresh fails, the frame keeps its last successful copy or uses the export on first load. Favorites use the export when unavailable. The export and API are accessible to anyone with access to the site. Review the included reviews, tags and lists before publishing.

Run npm test for offline API and slideshow checks. For a fresh snapshot, run python import-export.py with the path to the extracted letterboxd-thegoodolddais-YYYY-MM-DD-HH-MM-utc folder. The importer preserves matching saved film posters. If list names change, update the toggles in index.html and defaults in script.js. Run the build again after importing.

## Diary archive

The frame checks RSS every five minutes. Separately, .github/workflows/activity.yml schedules an hourly GitHub Actions run at minute 17 UTC on ChesterJ1905/letterboxd-frame-2. It runs node archive.mjs and commits only data/activity.json when the feed adds or changes entries. This includes public review text and watch dates in Git history. Keep the repository private if needed.

Push the workflow and project files to main, the default branch. Enable Actions, allow the workflow to write repository contents and ensure branch rules allow the bot to push. Run Save Letterboxd activity manually from Actions to verify setup. Connect Vercel production to main so archive commits deploy. Pull before making local changes. No additional database credentials are required.

The API combines the export with newer archived and live events. A newer export supersedes earlier archived entries. Distinct Letterboxd IDs preserve rewatches. Missing feed entries stay archived, including entries later deleted on Letterboxd. A fresh export can reconcile corrections and gaps. Check Actions periodically for failures or disabled schedules. If more activity rolls off the feed between successful syncs, the missing entries require a new export.
