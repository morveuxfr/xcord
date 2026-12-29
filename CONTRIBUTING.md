# Développement

Il faut [Node 22+](https://nodejs.org) et [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm build            # client Discord
pnpm buildWeb         # extension navigateur et userscript
pnpm test             # typecheck, builds, lint et format
pnpm buildInstaller   # produit dist/xcord-installer/Vyx-Installer.exe
```

Les annonces de la page Annonces s'écrivent dans `ANNONCES.md`, directement sur GitHub : un titre `## Titre 29/12/2026`,
puis le texte, la plus récente en haut.

`pnpm publishXcord` construit l'installateur, publie les fichiers de mise à jour, remplace l'asset de la release,
pousse la source dans la branche `source` et crée l'annonce de mise à jour. La branche `main` ne contient que la page et les
fichiers lus par Vyx.

L'installateur est compilé par `csc.exe` du .NET Framework 4 fourni avec Windows, donc aucun SDK supplémentaire
n'est nécessaire.

Le runtime natif (`xcord-native.exe`) est écrit en Rust : mise à jour et veilleur de mise à jour.
Pour le reconstruire :

```bash
cd native
cargo build --release
# copier native/target/release/xcord-native.exe dans %LOCALAPPDATA%\Vyx
```

## Dans un navigateur

Le dossier `browser/` produit aussi une extension Chromium ou Firefox et un userscript, utilisables sans installer
quoi que ce soit sur le système :

```bash
pnpm buildWeb
```

Charge ensuite `dist/chromium-unpacked` (ou `dist/firefox-unpacked`) dans ton navigateur en mode développeur.
