/** La lettre d'un avatar : le premier caractère du nom (une lettre accentuée ou un emoji entiers), en capitale. */
export const initiale = (nom: string) => (Array.from(nom)[0] ?? '').toLocaleUpperCase('fr')
