import { useState } from 'react'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'

/** Une feuille qu'un bouton ouvre : elle monte, et Échap, le fond ou « Ajouter » la redescendent avant de la fermer. */
export function FeuilleQuiMonte() {
  const [ouverte, setOuverte] = useState(false)
  return (
    <>
      <Button onClick={() => setOuverte(true)}>Ouvrir la feuille</Button>
      <Sheet open={ouverte} onClose={() => setOuverte(false)} title="Ajouter un repas">
        <Field label="Ton repas" autoComplete="off" className="mb-4 mt-3" />
        <Button onClick={() => setOuverte(false)}>Ajouter</Button>
      </Sheet>
    </>
  )
}
