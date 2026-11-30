import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Sun } from '../ui/Sun'

/** La scène « Soleil ciel » de `reference.html` : « Ce lien a expiré », la marmite inquiète sous le soleil ciel, le texte posé sur le sol. */
export function SceneCielInquiete() {
  return (
    <div className="scene scene--sonde bg-ciel" data-decor="ciel-inquiet">
      <Sun variant="ciel" />
      <Ground className="top-[190px]" />
      <Pot etat="inquiet" className="absolute left-1/2 top-[40px] -ml-[65px] h-[130px] w-[130px]" />
      <div className="absolute inset-x-[18px] top-[214px] text-center">
        <span className="titre text-titre-s">Ce lien a expiré</span>
        <p className="texte-doux m-0 mt-[6px] text-note">Variante ciel : attente, voix, souci.</p>
      </div>
    </div>
  )
}
