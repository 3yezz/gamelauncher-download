# Boutique : le fichier catalogue

La boutique de Game Launcher lit un fichier `catalog.json`. Son lien se règle dans **Paramètres › Boutique › Lien du catalogue**. Ce lien peut être un lien de partage Google Drive ou une adresse HTTPS.

## Sur Google Drive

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
