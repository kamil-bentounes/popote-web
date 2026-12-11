function isAcronym(label: string): boolean {
  const [word = ''] = label.split(' ')
  return word.length > 1 && word === word.toUpperCase()
}

/** Un libellé pris dans une phrase : « Fast-food » devient « fast-food », un sigle (« EDF ») garde ses capitales. */
export const inSentence = (label: string): string => (isAcronym(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))
