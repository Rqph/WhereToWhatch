# WhereToWhatch

Les films de ma watchlist Letterboxd disponibles en streaming légal en France (Netflix, Prime Video, Disney+, Apple TV+, Canal+, Arte, france.tv…), triables par plateforme.

- Page : GitHub Pages de ce dépôt
- Mise à jour : chaque nuit par GitHub Actions (`.github/workflows/update.yml`), ou à la main via Actions → « Mise à jour des dispos » → Run workflow
- Données de disponibilité : JustWatch via l'API TMDB. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.

## Réglages
- Secret `TMDB_KEY` (Settings → Secrets and variables → Actions) : clé API TMDB v3 ou jeton de lecture v4.
- Pseudo Letterboxd : `LETTERBOXD_USER` dans le workflow.
- Si Letterboxd bloque la lecture automatique : déposer `watchlist.csv` (export Letterboxd) dans `data/`, le script l'utilisera.
