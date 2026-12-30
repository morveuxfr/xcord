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
    version: "1.15.19-Vyx-r55",
    title: "Patch notes",
    summary: "Toutes les nouveautés, corrections et changements de sécurité de la build actuelle.",
    groups: [
        {
            kind: "added",
            label: "Ajouts",
            notes: [
                {
                    title: "Copier emojis, autocollants et sons",
                    detail: "Clic droit sur un emoji, un autocollant ou un son du soundboard, choisis le serveur, puis le nom. Une image du chat peut aussi devenir un emoji, réduite toute seule."
                },
                {
                    title: "xCord devient Vyx",
                    detail: "Nouveau nom et nouveau logo, partout. Tes réglages, tes thèmes et ta connexion ne changent pas."
                },
                {
                    title: "Raccourcis en une rangée",
                    detail: "Amis, Nitro, Boutique et Quêtes tiennent sur une ligne au-dessus de tes MP. Le nom s'affiche au survol. Nouvelles icônes, aussi pour ajouter un serveur, découvrir et télécharger."
                },
                {
                    title: "Page Annonces",
                    detail: "Un bouton en haut à droite ouvre les annonces de Vyx, avec leurs images et un point rouge quand il y en a une nouvelle. Il remplace celui de Vyx Web, qui s'ouvre toujours avec Ctrl + Alt + W."
                },
                {
                    title: "Barre du haut",
                    detail: "Nouvelle icône pour le bouton des widgets. Le solde d'Orbs à 0 ne passe plus sous son icône."
                },
                {
                    title: "Icônes près de l'horloge",
                    detail: "Une nouvelle série assortie : normal, message non lu, en vocal, en train de parler, micro coupé et casque coupé."
                },
                {
                    title: "Messages modifiés",
                    detail: "L'ancien texte reste affiché sous le message, comme pour les messages supprimés. Clic droit pour l'effacer."
                },
                {
                    title: "Effet verre",
                    detail: "Les panneaux, les menus et les fenêtres flottantes deviennent translucides, devant ton fond d'écran Vyx ou un dégradé à ta couleur. La transparence se règle dans Apparence."
                },
                {
                    title: "Double-clic sur un message",
                    detail: "Pour y répondre, ou pour le modifier si c'est le tien."
                },
                {
                    title: "Discord plus fluide",
                    detail: "L'affichage demande moins de travail à chaque message, et les requêtes normales n'attendent plus le filtre anti-traqueurs."
                },
                {
                    title: "Retour dans Discord",
                    detail: "Vyx s'ajoute de nouveau au Discord officiel, avec tous les widgets et les réglages. L'application à part est arrêtée."
                },
                {
                    title: "Nouvel installateur",
                    detail: "Une fenêtre pour installer, mettre à jour ou désinstaller. Vyx apparaît aussi dans les applications de Windows."
                },
                {
                    title: "Widgets au-dessus du profil",
                    detail: "Salon vocal avec volume par personne, stream d'un ami, dernier MP, amis en ligne, rappel, événement, minuteur, bloc-notes et partie en cours. Tu choisis lesquelles afficher, deux au plus."
                },
                {
                    title: "MP à droite",
                    detail: "Quand tu passes d'un message privé à un serveur, la conversation reste ouverte dans une petite fenêtre en bas à droite, à déplacer et à agrandir. Clique sur le nom pour changer de conversation."
                },
                {
                    title: "Menu des widgets",
                    detail: "Un seul bouton à côté de l'Inbox pour les widgets, le statut avec durée, les profils et les réponses prêtes."
                },
                {
                    title: "Dans la conversation",
                    detail: "Fiche au survol d'un pseudo, carte pour les liens Spotify et barre de lecture des messages non lus."
                },
                {
                    title: "Lecteur Spotify flottant",
                    detail: "À détacher et à poser où tu veux, avec grande pochette et volume."
                },
                {
                    title: "Nouvelle interface",
                    detail: "Accueil, Plugins, Apparence, Outils, Sauvegarde et Maintenance partagent la même mise en page."
                },
                {
                    title: "Rappels",
                    detail: "Clic droit sur un message, « Me le rappeler » : il revient dans l'Inbox à l'heure choisie, si Discord est ouvert."
                },
                {
                    title: "Réponses prêtes",
                    detail: "Tes textes fréquents, à insérer depuis le menu Outils Vyx, maintenant présent aussi dans les serveurs."
                },
                {
                    title: "Profils de plugins",
                    detail: "Passe d'un groupe de plugins à un autre en un clic, depuis Outils ou la palette de commandes."
                },
                {
                    title: "Copies automatiques",
                    detail: "Une copie de tes réglages par jour sur ton PC, à restaurer depuis Sauvegarde."
                },
                {
                    title: "Lecteur Spotify intégré",
                    detail: "Il est maintenant juste au-dessus de ton profil, avec la progression, les boutons et les paroles synchronisées."
                },
                {
                    title: "Palette de commandes",
                    detail: "Ctrl+Maj+P pour ouvrir une page, couper le micro ou activer un plugin sans la souris."
                },
                {
                    title: "Mode concentration et couleur d'accent",
                    detail: "Ctrl+Maj+X ne garde que la conversation, et le bleu de Discord peut devenir ta couleur."
                },
                {
                    title: "Page Diagnostic",
                    detail: "L'état de Vyx, ses erreurs et un mode dépannage qui relance tout sans plugins."
                },
                {
                    title: "Nouveau design",
                    detail: "Inbox, Plugins et réglages partagent maintenant le même style."
                },
                {
                    title: "Page Plugins",
                    detail: "Chaque fonction est devenue un plugin, activable, désactivable et réglable depuis Paramètres > Plugins."
                },
                {
                    title: "Nouveaux plugins",
                    detail: "ViewRaw, BiggerAvatars, UserNotes, ClearURLs, KeywordRadar et BackOnline s'ajoutent à PlatformIndicator."
                },
                {
                    title: "Mises à jour depuis le client",
                    detail: "Une notification annonce chaque nouvelle version et le bouton Installer l'applique sur place : plus besoin de relancer l'installateur."
                },
                {
                    title: "Inbox Vyx",
                    detail: "Mentions, messages privés, demandes d'amis, invitations, notifications de serveur, favoris, historique et recherche."
                },
                {
                    title: "Vyx Web Browser",
                    detail: "Navigateur intégré avec barre d'outils, navigation, retour/avant, reload et titre Vyx Web."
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
                    detail: "Bouton Update Vyx, installateur auto-extractible et tâche planifiée xCord Auto Update."
                },
                {
                    title: "Rich Presence Vyx",
                    detail: "Statut personnalisé opt-in qui annonce Vyx. Le statut d'origine est sauvegardé puis restauré à la désactivation."
                },
                {
                    title: "Badges identité Vyx",
                    detail: "Owner Vyx et Devlopper Vyx réservés au propriétaire, badge Utilisateur Vyx pour les profils qui annoncent Vyx dans leur présence."
                },
                {
                    title: "Badges au style Discord",
                    detail: "Les badges Vyx utilisent désormais des icônes officielles Discord et le catalogue de badges intégré."
                }
            ]
        },
        {
            kind: "changed",
            label: "Modifications",
            notes: [
                {
                    title: "Renommage visible",
                    detail: "Menus, fenêtres, réglages et titres passent en Vyx sans toucher aux identifiants techniques d'injection."
                },
                {
                    title: "Dossier de données",
                    detail: "Migration vers AppData\\Local\\Vyx avec conservation des paramètres."
                },
                {
                    title: "Paramètres regroupés",
                    detail: "Une section Vyx Settings distincte avec accès direct aux outils et à la page Update."
                }
            ]
        },
        {
            kind: "fixed",
            label: "Corrections",
            notes: [
                {
                    title: "Petites fenêtres invisibles",
                    detail: "L'heure d'un rappel, une note, un avatar en grand, la source d'un message, une catégorie de MP et les amis à suivre s'ouvraient sans s'afficher."
                },
                {
                    title: "Flou automatique, fond d'écran et mode concentration",
                    detail: "Ils ne sautent plus quand tu changes de fenêtre ou que tu appuies sur une touche."
                },
                {
                    title: "Fenêtre Vyx Web",
                    detail: "Ctrl+Alt+W ouvre bien Discord : la page restait vide, bloquée par la protection contre le pistage."
                },
                {
                    title: "MP sans délai",
                    detail: "Après une coupure de connexion, la fenêtre des MP se remet à jour seule. Une réponse depuis la carte du dernier MP part tout de suite."
                },
                {
                    title: "Démarrage plus rapide",
                    detail: "Vyx cherche ses modifications en une fois et ne relit plus les fichiers de Discord pendant le chargement."
                },
                {
                    title: "Statut Discord laissé tranquille",
                    detail: "Vyx ne lit et ne modifie plus ton statut tout seul. Le badge Vyx s'active dans les réglages."
                },
                {
                    title: "Historique de l'Inbox",
                    detail: "Cliquer sur un élément de l'historique ouvre de nouveau la conversation."
                },
                {
                    title: "Page Plugins absente",
                    detail: "L'import de la page se résolvait sur sa feuille de style, donc l'onglet Plugins n'était pas livré dans le bundle."
                },
                {
                    title: "Vyx Web inerte",
                    detail: "La barre d'outils dépendait d'un pont exposé depuis le preload ; toute la logique est maintenant dans le preload, la fenêtre a sa propre session et les erreurs sont journalisées."
                },
                {
                    title: "Hover du bouton Web",
                    detail: "La couleur au survol utilise maintenant la marque Vyx au lieu du gris Discord."
                },
                {
                    title: "Chemin de patch de l'installateur",
                    detail: "Le runtime est copié dans %LOCALAPPDATA%\\Vyx\\dist\\patcher.js avant patch."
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
                    title: "Masquage des badges Vyx",
                    detail: "Les badges masqués depuis « Personnalise tes badges » sont enregistrés immédiatement et restent cachés après rechargement."
                },
                {
                    title: "Auto-update",
                    detail: "Les anciens fichiers laissés à la racine de %LOCALAPPDATA%\\Vyx ne peuvent plus écraser la build installée dans dist."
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
                    title: "Badge Utilisateur Vyx",
                    detail: "Le badge s'applique aussi aux comptes enregistrés dans le registre public Vyx, sans modifier leur statut Discord."
                },
                {
                    title: "Update sans limite API",
                    detail: "Le manifest et les fichiers sont lus depuis raw.githubusercontent.com : plus de 403 GitHub sur les machines qui ne sont pas authentifiées."
                },
                {
                    title: "Auto-détection Vyx",
                    detail: "Un marqueur invisible est ajouté au statut pour permettre aux autres utilisateurs Vyx de reconnaître le mod, sans changer le texte affiché."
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
                    title: "Icônes Vyx",
                    detail: "Badges Owner, Dev et User repassés en pastilles plates avec glyphe blanc. URL versionnée pour éviter le cache GitHub."
                },
                {
                    title: "Update visible",
                    detail: "Chaque publication envoie une notification Vyx : redémarre Discord pour appliquer la mise à jour."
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
