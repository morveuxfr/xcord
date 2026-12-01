/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export type PatchNoteKind = "added" | "changed" | "fixed" | "security";

export interface PatchNote {
    title: string;
    detail: string;
}

export interface PatchNoteGroup {
    kind: PatchNoteKind;
    label: string;
    notes: PatchNote[];
}

export interface PatchRelease {
    version: string;
    title: string;
    summary: string;
    groups: PatchNoteGroup[];
}

export const XCORD_PATCH_NOTES: PatchRelease = {
    version: "1.15.19-xCord-r41",
    title: "Patch notes",
    summary: "Toutes les nouveautés, corrections et changements de sécurité de la build actuelle.",
    groups: [
        {
            kind: "added",
            label: "Ajouts",
            notes: [
                {
                    title: "Page Plugins",
                    detail: "Chaque fonction est devenue un plugin, activable, désactivable et réglable depuis Paramètres > Plugins."
                },
                {
                    title: "Nouveaux plugins",
                    detail: "ViewRaw, BiggerAvatars, UserNotes, ClearURLs, KeywordRadar et BackOnline s'ajoutent à PlatformIndicator et LastSeen."
                },
                {
                    title: "Installateur avec interface",
                    detail: "Choisis le dossier d'installation et la version de Discord (Discord, PTB ou Canary) ; les versions absentes sont grisées."
                },
                {
                    title: "Mises à jour depuis le client",
                    detail: "Une notification annonce chaque nouvelle version et le bouton Installer l'applique sur place : plus besoin de relancer l'installateur."
                },
                {
                    title: "Inbox xCord",
                    detail: "Mentions, messages privés, demandes d'amis, invitations, notifications de serveur, favoris, historique et recherche."
                },
                {
                    title: "xCord Web Browser",
                    detail: "Navigateur intégré avec barre d'outils, navigation, retour/avant, reload et titre xCord Web."
                },
                {
                    title: "Bot Manager",
                    detail: "Ajout, édition, suppression, démarrage, arrêt, redémarrage et logs des bots locaux."
                },
                {
                    title: "Messages globaux",
                    detail: "Flux HTTPS partagé, affiché une seule fois par message, avec URL configurable et replay."
                },
                {
                    title: "Indicateur de plateforme",
                    detail: "Badges desktop, web, mobile, embedded et VR avec réglage dédié."
                },
                {
                    title: "OpSec",
                    detail: "Confirmation des liens suspects, retrait des trackers et assainissement du texte collé."
                },
                {
                    title: "Installateur et auto-update",
                    detail: "Bouton Update xCord, installateur auto-extractible et tâche planifiée xCord Auto Update."
                },
                {
                    title: "Dernière connexion",
                    detail: "Détection automatique de tous les membres connus au démarrage, puis toutes les 15 s. Le début du hors ligne est enregistré dès la première observation et conservé entre les sessions."
                },
                {
                    title: "Rich Presence xCord",
                    detail: "Statut personnalisé opt-in qui annonce xCord. Le statut d'origine est sauvegardé puis restauré à la désactivation."
                },
                {
                    title: "Badges identité xCord",
                    detail: "Owner xCord et Devlopper xCord réservés au propriétaire, badge Utilisateur xCord pour les profils qui annoncent xCord dans leur présence."
                },
                {
                    title: "Badges au style Discord",
                    detail: "Les badges xCord utilisent désormais des icônes officielles Discord et le catalogue de badges intégré."
                }
            ]
        },
        {
            kind: "changed",
            label: "Modifications",
            notes: [
                {
                    title: "Renommage visible",
                    detail: "Menus, fenêtres, réglages et titres passent en xCord sans toucher aux identifiants techniques d'injection."
                },
                {
                    title: "Dossier de données",
                    detail: "Migration vers AppData\\Local\\xCord avec conservation des paramètres et du bot-manager."
                },
                {
                    title: "Paramètres regroupés",
                    detail: "Une section xCord Settings distincte avec accès direct aux outils et à la page Update."
                }
            ]
        },
        {
            kind: "fixed",
            label: "Corrections",
            notes: [
                {
                    title: "Page Plugins absente",
                    detail: "L'import de la page se résolvait sur sa feuille de style, donc l'onglet Plugins n'était pas livré dans le bundle."
                },
                {
                    title: "xCord Web inerte",
                    detail: "La barre d'outils dépendait d'un pont exposé depuis le preload ; toute la logique est maintenant dans le preload, la fenêtre a sa propre session et les erreurs sont journalisées."
                },
                {
                    title: "Hover du bouton Web",
                    detail: "La couleur au survol utilise maintenant la marque xCord au lieu du gris Discord."
                },
                {
                    title: "Chemin de patch de l'installateur",
                    detail: "Le runtime est copié dans %LOCALAPPDATA%\\xCord\\dist\\patcher.js avant patch."
                },
                {
                    title: "install-xcord.cmd",
                    detail: "Renaming des dossiers après taskkill et conversion CRLF pour éviter l'erreur de nom de commande."
                },
                {
                    title: "Publication des messages",
                    detail: "scripts/announce.mjs corrige le décalage des arguments pour add et clear."
                },
                {
                    title: "Masquage des badges xCord",
                    detail: "Les badges masqués depuis « Personnalise tes badges » sont enregistrés immédiatement et restent cachés après rechargement."
                },
                {
                    title: "Auto-update",
                    detail: "Les anciens fichiers laissés à la racine de %LOCALAPPDATA%\\xCord ne peuvent plus écraser la build installée dans dist."
                },
                {
                    title: "Mise à jour au redémarrage",
                    detail: "Un watcher vérifie les fichiers au lancement de Discord et applique les mises à jour sans réinstaller : un simple redémarrage suffit."
                },
                {
                    title: "Installateur .exe",
                    detail: "L'installateur, le watcher et l'auto-update sont dans un seul exe silencieux. Plus aucun .cmd visible ou utilisé."
                },
                {
                    title: "Test auto-update",
                    detail: "Vérification de la chaîne complète : publication GitHub, détection au lancement de Discord et application sans réinstaller."
                },
                {
                    title: "Badge Utilisateur xCord",
                    detail: "Le badge s'applique aussi aux comptes enregistrés dans le registre public xCord, sans modifier leur statut Discord."
                },
                {
                    title: "Update sans limite API",
                    detail: "Le manifest et les fichiers sont lus depuis raw.githubusercontent.com : plus de 403 GitHub sur les machines qui ne sont pas authentifiées."
                },
                {
                    title: "Auto-détection xCord",
                    detail: "Un marqueur invisible est ajouté au statut pour permettre aux autres utilisateurs xCord de reconnaître le mod, sans changer le texte affiché."
                },
                {
                    title: "Cache raw contourné",
                    detail: "Le manifest est demandé avec un paramètre anti-cache pour éviter qu'une version restée en cache GitHub retarde les mises à jour."
                },
                {
                    title: "Update plus sûr",
                    detail: "Si Discord ne s'arrête pas, la mise à jour est reportée au lieu d'écrire des fichiers partiels."
                },
                {
                    title: "Marqueur auto fiabilisé",
                    detail: "Le marqueur invisible réessaie au démarrage si l'API Discord n'est pas encore prête."
                },
                {
                    title: "Icônes xCord",
                    detail: "Badges Owner, Dev et User repassés en pastilles plates avec glyphe blanc. URL versionnée pour éviter le cache GitHub."
                },
                {
                    title: "Update visible",
                    detail: "Chaque publication envoie une notification xCord : redémarre Discord pour appliquer la mise à jour."
                }
            ]
        },
        {
            kind: "security",
            label: "Sécurité",
            notes: [
                {
                    title: "NoTrack",
                    detail: "Sentry désactivé, analytics bloqués, fetch, XMLHttpRequest, sendBeacon et webRequest filtrés."
                },
                {
                    title: "Logs des bots",
                    detail: "Les tokens et valeurs sensibles sont redactés avant affichage et persistance."
                },
                {
                    title: "Liens et presse-papiers",
                    detail: "Les URL suspects sont confirmés et le texte collé est nettoyé avant insertion."
                }
            ]
        }
    ]
};
