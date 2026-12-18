import { useId, useRef, useState } from 'react'
import { StaleKitchen, type Appliance } from '../../api/ressources/kitchen'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { Slider, type SliderField } from '../../ui/Slider'
import { applianceName, applianceRank } from './appliance-names'
import type { KitchenWriter } from './useKitchenWriter'
import { refusalText } from './refusal'
import { Refusal, WriteStatus } from './WriteStatus'

const textes = settings.kitchen.appliances
const CAPACITY = { min: 1, max: 8, step: 1 }

function unitOf(code: string, count: number): string | undefined {
  const unit = textes.units[code]
  if (unit !== undefined) return count === 1 ? unit[0] : unit[1]
  return count > 1 ? textes.atOnce : undefined
}

/** « Four · 2 plats », « Autocuiseur · 2 à la fois », « Micro-ondes » : ce qu'un appareil allumé prend à la fois, s'il se compte. */
function labelOf({ code, owned, capacity }: Appliance): string {
  const unit = owned && capacity !== null ? unitOf(code, capacity) : undefined
  return unit === undefined ? applianceName(code) : textes.labelled(applianceName(code), `${capacity} ${unit}`)
}

interface AppliancesProps {
  appliances: readonly Appliance[]
  writer: KitchenWriter
  announce: (phrase: string) => void
}

/**
 * « Mes appareils » : une pastille par appareil du catalogue, allumée si le foyer l'a. Un appui l'éteint ou l'allume, à la réponse de
 * l'API ; « … », à côté d'un appareil allumé, règle ce qu'il prend à la fois.
 */
export function Appliances({ appliances, writer, announce }: AppliancesProps) {
  const headingId = useId()
  // L'appareil de la feuille reste choisi pendant qu'elle redescend : seule `sheetOpen` dit qu'elle est ouverte.
  const [adjustedCode, setAdjustedCode] = useState<string>()
  const [sheetOpen, setSheetOpen] = useState(false)
  const pills = useRef(new Map<string, HTMLButtonElement>())
  const sorted = [...appliances].sort((first, second) => applianceRank(first.code) - applianceRank(second.code))
  const adjusted = appliances.find(({ code }) => code === adjustedCode)
  const { pending, failure } = writer
  const touched = pending?.kind === 'appliance' ? pending.code : undefined

  // La cuisine a changé sous la feuille (l'autre a retiré l'appareil, ou réglé sa capacité) : « C'est bon » écraserait son geste. La
  // feuille se ferme, et la carte montre la cuisine à jour avec le refus.
  const staleUnderSheet = failure?.change.kind === 'appliance' && failure.error instanceof StaleKitchen
  if (sheetOpen && (adjusted?.owned !== true || staleUnderSheet)) setSheetOpen(false)

  const toggle = (appliance: Appliance) =>
    writer.send({ kind: 'appliance', code: appliance.code, owned: !appliance.owned }, (kitchen) => {
      const written = kitchen.appliances.find(({ code }) => code === appliance.code)
      announce(written?.owned === true ? textes.on(labelOf(written)) : textes.off(applianceName(appliance.code)))
    })

  const openSheet = (code: string) => {
    writer.dismiss()
    setAdjustedCode(code)
    setSheetOpen(true)
  }

  const onCapacityWritten = (written: Appliance) => {
    setSheetOpen(false)
    announce(textes.on(labelOf(written)))
  }

  const cancel = () => {
    writer.cancel()
    // « Annuler » disparaît avec l'attente : le focus revient à la pastille qui attendait.
    if (touched !== undefined) pills.current.get(touched)?.focus()
  }

  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2.5 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.title}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {sorted.map((appliance) => (
          <li key={appliance.code} className="flex gap-1">
            <Button
              ref={(pill) => {
                if (pill === null) pills.current.delete(appliance.code)
                else pills.current.set(appliance.code, pill)
              }}
              variant="jaune"
              size="petit"
              className={appliance.owned ? undefined : 'bouton--eteint'}
              aria-pressed={appliance.owned}
              busy={touched === appliance.code}
              pause={pending !== undefined && touched !== appliance.code}
              onClick={() => toggle(appliance)}
            >
              {labelOf(appliance)}
            </Button>
            {appliance.owned && (
              <Button
                variant="blanc"
                size="petit"
                aria-label={textes.capacityOf(applianceName(appliance.code))}
                pause={pending !== undefined}
                onClick={() => openSheet(appliance.code)}
              >
                …
              </Button>
            )}
          </li>
        ))}
      </ul>
      {/* La feuille ouverte dit elle-même son attente et son refus ; fermée en pleine écriture, c'est la carte qui les dit. */}
      <WriteStatus pending={touched !== undefined && !sheetOpen} onCancel={cancel} />
      {failure?.change.kind === 'appliance' && !sheetOpen && <Refusal error={failure.error} />}
      {adjusted !== undefined && (
        <Sheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          // Le « … » qui l'a ouverte part avec l'appareil retiré : le focus va à sa pastille, plutôt que sur la page.
          afterClose={() => {
            if (!adjusted.owned) pills.current.get(adjusted.code)?.focus()
          }}
          title={textes.capacityOf(applianceName(adjusted.code))}
        >
          <CapacityForm appliance={adjusted} writer={writer} onWritten={onCapacityWritten} />
        </Sheet>
      )}
    </section>
  )
}

interface CapacityFormProps {
  appliance: Appliance
  writer: KitchenWriter
  onWritten: (appliance: Appliance) => void
}

/** Le nombre qu'un appareil prend à la fois, de 1 à 8, écrit à « C'est bon ». */
function CapacityForm({ appliance, writer, onWritten }: CapacityFormProps) {
  const [capacity, setCapacity] = useState(appliance.capacity ?? appliance.default_capacity)
  const field = useRef<SliderField>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const { pending, failure } = writer
  const sending = pending?.kind === 'appliance'
  const refused = failure?.change.kind === 'appliance' ? failure.error : undefined
  const unit = unitOf(appliance.code, capacity) ?? textes.atOnce

  const confirm = () => {
    const typed = field.current === null ? capacity : field.current.read()
    // Le champ refusé ne montre plus la valeur d'avant : l'écrire serait écrire autre chose que ce qu'on lit.
    if (typed === null) {
      field.current?.focus()
      return
    }
    writer.send({ kind: 'appliance', code: appliance.code, owned: true, capacity: typed }, (kitchen) => {
      const written = kitchen.appliances.find(({ code }) => code === appliance.code)
      if (written !== undefined) onWritten(written)
    })
  }

  const cancel = () => {
    writer.cancel()
    confirmButton.current?.focus()
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Slider
        name={applianceName(appliance.code)}
        unit={unit}
        spokenUnit={unit}
        value={capacity}
        {...CAPACITY}
        outOfRangeMessage={textes.capacityRange}
        error={refused === undefined ? undefined : refusalText(refused)}
        onChange={setCapacity}
        fieldRef={field}
      />
      <Button ref={confirmButton} variant="jaune" busy={sending} pause={pending !== undefined && !sending} onClick={confirm}>
        {settings.kitchen.confirm}
      </Button>
      <WriteStatus pending={sending} onCancel={cancel} />
    </div>
  )
}
