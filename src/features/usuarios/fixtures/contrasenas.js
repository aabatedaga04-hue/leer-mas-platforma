// Valores ficticios: casos compartidos de contrato entre web y Edge Function.
export const CASOS_CONTRASENA = [
  { nombre: 'exactamente ocho', valor: 'Abcdef1!', valida: true },
  { nombre: 'menos de ocho', valor: 'Abcde1!', valida: false },
  { nombre: 'sin número', valor: 'Abcdefg!', valida: false },
  { nombre: 'sin mayúscula', valor: 'abcdef1!', valida: false },
  { nombre: 'sin minúscula', valor: 'ABCDEF1!', valida: false },
  { nombre: 'sin símbolo', valor: 'Abcdef12', valida: false },
  { nombre: 'mayúscula fuera del conjunto A-Z', valor: 'Ábcdef1!', valida: false },
  { nombre: 'minúscula fuera del conjunto a-z', valor: 'ABCDEF1ñ!', valida: false },
  { nombre: 'emoji no sustituye símbolo nativo', valor: 'Abcdef1😊', valida: false },
  { nombre: 'siete puntos Unicode aunque ocho unidades UTF-16', valor: 'Aa1!😊xx', valida: false },
  { nombre: 'Unicode adicional permitido', valor: 'Aa1!😊xxx', valida: true },
  { nombre: '72 bytes', valor: 'Aa1!' + 'x'.repeat(68), valida: true },
  { nombre: '73 bytes', valor: 'Aa1!' + 'x'.repeat(69), valida: false },
  { nombre: '72 bytes con tildes', valor: 'Aa1!' + 'é'.repeat(34), valida: true },
  { nombre: 'más de 72 bytes con tildes', valor: 'Aa1!' + 'é'.repeat(35), valida: false },
  ...Array.from({ length: 94 }, (_, indice) => String.fromCharCode(indice + 33))
    .filter((caracter) => !/[A-Za-z0-9]/.test(caracter))
    .map((simbolo) => ({ nombre: `símbolo ASCII ${simbolo.charCodeAt(0)}`, valor: `Abcdef1${simbolo}`, valida: true })),
]
