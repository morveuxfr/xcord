# xCord

![xCord](https://img.shields.io/github/package-json/v/morveuxfr/xcord?style=for-the-badge&logo=github&logoColor=5865F2&label=xCord&color=1d2021&labelColor=5865F2)

Un mod client Discord personnel, propre et maintenu.

## Fonctionnalités

- Installateur `.exe` silencieux : une seule installation, puis les mises à jour s'installent depuis le client.
- Mises à jour dans Discord : notification à chaque version, bouton **Installer**, redémarrage proposé. Aucune réinstallation.
- Badges d'identité xCord : Owner, Développeur et Utilisateur, dans le style des badges Discord.
- Badge Utilisateur activable : une marque invisible dans ton statut permet aux autres clients xCord de l'afficher.
- xCord Web : un navigateur intégré (Ctrl+Alt+W) avec sa propre barre d'adresse, historique et session persistante.
- Indicateur de plateforme et durée d'inactivité des membres, avec glyphes xCord.
- Inbox xCord, Bot Manager, NoTrack, outils de MP et page de changelog.
- Thèmes, CSS custom et compatibilité avec les branches Discord Stable, Canary et PTB.

## Installer

1. Télécharge [xCord-Installer.exe](https://github.com/morveuxfr/xcord/releases/latest/download/xCord-Installer.exe).
2. Lance-le. L'installation est silencieuse.
3. Redémarre Discord.

Les prochaines versions n'ont pas besoin de l'installateur. Quand une version est publiée, xCord affiche une
notification dans Discord : clique sur **Installer**, puis redémarre quand il te le propose. Le centre de mise à
jour se trouve aussi dans **Paramètres → Update**.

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
