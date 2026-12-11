/** Le jet de confettis part du milieu du décor (`DecorEntree`) : toute la largeur sur un téléphone, la moitié gauche sur un PC (900 px et plus). */
export const origineDesConfettis = () => ({ x: window.matchMedia('(min-width: 900px)').matches ? window.innerWidth / 4 : window.innerWidth / 2, y: 160 })
