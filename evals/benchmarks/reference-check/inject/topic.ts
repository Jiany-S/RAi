// Topic words for E3 (RC-04): a misplaced citation must point at an entry that
// is clearly about something else, or the gold label may be wrong.

const STOP_WORDS = new Set(
  [
    // Function words of four letters or more.
    'about above across after again against along also although among another',
    'because been before being below between beyond both cannot could does doing',
    'down during each either else even ever every from further have having here',
    'hence however into itself just less like many more most much must near',
    'neither none often once only onto other others otherwise over same several',
    'should since some such than that their them themselves then there therefore',
    'these they this those though through thus under unless until upon very were',
    'what when where whereas whether which while whose will with within without',
    'would your yours',
    // Words common to academic titles and sentences, whatever the topic.
    'using based learning model models modeling modelling towards toward',
    'approach approaches method methods neural network networks deep data',
    'analysis study studies paper papers large language framework novel new',
    'work works prior previous recent recently propose proposed proposes show',
    'shows shown used uses introduce introduced introduces',
  ]
    .join(' ')
    .split(' '),
);

/** Fold a plural onto its singular, so "transformers" meets "transformer". */
const singular = (word: string) =>
  word.length > 4 && word.endsWith('s') && !word.endsWith('ss')
    ? word.slice(0, -1)
    : word;

/**
 * Content words of a title or sentence: lower case, TeX commands and braces
 * removed, words of fewer than four characters, numbers and stop words
 * dropped, plurals folded. Sorted and without repeats.
 */
export function contentWords(text: string): string[] {
  const plain = text
    // An accent such as \" keeps its letter in the word: J{\"u}rgen.
    .replace(/\\['"^`~=.]/g, '')
    .replace(/\\(?:[A-Za-z]+|.)/gs, ' ')
    .replace(/[{}]/g, '')
    .toLowerCase();
  const words = new Set<string>();
  for (const word of plain.split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 4 || /^\p{N}+$/u.test(word) || STOP_WORDS.has(word))
      continue;
    const folded = singular(word);
    if (!STOP_WORDS.has(folded)) words.add(folded);
  }
  return [...words].sort();
}

/** True when the two word lists share a word. */
export const sharesWord = (a: readonly string[], b: readonly string[]) => {
  const set = new Set(a);
  return b.some((word) => set.has(word));
};
