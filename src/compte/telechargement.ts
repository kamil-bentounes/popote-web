/**
 * Donne un fichier fait dans la page au navigateur, qui le télécharge. L'adresse du contenu vit encore une minute : certains navigateurs
 * lisent le fichier après le clic, et une adresse retirée tout de suite donnerait un téléchargement vide.
 */
export function telecharge({ nom, contenu }: { nom: string; contenu: Blob }) {
  const adresse = URL.createObjectURL(contenu)
  const lien = document.createElement('a')
  lien.href = adresse
  lien.download = nom
  lien.click()
  setTimeout(() => URL.revokeObjectURL(adresse), 60_000)
}
