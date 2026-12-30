# Boutique : le fichier catalogue

La boutique de Game Launcher lit un **dossier Google Drive partagé**, ou un fichier `catalog.json`. Son lien se règle dans **Paramètres › Boutique › Lien du catalogue**. Sans réglage, la boutique utilise le dossier Drive de Game Launcher.

## Dossier Google Drive (le plus simple)

Partagez le dossier en **« Tous les utilisateurs disposant du lien »**, puis rangez les jeux dans un sous-dossier par plateforme :

```
Game Launcher/
  PC/        Mon Jeu.zip            (archive .zip, .7z ou .rar avec le jeu)
  GBA/       Mon Jeu.gba            (ROM, ou archive qui la contient)
  PS2/       Mon Jeu.iso            (.iso, .chd, .cso, ou un sous-dossier avec .cue + .bin)
  GameCube/  Wii/                   (.iso, .rvz, .wbfs…)
  Switch2/   Mon Jeu.nsp            (.nsp, .xci, .nup)
```

- Un fichier = un jeu ; son nom devient le nom du jeu (`Burnout_3_-_Takedown.iso` → « Burnout 3 - Takedown »).
- Un sous-dossier = un jeu fait de plusieurs fichiers, tous téléchargés.
- `Mon Jeu.jpg` (même nom que le jeu) = jaquette ; `Mon Jeu banner.jpg` (ou `fond`, `hero`) = image de fond ; `Mon Jeu.txt` = description. Dans un sous-dossier : la première image, une image `banner`, et un `.txt`.
- Les jeux de console s'installent dans `<dossier choisi>\<plateforme>\<jeu>` et s'ouvrent avec l'émulateur de Game Launcher.
- Un `catalog.json` posé à la racine du dossier remplace cette lecture automatique (format ci-dessous ; ajoutez `"platform": "ps2"` pour un jeu de console).



## Fichier catalog.json sur Google Drive

1. Mettez chaque jeu dans une archive `.zip` ou `.7z` (un seul dossier dedans convient aussi), puis envoyez-la sur Drive.
2. Partagez chaque archive, chaque image et `catalog.json` en mode **« Tous les utilisateurs disposant du lien »**.
3. Dans le catalogue, `file`, `cover` et `banner` peuvent contenir le lien de partage Drive (`https://drive.google.com/file/d/ID/view?usp=sharing`) ou seulement son `ID`.

Google Drive applique un quota de téléchargement par fichier et par jour. Quand ce quota est atteint, la boutique affiche « Google Drive refuse le fichier… » et il faut réessayer plus tard. Si vos jeux sont téléchargés souvent, un vrai serveur (adresse HTTPS directe) évite ce problème.

## Format

```json
{
  "name": "Ma boutique",
  "games": [
    {
      "id": "mon-jeu",
      "name": "Mon Jeu",
      "description": "Texte de la fiche.\nSur plusieurs lignes.",
      "category": "Aventure",
      "developer": "Studio",
      "year": 2026,
      "version": "1.0",
      "size": 2500000000,
      "featured": true,
      "file": "https://drive.google.com/file/d/ID_ARCHIVE/view?usp=sharing",
      "exe": "Bin\\MonJeu.exe",
      "args": "-fullscreen",
      "cover": "ID_IMAGE_PORTRAIT",
      "banner": "ID_IMAGE_PAYSAGE",
      "added": "2026-12-29"
    }
  ]
}
```

| Champ | Rôle |
|---|---|
| `id` | Identifiant stable du jeu. S'il est absent, il est tiré du nom. |
| `name` | Nom affiché. Obligatoire. |
| `file` | Archive du jeu. Obligatoire. |
| `exe` | Exécutable, chemin relatif au dossier du jeu. S'il est absent, la boutique prend le plus gros `.exe` (hors installeurs). |
| `size` | Taille du jeu installé, en octets. Elle sert à vérifier la place libre. |
| `version` | Si elle change, la fiche propose « Mettre à jour ». |
| `featured` | Place le jeu dans le grand bandeau d'accueil. |
| `category` | Crée les filtres en haut de la boutique. |
| `cover`, `banner` | Jaquette (portrait) et image de fond (paysage). |

Au moment de l'installation, la boutique demande où installer le jeu : le dernier dossier utilisé, `X:\Jeux` sur chaque disque, ou un autre dossier. Le jeu installé apparaît ensuite sur l'étagère.

Ne mettez à disposition que des jeux que vous avez le droit de distribuer.
