<div align="center">

<img src="assets/logo.png" width="104" alt="xCord">

# xCord

**Un mod client Discord minimal : installe-le une fois, il se met à jour tout seul.**

[![Version](https://img.shields.io/github/package-json/v/morveuxfr/xcord?style=for-the-badge&label=version&color=1e1f22&labelColor=5865f2)](https://github.com/morveuxfr/xcord/releases/latest)
[![Téléchargements](https://img.shields.io/github/downloads/morveuxfr/xcord/total?style=for-the-badge&label=t%C3%A9l%C3%A9chargements&color=1e1f22&labelColor=23a55a)](https://github.com/morveuxfr/xcord/releases/latest)
[![Licence](https://img.shields.io/badge/licence-GPL--3.0-1e1f22?style=for-the-badge&labelColor=f0b232)](LICENSE)
[![Plateforme](https://img.shields.io/badge/windows-1e1f22?style=for-the-badge&logo=windows&logoColor=white&labelColor=2b2d31)](#installation)

[Installation](#installation) · [Fonctionnalités](#fonctionnalités) · [Mises à jour](#mises-à-jour) · [Désinstaller](#désinstaller)

</div>

---

## Installation

1. Télécharge **[Installer-xCord.exe](https://github.com/morveuxfr/xcord/releases/latest/download/Installer-xCord.exe)**.
2. Lance-le et clique sur **Installer**. Pas besoin d'être administrateur, ni d'avoir déjà Discord.
3. Clique sur **Ouvrir xCord** et connecte-toi.

Il faut Windows 10 ou 11 en 64 bits. Relancer l'installateur met xCord à jour, sans perdre ta connexion ni tes réglages.

> [!NOTE]
> L'installateur n'est pas signé : Windows peut afficher « Windows a protégé votre ordinateur ».

Pour modifier le Discord officiel à la place, il y a l'ancien
[xCord-Installer.exe](https://github.com/morveuxfr/xcord/releases/download/v1.15.19-xCord/xCord-Installer.exe).

## Fonctionnalités

| | |
| --- | --- |
| **Mises à jour sans réinstallation** | Une notification apparaît dans Discord à chaque version, avec un bouton **Installer**. Les fichiers sont remplacés sur place, puis xCord propose le redémarrage. |
| **Badges d'identité** | Owner, Développeur et Utilisateur, dans le style des badges Discord. Le badge Utilisateur s'active depuis les réglages et devient visible pour les autres clients xCord. |
| **xCord Web** | Un navigateur intégré (`Ctrl+Alt+W`) avec barre d'adresse, historique, session persistante et raccourcis `Ctrl+L` / `Ctrl+R` / `Alt+←`. |
| **Indicateur de plateforme** | Montre sur quel appareil un membre est connecté, avec des glyphes xCord. |
| **Inbox xCord** | Mentions, messages privés, demandes d'amis, invitations et favoris au même endroit. |
| **NoTrack** | Bloque la télémétrie de Discord et nettoie les liens de suivi. |
| **Outils de MP** | Masque une conversation localement ou supprime tes propres messages. |
| **Messages supprimés** | Garde temporairement les messages déjà chargés et les affiche en rouge à leur emplacement. |
| **Thèmes et CSS** | Thèmes locaux, feuille de style personnalisée et éditeur intégré. |

## Mises à jour

Quand une version est publiée, xCord te prévient dans Discord. Clique sur **Installer**, puis sur **Redémarrer
maintenant**. Rien à retélécharger.

Le centre de mise à jour se trouve dans **Paramètres → Update** : version installée, version publiée, bouton
**Vérifier** et bouton **Installer**. Tu peux aussi activer l'installation automatique dans **Paramètres → xCord**.

## Réglages

Tout est dans **Paramètres → xCord** :

- **Client** — CSS personnalisé, fenêtre toujours active, messages globaux, mises à jour.
- **Identité** — badge Utilisateur et Rich Presence, qui partagent un seul statut personnalisé.
- **Membres** — indicateur de plateforme.
- **Flux de messages** — l'URL du flux d'annonces partagé par toutes les installations.

## Désinstaller

**Paramètres de Windows → Applications → xCord → Désinstaller**. Ta connexion et tes réglages sont gardés, sauf si tu
coches la case pour les supprimer.

## Développement

Il faut [Node 22+](https://nodejs.org) et [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm build            # client Discord
pnpm buildWeb         # extension navigateur et userscript
pnpm test             # typecheck, builds, lint et format
pnpm buildInstaller   # produit dist/xcord-installer/xCord-Installer.exe
node scripts/buildPhoenixInstaller.mjs   # après buildWeb : produit dist/github, prêt à publier (il faut Rust)
```

`pnpm publishXcord` construit l'installateur, publie les fichiers de mise à jour, remplace l'asset de la release,
pousse la source et crée l'annonce de mise à jour.

L'installateur est compilé par `csc.exe` du .NET Framework 4 fourni avec Windows, donc aucun SDK supplémentaire
n'est nécessaire.

Le runtime natif (`xcord-native.exe`) est écrit en Rust : mise à jour et veilleur de mise à jour.
Pour le reconstruire :

```bash
cd native
cargo build --release
# copier native/target/release/xcord-native.exe dans %LOCALAPPDATA%\xCord
```

## xCord Web dans le navigateur

Le dossier `browser/` produit aussi une extension Chromium ou Firefox et un userscript, utilisables sans installer
quoi que ce soit sur le système :

```bash
pnpm buildWeb
```

Charge ensuite `dist/chromium-unpacked` (ou `dist/firefox-unpacked`) dans ton navigateur en mode développeur.

## Avertissement

Discord est une marque de Discord Inc. Ce projet n'est ni affilié ni approuvé par Discord Inc.

Utiliser un mod client peut contrevenir aux conditions d'utilisation de Discord. Utilise-le à tes risques, et pas
pour des comportements abusifs.

xCord est distribué sous licence [GPL-3.0](LICENSE).
