/** Takes the entries `is` picks out of one of openGym's lists, in place: the list stays openGym's file. */
export function drop(list, is) {
  for (let i = list.length - 1; i >= 0; i--) if (is(list[i])) list.splice(i, 1)
  return list
}
