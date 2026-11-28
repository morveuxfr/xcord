# xCord

![xCord](https://img.shields.io/github/package-json/v/morveuxfr/xcord?style=for-the-badge&logo=github&logoColor=5865F2&label=xCord&color=1d2021&labelColor=5865F2)

Un mod client Discord personnel, propre et maintenu, basé sur Vencord et rebrandé xCord.

## Fonctionnalités

- Installer `.exe` silencieux : une seule installation, puis mises à jour automatiques au redémarrage de Discord.
- Badges d'identité xCord : Owner, Dev et User, avec détection automatique et icônes intégrées au dépôt.
- Inbox xCord : messages globaux et annonces de mise à jour.
- Outils xCord : NoTrack, Bot Manager, paramètres de mise à jour et page de changelog.
- Statut xCord optionnel et marqueur invisible automatique pour reconnaître les autres utilisateurs xCord.
- Thèmes, CSS custom et compatibilité avec les branches Discord Stable, Canary et PTB.

## Installer

1. Télécharge [xCord-Installer.exe](https://github.com/morveuxfr/xcord/releases/latest/download/xCord-Installer.exe).
2. Lance-le. L'installation est silencieuse.
3. Redémarre Discord.

Les prochaines versions s'appliquent automatiquement au lancement de Discord. Quand une version est publiée, xCord affiche une notification : **redémarre Discord pour appliquer la mise à jour**.

## Source

Le code source complet est publié sur ce dépôt à chaque release.

```bash
pnpm test
pnpm buildInstaller
pnpm publishXcord
```

`publishXcord` construit l'installateur, publie les fichiers de mise à jour, remplace l'asset de release, pousse la source et crée l'annonce de mise à jour.

## Release

[Clique ici pour voir la dernière release](https://github.com/morveuxfr/xcord/releases/latest)

## Disclaimer

Discord est une marque de Discord Inc. Ce projet n'est ni affilié ni approuvé par Discord Inc.

L'utilisation d'un mod client peut contrevenir aux conditions d'utilisation de Discord. Utilise-le à tes risques et ne l'utilise pas pour des comportements abusifs.
