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

1. Télécharge **[xCord-Installer.exe](https://github.com/morveuxfr/xcord/releases/latest/download/xCord-Installer.exe)**.
2. Lance-le. Une fenêtre s'ouvre et te laisse choisir :
   - le **dossier d'installation** (par défaut `%LOCALAPPDATA%\xCord`) ;
   - la **version de Discord** à modifier — Discord, Discord PTB ou Discord Canary. Les versions absentes de ta
     machine sont grisées.
3. Clique sur **Installer xCord**. Discord est fermé, modifié, puis relancé.

C'est la seule fois où tu as besoin de l'installateur : tout le reste se passe dans Discord.

> [!NOTE]
> xCord ne touche qu'à la copie locale de Discord. Tes réglages sont conservés même si tu désinstalles.

## Fonctionnalités

| | |
| --- | --- |
| **Mises à jour sans réinstallation** | Une notification apparaît dans Discord à chaque version, avec un bouton **Installer**. Les fichiers sont remplacés sur place, puis xCord propose le redémarrage. |
| **Badges d'identité** | Owner, Développeur et Utilisateur, dans le style des badges Discord. Le badge Utilisateur s'active depuis les réglages et devient visible pour les autres clients xCord. |
| **xCord Web** | Un navigateur intégré (`Ctrl+Alt+W`) avec barre d'adresse, historique, session persistante et raccourcis `Ctrl+L` / `Ctrl+R` / `Alt+←`. |
| **Indicateur de plateforme** | Montre sur quel appareil un membre est connecté, avec des glyphes xCord. |
| **Durée d'inactivité** | Depuis combien de temps un membre est hors ligne, dans la liste des membres et sur son profil. |
| **Inbox xCord** | Mentions, messages privés, demandes d'amis, invitations et favoris au même endroit. |
| **Bot Manager** | Lance et surveille tes bots locaux sans quitter Discord. |
| **NoTrack** | Bloque la télémétrie de Discord et nettoie les liens de suivi. |
| **Outils de MP** | Masque une conversation localement ou supprime tes propres messages. |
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
- **Membres** — indicateur de plateforme et durée d'inactivité.
- **Flux de messages** — l'URL du flux d'annonces partagé par toutes les installations.

## Désinstaller

Relance `xCord-Installer.exe` et clique sur **Désinstaller**. Discord revient à son état d'origine ; tes réglages
xCord restent dans le dossier d'installation au cas où tu réinstalles.

## Développement

Il faut [Node 22+](https://nodejs.org) et [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm build            # client Discord
pnpm buildWeb         # extension navigateur et userscript
pnpm test             # typecheck, builds, lint et format
pnpm buildInstaller   # produit dist/xcord-installer/xCord-Installer.exe
```

`pnpm publishXcord` construit l'installateur, publie les fichiers de mise à jour, remplace l'asset de la release,
pousse la source et crée l'annonce de mise à jour.

L'installateur est compilé par `csc.exe` du .NET Framework 4 fourni avec Windows, donc aucun SDK supplémentaire
n'est nécessaire.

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
