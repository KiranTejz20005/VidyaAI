/** Option letter of a multiple-choice option: its own "B)" / "b." prefix, otherwise its position. */
export function optionLetter(option: string, index: number): string {
  const match = /^\s*([A-Da-d])\s*[.)]/.exec(option);
  return match ? match[1].toUpperCase() : String.fromCharCode(65 + index);
}
